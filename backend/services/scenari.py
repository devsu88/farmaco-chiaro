"""Scenari "Cosa faccio se...?".

Le risposte sono estratte dal foglio illustrativo con lo stesso retrieval del
chatbot, privilegiando le sottosezioni strutturate del foglio (es. sovradosaggio,
dimenticanza) e verificando le ancore sia nel titolo del paragrafo sia nel testo.
Se nessun blocco è pertinente, il servizio restituisce un fallback esplicito
invece di forzare una citazione poco pertinente. Le azioni sono testi di
sicurezza rivisti, non consigli personalizzati.
"""
from __future__ import annotations

import json
import re
from functools import lru_cache
from typing import Any

from app import farmaci
from app.config import SCENARI_FILE
from services.citazioni import finestra_frasi
from services.retrieval import blocchi_per_farmaco, cerca, trova_blocco


@lru_cache(maxsize=1)
def _scenari() -> list[dict[str, Any]]:
    data = json.loads(SCENARI_FILE.read_text(encoding="utf-8"))
    return data["scenari"]


def elenco_scenari() -> list[dict[str, Any]]:
    """Restituisce i metadati degli scenari disponibili."""
    return [
        {
            "id": scenario["id"],
            "titolo": scenario["titolo"],
            "icona": scenario["icona"],
            "descrizione": scenario["descrizione"],
            "urgenza": scenario["urgenza"],
        }
        for scenario in _scenari()
    ]


def _trova_scenario(scenario_id: str) -> dict[str, Any]:
    for scenario in _scenari():
        if scenario["id"] == scenario_id:
            return scenario
    raise KeyError(f"Scenario non trovato: {scenario_id}")


def _maschera_esclusioni(testo: str, escludi_pattern: list[str] | None) -> str:
    """Sostituisce i pattern esclusi (es. eccipienti) con spazi preservando gli offset."""
    if not escludi_pattern:
        return testo
    risultato = testo
    for pattern in escludi_pattern:
        risultato = re.sub(
            pattern,
            lambda match: " " * (match.end() - match.start()),
            risultato,
            flags=re.IGNORECASE,
        )
    return risultato


def _trova_ancora(
    testo: str,
    ancore: list[str],
    escludi_pattern: list[str] | None = None,
) -> tuple[int, int, str] | None:
    """Trova la prima ancora a confine di parola, ignorando a capo e spazi multipli."""
    testo_cercato = _maschera_esclusioni(testo, escludi_pattern)
    for ancora in ancore:
        corpo = r"\s+".join(re.escape(parte) for parte in ancora.split())
        pattern = rf"(?<!\w){corpo}(?!\w)"
        trovata = re.search(pattern, testo_cercato, re.IGNORECASE)
        if trovata:
            return trovata.start(), trovata.end(), ancora
    return None


def _contiene_ancora(
    testo: str,
    ancore: list[str],
    escludi_pattern: list[str] | None = None,
) -> bool:
    return _trova_ancora(testo, ancore, escludi_pattern=escludi_pattern) is not None


def _inizio_estratto(testo: str, posizione: int, max_indietro: int = 120) -> int:
    """Trova un inizio leggibile prima dell'ancora."""
    if posizione <= max_indietro:
        return 0

    inizio = posizione - max_indietro
    for separatore in (". ", "\n"):
        confine = testo.rfind(separatore, inizio, posizione)
        if confine != -1:
            return confine + len(separatore)

    for indice in range(posizione - 1, inizio, -1):
        if testo[indice].isupper() and (
            indice == 0 or testo[indice - 1].isspace()
        ):
            return indice

    while inizio < posizione and not testo[inizio].isspace():
        inizio += 1
    return inizio


_ABBR_INTERNA_RE = re.compile(
    r"(?:\bes|\becc|\bpag|\bmin|\bmax|\bdott|\bdr|\bsig|\bn|\bu\.i)\.$",
    re.IGNORECASE,
)


