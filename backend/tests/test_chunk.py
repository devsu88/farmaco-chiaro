from pathlib import Path

from aifa_rag.chunk import (
    build_chunks,
    document_rows,
    iter_units,
    merge_units,
    merge_units_with_context,
    parse_markdown,
    recursive_split,
)

FIX = Path(__file__).parent / "fixtures" / "sample.md"


def test_short_subsections_are_not_merged_across_keys():
    chunks = build_chunks(FIX)
    non_prenda = [c for c in chunks if c.sottosezione_key == "non_prenda"]
    avvertenze = [c for c in chunks if c.sottosezione_key == "avvertenze"]
    assert non_prenda and avvertenze
    assert all("Avvertenze e precauzioni" not in c.testo for c in non_prenda)


def test_merge_same_subsection_up_to_target():
    units = iter_units("Paragrafo uno. " * 50 + "\n\n" + "Paragrafo due. " * 50)
    groups = merge_units(units, max_tokens=600)
    assert len(groups) >= 1
    assert all(sum(len(u.text) for u in g) // 4 <= 600 for g in groups)


def test_oversized_section_is_split_with_overlap():
    text = "Frase di prova. " * 400
    parts = recursive_split(text, max_tokens=600, overlap=80)
    assert len(parts) > 1
    assert all(len(p) // 4 <= 800 for p in parts)


def test_bullets_are_atomic():
    chunks = build_chunks(FIX)
    for chunk in chunks:
        for line in chunk.testo.splitlines():
            if line.startswith("- "):
                assert len(line) > 2


def test_chunk_metadata_and_parent():
    chunks = build_chunks(FIX)
    assert all(c.parent_id for c in chunks)
    assert all(c.heading_path.count(">") == 2 for c in chunks)
    assert all(c.pagina >= 1 for c in chunks)
    assert all(c.farmaco_id == "012745_sample" for c in chunks)
    assert all(c.blocco_id.startswith("012745_sample_") for c in chunks)
    assert all(c.parent_id.startswith("012745_sample_") for c in chunks)


def test_blocco_ids_match_document_blocks():
    chunks = build_chunks(FIX)
    document = document_rows(FIX)
    blocchi = {row["blocco_id"] for row in document}
    assert {chunk.blocco_id for chunk in chunks} <= blocchi


def test_chunk_text_is_inside_its_document_block():
    chunks = build_chunks(FIX)
    document = {row["blocco_id"]: row["testo"] for row in document_rows(FIX)}
    for chunk in chunks:
        assert chunk.testo in document[chunk.blocco_id]


def test_min_chars_filtered(tmp_path):
    chunks = build_chunks(FIX)
    assert all(len(c.testo.strip()) >= 20 for c in chunks)

    md = tmp_path / "01.md"
    md.write_text(
        "---\ndrug_id: \"099999\"\nnome: \"TEST\"\n---\n\n"
        "# TEST\n\n"
        "## 5. Come conservare\n\n"
        "### Breve\n\n"
        "Non conservare sopra 25°C.\n\n"
        "### Vuoto\n\n"
        "N/D.\n",
        encoding="utf-8",
    )
    out = build_chunks(md)
    assert any("Non conservare sopra 25°C." in c.testo for c in out)
    assert not any(c.testo.strip() == "N/D." for c in out)


def test_warning_lead_in_stays_with_bullets_and_propagates_context():
    text = (
        "Introduzione generale lunga. " * 25
        + "\n\n"
        + "Non prenda questo medicinale se:\n\n"
        + "\n".join(
            f"- condizione clinica numero {i} con descrizione dettagliata del rischio."
            for i in range(1, 15)
        )
    )
    units = iter_units(text)
    groups = merge_units_with_context(units, max_tokens=160, default_context="Avvertenze")
    assert len(groups) >= 2
    # Nessun gruppo precedente deve chiudersi con il lead-in staccato dai bullet.
    for group, _ in groups[:-1]:
        assert not group[-1].text.rstrip().endswith(":")
    # I chunk di continuazione che iniziano con bullet ricevono contesto_prefisso.
    for idx, (group, ctx) in enumerate(groups):
        if idx > 0 and group[0].kind == "bullet":
            assert ctx == "Non prenda questo medicinale se:"


def test_parse_markdown_strips_legacy_table_fences_and_keeps_preamble():
    md = (
        "---\ndrug_id: \"010101\"\nnome: \"DEMO\"\n---\n\n"
        "# DEMO 500 mg\n\n"
        "Legga attentamente questo foglio prima di prendere il medicinale.\n\n"
        "## 3. Come prendere\n\n"
        "<!-- table: uncertain -->\n"
        "```text\n"
        "Adulti   1000 mg\n"
        "Bambini   500 mg\n"
        "```\n"
    )
    doc = parse_markdown(md)
    nums = [s["num"] for s in doc["sections"]]
    assert 0 in nums and 3 in nums
    sec3_text = "\n".join(
        u.text for s in doc["sections"] if s["num"] == 3 for sub in s["subs"] for u in sub["units"]
    )
    assert "<!-- table: uncertain -->" not in sec3_text
    assert "```" not in sec3_text
    assert "Adulti — 1000 mg" in sec3_text


def test_recursive_split_respects_word_and_number_boundaries():
    text = " ".join(f"Dose {i}: assumere 1000 mg oppure 0.5 ml ogni 6 ore." for i in range(60))
    parts = recursive_split(text, max_tokens=120, overlap=25)
    assert len(parts) > 2
    for part in parts:
        # Nessun chunk deve iniziare con una cifra o parola troncata ("00 mg", ".5 ml").
        assert not part.startswith(("00 mg", "0 mg", ".5 ml", "5 ml"))


def test_chunk_ids_are_unique_when_subsections_repeat(tmp_path):
    md = tmp_path / "01.md"
    md.write_text(
        "---\ndrug_id: \"004763\"\nnome: \"ASPIRINA\"\n---\n\n"
        "# ASPIRINA 500 mg\n\n"
        "## 2. Cosa deve sapere prima di prendere Aspirina\n\n"
        "### Gravidanza – ultimo trimestre\n\n"
        "Non prenda Aspirina negli ultimi tre mesi di gravidanza.\n\n"
        "### Gravidanza - primo e secondo trimestre\n\n"
        "Non dovrebbe assumere Aspirina nei primi sei mesi di gravidanza.\n",
        encoding="utf-8",
    )
    chunks = build_chunks(md)
    ids = [c.chunk_id for c in chunks]
    assert len(ids) == len(set(ids))
    assert {c.sottosezione_key for c in chunks} == {"gravidanza"}
