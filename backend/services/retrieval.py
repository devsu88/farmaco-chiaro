"""Retrieval sui fogli illustrativi.

Interfaccia pubblica:
- ``cerca(query, farmaco_id, limite, query_intento)``
- ``cerca_farmaci(query, limite, semantic=False)``
- ``blocchi_per_farmaco(farmaco_id)``
- ``trova_blocco(blocco_id)``
- ``warmup()``

Guida, chat e scenari usano retrieval ibrido BM25 + Qdrant fuso con Reciprocal
Rank Fusion e section-aware boost (con fallback istantaneo a BM25 se Qdrant o
gli embedding non rispondono). La ricerca live della home è puramente lessicale
su indice invertito precomputato (< 10 ms, nessuna chiamata embedding su
keystroke come richiesto da AGENTS.md), con modalità semantica opzionale solo
quando esplicitamente richiesta.
"""
from __future__ import annotations

import difflib
import json
import logging
import math
import re
import threading
from collections import Counter
from typing import Any

from app import farmaci
from app.config import CHUNKS_FILE, DOCUMENTO_FILE, RETRIEVAL_MODE

logger = logging.getLogger(__name__)

RRF_K = 60
BM25_K1 = 1.2
BM25_B = 0.75
TITLE_BOOST = 0.6
PHRASE_BOOST = 5.0

STOPWORDS = {
    "a", "al", "alla", "alle", "allo", "ai", "agli", "le", "la", "lo", "gli",
    "i", "e", "o", "un", "uno", "una", "di", "da", "del", "della", "delle",
    "dello", "dei", "degli", "in", "con", "su", "per", "tra", "fra", "che",
    "se", "è", "era", "sono", "si", "sì", "no", "mi", "ti", "ci", "vi",
    "posso", "devo", "quale", "come", "quando", "dove", "perche", "perché",
    "il", "questo", "questa", "quello", "quella", "cosa", "fare", "prendere",
    "medicinale", "farmaco", "foglietto", "illustrativo",
}

# Sinonimi clinici: il paziente dice "cuore", il foglio dice "cardiaco".
SINONIMI = {
    "cuore": ["cardiaco", "cardiaca", "cardiaci", "cardiache", "cardiopatia", "aritmia", "infarto", "ictus"],
    "cardiaco": ["cuore", "cardiaca", "cardiopatia"],
    "stomaco": ["addominale", "gastrico", "gastrica", "gastrointestinale", "nausea", "vomito"],
    "fegato": ["epatico", "epatica", "epatite"],
    "reni": ["renale", "renali"],
    "rene": ["renale", "renali", "reni"],
    "pressione": ["ipertensione", "ipotensione"],
    "mal di testa": ["cefalea", "emicrania"],
    "denti": ["dente", "dentale", "dentali", "odontoiatrico"],
    "dente": ["denti", "dentale", "dentali", "odontoiatrico"],
    "alcol": ["alcool", "alcolismo"],
    "incinta": ["gravidanza", "gestazione", "trimestre"],
    "gravidanza": ["incinta", "gestazione", "trimestre"],
    "allatta": ["allattamento", "allattare", "lattazione"],
    "bambino": ["bambini", "pediatrico", "pediatrica", "adolescente"],
    "bambini": ["bambino", "pediatrico", "pediatrica", "adolescente"],
    "sangue": ["emorragia", "sanguinamento", "piastrine"],
    "troppo": ["sovradosaggio", "eccessiva", "eccessivo", "overdose", "elevate"],
    "doppia": ["sovradosaggio", "eccessiva", "overdose", "dimenticanza"],
    "compressa": ["compresse"],
    "compresse": ["compressa"],
    "capsula": ["capsule"],
    "capsule": ["capsula"],
    "goccia": ["gocce"],
    "gocce": ["goccia"],
    "effetto": ["effetti"],
    "effetti": ["effetto"],
    "sintomo": ["sintomi"],
    "sintomi": ["sintomo"],
    "dose": ["dosi", "posologia", "dosaggio"],
    "dosi": ["dose", "posologia", "dosaggio"],
    "conserva": ["conservare", "conservi", "conservazione", "scadenza", "temperatura"],
    "conservare": ["conserva", "conservi", "conservazione", "scadenza", "temperatura"],
}

# Pesi di sezione per la ricerca in home: un sintomo cercato dall'utente deve
# premiare i farmaci indicati per quel sintomo (Sezione 1), non quelli che lo
# elencano tra gli effetti indesiderati o le avvertenze.
HOME_SECTION_WEIGHTS = {
    "indicazioni": 4.5,
    "posologia": 0.9,
    "avvertenze_e_controindicazioni": 0.25,
    "conservazione": 0.15,
    "effetti_indesiderati": 0.08,
    "composizione": 0.05,
}

