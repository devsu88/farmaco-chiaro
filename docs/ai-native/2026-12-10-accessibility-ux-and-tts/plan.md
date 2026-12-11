# Plan: accessibilità WCAG AA/AAA per anziani, UX chat/citazioni, TTS e test frontend

Data: 2026-12-10. Branch: `fix/accessibility-ux-and-tts` (basato su `fix/runtime-security-and-search`).

## File coinvolti

### Artefatti SDLC
- `docs/ai-native/2026-12-10-accessibility-ux-and-tts/{intent.md,spec.md,plan.md}`

### Backend
- `backend/services/tts.py` — `prepara_testo_tts()`, allowlist `voce`, gestione sicura PCM dispari/vuoto, resampling anti-aliased `numpy`.
- `backend/tests/test_tts.py` — nuovi test su normalizzazione parlato, allowlist voce, PCM dispari, body vuoto e resampling.

### Frontend — Accessibilità, Hook, Layout & SSR
- `frontend/src/app/globals.css` — stili globali `data-fc-font` (`grande`/`molto-grande`), `data-fc-contrast="high"`, `prefers-reduced-motion` (incluso `.animate-spin`), `@page` print A4, `.fc-flash` rifinito.
- `frontend/src/hooks/usePreferenzeAccessibilita.ts` [NEW] — store reattivo `localStorage` (`useSyncExternalStore`) sincronizzato con `<html>`.
- `frontend/src/components/AccessibilitaBar.tsx` [NEW] — barra accessibilità globale (`A-`, `A+`, `Alto contrasto`).
- `frontend/src/hooks/useDialogFocusTrap.ts` [NEW] — focus trap condiviso con `:not([disabled])`, scroll lock e callback stabile.
- `frontend/src/lib/motion.ts` [NEW] — helper `scrollBehaviorPreferito()` rispettoso di `prefers-reduced-motion`.
- `frontend/src/lib/server-api.ts` [NEW] — fetch SSR verso `BACKEND_URL` per `generateMetadata`, dati iniziali e `404` reale.
- `frontend/src/app/layout.tsx` — skip-to-content link, inizializzazione preferenze accessibilità, metadata template.
- `frontend/src/app/not-found.tsx` [NEW] e `frontend/src/app/error.tsx` [NEW] — pagine 404/errore in italiano.

### Frontend — Componenti e Pagine
- `frontend/src/hooks/useTTS.ts` — `AbortController`, guardia `runId`, chunking sicuro, prefetch + cache `Blob`.
- `frontend/src/components/HighlightSpan.tsx` — matching tollerante a whitespace/newline.
- `frontend/src/components/OriginalDocument.tsx` — barra `"Fonte citata"` sticky in alto, heading `<h2>`, scroll ridotto rispettato.
- `frontend/src/components/SearchBar.tsx` — ARIA combobox completo da tastiera, `maxLength={200}`, `text-base`, `onSelect(id, nome)`.
- `frontend/src/components/Toast.tsx` — 6 s + pulsante `"Chiudi"` accessibile.
- `frontend/src/components/ChatPanel.tsx` — stato preservato, `AbortController`, `text-base`, rimozione UUID basso contrasto, contrasto/target migliorati.
- `frontend/src/components/ScenarioWizard.tsx` — `useDialogFocusTrap`, bottone `"Ferma"` TTS, `bg-green-700`, cache lista scenari, guardie race su chiusura.
- `frontend/src/components/PiuMenu.tsx` — disabilitazione `"Rigenera"` durante `semplificando`.
- `frontend/src/components/EasyText.tsx` — rimozione scroll trap `max-h-[60vh]` e miglioramento leggibilità/contrasto.
- `frontend/src/lib/farmaci-comuni.ts` — aggiornamento `TOTALE_FARMACI` a `621` coerente con `index_meta.json`.
- `frontend/src/app/page.tsx` — barra accessibilità, copy accurato, griglia responsive, target `>=44px`, `<Link>`, eliminata fetch duplicata.
- `frontend/src/app/farmaco/[id]/page.tsx` & `ClientPage.tsx` — SSR + `generateMetadata` + `notFound()`, vista desktop affiancata (F6), `"Cosa faccio se…?"` e `"Chat"` in primo piano, chat persistente + chiusura su citazione mobile, bottone `"Ferma"` header, `useSearchParams`, reset completo su cambio farmaco.
- `frontend/src/app/farmaco/[id]/guida/page.tsx` & `GuidedMode.tsx` — SSR + `generateMetadata` + `notFound()`, fix completo Alto Contrasto, sync preferenze globali, `"Ferma"` sul Riepilogo, target `>=44px`.
- `frontend/src/app/scheda/[id]/page.tsx` & `ShareCard.tsx` — SSR + `generateMetadata` + `notFound()`, QR SVG, `"Copia link"`, `bg-green-700`, print A4 + elenco sezioni citate.
- `frontend/src/lib/api.ts` — fix spread `...init` prima di `headers` + supporto `AbortSignal`.

### Frontend — Test Automation
- `frontend/package.json`, `frontend/vitest.config.ts` [NEW], `frontend/src/test/setup.ts` [NEW], `Makefile`.
- `frontend/src/lib/backend.test.ts` [NEW], `frontend/src/hooks/useTTS.test.ts` [NEW], `frontend/src/components/__tests__/components.test.tsx` [NEW].

## Ordine di esecuzione

1. Artefatti SDLC + Backend TTS (`services/tts.py`, `tests/test_tts.py`).
2. Accessibilità globale (`globals.css`, `usePreferenzeAccessibilita.ts`, `AccessibilitaBar.tsx`, `useDialogFocusTrap.ts`, `motion.ts`, `layout.tsx`, `GuidedMode.tsx`).
3. `useTTS.ts`, `api.ts`, `HighlightSpan.tsx`, `OriginalDocument.tsx`, `SearchBar.tsx`, `Toast.tsx`, `ChatPanel.tsx`, `ScenarioWizard.tsx`, `PiuMenu.tsx`, `page.tsx`, `ClientPage.tsx`.
4. `ShareCard.tsx`, `server-api.ts`, SSR `page.tsx` + `generateMetadata`, `not-found.tsx`, `error.tsx`.
5. Installazione devDeps Vitest + RTL, test frontend, `Makefile`, verifica completa `make check` + Playwright desktop & mobile.
