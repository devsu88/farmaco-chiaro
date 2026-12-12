"""Test dello streaming SSE della chat (POST /api/chat/stream e stream_chat)."""
from __future__ import annotations

import json

from fastapi.testclient import TestClient

from app.main import app
from graph.chat_graph import _JsonRispostaStreamExtractor, stream_chat

client = TestClient(app)


class _FakeChunk:
    def __init__(self, content: str, usage_metadata: dict | None = None):
        self.content = content
        self.usage_metadata = usage_metadata


class _FakeStreamingLLM:
    def __init__(self, streams: list[list[str] | Exception]):
        self._streams = list(streams)
        self.calls = 0

    def stream(self, messages):
        self.calls += 1
        item = self._streams.pop(0)
        if isinstance(item, Exception):
            raise item
        for idx, text in enumerate(item):
            usage = (
                {"input_tokens": 120, "output_tokens": 35, "total_tokens": 155}
                if idx == len(item) - 1
                else None
            )
            yield _FakeChunk(text, usage_metadata=usage)


def _parse_sse(raw: str) -> list[tuple[str, dict]]:
    events: list[tuple[str, dict]] = []
    for block in raw.strip().split("\n\n"):
        if not block.strip():
            continue
        event_name = "message"
        data_lines: list[str] = []
        for line in block.splitlines():
            if line.startswith("event:"):
                event_name = line[6:].strip()
            elif line.startswith("data:"):
                data_lines.append(line[5:].strip())
        if data_lines:
            events.append((event_name, json.loads("\n".join(data_lines))))
    return events


def test_json_risposta_stream_extractor_decodifica_escape_e_ignora_chiavi_json():
    payload = (
        '```json\n'
        '{"risposta": "Dose: \\"1 compressa\\".\\nCos\\u00ec funziona.", '
        '"fonti": [{"blocco_id": "012745_01_3_00"}], '
        '"informazione_trovata": true}\n'
        "```"
    )
    extractor = _JsonRispostaStreamExtractor()
    deltas = [extractor.feed(ch) for ch in payload]
    ricostruito = "".join(deltas)
    assert ricostruito == 'Dose: "1 compressa".\nCosì funziona.'
    assert "fonti" not in ricostruito
    assert "blocco_id" not in ricostruito


def test_stream_chat_red_flag_immediato_senza_chiamare_llm(monkeypatch):
    def _fail():
        raise AssertionError("Il modello non deve essere chiamato su red flag")

    monkeypatch.setattr("graph.chat_graph.get_llm", _fail)
    eventi = list(
        stream_chat(
            messaggi=[{"ruolo": "utente", "testo": "Non riesco a respirare e ho la gola gonfia"}],
            farmaco_id="012745_01",
            sessione_id="s-rf",
        )
    )
    assert len(eventi) == 1
    tipo, data = eventi[0]
    assert tipo == "done"
    assert data["red_flag"] is True
    assert data["urgenza"] == "emergenza"
    assert "112" in data["risposta"]


def test_stream_chat_emette_status_delta_e_done_con_fonti_verificate(monkeypatch):
    llm = _FakeStreamingLLM(
        [
            [
                '{"risposta": "Il foglio indica che Tachipirina ',
                'serve per alleviare dolore e febbre.", ',
                '"fonti": [], "informazione_trovata": true}',
            ]
        ]
    )
    monkeypatch.setattr("graph.chat_graph.get_llm", lambda: llm)

    eventi = list(
        stream_chat(
            messaggi=[{"ruolo": "utente", "testo": "A cosa serve per la febbre?"}],
            farmaco_id="012745_01",
            sessione_id="s-ok",
        )
    )
    tipi = [t for t, _ in eventi]
    assert "status" in tipi
    assert "delta" in tipi
    assert tipi[-1] == "done"

    testo_deltas = "".join(d["testo"] for t, d in eventi if t == "delta")
    assert testo_deltas == "Il foglio indica che Tachipirina serve per alleviare dolore e febbre."
    assert "{" not in testo_deltas
    assert '"fonti"' not in testo_deltas

    done = eventi[-1][1]
    assert done["risposta"] == testo_deltas
    assert done["fonti"]
    assert done["fonti"][0]["blocco_id"].startswith("012745_01_")
    assert done["usage"]["total_tokens"] == 155


def test_stream_chat_fallback_emette_reset_e_fonti_ancorate(monkeypatch):
    llm = _FakeStreamingLLM(
        [
            ['{"risposta": "Non trovato.", "fonti": [], "informazione_trovata": false}'],
            [
                '{"risposta": "Tachipirina è usata contro febbre e dolore.", '
                '"fonti": [], "informazione_trovata": true}'
            ],
        ]
    )
    monkeypatch.setattr("graph.chat_graph.get_llm", lambda: llm)

    eventi = list(
        stream_chat(
            messaggi=[{"ruolo": "utente", "testo": "A cosa serve per la febbre?"}],
            farmaco_id="012745_01",
            sessione_id="s-fb",
        )
    )
    fallback_status = [
        d for t, d in eventi if t == "status" and d.get("fase") == "fallback"
    ]
    assert fallback_status and fallback_status[0].get("reset") is True
    done = eventi[-1][1]
    assert done["fallback_usato"] is True
    assert done["fonti"]