# Regole leggere per section-aware boost in `cerca()` (risolve i miss "a cosa serve X?").
SECTION_INTENT_RULES: list[tuple[re.Pattern[str], set[str], set[str], float]] = [
    (
        re.compile(r"\b(a cosa serve|che cos|per cosa|indicat[oaie]|indicazioni)\b"),
        {"indicazioni"},
        set(),
        2.5,
    ),
    (
        re.compile(r"\b(dose|dosaggio|posologia|quante|quanto|ogni quante ore|come prendere|come usare|come assumere)\b"),
        {"posologia"},
        {"come_prendere", "dosi_elevate"},
        2.0,
    ),
    (
        re.compile(r"\b(gravidanza|incinta|allattamento|allattare|trimestre)\b"),
        set(),
        {"gravidanza", "allattamento"},
        2.5,
    ),
    (
        re.compile(r"\b(effetti indesiderati|effetti collaterali|reazioni avverse)\b"),
        {"effetti_indesiderati"},
        set(),
        2.0,
    ),
    (
        re.compile(r"\b(conserva\w*|conservi|scadenza|frigorifero)\b"),
        {"conservazione"},
        {"conservazione"},
        2.2,
    ),
    (
        re.compile(r"\b(interazion[ei]|altri medicinali|insieme a)\b"),
        set(),
        {"altri_medicinali"},
        2.0,
    ),
    (
        re.compile(r"\b(controindicazioni|non prendere|non usare|allergi\w*)\b"),
        set(),
        {"non_prenda"},
        1.8,
    ),
    (
        re.compile(r"\b(tropp[oaie]|dose doppia|doppia dose|sovradosaggio|overdose|dose eccessiva|piu di quanto)\b"),
        set(),
        {"sovradosaggio", "dosi_elevate"},
        3.0,
    ),
]

TOKEN_RE = re.compile(r"[a-z0-9]+")
CLINICAL_SHORT_TOKENS = {"mg", "ml", "ui", "iv", "im", "sc", "d3", "b1", "b2", "b6", "b12"}
_ACCENT_TABLE = str.maketrans(
    "àáâäãåèéêëìíîïòóôöõùúûüçñ’‘`",
    "aaaaaaeeeeiiiiooooouuuucn'''",
)

_load_lock = threading.Lock()
_loaded = False
_chunks: list[dict[str, Any]] = []
_chunk_by_id: dict[str, dict[str, Any]] = {}
_chunks_per_farmaco_map: dict[str, list[dict[str, Any]]] = {}
_blocchi: dict[str, dict[str, Any]] = {}
_blocchi_per_farmaco: dict[str, list[dict[str, Any]]] = {}

# Indice invertito precomputato per la ricerca lessicale in home.
# Mappa token -> lista di (farmaco_id, section_weight, tf_normalized)
_home_postings: dict[str, list[tuple[str, float, float]]] = {}
_home_idf: dict[str, float] = {}
_home_meta: dict[str, dict[str, Any]] = {}
_vocabolario_suggerimenti: dict[str, str] = {}
_SUSPICIOUS_QUERY_RE = re.compile(r"[<>{};]|--|%_")


def _normalizza_testo(testo: str) -> str:
    """Minuscolo e rimozione diacritici in C (es. 'perché' -> 'perche', 'più' -> 'piu')."""
    return (testo or "").lower().translate(_ACCENT_TABLE)


def _tokenizza_raw(testo: str) -> list[str]:
    """Estrae tutti i token alfanumerici normalizzati (usato per nomi/indici)."""
    return TOKEN_RE.findall(_normalizza_testo(testo))


def tokenizza(query: str) -> list[str]:
    termini = [
        t
        for t in _tokenizza_raw(query)
        if t not in STOPWORDS
        and (len(t) > 2 or t.isdigit() or t in CLINICAL_SHORT_TOKENS)
    ]
    if termini:
        return termini
    raw = _normalizza_testo(query).strip()
    return [raw] if raw else []


def _precompute_chunk_tokens(chunks: list[dict[str, Any]]) -> None:
    """Precalcola i contatori di token per ogni chunk per BM25 a confine di parola."""
    for chunk in chunks:
        prefisso = str(chunk.get("contesto_prefisso") or "").strip()
        testo_raw = str(chunk.get("testo", ""))
        testo_indicizzato = f"{prefisso}\n{testo_raw}" if prefisso else testo_raw
        testo_norm = _normalizza_testo(testo_indicizzato)
        titolo_norm = _normalizza_testo(
            " ".join(
                str(chunk.get(campo, ""))
                for campo in ("sezione_titolo", "sottosezione_titolo")
            )
        )
        tokens = _tokenizza_raw(testo_norm)
        chunk["_text_norm"] = testo_norm
        chunk["_token_counts"] = Counter(tokens)
        chunk["_doc_len"] = len(tokens) or 1
        chunk["_title_tokens"] = set(_tokenizza_raw(titolo_norm))


