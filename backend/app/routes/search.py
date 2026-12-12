"""Ricerca sui fogli illustrativi, aggregata per farmaco."""
from __future__ import annotations

from fastapi import APIRouter, HTTPException, Query, Request

from app.config import MAX_SEARCH_QUERY_CHARS
from app.observability import log_event
from app.rate_limit import LIMITS, client_ip, limiter
from app.schemas import SearchResponse
from services.retrieval import cerca_farmaci, suggerisci_farmaco

router = APIRouter()


@router.get("/search", response_model=SearchResponse)
def search(
    request: Request,
    q: str = Query(
        ...,
        min_length=1,
        max_length=MAX_SEARCH_QUERY_CHARS,
        description="Query di ricerca",
    ),
    semantic: bool = Query(
        default=False,
        description="Abilita ricerca semantica Qdrant (rate-limited; di default solo lessicale)",
    ),
) -> dict:
    """Cerca per nome, principio attivo o sintomo nei testi indicizzati."""
    if semantic:
        limit = LIMITS["search_semantic"]
        allowed, retry_after, _ = limiter.hit(
            f"search_semantic:{client_ip(request)}", limit
        )
        if not allowed:
            log_event(
                request,
                "rate_limited",
                bucket="search_semantic",
                retry_after=retry_after,
            )
            raise HTTPException(
                status_code=429,
                detail="Troppe richieste di ricerca semantica. Riprova tra qualche secondo.",
                headers={
                    "Retry-After": str(retry_after),
                    "X-RateLimit-Limit": str(limit.max_requests),
                },
            )
    risultati = cerca_farmaci(q, semantic=semantic)
    suggerimento = suggerisci_farmaco(q) if not risultati else None
    return {"query": q, "risultati": risultati, "suggerimento": suggerimento}
