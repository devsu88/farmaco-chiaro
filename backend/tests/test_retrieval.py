from services.retrieval import _fuse_rrf, cerca, cerca_farmaci, reset_cache, tokenizza


def test_tokenizza_rimuove_stopword():
    termini = tokenizza("Posso prendere questo farmaco per il mal di testa?")
    assert "mal" in termini
    assert "testa" in termini
    assert "per" not in termini


def test_cerca_tachipirina_mal_di_testa():
    risultati = cerca("mal di testa", "012745_01", limite=5)
    assert risultati
    assert all("blocco_id" in r for r in risultati)
    assert any("testa" in r["testo"].lower() for r in risultati)


def test_cerca_farmaci_restituisce_nome_leggibile():
    risultati = cerca_farmaci("tachipirina 1000 mg compresse")
    assert risultati
    primo = risultati[0]
    assert primo["id"] == "012745_01"
    assert primo["nome"] == "TACHIPIRINA 1000 mg compresse"
    assert primo["principio_attivo"] == "PARACETAMOLO"


def test_cerca_farmaci_query_vuota():
    assert cerca_farmaci("   ") == []


def test_intento_gravidanza_preferisce_blocchi_specifici():
    risultati = cerca("Posso prenderla se sono incinta?", "004763_01", limite=5)
    assert risultati
    titoli = " ".join(r["paragrafo"].lower() for r in risultati)
    assert "gravidanza" in titoli
    assert "trimestre" in titoli


def test_i_blocchi_non_contengono_il_footer_legale():
    risultati = cerca("gravidanza", "004763_01", limite=5)
    assert risultati
    for risultato in risultati:
        assert "Agenzia non può essere ritenuta responsabile" not in risultato["testo"]


def test_fusione_rrf_combina_bm25_e_denso():
    bm25 = [
        {"blocco_id": "004763_01_2_07", "score_bm25": 4.0, "score_dense": 0},
        {"blocco_id": "004763_01_2_06", "score_bm25": 2.0, "score_dense": 0},
    ]
    denso = [
        {"blocco_id": "004763_01_2_07", "score_dense": 0.9},
        {"blocco_id": "004763_01_2_05", "score_dense": 0.8},
    ]
    risultati = _fuse_rrf(bm25, denso, limite=3)
    assert risultati[0]["blocco_id"] == "004763_01_2_07"
    assert {r["blocco_id"] for r in risultati} == {
        "004763_01_2_07",
        "004763_01_2_06",
        "004763_01_2_05",
    }
    assert all("score_rrf" in r for r in risultati)


def test_cerca_usa_fusione_ibrida_rrf_in_modalita_semantic(monkeypatch):
    sentinella = {
        "blocco_id": "012745_01_1_00",
        "farmaco_id": "012745_01",
        "documento": "Foglio illustrativo",
        "sezione": "Indicazioni",
        "paragrafo": "Indicazioni",
        "sezione_key": "indicazioni",
        "sottosezione_key": "body",
        "testo": "Indicato per il dolore.",
        "score_dense": 0.95,
        "score": 9.5,
    }
    chiamate = []

    def fake_dense(query, farmaco_id, limite):
        chiamate.append((query, farmaco_id, limite))
        return [sentinella]

    monkeypatch.setattr("services.retrieval.RETRIEVAL_MODE", "semantic")
    monkeypatch.setattr("services.retrieval._dense_results", fake_dense)

    risultati = cerca("mal di testa", "012745_01", limite=3)
    assert risultati
    assert risultati[0]["blocco_id"] == "012745_01_1_00"
    assert "score_rrf" in risultati[0]
    assert chiamate[0][1] == "012745_01"
    # La query semantica usa i sinonimi clinici (testa -> cefalea).
    assert "cefalea" in chiamate[0][0]


def test_cerca_usa_query_espansa_anche_con_query_intento():
    # Anche se query_intento è valorizzato, i termini presenti solo in query
    # (es. espansione LLM) devono produrre risultati.
    risultati = cerca(
        "cefalea dolore",
        "012745_01",
        limite=3,
        query_intento="termine_non_presente_xyz",
    )
    assert risultati


def test_cerca_ripiega_su_bm25_senza_semantico(monkeypatch):
    monkeypatch.setattr("services.retrieval.RETRIEVAL_MODE", "semantic")
    monkeypatch.setattr("services.retrieval._dense_results", lambda *a, **k: [])
    risultati = cerca("alcol", "020766_02", limite=3)
    assert risultati
    assert all("blocco_id" in risultato for risultato in risultati)


