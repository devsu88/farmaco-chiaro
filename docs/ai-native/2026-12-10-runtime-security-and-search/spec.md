# Spec: sicurezza runtime, proxy Next.js, ricerca home lessicale e retrieval ibrido (P1)

Data: 2026-12-10. Riferimento: `docs/ai-native/2026-12-10-runtime-security-and-search/intent.md`.

## Requisiti

1. **Client Embedding Runtime Fast-Fail (`services/online_embeddings.py`, `services/embeddings.py`)**
   - Client separato da `aifa_rag/embeddings.py` con `httpx.Client` pooled (chiuso in shutdown), timeout configurabile `ONLINE_EMBEDDING_TIMEOUT` (default `4.0` s), max `1` retry (solo errori transitori brevi, mai `time.sleep` lungo), cooldown protetto da `threading.Lock` con tetto massimo `10` s, validazione API key coerente con `app/llm.py`, parsing JSON protetto (ogni errore diventa `EmbeddingError`).
   - Cache LRU query in `services/embeddings.py` normalizzata (`strip().lower()`).
2. **Ricerca Home Lessicale Precomputata & Ranking Sicuro (`services/retrieval.py`, `app/routes/search.py`)**
   - `cerca_farmaci(query, limite=10, semantic=False)` è puramente lessicale di default (rispetta `AGENTS.md`: zero chiamate OpenRouter su keystroke). Quando `semantic=True` (da `GET /api/search?q=...&semantic=true`, protetto da rate limit dedicato `"search_semantic"`), fonde con `_dense_farmaci()`.
   - Indice invertito precomputato una sola volta in `_load()` (protetto da `threading.Lock`), con tokenizzazione a confine di parola (preservando numeri e unità cliniche come `500`, `1000`, `mg`, `ml`, `d3` e normalizzando gli accenti) e sinonimi morfologici di base.
   - Ranking per farmaco basato sul **miglior punteggio** (non somma illimitata di tutti i chunk):
     - match esatto/prefisso/parola nel `nome` > `principio_attivo` > **Sezione 1 (`indicazioni`)** >> altre sezioni (con penalità forte per `effetti_indesiderati`/`composizione`/`eccipienti`), così `"mal di testa febbre"` e `"mal di denti"` restituiscono analgesici/antipiretici e non psicofarmaci o farmaci oncologici.
   - Fix `motivo` su fallback `principio_attivo` (non più etichettato come "nome del farmaco").
3. **Vero Retrieval Ibrido RRF + Section-Aware Boost + Fix `query_espansa` (`services/retrieval.py`, `graph/chat_graph.py`)**
   - `cerca()` in modalità `semantic` calcola **sia** BM25 (con normalizzazione lunghezza `b=0.75`, confine di parola e section-aware boost su `indicazioni`, `posologia`, `effetti_indesiderati`, `conservazione`, `avvertenze_e_controindicazioni`) **sia** `_dense_results()`, e li fonde davvero tramite `_fuse_rrf()`. Se Qdrant/embedding non rispondono, degrada istantaneamente al risultato BM25.
   - Fix `query_intento or query` in `cerca()` / `_bm25_chunks()` / `chat_graph.py:nodo_retrieval_espanso`: la `query` espansa dall'LLM viene effettivamente usata per la ricerca, mantenendo `query_intento` solo per boost/frase originale.
