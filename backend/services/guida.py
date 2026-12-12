"""Modalità guidata "Una cosa alla volta".

Ogni schermata è una domanda precisa ("a cosa serve?", "come si prende?",
"cosa non fare?", "quando chiamare il medico?"). I blocchi vengono recuperati
con lo stesso retrieval del chatbot (ibrido BM25 + Qdrant in produzione, BM25
nei test) e poi ridotti a una finestra breve. Nessun testo viene inventato:
la citazione resta una sottostringa esatta del blocco originale.

Le euristiche sui titoli restano solo come fallback quando il retrieval non
trova un passaggio con le parole chiave attese.
"""
from __future__ import annotations

import re
from typing import Any

from app import farmaci
from services.citazioni import (
    _frasi_con_offset,
    _is_bullet,
    _is_list_lead_in,
    conta_parole_chiave,
    elenco_prosegue,
    finestra_ancorata,
    finestra_dose,
    finestra_frasi,
)
from services.retrieval import blocchi_per_farmaco, cerca

MAX_CARATTERI_SCHERMATA = 550
MAX_FRASI_SCHERMATA = 3
MAX_CARATTERI_SICUREZZA = 1400
MAX_FRASI_SICUREZZA = 12
SCHERMATE_SICUREZZA = frozenset({"cosa_non_fare", "quando_medico"})
SOGLIA_ARRICCHIMENTO_NON_FARE = 260
AVVERTENZE_PAROLE = (
    "cautela",
    "non",
    "alcol",
    "fegato",
    "reni",
    "medico",
    "farmacista",
    "informi",
    "avvertenze",
    "precauzioni",
)
SENTENCE_SPLIT_RE = re.compile(r"(?<=[.!?])\s+")

# Parole che indicano davvero il contenuto cercato. Servono sia a scegliere il
# blocco giusto (i titoli del PDF a volte sono sbagliati o fuori ordine) sia a
# verificare che la finestra estratta contenga l'informazione.
INDICAZIONE_RICHIESTA = (
    "indicato per",
    "indicata per",
    "è indicato",
    "è indicata",
    "viene utilizzato",
    "viene utilizzata",
    "è utilizzato",
    "è utilizzata",
    "essere utilizzato",
    "essere utilizzata",
    "essere utilizzati",
    "essere utilizzate",
    "è usato",
    "è usata",
    "sono usati",
    "sono usate",
    "si usa per",
    "serve per",
    "serve a",
    "allevia",
    "riduce",
    "per il trattamento",
    "per la prevenzione",
    "trattamento sintomatico",
    "per alleviare",
    "per ridurre",
    "per curare",
    "sintomi di",
    "cura di",
)
INDICAZIONE = (
    "indicato",
    "indicata",
    "utilizzato",
    "utilizzata",
    "usato",
    "usata",
    "serve",
    "allevia",
    "riduce",
    "trattamento",
    "sintomi",
    "dolore",
    "febbre",
    "infezione",
    "infiammazione",
    "prevenire",
    "prevenzione",
    "terapia",
)
DOSE = (
    "dose",
    "dosaggio",
    "mg",
    "ml",
    "compressa",
    "compresse",
    "capsule",
    "gocce",
    "supposte",
    "bustine",
    "siringa",
    "ogni",
    "ore",
    "giorno",
    "adulti",
    "bambini",
    "bambino",
)
NON_FARE = (
    "non usi",
    "non prenda",
    "non deve",
    "non devono",
    "non somministri",
    "non usare",
    "allergico",
    "allergica",
    "allergia",
    "controindicazioni",
    "controindicato",
)
MEDICO = (
    "medico",
    "farmacista",
    "infermiere",
    "immediatamente",
    "pronto soccorso",
    "112",
    "interrompa",
    "contatti",
    "contattare",
    "rivolga",
    "chiami",
    "consulti",
)

