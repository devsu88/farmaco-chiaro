# Plan — Disambiguazione Formulazioni (F2) & 4 Nuovi Scenari di Sicurezza (F4)

## Passi di implementazione

1. **Backend — Formulazioni (F2)**:
   - `backend/app/farmaci.py`: indicizzare `_by_drug_id` in `_load()`, aggiungere `per_drug_id(drug_id)` e `formulazioni_sorelle(farmaco_id)` con estrazione etichette che preserva i dosaggi numerici e disambigua duplicati.
   - `backend/app/schemas.py`: aggiungere `FormulazioneItem`, `FormulazioniResponse`, `FarmacoDetail.formulazioni` e `SearchResult.n_formulazioni`.
   - `backend/app/routes/farmaci.py`: popolare `formulazioni` in `GET /api/farmaci/{farmaco_id}` e aggiungere `GET /api/farmaci/{farmaco_id}/formulazioni`.
   - `backend/services/retrieval.py`: popolare `n_formulazioni` in `_farmaci_lessicali()` e `_fuse_farmaci()`.

2. **Backend — 4 Nuovi Scenari (F4)**:
   - `backend/services/scenari.py`: supportare `sezioni` e `sezioni_escluse` in `_blocco_escluso()` e `_seleziona_blocco()`.
   - `backend/data/scenari.json`: aggiornare a `versione: 3` aggiungendo `gravidanza_allattamento`, `guida_macchinari`, `bambini_anziani` e `conservazione_scadenza`.

3. **Frontend — Selettore Formulazioni & ScenarioWizard**:
   - `frontend/src/lib/api.ts`: aggiungere `FormulazioneItem`, `formulazioni?` su `FarmacoDetail` e `n_formulazioni?` su `SearchResult`.
   - `frontend/src/components/FormulazioniSwitcher.tsx` [NEW]: banner/selettore accessibile con espansione >4 formulazioni (`prefetch={false}`), `aria-current="page"`, `min-h-[44px]`, compatibile con Alto Contrasto.
   - `frontend/src/app/api/farmaco/[id]/formulazioni/route.ts` [NEW]: route proxy Next.js verso `/api/farmaci/{id}/formulazioni` con `validateRouteId`.
   - `frontend/src/app/farmaco/[id]/ClientPage.tsx`: renderizzare `FormulazioniSwitcher` sopra i pannelli quando `farmaco.formulazioni` ha `> 1` elementi.
   - `frontend/src/components/SearchBar.tsx`: mostrare badge `N formulazioni` quando `r.n_formulazioni > 1`.
   - `frontend/src/components/Icone.tsx`: aggiungere `IconaCuore`, `IconaVolante`, `IconaFamiglia`, `IconaTermometro` e registrarle in `ICONE_GUIDA`.
   - `frontend/src/components/ScenarioWizard.tsx`: layout griglia responsiva `sm:grid-cols-2` (`sm:max-w-2xl`) per gli 8 scenari.
   - `frontend/src/app/globals.css`: assicurare supporto Alto Contrasto anche su `a.bg-blue-800` e `nav`.

4. **Test di regressione**:
   - Backend: aggiornare `backend/tests/test_scenari.py` e `backend/tests/test_impact_api.py` per gli 8 scenari + aggiungere copertura completa su tutti i 4 nuovi scenari, esclusione `portata dei bambini`, e test `backend/tests/test_formulazioni.py` [NEW] su `per_drug_id`, `formulazioni_sorelle`, disambiguazione duplicati, endpoint HTTP e `n_formulazioni` in `/api/search`.
   - Frontend: estendere `frontend/src/components/__tests__/components.test.tsx` con test Vitest per `FormulazioniSwitcher` (collapse/expand, `aria-current`, singolo foglio nascosto), `SearchBar` (badge `12 formulazioni`), e `ScenarioWizard` (rendering 8 scenari, risoluzione e salto fonte).

5. **Verifica completa**:
   - `make check` (`pytest`, `vitest`, `eslint`, `ruff check . ../scripts`, `next build`, `check_ai_native.py`) + `npx tsc --noEmit`.
   - Verifica live con Playwright headless Chrome su `make dev` (`1280×840` desktop e `375×812` mobile) con ispezione visiva degli screenshot.

## Rischi e mitigazioni
- **Modifica di `backend/data/scenari.json` e test esistenti (`test_scenari.py`, `test_impact_api.py`)**: i test esistenti controllavano esattamente 4 scenari; vengono aggiornati a 8 preservando tutte le asserzioni di sicurezza e documentando il cambio di contratto.
- **Falsi positivi di `bambini_anziani` su Sezione 5 (`conservazione`)**: mitigati escludendo esplicitamente `sezioni_escluse: ["conservazione", "composizione"]` e `escludi_pattern: ["portata\\s+dei\\s+bambini"]`, verificato con test su tutto il catalogo.
