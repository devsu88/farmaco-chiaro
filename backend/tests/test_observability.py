"""Request id e log strutturati: header presente, JSON parsabile, no contenuti."""
from __future__ import annotations

import json
import logging

from fastapi.testclient import TestClient

from app.main import app
from app.observability import StructuredFormatter

client = TestClient(app)


def test_ogni_risposta_ha_un_request_id():
    risposta = client.get("/health")
    assert risposta.status_code == 200
    assert risposta.headers.get("x-request-id")


def test_endpoint_caldo_logga_json_senza_contenuto(monkeypatch, caplog):
    monkeypatch.setattr("app.routes.chat.has_valid_api_key", lambda: False)
    caplog.set_level(logging.INFO, logger="app.observability")

    segreto = "TESTO-CHE-NON-DEVE-FINIRE-NEI-LOG"
    risposta = client.post(
        "/api/chat",
        json={
            "farmaco_id": "012745_01",
            "messaggio": segreto,
            "storico": [],
        },
        headers={"x-forwarded-for": "203.0.113.9"},
    )
    assert risposta.status_code == 200

    eventi = []
    for record in caplog.records:
        if record.name != "app.observability":
            continue
        try:
            eventi.append(json.loads(record.getMessage()))
        except json.JSONDecodeError:
            continue

    http_request = next(evento for evento in eventi if evento["event"] == "http_request")
    assert http_request["path"] == "/api/chat"
    assert http_request["status"] == 200
    assert isinstance(http_request["duration_ms"], (int, float))
    assert http_request["request_id"] == risposta.headers["x-request-id"]
    assert http_request["client_hash"] != "203.0.113.9"
    assert "203.0.113.9" not in json.dumps(eventi)
    assert segreto not in json.dumps(eventi)


def test_rate_limit_logga_un_evento(monkeypatch, caplog):
    from app.rate_limit import LIMITS, Limit, limiter

    monkeypatch.setattr("app.routes.chat.has_valid_api_key", lambda: False)
    monkeypatch.setitem(LIMITS, "chat", Limit(1, 60))
    limiter.reset()
    caplog.set_level(logging.INFO, logger="app.observability")

    client.post("/api/chat", json={"farmaco_id": "012745_01", "messaggio": "x", "storico": []})
    seconda = client.post(
        "/api/chat", json={"farmaco_id": "012745_01", "messaggio": "x", "storico": []}
    )
    assert seconda.status_code == 429

    eventi = []
    for record in caplog.records:
        if record.name != "app.observability":
            continue
        try:
            eventi.append(json.loads(record.getMessage()))
        except json.JSONDecodeError:
            continue

    rate_limited = next(evento for evento in eventi if evento["event"] == "rate_limited")
    assert rate_limited["bucket"] == "chat"
    assert rate_limited["retry_after"] >= 1


def _record(message: str) -> logging.LogRecord:
    return logging.LogRecord(
        "app.observability", logging.INFO, __file__, 1, message, None, None
    )


def test_formatter_emette_json_puro_per_i_log_strutturati():
    formatter = StructuredFormatter("%(asctime)s %(levelname)s %(name)s %(message)s")
    riga = formatter.format(_record('{"event": "http_request", "status": 200}'))

    assert riga == '{"event": "http_request", "status": 200}'


def test_formatter_mantiene_il_prefisso_per_gli_altri_logger():
    formatter = StructuredFormatter("%(levelname)s %(name)s %(message)s")
    record = logging.LogRecord(
        "uvicorn.error", logging.INFO, __file__, 1, "avvio", None, None
    )

    assert formatter.format(record) == "INFO uvicorn.error avvio"


def test_request_id_sanitizzato():
    valido = client.get("/health", headers={"x-request-id": "req_abc-123.4"})
    assert valido.headers["x-request-id"] == "req_abc-123.4"

    invalido = client.get("/health", headers={"x-request-id": "bad id\t" + "x" * 100})
    assert invalido.headers["x-request-id"] != "bad id\t" + "x" * 100
    assert len(invalido.headers["x-request-id"]) == 32


def test_client_hash_usa_salt_non_reversibile(monkeypatch):
    import hashlib

    from app.observability import _hash_ip

    monkeypatch.setattr("app.config.LOG_HASH_SALT", "salt-segreto-test")
    salted = _hash_ip("203.0.113.9")
    unsalted = hashlib.sha256(b"203.0.113.9").hexdigest()[:12]
    assert salted != unsalted


def test_errore_500_mantiene_cors_request_id_e_jsonl_pulito(monkeypatch, caplog):
    def _boom(_q, semantic=False):
        raise RuntimeError("esplosione test")

    monkeypatch.setattr("app.routes.search.cerca_farmaci", _boom)
    caplog.set_level(logging.INFO, logger="app.observability")

    safe_client = TestClient(app, raise_server_exceptions=False)
    risposta = safe_client.get(
        "/api/search",
        params={"q": "febbre"},
        headers={
            "Origin": "http://localhost:3000",
            "X-Request-ID": "req-500-check",
        },
    )
    assert risposta.status_code == 500
    assert risposta.headers.get("access-control-allow-origin") == "http://localhost:3000"
    assert risposta.headers.get("x-request-id") == "req-500-check"
    assert risposta.json()["error"]["code"] == "INTERNAL_ERROR"

    obs_records = [
        r for r in caplog.records if r.name == "app.observability"
    ]
    assert len(obs_records) == 1
    assert obs_records[0].exc_info is None
    parsed = json.loads(obs_records[0].getMessage())
    assert parsed["status"] == 500
    assert parsed["request_id"] == "req-500-check"