# Ogni schermata dichiara come scegliere il blocco sorgente e quali parole
# privilegiare nella finestra di frasi. L'ordine è l'ordine del percorso.
SCHERMATE: list[dict[str, Any]] = [
    {
        "id": "a_cosa_serve",
        "titolo": "A cosa serve",
        "icona": "info",
        "descrizione": "Per che cosa è indicato questo medicinale.",
        "query": (
            "a cosa serve il medicinale indicazioni terapeutiche per quali "
            "disturbi sintomi viene utilizzato"
        ),
        "finestra": "indicazione",
        "sezione": ("che cos", "a cosa serve", "indicazioni"),
        "paragrafo": (),
        "parole": INDICAZIONE,
        "contenuto": INDICAZIONE,
        "richiede": INDICAZIONE_RICHIESTA,
    },
    {
        "id": "come_si_prende",
        "titolo": "Come si prende",
        "icona": "compressa",
        "descrizione": "La dose e gli intervalli indicati nel foglio.",
        "finestra": "dose",
        "query": (
            "come si prende la dose quante compresse quante gocce ogni quante "
            "ore al giorno posologia"
        ),
        "sezione": (),
        "paragrafo": (
            "come prendere",
            "come usare",
            "come assumere",
            "posologia",
            "modo di somministrazione",
        ),
        "parole": DOSE,
        "contenuto": DOSE,
        "richiede": DOSE,
    },
    {
        "id": "cosa_non_fare",
        "titolo": "Cosa non fare",
        "icona": "divieto",
        "descrizione": "Le situazioni in cui non deve prendere il medicinale.",
        "query": (
            "quando non devo prendere il medicinale controindicazioni allergia "
            "non prenda non usi"
        ),
        "sezione": (),
        "paragrafo": (
            "non prenda",
            "non usi",
            "non dia",
            "non somministri",
            "non assuma",
            "controindicazioni",
        ),
        "parole": NON_FARE,
        "contenuto": NON_FARE,
        "richiede": NON_FARE,
    },
    {
        "id": "quando_medico",
        "titolo": "Quando chiamare il medico",
        "icona": "telefono",
        "descrizione": "I segnali per cui serve un professionista.",
        "query": (
            "quando devo chiamare il medico effetti indesiderati gravi "
            "interrompere il trattamento pronto soccorso"
        ),
        "sezione": (),
        "paragrafo": (
            "effetti indesiderati",
            "se prende più",
            "avvertenze e precauzioni",
            "durante il trattamento",
            "condizioni a cui",
        ),
        "parole": MEDICO,
        "contenuto": MEDICO,
        "richiede": MEDICO,
    },
]


def _inizio_pulito(testo: str) -> bool:
    """Scarta le finestre che iniziano a metà frase."""
    testo = testo.lstrip()
    return bool(testo) and (
        testo[0].isupper() or testo.startswith(("-", "•", "−"))
    )


def _punteggio_blocco(blocco: dict[str, Any], schermata: dict[str, Any]) -> int:
    sezione = (blocco.get("sezione") or "").lower()
    paragrafo = (blocco.get("paragrafo") or "").lower()
    sub_key = (blocco.get("sottosezione_key") or "").lower()
    testo_grezzo = blocco.get("testo") or ""
    # Il riquadro standard di segnalazione AIFA resta solo fallback di ultima risorsa
    # per "Quando chiamare il medico": privilegiamo sempre i sintomi gravi reali.
    if schermata["id"] == "quando_medico" and sub_key == "segnalazione":
        return 1
    punteggio = 0
    if any(chiave in sezione for chiave in schermata["sezione"]):
        punteggio += 5
    if any(chiave in paragrafo for chiave in schermata["paragrafo"]):
        punteggio += 4
        if len(paragrafo.strip()) <= 50:
            punteggio += 2
    # Il contenuto conta più del titolo: nei PDF AIFA capita che le sezioni
    # siano accorpate o etichettate male.
    if conta_parole_chiave(
        f"{sezione} {paragrafo} {testo_grezzo}",
        schermata["contenuto"],
    ):
        punteggio += 3
    testo_stripped = testo_grezzo.lstrip()
    if testo_stripped and testo_stripped[0].islower():
        punteggio -= 3
    return punteggio


def _candidati(
    blocchi: list[dict[str, Any]],
    schermata: dict[str, Any],
) -> list[tuple[int, dict[str, Any]]]:
    return [
        (punteggio, blocco)
        for blocco in blocchi
        if (punteggio := _punteggio_blocco(blocco, schermata)) > 0
    ]


