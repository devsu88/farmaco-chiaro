"""FastAPI app per Farmaco Chiaro."""
from __future__ import annotations

import logging
from contextlib import asynccontextmanager

from dotenv import load_dotenv
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app import farmaci
from app.config import FRONTEND_ORIGINS
from app.observability import RequestLogMiddleware, configure_logging
from app.rate_limit import RequestBodyLimitMiddleware
from app.routes import chat, interazioni, rag, search, simplify, tts
from app.routes import farmaci as farmaci_routes
from app.routes import scenari as scenari_routes
from app.version import BUILD_TIME, COMMIT_SHA
from services import online_embeddings, retrieval, scenari, vector_store

load_dotenv()
configure_logging()
logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    """Precarica registro e indici allo startup e rilascia i client allo shutdown."""
    try:
        farmaci.all()
        retrieval.warmup()
        scenari.elenco_scenari()
    except Exception:
        logger.warning("Warmup iniziale incompleto", exc_info=True)
    yield
    vector_store.reset_client()
    online_embeddings.close_client()


app = FastAPI(title="Farmaco Chiaro API", version="0.3.0", lifespan=lifespan)

# Ordine Starlette (l'ultimo aggiunto è il più esterno):
# CORS -> RequestLogMiddleware (cattura 500 + X-Request-ID) -> RequestBodyLimitMiddleware -> Routes
app.add_middleware(RequestBodyLimitMiddleware)
app.add_middleware(RequestLogMiddleware)
app.add_middleware(
    CORSMiddleware,
    allow_origins=FRONTEND_ORIGINS,
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Content-Type", "X-Request-ID"],
    expose_headers=["Retry-After", "X-Request-ID", "X-RateLimit-Limit"],
)

app.include_router(farmaci_routes.router, prefix="/api")
app.include_router(search.router, prefix="/api")
app.include_router(simplify.router, prefix="/api")
app.include_router(tts.router, prefix="/api")
app.include_router(chat.router, prefix="/api")
app.include_router(scenari_routes.router, prefix="/api")
app.include_router(interazioni.router, prefix="/api")
app.include_router(rag.router, prefix="/api")


@app.get("/")
async def root() -> dict:
    return {"status": "ok", "service": "farmaco-chiaro-backend"}


@app.get("/health")
async def health() -> dict:
    return {
        "status": "healthy",
        "commit": COMMIT_SHA,
        "built_at": BUILD_TIME,
    }


@app.get("/ready")
async def ready():
    """Readiness: registro, artefatti e (non bloccante) Qdrant."""
    try:
        mancanti = farmaci.valida_file()
        if mancanti:
            logger.error("Artefatti RAG mancanti: %s", mancanti)
            return JSONResponse(
                status_code=503,
                content={
                    "status": "not_ready",
                    "error": "Artefatti RAG mancanti",
                },
            )
        totale_farmaci = len(farmaci.all())
    except Exception:
        logger.exception("Errore nel controllo readiness")
        return JSONResponse(
            status_code=503,
            content={"status": "not_ready", "error": "Servizio non pronto"},
        )
    return {
        "status": "ready",
        "farmaci": totale_farmaci,
        "qdrant": vector_store.is_available(),
    }
