# Intent: integrità dataset AIFA, warning-preserving chunking, qualità citazioni/guida e alias swap Qdrant

Data: 2026-12-11. Autore: team di manutenzione Farmaco Chiaro.

## Problema

L'audit sistematico dello snapshot runtime (`backend/data/rag/`, 621 foglietti, 12.947 chunk) e della pipeline `backend/aifa_rag/` + servizi di estrazione ha rilevato difetti strutturali che impattano direttamente la sicurezza medica e la qualità delle citazioni:

1. **11 foglietti nel dataset live hanno principio attivo e denominazione sbagliati** (`026372_01`–`10` **DIBASE / vitamina D3** etichettati come `CLASTEON / DISODIO CLODRONATO, LIDOCAINA`; `045314_01` **Fluconazolo** etichettato come `EZETIMIBE ACCORD / EZETIMIBE`), perché la pipeline non valida la coerenza tra manifest AIFA e testo del PDF/Markdown estratto.
2. **Avvertenze spezzate dal loro contesto (violazione Regola #9 `SKILL.md`)**: 61 confini di chunk troncano una frase introduttiva terminante con `:` prima dei relativi bullet, e 546 chunk di continuazione iniziano con bullet orfani (`- `) privi di intestazione/lead-in; inoltre `recursive_split` esegue overlap/split per caratteri grezzi rischiando di troncare parole o numeri (`1000 mg` → `00 mg`) e `CHUNK_MIN_CHARS=40` scarta brevi avvertenze o istruzioni di conservazione.
3. **Artefatti sporchi da `markdown.py`**: 25 blocchi in `documento.jsonl` e 34 chunk in `chunks.jsonl` espongono letteralmente `<!-- table: uncertain -->` e code fence ```` ```text ```` agli utenti finali; `markdown.py` presenta inoltre bug su `SECTION_LINE`, area indice TOC nei candidati body, off-by-one su `<!-- page: N -->`, continuazioni di bullet con iniziale maiuscola e scarto di parole brevi legittime (`non`, `ore`, `mg`, `ml`).
4. **Estrazione citazioni, guida e scheda**:
   - `citazioni.py`: scarta frasi `< 25` caratteri (perdendo dosi brevi), scarta in `finestra_dose` posologie che contengono `"non superare"` nella stessa frase, in `estrai_estratto` esaurisce il budget all'indietro tagliando le istruzioni successive, non preserva il casing originale in `valida_fonte` e ricompila regex a ogni chiamata.
   - `guida.py`: riusa lo stesso `blocco_id` su schermate diverse in 48/621 farmaci, ricompila regex e mantiene `_scegli_deterministica` come codice ridondante.
   - `scheda.py`: esegue le ricerche sequenzialmente, non deduplica le fonti e può andare in errore su `testi=[]`.
5. **Re-indexing Qdrant distruttivo & evaluation disallineata**:
   - `aifa_rag/index.py` chiama `delete_collection()` prima di ricaricare i vettori (downtime in produzione) e indicizza la cache embedding solo su `chunk_id` senza hash del contenuto.
   - `backend/eval/qa.jsonl` contiene quesiti impossibili o su farmaci corrotti (`Augmentin` posologia con `must_contain: ["amoxicillina"]` 0/18 chunk, `Clasteon 026372` quarantenato), e `evaluate.py` non permette di valutare il retrieval runtime (`services/retrieval.py`).

## Obiettivo

Eliminare tutti i foglietti corrotti tramite validatore deterministico di coerenza manifest↔foglietto, rendere il chunking preservante delle avvertenze (`SKILL.md` #9) rigenerando gli artefatti con `make dataset`, pulire `markdown.py` / `citazioni.py` / `guida.py` / `scheda.py`, introdurre re-indexing Qdrant zero-downtime via alias swap atomico e allineare `eval/qa.jsonl` + `evaluate.py`.

## Non-obiettivi

- Nessun download live dai server AIFA in questa fase (si rigenera dai 722 Markdown locali già presenti).
- Nessuna modifica diretta a mano su `backend/data/rag/*.jsonl` o `farmaci.json` (solo `make dataset`).
- Nessun `make index` automatico su Qdrant Cloud né deploy `vercel --prod` senza separata autorizzazione.