def _build_home_index(chunks: list[dict[str, Any]]) -> tuple[
    dict[str, list[tuple[str, float, float]]],
    dict[str, float],
    dict[str, dict[str, Any]],
]:
    """Costruisce l'indice invertito precomputato per farmaco (una volta allo startup)."""
    # Per ogni coppia (token, farmaco_id) teniamo i top-2 punteggi pesati per sezione
    # invece della somma su 30+ chunk (evita che bugiardini lunghi con molti effetti
    # collaterali superino i farmaci con il sintomo in Sezione 1).
    best_per_token_drug: dict[str, dict[str, list[tuple[float, float]]]] = {}
    indicazioni_text_by_drug: dict[str, list[str]] = {}

    for chunk in chunks:
        farmaco_id = chunk.get("farmaco_id", "")
        if not farmaco_id:
            continue
        sez_key = chunk.get("sezione_key") or ""
        weight = HOME_SECTION_WEIGHTS.get(sez_key, 0.35)
        if sez_key == "indicazioni":
            indicazioni_text_by_drug.setdefault(farmaco_id, []).append(
                chunk.get("_text_norm", "")
            )

        counts: Counter[str] = chunk.get("_token_counts", Counter())
        doc_len = chunk.get("_doc_len", 1)
        norm_len = 1.0 - BM25_B + BM25_B * (doc_len / 120.0)
        for token, occ in counts.items():
            if token in STOPWORDS or (
                len(token) <= 2 and not token.isdigit() and token not in CLINICAL_SHORT_TOKENS
            ):
                continue
            tf = (occ * (BM25_K1 + 1.0)) / (occ + BM25_K1 * norm_len)
            weighted = tf * weight
            per_drug = best_per_token_drug.setdefault(token, {})
            top = per_drug.get(farmaco_id)
            if top is None:
                per_drug[farmaco_id] = [(weighted, weight)]
            elif len(top) == 1:
                top.append((weighted, weight))
                if top[1][0] > top[0][0]:
                    top[0], top[1] = top[1], top[0]
            elif weighted > top[0][0]:
                top[1] = top[0]
                top[0] = (weighted, weight)
            elif weighted > top[1][0]:
                top[1] = (weighted, weight)

    all_drugs = farmaci.all()
    n_drugs = len(all_drugs) or 1
    postings: dict[str, list[tuple[str, float, float]]] = {}
    idf: dict[str, float] = {}
    for token, per_drug in best_per_token_drug.items():
        df = len(per_drug)
        idf[token] = math.log(1.0 + (n_drugs - df + 0.5) / (df + 0.5))
        postings[token] = [
            (
                fid,
                top[0][1],
                top[0][0] + (0.15 * top[1][0] if len(top) > 1 else 0.0),
            )
            for fid, top in per_drug.items()
        ]

    meta: dict[str, dict[str, Any]] = {}
    for f in all_drugs:
        nome_norm = _normalizza_testo(f.nome)
        pa_norm = _normalizza_testo(f.principio_attivo)
        ind_text = " ".join(indicazioni_text_by_drug.get(f.id, ()))
        ind_tokens = _tokenizza_raw(ind_text)
        meta[f.id] = {
            "farmaco": f,
            "nome_norm": nome_norm,
            "nome_tokens": _tokenizza_raw(nome_norm),
            "pa_norm": pa_norm,
            "pa_tokens": _tokenizza_raw(pa_norm),
            "indicazioni_spaced": f" {' '.join(ind_tokens)} " if ind_tokens else "",
            "indicazioni_tokens": set(ind_tokens),
        }

    return postings, idf, meta


def _build_suggestion_vocab() -> dict[str, str]:
    vocab: dict[str, str] = {}
    for item in farmaci.all():
        parole_nome: list[str] = []
        for parola in item.nome.split():
            if any(ch.isdigit() for ch in parola):
                break
            pulita = parola.strip(",.;:()/-")
            if not pulita:
                continue
            parole_nome.append(pulita)
            if len(parole_nome) >= 2:
                break
        if parole_nome:
            primo = parole_nome[0]
            k_primo = _normalizza_testo(primo)
            if len(k_primo) >= 4 and k_primo not in vocab:
                vocab[k_primo] = primo[0].upper() + primo[1:].lower()
            if len(parole_nome) >= 2:
                coppia = " ".join(parole_nome)
                k_coppia = _normalizza_testo(coppia)
                if len(k_coppia) >= 5 and k_coppia not in vocab:
                    vocab[k_coppia] = coppia.title()
        for pa in item.principi_attivi or (
            [item.principio_attivo] if item.principio_attivo else []
        ):
            pa_clean = pa.strip()
            k_pa = _normalizza_testo(pa_clean)
            if len(k_pa) >= 4 and k_pa not in vocab:
                vocab[k_pa] = pa_clean[0].upper() + pa_clean[1:].lower()
    return vocab


