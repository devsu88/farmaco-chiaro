# Intent: accessibilità WCAG AA/AAA per anziani, UX chat/citazioni, TTS e test frontend (P1 + F3 + F6)

Autore: maintainer del progetto con supporto agente. Data: 2026-12-10. Stato: **approvato dall'utente il 2026-12-10** (Fase 3 / PR 3 della roadmap incrementale).

## Problema

Gli utenti principali di Farmaco Chiaro sono anziani, caregiver e persone con bassa alfabetizzazione sanitaria o digitale. L'audit ha individuato ostacoli critici su accessibilità, usabilità, TTS e copertura test del frontend:

1. **Modalità Alto Contrasto inutilizzabile in `GuidedMode.tsx`**: su sfondo nero i controlli essenziali hanno contrasto fallito (`Torna al foglio` 2,2:1, progressbar 1,15:1, `Indietro` 2,6:1 e 1,1:1 su hover, errori TTS 4,0:1). Inoltre i controlli `Testo grande` / `Alto contrasto` vivono solo dentro la guida e non persistono nel resto dell'app.
2. **Tipografia e target tattili inadeguati per anziani**: font `10px` su azioni primarie, disclaimer e perfino sui pulsanti di accessibilità; target tattili 16–27 px (sotto WCAG 2.2 AA e ben sotto i 44 px raccomandati); input `14px` che innescano auto-zoom su iOS Safari; pulsanti `bg-green-600` sotto WCAG AA (3,3:1); `SearchBar` con `role="combobox"` senza navigazione tastiera; `Toast` da 3 s senza pulsante chiudi; `prefers-reduced-motion` che dimentica `.animate-spin` e `scrollIntoView`.
3. **Chat e citazioni rotte su mobile e desktop**: chiudere il drawer smonta `<ChatPanel>` perdendo tutta la cronologia; cliccare `"Vai alla fonte"` su mobile non chiude il drawer nascondendo il foglio; su desktop non esiste una vista affiancata Semplice/Chat + Originale; `"Cosa faccio se…?"` è nascosto dietro `•••`; race di focus-trap in `ChatPanel`/`ScenarioWizard`; `HighlightSpan` fallisce se cambiano spazi/a-capo e `"Fonte citata"` è in fondo allo scroll di `OriginalDocument`.
4. **TTS fragile su backend e frontend**: `services/tts.py` non espande abbreviazioni/simboli medici (`mg`, `ml`, `<`, `>`, `%`, `4-6 ore` — violando `SKILL.md:45-46`), accetta qualsiasi `voce`, va in crash su PCM dispari e usa decimazione nearest-neighbor rumorosa; `useTTS.ts` ha race su `runId`, nessun `AbortController`, regex che spezza `0.5 mg`/`\n`/parole, nessuna cache client o prefetch, e manca il pulsante `"Ferma"` su header, riepilogo guida e scenari.
5. **`ShareCard`, stampa A4, SSR e pagine errore**: stampa priva di `break-inside-avoid`, QR raster, sezioni citate assenti in stampa, nessun `"Copia link"`; tutte le pagine dinamiche sono 100% CSR con `<title>` statico (preview WhatsApp generiche, HTTP 200 su farmaci inesistenti, pagine 404/errore di default in inglese).
6. **Zero test automatizzati sul frontend**: `make test` esegue solo ESLint, lasciando non testati proxy, `useTTS`, componenti UI e invarianti di accessibilità/disclaimer.

## Esito proposto

1. TTS backend medico-sicuro (`prepara_testo_tts`, allowlist voce, PCM sicuro, resampling anti-aliased `numpy`) e `useTTS.ts` affidabile (`AbortController`, guardia `runId`, chunking sicuro, prefetch + cache client, bottone `"Ferma"` ovunque).
2. Controlli di accessibilità globali persistenti (`A- / A / A+` + `Alto contrasto`, feature **F3**), Alto Contrasto AAA funzionante su `GuidedMode` e sull'intera app, font `>= 14px` (`16px` su input), target `>= 44px`, contrasti WCAG AA/AAA, `SearchBar` navigabile interamente da tastiera, `useDialogFocusTrap` condiviso, `Toast` 6s chiudibile e `prefers-reduced-motion` completo.
3. Chat con storico persistente alla chiusura, chiusura automatica su citazione mobile, **vista desktop affiancata (F6)** (Semplice o Chat + Foglietto Originale visibile), `"Cosa faccio se…?"` e `"Chat"` in primo piano, `HighlightSpan` tollerante agli spazi e barra `"Fonte citata"` sticky in alto.
4. `ShareCard` ottimizzata per stampa A4 (QR SVG, `break-inside-avoid`, sezioni citate nominate, `"Copia link"`), SSR + `generateMetadata` + HTTP `404` reale su `/farmaco/[id]`, `/guida`, `/scheda/[id]` e pagine `not-found.tsx` / `error.tsx` in italiano.
5. Prima suite automatizzata frontend (**Vitest + React Testing Library + jsdom**) integrata in `make test` e CI.

## Vincoli

- Nessuna modifica a `backend/data/rag/*` (nessun re-index Qdrant).
- Tailwind resta v3 come richiesto da `AGENTS.md`; Next.js 16 `params` gestiti come `Promise`.
- Tutti i disclaimer restano visibili su ogni superficie (home, dettaglio, chat, guida, scenari, scheda).
