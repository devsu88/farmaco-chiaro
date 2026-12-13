"""Test del controllo interazioni e doppioni di principio attivo (F1)."""
from __future__ import annotations

from fastapi.testclient import TestClient

from app import farmaci
from app.main import app
from services.interazioni import controlla_interazioni, normalizza_principio_attivo
from services.retrieval import blocchi_per_farmaco

client = TestClient(app)


def _find_id(substr: str) -> str:
    return next(f.id for f in farmaci.all() if substr.lower() in f.nome.lower())


def _verifica_fonti_ancorate(risultato: dict) -> None:
    for doppione in risultato["doppioni"]:
        for fonte in doppione["fonti"]:
            fid = "_".join(fonte["blocco_id"].split("_")[:2])
            blocchi = {b["blocco_id"]: b["testo"] for b in blocchi_per_farmaco(fid)}
            assert fonte["testo_evidenziato"] in blocchi[fonte["blocco_id"]]
    for item in risultato["interazioni"]:
        fonte = item["fonte"]
        blocchi = {
            b["blocco_id"]: b["testo"]
            for b in blocchi_per_farmaco(item["farmaco_fonte_id"])
        }
        assert fonte["testo_evidenziato"] in blocchi[fonte["blocco_id"]]
        assert item["estratto"] == fonte["testo_evidenziato"]


def test_normalizza_principio_attivo_rimuove_sali_e_idrati():
    assert normalizza_principio_attivo("LOSARTAN POTASSICO") == "LOSARTAN"
    assert normalizza_principio_attivo("LISINOPRIL DIIDRATO") == "LISINOPRIL"
    assert normalizza_principio_attivo("IBUPROFENE SALE DI LISINA") == "IBUPROFENE"
    assert normalizza_principio_attivo("CODEINA FOSFATO") == "CODEINA"
    assert normalizza_principio_attivo("ACIDO ACETILSALICILICO") == "ACIDO ACETILSALICILICO"
    assert normalizza_principio_attivo("SODIO CLORURO") == "SODIO CLORURO"


def test_doppione_paracetamolo_tachipirina_e_efferalgan():
    res = controlla_interazioni(["012745_01", "026608_01"])
    assert res["stato"] == "segnalazioni_alte"
    assert len(res["doppioni"]) == 1
    doppione = res["doppioni"][0]
    assert doppione["principio_attivo"] == "Paracetamolo"
    assert doppione["stessa_specialita"] is False
    assert doppione["gravita"] == "alta"
    assert len(doppione["fonti"]) >= 1
    assert "medico" in doppione["messaggio"].lower()
    _verifica_fonti_ancorate(res)


def test_doppione_nascosto_tachipirina_e_tachidol_e_interazione_oppioidi():
    tachidol_id = _find_id("tachidol")
    res = controlla_interazioni(["012745_01", tachidol_id])
    assert res["stato"] == "segnalazioni_alte"
    assert any(d["principio_attivo"] == "Paracetamolo" for d in res["doppioni"])
    assert any("oppioidi" in i["motivo"].lower() for i in res["interazioni"])
    _verifica_fonti_ancorate(res)


def test_doppione_variante_sale_losartan_e_losazid():
    losartan_id = _find_id("losartan laboratori")
    losazid_id = _find_id("losazid")
    res = controlla_interazioni([losartan_id, losazid_id])
    assert res["stato"] == "segnalazioni_alte"
    assert any(d["principio_attivo"] == "Losartan" for d in res["doppioni"])
    _verifica_fonti_ancorate(res)


def test_doppione_stessa_specialita_segnala_formulazioni_dello_stesso_farmaco():
    res = controlla_interazioni(["012745_01", "012745_03"])
    assert res["stato"] == "segnalazioni_alte"
    assert len(res["doppioni"]) == 1
    assert res["doppioni"][0]["stessa_specialita"] is True
    assert res["interazioni"] == []
    _verifica_fonti_ancorate(res)


