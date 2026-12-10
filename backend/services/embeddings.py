"""Embedding delle query via OpenRouter per il runtime web.

La pipeline di indicizzazione batch vive in ``aifa_rag.embeddings``; il runtime
web usa ``services.online_embeddings`` (timeout breve, connection pooling,
cooldown limitato e cache in memoria case-insensitive) per non bloccare mai
i worker FastAPI.
"""
from __future__ import annotations

from functools import lru_cache

from aifa_rag.embeddings import EmbeddingError, embed_texts
from app.config import ONLINE_EMBEDDING_MODEL as EMBEDDING_MODEL
from services.online_embeddings import close_client, embed_query_online

__all__ = [
    "EMBEDDING_MODEL",
    "EmbeddingError",
    "close_client",
    "embed_query",
    "embed_texts",
    "reset_query_cache",
]


@lru_cache(maxsize=256)
def _embed_query_cached(testo_norm: str) -> tuple[float, ...]:
    return tuple(embed_query_online(testo_norm))


def embed_query(testo: str) -> list[float]:
    return list(_embed_query_cached(" ".join(testo.strip().lower().split())))


def reset_query_cache() -> None:
    _embed_query_cached.cache_clear()
