# Spec — QA Wave 1: Sicurezza medica (elenchi completi e versione facile)

## Requisiti funzionali e di sicurezza

### 1. Estrazione citazioni e modalità guidata (`citazioni.py`, `guida.py`, `scheda.py`)
1. **Zero lead-in orfani (`:`)**: `finestra_frasi` e `finestra_ancorata` non devono mai restituire un testo che termina con `:` quando nel blocco sorgente segue un elenco o una frase esplicativa. Se la finestra raggiunge il limite prima dell'elenco di una frase secondaria in coda, quella frase introduttiva orfana viene omessa invece di restare appesa.
2. **Integrità degli elenchi di sicurezza**:
   - Quando una finestra parte o termina su una frase introduttiva (`:`) o su una voce puntata di controindicazioni (`Non usi / Non prenda`) o effetti gravi, include tutte le voci contigue dell'elenco entro un tetto dedicato alle schermate di sicurezza (`MAX_CARATTERI_SICUREZZA = 1400`, mantenendo `MAX_CARATTERI_SCHERMATA = 550` per `a_cosa_serve` e `come_si_prende`).
   - Se una lista di sicurezza del blocco sorgente supera comunque il tetto massimo, la schermata espone un flag esplicito (`troncato: true`) così UI guida/scheda avvisano chiaramente che nel foglio originale esistono altre avvertenze.
   - Ogni `testo_evidenziato` nelle `fonti` resta sempre sottostringa esatta del blocco originale in `documento.jsonl`.
3. **Copertura reale di `cosa_non_fare`**:
   - Su fogli con elenco controindicazioni multi-punto (es. Tachipirina 1000, Aspirina, Moment, Plasil), `cosa_non_fare` riporta l'intero elenco di controindicazioni, non solo il primo punto sull'allergia.
   - Su fogli dove `Non usi / Non prenda` contiene solo un punto breve sull'allergia (`< 260` caratteri, come Tachipirina 500 `012745_03`), `guida()` allega anche un secondo passaggio citato da `Avvertenze e precauzioni` (con la sua fonte verificabile), e `scheda()` unisce tutti i testi della schermata così anche la scheda condivisibile mostra le precauzioni principali.
4. **Priorità segnali gravi in `quando_medico`**:
   - Il blocco generico `segnalazione` (indirizzo AIFA) ha priorità inferiore rispetto al blocco `effetti_indesiderati` / `avvertenze`, così `quando_medico` evidenzia i reali segnali di allarme e i relativi sintomi.
5. **Riepilogo pulito (`guida.riepilogo`)**:
   - Nessuna voce del riepilogo su tutti i 610 farmaci termina con `:`, `;` o troncamento a metà parola con `…`/`...`.

### 2. Versione facile ETR (`simplify.py`, `routes/simplify.py`, `cache.py`, `EasyText.tsx`, `ClientPage.tsx`)
1. **Zero note interne QA in UI**:
   - `EasyText` non renderizza mai raw `entita_verificate.note` (`noteVerifica`).
   - Quando `dosaggiPreservati === false`, mostra sempre un avviso paziente chiaro e calmo in italiano semplice che invita a controllare numeri e intervalli nel foglio originale o con medico/farmacista.
   - `entita_verificate.note` resta solo campo tecnico di diagnostica nell'API/log.
2. **Verifica dosaggi senza falsi positivi sui numeri in lettere**:
   - `_estrai_dosi()` in `simplify.py` normalizza numeri cardinali italiani in lettere (`uno/una`..`dodici`, `ventiquattro`, `quarantotto`, `mezzo/mezza`) e le equivalenze esatte `g ↔ mg` (es. `3 g` ↔ `3000 mg`), continuando a segnalare `dosaggi_preservati = False` per dosaggi realmente assenti dal sorgente.
3. **Coerenza registro, forma farmaceutica e assenza di gergo**:
   - `routes/simplify.py` passa il nome esatto della formulazione (`nome_farmaco`) a `semplifica()`.
   - `ETR_SYSTEM_PROMPT` vincola: (a) uso coerente del solo `"tu"` (mai mescolare `"tu"` e `"Lei"`), (b) riferimento alla sola forma farmaceutica selezionata (ignorando altre forme presenti in fogli AIFA multi-forma), (c) traduzione di gergo clinico (es. *"clearance della creatinina"*) in linguaggio comune o spiegazione nel glossario, (d) `entita_verificate.note` vuoto se tutto è coerente.
   - Bump `SIMPLIFY_PROMPT_VERSION = "etr-v4-safety"` in `cache.py` e inclusione di `nome_farmaco` nella chiave di cache.

## Aggiornamenti contrattuali ai test (motivazione esplicita per `AGENTS.md`)
- `backend/tests/test_guida.py::test_le_schermate_restano_brevi`: il limite fisso di `550` caratteri tagliava gli elenchi di controindicazioni di Aspirina (`1228` char) e Plasil (`1089` char). Viene aggiornato per mantenere `<= 550` su `a_cosa_serve`/`come_si_prende` e consentire fino a `<= 1400` sulle schermate di sicurezza (`cosa_non_fare`, `quando_medico`) + nuove asserzioni rigorose su zero `:` finali, zero `…` a metà parola e completezza elenchi su tutti i farmaci.
- `frontend/src/components/__tests__/components.test.tsx` (`EasyText`): il vecchio test verificava la stampa in pagina di `noteVerifica`. Viene aggiornato per garantire il nuovo contratto di sicurezza (regola SKILL #10): con `dosaggiPreservati={false}` l'avviso paziente è visibile ma `noteVerifica` tecnica non viene mai esposta nel DOM.
