# Plan — CI, Docker, Script di Verifica e Packaging Backend

## Passi di implementazione

1. **GitHub Actions e guardrail OpenCode**:
   - Modifica `.github/workflows/ci.yml` (`permissions`, `concurrency`, `timeout-minutes`, Ruff su `../scripts`, `npm test`, `npx tsc --noEmit`).
   - Modifica `.github/workflows/ai-native.yml` (aggiunta `scenari.json`, `aifa_rag/**`, `frontend/src/lib/backend.ts`, `concurrency`, `timeout-minutes`).
   - Modifica `.github/workflows/log-export.yml` (scoping `VERCEL_TOKEN` solo su check/export, pin `vercel@65.12.1`, `concurrency`, `timeout-minutes`).
   - Modifica `.github/workflows/smoke.yml` (`concurrency`, `timeout-minutes`).
   - Modifica `opencode.jsonc` (glob ricorsivi per segreti, cache, artefatti generati, test frontend e varianti shell).

2. **Hardening script operativi (`scripts/`)**:
   - Modifica `scripts/check_ai_native.py` (`_tracked_files` fail-closed, tutte le iniziative complete, `_forbidden_tracked` esteso).
   - Modifica `scripts/smoke.py` (commit vuoto/`None`/`null`, validazione JSON `farmaco_api` e HTML `farmaco_page`).
   - Modifica `scripts/export_logs.py` (`timeout` su `subprocess.run` e flag CLI `--timeout`, gestione `TimeoutExpired`).
   - Modifica `scripts/log_report.py` (esclusione eventi `cached: True` da `events_without_usage`).

3. **Dockerfiles, Docker Compose, Packaging Backend e Makefile**:
   - Modifica `backend/Dockerfile` (utente non-root `app`, `CACHE_DIR=/tmp/farmaco-chiaro-cache`).
   - Modifica `backend/.dockerignore` (aggiunta `data/rag_quarantine.jsonl`, `data/eval_report.json`, `data/report.md`, `src`).
   - Modifica `frontend/Dockerfile` (`NEXT_STANDALONE=1`, utente non-root `nextjs`, `HEALTHCHECK`, `CMD ["node", "server.js"]`).
   - Modifica `docker-compose.yml` (bind `127.0.0.1` su tutte le porte, `qdrant/qdrant:v1.19.2`).
   - Rimozione di `backend/src/backend/__init__.py` (e directory `backend/src/`).
   - Modifica `backend/pyproject.toml` (`version = "0.3.0"`, descrizione, pulizia dipendenze + `langchain-core>=1.0`, `[tool.uv] package = false`, Ruff `E4, E7, E9, F, I, B, W, UP`) e rigenerazione `backend/uv.lock`.
   - Modifica `Makefile` (`ruff check . ../scripts` in `lint` e `check`).

4. **Pulizia warning Ruff su `backend/`**:
   - Risoluzione dei warning `B`, `W`, `UP` emersi sui moduli backend (`aifa_rag/*`, `app/*`, `services/*`, `tests/*`), mantenendo inalterato il comportamento runtime.

5. **Test automatici**:
   - Aggiornamento `backend/tests/test_smoke_script.py`, `backend/tests/test_export_logs.py`, `backend/tests/test_log_report.py`.
   - Creazione `backend/tests/test_check_ai_native.py`, `backend/tests/test_llm.py`, `backend/tests/test_infra_contracts.py`.

6. **Verifica finale**:
   - `cd backend && uv sync --frozen`
   - `cd frontend && npx tsc --noEmit`
   - `make check` (`pytest`, `vitest`, `eslint`, `ruff check . ../scripts`, `next build`, `scripts/check_ai_native.py`).

## Rischi e mitigazioni
- **Rimozione dipendenze da `pyproject.toml` / aggiornamento `uv.lock`**: verificare con `uv lock` + `uv sync --frozen` + intera suite `pytest` che nessuna dipendenza necessaria sia stata rimossa (in particolare `langchain-core`, `langchain-openai`, `langgraph`, `numpy`).
- **`backend/Dockerfile` e `sections.jsonl`**: `app/farmaci.py::valida_file()` controlla `sections.jsonl`, quindi NON viene escluso in `.dockerignore`.
- **Modifica test esistenti**: i test `test_smoke_script.py` e `test_log_report.py` vengono aggiornati per rispecchiare i contratti più severi (payload JSON/HTML nello smoke e `cached: True` escluso da `events_without_usage`), aggiungendo casi di test dedicati senza indebolire alcuna asserzione.
