# Plan: integrità dataset AIFA, warning-preserving chunking, citazioni/guida e alias swap Qdrant

Data: 2026-12-11. Branch: `fix/aifa-dataset-and-chunking` (basato su `fix/accessibility-ux-and-tts` `5e1a1d6`).

## File coinvolti

### Artefatti SDLC
- `docs/ai-native/2026-12-11-aifa-dataset-and-chunking/{intent.md,spec.md,plan.md}`

### Pipeline `aifa_rag`
- `backend/aifa_rag/config.py` — `CHUNK_MIN_CHARS = 20`, `QUARANTINE_FILE = DATA_DIR / "rag_quarantine.jsonl"`.
- `backend/aifa_rag/manifest.py` — `validate_leaflet_coherence(meta, foglio, text)` con normalizzazione token e lista stopword farmaceutiche.
- `backend/aifa_rag/markdown.py` — fix `SECTION_LINE`, esclusione TOC in `split_sections`, fix off-by-one `PAGE_MARKER` in `LeafletText.body`, continuazioni bullet con iniziale maiuscola, `_clean_line` non distruttiva su parole brevi legittime, `_render_table` senza commenti HTML né code fence.
- `backend/aifa_rag/chunk.py` — pulizia fence legacy in `parse_markdown`, conservazione preambolo H1→H2, `merge_units` warning-preserving (lead-in accorpato ai bullet + propagazione `contesto_prefisso` su continuazioni), `recursive_split` a confini di parola/frase senza tagliare numeri/decimali.
- `backend/aifa_rag/cli.py` — quarantena automatica in `_select_leaflets` con export `rag_quarantine.jsonl`, flag `--mode` su `eval`.
- `backend/aifa_rag/index.py` — cache embedding content-hashed (`text_hash`), `_write_qdrant` zero-downtime con collection versionata e alias swap atomico su server Qdrant remoto.
- `backend/aifa_rag/evaluate.py` — aggiunta `evaluate_runtime()` sul retrieval runtime (`services/retrieval.py`).

### Servizi Backend & Eval
- `backend/services/retrieval.py` — inclusione `contesto_prefisso` in `_precompute_chunk_tokens` e `_chunk_to_result`, sinonimi morfologici aggiuntivi.
- `backend/services/citazioni.py` — regex `@lru_cache` precompilate, soglia frasi `>= 8` char, `finestra_dose` tollerante a `"non superare"` con posologia positiva, `estrai_estratto` bilanciato avanti/indietro, `valida_fonte` con casing originale.
- `backend/services/guida.py` — priorità `blocco_id not in usati`, regex precompilata, rimozione `_scegli_deterministica`.
- `backend/services/scheda.py` — esecuzione parallela con `ThreadPoolExecutor`, guard `testi=[]`, deduplicazione fonti.
- `backend/eval/qa.jsonl` — fix quesito `Augmentin` posologia e sostituzione `Clasteon 026372` (quarantenato) con `Aspirina 004763`.

### Artefatti generati (solo via `make dataset`) & Allineamento Frontend/Test
- `backend/data/rag/{chunks.jsonl,sections.jsonl,documento.jsonl,farmaci.json}` — rigenerati tramite `make dataset`.
- `.gitignore` — esclusione del report di quarantena locale `backend/data/rag_quarantine.jsonl`.
- `frontend/src/lib/farmaci-comuni.ts` — `TOTALE_FARMACI = 610`.
- `backend/tests/test_api.py`, `backend/tests/test_registry.py`, `backend/tests/test_chunk.py`, `backend/tests/test_citazioni.py`, `backend/tests/test_guida.py`, `backend/tests/test_scheda.py`, `backend/tests/test_index.py`, `backend/tests/test_evaluate.py` + `backend/tests/test_markdown_pipeline.py` [NEW].

## Ordine di esecuzione

1. Artefatti SDLC in `docs/ai-native/2026-12-11-aifa-dataset-and-chunking/`.
2. `config.py`, `manifest.py`, `markdown.py`, `chunk.py`, `cli.py`.
3. `citazioni.py`, `guida.py`, `scheda.py`, `retrieval.py`, `index.py`, `evaluate.py`.
4. Esecuzione `make dataset` + audit quantitativo del catalogo rigenerato + aggiornamento `farmaci-comuni.ts` e `eval/qa.jsonl`.
5. Test unitari e di regressione + verifica completa `make check` e aggiornamento `walkthrough.md`.
