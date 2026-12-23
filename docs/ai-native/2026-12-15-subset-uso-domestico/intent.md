# Intent — subset "uso domestico" AIFA

- Autore: Pino per Salvatore Ucchino, 2026-12-15.
- Problema: catalogo attuale 610 foglietti / 452 farmaci da campione casuale
  stratificato; include oncologici, vaccini, anestetici e altri farmaci non
  domestici, mentre mancano molti farmaci da casa.
- Esito: catalogo circoscritto e pulito — tutti i senza-ricetta (OTC/SOP) +
  cronici domiciliari per ATC, target 1.800 farmaci, con potatura dei già
  indicizzati fuori filtro (150). Riconoscibile da: dataset rigenerato,
  conteggi aggiornati, test verdi.
- Vincoli: nessun deploy, commit, push o reindex Qdrant di produzione senza
  autorizzazione esplicita di Salvatore; artefatti generati solo via pipeline;
  domande eval su farmaci potati rimosse senza sostituti (decisione sua,
  2026-12-15).
- Non-obiettivi: scaricare tutti i ~12.600 farmaci AIFA; modificare la
  pipeline di chunking; toccare copy di sicurezza o scenari.
