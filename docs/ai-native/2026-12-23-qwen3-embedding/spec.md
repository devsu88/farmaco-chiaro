# Spec — migrazione embedder a Qwen3-Embedding-8B @ 1536

Deriva da `intent.md`. Requisiti numerati e verificabili.

## Requisiti

1. **Modello di default.** `EMBEDDING_MODEL` (`aifa_rag/config.py`) e
   `ONLINE_EMBEDDING_MODEL` (`app/config.py`) passano a
   `qwen/qwen3-embedding-8b`. Entrambi restano override-abili via env.
2. **Dimensione richiesta.** Nuova configurazione `EMBEDDING_DIMENSIONS`
   (default `1536`, env `EMBEDDING_DIMENSIONS`; `0` = non inviare il
   parametro). La richiesta a OpenRouter include `"dimensions": N` quando
   `N > 0`, sia offline (`aifa_rag/embeddings.py`) sia online
   (`services/online_embeddings.py`).
3. **Coerenza dimensioni.** Il percorso online usa la stessa dimensione
   dell'indice (`ONLINE_EMBEDDING_DIMENSIONS`, default `1536`): una query
   embeddata a 4096 contro un indice a 1536 romperebbe la ricerca denso.
4. **Formato query Qwen.** Per i modelli la cui id inizia con `qwen/`, le
   query (non i documenti) vengono prefissate con l'istruzione canonica
   MTEB: `Instruct: Given a web search query, retrieve relevant passages
   that answer the query\nQuery: {testo}`. Per gli altri modelli il testo
   passa invariato. Applicato in `aifa_rag/query.py` (eval offline) e in
   `services/online_embeddings.py` (runtime).
5. **Cache invalidata per modello e dimensione.** La cache esiste già il
   controllo su `manifest["model"]`; si aggiunge `"dimensions"` al manifest
   e si resetta la cache anche se la dimensione configurata cambia. Questo
   evita un `ValueError` criptico a metà run invece di un reset pulito.
6. **Documenti senza prefisso.** La pipeline di indicizzazione
   (`index.py → _embedding_text → embed_texts`) non va toccata: i documenti
   Qwen3 si embeddano senza istruzione.
7. **Fallback BM25 intatto.** Nessuna modifica a `vector_store.py`: gli
   errori di `embed_query_online` degradano già a BM25.

## Design

- `aifa_rag/embeddings.py`: `_embed_batch` aggiunge `dimensions` al body;
  nuova funzione `format_query(testo, model)` esportata per i due percorsi
  query.
- `aifa_rag/config.py`: default modello + `EMBEDDING_DIMENSIONS`.
- `app/config.py`: default modello online + `ONLINE_EMBEDDING_DIMENSIONS`.
- `backend/.env.example`: documenta `EMBEDDING_MODEL` e
  `EMBEDDING_DIMENSIONS`.

## Flusso dati (invariato)

`chunks.jsonl` → `contextualize` → embed (Qwen3-8B, 1536, senza prefisso) →
cache content-hash → collection Qdrant cosine normalizzata → swap alias.
Query runtime/eval → `format_query` → embed → ricerca coseno.

## Rischi e mitigazioni

| Rischio | Mitigazione |
|---|---|
| OpenRouter rifiuta `dimensions` per qualche provider | Pre-flight su chiamata singola; fallback: dimensione nativa 4096 (solo `EMBEDDING_DIMENSIONS=0`) |
| Rate limit del tier a pagamento sconosciuto | Retry/backoff esistenti + 429 gestiti; il processo riparte dalla cache |
| Vettori incoerenti con l'indice | Req. 3 e 5: dimensione nel manifest cache e nella meta dell'indice |
| Qualità italiana peggiore di Nemotron | `make eval` su qa.jsonl prima del commit; rollback = alias precedente conservato |

## Criteri di accettazione (comandi esatti)

1. `cd backend && uv run pytest -q tests/test_embeddings.py tests/test_online_embeddings.py tests/test_query.py` → verde.
2. Pre-flight: script singola chiamata → `OK, dimensione 1536`.
3. Sanity semantica: 3 query italiane su Mobic → il chunk posologia di Mobic al primo posto per similarità coseno (verifica a mano dell'output).
4. `make index` → log finale senza errori; `backend/data/rag/index_meta.json` con `model=qwen/qwen3-embedding-8b`, `dim=1536`, `count=47392`, `farmaci=2482`... farmaci conteggiati come `farmaco_id` distinti (vedi `index.py`).
5. `make eval` su qa.jsonl → MRR non peggiore della baseline BM25-only.
6. `make test` e `python3 scripts/check_ai_native.py` verdi.

## Aree di attenzione

- Modificare `backend/tests/` scatta l'approvazione: i test toccati sono
  solo quelli dell'embedder, il contratto medico non cambia.
- `index_meta.json` è generato: non si modifica a mano.
- Produzione: richiede aggiornamento env Vercel + deploy autorizzato —
  esplicitamente fuori da questa sessione.
