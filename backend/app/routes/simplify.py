"""Route di semplificazione ETR."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Request

from app import farmaci
from app.llm import SIMPLIFY_MODEL, build_llm, has_valid_api_key
from app.observability import log_event
from app.rate_limit import rate_limit
from app.schemas import SimplifyRequest, SimplifyResponse
from services import cache
from services.simplify import (
    fallback,
    pulisci_testo,
    risultato_verificato_per_cache,
    semplifica,
    testo_da_documento,
)

router = APIRouter()


@router.get("/simplify/status")
def simplify_status() -> dict:
    """Stato del servizio di semplificazione (utile al frontend)."""
    return {
        "disponibile": has_valid_api_key(),
        "modello": SIMPLIFY_MODEL,
    }


@router.post(
    "/simplify",
    response_model=SimplifyResponse,
    dependencies=[Depends(rate_limit("simplify"))],
)
def simplify(req: SimplifyRequest, request: Request) -> dict:
    """Semplifica una sezione del foglio illustrativo o un testo arbitrario."""
    nome_farmaco = ""
    if req.testo is not None:
        testo = req.testo
    else:
        try:
            testo = testo_da_documento(req.farmaco_id, req.sezione)
        except KeyError as exc:
            raise HTTPException(
                status_code=404,
                detail=f"Farmaco non trovato: {req.farmaco_id}",
            ) from exc
        if not testo:
            raise HTTPException(
                status_code=404,
                detail="Sezione non disponibile per questo foglio illustrativo",
            )
        farmaco_corrente = farmaci.get(req.farmaco_id)
        if farmaco_corrente is not None:
            nome_farmaco = farmaco_corrente.nome

    testo = pulisci_testo(testo)

    if not req.forza:
        cached = cache.leggi_semplificazione(
            testo, SIMPLIFY_MODEL, contesto=nome_farmaco
        )
        if cached is not None and risultato_verificato_per_cache(
            testo, cached, nome_farmaco=nome_farmaco
        ):
            log_event(
                request,
                "simplify_completed",
                farmaco_id=req.farmaco_id,
                sezione=req.sezione,
                cached=True,
                errore=None,
                model=SIMPLIFY_MODEL,
                prompt_tokens=0,
                completion_tokens=0,
                total_tokens=0,
            )
            return {**cached, "cached": True}

    if not has_valid_api_key():
        log_event(
            request,
            "simplify_completed",
            farmaco_id=req.farmaco_id,
            sezione=req.sezione,
            cached=False,
            errore="api_key",
            model=SIMPLIFY_MODEL,
            prompt_tokens=0,
            completion_tokens=0,
            total_tokens=0,
        )
        return fallback("Servizio di semplificazione non disponibile al momento")

    llm = build_llm(model=SIMPLIFY_MODEL, temperature=0.2, max_tokens=2000)
    risultato = semplifica(
        testo, llm, forza=req.forza, nome_farmaco=nome_farmaco
    )
    usage = risultato.get("usage") or {}
    log_event(
        request,
        "simplify_completed",
        farmaco_id=req.farmaco_id,
        sezione=req.sezione,
        cached=False,
        errore=risultato.get("errore"),
        model=SIMPLIFY_MODEL,
        prompt_tokens=usage.get("prompt_tokens", 0),
        completion_tokens=usage.get("completion_tokens", 0),
        total_tokens=usage.get("total_tokens", 0),
    )
    return risultato
