"""Chunking ibrido dei fogli illustrativi: prima la struttura, poi i token.

Garantisce la regola di sicurezza medica SKILL.md #9: le frasi introduttive di
avvertenza o frequenza (es. "Non prenda X se:", "Effetti comuni:") restano
accorpate ai relativi elenchi puntati, e gli eventuali chunk di continuazione
propagano il contesto in ``contesto_prefisso`` mantenendo ``testo`` sottostringa
esatta del blocco in ``documento.jsonl``.
"""

from __future__ import annotations

import json
import re
import unicodedata
from collections.abc import Iterable
from dataclasses import asdict, dataclass
from pathlib import Path

from aifa_rag import config
from aifa_rag.markdown import SUBSECTION_PATTERNS

PAGE_RE = re.compile(r"^<!--\s*page:\s*(\d+)\s*-->$")
TABLE_UNCERTAIN_RE = re.compile(r"^<!--\s*table:\s*uncertain\s*-->$", re.IGNORECASE)
CODE_FENCE_RE = re.compile(r"^```[a-zA-Z0-9_-]*\s*$")
H1_RE = re.compile(r"^#\s+(.*)$")
H2_RE = re.compile(r"^##\s+(\d)\.\s*(.*)$")
H3_RE = re.compile(r"^###\s+(.*)$")

FREQUENCY_HEADING_RE = re.compile(
    r"^(?:molto\s+comuni|comuni|non\s+comuni|rari|molto\s+rari|"
    r"frequenza\s+non\s+nota|non\s+nota|effetti\s+indesiderati\s+gravi|"
    r"altri\s+effetti\s+indesiderati)\b",
    re.IGNORECASE,
)

SENTENCE_BOUNDARY_RE = re.compile(r"(?<=[.!?])\s+")
ABBREV_END_RE = re.compile(
    r"(?:\b(?:es|pag|max|min|dott|dr|sig|ecc|u|i)|\d)\.$",
    re.IGNORECASE,
)

SECTION_KEYS = {
    0: "preambolo",
    1: "indicazioni",
    2: "avvertenze_e_controindicazioni",
    3: "posologia",
    4: "effetti_indesiderati",
    5: "conservazione",
    6: "composizione",
}


@dataclass
class Unit:
    kind: str  # paragraph | bullet | table
    text: str
    page: int


@dataclass
class Chunk:
    chunk_id: str
    farmaco_id: str
    drug_id: str
    nome: str
    principi_attivi: list[str]
    atc: str
    tipo: str
    foglio: str
    sezione_num: int
    sezione_key: str
    sezione_titolo: str
    sottosezione_key: str
    sottosezione_titolo: str
    heading_path: str
    parent_id: str
    blocco_id: str
    testo: str
    pagina: int
    source_url: str
    n_tokens: int
    contesto_prefisso: str = ""