def test_controindicazione_alta_cialis_e_trinitrina():
    res = controlla_interazioni(["035672_02", "006035_01"])
    assert res["stato"] == "segnalazioni_alte"
    assert res["doppioni"] == []
    controindicazioni = [
        i for i in res["interazioni"] if i["tipo"] == "controindicazione" and i["gravita"] == "alta"
    ]
    assert len(controindicazioni) >= 2
    fonti_ids = {i["farmaco_fonte_id"] for i in controindicazioni}
    assert fonti_ids == {"035672_02", "006035_01"}
    _verifica_fonti_ancorate(res)


def test_interazione_fans_aspirina_e_moment():
    res = controlla_interazioni(["004763_01", "025669_01"])
    assert res["stato"] == "segnalazioni_alte"
    fonti_ids = {i["farmaco_fonte_id"] for i in res["interazioni"]}
    assert fonti_ids == {"004763_01", "025669_01"}
    assert any(
        i["farmaco_fonte_id"] == "025669_01" and i["gravita"] == "alta"
        for i in res["interazioni"]
    )
    _verifica_fonti_ancorate(res)


def test_nessuna_menzione_non_dichiara_mai_sicuro_e_rimanda_al_medico():
    dravyr_id = _find_id("dravyr")
    res = controlla_interazioni(["034248_01", dravyr_id])
    assert res["stato"] == "nessuna_menzione_trovata"
    assert res["doppioni"] == []
    assert res["interazioni"] == []

    testo_totale = f"{res['sintesi']} {res['azione']} {res['disclaimer']}".lower()
    for parola_vietata in ("sicuro", "sicura", "innocuo", "senza rischi", "nessun rischio", "nessun effetto"):
        assert parola_vietata not in testo_totale, parola_vietata
    assert "non garantisce" in testo_totale
    assert "medico" in testo_totale
    assert "farmacista" in testo_totale


def test_endpoint_http_interazioni_e_validazioni():
    r_ok = client.post("/api/interazioni", json={"farmaco_ids": ["012745_01", "026608_01"]})
    assert r_ok.status_code == 200
    body = r_ok.json()
    assert body["stato"] == "segnalazioni_alte"
    assert body["doppioni"][0]["principio_attivo"] == "Paracetamolo"
    assert body["disclaimer"]

    # Meno di 2 farmaci distinti -> 422
    assert client.post("/api/interazioni", json={"farmaco_ids": ["012745_01"]}).status_code == 422
    assert (
        client.post("/api/interazioni", json={"farmaco_ids": ["012745_01", "012745_01"]}).status_code
        == 422
    )
    # Più di 6 farmaci -> 422
    assert (
        client.post(
            "/api/interazioni",
            json={"farmaco_ids": [f"012745_0{i}" for i in range(1, 8)]},
        ).status_code
        == 422
    )
    # ID malformato / traversal -> 422
    assert (
        client.post("/api/interazioni", json={"farmaco_ids": ["../etc", "012745_01"]}).status_code
        == 422
    )
    # Farmaco inesistente -> 404
    assert (
        client.post("/api/interazioni", json={"farmaco_ids": ["012745_01", "999999_99"]}).status_code
        == 404
    )


def test_estratti_doppione_tachipirina_efferalgan_non_troncati_a_meta_frase():
    res = controlla_interazioni(["012745_01", "026608_01"])
    fonti = res["doppioni"][0]["fonti"]
    assert len(fonti) >= 2
    for fonte in fonti:
        estratto = fonte["testo_evidenziato"].strip()
        assert not estratto.endswith("(ad es.")
        assert not estratto.endswith("ad es.")
        assert "warfarin" not in estratto.lower()
        assert "svuotamento dello stomaco" not in estratto.lower()
    _verifica_fonti_ancorate(res)

    # Non-regressione su Tachipirina 500 + Moment 200
    res_ctrl = controlla_interazioni(["012745_03", "025669_01"])
    assert res_ctrl["stato"] == "nessuna_menzione_trovata"
    _verifica_fonti_ancorate(res_ctrl)
