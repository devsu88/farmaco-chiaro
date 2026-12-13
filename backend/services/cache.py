"""Cache persistente su disco per semplificazioni e audio TTS.

I file sono scritti in ``data/cache`` (o nella directory indicata da
``CACHE_DIR``) e non vengono committati. La chiave include il modello e la
versione del prompt: cambiando uno dei due, la cache precedente non viene più
usata.

Su filesystem in sola lettura (es. serverless) la scrittura è best-effort: la
richiesta va a buon fine anche se la cache non è disponibile.
"""
from __future__ import annotations

import hashlib
import json
import logging
import os
import tempfile
from datetime import UTC, datetime
from pathlib import Path

from app import config
from app.config import DATA_DIR

logger = logging.getLogger(__name__)

CACHE_ROOT = Path(os.getenv("CACHE_DIR", str(DATA_DIR / "cache")))
SIMPLIFY_DIR = CACHE_ROOT / "simplify"
TTS_DIR = CACHE_ROOT / "tts"

SIMPLIFY_PROMPT_VERSION = "etr-v7-conditional-doses"


def _hash(*parts: str) -> str:
    return hashlib.sha256("\x1f".join(parts).encode("utf-8")).hexdigest()


def _enforce_cache_cap(directory: Path) -> None:
    """Rimuove i file meno recenti (best-effort) se la cache supera CACHE_MAX_BYTES."""
    try:
        if not directory.exists():
            return
        entries: list[tuple[float, int, Path]] = []
        total = 0
        for item in directory.iterdir():
            if not item.is_file() or item.suffix == ".tmp":
                continue
            stat = item.stat()
            total += stat.st_size
            entries.append((stat.st_mtime, stat.st_size, item))
        if total <= config.CACHE_MAX_BYTES:
            return
        entries.sort(key=lambda e: e[0])
        for _, size, item in entries:
            if total <= config.CACHE_MAX_BYTES:
                break
            try:
                item.unlink()
                total -= size
            except OSError:
                continue
    except OSError:
        return


def _atomic_write(path: Path, data: bytes) -> None:
    tmp_path: str | None = None
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
        with tempfile.NamedTemporaryFile(
            mode="wb",
            dir=path.parent,
            prefix=f".{path.name}.",
            suffix=".tmp",
            delete=False,
        ) as handle:
            tmp_path = handle.name
            handle.write(data)
        os.replace(tmp_path, path)
        tmp_path = None
        _enforce_cache_cap(path.parent)
    except OSError:
        logger.warning("Cache non scrivibile: %s", path, exc_info=True)
    finally:
        if tmp_path is not None:
            try:
                os.unlink(tmp_path)
            except OSError:
                pass


def chiave_semplificazione(testo: str, modello: str, contesto: str = "") -> str:
    if contesto:
        return _hash(SIMPLIFY_PROMPT_VERSION, modello, contesto, testo)
    return _hash(SIMPLIFY_PROMPT_VERSION, modello, testo)


def leggi_semplificazione(
    testo: str, modello: str, contesto: str = ""
) -> dict | None:
    path = SIMPLIFY_DIR / f"{chiave_semplificazione(testo, modello, contesto)}.json"
    if not path.exists():
        return None
    try:
        payload = json.loads(path.read_text(encoding="utf-8"))
        risultato = payload.get("risultato")
        return risultato if isinstance(risultato, dict) else None
    except (OSError, ValueError):
        return None


def scrivi_semplificazione(
    testo: str, modello: str, risultato: dict, contesto: str = ""
) -> None:
    chiave = chiave_semplificazione(testo, modello, contesto)
    payload = {
        "versione": 1,
        "prompt_version": SIMPLIFY_PROMPT_VERSION,
        "modello": modello,
        "creato_il": datetime.now(UTC).isoformat(),
        "input_hash": _hash(testo),
        "risultato": risultato,
    }
    _atomic_write(
        SIMPLIFY_DIR / f"{chiave}.json",
        json.dumps(payload, ensure_ascii=False, indent=2).encode("utf-8"),
    )


def svuota_semplificazioni() -> None:
    if not SIMPLIFY_DIR.exists():
        return
    for path in SIMPLIFY_DIR.glob("*.json"):
        try:
            path.unlink()
        except OSError:
            continue


def chiave_tts(testo: str, modello: str, voce: str) -> str:
    return _hash(modello, voce, testo)


def leggi_tts(testo: str, modello: str, voce: str) -> bytes | None:
    path = TTS_DIR / f"{chiave_tts(testo, modello, voce)}.wav"
    if not path.exists():
        return None
    try:
        return path.read_bytes()
    except OSError:
        return None


def scrivi_tts(testo: str, modello: str, voce: str, audio: bytes) -> None:
    chiave = chiave_tts(testo, modello, voce)
    _atomic_write(TTS_DIR / f"{chiave}.wav", audio)
