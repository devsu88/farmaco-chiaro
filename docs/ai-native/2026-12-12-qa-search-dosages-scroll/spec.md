# Spec — QA Wave 2: Ricerca, formulazioni, dosaggi e scroll

## Requisiti

### 1. Ranking formulazioni (`backend/app/farmaci.py`, `backend/services/retrieval.py`)
1. `_by_drug_id()` ordina le formulazioni per priorità clinica d'uso comune:
   - Tier 0: forme orali solide adulti standard (`compresse`, `compresse rivestite`, `capsule`, `capsule molli`), poi masticabili/orodispersibili, poi effervescenti/granulati/bustine/soluzioni orali adulti.
   - Tier 1: forme topiche/locali/supposte adulti.
   - Tier 2: formulazioni pediatriche/bambini/lattanti/neonati/sciroppi/gocce pediatriche.
   - Tier 3: formulazioni ospedaliere/parenterali (`infusione`, `iniettabile`, `endovenosa`, `intramuscolare`, `sottocutanea`, `concentrato per soluzione`).
   - A parità di tier/sotto-livello: dosaggio in `mg` crescente (es. `500 mg` prima di `1000 mg`, `200 mg` prima di `400 mg`), poi `id`.
2. `cerca_farmaci()` applica un bonus/penalità coerente con il tier della formulazione quando la query non menziona esplicitamente forme pediatriche o iniettabili (es. cercare `"tachipirina"` mette `500 mg compresse` e `1000 mg compresse` prima di `infusione` e `neonati`; cercare `"efferalgan"` mette `500 mg compresse` prima di `lattanti 80 mg`; cercare `"tachipirina sciroppo"` o `"tachipirina infusione"` continua a trovare esattamente la forma richiesta).

### 2. Ricerca robusta, zero rumore su input speciali e suggerimento fuzzy (`retrieval.py`, `routes/search.py`, `schemas.py`, `SearchBar.tsx`)
1. `cerca_farmaci()` restituisce `[]` per query con lunghezza normalizzata `< 2` o prive di caratteri alfabetici; se la query contiene token alfabetici (`>= 2` char), scarta i candidati che matchano solo numeri isolati (es. `<script>alert(1)</script> %_';--` → `[]`).
2. `suggerisci_farmaco(query)` restituisce un suggerimento fuzzy (`suggerimento` in `SearchResponse`) tramite `difflib` su brand/principi attivi quando `risultati == []` e la query è plausibile (`>= 3` caratteri, senza simboli di codice `< > ; --`): es. `"takipirina"` → `"Tachipirina"`.
3. `SearchBar`:
   - Sotto i `2` caratteri svuota subito i risultati precedenti (mostrando un hint discreto se il campo ha 1 carattere).
   - Debounce `250 ms`; durante `loading` non lascia cliccabili risultati stanti della query precedente, ma mostra un indicatore *"Ricerca in corso…"* pulito.
   - Se `stato === "vuoto"` e `suggerimento` è valorizzato, mostra il bottone cliccabile *"Forse cercavi **{suggerimento}**?"*; sostituisce l'esempio `"Tylenol"` con `"Tachipirina"`.
   - Mostra il badge `"{n} formulazioni"` al più una volta per `drug_id` nella lista del dropdown.
   - Espone `onQueryChange` e passa il `SearchResult` completo come 3° argomento di `onSelect` (retrocompatibile).

### 3. Dosaggi espliciti nei chip "Più consultati" e ricerche recenti (`farmaci-comuni.ts`, `page.tsx`, `ClientPage.tsx`)
1. `FARMACI_COMUNI` dichiara sempre dosaggio e forma:
   - `Tachipirina 500 mg compresse` (`012745_03`)
   - `Moment 200 mg compresse rivestite` (`025669_03`)
   - `Aspirina 500 mg compresse` (`004763_01`)
   - `Gaviscon Advance compresse masticabili` (`034248_04`)
   - `Subitene 200 mg compresse rivestite` (`034764_02`)
2. `ClientPage` salva in `ricerche-recenti` il nome completo (`farmaco.nome`) a ogni apertura/cambio formulazione, preservando dosaggio e forma distinti.

### 4. Offset di scroll (`ChatPanel.tsx`, `ClientPage.tsx`, `OriginalDocument.tsx`, `GuidedMode.tsx`)
1. `ChatPanel` usa `inputRef.current?.focus({ preventScroll: true })`; `ClientPage` misura dinamicamente l'altezza reale dell'header sticky via `ResizeObserver` (`--fc-header-h`) e la applica a `ChatPanel` e `#pannello-originale`, assicurando che il titolo *"Chatbot Farmaco"* resti sempre visibile sotto l'header.
2. `OriginalDocument` in *"Vai alla fonte"* scorre includendo il titolo `<h2>` della sezione quando il blocco citato apre la sezione (con offset `stickyHeaderHeight + 16px`), e nel fallback window scroll compensa l'header sticky della pagina.
3. `GuidedMode` usa `titoloRef.current?.focus({ preventScroll: true })` così *"Passo N di 5"* non viene mai coperto dall'header sticky.

## Aggiornamento contrattuale test (`AGENTS.md`)
- `backend/tests/test_formulazioni.py::test_endpoint_farmaco_e_formulazioni_restituiscono_elenco_coerente`: precedentemente assumeva che `formulazioni[0]` di Tachipirina fosse `012745_01` (`1000 mg`, ordine lessicografico ID). Con il nuovo ordinamento clinico `formulazioni[0]` è `012745_03` (`500 mg compresse`) e `012745_01` (`1000 mg compresse`) è `formulazioni[1]` con `corrente: True`. Il test viene aggiornato per verificare il nuovo ordine clinico e la correttezza del flag `corrente`.
