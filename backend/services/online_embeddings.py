"""Client embedding fast-fail per il traffico web runtime.

Separa nettamente il percorso online (timeout breve, connection pooling,
cooldown thread-safe con tetto rigido e degradazione immediata a BM25) dal
batch indexer offline in ``aifa_rag.embeddings`` (8 retry, timeout 120 s).
"""
from __future__ import annotations

import logging
import threading
import time

import httpx

from aifa_rag.embeddings import EmbeddingError, format_query
from app.config import (
    ONLINE_EMBEDDING_DIMENSIONS,
    ONLINE_EMBEDDING_MAX_COOLDOWN,
    ONLINE_EMBEDDING_MODEL,
    ONLINE_EMBEDDING_TIMEOUT,
)
from app.llm import OPENROUTER_API_KEY, OPENROUTER_BASE_URL, has_valid_api_key

logger = logging.getLogger(__name__)

_lock = threading.Lock()
_client: httpx.Client | None = None
_cooldown_until: float = 0.0


def _get_client() -> httpx.Client:
    global _client
    if _client is not None:
        return _client
    with _lock:
        if _client is not None:
            return _client
        _client = httpx.Client(
            timeout=ONLINE_EMBEDDING_TIMEOUT,
            limits=httpx.Limits(max_connections=20, max_keepalive_connections=10),
        )
        return _client


def close_client() -> None:
    """Chiude il pool HTTP (chiamato allo shutdown di FastAPI o nei test)."""
    global _client, _cooldown_until
    with _lock:
        if _client is not None:
            try:
                _client.close()
            except Exception:
                pass
            _client = None
        _cooldown_until = 0.0


def _in_cooldown(now: float | None = None) -> bool:
    attuale = time.monotonic() if now is None else now
    with _lock:
        return attuale < _cooldown_until


def _set_cooldown(seconds: float) -> None:
    durata = max(0.0, min(seconds, ONLINE_EMBEDDING_MAX_COOLDOWN))
    if durata <= 0:
        return
    with _lock:
        target = time.monotonic() + durata
        global _cooldown_until
        if target > _cooldown_until:
            _cooldown_until = target


def _retry_after_seconds(response: httpx.Response) -> float:
    raw = response.headers.get("retry-after") or response.headers.get("Retry-After")
    if raw:
        try:
            return float(raw)
        except ValueError:
            pass
    return 5.0


def embed_query_online(
    testo: str,
    model: str = ONLINE_EMBEDDING_MODEL,
) -> list[float]:
    """Calcola l'embedding di una singola query senza bloccare i worker web."""
    testo = (testo or "").strip()
    if not testo:
        raise EmbeddingError("Query embedding vuota")

    if not has_valid_api_key():
        raise EmbeddingError("OPENROUTER_API_KEY mancante o non valida")

    if _in_cooldown():
        raise EmbeddingError("Embedding temporaneamente in cooldown, uso fallback BM25")

    url = f"{OPENROUTER_BASE_URL.rstrip('/')}/embeddings"
    headers = {
        "Authorization": f"Bearer {OPENROUTER_API_KEY}",
        "Content-Type": "application/json",
    }
    payload: dict = {"model": model, "input": [format_query(testo, model)]}
    if ONLINE_EMBEDDING_DIMENSIONS > 0:
        payload["dimensions"] = ONLINE_EMBEDDING_DIMENSIONS

    client = _get_client()
    try:
        response = client.post(url, json=payload, headers=headers)
    except httpx.HTTPError as exc:
        _set_cooldown(3.0)
        raise EmbeddingError(f"Errore di rete verso OpenRouter embeddings: {exc}") from exc

    if response.status_code == 429:
        _set_cooldown(_retry_after_seconds(response))
        raise EmbeddingError("OpenRouter embeddings rate-limited (429)")

    if response.status_code >= 500:
        _set_cooldown(3.0)
        raise EmbeddingError(f"OpenRouter embeddings errore server ({response.status_code})")

    if response.status_code != 200:
        raise EmbeddingError(f"OpenRouter embeddings HTTP {response.status_code}")

    try:
        body = response.json()
        data = body.get("data") if isinstance(body, dict) else None
        if not isinstance(data, list) or not data:
            raise EmbeddingError("Risposta embedding priva di campo 'data'")
        embedding = data[0].get("embedding") if isinstance(data[0], dict) else None
        if not isinstance(embedding, list) or not embedding:
            raise EmbeddingError("Vettore embedding mancante o vuoto")
        return [float(v) for v in embedding]
    except EmbeddingError:
        raise
    except (ValueError, TypeError, KeyError) as exc:
        raise EmbeddingError(f"Risposta embedding JSON non valida: {exc}") from exc
