# Spec: integrità dataset AIFA, warning-preserving chunking, citazioni/guida e alias swap Qdrant

Data: 2026-12-11. Riferimento: `docs/ai-native/2026-12-11-aifa-dataset-and-chunking/intent.md`.

## Requisiti

1. **Validatore coerenza Manifest ↔ Foglietto (`aifa_rag/chunk.py`, `aifa_rag/cli.py`, `aifa_rag/manifest.py`)**
   - Funzione deterministica `validate_leaflet_coherence(meta, foglio, text) -> tuple[bool, str]` che verifica la presenza di almeno un token distintivo del `nome` oppure di almeno uno dei `principi_attivi` del manifest dentro `foglio` + contenuto del foglietto (escludendo forme farmaceutiche, sali comuni e nomi aziende generici).
   - Durante `make dataset` (`_select_leaflets`), i foglietti non coerenti vengono esclusi dagli artefatti runtime (`chunks.jsonl`, `sections.jsonl`, `documento.jsonl`, `farmaci.json`) e registrati in un log di quarantena non tracciato (`backend/data/rag_quarantine.jsonl`).
   - Verifica sul corpus locale (722 Markdown): i soli 11 foglietti corrotti (`026372/01..10` CLASTEON/DIBASE e `045314/01` EZETIMIBE/Fluconazolo) finiscono in quarantena; 0 falsi positivi sui restanti 610 foglietti validi.
