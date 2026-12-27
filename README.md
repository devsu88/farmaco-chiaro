# Farmaco Chiaro

Makes Italian medicine leaflets (AIFA *fogli illustrativi*) readable: the official document stays
in view, next to a plain-language version and a chatbot that cites the exact paragraph each answer
comes from.

The app does not give diagnoses and does not replace a doctor or pharmacist. It helps people
understand a long text and prepare the questions to ask a professional.

[![Home page](docs/img/home.png)](https://farmaco-chiaro-web-t4ggp7vlwq-oc.a.run.app)

**[Live demo](https://farmaco-chiaro-web-t4ggp7vlwq-oc.a.run.app)** · [How it works](#how-it-works) · [Quick start](#quick-start) · [Limitations](#limitations)

> The interface is in Italian: the leaflets and their readers are Italian.

## What it does

[![Drug page with the plain-language version](docs/img/farmaco.png)](https://farmaco-chiaro-web-t4ggp7vlwq-oc.a.run.app)

- **Plain / Original toggle**: the easy version is front and centre, the full original leaflet is
  one click away.
- **Plain-language version**: one-sentence summary, key points, glossary of difficult terms and
  questions to ask the pharmacist. The first generation is an explicit click; later visits load it
  from cache.
- **Citable original**: the leaflet is split into blocks. Every citation scrolls to the paragraph
  and highlights it.
- **Chat with verifiable sources**: progressive SSE streaming (`/api/chat/stream`), suggested starter
  prompts, an interrupt button, immediate `112/118` escalation for medical red flags, and verifiable
  block citations that jump straight to the source paragraph.
- **Guided path, "one thing at a time"**: four simple screens retrieved with hybrid search and
  cited from the leaflet, with audio and a high-contrast mode.
- **"What do I do if…?"**: short, cited answers for 8 common situations — missed dose, double dose,
  adverse reaction, alcohol, pregnancy and breastfeeding, driving and machinery, children and
  elderly, and storage/expiry.
- **Formulations switcher**: switch between dosages and formats of the same medicine directly from
  the drug page, with formulation counts shown in search results.
- **Interaction & duplicate-ingredient checker (`/interazioni`)**: deterministic check across 2–6
  medicines that flags shared active ingredients and cross-references each leaflet's interaction and
  contraindication sections, with every passage cited (no LLM generation).
- **Shareable card** with an offline SVG QR code and WhatsApp link, for relatives and caregivers.
- **Text-to-speech** of the plain-language version.
- **Search by name, active ingredient or symptom**: instant lexical search on every keystroke on
  the home page (no embedding call needed), with optional semantic search (`?semantic=true`).
- **Accessibility**: WCAG AA contrast, large-text and high-contrast modes, skip link, keyboard
  navigation, loading skeletons, confirmation toasts, focus management in chat and menu, and
  `prefers-reduced-motion` support.

## How it works

```text
AIFA PDFs ─▶ Markdown ─▶ chunks + citable blocks ─▶ embeddings ─▶ Qdrant
                                                                   │
question ─▶ BM25 + vector search ─▶ Reciprocal Rank Fusion ─▶ top passages ─▶ LLM ─▶ cited answer
```

1. Leaflet PDFs are converted to Markdown, validated (corrupted leaflets are quarantined) and split
   into warning-preserving chunks and citable blocks (`backend/data/rag/`).
2. The `aifa_rag` pipeline embeds the chunks with a content-hashed resumable on-disk cache and loads
   them into Qdrant (Cloud or a local server) using versioned collections and an atomic alias swap.
3. Retrieval for chat, guided mode and scenarios combines BM25 and Qdrant vector search with
   Reciprocal Rank Fusion and keeps the most relevant passages; live home search stays lexical on
   every keystroke (with optional `?semantic=true`).
4. An LLM on OpenRouter writes the answer (streamed via SSE) and the plain-language version from the
   retrieved passages only.
5. If Qdrant or the embeddings are unavailable, retrieval falls back to BM25 and the app keeps working.

| Component | Technology | Role |
|---|---|---|
| Frontend | Next.js 16, React 19, Tailwind CSS v3 | UI, security headers and same-origin proxy to the backend |
| Backend | FastAPI, LangGraph | REST + SSE API and stateless chat orchestration |
| Retrieval | Qdrant, BM25, RRF | Hybrid search for chat/guide/scenarios; fast lexical search on the home page |
| LLM and AI services | OpenRouter | Chat, simplification, embeddings (`qwen/qwen3-embedding-8b` @ 1536), text-to-speech |
| Data | AIFA JSON | Registry, 47,392 chunks and 42,505 citable blocks for 2,482 validated leaflets (1,737 medicines, "uso domestico" subset) |

```text
.
├── backend/
│   ├── app/            # FastAPI: routes, schemas, rate limits, configuration
│   ├── aifa_rag/       # dataset, warning-preserving chunking, embedding and Qdrant index pipeline
│   ├── graph/          # LangGraph chat graph (sync + SSE streaming)
│   ├── services/       # retrieval, simplification, citations, interactions, scenarios, TTS
│   ├── eval/           # retrieval evaluation questions
│   └── data/rag/       # chunks, sections, blocks, registry and index metadata (runtime snapshot)
├── frontend/           # Next.js App Router (UI, tests, same-origin /api/* proxy)
├── docs/               # demo screenshots
├── docker-compose.yml  # frontend + backend + local Qdrant
├── AGENTS.md           # operational guide for agents and maintainers
└── scripts/gcp/deploy.sh # Cloud Run deploy (build, push, deploy)
```

## Key decisions

- **Every answer is grounded in citable blocks.** Answers are generated from the retrieved passages,
  and the UI links each one back to the paragraph in the original leaflet, so a reader can always
  check the source.
- **Hybrid retrieval with a safe fallback.** BM25 catches exact drug names and doses; vectors catch
  paraphrases and symptoms. If the vector store is down, BM25 alone keeps the app usable.
- **The runtime data is a committed snapshot.** `backend/data/rag/` holds the generated chunks,
  sections and registry that the backend container ships with, so a deploy needs no ingestion step.
  `make dataset` and `make index` regenerate it from the Markdown files.
- **Retrieval is evaluated, not assumed.** `make eval` scores dense retrieval on the 27 questions in
  `backend/eval/qa.jsonl` (a hit needs the right drug, the right section and the expected keywords);
  `uv run python -m aifa_rag.cli eval --mode runtime` evaluates the full runtime hybrid pipeline
  (`services/retrieval.py`):

  | Mode (k = 5, 27 questions) | recall@5 | MRR | Misses |
  |---|---|---|---|
  | Dense (`make eval`, Qwen3-8B @ 1536, Qdrant Cloud) | 1.000 | 0.975 | 0 |
  | Runtime hybrid (`--mode runtime`, `RETRIEVAL_MODE=semantic`) | 1.000 | 0.954 | 0 |
  | BM25-only baseline (`RETRIEVAL_MODE=bm25`) | 1.000 | 0.886 | 0 |

  All three modes achieve `recall@5 = 1.000` with zero misses; Qwen3-8B dense and runtime hybrid
  retrieval improve ranking quality (MRR) over the BM25-only baseline.

## Quick start

Requirements: Python 3.13 with [uv](https://docs.astral.sh/uv/), Node.js 20+ and an
[OpenRouter](https://openrouter.ai/) API key.

```bash
# Backend
cd backend
cp .env.example .env        # set OPENROUTER_API_KEY
uv sync
uv run uvicorn app.main:app --host 127.0.0.1 --port 8000

# Frontend (in another terminal)
cd frontend
npm install
npm run dev
```

Open `http://localhost:3000`. The frontend forwards `/api/*` to the backend, so the browser stays on
one origin.

### Docker Compose

```bash
cp backend/.env.example backend/.env   # set OPENROUTER_API_KEY
docker compose up -d qdrant
# Index into the local Qdrant (once, or after regenerating the dataset)
cd backend && QDRANT_URL=http://localhost:6333 uv run python -m aifa_rag.cli index
cd .. && docker compose up --build
```

### Commands

| Command | Description |
|---|---|
| `make dev` | Run backend and frontend together |
| `make dataset` | Regenerate chunks, sections, blocks and registry from the Markdown files |
| `make index` | Compute embeddings and load the index into Qdrant |
| `make eval` | Evaluate dense retrieval on `backend/eval/qa.jsonl` |
| `make smoke` | Smoke test production without valid LLM calls |
| `make report-logs LOGS=file.jsonl` | Latency, status and token report from JSON logs |
| `make export-logs` | Export recent Vercel logs to JSONL (pass `EXPORT_ARGS`) |
| `make test` | Backend pytest, frontend Vitest and frontend ESLint |
| `make check` | Tests, lint (Ruff + ESLint), production build, process/artifact checks |
| `make lint` | Ruff on `backend/` and `scripts/`, ESLint on `frontend/` |
| `make build` | Production build of the frontend |
| `make up` / `make down` | Start or stop Docker Compose |

After regenerating the dataset, run `make index` and commit the updated runtime snapshot (including
`backend/data/rag/index_meta.json`). `make index` reads `QDRANT_URL`, `QDRANT_API_KEY` and
`EMBEDDING_MODEL` from `backend/.env` and swaps the remote `farmaci_v1` alias atomically without
downtime.

## Tests

```bash
make test
```

Backend tests run with `pytest` (retrieval, citations, medical safety contracts, chat graph and SSE
streaming, interactions, scenarios, API, TTS, dataset/indexing); frontend tests run with Vitest and
React Testing Library (`npm test`), plus TypeScript typecheck (`tsc --noEmit`), ESLint and a
production build. CI runs process artifact checks, backend (pytest + Ruff) and frontend (Vitest,
typecheck, ESLint, build) on every push and pull request.

### Working with agents

The repository carries its own process, not just code:

- **[`AGENTS.md`](AGENTS.md)** — commands, architecture, source of truth, medical
  invariants and gotchas. `CLAUDE.md` imports it for Claude Code.
- **[`REVIEW.md`](REVIEW.md)** — the review passes and what counts as important.
- **`opencode.jsonc`** — deterministic guardrails on secrets, generated
  artifacts, force-push and production deploys.

`make check` runs the tests, a production build and the artifact check. The
`AI-native evals` workflow re-runs the safety contract whenever prompts, skills
or agent configuration change.

## Deploy

Production runs on **Google Cloud Run** (region `europe-west8`, Milano) with
two services:

- `farmaco-chiaro-web`: the Next.js app (0.5 vCPU / 512 MiB).
- `farmaco-chiaro-api`: the FastAPI container (1 vCPU / 2 GiB — startup
  warmup exceeds 1 GiB), reachable only through the frontend proxy, which
  adds the internal secret header.

Deploy with `./scripts/gcp/deploy.sh`: it builds and pushes both images to
ghcr.io, then deploys them with pinned digests; configuration is frozen in
the script and secrets come from Google Secret Manager. `--skip-build`
redeploys the already-pushed images. The backend container ships the runtime
artifacts in `backend/data/rag/`; the vectors live on Qdrant Cloud behind the
`farmaci_v1` alias. Set `QDRANT_URL`, `QDRANT_API_KEY`, `EMBEDDING_MODEL`
(default `qwen/qwen3-embedding-8b`) and `EMBEDDING_DIMENSIONS` (default
`1536`) — plus the operational secrets (`CRON_SECRET`,
`INTERNAL_PROXY_SECRET`) in Secret Manager — then load the index from your
machine:

```bash
make index
```

On remote Qdrant servers, `make index` populates a versioned collection and switches the
`farmaci_v1` alias atomically, keeping the previous collection available for rollback. Production
deploys are verified against `/api/health` (`commit == HEAD`), `/api/rag/status` and
`make smoke SMOKE_ARGS=--require-commit`. A daily cron on `/api/rag/keepalive` stops the Qdrant
free tier from being suspended. If Qdrant is unreachable, retrieval keeps working with BM25.

## Limitations

- The simplified text is LLM-generated from the leaflet. It can omit or soften details, which is why
  the original stays one click away and every statement is cited.
- Coverage is the 2,482 validated leaflets (`47,392` chunks across `1,737` medicines in the
  "uso domestico" subset) currently in the dataset; corrupted source leaflets are automatically
  quarantined during dataset generation, and the catalogue is still growing.
- The interaction checker (`/interazioni`) cross-references only the AIFA leaflets present in the
  catalogue and does not replace a doctor, pharmacist or a dedicated clinical drug-interaction
  database.
- Retrieval quality is measured on a small question set (27 questions in `backend/eval/qa.jsonl`), not a large benchmark.
- The interface and the content are Italian only.

## License

Released under the [MIT License](LICENSE).