def _senza_frasi_escluse(
    testo: str,
    escludi_pattern: list[str] | None,
    ancora: str | None = None,
) -> str:
    """Rimuove le frasi che contengono pattern esclusi, preservando una sottostringa.

    Serve a non riportare, ad esempio, "fuori dalla portata dei bambini"
    dentro uno scenario che parla di bambini: la frase esclusa viene tagliata
    tenendo la parte adiacente che contiene l'ancora.
    """
    if not escludi_pattern or not testo:
        return testo
    corrente = testo
    ancora_norm = re.sub(r"\s+", " ", ancora.lower()) if ancora else None
    for pattern in escludi_pattern:
        while True:
            trovato = re.search(pattern, corrente, re.IGNORECASE)
            if not trovato:
                break
            inizio_frase = 0
            for confine in re.finditer(
                r'(?:[.!?]+["»)]?\s+|\n+)', corrente[: trovato.start()]
            ):
                inizio_frase = confine.end()
            fine_frase = len(corrente)
            confine_fine = re.search(
                r'(?:[.!?]+["»)]?(?:\s+|$)|\n+)', corrente[trovato.end() :]
            )
            if confine_fine:
                fine_frase = trovato.end() + confine_fine.end()

            prima = corrente[:inizio_frase].strip()
            dopo = corrente[fine_frase:].strip()
            prima_norm = re.sub(r"\s+", " ", prima.lower())
            dopo_norm = re.sub(r"\s+", " ", dopo.lower())
            if ancora_norm and ancora_norm in prima_norm and ancora_norm not in dopo_norm:
                corrente = prima
            elif ancora_norm and ancora_norm in dopo_norm and ancora_norm not in prima_norm:
                corrente = dopo
            elif len(prima) >= len(dopo):
                corrente = prima
            else:
                corrente = dopo
            if not corrente:
                break
    return corrente.strip()


def _estratto_ancorato(
    testo: str,
    ancore: list[str],
    max_caratteri: int = 500,
    escludi_pattern: list[str] | None = None,
) -> str:
    """Estrae la porzione di testo che contiene l'ancora dello scenario.

    Restituisce sempre una sottostringa esatta di ``testo``. Quando l'ancora
    era nel titolo del paragrafo o nella ``sottosezione_key``, parte dalle
    prime frasi del blocco.
    """
    trovata = _trova_ancora(testo, ancore, escludi_pattern=escludi_pattern)
    if trovata is None:
        fallback = finestra_frasi(
            testo,
            parole_chiave=(),
            max_frasi=3,
            max_caratteri=max_caratteri,
        )
        return _senza_frasi_escluse(fallback, escludi_pattern)

    posizione, fine_ancora, ancora_trovata = trovata
    inizio = _inizio_estratto(testo, posizione)
    fine = min(len(testo), inizio + max_caratteri)
    if fine < len(testo):
        confine_trovato = -1
        for separatore in ("\n\n", ". ", "\n", "; "):
            cerca_da = fine
            while cerca_da > fine_ancora:
                pos = testo.rfind(separatore, fine_ancora, cerca_da)
                if pos == -1:
                    break
                if separatore == ". ":
                    prefisso = testo[max(0, pos - 12) : pos + 1]
                    if _ABBR_INTERNA_RE.search(prefisso):
                        cerca_da = pos
                        continue
                confine_trovato = pos + (1 if separatore == ". " else 0)
                break
            if confine_trovato != -1:
                break
        if confine_trovato != -1:
            fine = confine_trovato
        else:
            spazio = testo.rfind(" ", fine_ancora, fine)
            if spazio > fine_ancora:
                fine = spazio

    estratto = testo[inizio:fine].strip()
    # Se un taglio ha lasciato una parentesi aperta non chiusa (es. "(ad"), arretra prima della "("
    if estratto.count("(") > estratto.count(")"):
        pos_aperta = estratto.rfind("(")
        if pos_aperta > 0 and pos_aperta > (posizione - inizio):
            estratto = estratto[:pos_aperta].rstrip(" ,;:-")
    estratto = _senza_frasi_escluse(estratto, escludi_pattern, ancora_trovata)
    estratto_normalizzato = re.sub(r"\s+", " ", estratto.lower())
    if ancora_trovata.lower() not in estratto_normalizzato:
        fallback = finestra_frasi(
            testo,
            parole_chiave=ancore,
            max_frasi=3,
            max_caratteri=max_caratteri,
        )
        return _senza_frasi_escluse(fallback, escludi_pattern, ancora_trovata)
    return estratto


def _arricchisci_metadati(blocco: dict[str, Any]) -> dict[str, Any]:
    """Aggiunge sezione_key/sottosezione_key dal documento quando mancano nel risultato retrieval."""
    if "sottosezione_key" in blocco and "sezione_key" in blocco:
        return blocco
    completo = trova_blocco(blocco.get("blocco_id", ""))
    if completo is None:
        return blocco
    return {
        **blocco,
        "sezione_key": completo.get("sezione_key"),
        "sottosezione_key": completo.get("sottosezione_key"),
    }


def _blocco_escluso(blocco: dict[str, Any], scenario: dict[str, Any]) -> bool:
    sottosezioni_escluse = set(scenario.get("sottosezioni_escluse") or ())
    sezioni_escluse = set(scenario.get("sezioni_escluse") or ())
    if blocco.get("sottosezione_key") in sottosezioni_escluse:
        return True
    if blocco.get("sezione_key") in sezioni_escluse:
        return True
    if "composizione" in sottosezioni_escluse and blocco.get("sezione_key") == "composizione":
        return True
    return False


