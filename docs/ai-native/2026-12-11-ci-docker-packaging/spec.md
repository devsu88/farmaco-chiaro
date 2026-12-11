# Spec — CI, Docker, Script di Verifica e Packaging Backend

## Requisiti funzionali e di sicurezza

### 1. GitHub Actions (`.github/workflows/`)
- **`ci.yml`**:
  - `permissions: { contents: read }` esplicito a top-level.
  - `concurrency` per `workflow` + `ref` con `cancel-in-progress: ${{ github.event_name == 'pull_request' }}`.
  - `timeout-minutes` su tutti i job (`process`: 5, `backend`: 15, `frontend`: 15).
  - Job `backend`: esegue `uv run ruff check . ../scripts` in aggiunta a `uv run pytest -q`.
  - Job `frontend`: esegue `npm test` (Vitest), `npx tsc --noEmit`, `npm run lint` e `npm run build`.
- **`ai-native.yml`**:
  - Aggiungere `backend/data/scenari.json`, `backend/aifa_rag/**` e `frontend/src/lib/backend.ts` a `push.paths` e `pull_request.paths`.
  - Aggiungere `concurrency` e `timeout-minutes` (`process`: 5, `safety`: 15).
- **`log-export.yml`**:
  - Rimuovere `VERCEL_TOKEN` dall'`env` a livello di job: passarlo **solo** agli step `Check Vercel token` ed `Export last 50 minutes` (mai a `npm install`, `Report` o `Upload logs`).
  - Pinnare la CLI Vercel a una versione esatta verificata (`vercel@65.12.1`) anziché `@latest`.
  - Aggiungere `concurrency` (senza `cancel-in-progress` su cron) e `timeout-minutes: 10`.
- **`smoke.yml`**:
  - Aggiungere `concurrency` e `timeout-minutes: 5`.

### 2. Guardrail OpenCode (`opencode.jsonc`)
- Pattern ricorsivi per segreti (`**/*.env`, `**/*.env.*`, `!**/*.env.example` gestito con regola `allow` successiva, oltre ai file root `*.env*` e `**/*.pem`, `**/*.key`).
- Protezione ricorsiva per cache, build e artefatti generati (`backend/data/cache/**`, `backend/data/rag_quarantine.jsonl`, `frontend/.next/**`, `**/node_modules/**`).
- Gate `ask` ricorsivi su contratti (`backend/tests/**`, `backend/eval/**`, `backend/data/scenari.json`, `frontend/src/**/*.test.*`).
- Gate shell ampliati (`git push`, `git push *`, `git push*--force*`, `rm -r *`, `rm -rf *`, `docker compose down*-v*`, `vercel *--prod*`).
- Il file deve restare JSONC valido secondo `scripts/check_ai_native.py`.

### 3. Script operativi (`scripts/`)
- **`scripts/check_ai_native.py`**:
  - `_tracked_files()` non fallisce in silenzio: in caso di `OSError` / `subprocess.CalledProcessError` solleva `RuntimeError` catturato in `main()` come errore bloccante (fail-closed).
  - Tutte le directory in `docs/ai-native/` (escluse quelle con `.` iniziale) devono contenere `intent.md`, `spec.md` e `plan.md` non vuoti; ogni iniziativa incompleta produce un errore esplicito.
  - `_forbidden_tracked()` intercetta anche `.vercel`, `backend/data/rag/markdown/`, `backend/data/rag/embeddings/`, `backend/data/rag/text/`, `backend/data/rag/pdf/`, `backend/data/rag_quarantine.jsonl`, `backend/data/eval_report.json`, `REPORT.md`, `*.pem`, `*.key`.
- **`scripts/smoke.py`**:
  - Estrazione commit robusta: vuoto, solo spazi, `None`, `"unknown"`, `"none"`, `"null"` (case-insensitive) sono considerati mancanti (`warning=True` di default, `ok=False` con `--require-commit`).
  - `farmaco_api`: status 200 **e** JSON valido con campi non vuoti `id` e `nome`.
  - `farmaco_page`: status 200 **e** body HTML non vuoto contenente `<!doctype` o `<html` (case-insensitive).
- **`scripts/export_logs.py`**:
  - Parametro `timeout: float = 120.0` (e flag CLI `--timeout`) passato a `runner(..., timeout=timeout)`; `subprocess.TimeoutExpired` viene tradotto in `RuntimeError` leggibile.
