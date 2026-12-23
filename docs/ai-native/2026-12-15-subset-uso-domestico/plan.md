# Plan — integrazione subset (eseguita nel cloud, 2026-12-15)

1. Copia `sample.jsonl` e 1.503 testi nuovi; fetch pipeline per i 297 già
   in catalogo (295 ok, 2 in 404: Berny 037943, Dicolev 046166).
2. Potatura: testi/Markdown dei 150 non presenti nel clone cloud
   (gitignored); elenco archiviato in `_archivio-potati/` fuori consegna.
   Sulla macchina di Salvatore vanno spostati fuori da `text/` e
   `markdown/` prima di rigenerare, o il glob li reinclude.
3. Eval qa.jsonl: 30 -> 27 domande.
4. `aifa_rag.cli markdown` + `dataset`: 2.482 foglietti, 46.833 chunk,
   14.443 sezioni, 42.018 blocchi documento; 1.737 drug_id in registro.
5. `TOTALE_FARMACI` e assert 610 -> 2.482, commento corretto.
6. Test backend pytest (RETRIEVAL_MODE=bm25). Frontend non eseguito nel
   cloud (npm install): da verificare in locale.
7. Reindex Qdrant e deploy: NON eseguiti, in attesa di autorizzazione.

## Esecuzione locale (2026-12-18)

- Archiviati in `_archivio-potati-uso-domestico/` i 150 potati del pacchetto,
  19 residui markdown fuori dal nuovo `sample.jsonl` (5 con 7 foglietti) e i
  markdown dei 2 foglietti AIFA 404 (Berny `037943`, Dicolev `046166`).
- Dataset rigenerato: 2.482 foglietti, 47.392 chunk, 14.442 sezioni, 42.505
  blocchi, 1.737 drug_id; scarto chunk/blocchi rispetto al cloud dovuto ai
  markdown conservati localmente dei 297 senza testo.
- Fix in `services/scenari.py`: le frasi con pattern esclusi (es. "portata dei
  bambini") vengono tagliate dagli estratti scenario.
- Test ricerca sintomi aggiornato (con approvazione): principi attivi
  analgesici comuni invece dei brand Tachipirina/Aspirina.
- `make test`: 408 test backend e 51 frontend verdi, ESLint ok.
