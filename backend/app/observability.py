"""Request id, durata e log strutturati su middleware ASGI puro.

I log strutturati sono righe JSON pure su stdout: Vercel le raccoglie e restano
parsabili senza rimuovere prefissi o gestire traceback multilinea nel record
JSON. Non si registra mai il contenuto dei messaggi, del testo o delle risposte.
"""
from __future__ import annotations

import hashlib
import json
import logging
import re
import secrets
import sys
import time
import uuid

from starlette.requests import Request
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app import config

logger = logging.getLogger("app.observability")
error_logger = logging.getLogger("app.errors")

HOT_PATHS = {"/api/chat", "/api/simplify", "/api/tts"}
LOG_FORMAT = "%(asctime)s %(levelname)s %(name)s %(message)s"
STRUCTURED_LOGGERS = {"app.observability"}

REQUEST_ID_RE = re.compile(r"^[A-Za-z0-9._-]{1,64}$")
_RUNTIME_SALT = secrets.token_hex(16)


class StructuredFormatter(logging.Formatter):
    """Riga JSON pura (singola riga) per i log strutturati, formato normale per gli altri."""

    def format(self, record: logging.LogRecord) -> str:
        if record.name in STRUCTURED_LOGGERS:
            return record.getMessage()
        return super().format(record)


def configure_logging(level: int = logging.INFO) -> None:
    logging.basicConfig(level=level, format=LOG_FORMAT, stream=sys.stdout)
    for handler in logging.getLogger().handlers:
        handler.setFormatter(StructuredFormatter(LOG_FORMAT))


def sanitize_request_id(raw: str | None) -> str:
    """Accetta solo un request id compatto e sicuro; altrimenti ne genera uno nuovo."""
    if raw:
        candidate = raw.strip()
        if REQUEST_ID_RE.match(candidate):
            return candidate
    return uuid.uuid4().hex


def extract_client_ip_from_headers(
    headers: dict[str, str],
    peer_host: str | None = None,
) -> str:
    """Estrae l'IP del client dando priorità agli header gestiti dall'edge."""
    for header_name in ("x-vercel-forwarded-for", "x-real-ip", "x-forwarded-for"):
        raw = headers.get(header_name, "")
        if not raw:
            continue
        for part in raw.split(","):
            candidate = part.strip()
            if candidate:
                return candidate
    return peer_host or "unknown"


def _hash_ip(ip: str) -> str:
    salt = config.LOG_HASH_SALT or _RUNTIME_SALT
    return hashlib.sha256(f"{salt}:{ip or 'unknown'}".encode("utf-8")).hexdigest()[:12]


def client_hash(request: Request) -> str:
    headers = {k.lower(): v for k, v in request.headers.items()}
    peer = request.client.host if request.client else None
    return _hash_ip(extract_client_ip_from_headers(headers, peer))


def log_event(request: Request, event: str, **fields) -> None:
    payload = {
        "event": event,
        "request_id": getattr(request.state, "request_id", None),
        **fields,
    }
    logger.info(json.dumps(payload, ensure_ascii=False, default=str))


class RequestLogMiddleware:
    """Middleware ASGI puro: assegna X-Request-ID, logga JSONL e gestisce i 500 dentro CORS."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        headers = {
            k.decode("latin-1").lower(): v.decode("latin-1")
            for k, v in scope.get("headers", [])
        }
        request_id = sanitize_request_id(headers.get("x-request-id"))
        state = scope.setdefault("state", {})
        state["request_id"] = request_id

        client = scope.get("client")
        peer_host = client[0] if client else None
        ip_hash = _hash_ip(extract_client_ip_from_headers(headers, peer_host))
        method = scope.get("method", "GET")
        path = scope.get("path", "")
        start = time.perf_counter()

        status_code = 500
        response_started = False

        async def send_wrapper(message: Message) -> None:
            nonlocal status_code, response_started
            if message["type"] == "http.response.start":
                response_started = True
                status_code = message["status"]
                raw_headers = list(message.get("headers", []))
                raw_headers = [
                    (k, v) for k, v in raw_headers if k.lower() != b"x-request-id"
                ]
                raw_headers.append((b"x-request-id", request_id.encode("latin-1")))
                message = {**message, "headers": raw_headers}
            await send(message)

        try:
            await self.app(scope, receive, send_wrapper)
        except Exception:
            duration_ms = round((time.perf_counter() - start) * 1000, 1)
            error_logger.exception(
                "Errore non gestito su %s %s request_id=%s",
                method,
                path,
                request_id,
            )
            logger.info(
                json.dumps(
                    {
                        "event": "http_request",
                        "request_id": request_id,
                        "method": method,
                        "path": path,
                        "status": 500,
                        "duration_ms": duration_ms,
                        "client_hash": ip_hash,
                    }
                )
            )
            if not response_started:
                body = json.dumps(
                    {
                        "error": {
                            "code": "INTERNAL_ERROR",
                            "message": "Errore interno del servizio",
                        }
                    }
                ).encode("utf-8")
                await send(
                    {
                        "type": "http.response.start",
                        "status": 500,
                        "headers": [
                            (b"content-type", b"application/json"),
                            (b"content-length", str(len(body)).encode("latin-1")),
                            (b"x-request-id", request_id.encode("latin-1")),
                        ],
                    }
                )
                await send({"type": "http.response.body", "body": body})
            return

        duration_ms = round((time.perf_counter() - start) * 1000, 1)
        if path in HOT_PATHS or status_code >= 500:
            logger.info(
                json.dumps(
                    {
                        "event": "http_request",
                        "request_id": request_id,
                        "method": method,
                        "path": path,
                        "status": status_code,
                        "duration_ms": duration_ms,
                        "client_hash": ip_hash,
                    }
                )
            )