def _blocco_matcha_ancora(blocco: dict[str, Any], scenario: dict[str, Any]) -> bool:
    if _blocco_escluso(blocco, scenario):
        return False
    ancore = scenario["ancore"]
    ancore_negative = scenario.get("ancore_negative", [])
    escludi_pattern = scenario.get("escludi_pattern")
    testo_con_titolo = f"{blocco.get('paragrafo', '')}\n{blocco.get('testo', '')}"
    if not _contiene_ancora(testo_con_titolo, ancore, escludi_pattern=escludi_pattern):
        return False
    if ancore_negative and _contiene_ancora(blocco.get("testo", ""), ancore_negative):
        # Se il blocco non contiene un'ancora forte positiva oltre a quella
        # negativa, lo scartiamo; se invece il titolo del paragrafo matcha
        # un'ancora dello scenario, lo teniamo.
        if not _contiene_ancora(blocco.get("paragrafo", ""), ancore, escludi_pattern=escludi_pattern):
            return False
    return True


def _seleziona_blocco(
    risultati: list[dict[str, Any]],
    tutti_blocchi: list[dict[str, Any]],
    scenario: dict[str, Any],
) -> dict[str, Any] | None:
    risultati_meta = [_arricchisci_metadati(r) for r in risultati]
    rank_retrieval = {r["blocco_id"]: idx for idx, r in enumerate(risultati_meta)}

    # 1. Sottosezione strutturata esplicita (es. "sovradosaggio", "dimenticanza").
    sottosezioni = set(scenario.get("sottosezioni") or ())
    if sottosezioni:
        candidati_strutturati = [
            b
            for b in tutti_blocchi
            if b.get("sottosezione_key") in sottosezioni
            and not _blocco_escluso(b, scenario)
            and (b.get("testo") or "").strip()
        ]
        if candidati_strutturati:
            candidati_strutturati.sort(
                key=lambda b: rank_retrieval.get(b["blocco_id"], len(risultati_meta) + 1)
            )
            return candidati_strutturati[0]

    # 1b. Sezione strutturata esplicita (es. "conservazione" per la Sezione 5).
    sezioni = set(scenario.get("sezioni") or ())
    if sezioni:
        candidati_sezione = [
            b
            for b in tutti_blocchi
            if b.get("sezione_key") in sezioni
            and not _blocco_escluso(b, scenario)
            and (b.get("testo") or "").strip()
        ]
        if candidati_sezione:
            candidati_sezione.sort(
                key=lambda b: rank_retrieval.get(b["blocco_id"], len(risultati_meta) + 1)
            )
            return candidati_sezione[0]

    # 2. Match ancora nei risultati ordinati dal retrieval.
    for risultato in risultati_meta:
        if _blocco_matcha_ancora(risultato, scenario):
            return risultato

    # 3. Fallback deterministico sui blocchi del farmaco (evita falsi negativi
    #    quando il top-5 retrieval non contiene la sottosezione attesa).
    visti = {r["blocco_id"] for r in risultati_meta}
    for blocco in tutti_blocchi:
        if blocco["blocco_id"] in visti:
            continue
        if blocco.get("sezione_key") == "composizione":
            continue
        if _blocco_matcha_ancora(blocco, scenario):
            return blocco

    return None


def risolvi_scenario(scenario_id: str, farmaco_id: str) -> dict[str, Any]:
    """Risponde a uno scenario per un farmaco, citando il foglio."""
    farmaci.require(farmaco_id)
    scenario = _trova_scenario(scenario_id)

    risultati = cerca(scenario["query"], farmaco_id, limite=5)
    tutti_blocchi = blocchi_per_farmaco(farmaco_id)
    blocco = _seleziona_blocco(risultati, tutti_blocchi, scenario)

    if blocco is None:
        return {
            "scenario_id": scenario_id,
            "farmaco_id": farmaco_id,
            "titolo": scenario["titolo"],
            "risposta": scenario["fallback_risposta"],
            "azione": scenario["azione"],
            "urgenza": scenario["urgenza"],
            "trovato": False,
            "fonti": [],
        }

    risposta = _estratto_ancorato(
        blocco["testo"],
        scenario["ancore"],
        max_caratteri=500,
        escludi_pattern=scenario.get("escludi_pattern"),
    )
    fonte = {
        "blocco_id": blocco["blocco_id"],
        "documento": blocco["documento"],
        "sezione": blocco["sezione"],
        "paragrafo": blocco["paragrafo"],
        "testo_evidenziato": risposta,
        "verificata": True,
    }

    return {
        "scenario_id": scenario_id,
        "farmaco_id": farmaco_id,
        "titolo": scenario["titolo"],
        "risposta": risposta,
        "azione": scenario["azione"],
        "urgenza": scenario["urgenza"],
        "trovato": True,
        "fonti": [fonte],
    }