def suggerisci_farmaco(query: str) -> str | None:
    """Suggerisce il nome/principio attivo più vicino per refusi (es. 'takipirina' -> 'Tachipirina')."""
    raw = (query or "").strip()
    if len(raw) < 3 or _SUSPICIOUS_QUERY_RE.search(raw):
        return None
    query_norm = _normalizza_testo(raw).strip()
    if len(query_norm) < 3 or not any(ch.isalpha() for ch in query_norm):
        return None
    _load()
    if not _vocabolario_suggerimenti:
        return None
    matches = difflib.get_close_matches(
        query_norm,
        _vocabolario_suggerimenti.keys(),
        n=1,
        cutoff=0.72,
    )
    if not matches:
        return None
    migliore = _vocabolario_suggerimenti[matches[0]]
    return None if migliore.lower() == query_norm else migliore


def _load() -> None:
    global _loaded, _chunks, _chunk_by_id, _blocchi, _blocchi_per_farmaco
    global _chunks_per_farmaco_map, _home_postings, _home_idf, _home_meta, _vocabolario_suggerimenti

    if _loaded:
        return

    with _load_lock:
        if _loaded:
            return

        chunks: list[dict[str, Any]] = []
        if CHUNKS_FILE.exists():
            chunks = [
                json.loads(line)
                for line in CHUNKS_FILE.read_text(encoding="utf-8").splitlines()
                if line.strip()
            ]
        _precompute_chunk_tokens(chunks)

        blocchi: dict[str, dict[str, Any]] = {}
        per_farmaco: dict[str, list[dict[str, Any]]] = {}
        if DOCUMENTO_FILE.exists():
            for line in DOCUMENTO_FILE.read_text(encoding="utf-8").splitlines():
                if not line.strip():
                    continue
                row = json.loads(line)
                blocchi[row["blocco_id"]] = row
                per_farmaco.setdefault(row["farmaco_id"], []).append(row)

        chunks_per_farmaco: dict[str, list[dict[str, Any]]] = {}
        for chunk in chunks:
            chunks_per_farmaco.setdefault(chunk.get("farmaco_id", ""), []).append(chunk)

        postings, idf, meta = _build_home_index(chunks)
        vocab = _build_suggestion_vocab()

        # Popoliamo tutti i dizionari prima di impostare `_loaded = True`
        # così nessun thread osserva stato parziale.
        _chunks = chunks
        _chunk_by_id = {chunk["chunk_id"]: chunk for chunk in chunks}
        _blocchi = blocchi
        _blocchi_per_farmaco = per_farmaco
        _chunks_per_farmaco_map = chunks_per_farmaco
        _home_postings = postings
        _home_idf = idf
        _home_meta = meta
        _vocabolario_suggerimenti = vocab
        _loaded = True


def warmup() -> None:
    """Precarica gli artefatti e gli indici in memoria allo startup."""
    _load()


def blocchi_per_farmaco(farmaco_id: str) -> list[dict[str, Any]]:
    _load()
    return list(_blocchi_per_farmaco.get(farmaco_id, []))


def trova_blocco(blocco_id: str) -> dict[str, Any] | None:
    _load()
    return _blocchi.get(blocco_id)


def _chunks_per_farmaco(farmaco_id: str) -> list[dict[str, Any]]:
    _load()
    return _chunks_per_farmaco_map.get(farmaco_id, [])


def espandi_sinonimi(query: str) -> str:
    query_norm = _normalizza_testo(query)
    extra: list[str] = []
    for chiave, sinonimi in SINONIMI.items():
        if re.search(rf"(?<!\w){re.escape(chiave)}(?!\w)", query_norm):
            extra.extend(s for s in sinonimi if s not in query_norm and s not in extra)
    return f"{query} {' '.join(extra)}".strip() if extra else query


def _idf(termini: list[str], documenti: list[dict[str, Any]]) -> dict[str, float]:
    n_docs = len(documenti) or 1
    valori: dict[str, float] = {}
    for termine in termini:
        df = sum(
            1
            for doc in documenti
            if termine in doc.get("_token_counts", {})
            or termine in doc.get("_title_tokens", set())
        )
        valori[termine] = math.log(1 + (n_docs - df + 0.5) / (df + 0.5))
    return valori


def _section_boost(query_norm: str, doc: dict[str, Any]) -> float:
    sez_key = doc.get("sezione_key") or ""
    sub_key = doc.get("sottosezione_key") or ""
    boost = 0.0
    for pattern, sezioni_target, sub_target, peso in SECTION_INTENT_RULES:
        if pattern.search(query_norm):
            if (sezioni_target and sez_key in sezioni_target) or (
                sub_target and sub_key in sub_target
            ):
                boost += peso
    return boost


