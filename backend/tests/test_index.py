import json

import pytest

from aifa_rag.store import VectorStore


def write_chunks(path, rows):
    path.write_text("\n".join(json.dumps(row) for row in rows) + "\n", encoding="utf-8")


def row(chunk_id, drug_id="1", testo="dose"):
    return {"chunk_id": chunk_id, "drug_id": drug_id, "nome": "X", "testo": testo}


def build(tmp_path, monkeypatch, chunks, embeddings):
    import aifa_rag.index as idx

    monkeypatch.setattr(
        idx, "embed_texts", lambda texts, batch_size=32: embeddings[: len(texts)]
    )
    return idx.build_index(chunks, tmp_path / "embeddings", str(tmp_path / "qdrant"))


def test_load_cache_reset_on_dimensions_change(tmp_path, monkeypatch):
    """Cache con altra dimensione configurata: reset pulito, non ValueError a metà run."""
    import numpy as np

    import aifa_rag.index as idx
    from aifa_rag import config

    cache = tmp_path / "embeddings"
    cache.mkdir()
    dim, n = 2, 3
    np.asarray([[0.1, 0.2]] * n, dtype=np.float32).tofile(cache / "vectors.f32")
    (cache / "chunk_ids.jsonl").write_text(
        "\n".join(
            json.dumps({"chunk_id": f"c{i}", "text_hash": "x"}) for i in range(n)
        )
        + "\n",
        encoding="utf-8",
    )
    (cache / "index.json").write_text(
        json.dumps(
            {
                "dim": dim,
                "count": n,
                "model": config.EMBEDDING_MODEL,
                "dimensions": 1024,
            }
        )
        + "\n",
        encoding="utf-8",
    )
    monkeypatch.setattr(config, "EMBEDDING_DIMENSIONS", 1536, raising=False)

    assert idx._load_cache(cache) is None


def test_build_index_writes_qdrant_points(tmp_path, monkeypatch):
    chunks = tmp_path / "chunks.jsonl"
    write_chunks(
        chunks,
        [
            row("a", "1", "dose adulti"),
            {**row("b", "2", "allergia"), "principi_attivi": ["PARACETAMOLO"], "pagina": 2},
        ],
    )

    n = build(tmp_path, monkeypatch, chunks, [[3.0, 4.0], [1.0, 0.0]])

    assert n == 2
    store = VectorStore.open(str(tmp_path / "qdrant"))
    try:
        assert store.count() == 2
        hits = store.search([1.0, 0.0], k=1)
    finally:
        store.close()

    assert hits[0]["chunk_id"] == "b"
    assert hits[0]["testo"] == "allergia"
    assert hits[0]["drug_id"] == "2"
    assert hits[0]["principi_attivi"] == ["PARACETAMOLO"]
    assert hits[0]["pagina"] == 2


def test_search_applies_filters(tmp_path, monkeypatch):
    chunks = tmp_path / "chunks.jsonl"
    write_chunks(chunks, [row("a", "1", "dose"), row("b", "2", "allergia")])
    build(tmp_path, monkeypatch, chunks, [[1.0, 0.0], [1.0, 0.0]])

    store = VectorStore.open(str(tmp_path / "qdrant"))
    try:
        assert {hit["chunk_id"] for hit in store.search([1.0, 0.0], k=2)} == {"a", "b"}
        assert [
            hit["chunk_id"] for hit in store.search([1.0, 0.0], k=2, filters={"drug_id": "2"})
        ] == ["b"]
    finally:
        store.close()


def test_build_index_resumes_embeddings(tmp_path, monkeypatch):
    import aifa_rag.index as idx

    chunks = tmp_path / "chunks.jsonl"
    write_chunks(chunks, [row("a"), row("b")])

    calls = []

    def fake_embed(texts, batch_size=32):
        calls.append(list(texts))
        return [[1.0, 0.0]] * len(texts)

    monkeypatch.setattr(idx, "embed_texts", fake_embed)

    idx.build_index(chunks, tmp_path / "embeddings", str(tmp_path / "qdrant"))
    assert len(calls) == 1

    write_chunks(chunks, [row("a"), row("b"), row("c")])
    assert idx.build_index(chunks, tmp_path / "embeddings", str(tmp_path / "qdrant")) == 3

    assert len(calls) == 2
    assert len(calls[1]) == 1

    store = VectorStore.open(str(tmp_path / "qdrant"))
    try:
        assert store.count() == 3
    finally:
        store.close()


def test_build_index_reuses_vectors_when_chunks_are_reordered(tmp_path, monkeypatch):
    import aifa_rag.index as idx

    chunks = tmp_path / "chunks.jsonl"
    write_chunks(chunks, [row("a"), row("b")])

    calls = []

    def fake_embed(texts, batch_size=32):
        calls.append(list(texts))
        return [[1.0, 0.0]] * len(texts)

    monkeypatch.setattr(idx, "embed_texts", fake_embed)

    idx.build_index(chunks, tmp_path / "embeddings", str(tmp_path / "qdrant"))
    write_chunks(chunks, [row("b"), row("a")])
    idx.build_index(chunks, tmp_path / "embeddings", str(tmp_path / "qdrant"))

    assert len(calls) == 1


