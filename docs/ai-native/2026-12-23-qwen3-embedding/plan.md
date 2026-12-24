# Plan — migrazione embedder a Qwen3-Embedding-8B @ 1536

Spec in `spec.md` dello stesso giorno. Ordine di lavoro; ogni passaggio
con la propria verifica.

## Passi

1. **Test failing prima del codice (TDD)**
   - `tests/test_embeddings.py`: il body della richiesta contiene
     `dimensions: 1536`; `format_query` aggiunge `Instruct:/Query:` solo
     per modelli `qwen/` e lascia il testo invariato per gli altri.
   - `tests/test_online_embeddings.py`: payload con `dimensions` e query
     formattata quando il modello è Qwen.
   - `tests/test_query.py`: la query passa da `format_query`.
   - Verifica: `uv run pytest -q tests/test_embeddings.py tests/test_online_embeddings.py tests/test_query.py` → rosso per il motivo atteso.
2. **Implementazione**
   - `aifa_rag/config.py`: default `qwen/qwen3-embedding-8b`, aggiunta
     `EMBEDDING_DIMENSIONS` (default 1536).
   - `aifa_rag/embeddings.py`: `dimensions` nel body se > 0; `format_query`.
   - `aifa_rag/query.py`: usa `format_query` sul testo query.
   - `aifa_rag/index.py`: `dimensions` nel manifest cache + reset se
     cambia (req. 5).
   - `app/config.py`: default online Qwen + `ONLINE_EMBEDDING_DIMENSIONS`.
   - `services/online_embeddings.py`: `dimensions` nel payload +
     `format_query` sull'input.
   - `backend/.env.example`: documenta le due variabili.
   - Verifica: stessa pytest → verde; `make test` completo verde.
3. **Pre-flight API (costa <$0,01)**
   - Chiamata singola via `embed_texts(["prova"], batch_size=1)` →
     dimensione 1536.
   - Se 400/parametro non supportato: decisione registrata qui (fallback
     nativo 4096 e `EMBEDDING_DIMENSIONS=0`).
4. **Sanity semantica (costa <$0,01)**
   - Embed di 3 query italiane (es. "Qual è la dose del Mobic?") e dei
     chunk Mobic posologia + distrattori; il chunk giusto deve vincere
     per similarità coseno.
5. **Indicizzazione completa (~$0,25, 30-90 min stimati)**
   - `make index` in background; progresso leggendo
     `data/rag/embeddings/index.json` (non logga a stream).
   - Al termine: log senza errori, conteggio punti coerente
     (47.392), alias `farmaci_v1` swapped, `index_meta.json` aggiornato.
6. **Eval e verifica finale**
   - `make eval` su qa.jsonl → confronto con baseline BM25-only.
   - `make test`, `python3 scripts/check_ai_native.py`.
   - Commit (codice + test + artefatti + `index_meta.json` rigenerato).
7. **Post (fuori sessione, con autorizzazione)**
   - env Vercel: `EMBEDDING_MODEL`, `EMBEDDING_DIMENSIONS`,
     `CHAT_MODEL` invariato; deploy manuale + `make smoke`.

## Raggio del blast

- Codice: solo il percorso embedding (offline e online). Retrieval,
  chunking, cache e scenari non si toccano.
- Dati: la cache locale (45.148 vettori nemotron) viene resettata
  automaticamente dal controllo model/dimensions — è prevista e pagata
  nella stima (ricalcolo completo 47.392 chunk).
- Produzione: nessuna modifica finché non si deploya; l'indice Qdrant
  remoto viene pubblicato via alias atomico, la collection precedente
  resta per rollback.

## Prova finale

- `make index` → completato, `index_meta.json`: model
  `qwen/qwen3-embedding-8b`, dim 1536, count 47392.
- `make eval` su qa.jsonl (27 domande) → confronto con baseline BM25-only.
- `make test` verde, `check_ai_native.py` OK.

## Esito (2026-12-23)

- `make index`: 47.392 chunk indicizzati su Qdrant remoto; alias `farmaci_v1`
  → collection fisica `farmaci_v1__20261223102939_cbd3c007`; `index_meta.json`
  con model `qwen/qwen3-embedding-8b`, dim 1536, farmaci 2482. Cache
  precedente (45.148 vettori nemotron) invalidata automaticamente e
  ricostruita da zero, come previsto.