def _score_bm25(
    query_frase: str,
    termini: list[str],
    documenti: list[dict[str, Any]],
) -> list[tuple[float, dict[str, Any]]]:
    if not documenti:
        return []

    # Supporta anche documenti sintetici passati nei test senza precalcolo.
    if "_token_counts" not in documenti[0]:
        _precompute_chunk_tokens(documenti)

    idf = _idf(termini, documenti)
    avgdl = sum(doc.get("_doc_len", 1) for doc in documenti) / len(documenti) or 1.0
    query_norm = _normalizza_testo(query_frase).strip()
    scored: list[tuple[float, dict[str, Any]]] = []

    for doc in documenti:
        counts: Counter[str] = doc["_token_counts"]
        title_tokens: set[str] = doc["_title_tokens"]
        doc_len = doc["_doc_len"]
        norm_len = 1.0 - BM25_B + BM25_B * (doc_len / avgdl)

        punteggio = 0.0
        for termine in termini:
            occorrenze = counts.get(termine, 0)
            if occorrenze:
                punteggio += idf[termine] * (
                    occorrenze * (BM25_K1 + 1.0) / (occorrenze + BM25_K1 * norm_len)
                )
            if termine in title_tokens:
                punteggio += idf[termine] * TITLE_BOOST
        if query_norm and query_norm in doc["_text_norm"]:
            punteggio += PHRASE_BOOST
        if punteggio > 0:
            punteggio += _section_boost(query_norm, doc)
            scored.append((punteggio, doc))

    scored.sort(key=lambda item: item[0], reverse=True)
    return scored


def _chunk_to_result(
    chunk: dict[str, Any],
    score_bm25: float = 0.0,
    score_dense: float = 0.0,
) -> dict[str, Any]:
    _load()
    blocco = _blocchi.get(chunk.get("blocco_id", ""), {})
    return {
        "blocco_id": chunk.get("blocco_id", ""),
        "farmaco_id": chunk.get("farmaco_id", ""),
        "documento": blocco.get("documento", ""),
        "sezione": blocco.get("sezione", chunk.get("sezione_titolo", "")),
        "paragrafo": blocco.get("paragrafo", chunk.get("sottosezione_titolo", "")),
        "sezione_key": blocco.get("sezione_key") or chunk.get("sezione_key"),
        "sottosezione_key": blocco.get("sottosezione_key") or chunk.get("sottosezione_key"),
        "testo": blocco.get("testo") or chunk.get("testo", ""),
        "chunk_id": chunk.get("chunk_id", ""),
        "chunk": chunk.get("testo", ""),
        "contesto_prefisso": chunk.get("contesto_prefisso", ""),
        "score_bm25": round(score_bm25, 4),
        "score_dense": round(score_dense, 4),
        "score": round(max(score_bm25, score_dense * 10), 4),
    }


def _dedupe_per_blocco(results: list[dict[str, Any]]) -> list[dict[str, Any]]:
    visti: dict[str, dict[str, Any]] = {}
    for risultato in results:
        blocco_id = risultato.get("blocco_id")
        if not blocco_id or blocco_id in visti:
            continue
        visti[blocco_id] = risultato
    return list(visti.values())


def _bm25_chunks(
    query: str,
    chunks: list[dict[str, Any]],
    limite: int,
    query_intento: str | None = None,
) -> list[dict[str, Any]]:
    query_frase = query_intento or query
    query_combinata = f"{query} {query_intento}".strip() if query_intento and query_intento != query else query
    query_espansa = espandi_sinonimi(query_combinata)
    scored = _score_bm25(query_frase, tokenizza(query_espansa), chunks)
    risultati = [
        _chunk_to_result(chunk, score_bm25=punteggio)
        for punteggio, chunk in scored[: max(limite * 3, limite)]
    ]
    return _dedupe_per_blocco(risultati)[:limite]


def _fuse_rrf(
    bm25_results: list[dict[str, Any]],
    dense_results: list[dict[str, Any]],
    limite: int,
    query_intento: str = "",
) -> list[dict[str, Any]]:
    punteggi: dict[str, float] = {}
    per_id: dict[str, dict[str, Any]] = {}

    for rank, risultato in enumerate(bm25_results):
        blocco_id = risultato["blocco_id"]
        punteggi[blocco_id] = punteggi.get(blocco_id, 0.0) + 1.0 / (RRF_K + rank + 1)
        per_id[blocco_id] = dict(risultato)

    for rank, denso in enumerate(dense_results):
        blocco_id = denso["blocco_id"]
        punteggi[blocco_id] = punteggi.get(blocco_id, 0.0) + 1.0 / (RRF_K + rank + 1)
        if blocco_id in per_id:
            per_id[blocco_id]["score_dense"] = round(denso.get("score_dense", 0.0), 4)
            per_id[blocco_id]["chunk_id_dense"] = denso.get("chunk_id", "")
        else:
            per_id[blocco_id] = dict(denso)

    query_norm = _normalizza_testo(query_intento).strip()
    for blocco_id, risultato in per_id.items():
        bonus = 0.0
        if query_norm:
            sb = _section_boost(query_norm, risultato)
            if sb > 0:
                # Piccolo bonus RRF (equivalente a ~1-2 posizioni) per disambiguare
                # domande generiche tipo "a cosa serve X?".
                bonus = min(0.012, sb * 0.004)
        risultato["score_rrf"] = round(punteggi[blocco_id] + bonus, 6)
        risultato["score"] = round(
            max(
                risultato.get("score_bm25", 0.0),
                risultato.get("score_dense", 0.0) * 10,
            ),
            4,
        )

    return sorted(per_id.values(), key=lambda item: item["score_rrf"], reverse=True)[:limite]


