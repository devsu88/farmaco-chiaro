# Plan — Streaming SSE Chat & Domande Rapide Suggerite (F5)

## Passi di implementazione

1. **Backend — Generatore streaming e endpoint `POST /api/chat/stream`**:
   - `backend/graph/chat_graph.py`: aggiungere `_JsonRispostaStreamExtractor`, `_genera_stream()` (con supporto a `llm.stream()` e fallback trasparente a `llm.invoke()`), e `stream_chat(messaggi, farmaco_id, sessione_id)` che emette eventi `(tipo, payload)` (`status`, `delta`, `done`, `error`).
   - `backend/app/routes/chat.py`: aggiungere helper condivisi per preparazione richiesta + endpoint `POST /api/chat/stream` (`StreamingResponse`, `text/event-stream; charset=utf-8`, `Cache-Control: no-store`, `X-Accel-Buffering: no`, `rate_limit("chat")`, log strutturati).

2. **Frontend — Proxy SSE, client streaming e `ChatPanel`**:
   - `frontend/src/lib/backend.ts`: aggiungere `proxyStream(path, init, request)`.
   - `frontend/src/app/api/chat/stream/route.ts` [NEW]: route handler POST con `readBoundedJsonBody` e `proxyStream`.
   - `frontend/src/lib/api.ts`: aggiungere `ChatStreamCallbacks`, parser SSE `parseSseBlock` e `api.chatStream(...)`.
   - `frontend/src/components/ChatPanel.tsx`: aggiungere 4 domande rapide suggerite nella chat vuota, consumo `api.chatStream(...)` con stati progressivi e testo incrementale, e pulsante `"Interrompi"`.

3. **Test di regressione**:
   - `backend/tests/test_chat_stream.py` [NEW]: test unitari su `_JsonRispostaStreamExtractor` (escape, unicode, chunk da 1 char), `stream_chat()` (red-flag immediato, streaming `status`→`delta`→`done` con fonti verificate e zero JSON nei `delta`, `fallback` con `reset`, `ChatProviderError` → `error`), e test HTTP su `POST /api/chat/stream` (404, 422, 200 SSE red-flag, 200 SSE unavailable, 200 SSE streaming).
   - `frontend/src/lib/backend.test.ts`: aggiungere test su `proxyStream` (header SSE, pass-through body, errori 429/502/504).
   - `frontend/src/components/__tests__/components.test.tsx`: aggiornare il test `ChatPanel` al nuovo trasporto `api.chatStream` (preservando tutte le asserzioni su red-flag 112 e storico) + nuovi test per le 4 domande rapide suggerite, stati/delta progressivi e pulsante `"Interrompi"`.

4. **Verifica finale**:
   - `make check` (`pytest`, `vitest`, `eslint`, `ruff check . ../scripts`, `next build`, `scripts/check_ai_native.py`) + `cd frontend && npx tsc --noEmit`.
   - Verifica live Playwright su desktop (`1280×840`) e mobile (`375×812`) con screenshot ispezionati (domande rapide in chat vuota, click domanda rapida → streaming SSE reale su backend, escalation red-flag 112 via SSE, 0 errori console).

## Rischi e mitigazioni
- **Perdita di chiavi JSON nei `delta` di streaming**: `_JsonRispostaStreamExtractor` traccia rigorosamente lo stato del parser JSON e inoltra **solo** il contenuto decodificato della stringa `"risposta"`, mentre l'evento `done` sostituisce sempre il testo finale con il JSON validato + fonti verificate.
- **Buffering del proxy Next.js**: `proxyStream` inoltra direttamente `res.body` (senza `await res.text()`) con `cache-control: no-store, no-transform` e `x-accel-buffering: no`.
- **Aggiornamento del test `ChatPanel` in `components.test.tsx`**: il test mockava `api.chat`; viene aggiornato a `api.chatStream` mantenendo intatte tutte le asserzioni di sicurezza e storico, con nuovi test per streaming e starter prompts.