def test_build_index_reuses_cache_after_dedupe_filter(tmp_path, monkeypatch):
    import aifa_rag.index as idx

    chunks = tmp_path / "chunks.jsonl"
    write_chunks(chunks, [row("a"), row("b"), row("c")])

    calls = []

    def fake_embed(texts, batch_size=32):
        calls.append(list(texts))
        return [[1.0, 0.0]] * len(texts)

    monkeypatch.setattr(idx, "embed_texts", fake_embed)

    idx.build_index(chunks, tmp_path / "embeddings", str(tmp_path / "qdrant"))
    write_chunks(chunks, [row("a"), row("c")])
    n = idx.build_index(chunks, tmp_path / "embeddings", str(tmp_path / "qdrant"))

    assert n == 2
    assert len(calls) == 1
    store = VectorStore.open(str(tmp_path / "qdrant"))
    try:
        assert store.count() == 2
    finally:
        store.close()


def test_missing_api_key_is_reported(tmp_path, monkeypatch):
    import aifa_rag.embeddings as emb
    import aifa_rag.index as idx

    chunks = tmp_path / "chunks.jsonl"
    write_chunks(chunks, [row("a")])
    monkeypatch.delenv("OPENROUTER_API_KEY", raising=False)
    monkeypatch.setattr(emb.config, "BASE_DIR", tmp_path)

    with pytest.raises(emb.EmbeddingError, match="OPENROUTER_API_KEY"):
        idx.build_index(chunks, tmp_path / "embeddings", str(tmp_path / "qdrant"))


def test_build_index_reembeds_when_chunk_text_changes(tmp_path, monkeypatch):
    import aifa_rag.index as idx

    chunks = tmp_path / "chunks.jsonl"
    write_chunks(chunks, [row("a", "1", "testo v1"), row("b", "2", "stabile")])

    calls = []

    def fake_embed(texts, batch_size=32):
        calls.append(list(texts))
        return [[1.0, 0.0]] * len(texts)

    monkeypatch.setattr(idx, "embed_texts", fake_embed)

    idx.build_index(chunks, tmp_path / "embeddings", str(tmp_path / "qdrant"))
    assert len(calls) == 1
    assert len(calls[0]) == 2

    # Stesso chunk_id "a" ma testo modificato: deve ri-embeddare solo "a".
    write_chunks(chunks, [row("a", "1", "testo v2 aggiornato"), row("b", "2", "stabile")])
    idx.build_index(chunks, tmp_path / "embeddings", str(tmp_path / "qdrant"))
    assert len(calls) == 2
    assert len(calls[1]) == 1
    assert "testo v2 aggiornato" in calls[1][0]


def test_write_qdrant_remote_uses_versioned_collection_and_alias_swap(tmp_path, monkeypatch):
    import inspect

    import numpy as np
    from qdrant_client import QdrantClient

    import aifa_rag.index as idx

    assert "change_aliases_operations" in inspect.signature(
        QdrantClient.update_collection_aliases
    ).parameters

    events = []

    class FakeAlias:
        def __init__(self, alias_name, collection_name):
            self.alias_name = alias_name
            self.collection_name = collection_name

    class FakeClient:
        def collection_exists(self, name):
            return False

        def create_collection(self, collection_name, vectors_config):
            events.append(("create", collection_name))

        def create_payload_index(self, collection_name, field_name, field_schema):
            events.append(("index", collection_name, field_name))

        def upsert(self, collection_name, points):
            events.append(("upsert", collection_name, len(points)))

        def count(self, collection_name, exact=True):
            class _Res:
                count = 2

            return _Res()

        def get_aliases(self):
            class _Resp:
                aliases = [FakeAlias("farmaci_v1", "farmaci_v1__old")]

            return _Resp()

        def update_collection_aliases(self, change_aliases_operations):
            events.append(("swap", len(change_aliases_operations)))

        def close(self):
            events.append(("close",))

    monkeypatch.setattr(idx, "connect", lambda location, api_key="": FakeClient())

    written, physical = idx._write_qdrant(
        [row("a"), row("b")],
        np.asarray([[1.0, 0.0], [0.0, 1.0]], dtype=np.float32),
        "https://qdrant.example.invalid",
        api_key="secret",
        collection="farmaci_v1",
        chunks_digest="abcdef123456",
    )

    assert written == 2
    assert physical.startswith("farmaci_v1__")
    assert physical.endswith("_abcdef12")
    assert ("create", physical) in events
    assert ("swap", 2) in events
    assert ("close",) in events
