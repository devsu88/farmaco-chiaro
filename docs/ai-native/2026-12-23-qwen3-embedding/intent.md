# Intent — migrare l'embedder a Qwen3-Embedding-8B

- **Autore**: Salvatore Uccino (decisione discussa e approvata in sessione del 2026-12-23)
- **Data**: 2026-12-23

## Il problema, a parole di chi lo ha visto

Il provider embedding OpenRouter `nvidia/nemotron-3.5-embed-1b:free` è in
stato `DEGRADED function cannot be invoked` dal 18/12/2026 (verificato
l'ultima volta il 23/12 alle 08:24). L'indicizzazione Qdrant del subset
"uso domestico" (2.482 foglietti / 47.392 chunk, commit 7b501b1) è bloccata
a 45.148 vettori su 47.392 da cinque giorni: il tier free non offre alcuna
SLA e nessuna stima di ripristino.

## Risultato proposto e come sappiamo di averlo raggiunto

Sostituire l'embedder con `qwen/qwen3-embedding-8b` a 1536 dimensioni
(MRL), endpoint a pagamento ($0,01/M token) con quattro provider upstream.
Il risultato è raggiunto quando:

1. una chiamata singola all'API restituisce vettori a 1536 dimensioni;
2. `make index` completa 47.392 chunk senza errori e aggiorna l'alias
   Qdrant `farmaci_v1` con swap atomico;
3. `make eval` su `backend/eval/qa.jsonl` non regredisce rispetto alla
   baseline BM25-only;
4. `/api/rag/status` riporta il nuovo modello e il conteggio atteso.

## Utenti e sistemi coinvolti

- Utenti finali: ricerca denso-ibrida nella chat del frontend (persone
  anziane, caregiver — vedi AGENTS.md).
- Sistemi: pipeline `aifa_rag` (indicizzazione offline), percorso query
  online (`services/online_embeddings.py`), Qdrant remoto, account
  OpenRouter (richiede credito: ricarica consigliata $5).
- Produzione: variabili d'ambiente Vercel `EMBEDDING_MODEL` da aggiornare
  solo con autorizzazione esplicita, in un deploy successivo.

## Vincoli

- Il fallback BM25 in assenza di Qdrant/embedding resta intatto.
- Costo one-off stimato ~$0,25; runtime ~$0,02/mese.
- Storage Qdrant: ~310 MB per la nuova collection (picco ~420 MB durante
  lo swap, poi la vecchia si può eliminare).
- Query-side: Qwen3 raccomanda il formato `Instruct:/Query:` per le query;
  i documenti si embeddano senza prefisso.

## Non-obiettivi

- Non si cambia il modello chat/semplificazione (`nvidia/nemotron-3-ultra`):
  decisione separata, da valutare con eval dedicata.
- Non si cambia la strategia di chunking né il catalogo dei farmaci.
- Non si deploya produzione da questa sessione.

## Domande aperte

- OpenRouter passa davvero `dimensions: 1536` a tutti i provider di
  Qwen3-8B? Lo verifica il pre-flight; se fallisse si passa al nativo 4096
  (storage ~776 MB, qualità identica).
