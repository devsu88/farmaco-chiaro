# Plan — Controllo Interazioni & Doppione Principio Attivo (F1)

## Passi di implementazione

1. **Backend — Motore deterministico e API**:
   - Creare `backend/services/interazioni.py` con normalizzazione principi attivi (rimozione sali/idrati), mappa curata `ATC_CLASSI_TERMINI`, rilevamento doppioni, incrocio citato su `non_prenda` (solo contesto concomitante, no false righe allergia) e `altri_medicinali`, sintesi/azione conforme a `SKILL.md`.
   - Aggiornare `backend/app/schemas.py` con `InterazioniRequest`, `FarmacoSintesi`, `DoppionePrincipioAttivo`, `InterazioneSegnalata`, `InterazioniResponse`.
   - Creare `backend/app/routes/interazioni.py` (`POST /api/interazioni`) e montarlo in `backend/app/main.py` e `backend/app/routes/__init__.py`.

2. **Frontend — Proxy, Pagina `/interazioni` e Punti di ingresso**:
   - Creare `frontend/src/app/api/interazioni/route.ts` con `readBoundedJsonBody` e `proxyToBackend`.
   - Aggiornare `frontend/src/lib/api.ts` con i tipi e `api.controllaInterazioni()`.
   - Aggiungere `IconaScudo` / `IconaLayers` in `frontend/src/components/Icone.tsx`.
   - Creare `frontend/src/app/interazioni/page.tsx` e `frontend/src/app/interazioni/InterazioniClient.tsx` (ricerca e selezione 2–6 farmaci, pre-selezione `?farmaco=`, 3 esempi guidati, risultati per gravità con citazioni cliccabili verso `/farmaco/{id}?fonte={blocco_id}`, TTS `Ascolta`/`Ferma`, Alto Contrasto, disclaimer).
   - Aggiornare `frontend/src/app/page.tsx` (Home) e `frontend/src/app/farmaco/[id]/ClientPage.tsx` con accesso diretto a `/interazioni` e `/interazioni?farmaco={id}`.

3. **Test di regressione**:
   - Creare `backend/tests/test_interazioni.py` (doppioni diretti e nascosti, varianti di sale, controindicazione Cialis+Trinitrina, FANS Aspirina+Moment, coppia senza menzioni con verifica anti-"sicuro", ancore esatte `testo_evidenziato in blocco.testo`, validazioni HTTP 422/404).
   - Estendere `frontend/src/components/__tests__/components.test.tsx` con test Vitest su `InterazioniClient` (selezione/rimozione farmaci, rendering doppioni e interazioni con link citato, caso senza menzioni con avviso di non-garanzia e disclaimer).

4. **Verifica finale**:
   - `make check` (`pytest`, `vitest`, `eslint`, `ruff check . ../scripts`, `next build`, `scripts/check_ai_native.py`) + `cd frontend && npx tsc --noEmit`.
   - Verifica live Playwright su desktop (`1280×840`) e mobile (`375×812`) con screenshot ispezionati.

## Rischi e mitigazioni
- **Falsi positivi su righe di allergia in `non_prenda`**: ogni foglio apre `non_prenda` con *"se è allergico a [proprio principio attivo]"*. Il motore esclude sempre i principi attivi propri del farmaco in `non_prenda`, scarta righe di allergia/ipersensibilità e richiede verbi di assunzione concomitante.
- **Falso senso di sicurezza quando non emergono menzioni**: la copia e i test di sicurezza verificano che il risultato `"nessuna_menzione_trovata"` non usi mai parole come `"sicuro"` o `"innocuo"` e inviti sempre a confermare con medico/farmacista.
