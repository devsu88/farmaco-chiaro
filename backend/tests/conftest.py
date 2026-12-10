import os

import pytest

# I test devono essere deterministici e non dipendere da Qdrant/OpenRouter.
os.environ["RETRIEVAL_MODE"] = "bm25"


@pytest.fixture(autouse=True)
def _reset_rate_limiter():
    """Il limiter è globale: ogni test parte da una finestra vuota."""
    from app.rate_limit import limiter

    limiter.reset()
    yield
    limiter.reset()


@pytest.fixture(autouse=True)
def _isolate_disk_cache(tmp_path, monkeypatch):
    """Isola la cache disco per evitare di scrivere in backend/data/cache/."""
    from services import cache

    cache_root = tmp_path / "cache"
    monkeypatch.setattr(cache, "CACHE_ROOT", cache_root)
    monkeypatch.setattr(cache, "SIMPLIFY_DIR", cache_root / "simplify")
    monkeypatch.setattr(cache, "TTS_DIR", cache_root / "tts")
