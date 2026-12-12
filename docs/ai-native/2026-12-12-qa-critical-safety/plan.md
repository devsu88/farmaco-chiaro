# Plan — QA Wave 1: Sicurezza medica

## Passi
1. **Test TDD rossi (prima delle modifiche di produzione)**:
   - `backend/tests/test_citazioni.py`: test per lead-in `:` con elenco di emergenza (Tachipirina 500), elenco multi-voce controindicazioni con `;`, lead-in orfano in coda rimosso.
   - `backend/tests/test_guida.py`: test su Tachipirina 500/1000, Moment, Aspirina, Plasil che verifica: (a) nessun testo termina con `:` o `;`, (b) `quando_medico` su Tachipirina 500 include i sintomi allergici gravi (`orticaria`, `angioedema`, `shock anafilattico`), (c) `cosa_non_fare` su Tachipirina 500 include le avvertenze principali oltre all'allergia e su Moment/Aspirina/Plasil include le controindicazioni complete, (d) nessuna voce di `riepilogo` termina con `:` o `…`.
   - `backend/tests/test_scheda.py`: test su Tachipirina 500 che verifica `cosa_non_fare` non limitata alla sola allergia e `quando_medico` completa dei sintomi.
   - `backend/tests/test_simplify_service.py` & `backend/tests/test_safety_contract.py`: test per numeri in lettere (`"quattro ore"` ↔ `"4 ore"`), `g ↔ mg`, passaggio di `nome_farmaco` nel prompt/cache e nuove clausole di `ETR_SYSTEM_PROMPT`.
   - `frontend/src/components/__tests__/components.test.tsx`: test che verifica che `EasyText` non esponga mai `noteVerifica` tecnica nel DOM pur mostrando il banner paziente quando `dosaggiPreservati={false}`.
2. **Implementazione backend**:
   - `backend/services/citazioni.py`: estensione list-aware (`_estendi_elenco_sicuro`, `preserva_elenchi`, rimozione boilerplate iniziale e lead-in orfani in coda).
   - `backend/services/guida.py`: budget sicurezza dedicato (`MAX_CARATTERI_SICUREZZA`), deprioritizzazione blocco `segnalazione`, arricchimento citato di `cosa_non_fare` breve da `avvertenze`, `_frase_riepilogo` senza troncamenti `:`/`…`.
   - `backend/services/scheda.py`: composizione di tutti i `testi` della schermata (`_testi_schermata`) e propagazione flag di eventuale troncamento.
   - `backend/services/simplify.py`, `backend/app/routes/simplify.py`, `backend/services/cache.py`: `verifica_dosaggi` con numeri in lettere + `g/mg`, `nome_farmaco` nel prompt e chiave cache, `ETR_SYSTEM_PROMPT` aggiornato, bump `SIMPLIFY_PROMPT_VERSION = "etr-v4-safety"`.
3. **Implementazione frontend**:
   - `frontend/src/components/EasyText.tsx` & `frontend/src/app/farmaco/[id]/ClientPage.tsx`: rimozione resa di `noteVerifica` in UI; banner paziente chiaro e statico su `dosaggiPreservati === false`.
   - `frontend/src/app/farmaco/[id]/guida/GuidedMode.tsx` & `frontend/src/app/scheda/[id]/ShareCard.tsx`: eventuale avviso esplicito se `troncato === true`.
4. **Verifiche**:
   - Scansione deterministica su tutti i 610 farmaci del catalogo (`0` schermate con `:` finale, `0` riepiloghi con `:` o `…`).
   - `make test`, `make check` (`pytest`, `vitest`, `eslint`, `ruff`, `next build`, `check_ai_native.py`).
   - Verifica live con Playwright (Chrome headless) su Tachipirina 500 (`/farmaco/012745_03/guida` e `/scheda/012745_03`) e Tachipirina 1000 (`/farmaco/012745_01`) con controllo DOM/screenshot e 0 errori console.
