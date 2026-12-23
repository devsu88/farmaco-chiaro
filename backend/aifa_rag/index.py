"""Costruisce l'indice Qdrant dei chunk, con cache content-hashed e alias swap.

I vettori sono salvati in ``data/rag/embeddings/`` in append a ogni blocco: se
il processo muore (rate limit, crash) gli embedding già pagati restano su disco
e il run successivo riparte da lì.

La cache è indicizzata per ``(chunk_id, text_hash)`` (dove ``text_hash`` è
l'hash SHA-256 del testo contestualizzato): il riordino o la deduplica riusano
i vettori, mentre una modifica reale del testo del chunk provoca il ricalcolo
automatico dell'embedding.

Su server Qdrant remoto (``http://``/``https://``), la pubblicazione crea una
collection fisica versionata, verifica il conteggio punti ed esegue uno swap
atomico dell'alias ``collection`` senza downtime.
"""

from __future__ import annotations

import hashlib
import json
import logging
from datetime import UTC, datetime
from pathlib import Path
from uuid import NAMESPACE_URL, uuid5

import numpy as np
from qdrant_client import models

from aifa_rag import config
from aifa_rag.chunk import contextualize
from aifa_rag.embeddings import embed_texts
from aifa_rag.store import COLLECTION_NAME, connect

logger = logging.getLogger(__name__)

WRITE_BATCH = 256
VECTORS_FILE = "vectors.f32"
IDS_FILE = "chunk_ids.jsonl"
MANIFEST_FILE = "index.json"


def _embedding_text(chunk: dict) -> str:
    return contextualize(
        str(chunk.get("nome", "")),
        str(chunk.get("foglio", "")),
        str(chunk.get("sezione_titolo", "")),
        str(chunk.get("sottosezione_titolo", "")),
        str(chunk.get("testo", "")),
        contesto_prefisso=str(chunk.get("contesto_prefisso", "")),
    )


def _chunk_text_hash(chunk: dict) -> str:
    return hashlib.sha256(_embedding_text(chunk).encode("utf-8")).hexdigest()[:16]


def _cache_key(chunk: dict) -> tuple[str, str]:
    return str(chunk["chunk_id"]), _chunk_text_hash(chunk)


def _reset(cache_dir: Path) -> None:
    for name in (VECTORS_FILE, IDS_FILE, MANIFEST_FILE):
        (cache_dir / name).unlink(missing_ok=True)


def _load_cache(cache_dir: Path) -> tuple[list[tuple[str, str]], np.ndarray, int] | None:
    """Carica ``(keys, vectors, dim)``; azzera la cache se non è coerente."""
    vectors_path = cache_dir / VECTORS_FILE
    ids_path = cache_dir / IDS_FILE
    manifest_path = cache_dir / MANIFEST_FILE
    if not (vectors_path.exists() and ids_path.exists() and manifest_path.exists()):
        _reset(cache_dir)
        return None

    try:
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        dim = int(manifest["dim"])
        keys: list[tuple[str, str]] = []
        for line in ids_path.read_text(encoding="utf-8").splitlines():
            if not line.strip():
                continue
            row = json.loads(line)
            keys.append((str(row["chunk_id"]), str(row.get("text_hash", ""))))
    except (KeyError, ValueError, json.JSONDecodeError):
        _reset(cache_dir)
        return None

    if manifest.get("model") != config.EMBEDDING_MODEL:
        _reset(cache_dir)
        return None
    # Anche un cambio di dimensione configurata invalida la cache: meglio un
    # reset pulito che un ValueError a metà run su vettori incoerenti.
    if manifest.get("dimensions") != config.EMBEDDING_DIMENSIONS:
        _reset(cache_dir)
        return None

    expected = len(keys) * dim * 4
    size = vectors_path.stat().st_size
    if size != expected:
        # Un crash durante una scrittura può lasciare una coda parziale.
        if size < expected:
            _reset(cache_dir)
            return None
        with vectors_path.open("r+b") as handle:
            handle.truncate(expected)

    data = np.fromfile(vectors_path, dtype=np.float32)
    return keys, data.reshape(-1, dim), dim


