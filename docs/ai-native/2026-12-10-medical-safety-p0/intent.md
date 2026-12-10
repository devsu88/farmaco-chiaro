# Intent: chiusura dei blocker di sicurezza medica e grounding (P0)

Autore: maintainer del progetto con supporto agente. Data: 2026-12-10. Stato: **approvato dall'utente il 2026-12-10** (Fase 1 / PR 1 della roadmap incrementale).

## Problema

Un audit sul codice e sullo snapshot live dei 621 foglietti ha evidenziato vulnerabilità di sicurezza medica e grounding in violazione diretta di `AGENTS.md` e `.opencode/skills/medical-content-safety/SKILL.md`:

1. **Assenza di escalation Red-Flag (112/118) nella chat**: `backend/graph/chat_graph.py` non contiene alcun controllo deterministico né istruzione di prompt per sintomi di emergenza (difficoltà respiratoria, gonfiore di viso/gola, reazione allergica grave, dolore al petto, perdita di coscienza, sanguinamento grave, pensieri suicidari).
2. **Errori LLM nascosti come falsi negativi medici + doppio timeout**: quando OpenRouter va in errore o in timeout, `_genera()` restituisce HTTP 200 *"Non ho trovato questa informazione nel foglio illustrativo"* (`informazione_trovata: False`), innescando subito `nodo_fallback` (fino a 180 s > `PROXY_TIMEOUT_MS=100 s`). Inoltre `risposta.content = None` (quirk Nemotron) diventa la stringa `"None"`.
3. **Risposte fallback senza citazioni**: `nodo_fallback` passa `blocchi_fonte=[]` su un testo grezzo troncato a 6.000 caratteri, producendo affermazioni sanitarie con `fonti: []`.
4. **Prompt chat non allineati a `SKILL.md`**: `GENERATION_PROMPT` forza una conclusione binaria `(sì/no)`; mancano i divieti espliciti di diagnosi, di definire il farmaco "sicuro/innocuo", la conservazione dell'hedging, il rimando a medico/farmacista, la protezione da prompt injection in `storico`/`META_PROMPT` e il controllo che `_is_meta_domanda` non salti il foglietto al Turno 1. `POST /api/chat` inoltre non valida `farmaco_id`.
5. **Versione facile incompleta e cache avvelenata**: `services/simplify.py` usa substring rigide (`non prenda`, `come prendere`) invece di `sezione_key`/`sottosezione_key`, omettendo le **controindicazioni su 273/621 foglietti (44,0%)**, la **posologia su 142/621 (22,9%)** e sempre gli **effetti indesiderati gravi** in `sezione="tutta"`. In caso di errore LLM, `semplifica()` salva su disco la risposta di errore (`cache poisoning`), `pulisci_testo()` rimuove righe `\d{1,3}` a rischio perdita dosaggi, `dosaggi_preservati` non è verificato programmaticamente e `ClientPage.tsx` salva i fallimenti HTTP 200 in `localStorage` con toast di successo e TTS attivo sul testo d'errore.
6. **Scenario sovradosaggio (`dose_doppia`) rotto sull'89,7% del catalogo**: `services/scenari.py` ignora `sottosezione_key == "sovradosaggio"` e `paragrafo`, e `backend/data/scenari.json` manca ancore comuni (`dose eccessiva`, `sovradosaggio`, `prende troppo`), restituendo `trovato=False` su Tachipirina, Aspirina, Augmentin e Plasil. Inoltre `dose_dimenticata.azione` contiene un consiglio clinico universale non valido per tutti i farmaci e `reazione_avversa.azione` omette dolore al petto e sanguinamento grave.
7. **Scheda condivisibile con sezioni vuote**: `ShareCard.tsx` renderizza card vuote per `"Cosa non fare"` o `"Quando chiamare il medico"` quando la guida non estrae la schermata, esponendo il paziente/caregiver a false rassicurazioni.
8. **Inquinamento cache nei test**: `backend/tests/conftest.py` non isola `CACHE_DIR`, scrivendo file di test fittizi in `backend/data/cache/simplify/`.

## Esito proposto

1. Ogni sintomo red-flag inviato in chat attiva una risposta deterministica immediata (senza chiamata LLM e anche a provider non configurato) che invita a chiamare **112/118 o recarsi al Pronto Soccorso**, senza triage.
2. Errori/timeout del provider LLM nella chat restituiscono **HTTP 502** senza falsi negativi né doppi timeout; `risposta.content = None` non genera mai `"None"`; `farmaco_id` inesistente restituisce **404**; `nodo_fallback` cita sempre blocchi reali del foglietto.
3. `testo_da_documento(..., "tutta")` usa `sezione_key`/`sottosezione_key`, portando la copertura di controindicazioni e posologia vicino al 100% dei foglietti che li contengono e includendo i segnali gravi da `effetti_indesiderati`.
4. `semplifica()` non mette mai in cache risposte con `errore` o `versione_facile` vuota, verifica programmaticamente la preservazione dei dosaggi, e `ClientPage.tsx` non persiste né celebra i fallimenti e mostra un avviso quando `dosaggi_preservati` è `false`.
5. `risolvi_scenario("dose_doppia", ...)` individua il sovradosaggio su tutti i 5 farmaci della demo (Tachipirina, Aspirina, Augmentin, Moment, Plasil) e sui 474+ foglietti che lo contengono, mantenendo fallback esplicito sui foglietti realmente privi della sezione; `scenari.json` rispetta tutte le regole di `SKILL.md`.
6. `ShareCard.tsx` non mostra mai una sezione di sicurezza vuota senza messaggio esplicito di rimando al foglio/medico/farmacista.
7. I test restano 100% deterministici (`RETRIEVAL_MODE=bm25`), isolano la cache disco in `tmp_path` e coprono tutti i nuovi contratti di sicurezza.

## Utenti e sistemi toccati

- Pazienti, anziani e caregiver su pagina farmaco, chat, scenari e scheda condivisibile.
- Backend FastAPI: `app/routes/{chat,simplify}.py`, `app/json_utils.py`, `app/schemas.py`, `graph/chat_graph.py`, `services/{documento,simplify,scenari,cache}.py`, `data/scenari.json`.
- Frontend Next.js: `src/app/farmaco/[id]/ClientPage.tsx`, `src/components/EasyText.tsx`, `src/app/scheda/[id]/ShareCard.tsx`, `src/lib/api.ts`.
- Test: `backend/tests/conftest.py`, `test_safety_contract.py`, `test_scenari.py`, `test_chat_graph.py`, `test_simplify_service.py`, `test_api.py`.

## Vincoli

- Nessuna modifica manuale ai file generati sotto `backend/data/rag/` (nessun re-index Qdrant richiesto in questa PR).
- Nessuna nuova dipendenza runtime.
- Compatibilità con i contratti API esistenti (`disclaimer` opzionale/default sui modelli esistenti, comportamento offline `has_valid_api_key() == False` preservato dove già testato senza esporre dettagli interni dell'API key).
- Modifiche a `backend/data/scenari.json`, `test_safety_contract.py` e `test_scenari.py` esplicitamente autorizzate dall'utente e motivate dal fatto che i test precedenti codificavano falsi negativi su `dose_doppia`.

## Non-obiettivi

- Hardening proxy/rate limit/ricerca home lessicale/ASGI (PR 2).
- Rifacimento accessibilità UI/Alto Contrasto/useTTS/Vitest (PR 3).
- Rigenerazione dataset `make dataset` e re-index Qdrant per gli 11 foglietti corrotti e i 542 chunk orfani (PR 4).
- Deploy in produzione (`vercel --prod`).
