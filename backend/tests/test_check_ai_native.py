"""Test dello script scripts/check_ai_native.py."""
from __future__ import annotations

import importlib.util
import subprocess
import sys
from pathlib import Path

import pytest

SCRIPT = Path(__file__).resolve().parents[2] / "scripts" / "check_ai_native.py"
spec = importlib.util.spec_from_file_location("check_ai_native_script", SCRIPT)
assert spec and spec.loader
check = importlib.util.module_from_spec(spec)
sys.modules[spec.name] = check
spec.loader.exec_module(check)


@pytest.mark.parametrize(
    "path",
    [
        ".env",
        "backend/.env",
        "backend/.env.local",
        ".vercel/project.json",
        "backend/data/cache/simplify/abc.json",
        "backend/data/rag/markdown/012745_01.md",
        "backend/data/rag/embeddings/cache.jsonl",
        "backend/data/rag/text/012745.txt",
        "backend/data/rag/pdf/012745.pdf",
        "backend/data/rag_quarantine.jsonl",
        "backend/data/eval_report.json",
        "REPORT.md",
        "certs/tls.pem",
        "secrets/private.key",
        "frontend/tsconfig.tsbuildinfo",
        "frontend/node_modules/pkg/index.js",
        "frontend/.next/build-manifest.json",
        "docs/ai-native/README.md",
        "docs/ai-native/2026-12-23-qwen3-embedding/plan.md",
        ".opencode/skills/medical-content-safety/SKILL.md",
        ".opencode/agents/python-pro.md",
    ],
)
def test_forbidden_tracked_intercetta_file_vietati(path: str):
    assert check._forbidden_tracked(path) is True


@pytest.mark.parametrize(
    "path",
    [
        "backend/.env.example",
        "backend/data/rag/chunks.jsonl",
        "backend/data/rag/sections.jsonl",
        "backend/data/rag/documento.jsonl",
        "backend/data/rag/farmaci.json",
        "README.md",
        "AGENTS.md",
    ],
)
def test_forbidden_tracked_permette_file_ammessi(path: str):
    assert check._forbidden_tracked(path) is False


def test_tracked_files_e_fail_closed_su_errore_git(monkeypatch):
    def fail_run(*args, **kwargs):
        raise subprocess.CalledProcessError(returncode=128, cmd=["git", "ls-files"])

    monkeypatch.setattr(check.subprocess, "run", fail_run)
    with pytest.raises(RuntimeError, match="git ls-files"):
        check._tracked_files()


def test_main_fallisce_quando_git_ls_files_fallisce(monkeypatch, capsys):
    def fail_tracked(root=None):
        raise RuntimeError("cannot inspect tracked files with git ls-files")

    monkeypatch.setattr(check, "_tracked_files", fail_tracked)
    code = check.main()
    captured = capsys.readouterr()
    assert code == 1
    assert "git ls-files" in captured.err


def _seed_minimal_repo(root: Path) -> None:
    for rel in check.REQUIRED:
        target = root / rel
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text("placeholder", encoding="utf-8")

    (root / "AGENTS.md").write_text(
        "make test make lint make build make check REVIEW.md",
        encoding="utf-8",
    )
    (root / "CLAUDE.md").write_text("See AGENTS.md", encoding="utf-8")
    (root / "REVIEW.md").write_text("## Passes\nImportant\nnits\n", encoding="utf-8")
    (root / "README.md").write_text("Run `make check`", encoding="utf-8")
    (root / "opencode.jsonc").write_text('{"permissions": []}', encoding="utf-8")
    (root / "backend/data/rag/farmaci.json").write_text('[{"id": "1"}]', encoding="utf-8")


def test_main_passa_su_repo_pulito_senza_cartelle_private(tmp_path, monkeypatch):
    _seed_minimal_repo(tmp_path)
    monkeypatch.setattr(check, "_tracked_files", lambda _root=None: ["README.md"])

    assert check.main(root=tmp_path) == 0


def test_main_fallisce_su_file_privato_tracciato(tmp_path, monkeypatch, capsys):
    _seed_minimal_repo(tmp_path)
    monkeypatch.setattr(
        check,
        "_tracked_files",
        lambda _root=None: [
            "README.md",
            "docs/ai-native/2026-12-23/intent.md",
            ".opencode/agents/python-pro.md",
        ],
    )

    code = check.main(root=tmp_path)
    captured = capsys.readouterr()
    assert code == 1
    assert "forbidden tracked files" in captured.err


def test_main_repo_corrente_e_valido():
    assert check.main() == 0
