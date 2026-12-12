import json
import uuid

import pytest

from services.simplify import (
    _chunk_text,
    _merge,
    _normalizza,
    pulisci_testo,
    semplifica,
    verifica_dosaggi,
)
from services.simplify import (
    testo_da_documento as estrai_testo_da_documento,
)

RISPOSTA = """
{"una_frase": "Serve per il dolore.",
 "versione_facile": ["Prendi una compressa."],
 "glossario": [{"termine": "analgesico", "spiegazione": "che toglie il dolore"}],
 "domande_farmacista": ["Quante compresse al giorno?"],
 "entita_verificate": {"dosaggi_preservati": true, "note": ""}}
"""


class _Risposta:
    def __init__(self, content=RISPOSTA):
        self.content = content


class _LLM:
    model_name = "fake-model"

    def __init__(self, content=RISPOSTA):
        self.chiamate = 0
        self._content = content

    def invoke(self, messages):
        self.chiamate += 1
        if isinstance(self._content, Exception):
            raise self._content
        return _Risposta(self._content)


def test_chunk_text_spezza_testi_lunghi():
    testo = "\n\n".join(["paragrafo " * 200] * 4)
    chunks = _chunk_text(testo, max_chars=1000)
    assert len(chunks) > 1
    assert all(len(chunk) <= 1000 for chunk in chunks)


def test_semplifica_testo_lungo_unisce_i_risultati():
    testo = "\n\n".join(["paragrafo " * 200] * 3) + f"\n\n{uuid.uuid4()}"
    risultato = semplifica(testo, _LLM(), max_chars=1000)
    assert risultato["una_frase"] == "Serve per il dolore."
    assert risultato["versione_facile"]
    assert "Semplificato in" in risultato["entita_verificate"]["note"]


def test_normalizza_limita_la_versione_facile():
    risultato = _normalizza(
        {
            "una_frase": "Serve per il dolore.",
            "versione_facile": [f"Frase {i}." for i in range(20)],
            "glossario": [
                {"termine": f"termine {i}", "spiegazione": "spiegazione"}
                for i in range(10)
            ],
            "domande_farmacista": [f"Domanda {i}?" for i in range(10)],
            "entita_verificate": {"dosaggi_preservati": True, "note": ""},
        }
    )
    assert len(risultato["versione_facile"]) == 7
    assert len(risultato["glossario"]) == 3
    assert len(risultato["domande_farmacista"]) == 3


def test_semplifica_usa_la_cache_persistente():
    llm = _LLM()
    testo = f"Testo unico per il test della cache persistente {uuid.uuid4()}."

    primo = semplifica(testo, llm)
    secondo = semplifica(testo, llm)

    assert primo["cached"] is False
    assert secondo["cached"] is True
    assert llm.chiamate == 1


def test_semplifica_non_mette_in_cache_errori():
    testo = f"Testo unico per errore provider {uuid.uuid4()}."
    llm_rotto = _LLM(RuntimeError("upstream down"))
    fallito = semplifica(testo, llm_rotto)
    assert fallito.get("errore")
    assert fallito["cached"] is False

    # Il secondo tentativo con un modello sano non deve leggere il fallback dalla cache.
    llm_sano = _LLM()
    riuscito = semplifica(testo, llm_sano)
    assert not riuscito.get("errore")
    assert riuscito["versione_facile"]
    assert riuscito["cached"] is False
    assert llm_sano.chiamate == 1


def test_verifica_dosaggi_rileva_dose_non_presente_nel_sorgente():
    sorgente = "Assumere 500 mg ogni 6 ore. Non superare 3 g al giorno."
    ok = verifica_dosaggi(
        sorgente,
        {
            "una_frase": "Medicinale da 500 mg.",
            "versione_facile": ["Prenda 500 mg ogni 6 ore."],
            "entita_verificate": {"dosaggi_preservati": True, "note": ""},
        },
    )
    assert ok["entita_verificate"]["dosaggi_preservati"] is True

    alterato = verifica_dosaggi(
        sorgente,
        {
            "una_frase": "Medicinale da 500 mg.",
            "versione_facile": ["Prenda 2000 mg ogni 2 ore."],
            "entita_verificate": {"dosaggi_preservati": True, "note": ""},
        },
    )
    assert alterato["entita_verificate"]["dosaggi_preservati"] is False
    assert "2000 mg" in alterato["entita_verificate"]["note"]


def test_pulisci_testo_conserva_numeri_isolati_e_rimuove_footer_pagina():
    grezzo = "Dose consigliata:\n500\nmg ogni 8 ore.\nPagina 2 di 5\nIta"
    pulito = pulisci_testo(grezzo)
    assert "500" in pulito
    assert "Pagina 2 di 5" not in pulito
    assert "\nIta" not in pulito


def test_merge_propaga_errore_se_un_chunk_fallisce():
    fuso = _merge(
        [
            json.loads(RISPOSTA),
            {
                "una_frase": "Semplificazione non disponibile al momento.",
                "versione_facile": [],
                "glossario": [],
                "domande_farmacista": [],
                "entita_verificate": {"dosaggi_preservati": False, "note": "errore"},
                "errore": "timeout",
            },
        ],
        2,
    )
    assert fuso.get("errore") == "timeout"
    assert fuso["entita_verificate"]["dosaggi_preservati"] is False


def test_testo_da_documento_usa_chiavi_strutturate_e_propaga_farmaco_mancante():
    # Tachipirina 1000 compresse deve includere tutte e 5 le aree in "tutta".
    testo_tachi = estrai_testo_da_documento("012745_01", "tutta")
    assert testo_tachi is not None
    for sezione in (
        "### indicazioni",
        "### posologia",
        "### controindicazioni",
        "### avvertenze",
        "### effetti_indesiderati",
    ):
        assert sezione in testo_tachi

    # Efferalgan / formulazioni che usano "Non usi" / "Come usare" ora includono controindicazioni e posologia.
    testo_sci = estrai_testo_da_documento("012745_02", "tutta")
    assert testo_sci is not None
    assert "### controindicazioni" in testo_sci
    assert "### posologia" in testo_sci

    with pytest.raises(KeyError):
        estrai_testo_da_documento("farmaco_che_non_esiste", "tutta")


def test_verifica_dosaggi_riconosce_numeri_in_lettere_ed_equivalenze_g_mg():
    sorgente = (
        "La dose raccomandata è una compressa fino a tre volte al giorno. "
        "L'intervallo non deve essere inferiore alle quattro ore. "
        "Dose massima 3000 mg al giorno."
    )
    risultato = verifica_dosaggi(
        sorgente,
        {
            "una_frase": "Serve per dolore e febbre.",
            "versione_facile": [
                "Prendi 1 compressa fino a 3 volte al giorno.",
                "Aspetta almeno 4 ore tra una dose e l'altra.",
                "Non superare 3 g al giorno.",
            ],
            "entita_verificate": {"dosaggi_preservati": True, "note": ""},
        },
    )
    assert risultato["entita_verificate"]["dosaggi_preservati"] is True
    assert risultato["entita_verificate"]["note"] == ""


def test_semplifica_include_nome_farmaco_nel_prompt():
    catturati = []

    class _CaptureLLM(_LLM):
        def invoke(self, messages):
            catturati.append(messages[-1].content)
            return super().invoke(messages)

    testo = f"La dose raccomandata è 1 compressa o 1 bustina. {uuid.uuid4()}"
    semplifica(testo, _CaptureLLM(), nome_farmaco="TACHIPIRINA 1000 mg compresse")
    assert catturati
    assert "TACHIPIRINA 1000 mg compresse" in catturati[0]
