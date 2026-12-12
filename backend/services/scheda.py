"""Scheda condivisibile: composizione deterministica per il caregiver."""
from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from typing import Any

from app import farmaci
from services.guida import guida
from services.scenari import risolvi_scenario

DISCLAIMER = (
    "Questa scheda aiuta a capire il foglio illustrativo e non sostituisce "
    "il medico o il farmacista. In caso di dubbio o di sintomi gravi rivolgersi "
    "a un professionista sanitario."
)


def _testi_schermata(schermata: dict[str, Any] | None) -> str:
    if not schermata:
        return ""
    testi = [str(t).strip() for t in (schermata.get("testi") or []) if str(t).strip()]
    return "\n\n".join(testi)


def _dedupe_fonti(fonti: list[dict[str, Any]]) -> list[dict[str, Any]]:
    viste: set[tuple[Any, ...]] = set()
    uniche: list[dict[str, Any]] = []
    for fonte in fonti:
        chiave = (
            fonte.get("blocco_id"),
            fonte.get("sezione"),
            fonte.get("testo_evidenziato"),
        )
        if chiave in viste:
            continue
        viste.add(chiave)
        uniche.append(fonte)
    return uniche


def scheda(farmaco_id: str) -> dict[str, Any]:
    """Compone la scheda del farmaco riusando guida e scenari in parallelo."""
    farmaco = farmaci.require(farmaco_id)

    with ThreadPoolExecutor(max_workers=2) as pool:
        fut_guida = pool.submit(guida, farmaco_id)
        fut_dimenticanza = pool.submit(risolvi_scenario, "dose_dimenticata", farmaco_id)
        percorso = fut_guida.result()
        dimenticanza = fut_dimenticanza.result()

    per_id = {schermata["id"]: schermata for schermata in percorso["schermate"]}

    sezioni = {
        "a_cosa_serve": _testi_schermata(per_id.get("a_cosa_serve")),
        "come_si_prende": _testi_schermata(per_id.get("come_si_prende")),
        "cosa_non_fare": _testi_schermata(per_id.get("cosa_non_fare")),
        "quando_medico": _testi_schermata(per_id.get("quando_medico")),
    }
    sezioni_parziali = [
        schermata_id
        for schermata_id in ("cosa_non_fare", "quando_medico")
        if per_id.get(schermata_id, {}).get("troncato")
    ]

    fonti_grezze = [
        fonte
        for schermata in percorso["schermate"]
        for fonte in schermata.get("fonti") or []
    ]
    fonti_grezze.extend(dimenticanza.get("fonti") or [])
    fonti = _dedupe_fonti(fonti_grezze)

    return {
        "farmaco_id": farmaco_id,
        "nome": farmaco.nome,
        "principio_attivo": farmaco.principio_attivo,
        "documento": farmaco.documento,
        **sezioni,
        "dose_dimenticata": dimenticanza["risposta"],
        "dose_dimenticata_trovata": dimenticanza["trovato"],
        "sezioni_parziali": sezioni_parziali,
        "fonti": fonti,
        "disclaimer": DISCLAIMER,
    }
