"""Route del chatbot con retrieval, citazioni, SSE streaming e sessioni stateless."""
from __future__ import annotations

import json
import logging
import uuid
from collections.abc import Iterator

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import StreamingResponse

from app import farmaci
from app.llm import CHAT_MODEL, has_valid_api_key
from app.observability import log_event
from app.rate_limit import rate_limit
from app.schemas import ChatRequest, ChatResponse
from graph.chat_graph import (
    RED_FLAG_RESPONSE,
    ChatProviderError,
    rileva_emergenza,
    run_chat,
    stream_chat,
)

logger = logging.getLogger(__name__)
router = APIRouter()

RUOLI_VALIDI = {"utente", "assistente"}

_PROVIDER_ERROR_DETAIL = (
    "Servizio chat non disponibile al momento. Consulta il foglio "
    "illustrativo originale o riprova tra poco."
)
_UNAVAILABLE_RESPONSE = (
    "Il chatbot non è disponibile al momento. Consulta il foglio "
    "illustrativo originale o chiedi al medico o al farmacista."
)


def _format_sse(event: str, payload: dict) -> str:
    return f"event: {event}\ndata: {json.dumps(payload, ensure_ascii=False)}\n\n"


def _prepara_messaggi(req: ChatRequest) -> list[dict[str, str]]:
    messaggi = [
        {"ruolo": m.ruolo, "testo": m.testo}
        for m in req.storico
        if m.ruolo in RUOLI_VALIDI and m.testo.strip()
    ]
    messaggi.append({"ruolo": "utente", "testo": req.messaggio})
    return messaggi


def _log_chat_completed(
    request: Request,
    farmaco_id: str,
    result: dict,
    *,
    stream: bool = False,
) -> None:
    usage = result.get("usage") or {}
    log_event(
        request,
        "chat_completed",
        farmaco_id=farmaco_id,
        fonti=len(result["fonti"]),
        fallback_usato=result.get("fallback_usato", False),
        red_flag=result.get("red_flag", False),
        stream=stream,
        model=CHAT_MODEL,
        prompt_tokens=usage.get("prompt_tokens", 0),
        completion_tokens=usage.get("completion_tokens", 0),
        total_tokens=usage.get("total_tokens", 0),
    )


@router.post(
    "/chat",
    response_model=ChatResponse,
    dependencies=[Depends(rate_limit("chat"))],
)
def chat(req: ChatRequest, request: Request) -> ChatResponse:
    """Risponde a una domanda sul farmaco citando i blocchi del foglio."""
    try:
        farmaci.require(req.farmaco_id)
    except KeyError as exc:
        raise HTTPException(
            status_code=404,
            detail=f"Farmaco non trovato: {req.farmaco_id}",
        ) from exc

    sessione_id = req.sessione_id or str(uuid.uuid4())

    # L'escalation di emergenza è deterministica e deve funzionare sempre,
    # anche quando il provider LLM non è configurato o non raggiungibile.
    if rileva_emergenza(req.messaggio):
        log_event(request, "chat_red_flag", farmaco_id=req.farmaco_id)
        return ChatResponse(
            risposta=RED_FLAG_RESPONSE,
            fonti=[],
            sessione_id=sessione_id,
            fallback_usato=False,
            red_flag=True,
            urgenza="emergenza",
        )

    if not has_valid_api_key():
        log_event(request, "chat_unavailable", farmaco_id=req.farmaco_id)
        return ChatResponse(
            risposta=_UNAVAILABLE_RESPONSE,
            fonti=[],
            sessione_id=sessione_id,
            fallback_usato=True,
        )

    messaggi = _prepara_messaggi(req)

    try:
        result = run_chat(
            messaggi=messaggi,
            farmaco_id=req.farmaco_id,
            sessione_id=sessione_id,
        )
    except ChatProviderError as exc:
        logger.warning("Provider chat non disponibile per farmaco=%s", req.farmaco_id)
        log_event(request, "chat_failed", farmaco_id=req.farmaco_id)
        raise HTTPException(status_code=502, detail=_PROVIDER_ERROR_DETAIL) from exc
    except Exception as exc:
        logger.exception("Errore nella chat per farmaco=%s", req.farmaco_id)
        log_event(request, "chat_failed", farmaco_id=req.farmaco_id)
        raise HTTPException(status_code=502, detail=_PROVIDER_ERROR_DETAIL) from exc

    _log_chat_completed(request, req.farmaco_id, result, stream=False)

    return ChatResponse(
        risposta=result["risposta"],
        fonti=result["fonti"],
        sessione_id=result.get("sessione_id", sessione_id),
        fallback_usato=result.get("fallback_usato", False),
        red_flag=result.get("red_flag", False),
        urgenza=result.get("urgenza"),
    )


