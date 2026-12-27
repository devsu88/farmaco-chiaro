FROM ghcr.io/astral-sh/uv:python3.13-bookworm-slim

WORKDIR /app

ENV UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    PYTHONUNBUFFERED=1 \
    CACHE_DIR=/tmp/farmaco-chiaro-cache

RUN addgroup --system app && \
    adduser --system --ingroup app --home /nonexistent --no-create-home app

COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev --no-install-project

COPY aifa_rag ./aifa_rag
COPY app ./app
COPY services ./services
COPY graph ./graph
COPY tools ./tools
COPY data ./data
RUN chmod -R a+rX /app/aifa_rag /app/app /app/services /app/graph /app/tools /app/data

RUN mkdir -p /tmp/farmaco-chiaro-cache && \
    chown -R app:app /tmp/farmaco-chiaro-cache

ENV PATH="/app/.venv/bin:$PATH"

USER app

EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD python -c "import os, urllib.request; urllib.request.urlopen(f'http://127.0.0.1:{os.getenv(\"PORT\", \"8000\")}/health')" || exit 1

CMD ["sh", "-c", "exec uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000}"]