- Pre-flight API: vettori a 1536 dimensioni confermati.
- Sanity semantica (Mobic vs distrattori): PASS.
- Eval su qa.jsonl (k=5, 27 domande):
  - denso Qwen3-8B: recall@5 1.000, MRR 0.975, 0 fallimenti
  - runtime ibrido (RETRIEVAL_MODE=semantic): recall@5 1.000, MRR 0.954
  - baseline BM25-only (RETRIEVAL_MODE=bm25): recall@5 1.000, MRR 0.886
  - il criterio di accettazione (MRR non peggiore della baseline) è
    superato con margine.
- `make test`: 417 backend + 51 frontend verdi; `check_ai_native.py` OK.
- Costi sostenuti: ~$0,25 (indicizzazione completa + pre-flight + eval),
  in linea con la stima.

## Post-incidente (2026-12-24)

- **Run duplicato per processo orfano**: l'interruzione del primo lancio di
  `make index` ha terminato solo il wrapper `make`; il processo Python è
  sopravvissuto e ha corso in parallelo al rilancio. Due run completati a
  ~2 min di distanza hanno creato due collection fisiche gemelle
  (`farmaci_v1__20261223102725_cbd3c007` e `farmaci_v1__20261223102939_cbd3c007`).
  L'alias `farmaci_v1` e `index_meta.json` puntano alla `...102939...`,
  quella verificata dall'eval; la `...102725...` è un duplicato orfano da
  eliminare. Costo extra: ~$0,17 di doppio embedding.
- **Cache locale invalidata manualmente**: i due processi hanno scritto in
  concorrenza su `data/rag/embeddings/` (94.528 righe con allineamento
  non verificabile; il check dimensioni passava comunque e avrebbe
  prodotto un indice silenziosamente corrotto al prossimo run). Cache
  azzerata: il prossimo `make index` re-embedda da zero (~$0,17).
  L'indice Qdrant attivo non ne è coinvolto: ogni run ha caricato i
  vettori dalla propria matrice in memoria, e l'eval ha validato la
  collection pubblicata.
- **Collection nemotron eliminata dall'utente** (2026-12-24):
  `farmaci_v1__20261212093724_c05bf56a` rimossa da Qdrant. Il rollback
  del cambio embedder non è più "ripristino alias" ma "revert del commit
  + re-index" (irrilevante in pratica: il provider nemotron free resta
  degradato e l'indice vecchio era costruito sul dataset precedente).
- Lezione operativa: per fermare `make index` va terminato il processo
  Python figlio, non solo `make`.

## Deploy di produzione (2026-12-24, autorizzato dall'utente)

- Env Vercel aggiornate: `EMBEDDING_MODEL` → `qwen/qwen3-embedding-8b`
  (Production + Preview, Config; prima era `nvidia/nemotron-3.5-embed-1b:free`
  e avrebbe sovrascritto il nuovo default di codice), aggiunta
  `EMBEDDING_DIMENSIONS=1536` (Config). `RETRIEVAL_MODE=semantic` invariato.
  CLI Vercel aggiornata 65.12.1 → 69.10.0.
- Deploy manuale `vercel --prod` → `farmaco-chiaro-rmqsp7ge5`, alias
  `farmaco-chiaro.vercel.app`.
- Verifica post-deploy:
  - `/api/health`: healthy, commit `af3c954f…` = HEAD
  - `/api/rag/status`: mode semantic, farmaci 2482, indice
    qwen3-embedding-8b @1536, 47.392 punti, Qdrant available
  - `make smoke`: 7/7 controlli superati
  - Ricerca semantica end-to-end (`/api/search?…&semantic=true`): Mobic
    in cima ai risultati, nessun fallback
  - Scan errori log (`level:error`, ultima ora): zero
- Rollback disponibile: `vercel rollback` al deployment precedente
  (BM25-only, comunque funzionante); il rollback disattiva l'assegnazione
  automatica del dominio finché non si ripristina con `vercel promote`.

## Rollback

- Alias Qdrant: la collection fisica precedente è conservata dallo swap;
  `vercel rollback` o rimozione alias manuale.
- Codice: revert del commit; la cache si ricostruisce da sola perché il
  modello nel manifest non corrisponde più.
- Il provider nemotron free resta comunque DEGRADED: il rollback è
  solamente "tornare a BM25-only denso rotto", non uno stato desiderabile.