2. **Parser Markdown (`aifa_rag/markdown.py`)**
   - `SECTION_LINE` riconosce anche separatori a spazi multipli (`1   Che cos'è`) e parentesi `1) Che cos'è` senza falsi positivi su dosaggi (`1 compressa`).
   - `split_sections()` esclude l'area dell'indice (`Contenuto di questo foglio:`) dai candidati body.
   - `LeafletText.body` emette `PAGE_MARKER` **prima** del testo di ciascuna pagina (risolvendo l'off-by-one su `<!-- page: N -->`).
   - `render_blocks()` preserva continuazioni di bullet indentate anche con iniziale maiuscola (es. sigle/nomi propri/farmaci) quando non sono intestazioni di sottosezione; `_clean_line()` non scarta parole brevi legittime (`non`, `ore`, `mg`, `ml`, ecc.), rimuovendo solo i watermark marginali noti; `_render_table()` non emette commenti `<!-- table: uncertain -->` né fence ```` ```text ````.
3. **Warning-Preserving Chunking & Pulizia Artefatti (`aifa_rag/chunk.py`, `aifa_rag/config.py`)**
   - `parse_markdown()` rimuove eventuali residui `<!-- table: uncertain -->` e fence ```` ```text ```` / ```` ``` ```` presenti nei Markdown storici (0 fence residue in `documento.jsonl` e `chunks.jsonl`), e preserva eventuale preambolo tra `# H1` e `## 1.`.
   - `CHUNK_MIN_CHARS` abbassato a `20` per non scartare brevi istruzioni di conservazione/avvertenza.
   - `merge_units()` mantiene ogni frase introduttiva di avvertenza/elenco (terminante con `:` o intestazione di frequenza `Molto comuni`, `Comuni`, `Non comuni`, `Rari`, `Molto rari`, `Non nota`) accorpata atomicamente ai bullet successivi: **0** confini `colon -> bullet` spezzati.
   - Quando un elenco puntato supera `CHUNK_TARGET_TOKENS` e si spezza su più chunk, il campo `contesto_prefisso` preserva l'intestazione lead-in sul chunk di continuazione, mantenendo al contempo `chunk.testo` sottostringa esatta di `documento[blocco_id]` (invariante di evidenziazione). `contesto_prefisso` è propagato in `_embedding_text()` (`index.py`) e nella tokenizzazione BM25 / contesto di `services/retrieval.py`.
   - `recursive_split()` usa confini di parola/frase sia per lo split sia per l'overlap (mai troncare parole o numeri come `1000 mg` → `00 mg`, né spezzare decimali `0.5 mg`).
4. **Miglioramenti `citazioni.py`, `guida.py`, `scheda.py`, `retrieval.py`**
   - `citazioni.py`: regex `@lru_cache` precompilate in `_parola_presente()`; soglia `_frasi_con_offset()` ridotta a `8` caratteri; `finestra_dose()` ammette `"non superare"` quando nella stessa frase è presente una posologia positiva esplicita (mantenendo lo scarto di divieti puri `"Non superare la dose raccomandata."`); `estrai_estratto()` espande in modo bilanciato (alternando indietro e avanti); `valida_fonte()` restituisce lo span con il casing originale estratto dal blocco.
   - `guida.py`: preferenza primaria per `blocco_id not in usati` così i 4 passaggi della guida non riusino lo stesso blocco quando esistono alternative valide; regex di split precompilata a livello di modulo; rimozione del codice morto `_scegli_deterministica`.
   - `scheda.py`: esecuzione parallela di `guida` e `risolvi_scenario("dose_dimenticata")` via `ThreadPoolExecutor`, protezione da `testi=[]`, deduplicazione ordinata di `fonti`.
   - `retrieval.py`: incorporazione di `contesto_prefisso` nella tokenizzazione BM25 + estensione sinonimi morfologici di base (`compressa`/`compresse`, `capsula`/`capsule`, `goccia`/`gocce`, `effetto`/`effetti`, `sintomo`/`sintomi`, `dose`/`dosi`).
5. **Qdrant Alias Swap Zero-Downtime & Cache Embedding Content-Hashed (`aifa_rag/index.py`)**
   - Chiave cache embedding basata su `(chunk_id, sha256(_embedding_text(chunk)))`: ri-embedda automaticamente se il testo di un chunk cambia pur mantenendo lo stesso `chunk_id`, restando retrocompatibile con le voci legacy.
   - Su server Qdrant remoto (`http://`/`https://`), `_write_qdrant()` crea una collection fisica versionata (`{collection}__{timestamp}_{sha8}`), indicizza i payload, carica e verifica il conteggio punti, quindi esegue lo swap atomico dell'alias `{collection}` (gestendo la migrazione iniziale da collection diretta ad alias e salvando `physical_collection` in `index_meta.json`). In modalità embedded (test) mantiene la scrittura diretta sulla collection.
6. **Valutazione (`backend/eval/qa.jsonl`, `backend/aifa_rag/evaluate.py`, `cli.py`)**
   - Correzione dei 3 quesiti difettosi in `eval/qa.jsonl`: `Augmentin` posologia (`must_contain` reale del foglio) e sostituzione dei 2 quesiti su `Clasteon 026372` (quarantenato) con un farmaco valido del catalogo (`Aspirina 004763`).
   - Aggiunta di `evaluate_runtime(qa, k=5)` in `evaluate.py` + flag `--mode runtime|dense` in `cli.py eval` per valutare anche il vero retrieval runtime (`services/retrieval.py`).
7. **Allineamento contratti & conteggio catalogo**
   - Rigenerazione degli artefatti `backend/data/rag/{chunks,sections,documento}.jsonl` e `farmaci.json` esclusivamente tramite `make dataset`.
   - Aggiornamento del conteggio catalogo in `backend/tests/test_registry.py` (`610`) e `frontend/src/lib/farmaci-comuni.ts` (`TOTALE_FARMACI = 610`).

## Criteri di Accettazione

- `make dataset` completa senza errori, mette in quarantena esattamente gli 11 foglietti corrotti (`026372`, `045314`) lasciando `610` foglietti coerenti.
- Audit empirico sullo snapshot rigenerato:
  - `0` mismatch manifest↔foglietto;
  - `0` fence `<!-- table: uncertain -->` o ```` ```text ```` in `chunks.jsonl` e `documento.jsonl`;
  - `0` confini `colon -> bullet` spezzati; `100%` dei chunk di continuazione di liste bullet hanno `contesto_prefisso` valorizzato o lead-in interno;
  - `guida()` duplicate `blocco_id` drasticamente ridotti (da `48` verso `0`);
  - `test_golden_set.py` 14/14 e `evaluate_runtime` con Recall@5 `>= 0.90` anche in modalità BM25 offline;
  - `make check` esce con codice `0` (pytest + Vitest + ESLint + Ruff + Next.js build + `check_ai_native.py`).