def test_cerca_farmaci_default_e_lessicale_senza_embedding(monkeypatch):
    chiamato = []

    def _boom(*a, **k):
        chiamato.append(True)
        raise AssertionError("La ricerca home di default non deve chiamare Qdrant/embeddings")

    monkeypatch.setattr("services.retrieval.RETRIEVAL_MODE", "semantic")
    monkeypatch.setattr("services.vector_store.query_dense", _boom)

    risultati = cerca_farmaci("tachipirina 1000 mg compresse")
    assert risultati and risultati[0]["id"] == "012745_01"
    assert chiamato == []


def test_cerca_farmaci_sintomi_non_restituisce_psicofarmaci():
    top_febbre = [r["nome"].lower() for r in cerca_farmaci("mal di testa febbre", limite=3)]
    assert top_febbre
    assert not any(bad in nome for nome in top_febbre for bad in ("mutabon", "xamamina", "obimal"))

    top_denti = cerca_farmaci("mal di denti", limite=3)
    assert top_denti
    nomi_denti = [r["nome"].lower() for r in top_denti]
    assert not any(
        bad in nome for nome in nomi_denti for bad in ("mutabon", "xamamina", "obimal")
    )
    principi_denti = [r["principio_attivo"].upper() for r in top_denti]
    assert any(
        any(
            principio in attivo
            for principio in (
                "PARACETAMOLO",
                "ACETILSALICILICO",
                "IBUPROFENE",
                "DEXKETOPROFENE",
                "KETOPROFENE",
            )
        )
        for attivo in principi_denti
    )


def test_cerca_farmaci_ore_non_matcha_sottostringa_nome():
    top = cerca_farmaci("ore", limite=3)
    assert top
    assert not any("depamide" in r["nome"].lower() for r in top)


def test_cerca_farmaci_fonde_semantica_e_parole_chiave(monkeypatch):
    monkeypatch.setattr("services.retrieval.RETRIEVAL_MODE", "semantic")
    monkeypatch.setattr(
        "services.vector_store.query_dense",
        lambda *a, **k: [{"farmaco_id": "049580_01", "score_dense": 0.9}],
    )

    risultati = cerca_farmaci("tachipirina 1000 mg compresse", semantic=True)
    ids = [risultato["id"] for risultato in risultati]
    assert ids[0] == "012745_01"
    assert "049580_01" in ids
    semantico = next(r for r in risultati if r["id"] == "049580_01")
    assert "semantica" in semantico["motivo"]


def test_cerca_farmaci_semantica_aggiunge_farmaci_non_lessicali(monkeypatch):
    monkeypatch.setattr("services.retrieval.RETRIEVAL_MODE", "semantic")
    monkeypatch.setattr("services.retrieval._farmaci_lessicali", lambda query: [])
    monkeypatch.setattr(
        "services.vector_store.query_dense",
        lambda *a, **k: [{"farmaco_id": "025669_01", "score_dense": 0.8}],
    )
    assert [r["id"] for r in cerca_farmaci("qualcosa", semantic=True)] == ["025669_01"]


def test_reset_cache_ricarica_gli_artefatti():
    assert cerca("alcol", "020766_02", limite=1)
    reset_cache()
    assert cerca("alcol", "020766_02", limite=1)


def test_cerca_farmaci_scarta_query_un_carattere_e_input_speciali():
    assert cerca_farmaci("a") == []
    assert cerca_farmaci("1") == []
    assert cerca_farmaci("<script>alert(1)</script> %_';--") == []
    assert cerca_farmaci("%%%___---") == []


def test_cerca_farmaci_ranking_mette_orali_adulti_prima_di_infusione_e_lattanti():
    top_tachi = [r["nome"].lower() for r in cerca_farmaci("tachipirina", limite=4)]
    assert top_tachi
    assert "500 mg compresse" in top_tachi[0]
    assert not any("infusione" in nome or "neonati" in nome for nome in top_tachi[:3])

    top_eff = [r["nome"].lower() for r in cerca_farmaci("efferalgan", limite=3)]
    assert top_eff
    assert "lattanti" not in top_eff[0]

    # Se l'utente cerca esplicitamente la forma speciale, resta prima.
    top_inf = cerca_farmaci("tachipirina infusione", limite=3)
    assert top_inf and "infusione" in top_inf[0]["nome"].lower()


def test_suggerisci_farmaco_corregge_refusi_comuni_e_ignora_rumore():
    from services.retrieval import suggerisci_farmaco

    assert suggerisci_farmaco("takipirina") == "Tachipirina"
    assert suggerisci_farmaco("aspirinna") == "Aspirina"
    assert suggerisci_farmaco("<script>alert(1)</script>") is None
    assert suggerisci_farmaco("a") is None