@router.post(
    "/chat/stream",
    dependencies=[Depends(rate_limit("chat"))],
)
def chat_stream(req: ChatRequest, request: Request) -> StreamingResponse:
    """Versione SSE streaming della chat: emette eventi status, delta, done o error."""
    try:
        farmaci.require(req.farmaco_id)
    except KeyError as exc:
        raise HTTPException(
            status_code=404,
            detail=f"Farmaco non trovato: {req.farmaco_id}",
        ) from exc

    sessione_id = req.sessione_id or str(uuid.uuid4())
    messaggi = _prepara_messaggi(req)

    def genera_eventi() -> Iterator[str]:
        if rileva_emergenza(req.messaggio):
            log_event(request, "chat_red_flag", farmaco_id=req.farmaco_id, stream=True)
            risposta = ChatResponse(
                risposta=RED_FLAG_RESPONSE,
                fonti=[],
                sessione_id=sessione_id,
                fallback_usato=False,
                red_flag=True,
                urgenza="emergenza",
            )
            yield _format_sse("done", risposta.model_dump())
            return

        if not has_valid_api_key():
            log_event(request, "chat_unavailable", farmaco_id=req.farmaco_id, stream=True)
            risposta = ChatResponse(
                risposta=_UNAVAILABLE_RESPONSE,
                fonti=[],
                sessione_id=sessione_id,
                fallback_usato=True,
            )
            yield _format_sse("done", risposta.model_dump())
            return

        try:
            for ev_tipo, ev_data in stream_chat(
                messaggi=messaggi,
                farmaco_id=req.farmaco_id,
                sessione_id=sessione_id,
            ):
                if ev_tipo == "done":
                    _log_chat_completed(request, req.farmaco_id, ev_data, stream=True)
                    risposta = ChatResponse(
                        risposta=ev_data["risposta"],
                        fonti=ev_data["fonti"],
                        sessione_id=ev_data.get("sessione_id", sessione_id),
                        fallback_usato=ev_data.get("fallback_usato", False),
                        red_flag=ev_data.get("red_flag", False),
                        urgenza=ev_data.get("urgenza"),
                    )
                    yield _format_sse("done", risposta.model_dump())
                else:
                    yield _format_sse(ev_tipo, ev_data)
        except ChatProviderError:
            logger.warning(
                "Provider chat streaming non disponibile per farmaco=%s",
                req.farmaco_id,
            )
            log_event(request, "chat_failed", farmaco_id=req.farmaco_id, stream=True)
            yield _format_sse(
                "error",
                {"messaggio": _PROVIDER_ERROR_DETAIL, "status": 502},
            )
        except Exception:
            logger.exception("Errore nella chat streaming per farmaco=%s", req.farmaco_id)
            log_event(request, "chat_failed", farmaco_id=req.farmaco_id, stream=True)
            yield _format_sse(
                "error",
                {"messaggio": _PROVIDER_ERROR_DETAIL, "status": 502},
            )

    return StreamingResponse(
        genera_eventi(),
        media_type="text/event-stream; charset=utf-8",
        headers={
            "Cache-Control": "no-store",
            "X-Accel-Buffering": "no",
        },
    )
