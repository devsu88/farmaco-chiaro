# Spec — Disambiguazione Formulazioni (F2) & 4 Nuovi Scenari di Sicurezza (F4)

## Requisiti funzionali e di sicurezza medica

### 1. Backend — Disambiguazione formulazioni (F2)
- **`backend/app/farmaci.py`**:
  - Indice O(1) per `drug_id` costruito in `_load()`: `per_drug_id(drug_id: str) -> list[Farmaco]` ordinato per `id` (ordine foglietto AIFA).
  - Helper `formulazioni_sorelle(farmaco_id: str) -> list[dict]`: restituisce tutte le formulazioni con lo stesso `drug_id` (`id`, `nome`, `etichetta`, `corrente`).
  - Calcolo dell'`etichetta`: rimuove il prefisso di parole comune al gruppo **fermandosi prima di qualsiasi token contenente cifre** (così `500 mg`, `200 mg`, `1000 mg` restano sempre visibili nell'etichetta; es. `TACHIPIRINA 1000 mg compresse` → `1000 mg compresse`, `Aspirina 500 mg compresse` → `500 mg compresse`). Se due formulazioni nello stesso gruppo producono la stessa etichetta (es. `023075_01` / `023075_02` *Ascriptin*), aggiunge `(foglietto N)` per evitare pulsanti ambigui.
- **`backend/app/schemas.py`**:
  - `FormulazioneItem(id, nome, etichetta, corrente)`.
  - `FarmacoDetail.formulazioni: list[FormulazioneItem] = Field(default_factory=list)` (retrocompatibile).
  - `SearchResult.n_formulazioni: int = 1` (retrocompatibile).
- **`backend/app/routes/farmaci.py` & `backend/services/retrieval.py`**:
  - `GET /api/farmaci/{farmaco_id}` include `formulazioni` (tutti i foglietti dello stesso `drug_id`).
  - `GET /api/farmaci/{farmaco_id}/formulazioni` espone direttamente l'elenco strutturato (`FormulazioniResponse`) per eventuale consumo dedicato.
  - `cerca_farmaci()` valorizza `n_formulazioni = len(farmaci.per_drug_id(farmaco.drug_id))` su ogni risultato lessicale o semantico.

### 2. Backend — 4 nuovi scenari di sicurezza (F4)
- **`backend/services/scenari.py`**:
  - Supporto a `sezioni` (matching strutturato per `sezione_key`, es. `conservazione`, dopo `sottosezioni` e prima del fallback generico) e `sezioni_escluse` (es. escludere `conservazione` e `composizione` da `bambini_anziani` così `"fuori dalla vista e dalla portata dei bambini"` non viene mai citato erroneamente).
- **`backend/data/scenari.json`** (versione 3 — 8 scenari totali):
  1. `dose_dimenticata` (invariato)
  2. `dose_doppia` (invariato)
  3. `reazione_avversa` (invariato)
  4. `alcol` (invariato)
  5. `gravidanza_allattamento` (`icona: "cuore"`, `urgenza: "contatta_medico"`, `sottosezioni: ["gravidanza", "allattamento"]`): cita il passaggio del foglio + rimando obbligatorio al medico/farmacista.
  6. `guida_macchinari` (`icona: "volante"`, `urgenza: "normale"`, `sottosezioni: ["guida"]`): cita il passaggio del foglio + cautela su sonnolenza/capogiri e rimando al medico/farmacista.
  7. `bambini_anziani` (`icona: "famiglia"`, `urgenza: "contatta_medico"`, `sottosezioni: ["bambini"]`, `sezioni_escluse: ["conservazione", "composizione"]`, `escludi_pattern: ["portata\\s+dei\\s+bambini"]`): cita avvertenze/posologia pediatriche o geriatriche + rimando a medico/farmacista.
  8. `conservazione_scadenza` (`icona: "termometro"`, `urgenza: "normale"`, `sezioni: ["conservazione"]`, `sottosezioni: ["conservazione"]`): cita temperatura/scadenza dalla Sez. 5 + sicurezza smaltimento tramite farmacista e custodia fuori dalla portata dei bambini.
- Tutti gli 8 scenari rispettano i contratti di `medical-content-safety/SKILL.md`: nessuna diagnosi, mai definire il farmaco "sicuro", citazione verificabile (`testo_evidenziato in blocco.testo`) o fallback esplicito, rimando esplicito a medico/farmacista/112, disclaimer presente.

### 3. Frontend — Selettore Formulazioni & ScenarioWizard aggiornato
- **`frontend/src/lib/api.ts`**: aggiunta `FormulazioneItem`, `formulazioni?: FormulazioneItem[]` in `FarmacoDetail` e `n_formulazioni?: number` in `SearchResult`.
- **`frontend/src/components/FormulazioniSwitcher.tsx` [NEW]**:
  - Renderizzato in `ClientPage.tsx` solo quando `formulazioni.length > 1`.
  - Avviso chiaro e accessibile (*"Controlla la scatola: questo farmaco ha N formulazioni"*), pillole link (`<Link href="/farmaco/{id}">`, `min-h-[44px]`, `text-sm`) con `aria-current="page"` sulla formulazione corrente.
  - Se `formulazioni.length > 4` (es. Tachipirina 12), mostra inizialmente 3 formulazioni garantendo che la formulazione corrente sia sempre visibile, più pulsante espandibile `"Mostra tutte le N formulazioni"` / `"Mostra meno formulazioni"` con `aria-expanded` e `prefetch={false}` sui link per evitare prefetch SSR ridondanti.
  - Compatibile al 100% con la modalità Alto Contrasto (`globals.css`, incluso `a.bg-blue-800`).
- **`frontend/src/components/SearchBar.tsx`**: se `r.n_formulazioni && r.n_formulazioni > 1`, mostra un badge leggibile (`N formulazioni`, `text-sm` / contrasto AA) accanto al risultato così l'utente sa subito di verificare dosaggio e forma.
- **`frontend/src/components/Icone.tsx` & `ScenarioWizard.tsx`**:
  - Aggiunte 4 icone SVG inline Lucide (`cuore`, `volante`, `famiglia`, `termometro`) registrate in `ICONE_GUIDA`.
  - Layout a griglia responsiva (`grid-cols-1 sm:grid-cols-2`, modal `sm:max-w-2xl`) per rendere immediatamente scansionabili tutti gli 8 scenari senza scroll eccessivo, mantenendo target tattili `>= 44px`, badge urgenza, focus trap, `"Vai alla fonte"`, TTS + `"Ferma"`, e disclaimer visibile.

## Criteri di accettazione
1. `GET /api/farmaci/012745_01` restituisce tutte le 12 formulazioni di Tachipirina con etichette distinte contenenti dosaggio e forma e `corrente=True` solo su `012745_01`.
2. `GET /api/scenari` restituisce 8 scenari; tutti superano `test_safety_contract.py` e i 4 nuovi trovano citazioni ancorate su `Tachipirina`, `Aspirina`, `Augmentin`, `Moment` e `Plasil` (`bambini_anziani` non cita mai `conservazione` / `"portata dei bambini"`).
3. `make check` e `cd frontend && npx tsc --noEmit` verdi (0 errori).
4. Verifica live Playwright su desktop (`1280×840`) e mobile (`375×812`) con screenshot di: `FormulazioniSwitcher` su Tachipirina (12 formulazioni, cambio formulazione e alto contrasto) e `ScenarioWizard` con 8 scenari (risoluzione di `gravidanza_allattamento` / `conservazione_scadenza` + `"Vai alla fonte"`).
