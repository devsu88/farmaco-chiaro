# Intent — CI, Docker, Script di Verifica e Packaging Backend

## Problema
Dopo il consolidamento di sicurezza medica (Fase 1), hardening runtime (Fase 2), accessibilità/TTS (Fase 3) e dataset/chunking AIFA (Fase 4), restano diverse lacune nella supply chain CI/CD, negli script di verifica operativa, nei container Docker e nel packaging del backend:

1. **Workflow GitHub Actions incompleti o poco restrittivi**:
   - `ci.yml` non imposta `permissions` minime, né `concurrency`, né `timeout-minutes`; non esegue i test Vitest (`npm test`), né il type-check `tsc --noEmit`, né il lint Ruff su `scripts/`.
   - `ai-native.yml` non include `backend/data/scenari.json`, `backend/aifa_rag/**` e `frontend/src/lib/backend.ts` nei `paths` di trigger, e manca di `concurrency` e `timeout-minutes`.
   - `log-export.yml` espone `VERCEL_TOKEN` a livello di intero job (incluso lo step `npm install --global vercel@latest`), usa un tag mobile `@latest`, e manca di `concurrency` e `timeout-minutes`.
   - `smoke.yml` manca di `concurrency` e `timeout-minutes`.
2. **Guardrail `opencode.jsonc` parziali**:
   - Pattern non ricorsivi (`*.env`, `backend/tests/*`, `backend/data/cache/*`, `frontend/.next/*`) non coprono sottodirectory annidate, test frontend (`frontend/src/**/*.test.*`) né artefatti generati come `backend/data/rag_quarantine.jsonl`.
   - Alcune varianti di comandi shell sensibili (`git push` senza argomenti, `rm -r`, `vercel ... --prod`, `docker compose down ... -v`) non sono intercettate.
3. **Script di verifica/osservabilità con bug o comportamento fail-open**:
   - `scripts/check_ai_native.py`: `_tracked_files()` restituisce `[]` su errore `git` (fail-open, saltando silenziosamente i controlli sui file proibiti); verifica solo che *almeno una* cartella in `docs/ai-native/` sia completa anziché *tutte*; `_forbidden_tracked()` non blocca `.vercel`, cartelle sorgente AIFA (`markdown/`, `embeddings/`, `text/`, `pdf/`), `rag_quarantine.jsonl`, `eval_report.json`, `REPORT.md`, `*.pem`/`*.key`.
   - `scripts/smoke.py`: `--require-commit` non rifiuta commit vuoto, `None` o `"null"`; `farmaco_api` e `farmaco_page` verificano solo lo status HTTP 200 senza validare payload JSON/HTML.
   - `scripts/export_logs.py`: invoca `vercel logs` senza `timeout` sul subprocess.
   - `scripts/log_report.py`: conteggia le risposte `simplify_completed` con `cached: True` (legittimamente a 0 token LLM) dentro `events_without_usage`.
4. **Container Docker e Compose da mettere in sicurezza**:
   - `backend/Dockerfile` e `frontend/Dockerfile` eseguono i processi applicativi come `root`.
   - `frontend/Dockerfile` copia `node_modules` completo invece dell'output `standalone` di Next.js (`NEXT_STANDALONE=1`) ed è privo di `HEALTHCHECK`.
   - `docker-compose.yml` espone tutte le porte su `0.0.0.0` (anche Qdrant 6333/6334) e usa `qdrant/qdrant:v1.15.5` disallineato rispetto a `qdrant-client>=1.19,<1.20`.
   - `backend/.dockerignore` non esclude alcuni artefatti locali generati (`data/rag_quarantine.jsonl`, `data/eval_report.json`).
5. **Packaging backend e qualità statica**:
   - `backend/src/backend/__init__.py` è codice scaffold morto (`Hello from backend!`) con `[project.scripts]` e `[build-system]` non necessari.
   - `backend/pyproject.toml` dichiara `version = "0.1.0"` (vs `0.3.0` in `app/main.py`), `description = "Add your description here"`, e 4 dipendenze dirette inutilizzate (`python-multipart`, `tiktoken`, `langchain`, `openai`), mentre `langchain-core` è importata direttamente ma non dichiarata.
   - Le regole Ruff (`E4, E7, E9, F, I`) non includono `B`, `W`, `UP` e non controllano `scripts/`.

## Obiettivo
Mettere in sicurezza CI/CD, script operativi, guardrail OpenCode, Docker/Compose e packaging backend mantenendo l'esecuzione 100% offline/deterministica di `make check` e senza alterare il comportamento medico o le API di runtime.

## Non obiettivi
- Nessuna modifica ai file dataset generati (`backend/data/rag/*.jsonl`, `farmaci.json`) o a `scenari.json`.
- Nessuna nuova feature applicativa (rinviate alla Fase 6).
- Nessun push o deploy automatico in produzione.
