# Plan — QA Wave 3

## Passi
1. **Test TDD**:
   - `backend/tests/test_chat_stream.py` (o `test_chat.py`): dedupe per `blocco_id` in `_finalizza_risposta_generata`.
   - `frontend/src/hooks/useTTS.test.ts`: test per `pause()`, `resume()`, `setRate()`, `progress`.
   - `frontend/src/components/__tests__/components.test.tsx`: test per `ChatPanel` (`Interrompi` mostra `"Risposta interrotta"`, contatore caratteri, titolo fonte senza duplicazione `sezione === paragrafo`), `InterazioniClient` (CTA dinamica su 1 farmaco, `?farmaco=xyz` avviso, `principio_attivo` immediato, reset avviso alla digitazione), `ShareCard` (`X passaggi da Y sezioni`, testo ricomposto), `PiuMenu` (zero duplicati).
2. **Implementazione**:
   - `frontend/src/lib/format.ts` (`formattaTitoloFonte`, `formattaTestoLeggibile`).
   - `backend/graph/chat_graph.py` (dedupe `fonti` per `blocco_id`).
   - `frontend/src/lib/versioni-generate.ts` + `ClientPage.tsx` (cache `sessionStorage` + stato navigazione + rimozione audio duplicato in header).
   - `frontend/src/app/interazioni/InterazioniClient.tsx` (persistenza sincrona `?farmaci=` via `window.history.replaceState` + `sessionStorage` fuori dagli state updater, loading preload, invalid param warning + pulizia URL, CTA dinamica + contrasto, `onQueryChange` + `onSelectItem`).
   - `frontend/src/components/ChatPanel.tsx` (`Interrompi`, contatore 1000 char, `formattaTitoloFonte`).
   - `frontend/src/hooks/useTTS.ts` + `AudioControls` (`role="progressbar"`, pausa/ripresa, velocità `0.85x/1x/1.15x`) / superfici TTS + `PiuMenu.tsx`.
   - `frontend/src/app/scheda/[id]/ShareCard.tsx` + `SiteFooter.tsx` + `/privacy`, `/termini`, `/contatti`.
3. **Verifiche**: `make check` + Playwright live su tutte le nuove route e i flussi modificati.