4. **Hardening FastAPI ASGI, Lifespan, Rate Limiter, Privacy & Cache**
   - `main.py`: aggiungere `lifespan` (pre-warm `farmaci`, `retrieval`, `scenari`; chiusura `vector_store.reset_client()` e `online_embeddings.close_client()`). Convertire `/health` e `/ready` in `async def`, proteggere `len(farmaci.all())` nel `try/except` e rimuovere path/eccezioni grezze dalle risposte `/ready`, `/documento`, `/tts`.
   - `observability.py`: sostituire `BaseHTTPMiddleware` con middleware ASGI puro (`RequestLogMiddleware`) posizionato **dentro** `CORSMiddleware` così anche gli errori `500` non gestiti emettono `Access-Control-Allow-Origin` e `X-Request-ID`, vengono loggati una sola volta come singola riga JSONL su `sys.stdout` (senza traceback appeso al record JSON), con `X-Request-ID` sanitizzato (`^[A-Za-z0-9._-]{1,64}$`) e `client_hash` calcolato con `LOG_HASH_SALT` (salt configurabile o generato per processo).
   - `rate_limit.py`:
     - Middleware ASGI puro `RequestBodyLimitMiddleware` che blocca sia `Content-Length > MAX_REQUEST_BYTES` sia body streaming `Transfer-Encoding: chunked` eccedenti `MAX_REQUEST_BYTES` su tutte le route POST/PUT/PATCH con HTTP `413`.
     - `SlidingWindowLimiter` con `max_keys` (default `10_000`, eviction LRU) e purge anche su hit rifiutati.
     - `client_ip()` coerente con `observability.py`: usa `x-vercel-forwarded-for`, poi `x-real-ip`, poi l'ultimo/primo IP valido non vuoto da `x-forwarded-for` (mai `""` su `","`), con fallback `request.client.host`.
     - Verifica opzionale di `INTERNAL_PROXY_SECRET` (`X-Internal-Proxy-Secret`) quando configurato in ambiente.
   - `cache.py`: `_atomic_write` thread-safe con file temporaneo unico (`tempfile.NamedTemporaryFile` + `os.replace`) e cap dimensione `CACHE_MAX_BYTES` (default 200 MB, eviction LRU best-effort).
   - `routes/rag.py`: verifica opzionale `CRON_SECRET` su `/api/rag/keepalive` (quando configurato) e HTTP `503` quando `qdrant_count == 0` (mantenendo il payload `{"ok": False, "qdrant_count": 0}`).
   - `routes/farmaci.py`, `routes/scenari.py`, `routes/tts.py`, `schemas.py`, `config.py`, `llm.py`, `.env.example`:
     - Validazione `Path(pattern=r"^[A-Za-z0-9_-]{1,64}$")` sui parametri `farmaco_id` / `scenario_id`.
     - `ChatMessage.ruolo: Literal["utente", "assistente"]`, `TTSRequest` spostato in `schemas.py` allineato a `TTS_MAX_CHARS`.
     - Parsing sicuro `_int_env`/`_float_env` su `QDRANT_TIMEOUT`, `LLM_TIMEOUT`, `TTS_*`, `ONLINE_EMBEDDING_TIMEOUT`.
     - Rimozione leak CLI/upstream (`farmaci.py:53`, `tts.py:139`, `scenari.py:28` senza apici `str(KeyError)`).
     - Allineamento `.env.example` alle variabili realmente lette.
5. **Hardening Proxy Next.js & Security Headers (`frontend/next.config.ts`, `frontend/src/lib/backend.ts`, `frontend/src/app/api/**`)**
   - `frontend/next.config.ts`: `poweredByHeader: false`, `output: process.env.NEXT_STANDALONE === "1" ? "standalone" : undefined`, security headers HTTP (`Content-Security-Policy`, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, `Strict-Transport-Security`).
   - `backend.ts`:
     - Helper `validateRouteId(id)` (`/^[A-Za-z0-9_-]{1,64}$/`) che blocca `.` / `..` / path traversal con HTTP `400`.
     - Helper `readBoundedJsonBody(request, maxBytes)` che gestisce JSON malformato (`400`) e payload > 2 MB (`413`) prima di inoltrare al backend.
     - Inoltro IP preferendo `x-vercel-forwarded-for` / `x-real-ip`, header `x-internal-proxy-secret` se configurato, `AbortSignal.any([request.signal, AbortSignal.timeout(PROXY_TIMEOUT_MS)])`, `Cache-Control: no-store` su risposte dinamiche.
     - Fix `proxyAudio`: `passthroughHeaders` con `application/json` sui `!res.ok`, passthrough `content-length`, rimozione `Cache-Control` inefficace su POST.
   - Tutte le route proxy passano `request` a `proxyToBackend`; `/api/search` inoltra solo `q` (e opzionale `semantic`); `/api/rag/keepalive` verifica `CRON_SECRET` quando configurato; `export const maxDuration = 60` su `/api/chat`, `/api/simplify`, `/api/tts`.

## Criteri di Accettazione

- `make check` verde (pytest + ruff + eslint + next build + `check_ai_native.py`).
- Verifica empirica ricerca home su 621 foglietti:
  - `cerca_farmaci("mal di testa febbre")` e `cerca_farmaci("mal di denti")` non restituiscono `Mutabon` / `Obimal` / `Xamamina` in Top 3, completano in `< 20 ms`, e non chiamano mai `vector_store.query_dense` di default anche con `RETRIEVAL_MODE="semantic"`.
- Verifica live proxy Next.js + FastAPI + Playwright:
  - `/api/farmaco/%2e%2e/documento` → `400`
  - `POST /api/chat` con JSON malformato → `400` (non `500`)
  - `POST /api/chat` chunked > `MAX_REQUEST_BYTES` → `413`
  - Errori `500` mantengono `Access-Control-Allow-Origin` e `X-Request-ID`
  - Security headers presenti sulla risposta `/`
  - Ricerca `"mal di testa febbre"` nella home in browser mostra farmaci pertinenti e apre correttamente il foglio illustrativo.