- **`scripts/log_report.py`**:
  - `events_without_usage` esclude gli eventi con `event.get("cached") is True` (cache hit legittimamente a 0 token), continuando a conteggiare eventi non cachati con `total == 0`.

### 4. Container Docker e Compose
- **`backend/Dockerfile`**:
  - Utente non-root dedicato (`app`), directory di cache scrivibile `CACHE_DIR=/tmp/farmaco-chiaro-cache`, ownership `/app` assegnato ad `app`, direttiva `USER app`.
  - Conserva `data/rag/sections.jsonl` perché verificato a runtime da `app.farmaci.valida_file()`.
- **`backend/.dockerignore`**:
  - Aggiunge `data/rag_quarantine.jsonl`, `data/eval_report.json`, `data/report.md`, `src`.
- **`frontend/Dockerfile`**:
  - Stage `builder` con `ENV NEXT_STANDALONE=1` per generare `.next/standalone`.
  - Stage `runner` snello con utente non-root `nextjs` (`nodejs` group), copia solo `.next/standalone`, `.next/static` e `public` con `--chown=nextjs:nodejs`, `ENV HOSTNAME=0.0.0.0`, `ENV PORT=3000`, `USER nextjs`, `HEALTHCHECK` su `http://127.0.0.1:3000/` (via `node -e`), e `CMD ["node", "server.js"]`.
- **`docker-compose.yml`**:
  - Tutte le porte pubblicate legate a `127.0.0.1` (`127.0.0.1:6333:6333`, `127.0.0.1:6334:6334`, `127.0.0.1:8000:8000`, `127.0.0.1:3000:3000`).
  - Immagine Qdrant allineata a `qdrant/qdrant:v1.19.2` (compatibile con `qdrant-client>=1.19,<1.20`).

### 5. Packaging Backend, Makefile e Ruff
- Rimozione dello scaffold morto `backend/src/backend/__init__.py` e directory `backend/src/`.
- `backend/pyproject.toml`:
  - `version = "0.3.0"` (allineato ad `app/main.py`) e `description` descrittiva; rimozione di `readme = "README.md"` (vuoto) o allineamento pulito.
  - Rimozione delle 4 dipendenze dirette inutilizzate (`python-multipart`, `tiktoken`, `langchain`, `openai`) e dichiarazione esplicita di `langchain-core>=1.0`.
  - Rimozione di `[project.scripts]` e `[build-system]` (non essendo un pacchetto installabile) con `[tool.uv] package = false`.
  - Aggiornamento coerente di `backend/uv.lock` verificato con `uv sync --frozen`.
  - Espansione `[tool.ruff.lint] select = ["E4", "E7", "E9", "F", "I", "B", "W", "UP"]` e risoluzione di tutti i 29 warning su `backend/` e `scripts/`.
- `Makefile`:
  - `lint` e `check` eseguono `uv run ruff check . ../scripts`.

### 6. Copertura test
- Aggiornamento di `test_smoke_script.py`, `test_export_logs.py` e `test_log_report.py` per i nuovi contratti (spiegato nella PR).
- Nuovi test:
  - `backend/tests/test_check_ai_native.py` (fail-closed su errore git, cartelle iniziative incomplete, `_forbidden_tracked`).
  - `backend/tests/test_llm.py` (`has_valid_api_key` e parametri di `build_llm`: `max_retries=0`, `reasoning.enabled=False`, `timeout`).
  - `backend/tests/test_infra_contracts.py` (utente non-root nei Dockerfile, `NEXT_STANDALONE=1`, binding `127.0.0.1` in `docker-compose.yml`, assenza di `VERCEL_TOKEN` su `npm install` in `log-export.yml`, versione allineata `pyproject.toml` ↔ `app.main.app.version`).

## Criteri di accettazione
1. `make check` passa con exit code 0 (`pytest`, `vitest`, `eslint`, `ruff check . ../scripts`, `next build`, `scripts/check_ai_native.py`).
2. `cd frontend && npx tsc --noEmit` passa con 0 errori.
3. `cd backend && uv sync --frozen` passa senza errori e senza `backend/src/`.
4. Nessun file di dataset generato modificato.
