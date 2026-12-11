"""Registro unico dei fogli illustrativi indicizzati.

L'unità è il foglio illustrativo, non il prodotto AIFA: un farmaco può avere
più formulazioni (es. Tachipirina compresse, supposte, sciroppo). L'id è
``{drug_id}_{leaflet}``, es. ``012745_01``.
"""
from __future__ import annotations

import json
from collections import Counter, defaultdict
from dataclasses import dataclass
from functools import lru_cache

from app.config import CHUNKS_FILE, DOCUMENTO_FILE, FARMACI_FILE, SECTIONS_FILE


@dataclass(frozen=True)
class Farmaco:
    id: str
    nome: str
    principio_attivo: str
    principi_attivi: tuple[str, ...]
    documento: str
    drug_id: str
    leaflet: str
    atc: str
    n_chunks: int


@lru_cache(maxsize=1)
def _load() -> dict[str, Farmaco]:
    if not FARMACI_FILE.exists():
        raise FileNotFoundError(f"Registro farmaci non trovato: {FARMACI_FILE}")

    raw = json.loads(FARMACI_FILE.read_text(encoding="utf-8"))
    registro: dict[str, Farmaco] = {}
    for item in raw:
        farmaco = Farmaco(
            id=item["id"],
            nome=item["nome"],
            principio_attivo=item.get("principio_attivo", ""),
            principi_attivi=tuple(item.get("principi_attivi") or []),
            documento=item.get("documento", ""),
            drug_id=item.get("drug_id", ""),
            leaflet=item.get("leaflet", ""),
            atc=item.get("atc", ""),
            n_chunks=int(item.get("n_chunks", 0)),
        )
        if farmaco.id in registro:
            raise ValueError(f"Farmaco duplicato nel registro: {farmaco.id}")
        registro[farmaco.id] = farmaco
    return registro


@lru_cache(maxsize=1)
def _by_drug_id() -> dict[str, tuple[Farmaco, ...]]:
    gruppi: dict[str, list[Farmaco]] = defaultdict(list)
    for farmaco in _load().values():
        if farmaco.drug_id:
            gruppi[farmaco.drug_id].append(farmaco)
    return {
        drug_id: tuple(sorted(items, key=lambda item: item.id))
        for drug_id, items in gruppi.items()
    }


def _prefisso_comune_senza_dosi(nomi: list[str]) -> str:
    """Estrae il prefisso di brand condiviso fermandosi prima di qualsiasi cifra."""
    if len(nomi) < 2:
        return ""
    tokenized = [nome.split() for nome in nomi]
    prefisso: list[str] = []
    for parole in zip(*tokenized, strict=False):
        if any(ch.isdigit() for ch in parole[0]):
            break
        if len({parola.lower() for parola in parole}) == 1:
            prefisso.append(parole[0])
        else:
            break
    return " ".join(prefisso)


def all() -> list[Farmaco]:
    return list(_load().values())


def get(farmaco_id: str) -> Farmaco | None:
    return _load().get(farmaco_id)


def require(farmaco_id: str) -> Farmaco:
    farmaco = get(farmaco_id)
    if farmaco is None:
        raise KeyError(f"Farmaco non trovato: {farmaco_id}")
    return farmaco


def per_drug_id(drug_id: str) -> list[Farmaco]:
    """Restituisce tutte le formulazioni (foglietti) che condividono lo stesso drug_id."""
    if not drug_id:
        return []
    return list(_by_drug_id().get(drug_id, ()))


def formulazioni_sorelle(farmaco_id: str) -> list[dict[str, object]]:
    """Restituisce tutte le formulazioni del medicinale con etichette leggibili e univoche."""
    corrente = require(farmaco_id)
    gruppo = per_drug_id(corrente.drug_id) if corrente.drug_id else [corrente]
    if not gruppo:
        gruppo = [corrente]

    prefisso = _prefisso_comune_senza_dosi([item.nome for item in gruppo])
    etichette_base: list[str] = []
    for item in gruppo:
        if prefisso and item.nome.lower().startswith(prefisso.lower()):
            resto = item.nome[len(prefisso) :].lstrip(" -:,/")
            etichetta = (resto[0].upper() + resto[1:]) if len(resto) >= 4 else item.nome
        else:
            etichetta = item.nome
        etichette_base.append(etichetta)

    conteggi = Counter(label.lower() for label in etichette_base)
    risultati: list[dict[str, object]] = []
    for item, label in zip(gruppo, etichette_base, strict=True):
        if conteggi[label.lower()] > 1:
            suffisso = f"foglietto {item.leaflet}" if item.leaflet else item.id
            label = f"{label} ({suffisso})"
        risultati.append(
            {
                "id": item.id,
                "nome": item.nome,
                "etichetta": label,
                "corrente": item.id == farmaco_id,
            }
        )
    return risultati


def valida_file() -> list[str]:
    """Restituisce gli artefatti mancanti o vuoti, senza sollevare eccezioni."""
    mancanti: list[str] = []
    for path in (CHUNKS_FILE, SECTIONS_FILE, DOCUMENTO_FILE, FARMACI_FILE):
        if not path.exists() or path.stat().st_size == 0:
            mancanti.append(str(path))
    return mancanti


def reset_cache() -> None:
    _load.cache_clear()
    _by_drug_id.cache_clear()
