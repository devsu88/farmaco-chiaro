import pytest

from app.json_utils import parse_json_object
from graph.chat_graph import (
    ChatProviderError,
    _is_meta_domanda,
    dopo_generazione,
    dopo_recupero,
    dopo_riscrittura,
    nodo_espandi_query,
    nodo_fallback,
    nodo_retrieval,
    nodo_riscrivi_query,
    run_chat,
)


class _FakeResponse:
    def __init__(self, content):
        self.content = content


class _FakeLLM:
    def __init__(self, responses):
        self._responses = list(responses)
        self.calls = 0

    def invoke(self, messages):
        self.calls += 1
        item = self._responses.pop(0)
        if isinstance(item, Exception):
            raise item
        return _FakeResponse(item)


def test_retrieval_usa_la_query_originale():
    state = {
        "messaggi": [
            {"ruolo": "utente", "testo": "Posso prenderlo se ho il mal di testa?"}
        ],
        "farmaco_id": "012745_01",
    }
    risultato = nodo_retrieval(state)
    candidati = risultato["candidati_retrieval"]
    assert candidati
    assert "Che cos" in candidati[0]["sezione"]


def test_senza_candidati_si_espande_la_query():
    assert dopo_recupero({"candidati_retrieval": []}) == "espandi"
    assert (
        dopo_recupero({"candidati_retrieval": [{"blocco_id": "x", "score": 0.1}]})
        == "genera"
    )
    assert (
        dopo_recupero({"candidati_retrieval": [{"blocco_id": "x", "score": 3.0}]})
        == "genera"
    )


def test_riconosce_domande_sulla_conversazione():
    assert _is_meta_domanda("ti ho già chiesto sullo stomaco?")
    assert _is_meta_domanda("riassumi la conversazione")
    assert not _is_meta_domanda("posso prenderlo con il mal di testa?")


def test_turno_1_riassumi_consulta_comunque_il_foglio():
    risultato = nodo_riscrivi_query(
        {
            "messaggi": [
                {"ruolo": "utente", "testo": "Riassumi gli effetti indesiderati"}
            ],
            "farmaco_id": "012745_01",
        }
    )
    assert risultato["domanda_meta"] is False
    assert risultato["query_riscritta"] == "Riassumi gli effetti indesiderati"


def test_dopo_riscrittura_e_dopo_generazione():
    assert dopo_riscrittura({"domanda_meta": True}) == "meta"
    assert dopo_riscrittura({"domanda_meta": False}) == "recupera"
    assert dopo_generazione({"informazione_trovata": True}) == "fine"
    assert dopo_generazione({"informazione_trovata": False}) == "fallback"


def test_red_flag_escala_senza_chiamare_llm(monkeypatch):
    def _fail():
        raise AssertionError("Il modello non deve essere chiamato su red flag")

    monkeypatch.setattr("graph.chat_graph.get_llm", _fail)
    risultato = run_chat(
        messaggi=[
            {
                "ruolo": "utente",
                "testo": "Non riesco a respirare e mi si è gonfiata la gola",
            }
        ],
        farmaco_id="012745_01",
        sessione_id="s-emergenza",
    )
    assert risultato["red_flag"] is True
    assert risultato["urgenza"] == "emergenza"
    assert "112" in risultato["risposta"]
    assert risultato["fonti"] == []


def test_errore_provider_solleva_eccezione_senza_falso_negativo(monkeypatch):
    llm = _FakeLLM([RuntimeError("timeout upstream")])
    monkeypatch.setattr("graph.chat_graph.get_llm", lambda: llm)

    with pytest.raises(ChatProviderError):
        run_chat(
            messaggi=[{"ruolo": "utente", "testo": "Posso prenderlo con il mal di testa?"}],
            farmaco_id="012745_01",
            sessione_id="s-err",
        )
    # Nessun secondo tentativo via nodo_fallback.
    assert llm.calls == 1


def test_content_none_non_diventa_stringa_none(monkeypatch):
    llm = _FakeLLM([None])
    monkeypatch.setattr("graph.chat_graph.get_llm", lambda: llm)

    with pytest.raises(ChatProviderError):
        run_chat(
            messaggi=[{"ruolo": "utente", "testo": "Posso prenderlo con il mal di testa?"}],
            farmaco_id="012745_01",
            sessione_id="s-none",
        )

    llm_none = _FakeLLM([None, None])
    monkeypatch.setattr("graph.chat_graph.get_llm", lambda: llm_none)
    riscritta = nodo_riscrivi_query(
        {
            "messaggi": [
                {"ruolo": "utente", "testo": "Serve per la febbre?"},
                {"ruolo": "assistente", "testo": "Sì."},
                {"ruolo": "utente", "testo": "E per il mal di testa?"},
            ],
            "farmaco_id": "012745_01",
        }
    )
    assert riscritta["query_riscritta"] == "E per il mal di testa?"

    espansa = nodo_espandi_query(
        {
            "messaggi": [{"ruolo": "utente", "testo": "dose adulti"}],
            "farmaco_id": "012745_01",
            "query_riscritta": "dose adulti",
        }
    )
    assert espansa["query_espansa"] == "dose adulti"


def test_nodo_fallback_produce_citazioni_verificabili(monkeypatch):
    risposta_json = (
        '{"risposta": "Il foglio illustrativo indica che Tachipirina è usata per febbre e dolore.",'
        ' "fonti": [], "informazione_trovata": true}'
    )
    llm = _FakeLLM([risposta_json])
    monkeypatch.setattr("graph.chat_graph.get_llm", lambda: llm)

    risultato = nodo_fallback(
        {
            "messaggi": [{"ruolo": "utente", "testo": "A cosa serve per la febbre?"}],
            "farmaco_id": "012745_01",
            "query_riscritta": "A cosa serve per la febbre?",
        }
    )
    assert risultato["fallback_usato"] is True
    assert risultato["fonti_citate"]
    assert risultato["fonti_citate"][0]["blocco_id"].startswith("012745_01_")


def test_parse_json_object_tollera_fence_maiuscolo_e_graffe_finali():
    grezzo = '```JSON\n{"risposta": "ok", "informazione_trovata": true}\n```\nNota: {extra}'
    assert parse_json_object(grezzo) == {
        "risposta": "ok",
        "informazione_trovata": True,
    }
