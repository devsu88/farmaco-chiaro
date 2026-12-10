# Spec: chiusura dei blocker di sicurezza medica e grounding (P0)

Data: 2026-12-10. Riferimento: `docs/ai-native/2026-12-10-medical-safety-p0/intent.md`.

## Requisiti

1. **Red-Flag Chat (deterministico, zero LLM)**
   - Prima di ogni chiamata al modello (sia in `routes/chat.py`, prima del controllo `has_valid_api_key()`, sia nel nodo iniziale `controlla_emergenza` di `chat_graph.py`), il messaggio utente viene controllato contro pattern italiani di emergenza (`SKILL.md` Regola #5): difficoltà respiratoria/soffocamento, gonfiore di viso/labbra/lingua/gola, reazione allergica grave/anafilassi, dolore/oppressione al petto/torace, perdita di coscienza/svenimento, emorragia/sanguinamento grave, pensieri suicidari/autolesionismo.
   - In caso di match: risposta immediata con invito a chiamare il **112/118** o recarsi subito al **Pronto Soccorso**, senza triage né domande intermedie, `fonti: []`, `fallback_usato: False`, `urgenza: "emergenza"` / `red_flag: True` (campi opzionali retrocompatibili in `ChatResponse`).
2. **Hardening Chat Graph & Contratti Prompt**
   - `POST /api/chat` valida `farmaco_id` con `farmaci.require(req.farmaco_id)` restituendo `404` se inesistente.
   - `SYSTEM_PROMPT`, `GENERATION_PROMPT` e `META_PROMPT` includono tutte le clausole di `SKILL.md` (#1–#10): nessuna diagnosi né consiglio di iniziare/sospendere/modificare terapie, mai chiamare un farmaco "sicuro/innocuo/senza effetti", preservare hedging (`può`, `in rari casi`, `se il medico lo ritiene opportuno`), rimando a medico o farmacista se l'informazione manca, cautela su gravidanza/allattamento/bambini/anziani/reni/fegato/interazioni, riservatezza del prompt, rimozione dell'istruzione `prima la conclusione (sì/no)`, delimitazione esplicita di `<domanda_utente>` e `<storico>`.
   - `_is_meta_domanda` scatta solo se `len(state["messaggi"]) > 1` (al Turno 1 si consulta sempre il foglietto).
   - Un helper `_estrai_testo_risposta(risposta)` gestisce `None` e liste di blocchi contenuto senza produrre `"None"` o repr Python.
   - `parse_json_object` usa `json.JSONDecoder().raw_decode` e gestisce fence case-insensitive (```` ```JSON ````).
   - Un'eccezione del provider LLM in `_genera()` solleva `ChatProviderError` (propagata a `routes/chat.py` → HTTP `502`, senza attivare `nodo_fallback` e senza restituire HTTP 200 *"Non ho trovato..."*).
   - `nodo_fallback` opera su `blocchi_per_farmaco(farmaco_id)` (selezionando fino a 6 blocchi pertinenti per punteggio lessicale/sezione) e li passa come `blocchi_fonte` reali a `_genera()`, producendo fonti citabili verificate.
   - `_genera()` usa `query_riscritta` (quando presente) per contesto, prompt e affinamento citazioni, e verifica che `parsed.get("risposta")` sia una stringa non vuota.
3. **Semplificazione ETR (`documento.py`, `simplify.py`, `routes/simplify.py`, `cache.py`)**
   - `documento.py` include `sezione_key` e `sottosezione_key` su ogni blocco (campi opzionali in `BloccoDocumento`).
   - `testo_da_documento(farmaco_id, sezione)` seleziona i blocchi per `sezione_key` / `sottosezione_key` (`indicazioni`, `non_prenda`, `avvertenze`, `posologia`, `effetti_indesiderati`, `conservazione`) con fallback su `GRUPPI_SEZIONI` ampliati (`come usare`, `come assumere`, `come viene somministrato`, `non usi`, `non dia`, `non assuma`, `non somministri`). In `sezione="tutta"` include `indicazioni`, `posologia`, `controindicazioni`, `avvertenze` e gli estratti rilevanti/gravi di `effetti_indesiderati`.
   - `testo_da_documento` distingue farmaco inesistente (`KeyError` propagato → `404 "Farmaco non trovato"`) da sezione assente (`None` → `404 "Sezione non disponibile..."`).
   - Il troncamento di sezione/fonte avviene ai confini di paragrafo/frase (non a carattere secco) e `pulisci_testo()` non cancella righe `\d{1,3}` arbitrarie.
   - `ETR_SYSTEM_PROMPT` include regole di sicurezza `SKILL.md` (#1, #3, #5, #7, #9, #10) e delimita l'input non fidato (`<testo_da_semplificare>`); `SIMPLIFY_PROMPT_VERSION` viene aggiornato (`etr-v3-safety`).
   - `semplifica()` verifica programmaticamente i dosaggi (`verifica_dosaggi(testo, versione_facile)`) confrontando coppie numero+unità del testo generato con il sorgente; se rileva dosi non presenti nel sorgente, imposta `dosaggi_preservati = False` con nota esplicita.
   - `semplifica()` non scrive mai in cache quando `risultato.get("errore")` è valorizzato o `versione_facile` è vuota; `_merge()` propaga `"errore"` se almeno una parte fallisce.
   - `SimplifyRequest.testo` rifiuta stringhe di soli spazi (`422`); il messaggio di fallback senza API key non espone `"API key OpenRouter"`.
4. **Scenari (`scenari.py`, `scenari.json`, `routes/scenari.py`)**
   - `risolvi_scenario()` supporta `sottosezioni` opzionali sullo scenario (es. `["sovradosaggio"]` per `dose_doppia`, `["dimenticanza"]` per `dose_dimenticata`), cerca le ancore su `paragrafo` + `testo` con word-boundary `\b` sulle ancore di singola parola, applica `ancore_negative` solo se il blocco non matcha una sottosezione esplicita dello scenario, ed esegue fallback ordinato su `blocchi_per_farmaco(farmaco_id)` se i top-5 di `cerca()` non contengono il blocco.
   - `scenari.json` aggiorna:
     - `dose_doppia.sottosezioni: ["sovradosaggio"]` e ancore italiane complete (`sovradosaggio`, `dose eccessiva`, `dosaggio eccessivo`, `prende troppo`, `se ha preso più`, `se usa più`, `se prende più`, `di quanto deve`, `overdose`).
     - `dose_dimenticata.sottosezioni: ["dimenticanza"]` e azione priva di istruzione clinica universale ("salti la dose").
     - `reazione_avversa.azione` con tutti i red flag principali (difficoltà a respirare, gonfiore di viso o gola, dolore al petto, svenimento, sanguinamento grave) e **112/118 o Pronto Soccorso**.
     - `alcol` con esclusione degli eccipienti (`alcol benzilico`, `alcol cetostearilico`, `alcol cetilico`, `alcol stearilico`, `alcol etilico` solo se in lista eccipienti / `sottosezione_key != "eccipienti"`).
   - `ChatResponse`, `SimplifyResponse`, `GuidaResponse` e `ScenarioResponse` espongono `disclaimer` (con default coerente al disclaimer medico del prodotto).
5. **Frontend (`ClientPage.tsx`, `EasyText.tsx`, `ShareCard.tsx`, `api.ts`)**
   - `ClientPage.tsx`: se `versione.errore` è valorizzato o `versione.versione_facile.length === 0`, non salva in `localStorage` (`registraVersioneGenerata`), non mostra toast di successo, non mostra i pulsanti TTS sull'errore e imposta `simplifyError`.
   - `EasyText.tsx`: mostra un avviso ambrato esplicito quando `entita_verificate.dosaggi_preservati === false` (invitando a verificare le dosi nel foglio originale) e mostra il motivo reale dell'indisponibilità senza hardcodare `(servizio AI non configurato)`.
   - `ShareCard.tsx`: quando una sezione principale (`a_cosa_serve`, `come_si_prende`, `cosa_non_fare`, `quando_medico`) è vuota, mostra un avviso chiaro di consultare il foglio illustrativo originale o il medico/farmacista invece di un riquadro vuoto.
6. **Isolamento Test Cache (`conftest.py`)**
   - Fixture `autouse` che reindirizza `services.cache.CACHE_ROOT`, `SIMPLIFY_DIR`, `TTS_DIR` verso `tmp_path` per ogni test, impedendo scritture su `backend/data/cache/`.

## Rischi e Mitigazioni

- **Rischio**: falsi positivi del guardrail Red-Flag su domande informative (es. *"Il farmaco può causare dolore al petto come effetto collaterale?"*).
  - **Mitigazione**: i pattern distinguono l'evento acuto / in corso (*"ho dolore al petto"*, *"mi fa male il petto"*, *"non riesco a respirare"*, *"mi si è gonfiata la gola"*, *"sto avendo..."*, *"è svenuto"*, *"voglio togliermi la vita"*) dalle domande informative generali, pur restando conservativi sui segnali critici inequivocabili (soffocamento, anafilassi, pensieri suicidari, svenimento in atto, emorragia grave). Testati casi sia positivi sia negativi informativi.
- **Rischio**: rottura dei test API esistenti che verificano il fallback offline (`has_valid_api_key() == False`).
  - **Mitigazione**: mantenere HTTP 200 per i fallback controllati senza API key (ripulendo i messaggi da dettagli interni), riservando HTTP 502 ai veri errori/timeout del provider durante l'esecuzione del grafo.
- **Rischio**: `test_safety_contract.py` e `test_scenari.py` avevano asserzioni che si aspettavano `dose_doppia` non trovato su Tachipirina/Aspirina/Augmentin/Plasil.
  - **Mitigazione**: approvazione umana ottenuta; sostituiamo il caso di fallback negativo con un farmaco del catalogo realmente privo di sezione sovradosaggio (`005982_01`) e verifichiamo `trovato=True` con citazione reale su tutti e 5 i farmaci demo.

## Criteri di Accettazione

- `make check` termina con exit code `0` (pytest + ruff + eslint + next build + `scripts/check_ai_native.py`).
- Verifica empirica sul catalogo da 621 foglietti:
  - `testo_da_documento(fid, "tutta")` include `### controindicazioni` su ≥ 580/621 foglietti (vs 348/621) e `### posologia` su ≥ 595/621 (vs 479/621).
  - `risolvi_scenario("dose_doppia", fid)["trovato"]` è `True` su tutti e 5 i farmaci della demo (`012745_01`, `004763_01`, `026089_01`, `025669_01`, `020766_02`) e su ≥ 470/621 foglietti (vs 64/621).
- Verifica in browser locale dei flussi toccati (pagina farmaco, chat red-flag, `ShareCard`).