def _pulisci_voce_elenco(voce: str) -> str:
    pulita = re.sub(r"\s+", " ", voce.strip())
    pulita = re.sub(r"^[-•−]\s*", "", pulita)
    return pulita.rstrip(":;., ").strip()


def _frase_riepilogo(
    testi: list[str] | str,
    parole_chiave: tuple[str, ...],
    limite: int = 280,
) -> str:
    """Costruisce una voce di riepilogo completa, senza troncamenti ':' o '…'."""
    testo = testi[0] if isinstance(testi, list) and testi else str(testi or "")
    testo = testo.strip()
    if not testo:
        return ""

    frasi = [frase for _, _, frase in _frasi_con_offset(testo)]
    if not frasi:
        pulita = re.sub(r"\s+", " ", testo).rstrip(":;., ")
        return f"{pulita}." if pulita else ""

    if parole_chiave:
        migliore_idx = max(
            range(len(frasi)),
            key=lambda idx: (
                conta_parole_chiave(frasi[idx], parole_chiave),
                not _is_bullet(frasi[idx]),
                -idx,
            ),
        )
    else:
        migliore_idx = 0

    if (
        _is_bullet(frasi[migliore_idx])
        and migliore_idx > 0
        and _is_list_lead_in(frasi[migliore_idx - 1])
    ):
        migliore_idx -= 1

    prima = re.sub(r"\s+", " ", frasi[migliore_idx]).strip()

    # Caso 1: frase introduttiva con ':' seguita da voci puntate -> includi voci complete.
    if _is_list_lead_in(prima):
        voci: list[str] = []
        idx = migliore_idx + 1
        while idx < len(frasi):
            candidata = frasi[idx]
            if _is_bullet(candidata) or not voci:
                if (
                    _is_list_lead_in(candidata)
                    and idx + 1 < len(frasi)
                    and _is_bullet(frasi[idx + 1])
                ):
                    prefisso = _pulisci_voce_elenco(candidata)
                    sottovoci: list[str] = []
                    idx += 1
                    while (
                        idx < len(frasi)
                        and _is_bullet(frasi[idx])
                        and not _is_list_lead_in(frasi[idx])
                    ):
                        sottovoci.append(_pulisci_voce_elenco(frasi[idx]))
                        idx += 1
                    if sottovoci:
                        voci.append(f"{prefisso} ({', '.join(sottovoci[:4])})")
                    continue
                voci.append(_pulisci_voce_elenco(candidata))
                idx += 1
                if not _is_bullet(candidata):
                    break
            else:
                break

        if voci:
            corrente = f"{prima} {voci[0]}"
            incluse = 1
            for voce in voci[1:]:
                if len(corrente) + len(voce) + 2 > limite:
                    break
                corrente = f"{corrente}; {voce}"
                incluse += 1
            if incluse < len(voci):
                return f"{corrente} (altri punti nel passo completo)."
            return f"{corrente}."

    # Caso 2: elenco puntato senza lead-in (es. Non usi / Non prenda).
    if _is_bullet(prima):
        voci_elenco = [
            _pulisci_voce_elenco(f)
            for f in frasi[migliore_idx:]
            if _is_bullet(f) and not _is_list_lead_in(f)
        ]
        if voci_elenco:
            prima_voce = voci_elenco[0]
            if prima_voce:
                prima_voce = prima_voce[0].upper() + prima_voce[1:]
            corrente = prima_voce
            incluse = 1
            for voce in voci_elenco[1:]:
                if len(corrente) + len(voce) + 2 > limite:
                    break
                corrente = f"{corrente}; {voce}"
                incluse += 1
            if incluse < len(voci_elenco) or (isinstance(testi, list) and len(testi) > 1):
                return f"{corrente} (altre indicazioni nel passo completo)."
            return f"{corrente}."

    # Caso 3: frase autonoma (mai troncare a metà parola con '…' o lasciare ':' / ';').
    pulita = prima.rstrip(":; ")
    if not pulita:
        return ""
    if pulita[-1] not in ".!?":
        pulita += "."
    return pulita


