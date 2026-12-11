"""Sintesi vocale server-side via OpenRouter (HeyGen Voice Turbo).

OpenRouter espone ``POST /api/v1/audio/speech``. HeyGen restituisce PCM
grezzo: lo convertiamo in WAV (con filtro anti-aliasing prima del resampling)
per poterlo riprodurre in modo chiaro nel browser. Prima della sintesi il testo
viene normalizzato in italiano parlato espandendo abbreviazioni cliniche e
simboli (regole di ``medical-content-safety/SKILL.md``).
"""
from __future__ import annotations

import io
import logging
import os
import re
import wave

import httpx
import numpy as np

from app.config import TTS_MAX_CHARS, _int_env
from app.llm import OPENROUTER_API_KEY, OPENROUTER_BASE_URL, has_valid_api_key
from services import cache

logger = logging.getLogger(__name__)

TTS_MODEL = os.getenv("TTS_MODEL", "heygen/heygen-voice-1-turbo:free")
TTS_VOICE = os.getenv("TTS_VOICE", "nadine").strip().lower()
TTS_TIMEOUT = _int_env("TTS_TIMEOUT", 90)
# Il PCM di HeyGen arriva a 44.1 kHz: per la voce 16 kHz è più che
# sufficiente e riduce di ~2,7 volte la dimensione del WAV.
TTS_SAMPLE_RATE = _int_env("TTS_SAMPLE_RATE", 16000, minimum=8000)
TTS_CACHE_MODEL = f"{TTS_MODEL}@{TTS_SAMPLE_RATE}-v2"

_DEFAULT_ALLOWED_VOICES = {
    TTS_VOICE,
    "nadine",
    "alloy",
    "echo",
    "fable",
    "onyx",
    "nova",
    "shimmer",
}
_env_voices = {
    v.strip().lower()
    for v in os.getenv("TTS_ALLOWED_VOICES", "").split(",")
    if v.strip()
}
TTS_ALLOWED_VOICES: set[str] = _env_voices | {TTS_VOICE} if _env_voices else _DEFAULT_ALLOWED_VOICES

# Pattern per espandere abbreviazioni cliniche e simboli in italiano parlato.
_TTS_REPLACEMENTS: list[tuple[re.Pattern[str], str]] = [
    (re.compile(r"(?m)^\s*[-•*#]+\s+"), ""),
    (
        re.compile(
            r"\b(\d+(?:[.,]\d+)?)\s*[-–]\s*(\d+(?:[.,]\d+)?)\s*"
            r"(ore|giorni|settimane|mesi|anni|mg|mcg|µg|μg|ml|g|compresse|capsule|gocce)\b",
            re.IGNORECASE,
        ),
        r"da \1 a \2 \3",
    ),
    (re.compile(r"\bmg\s*/\s*ml\b", re.IGNORECASE), "milligrammi per millilitro"),
    (re.compile(r"\bmg\s*/\s*kg\b", re.IGNORECASE), "milligrammi per chilogrammo"),
    (re.compile(r"\bmg\s*/\s*(\d+)\s*ml\b", re.IGNORECASE), r"milligrammi ogni \1 millilitri"),
    (re.compile(r"(?<!\w)(?:µg|μg|mcg)(?!\w)", re.IGNORECASE), "microgrammi"),
    (re.compile(r"\bmg\b", re.IGNORECASE), "milligrammi"),
    (re.compile(r"\bml\b", re.IGNORECASE), "millilitri"),
    (re.compile(r"\bu\.?\s*i\.?\b", re.IGNORECASE), "unità internazionali"),
    (re.compile(r"\bcpr\.?\b", re.IGNORECASE), "compresse"),
    (re.compile(r"\bcps\.?\b", re.IGNORECASE), "capsule"),
    (re.compile(r"\bgtt\.?\b", re.IGNORECASE), "gocce"),
    (re.compile(r"\bad\s+es\.", re.IGNORECASE), "ad esempio"),
    (re.compile(r"\bes\.", re.IGNORECASE), "ad esempio"),
    (re.compile(r"\becc\.", re.IGNORECASE), "eccetera"),
    (re.compile(r"\bmax\.", re.IGNORECASE), "massimo"),
    (re.compile(r"(\d+(?:[.,]\d+)?)\s*°\s*C\b", re.IGNORECASE), r"\1 gradi centigradi"),
    (re.compile(r"(\d+(?:[.,]\d+)?)\s*%"), r"\1 per cento"),
    (re.compile(r"≤|<="), " minore o uguale a "),
    (re.compile(r"≥|>="), " maggiore o uguale a "),
    (re.compile(r"<"), " minore di "),
    (re.compile(r">"), " maggiore di "),
]


class TTSError(RuntimeError):
    def __init__(self, message: str, status_code: int = 502):
        super().__init__(message)
        self.message = message
        self.status_code = status_code


def prepara_testo_tts(testo: str) -> str:
    """Espande abbreviazioni cliniche e simboli in italiano chiaro per il TTS."""
    risultato = testo.strip()
    for pattern, sostituzione in _TTS_REPLACEMENTS:
        risultato = pattern.sub(sostituzione, risultato)
    risultato = re.sub(r"[ \t]+", " ", risultato)
    risultato = re.sub(r"\n{2,}", ". ", risultato)
    return risultato.strip()