def _dense_results(
    query: str,
    farmaco_id: str | None,
    limite: int,
) -> list[dict[str, Any]]:
    try:
        from services import vector_store

        hits = vector_store.query_dense(
            query,
            farmaco_id=farmaco_id,
            n_results=max(limite * 3, 30),
        )
    except Exception:
        logger.warning("Retrieval denso non disponibile", exc_info=True)
        return []

    _load()
    risultati: list[dict[str, Any]] = []
    for hit in hits:
        chunk = _chunk_by_id.get(hit.get("chunk_id", ""))
        if chunk is None:
            continue
        risultati.append(
            _chunk_to_result(
                chunk,
                score_dense=float(hit.get("score_dense", 0.0)),
            )
        )
    return _dedupe_per_blocco(risultati)[:limite]


def cerca(
    query: str,
    farmaco_id: str,
    limite: int = 5,
    query_intento: str | None = None,
) -> list[dict[str, Any]]:
    """Restituisce i blocchi più pertinenti per un foglio illustrativo.

    In modalità ``semantic`` esegue retrieval ibrido BM25 + Qdrant fuso con
    Reciprocal Rank Fusion (degradando istantaneamente a BM25 se Qdrant o gli
    embedding non rispondono). Nei test ``RETRIEVAL_MODE=bm25`` usa solo BM25.
    """
    query_base = query.strip()
    intento = (query_intento or query_base).strip()
    query_combinata = (
        f"{query_base} {intento}".strip()
        if intento and intento != query_base
        else query_base
    )
    testo_query = espandi_sinonimi(query_combinata)

    bm25_results = _bm25_chunks(
        query_base,
        _chunks_per_farmaco(farmaco_id),
        limite=max(limite * 2, 20),
        query_intento=intento,
    )

    if RETRIEVAL_MODE != "bm25":
        dense_results = _dense_results(testo_query, farmaco_id, limite=max(limite * 2, 20))
        if dense_results:
            if bm25_results:
                return _fuse_rrf(
                    bm25_results,
                    dense_results,
                    limite=limite,
                    query_intento=intento,
                )
            return dense_results[:limite]

    return bm25_results[:limite]


def _match_prefix_words(query_tokens: list[str], target_tokens: list[str]) -> bool:
    """True se ogni token della query è prefisso di almeno una parola del target."""
    if not query_tokens or not target_tokens:
        return False
    return all(any(tw.startswith(qt) for tw in target_tokens) for qt in query_tokens)


def _match_exact_words(query_tokens: list[str], target_tokens: list[str]) -> bool:
    if not query_tokens or not target_tokens:
        return False
    target_set = set(target_tokens)
    return all(qt in target_set for qt in query_tokens)


