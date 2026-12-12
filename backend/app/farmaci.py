"""Registro unico dei fogli illustrativi indicizzati.

L'unità è il foglio illustrativo, non il prodotto AIFA: un farmaco può avere
più formulazioni (es. Tachipirina compresse, supposte, sciroppo). L'id è
``{drug_id}_{leaflet}``, es. ``012745_01``.
"""
from __future__ import annotations

import json
import re
from collections import Counter, defaultdict
from dataclasses import dataclass
from functools import lru_cache

from app.config import CHUNKS_FILE, DOCUMENTO_FILE, FARMACI_FILE, SECTIONS_FILE

_DOSE_MG_RE = re.compile(r"\b(\d+(?:[.,]\d+)?)\s*(mg|g)\b", re.IGNORECASE)
_HOSPITAL_RE = re.compile(
    r"\b(infusione|iniettabile|endovenos[ao]|intramuscolar[ei]|sottocutane[ao]|"
    r"concentrato per soluzione|fial[ae]|siringa preriempita|perfusione)\b",
    re.IGNORECASE,
)
_PEDIATRIC_RE = re.compile(
    r"\b(neonat[oi]|lattant[ei]|bambin[oi]|prima infanzia|pediatric[oa]|"
    r"sciroppo|gocce(?:\s+orali)?)\b",
    re.IGNORECASE,
)
_COMPRESSE_RE = re.compile(r"\bcompress[ae]\b", re.IGNORECASE)
_CAPSULE_RE = re.compile(r"\bcapsul[ae]\b", re.IGNORECASE)
_SPECIAL_ORAL_RE = re.compile(
    r"\b(masticabil[ei]|orodispersibil[ei]|sublingual[ei])\b",
    re.IGNORECASE,
)
_EFF_OR_GRAN_RE = re.compile(
    r"\b(effervescent[ei]|granulato|bustin[ae]|polvere per soluzione orale|"
    r"sospensione orale|soluzione orale)\b",
    re.IGNORECASE,
)
_SUPPOSTE_RE = re.compile(r"\bsuppost[ae]\b", re.IGNORECASE)


def _estrai_dose_mg(nome: str) -> float:
    match = _DOSE_MG_RE.search(nome)
    if not match:
        return 10_000.0
    valore = float(match.group(1).replace(",", "."))
    return valore * 1000.0 if match.group(2).lower() == "g" else valore


def _tier_formulazione(farmaco: Farmaco) -> tuple[int, int, float]:
    """Classifica la formulazione per priorità d'uso comune (adulti orali prima di pediatriche/IV)."""
    nome = farmaco.nome
    dose_mg = _estrai_dose_mg(nome)

    if _HOSPITAL_RE.search(nome):
        return (3, 0, dose_mg)

    e_pediatrica = bool(_PEDIATRIC_RE.search(nome)) or (
        "paracetamolo" in farmaco.principio_attivo.lower()
        and dose_mg <= 250.0
        and not (_COMPRESSE_RE.search(nome) or _CAPSULE_RE.search(nome))
    )
    if e_pediatrica:
        return (2, 0, dose_mg)

    if _SUPPOSTE_RE.search(nome):
        return (1, 1, dose_mg)

    if _COMPRESSE_RE.search(nome) or _CAPSULE_RE.search(nome):
        if _EFF_OR_GRAN_RE.search(nome):
            return (0, 3, dose_mg)
        if _SPECIAL_ORAL_RE.search(nome):
            return (0, 2, dose_mg)
        return (0, 0 if _COMPRESSE_RE.search(nome) else 1, dose_mg)

    if _EFF_OR_GRAN_RE.search(nome):
        return (0, 3, dose_mg)

    return (1, 0, dose_mg)


def _chiave_ordine_formulazione(farmaco: Farmaco) -> tuple[int, int, float, int, str]:
    tier, sub, dose_mg = _tier_formulazione(farmaco)
    return (tier, sub, dose_mg, len(farmaco.nome), farmaco.id)


def bonus_formulazione_ricerca(farmaco: Farmaco, query_norm: str) -> float:
    """Regola il ranking di ricerca per mettere forme orali comuni prima di infusione/lattanti."""
    tier, sub, dose_mg = _tier_formulazione(farmaco)
    chiede_ospedaliera = bool(_HOSPITAL_RE.search(query_norm))
    chiede_pediatrica = bool(
        _PEDIATRIC_RE.search(query_norm) or _SUPPOSTE_RE.search(query_norm)
    )

    if tier == 3:
        return 0.0 if chiede_ospedaliera else -18.0
    if tier == 2:
        return 0.0 if chiede_pediatrica else -10.0
    if tier == 0:
        base = 14.0 if sub <= 1 else (9.0 if sub == 2 else 7.0)
        # Se l'utente non ha specificato un dosaggio, favorisce leggermente il dosaggio standard
        # più basso tra le compresse adulti (es. 500 mg prima di 1000 mg).
        if not any(ch.isdigit() for ch in query_norm) and dose_mg <= 500.0:
            base += 2.5
        return base
    return 2.0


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
        drug_id: tuple(sorted(items, key=_chiave_ordine_formulazione))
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
