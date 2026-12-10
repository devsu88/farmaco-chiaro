"""Utility condivise per estrarre JSON dalle risposte del modello."""
from __future__ import annotations

import json


def parse_json_object(testo: str | None) -> dict:
    """Estrae il primo oggetto JSON valido da una risposta LLM.

    Tollera code fence markdown (anche ``JSON`` maiuscolo), testo introduttivo
    o testo/graffe successive. Restituisce ``{}`` se non trova nulla di valido.
    """
    testo = (testo or "").strip()
    if not testo:
        return {}

    if testo.startswith("```"):
        parti = testo.split("```")
        if len(parti) > 1:
            testo = parti[1]
        stripped = testo.lstrip()
        if stripped[:4].lower() == "json":
            testo = stripped[4:]
        testo = testo.strip()

    try:
        valore = json.loads(testo)
        return valore if isinstance(valore, dict) else {}
    except Exception:
        pass

    decoder = json.JSONDecoder()
    pos = 0
    while True:
        start = testo.find("{", pos)
        if start == -1:
            return {}
        try:
            valore, _ = decoder.raw_decode(testo, start)
            if isinstance(valore, dict):
                return valore
        except json.JSONDecodeError:
            pass
        pos = start + 1
