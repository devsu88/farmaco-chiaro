# Spec: accessibilità WCAG AA/AAA per anziani, UX chat/citazioni, TTS e test frontend

Data: 2026-12-10. Riferimento: `docs/ai-native/2026-12-10-accessibility-ux-and-tts/intent.md`.

## Requisiti

1. **TTS Backend (`backend/services/tts.py`, `backend/tests/test_tts.py`)**
   - `prepara_testo_tts(testo)` converte abbreviazioni/simboli medici in italiano parlato (`mg/ml`, `mg/kg`, `mg`, `mcg`/`µg`, `ml`, `U.I.`, `cpr`, `cps`, `gtt`, `4-6 ore` → `da 4 a 6 ore`, `°C`, `%`, `≤`, `≥`, `<`, `>`, rimozione bullet markdown) prima della sintesi e del calcolo chiave cache (`SKILL.md:45-46`).
   - Allowlist `voce` configurabile (`TTS_ALLOWED_VOICES`): voci non consentite restituiscono HTTP `400`.
   - Gestione sicura PCM: scarto di eventuale byte dispari finale senza crash `ValueError`, rifiuto di payload vuoto (`502`, mai cache di WAV vuoto), validazione `rate`/`channels`, resampling anti-aliased con filtro passa-basso Hann + interpolazione lineare in `numpy`.
2. **Accessibilità Globale (F3) & Alto Contrasto (`globals.css`, `layout.tsx`, `AccessibilitaBar.tsx`, `GuidedMode.tsx`)**
   - Preferenze persistenti in `localStorage` (`testo`: `normale` / `grande` / `molto-grande`, `contrasto`: `boolean`) applicate a `<html>` tramite `data-fc-font` e `data-fc-contrast` con CSS dedicato in `globals.css` (e fallback sicuro in private browsing).
   - Barra compatta accessibile (`A-`, `A+`, `Alto contrasto`) disponibile globalmente nell'header e sincronizzata con `GuidedMode.tsx`; link `Salta al contenuto principale` in `layout.tsx`.
   - In `GuidedMode.tsx`, correzione di tutti i contrasti in modalità alto contrasto (`Torna al foglio`, barra progresso, `Indietro`, errori TTS tutti `>= 7:1` su nero), aggiunta bottone `"Ferma"` nel Riepilogo, rimozione `aria-live="polite"` dall'intera `<section>`, reset stato su cambio `farmacoId`, link `?fonte=` mostrato solo se `blocco_id` valorizzato.
   - `prefers-reduced-motion: reduce` disattiva `.fc-flash`, `.animate-pulse`, `.animate-spin` e guida lo scroll (`behavior: "auto"` vs `"smooth"`).
3. **Tipografia, Contrasti, Tastiera & Focus (`page.tsx`, `SearchBar.tsx`, `Toast.tsx`, `useDialogFocusTrap.ts`)**
   - Rimozione di `text-[10px]`/`text-[11px]` da azioni, etichette e disclaimer (minimo `text-sm` 14px; input `text-base` 16px per evitare auto-zoom iOS Safari; target tattili `min-h-[44px]`).
   - Contrasti WCAG AA corretti (`bg-green-700`, icone cancellazione `text-slate-600`, rimozione UUID `Sessione:` in `text-gray-300`).
   - `SearchBar.tsx`: navigazione completa da tastiera (`ArrowDown`, `ArrowUp`, `Home`, `End`, `Enter`, `Escape`), `aria-activedescendant`, `aria-selected`, `aria-controls` solo quando aperto, `maxLength={200}`, `onSelect(id, nome)` per evitare la fetch duplicata in `page.tsx`.
   - `page.tsx`: copy accurato sui 621 foglietti AIFA ufficiali senza affermare pre-verifica clinica, griglia responsive `grid-cols-1 sm:grid-cols-3`, `<Link>` per navigazione ai farmaci comuni/recenti.
   - `Toast.tsx`: durata 6 s + pulsante esplicito `"Chiudi"` e `aria-live="polite"`.
   - `useDialogFocusTrap.ts`: hook condiviso per `ChatPanel` e `ScenarioWizard` con `:not([disabled])` su tutti i controlli, scroll lock, ref stabile per `onClose` (no focus-yank su re-render).