def _ensure_embeddings(
    chunks: list[dict],
    cache_dir: Path,
    batch_size: int = config.EMBED_BATCH_SIZE,
) -> np.ndarray:
    """Restituisce i vettori normalizzati, embeddando solo i chunk mancanti o modificati."""
    cache_dir.mkdir(parents=True, exist_ok=True)
    cache = _load_cache(cache_dir)
    if cache is None:
        keys: list[tuple[str, str]] = []
        vectors = np.empty((0, 0), dtype=np.float32)
        dim = 0
    else:
        keys, vectors, dim = cache

    position: dict[tuple[str, str], int] = {
        key: index for index, key in enumerate(keys)
    }
    missing = [chunk for chunk in chunks if _cache_key(chunk) not in position]

    if missing:
        vectors_path = cache_dir / VECTORS_FILE
        ids_path = cache_dir / IDS_FILE
        manifest_path = cache_dir / MANIFEST_FILE

        with (
            vectors_path.open("ab") as vectors_out,
            ids_path.open("a", encoding="utf-8") as ids_out,
        ):
            for start in range(0, len(missing), WRITE_BATCH):
                batch = missing[start : start + WRITE_BATCH]
                embeddings = embed_texts(
                    [_embedding_text(chunk) for chunk in batch], batch_size=batch_size
                )
                array = np.asarray(embeddings, dtype=np.float32)
                if dim and array.shape[1] != dim:
                    raise ValueError(
                        f"dimensione embedding {array.shape[1]} diversa da {dim}"
                    )
                dim = int(array.shape[1])
                array.tofile(vectors_out)
                vectors_out.flush()

                batch_keys = [_cache_key(chunk) for chunk in batch]
                for chunk_id, text_hash in batch_keys:
                    ids_out.write(
                        json.dumps({"chunk_id": chunk_id, "text_hash": text_hash}) + "\n"
                    )
                ids_out.flush()

                vectors = np.vstack([vectors, array]) if vectors.size else array
                for offset, key in enumerate(batch_keys):
                    position[key] = len(keys) + offset
                keys.extend(batch_keys)

                manifest_path.write_text(
                    json.dumps(
                        {
                            "dim": dim,
                            "count": len(keys),
                            "model": config.EMBEDDING_MODEL,
                            "dimensions": config.EMBEDDING_DIMENSIONS,
                        }
                    )
                    + "\n",
                    encoding="utf-8",
                )

    if not chunks:
        return np.empty((0, max(dim, 0)), dtype=np.float32)

    out = np.empty((len(chunks), dim), dtype=np.float32)
    for row, chunk in enumerate(chunks):
        out[row] = vectors[position[_cache_key(chunk)]]
    norms = np.linalg.norm(out, axis=1, keepdims=True)
    out /= np.maximum(norms, 1e-12)
    return out


def _physical_collection_name(alias: str, chunks_digest: str) -> str:
    stamp = datetime.now(UTC).strftime("%Y%m%d%H%M%S")
    return f"{alias}__{stamp}_{chunks_digest[:8]}"


def _swap_remote_alias(client, alias: str, new_physical: str) -> str | None:
    """Punta l'alias ``alias`` alla collection fisica ``new_physical`` in modo atomico."""
    aliases_resp = client.get_aliases()
    existing_alias = next(
        (item for item in getattr(aliases_resp, "aliases", []) if item.alias_name == alias),
        None,
    )
    previous_collection = (
        existing_alias.collection_name if existing_alias is not None else None
    )

    # Migrazione one-shot se `alias` esiste come collection fisica diretta (pre-alias).
    if existing_alias is None and client.collection_exists(alias):
        logger.info("Migrazione collection diretta '%s' verso alias -> '%s'", alias, new_physical)
        client.delete_collection(alias)

    ops = []
    if existing_alias is not None:
        ops.append(
            models.DeleteAliasOperation(delete_alias=models.DeleteAlias(alias_name=alias))
        )
    ops.append(
        models.CreateAliasOperation(
            create_alias=models.CreateAlias(
                collection_name=new_physical,
                alias_name=alias,
            )
        )
    )
    client.update_collection_aliases(change_aliases_operations=ops)
    return previous_collection


