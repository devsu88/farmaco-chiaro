from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_health_e_ready():
    assert client.get("/health").status_code == 200
    ready = client.get("/ready")
    assert ready.status_code == 200
    assert ready.json()["farmaci"] == 2482


def test_lista_farmaci_rimossa():
    assert client.get("/api/farmaci").status_code in {404, 405}


def test_dettaglio_e_documento():
    dettaglio = client.get("/api/farmaci/012745_01")
    assert dettaglio.status_code == 200
    assert dettaglio.json()["nome"] == "TACHIPIRINA 1000 mg compresse"
    assert "sezioni" in dettaglio.json()

    documento = client.get("/api/farmaci/012745_01/documento")
    assert documento.status_code == 200
    assert documento.json()["sezioni"]


def test_dettaglio_inesistente():
    assert client.get("/api/farmaci/nope").status_code == 404


def test_ricerca_restituisce_nome():
    risposta = client.get(
        "/api/search", params={"q": "tachipirina 1000 mg compresse"}
    )
    assert risposta.status_code == 200
    risultati = risposta.json()["risultati"]
    assert risultati
    assert risultati[0]["id"] == "012745_01"


def test_rag_status():
    corpo = client.get("/api/rag/status").json()
    assert corpo["farmaci"] == 2482
    assert corpo["mode"] == "bm25"
    assert "qdrant" in corpo


def test_rag_keepalive_segnala_il_conteggio(monkeypatch):
    monkeypatch.setattr("app.routes.rag.vector_store.count", lambda: 12947)
    corpo = client.get("/api/rag/keepalive").json()
    assert corpo == {"ok": True, "qdrant_count": 12947}


def test_rag_keepalive_con_qdrant_vuoto(monkeypatch):
    monkeypatch.setattr("app.routes.rag.vector_store.count", lambda: 0)
    risposta = client.get("/api/rag/keepalive")
    assert risposta.status_code == 503
    assert risposta.json()["ok"] is False


def test_rag_keepalive_richiede_cron_secret_se_configurato(monkeypatch):
    monkeypatch.setattr("app.config.CRON_SECRET", "cron-segreto")
    monkeypatch.setattr("app.routes.rag.vector_store.count", lambda: 100)

    assert client.get("/api/rag/keepalive").status_code == 401
    assert (
        client.get(
            "/api/rag/keepalive",
            headers={"Authorization": "Bearer sbagliato"},
        ).status_code
        == 401
    )
    ok = client.get(
        "/api/rag/keepalive",
        headers={"Authorization": "Bearer cron-segreto"},
    )
    assert ok.status_code == 200
    assert ok.json() == {"ok": True, "qdrant_count": 100}


def test_path_id_invalido_rifiutato_422():
    assert client.get("/api/farmaci/bad.id").status_code == 422
    assert (
        client.post(
            "/api/scenari/bad.id",
            json={"farmaco_id": "012745_01"},
        ).status_code
        == 422
    )


def test_ready_non_espone_path_o_eccezioni_interne(monkeypatch):
    monkeypatch.setattr(
        "app.main.farmaci.valida_file",
        lambda: ["/app/data/rag/chunks.jsonl"],
    )
    risposta = client.get("/ready")
    assert risposta.status_code == 503
    assert "/app/data/rag" not in risposta.text
    assert risposta.json()["status"] == "not_ready"


def test_chat_senza_api_key_restituisce_sessione_uuid(monkeypatch):
    monkeypatch.setattr("app.routes.chat.has_valid_api_key", lambda: False)
    risposta = client.post(
        "/api/chat",
        json={
            "farmaco_id": "012745_01",
            "messaggio": "Posso prenderlo con il mal di testa?",
            "storico": [],
        },
    )
    assert risposta.status_code == 200
    body = risposta.json()
    assert body["sessione_id"] != "default"
    assert body["fallback_usato"] is True
    assert "API key OpenRouter" not in body["risposta"]
    assert "disclaimer" in body


def test_chat_farmaco_inesistente_restituisce_404():
    risposta = client.post(
        "/api/chat",
        json={
            "farmaco_id": "farmaco_che_non_esiste",
            "messaggio": "A cosa serve?",
            "storico": [],
        },
    )
    assert risposta.status_code == 404


def test_chat_red_flag_escala_anche_senza_api_key(monkeypatch):
    monkeypatch.setattr("app.routes.chat.has_valid_api_key", lambda: False)
    risposta = client.post(
        "/api/chat",
        json={
            "farmaco_id": "012745_01",
            "messaggio": "Non riesco a respirare e mi si è gonfiata la gola",
            "storico": [],
        },
    )
    assert risposta.status_code == 200
    body = risposta.json()
    assert body["red_flag"] is True
    assert body["urgenza"] == "emergenza"
    assert "112" in body["risposta"]


def test_chat_errore_provider_restituisce_502(monkeypatch):
    from graph.chat_graph import ChatProviderError

    monkeypatch.setattr("app.routes.chat.has_valid_api_key", lambda: True)

    def _boom(**kwargs):
        raise ChatProviderError("provider timeout")

    monkeypatch.setattr("app.routes.chat.run_chat", _boom)
    risposta = client.post(
        "/api/chat",
        json={
            "farmaco_id": "012745_01",
            "messaggio": "Posso prenderlo con la febbre?",
            "storico": [],
        },
    )
    assert risposta.status_code == 502


def test_simplify_senza_api_key_restituisce_fallback(monkeypatch):
    monkeypatch.setattr("app.routes.simplify.has_valid_api_key", lambda: False)
    risposta = client.post(
        "/api/simplify",
        json={"farmaco_id": "012745_01", "testo": "Testo di prova."},
    )
    assert risposta.status_code == 200
    body = risposta.json()
    assert body["errore"]
    assert "API key OpenRouter" not in body["errore"]
    assert "disclaimer" in body


def test_simplify_testo_solo_spazi_rifiutato_422():
    risposta = client.post(
        "/api/simplify",
        json={"farmaco_id": "012745_01", "testo": "   "},
    )
    assert risposta.status_code == 422


def test_simplify_farmaco_inesistente_restituisce_404():
    risposta = client.post(
        "/api/simplify",
        json={"farmaco_id": "farmaco_che_non_esiste"},
    )
    assert risposta.status_code == 404
    assert "Farmaco non trovato" in risposta.json()["detail"]
