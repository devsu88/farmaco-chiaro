# Plan: chiusura dei blocker di sicurezza medica e grounding (P0)

Data: 2026-12-10. Branch: `fix/medical-safety-p0`.

## File coinvolti

### Nuovi artefatti di processo
- `docs/ai-native/2026-12-10-medical-safety-p0/intent.md`
- `docs/ai-native/2026-12-10-medical-safety-p0/spec.md`
- `docs/ai-native/2026-12-10-medical-safety-p0/plan.md`

### Backend
- `backend/app/json_utils.py` — parsing JSON robusto con `raw_decode` e fence case-insensitive.
- `backend/app/schemas.py` — `disclaimer` sui response model sanitari, `urgenza`/`red_flag` opzionali in `ChatResponse`, `sezione_key`/`sottosezione_key` opzionali in `BloccoDocumento`, validator strip su `SimplifyRequest.testo`.
- `backend/graph/chat_graph.py` — `rileva_emergenza()`, `nodo_controlla_emergenza`, `ChatProviderError`, prompt allineati a `SKILL.md` + anti-injection, `_estrai_testo_risposta()`, fix Turno 1 vs meta-domanda, `nodo_fallback` ancorato ai blocchi, uso di `query_riscritta` in `_genera()`.
- `backend/app/routes/chat.py` — validazione `farmaci.require(req.farmaco_id)`, controllo red-flag prima del check API key, rimozione leak `"API key OpenRouter"`, propagazione `red_flag`/`urgenza`.
- `backend/services/documento.py` — propagazione `sezione_key` e `sottosezione_key`.
- `backend/services/cache.py` — aggiornamento `SIMPLIFY_PROMPT_VERSION = "etr-v3-safety"`.
- `backend/services/simplify.py` — selezione blocchi per `sezione_key`/`sottosezione_key` + `effetti_indesiderati`, troncamento ai confini di frase, fix `pulisci_testo()`, prompt `SKILL.md` + delimitazione untrusted input, `verifica_dosaggi()`, blocco caching su errori/fallback, propagazione `errore` in `_merge()`.
- `backend/app/routes/simplify.py` — distinzione `404` farmaco vs sezione, messaggio fallback pulito senza leak API key.
- `backend/services/scenari.py` — matching prioritario `sottosezioni`, ancore su `paragrafo + testo` con word-boundary, esclusione blocchi eccipienti per `alcol`, fallback su `blocchi_per_farmaco`.
- `backend/data/scenari.json` — ancore e `sottosezioni` complete per `dose_doppia`/`dose_dimenticata`, rimozione consiglio clinico fisso da `dose_dimenticata.azione`, aggiunta red flag mancanti in `reazione_avversa.azione`.

### Frontend
- `frontend/src/lib/api.ts` — aggiornamento interfacce `ChatResponse`, `SimplifyResponse`, `GuidaResponse`, `ScenarioResponse`, `BloccoDocumento`.
- `frontend/src/app/farmaco/[id]/ClientPage.tsx` — gestione esplicita di `versione.errore` / `versione_facile` vuota (niente `localStorage`, niente toast di successo, niente TTS sull'errore) e passaggio stato verifica dosaggi a `EasyText`.
- `frontend/src/components/EasyText.tsx` — banner di verifica dosaggi quando `dosaggi_preservati === false` e messaggio di errore accurato.
- `frontend/src/components/ChatPanel.tsx` — banner ad alto contrasto (`role="alert"`) con link rapido `tel:112` quando `ChatResponse.red_flag` è `true`.
- `frontend/src/app/scheda/[id]/ShareCard.tsx` — fallback esplicito quando una sezione principale della scheda è vuota (mai riquadri vuoti).

### Test
- `backend/tests/conftest.py` — fixture `autouse` isolamento `CACHE_DIR` in `tmp_path`.
- `backend/tests/test_safety_contract.py` — nuovi test contratto per red-flag chat, clausole `SKILL.md`, prompt injection framing, `dose_doppia` su Tachipirina.
- `backend/tests/test_scenari.py` — aggiornamento attese `dose_doppia` sui 5 farmaci demo + caso negativo reale (`005982_01`) + test word-boundary/eccipienti `alcol`.
- `backend/tests/test_chat_graph.py` — test end-to-end (LLM mockato) per red-flag, errore provider (`ChatProviderError`), `content=None`, Turno 1 `riassumi`, `nodo_fallback` con citazioni reali.
- `backend/tests/test_simplify_service.py` — test no cache poisoning, copertura controindicazioni/posologia, `verifica_dosaggi()`, preservazione numeri in `pulisci_testo()`.
- `backend/tests/test_api.py` — test `404` su `farmaco_id` inesistente in `/api/chat`, red-flag `/api/chat` senza API key, `502` su `ChatProviderError`, `422` su `SimplifyRequest.testo` soli spazi.

## Ordine di esecuzione

1. Artefatti SDLC (`intent.md`, `spec.md`, `plan.md`) su branch `fix/medical-safety-p0`.
2. Backend chat (`json_utils.py`, `schemas.py`, `chat_graph.py`, `routes/chat.py`).
3. Backend semplificazione (`documento.py`, `cache.py`, `simplify.py`, `routes/simplify.py`).
4. Backend scenari (`scenari.py`, `scenari.json`).
5. Frontend (`api.ts`, `ClientPage.tsx`, `EasyText.tsx`, `ShareCard.tsx`).
6. Test (`conftest.py` + suite di sicurezza e regressione) e pulizia file di test spuri in `backend/data/cache/simplify/`.
7. Verifica completa (`make check`, controllo empirico 621 foglietti, verifica browser locale).

## Blast radius e rollback

- Nessun artefatto generato sotto `backend/data/rag/` viene toccato; Qdrant Cloud non richiede re-indexing.
- Rollback immediato tramite `git revert` del merge commit o promozione del deploy precedente su Vercel.

## Prove attese

```bash
cd backend && uv run pytest -q \
  tests/test_safety_contract.py \
  tests/test_scenari.py \
  tests/test_citazioni.py \
  tests/test_guida.py \
  tests/test_scheda.py \
  tests/test_chat_graph.py \
  tests/test_simplify_service.py \
  tests/test_api.py
make check
```