def estimate_tokens(text: str) -> int:
    """Stima grezza: ~4 caratteri per token (documentato, non esatto)."""
    return max(1, len(text) // 4)


def _slug(text: str) -> str:
    text = unicodedata.normalize("NFKD", text.lower())
    text = "".join(ch for ch in text if not unicodedata.combining(ch))
    return re.sub(r"[^a-z0-9]+", "_", text).strip("_")[:60]


def _sub_key(title: str, sezione_num: int) -> str:
    for key, pattern in SUBSECTION_PATTERNS.get(sezione_num, []):
        if pattern.match(title):
            return key
    return _slug(title) or "body"


def _front_matter(lines: list[str]) -> tuple[dict, int]:
    if not lines or lines[0].strip() != "---":
        return {}, 0
    meta: dict = {}
    for idx in range(1, len(lines)):
        line = lines[idx]
        if line.strip() == "---":
            return meta, idx + 1
        if ":" in line:
            key, _, raw = line.partition(":")
            raw = raw.strip()
            try:
                meta[key.strip()] = json.loads(raw)
            except json.JSONDecodeError:
                meta[key.strip()] = raw.strip('"')
    return meta, 0


def _flush_block(current: tuple[str, list[str], int] | None, units: list[Unit]) -> None:
    if current is None:
        return
    kind, lines, page = current
    if kind == "bullet":
        units.extend(Unit("bullet", line.strip(), page) for line in lines if line.strip())
    elif kind == "table":
        cleaned = [line.rstrip() for line in lines if line.strip()]
        if cleaned:
            units.append(Unit("table", "\n".join(cleaned), page))
    else:
        text = " ".join(line.strip() for line in lines).strip()
        if text:
            units.append(Unit("paragraph", text, page))


def iter_units(section_text: str, page: int = 1) -> list[Unit]:
    """Converte un blocco Markdown in unità atomiche (paragrafi, bullet, tabelle)."""
    units: list[Unit] = []
    current: tuple[str, list[str], int] | None = None
    in_fence = False

    for line in section_text.splitlines():
        stripped = line.strip()
        if TABLE_UNCERTAIN_RE.match(stripped):
            _flush_block(current, units)
            current = None
            continue
        if CODE_FENCE_RE.match(stripped):
            _flush_block(current, units)
            current = None
            in_fence = not in_fence
            continue
        if not stripped:
            _flush_block(current, units)
            current = None
            continue
        if in_fence:
            row = " — ".join(
                cell.strip() for cell in re.split(r"\s{2,}", stripped) if cell.strip()
            )
            if current is None or current[0] != "table":
                _flush_block(current, units)
                current = ("table", [row], page)
            else:
                current[1].append(row)
            continue
        if line.startswith("|"):
            kind = "table"
        elif line.startswith("- "):
            kind = "bullet"
        else:
            kind = "paragraph"
        if current is None or current[0] != kind:
            _flush_block(current, units)
            current = (kind, [line], page)
        else:
            current[1].append(line)

    _flush_block(current, units)
    return units


def _is_lead_in(unit: Unit) -> bool:
    """True se l'unità introduce un'avvertenza, elenco (anche annidato) o frequenza."""
    if unit.kind not in {"paragraph", "bullet"}:
        return False
    text = unit.text.strip()
    if not text:
        return False
    if text.endswith(":"):
        return True
    return unit.kind == "paragraph" and len(text) <= 120 and bool(
        FREQUENCY_HEADING_RE.match(text)
    )


def merge_units_with_context(
    units: list[Unit],
    max_tokens: int = config.CHUNK_TARGET_TOKENS,
    default_context: str = "",
) -> list[tuple[list[Unit], str]]:
    """Accorpa unità adiacenti preservando il legame avvertenza -> elenco.

    1. Non lascia mai un'unità introduttiva (``:`` o intestazione di frequenza)
       isolata in coda a un chunk quando è seguita da un bullet o da un
       paragrafo dipendente.
    2. Se una lista puntata supera ``max_tokens`` e continua nel chunk
       successivo, propaga il lead-in attivo come ``contesto_prefisso``.
    """
    groups: list[tuple[list[Unit], str]] = []
    current: list[Unit] = []
    current_tokens = 0
    current_context = ""
    active_lead_in = ""

    for idx, unit in enumerate(units):
        tokens = estimate_tokens(unit.text)
        next_unit = units[idx + 1] if idx + 1 < len(units) else None

        # Un lead-in seguito da un bullet o da un paragrafo esplicativo deve
        # stare nello stesso chunk dell'elemento che introduce.
        if _is_lead_in(unit) and next_unit is not None:
            pair_tokens = tokens + estimate_tokens(next_unit.text)
            if current and current_tokens + pair_tokens > max_tokens:
                groups.append((current, current_context))
                current, current_tokens, current_context = [], 0, ""

        if current and current_tokens + tokens > max_tokens:
            groups.append((current, current_context))
            current, current_tokens = [], 0
            if unit.kind == "bullet":
                current_context = active_lead_in or default_context
            else:
                current_context = ""

        if not current and groups and unit.kind == "bullet" and not current_context:
            current_context = active_lead_in or default_context

        current.append(unit)
        current_tokens += tokens

        if _is_lead_in(unit):
            active_lead_in = unit.text.strip()
        elif unit.kind == "paragraph":
            active_lead_in = ""

    if current:
        groups.append((current, current_context))
    return groups


def merge_units(
    units: list[Unit],
    max_tokens: int = config.CHUNK_TARGET_TOKENS,
) -> list[list[Unit]]:
    """Accorpa unità adiacenti senza spezzare lead-in dai relativi bullet."""
    return [group for group, _ in merge_units_with_context(units, max_tokens=max_tokens)]


def _word_split(text: str, max_chars: int) -> list[str]:
    """Spezza un testo lungo sui confini di parola (hard slice solo se parola > max_chars)."""
    words = text.strip().split()
    if not words:
        return []
    pieces: list[str] = []
    current = ""
    for word in words:
        if len(word) > max_chars:
            if current:
                pieces.append(current)
                current = ""
            for i in range(0, len(word), max_chars):
                pieces.append(word[i : i + max_chars])
            continue
        candidate = f"{current} {word}" if current else word
        if len(candidate) > max_chars and current:
            pieces.append(current)
            current = word
        else:
            current = candidate
    if current:
        pieces.append(current)
    return pieces


def _word_boundary_tail(text: str, overlap_chars: int) -> str:
    """Estrae una coda di overlap iniziando sempre su confine di parola."""
    if overlap_chars <= 0 or not text:
        return ""
    if len(text) <= overlap_chars:
        return text.strip()
    cut = len(text) - overlap_chars
    # Se siamo a metà parola o numero (es. "1000 mg"), avanza fino allo spazio successivo.
    if cut > 0 and not text[cut - 1].isspace():
        space = text.find(" ", cut)
        if space == -1:
            return ""
        cut = space + 1
    return text[cut:].strip()


def _split_sentences(text: str) -> list[str]:
    """Divide in frasi preservando decimali (0.5 mg) e abbreviazioni (es., pag.)."""
    raw = [part.strip() for part in SENTENCE_BOUNDARY_RE.split(text.strip()) if part.strip()]
    merged: list[str] = []
    for part in raw:
        if merged and ABBREV_END_RE.search(merged[-1]):
            merged[-1] = f"{merged[-1]} {part}"
        else:
            merged.append(part)
    return merged


def recursive_split(
    text: str,
    max_tokens: int = config.CHUNK_TARGET_TOKENS,
    overlap: int = config.CHUNK_OVERLAP_TOKENS,
) -> list[str]:
    """Ultima risorsa: spezza un paragrafo troppo lungo su confini di frase/parola."""
    max_chars = max_tokens * 4
    overlap_chars = overlap * 4
    sentences = _split_sentences(text)

    parts: list[str] = []
    current = ""
    for sentence in sentences:
        if not sentence:
            continue
        if len(sentence) > max_chars:
            if current:
                parts.append(current.strip())
                current = ""
            pieces = _word_split(sentence, max_chars)
            parts.extend(pieces[:-1])
            current = pieces[-1] if pieces else ""
            continue
        candidate = f"{current} {sentence}".strip() if current else sentence
        if len(candidate) > max_chars:
            parts.append(current.strip())
            tail = _word_boundary_tail(current, overlap_chars)
            current = f"{tail} {sentence}".strip() if tail else sentence
            if len(current) > max_chars:
                pieces = _word_split(current, max_chars)
                parts.extend(pieces[:-1])
                current = pieces[-1] if pieces else ""
        else:
            current = candidate

    if current.strip():
        parts.append(current.strip())
    return parts


def contextualize(
    nome: str,
    foglio: str,
    sezione: str,
    sottosezione: str,
    text: str,
    contesto_prefisso: str = "",
) -> str:
    """Header contestuale anteposto al testo per l'embedding (non per la citazione)."""
    header = " — ".join(part for part in (nome, foglio, sezione, sottosezione) if part)
    if contesto_prefisso:
        return f"{header}\n{contesto_prefisso}\n{text}"
    return f"{header}\n{text}"


def parse_markdown(md_text: str) -> dict:
    """Costruisce l'albero H1 → H2 → H3 con le unità di testo.

    Rimuove eventuali commenti/fence legacy ``<!-- table: uncertain -->`` e
    preserva eventuale testo di preambolo presente tra H1 e la prima H2.
    """
    lines = md_text.splitlines()
    meta, start = _front_matter(lines)

    foglio = ""
    sections: list[dict] = []
    preamble_units: list[Unit] = []
    section: dict | None = None
    subsection: dict | None = None
    page = 1
    current: tuple[str, list[str], int] | None = None
    in_fence = False

    def units_for() -> list[Unit]:
        nonlocal subsection
        if section is None:
            return preamble_units
        if subsection is None:
            subsection = {
                "key": "body",
                "titolo": section["titolo"],
                "units": [],
            }
            section["subs"].append(subsection)
        return subsection["units"]

    def flush() -> None:
        nonlocal current
        _flush_block(current, units_for())
        current = None

    for line in lines[start:]:
        stripped = line.strip()
        marker = PAGE_RE.match(stripped)
        if marker:
            flush()
            page = int(marker.group(1))
            continue
        if TABLE_UNCERTAIN_RE.match(stripped):
            flush()
            continue
        if CODE_FENCE_RE.match(stripped):
            flush()
            in_fence = not in_fence
            continue
        if not stripped:
            flush()
            continue
        if in_fence:
            row = " — ".join(
                cell.strip() for cell in re.split(r"\s{2,}", stripped) if cell.strip()
            )
            if current is None or current[0] != "table":
                flush()
                current = ("table", [row], page)
            else:
                current[1].append(row)
            continue
        if line.startswith("# "):
            flush()
            match_h1 = H1_RE.match(line)
            if match_h1:
                foglio = match_h1.group(1).strip()
            continue
        heading2 = H2_RE.match(line)
        if heading2:
            flush()
            section = {
                "num": int(heading2.group(1)),
                "titolo": heading2.group(2).strip(),
                "subs": [],
            }
            sections.append(section)
            subsection = None
            continue
        heading3 = H3_RE.match(line)
        if heading3:
            flush()
            title = heading3.group(1).strip()
            subsection = {
                "key": _sub_key(title, section["num"] if section else 0),
                "titolo": title,
                "units": [],
            }
            if section is not None:
                section["subs"].append(subsection)
            continue

        if line.startswith("|"):
            kind = "table"
        elif line.startswith("- "):
            kind = "bullet"
        else:
            kind = "paragraph"
        if current is None or current[0] != kind:
            flush()
            current = (kind, [line], page)
        else:
            current[1].append(line)

    flush()

    if preamble_units:
        sections.insert(
            0,
            {
                "num": 0,
                "titolo": "Informazioni preliminari",
                "subs": [
                    {
                        "key": "preambolo",
                        "titolo": "Informazioni preliminari",
                        "units": preamble_units,
                    }
                ],
            },
        )

    return {"meta": meta, "foglio": foglio, "sections": sections}


def build_chunks(md_path: Path) -> list[Chunk]:
    doc = parse_markdown(md_path.read_text(encoding="utf-8"))
    meta = doc["meta"]
    foglio = doc["foglio"] or meta.get("foglio", "")
    leaflet_index = md_path.stem
    drug_id = str(meta.get("drug_id", ""))
    farmaco_id = f"{drug_id}_{leaflet_index}"

    chunks: list[Chunk] = []
    for section in doc["sections"]:
        number = section["num"]
        section_key = SECTION_KEYS.get(number, f"sezione_{number}")
        parent_id = f"{farmaco_id}_{number}"
        for sub_index, subsection in enumerate(section["subs"]):
            blocco_id = f"{farmaco_id}_{number}_{sub_index:02d}"
            groups = merge_units_with_context(
                subsection["units"],
                max_tokens=config.CHUNK_TARGET_TOKENS,
                default_context=subsection["titolo"],
            )
            for group_index, (group, contesto_prefisso) in enumerate(groups):
                text = "\n\n".join(unit.text for unit in group).strip()
                if len(text) < config.CHUNK_MIN_CHARS:
                    continue
                atomic = len(group) == 1 and group[0].kind != "paragraph"
                if estimate_tokens(text) > config.CHUNK_MAX_TOKENS and not atomic:
                    parts = recursive_split(
                        text,
                        config.CHUNK_TARGET_TOKENS,
                        config.CHUNK_OVERLAP_TOKENS,
                    )
                else:
                    parts = [text]

                for part_index, part in enumerate(parts):
                    chunks.append(
                        Chunk(
                            chunk_id=(
                                f"{drug_id}_{leaflet_index}_{number}_{sub_index:02d}_"
                                f"{subsection['key']}_{group_index:02d}_{part_index:02d}"
                            ),
                            farmaco_id=farmaco_id,
                            drug_id=drug_id,
                            nome=str(meta.get("nome", "")),
                            principi_attivi=list(meta.get("principi_attivi", [])),
                            atc=str(meta.get("atc", "")),
                            tipo="FI",
                            foglio=foglio,
                            sezione_num=number,
                            sezione_key=section_key,
                            sezione_titolo=section["titolo"],
                            sottosezione_key=subsection["key"],
                            sottosezione_titolo=subsection["titolo"],
                            heading_path=f"{foglio} > {section['titolo']} > {subsection['titolo']}",
                            parent_id=parent_id,
                            blocco_id=blocco_id,
                            testo=part,
                            pagina=group[0].page,
                            source_url=str(meta.get("source_url", "")),
                            n_tokens=estimate_tokens(part),
                            contesto_prefisso=contesto_prefisso,
                        )
                    )
    return chunks


def section_rows(md_path: Path) -> list[dict]:
    """Estrae le sezioni H2 intere, per l'espansione small-to-big."""
    doc = parse_markdown(md_path.read_text(encoding="utf-8"))
    meta = doc["meta"]
    foglio = doc["foglio"] or meta.get("foglio", "")
    drug_id = str(meta.get("drug_id", ""))
    leaflet_index = md_path.stem
    farmaco_id = f"{drug_id}_{leaflet_index}"

    rows: list[dict] = []
    for section in doc["sections"]:
        testo = "\n\n".join(
            unit.text for subsection in section["subs"] for unit in subsection["units"]
        ).strip()
        if not testo:
            continue
        number = section["num"]
        rows.append(
            {
                "parent_id": f"{farmaco_id}_{number}",
                "farmaco_id": farmaco_id,
                "drug_id": drug_id,
                "foglio": foglio,
                "sezione_num": number,
                "sezione_key": SECTION_KEYS.get(number, f"sezione_{number}"),
                "sezione_titolo": section["titolo"],
                "testo": testo,
                "source_url": str(meta.get("source_url", "")),
            }
        )
    return rows


def document_rows(md_path: Path) -> list[dict]:
    """Blocchi H3/H2 mostrati nel pannello "documento originale".

    Il ``blocco_id`` è lo stesso assegnato ai chunk: una citazione del
    retrieval può quindi evidenziare il blocco giusto senza offset fragili.
    """
    md_text = md_path.read_text(encoding="utf-8")
    doc = parse_markdown(md_text)
    meta = doc["meta"]
    foglio = doc["foglio"] or meta.get("foglio", "")
    drug_id = str(meta.get("drug_id", ""))
    leaflet_index = md_path.stem
    farmaco_id = f"{drug_id}_{leaflet_index}"
    documento = f"Foglio illustrativo {foglio}".strip()

    rows: list[dict] = []
    for section in doc["sections"]:
        number = section["num"]
        section_key = SECTION_KEYS.get(number, f"sezione_{number}")
        for sub_index, subsection in enumerate(section["subs"]):
            testo = "\n\n".join(unit.text for unit in subsection["units"]).strip()
            if len(testo) < config.CHUNK_MIN_CHARS:
                continue
            rows.append(
                {
                    "blocco_id": f"{farmaco_id}_{number}_{sub_index:02d}",
                    "farmaco_id": farmaco_id,
                    "drug_id": drug_id,
                    "leaflet": leaflet_index,
                    "documento": documento,
                    "sezione": section["titolo"],
                    "sezione_num": number,
                    "sezione_key": section_key,
                    "paragrafo": subsection["titolo"],
                    "sottosezione_key": subsection["key"],
                    "testo": testo,
                    "pagina": subsection["units"][0].page if subsection["units"] else 1,
                }
            )
    return rows


def write_chunks(chunks: Iterable[Chunk], path: Path) -> int:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".part")
    count = 0
    with tmp.open("w", encoding="utf-8") as fh:
        for chunk in chunks:
            fh.write(json.dumps(asdict(chunk), ensure_ascii=False) + "\n")
            count += 1
    tmp.replace(path)
    return count
