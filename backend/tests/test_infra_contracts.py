"""Contratti statici su Docker, Compose, GitHub Actions e packaging backend."""
from __future__ import annotations

import re
import tomllib
from pathlib import Path

from app.main import app

ROOT = Path(__file__).resolve().parents[2]


def test_backend_dockerfile_non_root_e_cache_scrivibile():
    content = (ROOT / "backend/Dockerfile").read_text(encoding="utf-8")
    assert "USER app" in content
    assert "CACHE_DIR=/tmp/farmaco-chiaro-cache" in content
    assert "HEALTHCHECK" in content


def test_frontend_dockerfile_standalone_non_root_e_healthcheck():
    content = (ROOT / "frontend/Dockerfile").read_text(encoding="utf-8")
    assert "NEXT_STANDALONE=1" in content
    assert ".next/standalone" in content
    assert "USER nextjs" in content
    assert "HEALTHCHECK" in content
    assert 'CMD ["node", "server.js"]' in content


def test_docker_compose_lega_tutte_le_porte_a_localhost():
    content = (ROOT / "docker-compose.yml").read_text(encoding="utf-8")
    port_lines = [
        line.strip()
        for line in content.splitlines()
        if re.match(r'^-\s*"?\d+', line.strip())
    ]
    assert port_lines, "Nessuna porta trovata in docker-compose.yml"
    for line in port_lines:
        assert "127.0.0.1:" in line, f"Porta esposta fuori da localhost: {line}"


def test_log_export_workflow_non_espone_token_a_npm_install():
    content = (ROOT / ".github/workflows/log-export.yml").read_text(encoding="utf-8")
    assert "vercel@latest" not in content
    assert "timeout-minutes:" in content
    assert "concurrency:" in content

    # VERCEL_TOKEN non deve stare a livello di job né dentro lo step di install CLI.
    install_section = content.split("Install Vercel CLI", 1)[1].split("Export last 50 minutes", 1)[0]
    assert "VERCEL_TOKEN" not in install_section

    job_header = "\n".join(
        line
        for line in content.split("jobs:", 1)[1].split("steps:", 1)[0].splitlines()
        if not line.lstrip().startswith("#")
    )
    assert "VERCEL_TOKEN" not in job_header


def test_ci_workflow_copre_permessi_concorrenza_test_frontend_e_scripts():
    content = (ROOT / ".github/workflows/ci.yml").read_text(encoding="utf-8")
    assert "permissions:" in content
    assert "concurrency:" in content
    assert "timeout-minutes:" in content
    assert "uv run ruff check . ../scripts" in content
    assert "npm test" in content
    assert "npx tsc --noEmit" in content


def test_backend_packaging_allineato_e_pulito():
    data = tomllib.loads((ROOT / "backend/pyproject.toml").read_text(encoding="utf-8"))
    assert data["project"]["version"] == app.version
    assert data["project"]["description"] != "Add your description here"
    assert data.get("tool", {}).get("uv", {}).get("package") is False
    assert not (ROOT / "backend/src").exists()

    deps = {
        re.split(r"[<>=!~;\s]", dep, maxsplit=1)[0].lower()
        for dep in data["project"]["dependencies"]
    }
    assert "langchain-core" in deps
    for removed in ("langchain", "python-multipart", "tiktoken", "openai"):
        assert removed not in deps