def test_http_chat_stream_404_e_422():
    r404 = client.post(
        "/api/chat/stream",
        json={"farmaco_id": "inesistente", "messaggio": "A cosa serve?", "storico": []},
    )
    assert r404.status_code == 404

    r422 = client.post(
        "/api/chat/stream",
        json={"farmaco_id": "012745_01", "messaggio": "", "storico": []},
    )
    assert r422.status_code == 422


def test_http_chat_stream_sse_red_flag_e_unavailable(monkeypatch):
    r_rf = client.post(
        "/api/chat/stream",
        json={
            "farmaco_id": "012745_01",
            "messaggio": "Ho un forte dolore al petto e non riesco a respirare",
            "storico": [],
        },
    )
    assert r_rf.status_code == 200
    assert "text/event-stream" in r_rf.headers["content-type"]
    assert r_rf.headers.get("x-accel-buffering") == "no"
    eventi = _parse_sse(r_rf.text)
    assert len(eventi) == 1
    assert eventi[0][0] == "done"
    assert eventi[0][1]["red_flag"] is True
    assert "112" in eventi[0][1]["risposta"]
    assert eventi[0][1]["disclaimer"]

    monkeypatch.setattr("app.routes.chat.has_valid_api_key", lambda: False)
    r_unavail = client.post(
        "/api/chat/stream",
        json={"farmaco_id": "012745_01", "messaggio": "A cosa serve?", "storico": []},
    )
    assert r_unavail.status_code == 200
    eventi_u = _parse_sse(r_unavail.text)
    assert eventi_u[-1][0] == "done"
    assert eventi_u[-1][1]["fallback_usato"] is True


def test_http_chat_stream_sse_completo_ed_errore_provider(monkeypatch):
    monkeypatch.setattr("app.routes.chat.has_valid_api_key", lambda: True)
    llm_ok = _FakeStreamingLLM(
        [
            [
                '{"risposta": "Allevia febbre e dolore.", ',
                '"fonti": [], "informazione_trovata": true}',
            ]
        ]
    )
    monkeypatch.setattr("graph.chat_graph.get_llm", lambda: llm_ok)

    r_ok = client.post(
        "/api/chat/stream",
        json={"farmaco_id": "012745_01", "messaggio": "A cosa serve?", "storico": []},
    )
    assert r_ok.status_code == 200
    eventi = _parse_sse(r_ok.text)
    assert any(t == "status" for t, _ in eventi)
    assert any(t == "delta" for t, _ in eventi)
    assert eventi[-1][0] == "done"
    assert eventi[-1][1]["risposta"] == "Allevia febbre e dolore."
    assert eventi[-1][1]["fonti"]
    assert eventi[-1][1]["disclaimer"]

    # Errore provider -> evento "error" (mai falso negativo "Non ho trovato")
    llm_err = _FakeStreamingLLM([RuntimeError("upstream down")])
    monkeypatch.setattr("graph.chat_graph.get_llm", lambda: llm_err)
    r_err = client.post(
        "/api/chat/stream",
        json={"farmaco_id": "012745_01", "messaggio": "A cosa serve?", "storico": []},
    )
    assert r_err.status_code == 200
    eventi_err = _parse_sse(r_err.text)
    assert eventi_err[-1][0] == "error"
    assert eventi_err[-1][1]["status"] == 502
    assert "non ho trovato" not in eventi_err[-1][1]["messaggio"].lower()


def test_stream_chat_deduplica_fonti_per_blocco_id(monkeypatch):
    """Se il modello cita lo stesso blocco_id più volte, done.fonti non deve duplicarlo."""
    llm = _FakeStreamingLLM(
        [
            [
                '{"risposta": "Tachipirina serve per dolore e febbre.", ',
                '"fonti": [',
                '{"blocco_id": "012745_01_1_00", "citazione": "dolore"}, ',
                '{"blocco_id": "012745_01_1_00", "citazione": "febbre"}',
                '], "informazione_trovata": true}',
            ]
        ]
    )
    monkeypatch.setattr("graph.chat_graph.get_llm", lambda: llm)

    eventi = list(
        stream_chat(
            messaggi=[{"ruolo": "utente", "testo": "A cosa serve per la febbre?"}],
            farmaco_id="012745_01",
            sessione_id="s-dedup",
        )
    )
    done = eventi[-1][1]
    blocco_ids = [f["blocco_id"] for f in done["fonti"]]
    assert len(blocco_ids) == len(set(blocco_ids))
    assert blocco_ids.count("012745_01_1_00") <= 1