def _costruisci_schermata(
    schermata: dict[str, Any],
    blocco: dict[str, Any],
) -> dict[str, Any]:
    di_sicurezza = schermata["id"] in SCHERMATE_SICUREZZA
    max_caratteri = MAX_CARATTERI_SICUREZZA if di_sicurezza else MAX_CARATTERI_SCHERMATA
    max_frasi = MAX_FRASI_SICUREZZA if di_sicurezza else MAX_FRASI_SCHERMATA

    if schermata.get("finestra") == "dose":
        testo = finestra_dose(
            blocco["testo"],
            max_frasi=max_frasi,
            max_caratteri=max_caratteri,
        ) or finestra_frasi(
            blocco["testo"],
            parole_chiave=schermata["parole"],
            max_frasi=max_frasi,
            max_caratteri=max_caratteri,
            preserva_elenchi=True,
        )
    elif schermata.get("finestra") == "indicazione":
        testo = finestra_ancorata(
            blocco["testo"],
            schermata["richiede"],
            max_frasi=max_frasi,
            max_caratteri=max_caratteri,
            preserva_elenchi=True,
        ) or finestra_frasi(
            blocco["testo"],
            parole_chiave=schermata["parole"],
            max_frasi=max_frasi,
            max_caratteri=max_caratteri,
            preserva_elenchi=True,
        )
    else:
        testo = finestra_frasi(
            blocco["testo"],
            parole_chiave=schermata["parole"],
            max_frasi=max_frasi,
            max_caratteri=max_caratteri,
            preserva_elenchi=True,
            includi_sorelle=di_sicurezza,
        )

    troncato = di_sicurezza and elenco_prosegue(blocco["testo"], testo)
    fonte = {
        "blocco_id": blocco["blocco_id"],
        "documento": blocco["documento"],
        "sezione": blocco["sezione"],
        "paragrafo": blocco["paragrafo"],
        "testo_evidenziato": testo,
        "verificata": True,
    }
    return {
        "id": schermata["id"],
        "titolo": schermata["titolo"],
        "icona": schermata["icona"],
        "descrizione": schermata["descrizione"],
        "testi": [testo],
        "fonti": [fonte],
        "troncato": troncato,
    }


def _scegli_semantica(
    farmaco_id: str,
    specifica: dict[str, Any],
    blocchi: list[dict[str, Any]],
    usati: set[str],
    testi_usati: set[str],
) -> dict[str, Any] | None:
    """Sceglie il blocco più pertinente per la domanda della schermata."""
    risultati = list(enumerate(cerca(specifica["query"], farmaco_id, limite=8)))
    visti = {blocco["blocco_id"] for _, blocco in risultati}
    # Il retrieval può non restituire la sezione ovvia (titoli AIFA anomali):
    # la aggiungiamo in coda, senza togliere priorità ai risultati semantici.
    extra = [
        blocco
        for _, blocco in _candidati(blocchi, specifica)
        if blocco["blocco_id"] not in visti
    ]
    candidati = risultati + [
        (len(risultati) + offset, blocco) for offset, blocco in enumerate(extra)
    ]

    proposte = []
    for rank, blocco in candidati:
        proposta = _costruisci_schermata(specifica, blocco)
        testo = proposta["testi"][0]
        parole = conta_parole_chiave(testo, specifica["richiede"])
        testo_nuovo = testo not in testi_usati
        blocco_nuovo = blocco["blocco_id"] not in usati
        completo = not testo.rstrip().endswith(":")
        proposte.append(
            (
                parole > 0,
                _punteggio_blocco(blocco, specifica),
                parole,
                _inizio_pulito(testo),
                -rank,
                blocco_nuovo,
                len(blocco["testo"]),
                proposta,
                testo_nuovo,
                completo,
            )
        )

    valide = [proposta for proposta in proposte if proposta[0]]
    if not valide:
        return None

    # 1. Evitiamo sempre di mostrare due volte lo stesso estratto identico se
    #    esiste almeno un'alternativa valida.
    con_testo_nuovo = [p for p in valide if p[8]]
    pool_testo = con_testo_nuovo or valide

    # 2. Privilegiamo estratti completi (che non terminano con ':' orfano) se presenti.
    completi = [p for p in pool_testo if p[9]]
    pool_testo = completi or pool_testo

    # 3. Preferiamo un blocco distinto (`blocco_id not in usati`), ammettendo
    #    il riuso di un blocco accorpato (es. PDF AIFA con più sezioni fuse in
    #    un unico blocco) solo se estrae un passaggio nettamente più pertinente
    #    (>= +2 parole richieste oppure titolo strutturale nettamente superiore).
    non_usate = [p for p in pool_testo if p[5]]
    chiave = lambda item: (item[1], item[2], item[3], item[4], item[6])  # noqa: E731
    migliore_globale = max(pool_testo, key=chiave)
    if not non_usate:
        return migliore_globale[7]

    migliore_nuova = max(non_usate, key=chiave)
    riuso_molto_migliore = (
        not migliore_globale[5]
        and migliore_globale[8]
        and (
            migliore_globale[2] > migliore_nuova[2]
            or migliore_globale[1] >= migliore_nuova[1] + 4
        )
    )
    return migliore_globale[7] if riuso_molto_migliore else migliore_nuova[7]


