"""Test di regressione per validatore coerenza manifest e parser markdown AIFA."""
from __future__ import annotations

from aifa_rag.manifest import validate_leaflet_coherence
from aifa_rag.markdown import (
    LeafletText,
    _clean_line,
    _render_table,
    render_blocks,
    render_markdown,
    split_sections,
)


def test_validate_leaflet_coherence_accetta_farmaco_coerente():
    ok, motivo = validate_leaflet_coherence(
        {"nome": "TACHIPIRINA", "principi_attivi": ["PARACETAMOLO"]},
        "TACHIPIRINA 1000 mg compresse",
        "Il principio attivo è paracetamolo, indicato contro dolore e febbre.",
    )
    assert ok is True
    assert motivo == ""


def test_validate_leaflet_coherence_intercetta_clasteon_dibase_ed_ezetimibe():
    ok_clasteon, motivo_clasteon = validate_leaflet_coherence(
        {
            "nome": "CLASTEON",
            "principi_attivi": ["DISODIO CLODRONATO", "LIDOCAINA CLORIDRATO"],
        },
        "DIBASE 1.000 U.I. capsule rigide",
        "Non prenda DIBASE se è allergico al colecalciferolo (vitamina D3).",
    )
    assert ok_clasteon is False
    assert "CLASTEON" in motivo_clasteon

    ok_eze, motivo_eze = validate_leaflet_coherence(
        {"nome": "EZETIMIBE ACCORD", "principi_attivi": ["EZETIMIBE"]},
        "Fluconazolo Accord 50 mg capsule rigide",
        "Il principio attivo è il fluconazolo usato per infezioni da funghi.",
    )
    assert ok_eze is False
    assert "EZETIMIBE" in motivo_eze


def test_split_sections_supporta_spazi_multipli_ed_esclude_toc():
    testo = (
        "Contenuto di questo foglio:\n"
        "1. Che cos'è TestFarmaco e a cosa serve\n"
        "2. Cosa deve sapere prima di prendere TestFarmaco\n"
        "\n"
        "1   Che cos'è TestFarmaco e a cosa serve\n"
        "TestFarmaco contiene principio attivo X ed è usato per il dolore.\n"
        "1 compressa al mattino non è un titolo di sezione.\n"
        "\n"
        "2   Cosa deve sapere prima di prendere TestFarmaco\n"
        "Non prenda TestFarmaco se è allergico.\n"
    )
    toc = {
        1: "Che cos'è TestFarmaco e a cosa serve",
        2: "Cosa deve sapere prima di prendere TestFarmaco",
    }
    sections = split_sections(testo, toc)
    assert 1 in sections and 2 in sections
    assert "usato per il dolore" in sections[1]
    assert "1 compressa al mattino" in sections[1]
    assert "allergico" in sections[2]


def test_leaflet_body_emette_page_marker_prima_del_testo():
    leaflet = LeafletText(
        titolo="TEST 500 mg",
        forme=["TEST 500 mg"],
        pages=[
            "1. Che cos'è TEST\nTesto della prima pagina.",
            "2. Cosa deve sapere\nTesto della seconda pagina.",
        ],
        page_numbers=[1, 2],
    )
    md = render_markdown(leaflet, {"drug_id": "999999", "nome": "TEST"})
    idx_p1 = md.index("<!-- page: 1 -->")
    idx_t1 = md.index("Testo della prima pagina.")
    idx_p2 = md.index("<!-- page: 2 -->")
    idx_t2 = md.index("Testo della seconda pagina.")
    assert idx_p1 < idx_t1 < idx_p2 < idx_t2


def test_clean_line_preserva_parole_brevi_e_scarta_watermark():
    for parola in ("non", "ore", "mg", "ml", "con", "per"):
        assert _clean_line(parola) == parola
    assert _clean_line("aco") is None
    assert _clean_line("pag") is None


def test_render_table_irregolare_non_emette_commenti_o_fence():
    righe = [
        "Età   Peso   Dose",
        "Adulti   1 compressa",
    ]
    out = _render_table(righe)
    joined = "\n".join(out)
    assert "<!-- table: uncertain -->" not in joined
    assert "```" not in joined
    assert "Adulti — 1 compressa" in joined


def test_render_blocks_preserva_continuazione_bullet_con_maiuscola():
    raw = (
        "- non assumere in combinazione con\n"
        "  Tachipirina o FANS senza parere medico.\n"
        "- altro punto elenco.\n"
    )
    blocks = render_blocks(raw)
    assert any("combinazione con Tachipirina o FANS" in line for line in blocks)
