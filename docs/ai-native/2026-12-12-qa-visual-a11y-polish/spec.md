# Spec — QA Wave 4

## Requisiti funzionali e di accessibilità

1. **OriginalDocument (`frontend/src/components/OriginalDocument.tsx`, `frontend/src/lib/format.ts`)**:
   - Nessun doppio scroll interno: rimosso `max-h-[70vh] overflow-y-auto`; la testata interna `"FOGLIO ILLUSTRATIVO …"` + banner `"Fonte citata"` resta sticky subito sotto l'header di pagina (`top-[var(--fc-header-h,152px)]`).
   - Il salto `"Vai alla fonte"` scorre l'intera pagina con offset pari a `header + testata interna + margine`, mantenendo visibile l'eventuale `<h2>` di sezione.
   - Parser non distruttivo (`dividiBlocchiDocumento` / rendering tabellare) che trasforma:
     - tabelle Markdown pipe (`| col1 | col2 |` + separatore `| --- |`) in `<div className="my-2 overflow-x-auto"><table><thead>/<tbody>` con `<th scope="col">` e `<td>`;
     - righe tabellari ` — ` (≥ 2 separatori `" — "` per riga) in `<table>` leggibili con celle bordate;
     - righe tabellari pediatriche/posologiche separate da spazi larghi (`≥ 5` spazi con colonne peso/età/dose) in righe strutturate senza collassare le colonne.
   - Zero alterazioni di dosi, unità o testo sorgente; piena compatibilità con `<HighlightSpan>` sulle fonti citate e con la modalità Alto Contrasto.

2. **Header scheda farmaco (`ClientPage.tsx`, `PiuMenu.tsx`)**:
   - Rimozione di `ml-auto` isolato sul pulsante `"…"`: azioni raggruppate in modo coerente con separatore sottile ed etichetta visibile `"Altro"` su desktop (mantenendo `aria-label="Altre funzioni"`).
   - Menu dropdown posizionato senza overflow né su desktop né su mobile.

3. **Skeleton e stati di caricamento (`PageLoader.tsx`, `Skeleton.tsx`, `loading.tsx`, `farmaco/[id]/page.tsx`, `interazioni/page.tsx`)**:
   - Componente `PageLoader` con varianti (`farmaco`, `interazioni`, `guida`, `scheda`) composto da skeleton strutturati, spinner e testo `role="status"` accessibile.
   - File `loading.tsx` sulle route dinamiche principali e `<Suspense fallback={<PageLoader ... />}>` su `farmaco/[id]` e `interazioni`.
   - Styling Alto Contrasto dedicato in `globals.css` per `.fc-skeleton`, `table/th/td`, `input::placeholder` e `button:disabled`.

4. **Controlli di leggibilità & barra progresso (`AccessibilitaBar.tsx`, `GuidedMode.tsx`)**:
   - `AccessibilitaBar` mostra il livello corrente (`100%`, `112%`, `125%`) accanto a `A-` / `A+` (con `aria-live="polite"` discreto e contrasto WCAG su pulsanti disabilitati).
   - `GuidedMode` usa `<AccessibilitaBar />` al posto del pulsante binario `"Testo grande"`, offrendo gli stessi 3 livelli di testo + Alto Contrasto del resto del sito.
   - La barra di progresso di `GuidedMode` è allineata al contenitore centrato `max-w-5xl mx-auto px-4` invece che full-bleed.

5. **Contrasto e undo ricerche recenti (`SearchBar.tsx`, `ChatPanel.tsx`, `globals.css`, `ricerche-recenti.ts`, `page.tsx`)**:
   - Placeholder con `placeholder:text-slate-600` (`> 7:1` su bianco) e regola dedicata in Alto Contrasto.
   - Pulsanti disabilitati leggibili senza `opacity-40` sbiadita.
   - `ripristinaRicercheRecenti()` in `ricerche-recenti.ts` e barra di stato `"Ricerche recenti rimosse."` con bottone `"Annulla"` (`>= 44px`) in `page.tsx`.
