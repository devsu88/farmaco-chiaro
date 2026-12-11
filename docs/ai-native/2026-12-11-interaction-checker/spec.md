# Spec — Controllo Interazioni & Doppione Principio Attivo (F1)

## Requisiti funzionali e di sicurezza medica

### 1. Backend — Servizio `backend/services/interazioni.py` [NEW]
- **Funzione principale**: `controlla_interazioni(farmaco_ids: list[str]) -> dict`.
  - Deduplica `farmaco_ids` preservando l'ordine; richiede almeno 2 farmaci distinti (altrimenti `ValueError`) e valida ogni ID con `farmaci.require(fid)` (`KeyError` → 404).
- **Normalizzazione principi attivi (`normalizza_principio_attivo`)**:
  - Rimuove accenti, normalizza spazi e rimuove suffissi di sale/idrato comuni (`CLORIDRATO`, `SODICO`, `POTASSICO`, `MONOIDRATO`, `DIIDRATO`, `TRIIDRATO`, `PENTAIDRATO`, `FOSFATO`, `SOLFATO`, `MALEATO`, `FUMARATO`, `TARTRATO`, `MESILATO`, `BESILATO`, `ACETATO`, `CITRATO`, `PROPIONATO`, `XINAFOATO`, `SALE DI LISINA`, `SALE DI ARGININA`, `ESTRATTO SECCO`, ecc.) così varianti di sale della stessa molecola (es. `LOSARTAN POTASSICO` vs `LOSARTAN`) vengono rilevate come doppione.
- **Rilevamento doppioni (`doppioni`)**:
  - Raggruppa i farmaci selezionati per principio attivo normalizzato (e verifica anche coincidenza esatta del codice ATC a 7 caratteri per monocomponenti).
  - Per ogni principio attivo presente in `>= 2` farmaci selezionati produce un `DoppionePrincipioAttivo`:
    - `principio_attivo` (nome leggibile),
    - `farmaci_coinvolti` (lista di `{id, nome}`),
    - `stessa_specialita: bool` (se condividono anche `drug_id`),
    - `gravita: "alta"`,
    - `messaggio`: spiegazione chiara del rischio di superare la dose massima giornaliera + invito a verificare con medico/farmacista senza modificare la terapia da soli,
    - `fonti`: eventuali passaggi citati da `altri_medicinali` dei foglietti coinvolti che menzionano quel principio attivo (`testo_evidenziato in blocco.testo`).
- **Incrocio fogli illustrativi (`interazioni`)**:
  - Mappa curata `ATC_CLASSI_TERMINI` che associa i principali prefissi ATC del catalogo ai termini farmacologici usati nei foglietti AIFA (es. `C01DA` → nitrati, `G04BE` → inibitori PDE5, `M01A` / `N02BA` → FANS/salicilati, `B01AA`/`B01AB`/`B01AE`/`B01AF` → anticoagulanti, `B01AC` → antiaggreganti, `C09AA`/`C09BA` → ACE-inibitori, `C09CA`/`C09DA` → sartani, `C03` → diuretici, `N05BA`/`N05CD` → benzodiazepine/sedativi, `N02A` → oppioidi, `H02AB` → corticosteroidi, `N06A` → antidepressivi/SSRI/IMAO, `A10` → antidiabetici, `J01F` → macrolidi, `J02A` → antimicotici, `N03A` → antiepilettici, `C07A` → beta-bloccanti, `C08` → calcio-antagonisti, `C10AA` → statine, `A02B`/`A02A` → inibitori pompa protonica/antiacidi, `L04A` → immunosoppressori, `R06A` → antistaminici, `M03B` → miorilassanti, `C01B` → antiaritmici, `C01A` → digossina/glicosidi cardiaci), più sinonimi specifici di principio attivo (es. `IPERICO` → `erba di san giovanni`).
  - Per ogni coppia ordinata `(A, B)`:
    - Scansiona `non_prenda` di `A` escludendo i principi attivi propri di `A` e le righe di sola allergia (`allergico`/`ipersensibil`), richiedendo un contesto di uso concomitante (`sta assumendo`, `sta prendendo`, `sta usando`, `in combinazione`, `contemporaneamente`, `insieme`, `assieme`, `associazione`, `trattamento con`, `terapia con`, `non assuma`, `non prenda`) → se trovato: `gravita="alta"`, `tipo="controindicazione"`.
    - Scansiona `altri_medicinali` di `A` con confini di parola `(?<!\w)...(?!\w)` sui principi attivi di `B`, termini di classe ATC di `B` e brand distinto di `B` → se l'estratto contiene divieti espliciti (`non assuma`, `non prenda`, `non usi`, `controindicat`, `mai insieme`, `eviti di assumere`, `non deve assumere`) assegna `gravita="alta"`, altrimenti `gravita="attenzione"`.
    - Ogni `InterazioneSegnalata` include `farmaco_fonte_id`, `farmaco_fonte_nome`, `farmaco_altro_id`, `farmaco_altro_nome`, `gravita` (`"alta" | "attenzione"`), `tipo` (`"controindicazione" | "interazione_foglio"`), `motivo` (termine/classe trovato), `estratto` (sottostringa esatta del blocco), e `fonte: FonteCitata` verificata.
  - Ordina le segnalazioni per gravità (`alta` prima di `attenzione`).
