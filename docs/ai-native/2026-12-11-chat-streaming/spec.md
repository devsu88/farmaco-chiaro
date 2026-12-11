# Spec — Streaming SSE Chat & Domande Rapide Suggerite (F5)

## Requisiti funzionali e di sicurezza

### 1. Backend — Streaming SSE (`graph/chat_graph.py` & `app/routes/chat.py`)
- **Estrattore incrementale `_JsonRispostaStreamExtractor`**:
  - Parsa progressivamente i chunk di testo del modello che genera JSON (`{"risposta": "...", "fonti": [...], "informazione_trovata": true}`), emettendo solo i caratteri già decodificati (gestendo escape `\n`, `\"`, `\\`, `\t`, `\uXXXX`) appartenenti al valore stringa della chiave `"risposta"` e fermandosi alla chiusura della stringa — senza mai far trapelare sintassi JSON all'utente.
- **Generatore `stream_chat(messaggi, farmaco_id, sessione_id)` in `backend/graph/chat_graph.py`**:
  - Esegue la stessa logica di sicurezza e grounding di `run_chat()` producendo eventi strutturati `(event_type, payload)`:
    - Se `rileva_emergenza` scatta: emette immediatamente `("done", {...})` con `red_flag=True`, `urgenza="emergenza"`, `RED_FLAG_RESPONSE`, senza alcuna chiamata LLM.
    - Altrimenti emette `("status", {"fase": "...", "messaggio": "..."})` per le fasi del grafo (`riscrittura`, `ricerca`, `espansione`, `generazione`, `fallback`), `("delta", {"testo": "..."})` durante la generazione LLM (usando `.stream()` se disponibile sul client, con fallback trasparente a `.invoke()`), `("status", {"fase": "fallback", "messaggio": "...", "reset": True})` se il primo tentativo ha `informazione_trovata=False` e passa a `nodo_fallback`, e infine `("done", ChatResponse-dict)` con fonti validate (`valida_fonte`, `filtra_fonti`, `arricchisci_fonti`) e `disclaimer`.
    - Su `ChatProviderError` o errore inatteso emette `("error", {"messaggio": "...", "status": 502})` senza esporre dettagli interni né falsi negativi `"Non ho trovato questa informazione"`.
- **Endpoint `POST /api/chat/stream` in `backend/app/routes/chat.py`**:
  - Stessi guardrail di `POST /api/chat` **prima** di aprire lo stream: `rate_limit("chat")` (429), validazione Pydantic `ChatRequest` (422), `farmaci.require(req.farmaco_id)` (404).
  - Restituisce `StreamingResponse(..., media_type="text/event-stream; charset=utf-8")` con header `Cache-Control: no-store`, `X-Accel-Buffering: no`.
  - Emette log strutturati compatibili con `scripts/log_report.py` (`chat_red_flag`, `chat_unavailable`, `chat_failed`, `chat_completed` con `stream=True` e token usage).
  - `POST /api/chat` resta invariato e pienamente compatibile.

### 2. Frontend — Proxy SSE (`backend.ts` & `/api/chat/stream`)
- **`frontend/src/lib/backend.ts`**: nuovo helper `proxyStream(path, init, request)`:
  - Inoltra `x-vercel-forwarded-for`, `x-real-ip`, `x-internal-proxy-secret`, `x-request-id` e `AbortSignal` combinato (`request.signal` + `PROXY_TIMEOUT_MS`).
  - Se `!res.ok`, restituisce l'errore JSON upstream con lo status originale (`400`/`404`/`422`/`429`/`502`).
  - Se `res.ok`, inoltra `res.body` senza buffering con `content-type: text/event-stream; charset=utf-8`, `cache-control: no-store, no-transform`, `x-accel-buffering: no`.
- **`frontend/src/app/api/chat/stream/route.ts` [NEW]**: `maxDuration = 60`, `dynamic = "force-dynamic"`, valida il body con `readBoundedJsonBody(request)` e inoltra con `proxyStream("/api/chat/stream", ...)`.

### 3. Frontend — Client SSE & `ChatPanel.tsx`
- **`frontend/src/lib/api.ts`**:
  - `api.chatStream(body, callbacks, signal)` legge lo stream `text/event-stream` gestendo chunk spezzati tra pacchetti TCP, invoca `onStatus(messaggio, fase, reset)` e `onDelta(testo)`, e risolve con `ChatResponse` su `event: done` (oppure rigetta con `Error` su `event: error` o status non 2xx).
- **`frontend/src/components/ChatPanel.tsx`**:
  - **4 domande rapide suggerite** nella chat vuota (`messaggi.length === 0 && !loading`):
    1. `"A cosa serve questo farmaco?"`
    2. `"Come e quanto devo prenderlo?"`
    3. `"Quali sono gli effetti indesiderati più comuni?"`
    4. `"Posso prenderlo in gravidanza o con altri farmaci?"`
  - Pulsanti `min-h-[44px]`, `text-sm`, compatibili con Alto Contrasto; il click invia direttamente la domanda.
  - Stato di avanzamento live (`statoCaricamento`) + bolla di risposta in streaming incrementale + pulsante **"Interrompi"** (`min-h-[44px]`) durante `loading` per annullare la richiesta.
  - Preservazione completa dello storico alla chiusura/riapertura, escalation red-flag `112` invariata, citazioni cliccabili e disclaimer sempre visibile.

## Criteri di accettazione
1. `POST /api/chat/stream` restituisce 404 su farmaco inesistente, 422 su messaggio vuoto, 200 `text/event-stream` con red-flag immediato (0 chiamate LLM), e sequenza `status` → `delta` → `done` (con fonti ancorate e nessun frammento JSON grezzo nei `delta`) su risposta LLM in streaming.
2. `_JsonRispostaStreamExtractor` gestisce correttamente escape (`\"`, `\n`, `\\`, `\u00e8`), chunk da 1 carattere e risposte non-JSON fallback.
3. `proxyStream` inoltra lo stream senza buffering e gestisce 429/502/504 correttamente.
4. `ChatPanel` mostra le 4 domande rapide nella chat vuota, invia via streaming con stati progressivi e pulsante `"Interrompi"`, e mantiene 100% dei test di sicurezza/storico.
5. `make check`, `npx tsc --noEmit` e verifica live Playwright desktop + mobile verdi con 0 errori.
