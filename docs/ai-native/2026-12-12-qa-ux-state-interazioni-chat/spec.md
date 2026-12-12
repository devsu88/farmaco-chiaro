# Spec — QA Wave 3: Stato, Interazioni, Chat, Audio, Scheda e Footer

## Requisiti

### 1. Ripristino stato e cache sessione (`versioni-generate.ts`, `ClientPage.tsx`)
- Salvare `SimplifyResponse` in `sessionStorage` per `farmacoId` così il ritorno da guida/scheda idrata immediatamente la versione facile senza mostrare `"Sto generando… fino a 30 secondi"`. Quando manca in `sessionStorage` ma il flag `localStorage` esiste (`forza=false`), mostrare `"Recupero la versione facile salvata…"`.
- Salvare e ripristinare in `sessionStorage` per `farmacoId` vista attiva, eventuale fonte evidenziata e posizione di scroll (quando `?fonte=` non impone un target esplicito).

### 2. Interazioni (`InterazioniClient.tsx`)
- Sincronizzare la selezione con `?farmaci=id1,id2` via `router.replace` (retrocompatibile con `?farmaco=id`) + backup in `sessionStorage` così il reload mantiene tutti i farmaci aggiunti.
- Mostrare stato di precaricamento mentre si risolvono gli ID da URL.
- Segnalare con avviso esplicito eventuali ID non validi/non trovati (`?farmaco=xyz`) e ripulire l'URL su svuota/esempi/errore.
- CTA disabilitata: testo dinamico (`0` → `"Seleziona almeno 2 medicinali"`, `1` → `"Aggiungi un altro medicinale per confrontare"`) e stile disabilitato ad alto contrasto (`bg-slate-200 text-slate-700 border-slate-300`).
- Azzerare `avvisoSelezione` tramite `SearchBar.onQueryChange` e popolare `principio_attivo` subito alla selezione tramite `SearchBar.onSelectItem`.

### 3. Chat & Deduplica fonti (`ChatPanel.tsx`, `chat_graph.py`, `format.ts`)
- Su *"Interrompi"*: appendere il testo parziale eventualmente ricevuto (o *"Risposta interrotta su tua richiesta."*) con etichetta visibile `"Risposta interrotta"`.
- Mostrare il contatore caratteri (`N / 1000`) e avviso chiaro se viene raggiunto il limite di `1000` caratteri.
- Deduplicare le fonti per `blocco_id` in `chat_graph.py` e formattare i titoli con `formattaTitoloFonte()` (evitando `sezione, paragrafo` quando coincidono) su Chat, OriginalDocument, ScenarioWizard, GuidedMode e Interazioni.

### 4. Audio TTS & Menu `"Altre funzioni"` (`useTTS.ts`, `ClientPage.tsx`, `PiuMenu.tsx`, `GuidedMode.tsx`, `ScenarioWizard.tsx`, `InterazioniClient.tsx`)
- `useTTS` espone `paused`, `pause()`, `resume()`, `togglePause()`, `rate`, `setRate(0.85 | 1 | 1.15)` e `progress` (`0..100`).
- Durante la riproduzione mostrare `"Pausa"` / `"Riprendi"`, `"Ferma"`, velocità (`0.85x / 1x / 1.15x`) e avanzamento, mai `"Riascolta"`.
- Eliminare la duplicazione di `"Ascolta/Ferma"` dall'header di `ClientPage` (controllo unico nel pannello della versione facile) e ridurre `PiuMenu` alle sole azioni non duplicate in header (`Condividi scheda`, `Rigenera versione facile`, `Stampa foglio`).

### 5. Scheda condivisibile & Footer legale (`ShareCard.tsx`, `format.ts`, `SiteFooter.tsx`, `/privacy`, `/termini`, `/contatti`)
- `formattaTestoLeggibile()` ricompone a display le spezzature PDF mid-frase (`"non meno di 4\n\nore."` → `"non meno di 4 ore."`) e inserisce separatore dopo intestazioni inline (`"Adulti La dose"` → `"Adulti — La dose"`).
- `ShareCard` indica esplicitamente `"X passaggi da Y sezioni (...)"`.
- `SiteFooter` condiviso su tutte le pagine con disclaimer AIFA + link reali a `/privacy`, `/termini`, `/contatti`.