- **Stato riepilogativo e regole di sicurezza (`SKILL.md`)**:
  - `stato`: `"segnalazioni_alte"` se presenti doppioni o interazioni `alta`; `"attenzione"` se presenti solo interazioni `attenzione`; `"nessuna_menzione_trovata"` se nessuna segnalazione.
  - `sintesi` e `azione`: **mai** parole come `"sicuro"`, `"innocuo"`, `"senza rischi"` o `"nessun effetto"`; in assenza di segnalazioni esplicita che *"non garantisce l'assenza di interazioni"* e rimanda sempre a medico o farmacista; non suggerisce mai di sospendere la terapia senza consulto medico.
  - `disclaimer`: `DEFAULT_DISCLAIMER`.

### 2. Backend — Schema & Endpoint HTTP
- **`backend/app/schemas.py`**: `InterazioniRequest(farmaco_ids: list[str] = Field(min_length=2, max_length=6))`, `FarmacoSintesi`, `DoppionePrincipioAttivo`, `InterazioneSegnalata`, `InterazioniResponse`.
- **`backend/app/routes/interazioni.py` [NEW]** montato su `/api` in `backend/app/main.py`:
  - `POST /api/interazioni` (validazione formato ID `^[A-Za-z0-9_-]{1,64}$`, almeno 2 ID distinti → 422 altrimenti, 404 su farmaco sconosciuto, logging strutturato `interazioni_checked`).

### 3. Frontend — Proxy, Pagina `/interazioni` & Punti di Ingresso
- **`frontend/src/app/api/interazioni/route.ts` [NEW]**: usa `readBoundedJsonBody(request)` e `proxyToBackend("/api/interazioni", ...)`.
- **`frontend/src/lib/api.ts`**: tipi `InterazioniResponse`, `DoppionePrincipioAttivo`, `InterazioneSegnalata`, `FarmacoSintesi` e metodo `api.controllaInterazioni(farmacoIds, signal)`.
- **`frontend/src/app/interazioni/page.tsx` [NEW]** (con `Metadata` dedicata) + **`InterazioniClient.tsx` [NEW]**:
  - Header con link home, titolo `"Prendo più farmaci"` e `AccessibilitaBar`.
  - Precarica eventuale `?farmaco=<id>` dalla URL.
  - Permette di aggiungere da 2 a 6 farmaci tramite `SearchBar`, rimuoverli (`min-h-[44px]`), oppure caricare uno dei 3 esempi guidati (*Tachipirina + Efferalgan*, *Aspirina + Moment*, *Cialis + Trinitrina*).
  - Mostra i risultati ordinati (Doppioni → Menzioni nei foglietti → Nessuna menzione trovata con avviso esplicito di non-garanzia), con citazioni AIFA cliccabili verso `/farmaco/{id}?fonte={blocco_id}`, lettura vocale `useTTS` (`"Ascolta il riepilogo"` + `"Ferma"`), compatibilità Alto Contrasto e disclaimer sempre visibile.
- **Punti di ingresso**:
  - In [page.tsx](file:///home/salvatoreucchino/Scrivania/Projects/farmaco-chiaro/frontend/src/app/page.tsx) (Home): card/pulsante evidente `"Prendo più farmaci — Controlla doppioni e interazioni"` verso `/interazioni`.
  - In [ClientPage.tsx](file:///home/salvatoreucchino/Scrivania/Projects/farmaco-chiaro/frontend/src/app/farmaco/[id]/ClientPage.tsx): link/azione `"Prendo anche altri farmaci?"` che porta a `/interazioni?farmaco={farmacoId}` con il farmaco corrente già selezionato.

## Criteri di accettazione
1. `Tachipirina 1000 mg` (`012745_01`) + `Efferalgan 1000 mg` (`026608_01`) rileva il doppione **`PARACETAMOLO`** (`gravita="alta"`) e cita i passaggi `altri_medicinali`.
2. `Tachipirina 1000 mg` (`012745_01`) + `Tachidol` (paracetamolo + codeina) rileva il doppione nascosto **`PARACETAMOLO`**.
3. `Cialis 2,5 mg` (`035672_02`) + `Trinitrina 0,3 mg` (`006035_01`) rileva la **controindicazione `alta`** sui nitrati citando `non_prenda`/`altri_medicinali` di Cialis.
4. `Aspirina 500 mg` (`004763_01`) + `Moment 200 mg` (`025669_01`) rileva la segnalazione sui **FANS** citando `altri_medicinali`.
5. Su una coppia senza segnalazioni (es. `Gaviscon Advance` + `Dravyr crema`), lo stato è `nessuna_menzione_trovata` e la risposta **non** contiene `"sicuro"`/`"innocuo"`/`"senza rischi"`, esplicitando il rimando a medico/farmacista.
6. Ogni `fonte` prodotta soddisfa `fonte["testo_evidenziato"] in blocco["testo"]`.
7. `make check`, `npx tsc --noEmit` e verifica live Playwright desktop (`1280×840`) + mobile (`375×812`) superati con 0 errori.
