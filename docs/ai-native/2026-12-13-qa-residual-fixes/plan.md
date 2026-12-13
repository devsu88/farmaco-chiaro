# Plan — Fix residue QA (`FC-01` – `FC-09`, `V-01` – `V-03`)

1. **FC-01**: aggiornare `backend/services/simplify.py` (dosi condizionali `ml/min` distinte e abbinate, equivalenza `al giorno` ↔ `24 ore`, controllo cache), `backend/app/routes/simplify.py`, `backend/services/cache.py` (`etr-v7-conditional-doses`), `frontend/src/lib/versioni-generate.ts` (`fc-versione-payload-v7:`).
2. **FC-02**: aggiornare `frontend/src/app/globals.css`.
3. **FC-03 & FC-04**: aggiornare `frontend/src/lib/api.ts`, `frontend/src/lib/backend.ts`, `backend/graph/chat_graph.py`, `frontend/src/lib/versioni-generate.ts`, `frontend/src/components/ChatPanel.tsx`.
4. **FC-05**: aggiornare `frontend/src/lib/format.ts`, `frontend/src/components/OriginalDocument.tsx` (`colgroup`, `lg:table-fixed`, wrapping, hint solo mobile), `frontend/src/app/farmaco/[id]/ClientPage.tsx` (griglia `11fr/13fr` e `print:hidden` su toast).
5. **FC-06, FC-09 & V-01**: aggiornare `frontend/src/lib/versioni-generate.ts`, `frontend/src/app/farmaco/[id]/ClientPage.tsx`, `frontend/src/components/OriginalDocument.tsx`.
6. **FC-07**: aggiornare `backend/services/scenari.py`, `backend/services/interazioni.py`, `frontend/src/lib/format.ts`, `frontend/src/app/interazioni/InterazioniClient.tsx`.
7. **FC-08**: aggiornare `frontend/src/app/farmaco/[id]/guida/GuidedMode.tsx`.
8. **Test & Verifiche**: aggiornare/estendere `backend/tests/test_simplify_service.py`, `backend/tests/test_interazioni.py`, `frontend/src/lib/backend.test.ts`, `frontend/src/components/__tests__/components.test.tsx`; eseguire `make check`, prova live LLM per FC-01 e verifica Playwright completa (desktop, mobile ~390px, alto contrasto, 125%, tastiera, stampa/PDF, audit ARIA).
9. **FC-10**: aggiornare `frontend/src/app/globals.css` con token e regole `@media screen` per l'alto contrasto su `*:not(mark)`, `.bg-blue-50\/70`, `blockquote`, `code`, opzioni `[role="listbox"] [role="option"]`, hover, focus-visible e stati disabilitati; aggiungere test in `components.test.tsx`.
