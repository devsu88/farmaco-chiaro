# Plan: sicurezza runtime, proxy Next.js, ricerca home lessicale e retrieval ibrido (P1)

Data: 2026-12-10. Branch: `fix/runtime-security-and-search` (basato su `fix/medical-safety-p0`).

## File coinvolti

### Artefatti SDLC
- `docs/ai-native/2026-12-10-runtime-security-and-search/{intent.md,spec.md,plan.md}`

### Backend
- `backend/app/config.py` — `_float_env`, `ONLINE_EMBEDDING_TIMEOUT`, `ONLINE_EMBEDDING_MODEL`, `LOG_HASH_SALT`, `CRON_SECRET`, `INTERNAL_PROXY_SECRET`, `CACHE_MAX_BYTES`, `RATE_LIMIT_SEARCH_SEMANTIC`, commento `RETRIEVAL_MODE` allineato a `AGENTS.md`.
- `backend/app/llm.py` — parsing sicuro `LLM_TIMEOUT` tramite `_int_env`.
- `backend/app/schemas.py` — `ChatMessage.ruolo: Literal["utente", "assistente"]`, `TTSRequest` spostato qui e allineato a `TTS_MAX_CHARS`.
- `backend/services/online_embeddings.py` [NEW] — client embedding runtime fast-fail, pooled `httpx.Client`, cooldown limitato con lock, validazione chiave e parsing JSON sicuro.
- `backend/services/embeddings.py` — delega `embed_query` a `online_embeddings`, cache normalizzata case-insensitive.
- `backend/services/retrieval.py` — `_load()` protetto da `threading.Lock`, indice invertito lessicale precomputato per ricerca home `<10 ms`, ranking `Nome > PA > Sez. 1 Indicazioni`, `cerca_farmaci(..., semantic=False)`, `cerca()` con vero RRF ibrido (`_fuse_rrf`) + BM25 `b=0.75` + section-aware boost + fix `query_espansa`.
- `backend/services/cache.py` — `_atomic_write` thread-safe (`NamedTemporaryFile` + `os.replace`) e eviction LRU entro `CACHE_MAX_BYTES`.
- `backend/services/tts.py` — parsing sicuro env `_int_env`, rimozione leak dettagli grezzi upstream in `TTSError`.
- `backend/app/observability.py` — middleware ASGI puro (CORS + `X-Request-ID` anche sui 500, JSONL singolo su `stdout`, `X-Request-ID` sanitizzato, `client_hash` con `LOG_HASH_SALT`).
- `backend/app/rate_limit.py` — `RequestBodyLimitMiddleware` ASGI (blocca chunked > `MAX_REQUEST_BYTES`), `SlidingWindowLimiter` con `max_keys` LRU + purge su deny, fix `client_ip()`, verifica opzionale `INTERNAL_PROXY_SECRET`, bucket `"search_semantic"`.
- `backend/app/main.py` — `lifespan` (pre-warm + chiusura client), `/health` e `/ready` `async def`, fix `503` `/ready` senza leak interni, ordine middleware ASGI corretto.
- `backend/app/routes/{search,farmaci,rag,scenari,tts}.py` — validazione path ID, `?semantic=true` rate-limited su `/api/search`, auth opzionale `CRON_SECRET` e status `503` su `/api/rag/keepalive` vuoto, rimozione leak CLI/KeyError, `TTSRequest` da `schemas.py`.
- `backend/.env.example` — allineato alle variabili realmente lette.

### Frontend
- `frontend/next.config.ts` [NEW] — `poweredByHeader: false`, `output` condizionale `standalone`, security headers HTTP.
- `frontend/src/lib/backend.ts` — `validateRouteId`, `readBoundedJsonBody`, `x-vercel-forwarded-for`, `x-internal-proxy-secret`, `AbortSignal.any`, `Cache-Control: no-store`, fix `proxyAudio`.
- `frontend/src/app/api/**/route.ts` — uso di `validateRouteId`, `readBoundedJsonBody`, `request` propagato ovunque, `CRON_SECRET` su `/api/rag/keepalive`, whitelist query params su `/api/search`, `maxDuration` su route lente.

### Test
- `backend/tests/test_retrieval.py` — aggiornamento test ibrido RRF + `cerca_farmaci` lessicale di default + test ranking `"mal di testa febbre"` / `"mal di denti"` + test `query_espansa` + performance.
- `backend/tests/test_online_embeddings.py` [NEW] — test timeout breve, cooldown limitato, parsing JSON invalido, chiave placeholder.
- `backend/tests/test_rate_limit.py`, `test_api_limits.py`, `test_observability.py`, `test_api.py` — test `max_keys` LRU, `client_ip` su `","`, 413 chunked, 500 con CORS + `X-Request-ID` + JSONL valido, `X-Request-ID` sanitizzato, `client_hash` con salt, `CRON_SECRET` keepalive, path ID validation, `ChatMessage.ruolo` invalido.

## Ordine di esecuzione

1. Artefatti SDLC (`intent.md`, `spec.md`, `plan.md`).
2. `config.py`, `online_embeddings.py`, `embeddings.py`, `retrieval.py`, `chat_graph.py`, `routes/search.py`.
3. `observability.py`, `rate_limit.py`, `cache.py`, `main.py`, `schemas.py`, `llm.py`, `services/tts.py`, `routes/{farmaci,rag,scenari,tts}.py`, `.env.example`.
4. `frontend/next.config.ts`, `frontend/src/lib/backend.ts`, tutte le route `frontend/src/app/api/**/route.ts`.
5. Test backend + `make check` + verifica live proxy e browser Playwright (Chrome headless).