4. **Chat Persistente, Citazioni Mobile, Vista Desktop Affiancata (F6) & `OriginalDocument`**
   - `ChatPanel` resta montato (o preserva `messaggi`/`sessioneId` finché `farmacoId` non cambia), supporta `AbortController`, chiude automaticamente il drawer su mobile (`< 1024px`) al click su `"Vai alla fonte"`.
   - Su desktop `lg:` in `ClientPage.tsx`, layout a 2 colonne quando la vista affiancata o la chat è attiva, mantenendo il foglietto originale visibile a fianco.
   - `"Cosa faccio se…?"` e `"Chiedi alla chat"` esposti direttamente nella barra azioni del farmaco (non nascosti in `•••`); `PiuMenu` disabilita `"Rigenera"` durante `semplificando` e riporta al tab Semplice.
   - `ClientPage.tsx` usa `useSearchParams()` per `?fonte=`, azzera `simplifyError`/`chatOpen`/`scenarioOpen`/TTS su cambio `farmacoId` e protegge `semplificandoRef` in `finally`.
   - `OriginalDocument.tsx`: barra `"Fonte citata"` sticky in alto e gerarchia `<h2>` corretta; `HighlightSpan.tsx` tollerante a variazioni di spazi/a-capo (`\s+`).
5. **`useTTS.ts` & Controllo `"Ferma"` Ovunque**
   - `AbortController` su `stop()` e unmount; guardia `runId` su `catch`, `finally`, `play().then/catch`, `onended`, `onerror`; pulizia handler audio prima di `URL.revokeObjectURL`.
   - `dividiInChunk` con chunk fino a 1.500 caratteri, preservazione di decimali (`0.5 mg`), abbreviazioni (`es.`), newline e confini di parola.
   - Cache in memoria dei `Blob` per `"Riascolta"` istantaneo senza richieste duplicate + prefetch del chunk successivo.
   - Pulsante `"Ferma"` disponibile anche nell'header di `ClientPage.tsx`, nel Riepilogo di `GuidedMode.tsx` e in `ScenarioWizard.tsx`.
6. **`ShareCard.tsx`, SSR, `generateMetadata` & Pagine Errore in Italiano**
   - `ShareCard.tsx`: QR vettoriale SVG (`QRCode.toString(..., { type: "svg" })`), pulsante `"Copia link"` con feedback, `bg-green-700` su WhatsApp, `print:bg-white` + `print:break-inside-avoid`, elenco nominale delle sezioni citate nel footer stampato (`SKILL.md` #4).
   - Helper server-side `frontend/src/lib/server-api.ts` usato da `farmaco/[id]/page.tsx`, `guida/page.tsx` e `scheda/[id]/page.tsx` per `generateMetadata` (WCAG 2.4.2 + OpenGraph WhatsApp), SSR dei dati iniziali e `notFound()` HTTP 404 su farmaci inesistenti.
   - Pagine `frontend/src/app/not-found.tsx` e `frontend/src/app/error.tsx` in italiano con link di rientro alla home.
7. **Suite Test Frontend (Vitest + React Testing Library)**
   - Configurazione `frontend/vitest.config.ts` e `frontend/src/test/setup.ts`, script `"test": "vitest run"` in `frontend/package.json` e integrazione in `Makefile` (`make test`).
   - Test automatizzati su `backend.ts`, `useTTS.ts`, `HighlightSpan.tsx`, `EasyText.tsx`, `GuidedMode.tsx`, `ShareCard.tsx`, `ChatPanel.tsx`, `SearchBar.tsx`.

## Criteri di Accettazione

- `make check` termina con exit code `0` (pytest + Vitest + Ruff + ESLint + Next.js build + `check_ai_native.py`).
- Verifica live in Playwright Chrome headless su viewport desktop (`1280×840`) e mobile (`375×812`):
  - `GuidedMode` Alto Contrasto: controlli leggibili e pulsante `"Ferma"` presente.
  - Pagina farmaco: azioni `"Cosa faccio se…?"` e `"Chat"` in primo piano, vista desktop affiancata con foglio originale visibile, storico chat preservato dopo chiusura/riapertura, salto citazione su mobile chiude il drawer e mostra il blocco evidenziato.
  - `ShareCard`: QR SVG, `"Copia link"`, sezioni citate e disclaimer presenti; `/farmaco/non_esiste` restituisce HTTP `404` in italiano.
  - `SearchBar`: navigazione tastiera `ArrowDown` + `Enter`.
