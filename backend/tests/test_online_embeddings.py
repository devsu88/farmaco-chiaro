"""Unit test per il client embedding runtime fast-fail."""
from __future__ import annotations

import pytest

from aifa_rag.embeddings import EmbeddingError
from services import embeddings, online_embeddings


class _FakeResponse:
    def __init__(self, status_code=200, payload=None, headers=None, bad_json=False):
        self.status_code = status_code
        self._payload = payload
        self.headers = headers or {}
        self._bad_json = bad_json

    def json(self):
        if self._bad_json:
            raise ValueError("invalid json")
        return self._payload


class _FakeClient:
    def __init__(self, responses):
        self._responses = list(responses)
        self.calls = 0

    def post(self, url, json=None, headers=None):
        self.calls += 1
        item = self._responses.pop(0)
        if isinstance(item, Exception):
            raise item
        return item

    def close(self):
        pass


@pytest.fixture(autouse=True)
def _reset_online_client():
    online_embeddings.close_client()
    embeddings.reset_query_cache()
    yield
    online_embeddings.close_client()
    embeddings.reset_query_cache()


def test_placeholder_o_missing_key_fallisce_subito(monkeypatch):
    monkeypatch.setattr(online_embeddings, "has_valid_api_key", lambda: False)
    with pytest.raises(EmbeddingError, match="OPENROUTER_API_KEY"):
        online_embeddings.embed_query_online("mal di testa")


def test_429_attiva_cooldown_limitato_senza_sleep(monkeypatch):
    client = _FakeClient(
        [_FakeResponse(status_code=429, headers={"Retry-After": "9999"})]
    )
    monkeypatch.setattr(online_embeddings, "has_valid_api_key", lambda: True)
    monkeypatch.setattr(online_embeddings, "_get_client", lambda: client)

    with pytest.raises(EmbeddingError, match="429"):
        online_embeddings.embed_query_online("febbre")

    assert online_embeddings._in_cooldown() is True
    # La seconda chiamata fallisce subito in cooldown senza toccare la rete.
    with pytest.raises(EmbeddingError, match="cooldown"):
        online_embeddings.embed_query_online("febbre")
    assert client.calls == 1


def test_json_invalido_solleva_embedding_error(monkeypatch):
    client = _FakeClient([_FakeResponse(status_code=200, bad_json=True)])
    monkeypatch.setattr(online_embeddings, "has_valid_api_key", lambda: True)
    monkeypatch.setattr(online_embeddings, "_get_client", lambda: client)

    with pytest.raises(EmbeddingError, match="JSON"):
        online_embeddings.embed_query_online("tachipirina")


def test_cache_query_normalizza_maiuscole_e_spazi(monkeypatch):
    client = _FakeClient(
        [_FakeResponse(status_code=200, payload={"data": [{"embedding": [0.5, 1.5]}]})]
    )
    monkeypatch.setattr(online_embeddings, "has_valid_api_key", lambda: True)
    monkeypatch.setattr(online_embeddings, "_get_client", lambda: client)

    v1 = embeddings.embed_query("  Tachipirina   Febbre ")
    v2 = embeddings.embed_query("tachipirina febbre")
    assert v1 == [0.5, 1.5]
    assert v2 == [0.5, 1.5]
    assert client.calls == 1


def test_default_online_model_e_dimensions():
    from app import config as app_config

    assert app_config.ONLINE_EMBEDDING_MODEL == "qwen/qwen3-embedding-8b"
    assert app_config.ONLINE_EMBEDDING_DIMENSIONS == 1536


class _CaptureClient:
    """Registra il payload POST senza mockare il formato della richiesta."""

    def __init__(self):
        self.payload = None

    def post(self, url, json=None, headers=None):
        self.payload = json
        return _FakeResponse(status_code=200, payload={"data": [{"embedding": [0.5]}]})

    def close(self):
        pass


def test_payload_includes_dimensions_and_qwen_format(monkeypatch):
    client = _CaptureClient()
    monkeypatch.setattr(online_embeddings, "has_valid_api_key", lambda: True)
    monkeypatch.setattr(online_embeddings, "_get_client", lambda: client)
    monkeypatch.setattr(online_embeddings, "ONLINE_EMBEDDING_DIMENSIONS", 1536)

    online_embeddings.embed_query_online(
        "dose del Mobic", model="qwen/qwen3-embedding-8b"
    )

    assert client.payload["dimensions"] == 1536
    assert client.payload["input"] == [
        "Instruct: Given a web search query, retrieve relevant passages "
        "that answer the query\nQuery: dose del Mobic"
    ]


def test_payload_non_qwen_model_keeps_plain_query(monkeypatch):
    client = _CaptureClient()
    monkeypatch.setattr(online_embeddings, "has_valid_api_key", lambda: True)
    monkeypatch.setattr(online_embeddings, "_get_client", lambda: client)
    monkeypatch.setattr(online_embeddings, "ONLINE_EMBEDDING_DIMENSIONS", 0)

    online_embeddings.embed_query_online(
        "febbre", model="nvidia/nemotron-3.5-embed-1b:free"
    )

    assert "dimensions" not in client.payload
    assert client.payload["input"] == ["febbre"]
