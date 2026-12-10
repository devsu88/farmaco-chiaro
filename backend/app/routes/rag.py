"""Stato del RAG e keepalive del cluster Qdrant."""
from __future__ import annotations

import hmac
import json

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import JSONResponse

from app import config, farmaci
from app.config import INDEX_META_FILE, QDRANT_COLLECTION, QDRANT_URL, RETRIEVAL_MODE
from services import vector_store

router = APIRouter()


def _meta() -> dict:
    if not INDEX_META_FILE.exists():
        return {}
    try:
        return json.loads(INDEX_META_FILE.read_text(encoding="utf-8"))
    except (ValueError, OSError):
        return {}


def _verifica_cron_auth(request: Request) -> None:
    """Verifica ``Authorization: Bearer <CRON_SECRET>`` se configurato."""
    secret = config.CRON_SECRET
    if not secret:
        return
    expected = f"Bearer {secret}"
    supplied = request.headers.get("authorization", "")
    if not hmac.compare_digest(supplied, expected):
        raise HTTPException(status_code=401, detail="Non autorizzato")


@router.get("/rag/status")
def rag_status() -> dict:
    """Conteggi e disponibilità dei servizi di retrieval."""
    meta = _meta()
    disponibile = vector_store.is_available()
    return {
        "mode": RETRIEVAL_MODE,
        "farmaci": len(farmaci.all()),
        "index": {
            "count": meta.get("count"),
            "collection": meta.get("collection", QDRANT_COLLECTION),
            "model": meta.get("model"),
            "dim": meta.get("dim"),
        },
        "qdrant": {
            "url_configured": bool(QDRANT_URL),
            "available": disponibile,
            "count": vector_store.count() if disponibile else 0,
        },
    }


@router.get("/rag/keepalive")
def rag_keepalive(request: Request):
    """Tocca il cluster Qdrant per evitare la sospensione del free tier."""
    _verifica_cron_auth(request)
    count = vector_store.count()
    payload = {"ok": count > 0, "qdrant_count": count}
    if count <= 0:
        return JSONResponse(status_code=503, content=payload)
    return payload


@router.post("/rag/keepalive")
def rag_keepalive_post(request: Request):
    return rag_keepalive(request)