def _resample_pcm(pcm: bytes, source_rate: int, target_rate: int) -> bytes:
    """Riduce la frequenza di campionamento di PCM 16 bit mono con filtro anti-aliasing."""
    if not pcm or source_rate <= 0 or target_rate <= 0:
        return pcm

    # Scarta eventuale byte spaiato: PCM 16-bit richiede lunghezza pari.
    if len(pcm) % 2:
        pcm = pcm[:-1]
    if len(pcm) < 2 or source_rate == target_rate:
        return pcm

    samples = np.frombuffer(pcm, dtype="<i2").astype(np.float32)
    if samples.size < 2:
        return pcm

    # Filtro passa-basso Hann windowed-sinc per eliminare aliasing sulle sibilanti.
    if target_rate < source_rate:
        cutoff = 0.45 * (target_rate / source_rate)
        taps = 31
        half = taps // 2
        n = np.arange(-half, half + 1, dtype=np.float32)
        kernel = np.sinc(2.0 * cutoff * n) * np.hanning(taps).astype(np.float32)
        kernel /= np.sum(kernel)
        samples = np.convolve(samples, kernel, mode="same")

    rapporto = source_rate / target_rate
    nuova_lunghezza = int(samples.size / rapporto)
    if nuova_lunghezza <= 0:
        return pcm

    x_old = np.arange(samples.size, dtype=np.float32)
    x_new = np.linspace(0.0, samples.size - 1, num=nuova_lunghezza, dtype=np.float32)
    resampled = np.interp(x_new, x_old, samples)
    clipped = np.clip(np.rint(resampled), -32768, 32767).astype("<i2")
    return clipped.tobytes()


def _pcm_to_wav(
    pcm: bytes,
    rate: int = 44100,
    channels: int = 1,
    target_rate: int | None = None,
) -> bytes:
    if len(pcm) % 2:
        pcm = pcm[:-1]
    if rate <= 0:
        rate = 44100
    if channels not in (1, 2):
        channels = 1

    if channels == 1 and target_rate and target_rate != rate:
        pcm = _resample_pcm(pcm, rate, target_rate)
        rate = target_rate

    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as wav:
        wav.setnchannels(channels)
        wav.setsampwidth(2)  # PCM 16 bit
        wav.setframerate(rate)
        wav.writeframes(pcm)
    return buffer.getvalue()


def _audio_params(content_type: str) -> tuple[int, int]:
    rate_match = re.search(r"rate=(\d+)", content_type)
    channels_match = re.search(r"channels=(\d+)", content_type)
    rate = int(rate_match.group(1)) if rate_match else 44100
    channels = int(channels_match.group(1)) if channels_match else 1
    if rate <= 0 or rate > 192000:
        rate = 44100
    if channels not in (1, 2):
        channels = 1
    return rate, channels


def _valida_voce(voce: str | None) -> str:
    scelta = (voce or TTS_VOICE).strip().lower()
    if scelta not in TTS_ALLOWED_VOICES:
        raise TTSError("Voce di sintesi non supportata", status_code=400)
    return scelta


def sintetizza(testo: str, voce: str | None = None) -> bytes:
    """Restituisce un WAV pronto per il browser."""
    testo_grezzo = testo.strip()
    if not testo_grezzo:
        raise TTSError("Testo da leggere vuoto", status_code=400)
    if len(testo_grezzo) > TTS_MAX_CHARS:
        raise TTSError(
            f"Testo troppo lungo: massimo {TTS_MAX_CHARS} caratteri",
            status_code=413,
        )

    voce_valida = _valida_voce(voce)
    testo_parlato = prepara_testo_tts(testo_grezzo)
    if len(testo_parlato) > TTS_MAX_CHARS:
        testo_parlato = testo_parlato[:TTS_MAX_CHARS].rstrip()

    cached = cache.leggi_tts(testo_parlato, TTS_CACHE_MODEL, voce_valida)
    if cached is not None:
        return cached

    if not has_valid_api_key():
        raise TTSError("Servizio di sintesi vocale non configurato", status_code=503)

    payload = {
        "model": TTS_MODEL,
        "input": testo_parlato,
        "voice": voce_valida,
        "response_format": "pcm",
    }

    try:
        risposta = httpx.post(
            f"{OPENROUTER_BASE_URL}/audio/speech",
            headers={
                "Authorization": f"Bearer {OPENROUTER_API_KEY}",
                "Content-Type": "application/json",
            },
            json=payload,
            timeout=TTS_TIMEOUT,
        )
    except httpx.HTTPError as exc:
        raise TTSError("Servizio di sintesi vocale non raggiungibile") from exc

    if risposta.status_code != 200:
        dettaglio = ""
        try:
            body = risposta.json()
            if isinstance(body, dict):
                err = body.get("error")
                if isinstance(err, dict):
                    dettaglio = str(err.get("message") or "")
                elif isinstance(err, str):
                    dettaglio = err
        except ValueError:
            dettaglio = ""
        logger.warning(
            "OpenRouter TTS ha risposto %s: %s",
            risposta.status_code,
            dettaglio[:200],
        )
        raise TTSError("Servizio di sintesi vocale temporaneamente non disponibile")

    if len(risposta.content) < 2:
        raise TTSError("Risposta audio vuota dal servizio di sintesi vocale")

    rate, channels = _audio_params(risposta.headers.get("content-type", ""))
    audio = _pcm_to_wav(
        risposta.content,
        rate=rate,
        channels=channels,
        target_rate=TTS_SAMPLE_RATE,
    )
    cache.scrivi_tts(testo_parlato, TTS_CACHE_MODEL, voce_valida, audio)
    return audio
