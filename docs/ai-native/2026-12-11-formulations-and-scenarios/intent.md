# Intent — Disambiguazione Formulazioni (F2) & 4 Nuovi Scenari di Sicurezza (F4)

## Problema
1. **Errore di formulazione (F2)**: nel catalogo AIFA indicizzato (`610` foglietti, `452` `drug_id`), **85 medicinali (`243` foglietti, 40% del catalogo)** hanno più formulazioni sotto lo stesso nome commerciale (es. *Tachipirina* ha 12 foglietti tra `1000 mg compresse`, `500 mg compresse`, `Bambini 250 mg supposte`, `120 mg/5 ml sciroppo`, `gocce orali`; *Moment* ne ha 7; *Efferalgan* 6; *Augmentin* 5). Un anziano o caregiver che apre il primo risultato rischia di leggere posologia o controindicazioni di una forma/forza diversa da quella sulla scatola che ha in mano, senza un modo immediato per accorgersene e passare alla formulazione corretta.
2. **Scenari "Cosa faccio se…?" limitati a 4 casi (F4)**: oggi il wizard copre solo dose dimenticata, dose doppia, reazione avversa e alcol, lasciando scoperte le 4 domande ad altissima frequenza presenti nella quasi totalità dei foglietti AIFA:
   - *Gravidanza e allattamento* (sottosezioni `gravidanza`/`allattamento` presenti su 565+/610 foglietti),
   - *Posso guidare o usare macchinari?* (`guida` su 566/610),
   - *Bambini e anziani* (`bambini` su 290/610 + posologia/avvertenze),
   - *Come conservarlo e scadenza* (sezione `conservazione` su 609/610).

## Obiettivo
- **F2 (Disambiguazione formulazioni)**:
  - Esporre lato backend le formulazioni sorelle (stesso `drug_id`) con un'etichetta chiara che preserva sempre dosaggio e forma farmaceutica (es. `1000 mg compresse`, `500 mg compresse`, `Bambini 250 mg supposte`) e il conteggio `n_formulazioni` nei risultati di ricerca.
  - Mostrare nella pagina `/farmaco/[id]` un selettore accessibile (*"Stai leggendo la formulazione giusta?"*) visibile ogni volta che il medicinale ha `> 1` formulazione, con link diretti alle altre formulazioni e badge informativo nei risultati di `SearchBar`.
- **F4 (4 nuovi scenari)**:
  - Estendere `backend/data/scenari.json` e `backend/services/scenari.py` (supporto a `sezioni` e `sezioni_escluse`) con i 4 nuovi scenari (`gravidanza_allattamento`, `guida_macchinari`, `bambini_anziani`, `conservazione_scadenza`), conformi a tutte le regole di `.opencode/skills/medical-content-safety/SKILL.md`.
  - Aggiungere icone SVG dedicate in `Icone.tsx` e migliorare l'usabilità del modal `ScenarioWizard` per 8 scenari su desktop e mobile.

## Non obiettivi
- Nessuna modifica agli artefatti generati `backend/data/rag/*` né all'indice Qdrant.
- Controllo interazioni multi-farmaco (F1) e streaming SSE della chat (F5) restano nei branch dedicati successivi (`feat/interaction-checker`, `feat/chat-streaming`).
