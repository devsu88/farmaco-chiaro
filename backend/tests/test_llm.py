"""Test unitari per la factory LLM condivisa (app/llm.py)."""
from __future__ import annotations

from app import llm


def test_has_valid_api_key_rifiuta_vuota_e_placeholder(monkeypatch):
    monkeypatch.setattr(llm, "OPENROUTER_API_KEY", "")
    assert llm.has_valid_api_key() is False

    monkeypatch.setattr(llm, "OPENROUTER_API_KEY", "la_tua_api_key_qui")
    assert llm.has_valid_api_key() is False

    monkeypatch.setattr(llm, "OPENROUTER_API_KEY", "sk-or-v1-real-key")
    assert llm.has_valid_api_key() is True


def test_build_llm_disabilita_reasoning_e_retry(monkeypatch):
    captured: dict = {}

    class FakeChatOpenAI:
        def __init__(self, **kwargs):
            captured.update(kwargs)

    monkeypatch.setattr(llm, "ChatOpenAI", FakeChatOpenAI)
    monkeypatch.setattr(llm, "OPENROUTER_API_KEY", "sk-or-v1-test")

    client = llm.build_llm(model="custom/model:free", temperature=0.1, max_tokens=512)
    assert isinstance(client, FakeChatOpenAI)
    assert captured["base_url"] == llm.OPENROUTER_BASE_URL
    assert captured["api_key"] == "sk-or-v1-test"
    assert captured["model"] == "custom/model:free"
    assert captured["temperature"] == 0.1
    assert captured["max_tokens"] == 512
    assert captured["timeout"] == llm.LLM_TIMEOUT
    assert captured["max_retries"] == 0
    assert captured["extra_body"] == {"reasoning": {"enabled": False}}


def test_build_llm_usa_simplify_model_come_default(monkeypatch):
    captured: dict = {}

    class FakeChatOpenAI:
        def __init__(self, **kwargs):
            captured.update(kwargs)

    monkeypatch.setattr(llm, "ChatOpenAI", FakeChatOpenAI)
    llm.build_llm()
    assert captured["model"] == llm.SIMPLIFY_MODEL
