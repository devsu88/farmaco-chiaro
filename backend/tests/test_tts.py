import io
import struct
import uuid
import wave

from fastapi.testclient import TestClient

from app.main import app
from services.tts import _audio_params, _pcm_to_wav, prepara_testo_tts

client = TestClient(app)


def test_pcm_to_wav_produce_un_wav_valido():
    pcm = b"\x00\x00" * 100
    wav = _pcm_to_wav(pcm, rate=44100, channels=1)
    assert wav[:4] == b"RIFF"
    assert wav[8:12] == b"WAVE"
    # dimensione RIFF = 36 + dati
    assert struct.unpack("<I", wav[4:8])[0] == 36 + len(pcm)


def test_pcm_to_wav_riduce_la_frequenza():
    pcm = b"\x00\x00" * 44100
    wav = _pcm_to_wav(pcm, rate=44100, channels=1, target_rate=16000)
    with wave.open(io.BytesIO(wav), "rb") as letto:
        assert letto.getframerate() == 16000
        assert letto.getnframes() == 16000


def test_pcm_lunghezza_dispari_non_crasha():
    wav = _pcm_to_wav(b"\x01\x02\x03\x04\x05", rate=44100, channels=1, target_rate=16000)
    assert wav[:4] == b"RIFF"


def test_audio_params_valida_valori_anomali():
    assert _audio_params("audio/pcm; rate=0; channels=9") == (44100, 1)
    assert _audio_params("audio/pcm; rate=24000; channels=2") == (24000, 2)


def test_prepara_testo_tts_espande_abbreviazioni_e_simboli():
    testo = "- Prenda 500 mg ogni 4-6 ore (< 3 g, 1000 U.I., 5 ml, <25°C, 50%)."
    parlato = prepara_testo_tts(testo)
    assert "500 milligrammi" in parlato
    assert "da 4 a 6 ore" in parlato
    assert "minore di" in parlato
    assert "unità internazionali" in parlato
    assert "millilitri" in parlato
    assert "gradi centigradi" in parlato
    assert "per cento" in parlato
    assert not parlato.startswith("-")


def test_tts_voce_non_consentita_rifiutata_400():
    risposta = client.post(
        "/api/tts",
        json={"testo": "Testo di prova", "voce": "voce_arbitraria_non_valida"},
    )
    assert risposta.status_code == 400


def test_tts_body_vuoto_upstream_restituisce_502(monkeypatch):
    class _EmptyResp:
        status_code = 200
        content = b""
        headers = {"content-type": "audio/pcm; rate=44100; channels=1"}

    monkeypatch.setattr("services.tts.has_valid_api_key", lambda: True)
    monkeypatch.setattr("services.tts.httpx.post", lambda *a, **k: _EmptyResp())

    risposta = client.post(
        "/api/tts",
        json={"testo": f"Audio vuoto test {uuid.uuid4()}"},
    )
    assert risposta.status_code == 502


def test_tts_senza_api_key_restituisce_503(monkeypatch):
    monkeypatch.setattr("services.tts.has_valid_api_key", lambda: False)
    risposta = client.post(
        "/api/tts",
        json={"testo": f"Testo unico {uuid.uuid4()}"},
    )
    assert risposta.status_code == 503
