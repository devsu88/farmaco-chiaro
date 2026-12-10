# Intent: sicurezza runtime, proxy Next.js, ricerca home lessicale e retrieval ibrido (P1)

Autore: maintainer del progetto con supporto agente. Data: 2026-12-10. Stato: **approvato dall'utente il 2026-12-10** (Fase 2 / PR 2 della roadmap incrementale).

## Problema

L'audit del codice ha evidenziato criticità di sicurezza applicativa, privacy, affidabilità runtime e qualità della ricerca:

1. **Ricerca home lenta, imprecisa e in contraddizione con `AGENTS.md`**:
   - In produzione (`RETRIEVAL_MODE=semantic`), `GET /api/search` chiama gli embedding OpenRouter a ogni battitura senza rate limit né log, bruciando la quota 20 req/min e contraddicendo `AGENTS.md`.
   - `_farmaci_lessicali()` esegue una doppia scansione `O(N_chunks)` (~430 ms), usa matching a sottostringa (`"mal"` → `"normale"`/`"OBIMAL"`, `"ore"` → `"gastroresistenti"`) e somma tutti i chunk di tutte le sezioni: cercare `"mal di testa febbre"` o `"mal di denti"` restituisce in Top 3 **Mutabon Ansiolitico** (antipsicotico), **Xamamina** e **Obimal**.
2. **Embedding runtime bloccanti e retrieval ibrido scollegato**:
   - `services/embeddings.py` delega a `aifa_rag/embeddings.py` (client batch offline con `TIMEOUT=120s`, `RETRIES=8`, `time.sleep` senza limite superiore su `_cooldown_until` senza lock), rischiando saturazione dei thread e superamento di `PROXY_TIMEOUT_MS=100s`.
   - `_fuse_rrf()` in `services/retrieval.py` è codice morto (`cerca()` non fonde BM25 + Qdrant) e `query_intento or query` scarta la query espansa dall'LLM in `nodo_retrieval_espanso`.
3. **Middleware FastAPI, concorrenza, rate limiter e privacy**:
   - `@app.exception_handler(Exception)` sta su `ServerErrorMiddleware` fuori da CORS e `RequestLogMiddleware`: sui 500 spariscono `Access-Control-Allow-Origin` e `X-Request-ID`, i log vengono duplicati e i traceback multilinea rompono il formato JSONL.
   - `MAX_REQUEST_BYTES` si bypassa con `Transfer-Encoding: chunked` (manca `Content-Length`) e non copre tutte le POST.
   - `SlidingWindowLimiter` non ha cap di chiavi (crescita illimitata in RAM su IP spoofati), `client_ip()` ritorna `""` su `X-Forwarded-For: ","` e legge l'IP più a sinistra.
   - `client_hash` in `observability.py` usa SHA-256 senza salt su IPv4 (reversibile via rainbow table) e `X-Request-ID` viene riflesso senza sanitizzazione.
   - `retrieval._load()` e `cache._atomic_write()` hanno race condition multithread; manca FastAPI `lifespan` per warm-up e chiusura `QdrantClient`; `/health` e `/ready` sono sincroni `def`; vari errori espongono path/comandi CLI/errori upstream grezzi; `.env.example` documenta 3 variabili `EMBEDDING_*` ignorate dal codice.
4. **Vulnerabilità e bug nel proxy Next.js (`/api/*`)**:
   - Le 5 route `[id]` usano `encodeURIComponent(id)` senza validazione: `..` (`%2e%2e`) resta `..` consentendo path traversal di un segmento sull'URL backend.
   - Le 4 route POST fanno `await request.json()` senza `try/catch` né cap di dimensione (500 su JSON malformato e OOM prima del controllo 413 backend).
   - `GET /api/rag/keepalive` non verifica `CRON_SECRET` e ritorna `200` anche quando Qdrant è giù; `backend.ts` non combina `request.signal`, non usa `x-vercel-forwarded-for`, e in `proxyAudio` imposta `audio/wav` anche su risposte di errore prive di `content-type`.
   - Manca `frontend/next.config.ts` (zero header HTTP di sicurezza).

## Esito proposto

1. `GET /api/search` è **100% lessicale di default** con indice invertito precomputato in startup (`<10 ms`), ranking gerarchico (`Nome > Principio attivo > Sezione 1 Indicazioni >> resto`) e confine di parola: `"mal di testa febbre"` restituisce analgesici/antipiretici appropriati e mai psicofarmaci. Opzionale `?semantic=true` esplicito e rate-limited.
2. Gli embedding runtime usano un client dedicato `services/online_embeddings.py` fast-fail (`timeout=4s`, `retries=1`, `httpx.Client` pooled, cooldown limitato e thread-safe). `cerca()` combina davvero BM25 + Qdrant tramite `_fuse_rrf()` con **section-aware boost** e usa correttamente `query_espansa`.
3. Middleware ASGI puro su FastAPI per `RequestLog`, sanitizzazione `X-Request-ID`, limite streaming `MAX_REQUEST_BYTES` (anche su chunked), e gestione 500 interna a CORS con singola riga JSONL valida su `stdout`; `lifespan` con warm-up thread-safe e shutdown pulito; `LOG_HASH_SALT` per `client_hash`; `SlidingWindowLimiter` con cap di chiavi e gestione corretta degli header IP; `cache._atomic_write()` thread-safe con limite dimensione; nessun leak interno in `/ready`, `/documento`, `/tts`.
4. Proxy Next.js indurito (`validateRouteId`, `readBoundedJsonBody`, `CRON_SECRET` su `/api/rag/keepalive`, `x-vercel-forwarded-for`, `AbortSignal.any`, `proxyAudio` corretto, `Cache-Control: no-store`, `maxDuration` su LLM/TTS) e `frontend/next.config.ts` con security headers HTTP.

## Vincoli

- Nessuna modifica a `backend/data/rag/*` (nessun re-index Qdrant richiesto).
- Nessuna nuova dipendenza runtime.
- Compatibilità con i test deterministici `RETRIEVAL_MODE=bm25` e con `make check`.

## Non-obiettivi

- Rifacimento accessibilità WCAG/Alto Contrasto/useTTS/Vitest (PR 3).
- Rigenerazione dataset `make dataset` / quarantena 11 foglietti / 542 chunk orfani (PR 4).
- Docker/CI/packaging cleanup (PR 5).
