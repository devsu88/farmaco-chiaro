import json
import uuid

import pytest

from services.simplify import (
    _chunk_text,
    _merge,
    _normalizza,
    pulisci_testo,
    risultato_verificato_per_cache,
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


def test_verifica_dosaggi_tachipirina_1000_dosi_standard_e_renali():
    fonte = estrai_testo_da_documento("012745_01", "tutta")
    assert fonte is not None
    nome = "TACHIPIRINA 1000 mg compresse"

    # 1. Versione completa (standard + 1000 mg dal nome + "in 24 ore" equivalente ad "al giorno" + due soglie renali distinte) -> passa davvero.
    completo = {
        "una_frase": "Tachipirina 1000 mg serve per dolore e febbre sopra i 15 anni.",
        "versione_facile": [
            "Prendi 1 compressa fino a 3 volte al giorno, aspettando almeno 4 ore.",
            "Non superare 3 compresse in 24 ore.",
            "Se la funzione dei reni è molto ridotta (clearance della creatinina 10-50 ml/min), la dose è 500 mg ogni 6 ore; con clearance della creatinina inferiore a 10 ml/min la dose è 500 mg ogni 8 ore (chiedi al medico e leggi il foglio completo).",
        ],
        "entita_verificate": {"dosaggi_preservati": True, "note": ""},
    }
    res_ok = verifica_dosaggi(fonte, completo, nome_farmaco=nome)
    assert res_ok["entita_verificate"]["dosaggi_preservati"] is True
    assert res_ok["entita_verificate"]["note"] == ""

    # 1b. Fusione delle due soglie renali in "ogni 6 o 8 ore" senza soglie distinte -> dosaggi_preservati=False.
    fuso = {
        "una_frase": "Tachipirina 1000 mg serve per dolore e febbre sopra i 15 anni.",
        "versione_facile": [
            "Prendi 1 compressa fino a 3 volte al giorno, aspettando almeno 4 ore.",
            "Se hai problemi ai reni, il medico può ridurre la dose a 500 mg ogni 6 o 8 ore.",
        ],
        "entita_verificate": {"dosaggi_preservati": True, "note": ""},
    }
    res_fuso = verifica_dosaggi(fonte, fuso, nome_farmaco=nome)
    assert res_fuso["entita_verificate"]["dosaggi_preservati"] is False
    assert "Condizioni posologiche" in res_fuso["entita_verificate"]["note"]

    # 1c. Soglia ml/min alterata (es. 20-60 ml/min) -> dosaggi_preservati=False.
    soglia_errata = {
        "una_frase": "Tachipirina 1000 mg serve per dolore e febbre.",
        "versione_facile": [
            "Con clearance della creatinina 20-60 ml/min prendi 500 mg ogni 6 ore; inferiore a 10 ml/min prendi 500 mg ogni 8 ore.",
        ],
        "entita_verificate": {"dosaggi_preservati": True, "note": ""},
    }
    res_soglia = verifica_dosaggi(fonte, soglia_errata, nome_farmaco=nome)
    assert res_soglia["entita_verificate"]["dosaggi_preservati"] is False

    # 2. Omissione della dose renale speciale (500 mg / 6 ore / 8 ore) -> dosaggi_preservati=False.
    senza_renale = {
        "una_frase": "Tachipirina 1000 mg serve per dolore e febbre.",
        "versione_facile": [
            "Prendi 1 compressa fino a 3 volte al giorno, aspettando almeno 4 ore.",
        ],
        "entita_verificate": {"dosaggi_preservati": True, "note": ""},
    }
    res_omesso = verifica_dosaggi(fonte, senza_renale, nome_farmaco=nome)
    assert res_omesso["entita_verificate"]["dosaggi_preservati"] is False
    assert "popolazioni speciali" in res_omesso["entita_verificate"]["note"]

    # 3. Dose inventata (es. 50 ml presi per errore da 10-50 ml/min o 2000 mg) -> dosaggi_preservati=False.
    alterato = {
        "una_frase": "Tachipirina 1000 mg serve per dolore e febbre.",
        "versione_facile": [
            "Prendi 2000 mg o 50 ml ogni 6 ore oppure 500 mg ogni 8 ore.",
        ],
        "entita_verificate": {"dosaggi_preservati": True, "note": ""},
    }
    res_alterato = verifica_dosaggi(fonte, alterato, nome_farmaco=nome)
    assert res_alterato["entita_verificate"]["dosaggi_preservati"] is False
    assert "2000 mg" in res_alterato["entita_verificate"]["note"]
    assert "50 ml" in res_alterato["entita_verificate"]["note"]


def test_semplifica_retry_automatico_se_omette_dosi_renali_e_regressione_altro_farmaco():
    risposta_senza_renale = json.dumps(
        {
            "una_frase": "Tachipirina 1000 mg allevia dolore e febbre.",
            "versione_facile": [
                "Prendi 1 compressa fino a 3 volte al giorno, ogni 4 ore almeno.",
            ],
            "glossario": [],
            "domande_farmacista": ["Qual è la dose giusta per me?"],
            "entita_verificate": {"dosaggi_preservati": True, "note": ""},
        }
    )
    risposta_con_renale = json.dumps(
        {
            "una_frase": "Tachipirina 1000 mg allevia dolore e febbre.",
            "versione_facile": [
                "Prendi 1 compressa fino a 3 volte al giorno, ogni 4 ore almeno.",
                "Con clearance della creatinina 10-50 ml/min: 500 mg ogni 6 ore; con clearance della creatinina inferiore a 10 ml/min: 500 mg ogni 8 ore.",
            ],
            "glossario": [],
            "domande_farmacista": ["Qual è la dose giusta se ho problemi ai reni?"],
            "entita_verificate": {"dosaggi_preservati": True, "note": ""},
        }
    )

    class _RetryLLM:
        model_name = "fake-retry-model"

        def __init__(self):
            self.chiamate = 0

        def invoke(self, messages):
            self.chiamate += 1
            return _Risposta(
                risposta_senza_renale if self.chiamate == 1 else risposta_con_renale
            )

    fonte_t1000 = estrai_testo_da_documento("012745_01", "tutta")
    assert fonte_t1000 is not None
    llm = _RetryLLM()
    res = semplifica(
        f"{fonte_t1000}\n\n{uuid.uuid4()}",
        llm,
        nome_farmaco="TACHIPIRINA 1000 mg compresse",
    )
    assert llm.chiamate == 2
    assert res["entita_verificate"]["dosaggi_preservati"] is True
    assert "500 mg" in " ".join(res["versione_facile"])

    # Controllo di regressione su altro farmaco (Moment 200 mg): nessuna falsa omissione speciale.
    fonte_moment = estrai_testo_da_documento("025669_01", "tutta")
    assert fonte_moment is not None
    res_moment = verifica_dosaggi(
        fonte_moment,
        {
            "una_frase": "Moment 200 mg allevia dolori e febbre.",
            "versione_facile": [
                "Prendi 1 o 2 compresse 2 o 3 volte al giorno, senza superare 6 compresse al giorno.",
            ],
            "entita_verificate": {"dosaggi_preservati": True, "note": ""},
        },
        nome_farmaco="MOMENT 200 mg compresse rivestite",
    )
    assert res_moment["entita_verificate"]["dosaggi_preservati"] is True


def test_verifica_dosaggi_intervalli_condivisi_e_rifiuta_frazioni_inventate():
    fonte = estrai_testo_da_documento("012745_01", "tutta")
    assert fonte is not None
    nome = "TACHIPIRINA 1000 mg compresse"

    # "ogni 6 o 8 ore" fuso senza soglie distinte DEVE essere rifiutato per FC-01
    con_intervallo_fuso = {
        "una_frase": "Tachipirina 1000 mg allevia dolore e febbre.",
        "versione_facile": [
            "Prendi 1 compressa fino a 3 volte al giorno, aspettando almeno 4 ore.",
            "Se hai problemi ai reni, il foglio indica 500 mg ogni 6 o 8 ore.",
        ],
        "entita_verificate": {"dosaggi_preservati": True, "note": ""},
    }
    res_fuso = verifica_dosaggi(fonte, con_intervallo_fuso, nome_farmaco=nome)
    assert res_fuso["entita_verificate"]["dosaggi_preservati"] is False

    # "mezza compressa" non è nel foglio di Tachipirina 1000 -> resta non verificata
    con_mezza = {
        "una_frase": "Tachipirina 1000 mg allevia dolore e febbre.",
        "versione_facile": [
            "Se hai problemi ai reni, prendi mezza compressa ogni 6 o 8 ore.",
        ],
        "entita_verificate": {"dosaggi_preservati": True, "note": ""},
    }
    res_ko = verifica_dosaggi(fonte, con_mezza, nome_farmaco=nome)
    assert res_ko["entita_verificate"]["dosaggi_preservati"] is False


def test_verifica_dosaggi_regressione_efferalgan_1000_condizionali():
    fonte_eff = estrai_testo_da_documento("026608_01", "tutta")
    assert fonte_eff is not None
    nome_eff = "Efferalgan adulti 1000 mg compresse effervescenti aroma frutti di bosco"

    valido = {
        "una_frase": "Efferalgan 1000 mg serve per dolore e febbre sopra i 15 anni.",
        "versione_facile": [
            "Prendi 1 compressa ogni 6-8 ore (almeno 4 ore nei dolori intensi), massimo 3 compresse al giorno.",
            "Con clearance della creatinina 10-50 ml/min: intervallo di almeno 6 ore e massimo 3 g al giorno.",
            "Con clearance della creatinina inferiore a 10 ml/min: intervallo di almeno 8 ore e massimo 2 g al giorno.",
            "In caso di malattia del fegato, massimo 2 compresse al giorno.",
        ],
        "entita_verificate": {"dosaggi_preservati": True, "note": ""},
    }
    assert verifica_dosaggi(fonte_eff, valido, nome_farmaco=nome_eff)["entita_verificate"]["dosaggi_preservati"] is True

    omessa_soglia = {
        "una_frase": "Efferalgan 1000 mg serve per dolore e febbre.",
        "versione_facile": [
            "Prendi 1 compressa ogni 6 o 8 ore, massimo 3 compresse al giorno.",
        ],
        "entita_verificate": {"dosaggi_preservati": True, "note": ""},
    }
    assert verifica_dosaggi(fonte_eff, omessa_soglia, nome_farmaco=nome_eff)["entita_verificate"]["dosaggi_preservati"] is False


def test_cache_rifiuta_versione_fusa_e_conserva_versione_verificata():
    from services import cache as cache_mod

    fonte = estrai_testo_da_documento("012745_01", "tutta")
    assert fonte is not None
    testo_unico = f"{fonte}\n\n{uuid.uuid4()}"
    nome = "TACHIPIRINA 1000 mg compresse"

    invalido_fuso = {
        "una_frase": "Tachipirina 1000 mg serve per dolore e febbre.",
        "versione_facile": [
            "Prendi 1 compressa fino a 3 volte al giorno, ogni 4 ore.",
            "Se hai problemi ai reni, 500 mg ogni 6 o 8 ore.",
        ],
        "glossario": [],
        "domande_farmacista": [],
        "entita_verificate": {"dosaggi_preservati": True, "note": ""},
    }
    assert risultato_verificato_per_cache(testo_unico, invalido_fuso, nome_farmaco=nome) is False

    # Se in cache finisse un payload vecchio/fuso, semplifica(forza=False) lo scarta e rigenera.
    valido = json.dumps(
        {
            "una_frase": "Tachipirina 1000 mg serve per dolore e febbre sopra i 15 anni.",
            "versione_facile": [
                "Prendi 1 compressa fino a 3 volte al giorno, aspettando almeno 4 ore.",
                "Massimo 3 compresse in 24 ore.",
                "Con clearance della creatinina 10-50 ml/min: 500 mg ogni 6 ore; con clearance della creatinina inferiore a 10 ml/min: 500 mg ogni 8 ore.",
            ],
            "glossario": [],
            "domande_farmacista": ["Posso prenderla?"],
            "entita_verificate": {"dosaggi_preservati": True, "note": ""},
        }
    )
    llm = _LLM(valido)
    cache_mod.scrivi_semplificazione(testo_unico, llm.model_name, invalido_fuso, contesto=nome)
    rigenerato = semplifica(testo_unico, llm, forza=False, nome_farmaco=nome)
    assert llm.chiamate == 1
    assert rigenerato["cached"] is False
    assert rigenerato["entita_verificate"]["dosaggi_preservati"] is True

    # La seconda chiamata legge il payload verificato dalla cache senza invocare LLM.
    da_cache = semplifica(testo_unico, llm, forza=False, nome_farmaco=nome)
    assert llm.chiamate == 1
    assert da_cache["cached"] is True
    assert da_cache["entita_verificate"]["dosaggi_preservati"] is True


def test_semplifica_filtra_glossario_non_presente_nel_testo():
    risposta_glossario = json.dumps(
        {
            "una_frase": "Serve per il dolore e la febbre.",
            "versione_facile": [
                "Prendi 500 mg ogni 6 ore secondo il foglio illustrativo.",
                "L'angioedema è una reazione grave: chiama il 112 se gonfia la gola.",
            ],
            "glossario": [
                {"termine": "clearance della creatinina", "spiegazione": "esame dei reni"},
                {"termine": "angioedema", "spiegazione": "gonfiore improvviso di viso o gola"},
            ],
            "domande_farmacista": ["Posso prenderlo?"],
            "entita_verificate": {"dosaggi_preservati": True, "note": ""},
        }
    )
    res = semplifica(
        f"Assumere 500 mg ogni 6 ore. {uuid.uuid4()}",
        _LLM(risposta_glossario),
    )
    assert [v["termine"] for v in res["glossario"]] == ["angioedema"]
