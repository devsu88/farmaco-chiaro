"""Rate limit in memoria e limiti di dimensione corpo per gli endpoint API.

Il limite è per IP e per istanza (best-effort documentato per la demo), con
tetto massimo di chiavi in memoria (eviction LRU) per prevenire crescita
illimitata su traffico con IP ruotati. Il limite ``MAX_REQUEST_BYTES`` è
applicato a livello ASGI sia su ``Content-Length`` sia in streaming
(``Transfer-Encoding: chunked``).
"""
from __future__ import annotations

import hmac
import json
import threading
import time
from collections import OrderedDict, deque
from dataclasses import dataclass

from fastapi import HTTPException, Request
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app import config
from app.observability import extract_client_ip_from_headers, log_event


@dataclass(frozen=True)
class Limit:
    max_requests: int
    window_seconds: float


LIMITS = {
    "chat": Limit(config.RATE_LIMIT_CHAT, config.RATE_LIMIT_WINDOW_SECONDS),
    "simplify": Limit(config.RATE_LIMIT_SIMPLIFY, config.RATE_LIMIT_WINDOW_SECONDS),
    "tts": Limit(config.RATE_LIMIT_TTS, config.RATE_LIMIT_WINDOW_SECONDS),
    "search_semantic": Limit(
        config.RATE_LIMIT_SEARCH_SEMANTIC, config.RATE_LIMIT_WINDOW_SECONDS
    ),
}


class SlidingWindowLimiter:
    """Finestra scorrevole thread-safe con clock iniettabile e cap LRU sulle chiavi."""

    def __init__(
        self,
        clock=time.monotonic,
        max_keys: int = config.RATE_LIMIT_MAX_KEYS,
    ) -> None:
        self._clock = clock
        self._max_keys = max(1, max_keys)
        self._events: OrderedDict[str, deque[float]] = OrderedDict()
        self._windows: dict[str, float] = {}
        self._lock = threading.Lock()
        self._hits = 0

    def hit(self, key: str, limit: Limit) -> tuple[bool, int, int]:
        """Registra un hit. Restituisce (consentito, retry_after, rimanenti)."""
        now = self._clock()
        with self._lock:
            self._hits += 1
            if self._hits % 1024 == 0:
                self._purge(now)

            events = self._events.get(key)
            if events is None:
                if len(self._events) >= self._max_keys:
                    self._purge(now)
                    while len(self._events) >= self._max_keys:
                        evicted_key, _ = self._events.popitem(last=False)
                        self._windows.pop(evicted_key, None)
                events = deque()
                self._events[key] = events
            else:
                self._events.move_to_end(key)

            self._windows[key] = limit.window_seconds
            cutoff = now - limit.window_seconds
            while events and events[0] <= cutoff:
                events.popleft()

            if len(events) >= limit.max_requests:
                retry_after = max(1, int(events[0] + limit.window_seconds - now) + 1)
                return False, retry_after, 0

            events.append(now)
            return True, 0, limit.max_requests - len(events)

    def reset(self) -> None:
        with self._lock:
            self._events.clear()
            self._windows.clear()
            self._hits = 0

    def _purge(self, now: float) -> None:
        for key, events in list(self._events.items()):
            cutoff = now - self._windows.get(key, 0)
            while events and events[0] <= cutoff:
                events.popleft()
            if not events:
                self._events.pop(key, None)
                self._windows.pop(key, None)


limiter = SlidingWindowLimiter()


def client_ip(request: Request) -> str:
    """IP del client: x-vercel-forwarded-for > x-real-ip > x-forwarded-for > peer."""
    headers = {k.lower(): v for k, v in request.headers.items()}
    peer = request.client.host if request.client else None
    return extract_client_ip_from_headers(headers, peer)


def _reject_large_body(request: Request) -> None:
    raw = request.headers.get("content-length")
    if not raw:
        return
    try:
        length = int(raw)
    except ValueError as exc:
        raise HTTPException(
            status_code=400, detail="Header Content-Length non valido"
        ) from exc
    if length < 0:
        raise HTTPException(status_code=400, detail="Header Content-Length non valido")
    if length > config.MAX_REQUEST_BYTES:
        raise HTTPException(status_code=413, detail="Richiesta troppo grande")


class _PayloadTooLargeError(Exception):
    pass


async def _send_json_error(send: Send, status_code: int, detail: str) -> None:
    body = json.dumps({"detail": detail}).encode("utf-8")
    await send(
        {
            "type": "http.response.start",
            "status": status_code,
            "headers": [
                (b"content-type", b"application/json"),
                (b"content-length", str(len(body)).encode("latin-1")),
            ],
        }
    )
    await send({"type": "http.response.body", "body": body})


class RequestBodyLimitMiddleware:
    """Middleware ASGI puro: impone MAX_REQUEST_BYTES (anche chunked) e secret proxy opzionale."""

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
        path = scope.get("path", "")

        # Se configurato, verifica che le chiamate /api/* provengano dal proxy fidato.
        secret = config.INTERNAL_PROXY_SECRET
        if secret and path.startswith("/api/"):
            supplied = headers.get("x-internal-proxy-secret", "")
            if not hmac.compare_digest(supplied, secret):
                await _send_json_error(send, 403, "Accesso non autorizzato")
                return

        max_bytes = config.MAX_REQUEST_BYTES
        raw_length = headers.get("content-length")
        if raw_length is not None:
            try:
                length = int(raw_length)
            except ValueError:
                await _send_json_error(send, 400, "Header Content-Length non valido")
                return
            if length < 0:
                await _send_json_error(send, 400, "Header Content-Length non valido")
                return
            if length > max_bytes:
                await _send_json_error(send, 413, "Richiesta troppo grande")
                return

        # Per richieste con body (incluso Transfer-Encoding: chunked senza
        # Content-Length) verifichiamo i byte letti prima che raggiungano l'app.
        method = scope.get("method", "GET").upper()
        if method not in {"POST", "PUT", "PATCH"}:
            await self.app(scope, receive, send)
            return

        total = 0
        chunks: list[bytes] = []
        while True:
            message: Message = await receive()
            if message["type"] == "http.disconnect":
                return
            chunk = message.get("body", b"")
            if chunk:
                total += len(chunk)
                if total > max_bytes:
                    await _send_json_error(send, 413, "Richiesta troppo grande")
                    return
                chunks.append(chunk)
            if not message.get("more_body", False):
                break

        full_body = b"".join(chunks)
        sent_body = False

        async def replay_receive() -> Message:
            nonlocal sent_body
            if not sent_body:
                sent_body = True
                return {"type": "http.request", "body": full_body, "more_body": False}
            return await receive()

        await self.app(scope, replay_receive, send)


def rate_limit(bucket: str):
    """Dependency FastAPI per un bucket configurato."""

    async def dependency(request: Request) -> None:
        _reject_large_body(request)
        limit = LIMITS[bucket]
        allowed, retry_after, _ = limiter.hit(
            f"{bucket}:{client_ip(request)}", limit
        )
        if not allowed:
            log_event(request, "rate_limited", bucket=bucket, retry_after=retry_after)
            raise HTTPException(
                status_code=429,
                detail="Troppe richieste. Riprova tra qualche secondo.",
                headers={
                    "Retry-After": str(retry_after),
                    "X-RateLimit-Limit": str(limit.max_requests),
                },
            )

    return dependency
