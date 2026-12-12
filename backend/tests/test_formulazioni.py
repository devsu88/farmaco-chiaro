"""Test della disambiguazione formulazioni (F2): registro, etichette e API."""
from __future__ import annotations

from fastapi.testclient import TestClient

from app import farmaci
from app.main import app

client = TestClient(app)


def test_tachipirina_ha_12_formulazioni_con_dosaggio_e_etichette_univoche():
    sorelle = farmaci.formulazioni_sorelle("012745_01")
    assert len(sorelle) == 12
    assert sum(1 for item in sorelle if item["corrente"]) == 1
    corrente = next(item for item in sorelle if item["corrente"])
    assert corrente["id"] == "012745_01"
    assert corrente["etichetta"] == "1000 mg compresse"

    etichette = [str(item["etichetta"]) for item in sorelle]
    assert len({e.lower() for e in etichette}) == len(etichette)
    assert "500 mg compresse" in etichette
    assert "Bambini 250 mg supposte" in etichette
    assert "120 mg/5 ml sciroppo" in etichette


def test_aspirina_preserva_il_dosaggio_nel_prefisso_comune():
    sorelle = farmaci.formulazioni_sorelle("004763_01")
    assert [item["etichetta"] for item in sorelle] == [
        "500 mg compresse",
        "500 mg granulato",
    ]


def test_etichette_duplicate_vengono_disambiguate_con_foglietto():
    sorelle = farmaci.formulazioni_sorelle("023075_01")
    assert len(sorelle) == 2
    etichette = [str(item["etichetta"]) for item in sorelle]
    assert len({e.lower() for e in etichette}) == 2
    assert any("foglietto 01" in e for e in etichette)
    assert any("foglietto 02" in e for e in etichette)


def test_nessun_farmaco_del_catalogo_ha_etichette_formulazione_duplicate():
    for item in farmaci.all():
        sorelle = farmaci.formulazioni_sorelle(item.id)
        assert sorelle
        assert sum(1 for s in sorelle if s["corrente"]) == 1
        etichette = [str(s["etichetta"]).lower() for s in sorelle]
        assert len(etichette) == len(set(etichette)), f"Duplicati in {item.id}: {sorelle}"


def test_endpoint_farmaco_e_formulazioni_restituiscono_elenco_coerente():
    r_detail = client.get("/api/farmaci/012745_01")
    assert r_detail.status_code == 200
    detail = r_detail.json()
    assert len(detail["formulazioni"]) == 12
    assert detail["formulazioni"][0]["id"] == "012745_03"  # 500 mg compresse prima di 1000 mg
    corrente = next(f for f in detail["formulazioni"] if f["id"] == "012745_01")
    assert corrente["corrente"] is True

    r_form = client.get("/api/farmaci/012745_01/formulazioni")
    assert r_form.status_code == 200
    body = r_form.json()
    assert body["farmaco_id"] == "012745_01"
    assert body["drug_id"] == "012745"
    assert body["formulazioni"] == detail["formulazioni"]

    assert client.get("/api/farmaci/inesistente/formulazioni").status_code == 404


def test_ordinamento_clinico_formulazioni_mette_orali_adulti_prima_di_pediatriche_e_infusione():
    tachi = farmaci.formulazioni_sorelle("012745_01")
    etichette_tachi = [str(item["etichetta"]).lower() for item in tachi]
    assert etichette_tachi[0] == "500 mg compresse"
    assert etichette_tachi[1] == "1000 mg compresse"
    assert "infusione" in etichette_tachi[-1]

    eff = farmaci.formulazioni_sorelle("026608_03")
    etichette_eff = [str(item["etichetta"]).lower() for item in eff]
    assert etichette_eff[0] == "500 mg compresse"
    assert "lattanti" in etichette_eff[-1]

    moment = farmaci.formulazioni_sorelle("025669_03")
    etichette_moment = [str(item["etichetta"]).lower() for item in moment]
    assert etichette_moment[0] == "200 mg compresse rivestite"


def test_search_espone_n_formulazioni_corretto():
    risposta = client.get("/api/search", params={"q": "tachipirina"})
    assert risposta.status_code == 200
    risultati = risposta.json()["risultati"]
    assert risultati
    tachi = next(item for item in risultati if item["id"].startswith("012745_"))
    assert tachi["n_formulazioni"] == 12