def _farmaci_lessicali(query: str) -> list[dict[str, Any]]:
    """Ricerca lessicale rapida (<10 ms) su indice invertito precomputato."""
    _load()
    raw_query = (query or "").strip()
    if _SUSPICIOUS_QUERY_RE.search(raw_query):
        return []
    query_norm = _normalizza_testo(raw_query).strip()
    if len(query_norm) < 2 or not any(ch.isalpha() for ch in query_norm):
        return []

    raw_tokens = _tokenizza_raw(query_norm)
    termini_query = tokenizza(query_norm)
    termini_espansi = tokenizza(espandi_sinonimi(query_norm))
    termini_extra = [t for t in termini_espansi if t not in set(termini_query)]
    termini_alfa = {t for t in termini_query if any(ch.isalpha() for ch in t)}
    termini_extra_alfa = {t for t in termini_extra if any(ch.isalpha() for ch in t)}

    punteggi: dict[str, float] = {}
    match_indicazioni: dict[str, bool] = {}
    match_alfa: set[str] = set()

    # 1. Lookup O(postings) nell'indice invertito (sinonimi pesati 0.65 vs query originale).
    for termine, peso_termine in [(t, 1.0) for t in termini_query] + [
        (t, 0.65) for t in termini_extra
    ]:
        idf = _home_idf.get(termine, 0.0)
        if idf <= 0:
            continue
        is_alfa = termine in termini_alfa or termine in termini_extra_alfa
        for farmaco_id, top_weight, score_tf in _home_postings.get(termine, ()):
            punteggi[farmaco_id] = punteggi.get(farmaco_id, 0.0) + idf * score_tf * peso_termine
            if is_alfa:
                match_alfa.add(farmaco_id)
            if top_weight >= HOME_SECTION_WEIGHTS["indicazioni"]:
                match_indicazioni[farmaco_id] = True

    # 2. Match gerarchico su nome farmaco, principio attivo e frase esatta in Sezione 1.
    risultati: list[dict[str, Any]] = []
    candidati = set(punteggi.keys())

    query_spaced = f" {' '.join(raw_tokens)} " if raw_tokens else ""

    termini_query_set = set(termini_query)
    generic_brand_words = {
        "acido", "acqua", "soluzione", "crema", "gocce", "compresse",
        "capsule", "polvere", "sciroppo", "spray", "gel", "sodio", "calcio",
        "potassio", "magnesio", "ferro", "vitamina", "vaccino", "elettrolitica",
    }

    # Include anche farmaci con match su nome o principio attivo anche se la
    # query è un prefisso breve (es. "tachi", "ibup") o una domanda che nomina
    # il farmaco (es. "Cialis ha interazioni con altri medicinali?").
    for farmaco_id, info in _home_meta.items():
        nome_norm = info["nome_norm"]
        pa_norm = info["pa_norm"]
        nome_tokens = info["nome_tokens"]
        pa_tokens = info["pa_tokens"]

        is_nome_exact = bool(raw_tokens) and (
            nome_norm.startswith(query_norm) or _match_exact_words(raw_tokens, nome_tokens)
        )
        is_nome_prefix = bool(raw_tokens) and _match_prefix_words(raw_tokens, nome_tokens)
        is_nome_mentioned = (
            len(termini_query) >= 2
            and bool(nome_tokens)
            and len(nome_tokens[0]) >= 4
            and not nome_tokens[0].isdigit()
            and nome_tokens[0] not in generic_brand_words
            and nome_tokens[0] in termini_query_set
        )
        is_pa_exact = bool(raw_tokens) and (
            pa_norm.startswith(query_norm) or _match_exact_words(raw_tokens, pa_tokens)
        )
        is_pa_prefix = (
            bool(raw_tokens)
            and all(len(t) >= 3 or t.isdigit() for t in raw_tokens)
            and _match_prefix_words(raw_tokens, pa_tokens)
        )

        # Se la query contiene parole alfabetiche ma questo farmaco ha matchato
        # solo una cifra isolata (es. "1") senza match su nome/PA/parole, scartalo.
        ha_match_strutturale = is_nome_prefix or is_nome_mentioned or is_pa_prefix
        if not ha_match_strutturale:
            if farmaco_id not in candidati:
                continue
            if termini_alfa and farmaco_id not in match_alfa:
                continue

        score = punteggi.get(farmaco_id, 0.0)
        ind_spaced = info["indicazioni_spaced"]
        ind_tokens = info["indicazioni_tokens"]

        # Boost frase esatta nelle indicazioni (es. "mal di testa", "mal di denti").
        frase_in_indicazioni = False
        if len(query_norm) >= 4 and ind_spaced:
            if query_spaced and query_spaced in ind_spaced:
                score += 45.0
                frase_in_indicazioni = True
            elif len(termini_query) >= 2:
                trovati_ind = sum(1 for t in termini_query if t in ind_tokens)
                if trovati_ind == len(termini_query):
                    score += 30.0
                    frase_in_indicazioni = True
                elif trovati_ind > 0:
                    score += 8.0 * trovati_ind

        motivo = "Corrispondenza nei testi del foglio illustrativo"
        if is_nome_exact:
            score += 120.0
            motivo = "Corrispondenza nel nome del farmaco"
        elif is_nome_prefix:
            score += 80.0
            motivo = "Corrispondenza nel nome del farmaco"
        elif is_pa_exact:
            score += 70.0
            motivo = "Corrispondenza nel principio attivo"
        elif is_pa_prefix:
            score += 50.0
            motivo = "Corrispondenza nel principio attivo"
        elif is_nome_mentioned:
            score += 65.0
            motivo = "Corrispondenza nei testi e nel titolo del foglio illustrativo"
        elif frase_in_indicazioni or match_indicazioni.get(farmaco_id):
            motivo = "Corrispondenza nelle indicazioni del foglio illustrativo"

        if score <= 0:
            continue

        farmaco = info["farmaco"]
        score = max(0.1, score + farmaci.bonus_formulazione_ricerca(farmaco, query_norm))
        risultati.append(
            {
                "id": farmaco_id,
                "nome": farmaco.nome,
                "principio_attivo": farmaco.principio_attivo,
                "score": round(score, 2),
                "motivo": motivo,
                "n_formulazioni": len(farmaci.per_drug_id(farmaco.drug_id)) or 1,
            }
        )

    return risultati