def _write_qdrant(
    chunks: list[dict],
    vectors: np.ndarray,
    location: str,
    api_key: str = "",
    collection: str = COLLECTION_NAME,
    chunks_digest: str = "",
) -> tuple[int, str]:
    client = connect(location, api_key)
    is_remote = location.startswith(("http://", "https://"))
    target_collection = (
        _physical_collection_name(collection, chunks_digest or "manual")
        if is_remote
        else collection
    )

    try:
        if not is_remote and client.collection_exists(target_collection):
            client.delete_collection(target_collection)
        client.create_collection(
            collection_name=target_collection,
            vectors_config=models.VectorParams(
                size=int(vectors.shape[1]), distance=models.Distance.COSINE
            ),
        )
        # Qdrant Cloud rifiuta i filtri sui payload senza indice keyword;
        # la modalità embedded (usata dai test) non supporta gli indici.
        if is_remote:
            for field in ("farmaco_id", "drug_id", "sezione_key", "tipo"):
                client.create_payload_index(
                    collection_name=target_collection,
                    field_name=field,
                    field_schema=models.PayloadSchemaType.KEYWORD,
                )
        for start in range(0, len(chunks), WRITE_BATCH):
            batch = chunks[start : start + WRITE_BATCH]
            client.upsert(
                collection_name=target_collection,
                points=[
                    models.PointStruct(
                        id=str(uuid5(NAMESPACE_URL, str(chunk["chunk_id"]))),
                        vector=vectors[start + offset].tolist(),
                        payload=chunk,
                    )
                    for offset, chunk in enumerate(batch)
                ],
            )
        if is_remote:
            uploaded = int(client.count(collection_name=target_collection, exact=True).count)
            if uploaded != len(chunks):
                raise RuntimeError(
                    f"Conteggio punti incoerente in '{target_collection}': "
                    f"attesi {len(chunks)}, trovati {uploaded}"
                )
            prev = _swap_remote_alias(client, collection, target_collection)
            if prev:
                logger.info(
                    "Alias '%s' aggiornato: '%s' -> '%s' (precedente conservata per rollback)",
                    collection,
                    prev,
                    target_collection,
                )
    finally:
        client.close()
    return len(chunks), target_collection


def _write_meta(
    meta_path: Path,
    chunks_path: Path,
    chunks: list[dict],
    dim: int,
    collection: str,
    physical_collection: str = "",
) -> None:
    digest = hashlib.sha256(chunks_path.read_bytes()).hexdigest()
    meta_path.parent.mkdir(parents=True, exist_ok=True)
    payload = {
        "model": config.EMBEDDING_MODEL,
        "dim": dim,
        "count": len(chunks),
        "chunks_sha256": digest,
        "collection": collection,
        "farmaci": len({chunk.get("farmaco_id") for chunk in chunks}),
    }
    if physical_collection and physical_collection != collection:
        payload["physical_collection"] = physical_collection
    meta_path.write_text(
        json.dumps(payload, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )


def build_index(
    chunks_path: Path,
    cache_dir: Path,
    location: str,
    batch_size: int = config.EMBED_BATCH_SIZE,
    api_key: str = "",
    collection: str = COLLECTION_NAME,
    meta_path: Path | None = None,
) -> int:
    chunks = [
        json.loads(line)
        for line in chunks_path.read_text(encoding="utf-8").splitlines()
        if line.strip()
    ]
    if not chunks:
        return 0

    digest = hashlib.sha256(chunks_path.read_bytes()).hexdigest()
    vectors = _ensure_embeddings(chunks, cache_dir, batch_size)
    written, physical = _write_qdrant(
        chunks,
        vectors,
        location,
        api_key,
        collection,
        chunks_digest=digest,
    )
    if meta_path is not None:
        _write_meta(
            meta_path,
            chunks_path,
            chunks,
            int(vectors.shape[1]),
            collection,
            physical_collection=physical,
        )
    return written