def _arricchisci_cosa_non_fare(
    scelta: dict[str, Any],
    blocchi: list[dict[str, Any]],
    usati: set[str],
) -> None:
    """Se 'Cosa non fare' contiene solo un punto breve (es. sola allergia),
    aggiunge un passaggio citato dalle Avvertenze e precauzioni principali."""
    if scelta.get("id") != "cosa_non_fare":
        return
    testo_corrente = scelta["testi"][0] if scelta.get("testi") else ""
    if len(testo_corrente) >= SOGLIA_ARRICCHIMENTO_NON_FARE:
        return

    budget = MAX_CARATTERI_SICUREZZA - len(testo_corrente) - 2
    if budget < 200:
        return

    for blocco in blocchi:
        blocco_id = blocco.get("blocco_id")
        if not blocco_id or blocco_id in usati:
            continue
        sub_key = (blocco.get("sottosezione_key") or "").lower()
        paragrafo = (blocco.get("paragrafo") or "").lower()
        if sub_key != "avvertenze" and "avvertenze" not in paragrafo:
            continue
        estratto = finestra_frasi(
            blocco["testo"],
            parole_chiave=AVVERTENZE_PAROLE,
            max_frasi=8,
            max_caratteri=min(850, budget),
            preserva_elenchi=True,
            includi_sorelle=True,
        )
        if not estratto or estratto.rstrip().endswith(":") or estratto in scelta["testi"]:
            continue
        scelta["testi"].append(estratto)
        scelta["fonti"].append(
            {
                "blocco_id": blocco_id,
                "documento": blocco["documento"],
                "sezione": blocco["sezione"],
                "paragrafo": blocco["paragrafo"],
                "testo_evidenziato": estratto,
                "verificata": True,
            }
        )
        scelta["troncato"] = bool(scelta.get("troncato")) or elenco_prosegue(
            blocco["testo"], estratto
        )
        usati.add(blocco_id)
        return


def guida(farmaco_id: str) -> dict[str, Any]:
    """Restituisce il percorso guidato in quattro schermate."""
    farmaco = farmaci.require(farmaco_id)
    blocchi = blocchi_per_farmaco(farmaco_id)
    if not blocchi:
        raise KeyError(f"Documento non indicizzato per {farmaco_id}")

    schermate: list[dict[str, Any]] = []
    usati: set[str] = set()
    testi_usati: set[str] = set()
    for specifica in SCHERMATE:
        scelta = _scegli_semantica(farmaco_id, specifica, blocchi, usati, testi_usati)
        if scelta is None:
            continue
        usati.add(scelta["fonti"][0]["blocco_id"])
        testi_usati.add(scelta["testi"][0])
        _arricchisci_cosa_non_fare(scelta, blocchi, usati)
        schermate.append(scelta)

    if not schermate:
        raise KeyError(f"Nessuna schermata disponibile per {farmaco_id}")

    per_id = {specifica["id"]: specifica for specifica in SCHERMATE}
    return {
        "farmaco_id": farmaco_id,
        "nome": farmaco.nome,
        "principio_attivo": farmaco.principio_attivo,
        "documento": farmaco.documento,
        "schermate": schermate,
        "riepilogo": [
            _frase_riepilogo(
                schermata["testi"],
                per_id[schermata["id"]]["parole"],
            )
            for schermata in schermate
        ],
    }