def _dense_farmaci(query: str, massimo: int = 30) -> list[tuple[str, float]]:
    """Aggrega i chunk semantici per foglio, mantenendo l'ordine di ranking."""
    try:
        from services import vector_store

        hits = vector_store.query_dense(
            espandi_sinonimi(query),
            farmaco_id=None,
            n_results=120,
        )
    except Exception:
        logger.warning("Ricerca semantica dei farmaci non disponibile", exc_info=True)
        return []

    visti: dict[str, float] = {}
    for hit in hits:
        farmaco_id = str(hit.get("farmaco_id") or "")
        if not farmaco_id or farmaco_id in visti:
            continue
        if farmaci.get(farmaco_id) is None:
            continue
        visti[farmaco_id] = float(hit.get("score_dense", 0.0))
        if len(visti) >= massimo:
            break
    return list(visti.items())


def _fuse_farmaci(
    lessicali: list[dict[str, Any]],
    densi: list[tuple[str, float]],
    limite: int,
) -> list[dict[str, Any]]:
    """Unisce ranking lessicale e semantico con Reciprocal Rank Fusion."""
    fusi: dict[str, dict[str, Any]] = {}

    for rank, risultato in enumerate(
        sorted(lessicali, key=lambda item: item["score"], reverse=True)
    ):
        fusi[risultato["id"]] = {
            "risultato": dict(risultato),
            "rrf": 1.0 / (RRF_K + rank + 1),
            "rank_lex": rank,
        }

    for rank, (farmaco_id, punteggio_denso) in enumerate(densi):
        farmaco = farmaci.get(farmaco_id)
        if farmaco is None:
            continue
        voce = fusi.get(farmaco_id)
        if voce is None:
            voce = {
                "risultato": {
                    "id": farmaco_id,
                    "nome": farmaco.nome,
                    "principio_attivo": farmaco.principio_attivo,
                    "score": round(punteggio_denso * 100, 2),
                    "motivo": (
                        "Corrispondenza nel contenuto del foglio "
                        "(ricerca semantica)"
                    ),
                    "n_formulazioni": len(farmaci.per_drug_id(farmaco.drug_id)) or 1,
                },
                "rrf": 0.0,
                "rank_lex": None,
            }
            fusi[farmaco_id] = voce
        elif (
            voce["rank_lex"] is not None
            and voce["rank_lex"] >= limite
            and "nome del farmaco" not in voce["risultato"]["motivo"]
            and "principio attivo" not in voce["risultato"]["motivo"]
        ):
            voce["risultato"]["motivo"] = (
                "Corrispondenza nel contenuto del foglio (ricerca semantica)"
            )
        voce["rrf"] += 1.0 / (RRF_K + rank + 1)

    for voce in fusi.values():
        motivo = voce["risultato"]["motivo"]
        bonus = 0.0
        if "nome del farmaco" in motivo:
            bonus = 0.06
        elif "principio attivo" in motivo:
            bonus = 0.04
        voce["chiave"] = bonus + voce["rrf"]

    ordinati = sorted(
        fusi.values(),
        key=lambda voce: (voce["chiave"], voce["risultato"]["score"]),
        reverse=True,
    )
    return [voce["risultato"] for voce in ordinati][:limite]


def cerca_farmaci(
    query: str,
    limite: int = 10,
    semantic: bool = False,
) -> list[dict[str, Any]]:
    """Cerca su tutti i fogli: puramente lessicale di default (AGENTS.md).

    La ricerca semantica su Qdrant/OpenRouter si attiva solo quando richiesta
    esplicitamente (``semantic=True``) e ``RETRIEVAL_MODE != "bm25"``.
    """
    if not query.strip():
        return []

    lessicali = _farmaci_lessicali(query)
    if not semantic or RETRIEVAL_MODE == "bm25":
        lessicali.sort(key=lambda item: item["score"], reverse=True)
        return lessicali[:limite]

    densi = _dense_farmaci(query)
    if not densi:
        lessicali.sort(key=lambda item: item["score"], reverse=True)
        return lessicali[:limite]
    return _fuse_farmaci(lessicali, densi, limite=limite)


def reset_cache() -> None:
    """Utile nei test quando gli artefatti vengono rigenerati."""
    global _loaded, _chunks, _chunk_by_id, _chunks_per_farmaco_map
    global _blocchi, _blocchi_per_farmaco, _home_postings, _home_idf, _home_meta, _vocabolario_suggerimenti
    with _load_lock:
        _loaded = False
        _chunks = []
        _chunk_by_id = {}
        _chunks_per_farmaco_map = {}
        _blocchi = {}
        _vocabolario_suggerimenti = {}
        _blocchi_per_farmaco = {}
        _home_postings = {}
        _home_idf = {}
        _home_meta = {}
