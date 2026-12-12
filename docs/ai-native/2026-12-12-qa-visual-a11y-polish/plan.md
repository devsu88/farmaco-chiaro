# Plan — QA Wave 4

## Passi
1. **Utility & Styling**:
   - Aggiungere parser tabellare non distruttivo in `frontend/src/lib/format.ts` (`analizzaContenutoDocumento`).
   - Aggiornare `frontend/src/app/globals.css` (Alto Contrasto per tabelle, skeleton `.fc-skeleton`, placeholder, `button:disabled`, `.bg-slate-100`/`.bg-slate-200`) e `frontend/src/components/Skeleton.tsx`.
   - Aggiungere `ripristinaRicercheRecenti` in `frontend/src/lib/ricerche-recenti.ts`.
2. **Componenti & Route**:
   - `frontend/src/components/OriginalDocument.tsx`: rimuovere doppio scroll (`max-h-[70vh] overflow-y-auto`), rendere tabelle HTML accessibili con `<HighlightSpan>`, sticky header sotto `--fc-header-h`.
   - `frontend/src/components/PageLoader.tsx` [NEW] + `loading.tsx` su `farmaco/[id]`, `farmaco/[id]/guida`, `scheda/[id]`, `interazioni` + `<Suspense>` in `farmaco/[id]/page.tsx` e `interazioni/page.tsx`.
   - `frontend/src/components/AccessibilitaBar.tsx`: indicatore livello testo (`100% / 112% / 125%`) + contrasto disabled migliorato.
   - `frontend/src/app/farmaco/[id]/guida/GuidedMode.tsx`: usare `<AccessibilitaBar />`, barra progresso centrata `max-w-5xl`, contrasto disabled.
   - `frontend/src/app/farmaco/[id]/ClientPage.tsx` + `PiuMenu.tsx`: header bilanciato senza `ml-auto` isolato, pulsante `"Altro"` leggibile, contrasto disabled.
   - `frontend/src/components/SearchBar.tsx`, `ChatPanel.tsx`: `placeholder:text-slate-600`.
   - `frontend/src/app/page.tsx`: stato undo con bottone `"Annulla"` dopo `"Cancella ricerche recenti"`.
3. **Test & Verifiche**:
   - Estendere `frontend/src/components/__tests__/components.test.tsx` con test dedicati per Wave 4 (tabelle HTML in `OriginalDocument`, `AccessibilitaBar` con livello `100% -> 112% -> 125%`, `GuidedMode` con `AccessibilitaBar` e progress bar centrata, undo ricerche recenti in `Home`).
   - Eseguire `make check` e verifica live Playwright (desktop + mobile + Alto Contrasto + testo 125%).
