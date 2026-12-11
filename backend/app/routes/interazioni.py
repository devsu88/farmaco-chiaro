"""Route per il controllo deterministico di interazioni e principi attivi duplicati."""
from __future__ import annotations

from fastapi import APIRouter, HTTPException, Request

from app.observability import log_event
from app.schemas import InterazioniRequest, InterazioniResponse
from services.interazioni import controlla_interazioni

router = APIRouter()


@router.post("/interazioni", response_model=InterazioniResponse)
def post_interazioni(req: InterazioniRequest, request: Request) -> dict:
    """Confronta da 2 a 6 fogli AIFA segnalando doppioni e menzioni incrociate."""
    try:
        risultato = controlla_interazioni(req.farmaco_ids)
    except KeyError as exc:
        detail = exc.args[0] if exc.args else "Farmaco non trovato"
        raise HTTPException(status_code=404, detail=str(detail)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    log_event(
        request,
        "interazioni_checked",
        n_farmaci=len(req.farmaco_ids),
        stato=risultato["stato"],
        n_doppioni=len(risultato["doppioni"]),
        n_interazioni=len(risultato["interazioni"]),
    )
    return risultato
