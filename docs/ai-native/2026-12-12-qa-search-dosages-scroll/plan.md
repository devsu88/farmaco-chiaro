# Plan — QA Wave 2: Ricerca, formulazioni, dosaggi e scroll

## Passi
1. **Test TDD rossi**:
   - `backend/tests/test_formulazioni.py`: ordine clinico di Tachipirina (`500 mg compresse`, `1000 mg compresse`, ..., `infusione` ultima), Moment (`compresse rivestite` prima di `masticabili`), Efferalgan (`500 mg compresse` prima di `lattanti 80 mg`).
   - `backend/tests/test_retrieval.py`: query 1 char (`"a"`) -> `[]`; query rumore/XSS (`"<script>alert(1)</script> %_';--"`) -> `[]`; ricerca `"tachipirina"` e `"efferalgan"` non mettono infusione/lattanti al primo posto; `suggerisci_farmaco("takipirina")` -> `"Tachipirina"`.
   - `frontend/src/components/__tests__/components.test.tsx`: `SearchBar` (min 2 char svuota vecchi risultati, nessun click stantio durante `loading`, bottone `"Forse cercavi Tachipirina?"`, assenza `"Tylenol"`, badge `"12 formulazioni"` non ripetuto su righe sorelle); `ChatPanel` focus `preventScroll`.
2. **Implementazione backend**:
   - `backend/app/farmaci.py`: `_chiave_ordine_formulazione()` + `priorita_formulazione()` usata sia in `_by_drug_id()` sia nel ranking di `retrieval.py`.
   - `backend/services/retrieval.py`: guardia `len < 2`, filtraggio match puramente numerici su query con token alfabetici, penalità/bonus di forma consumer-friendly, `suggerisci_farmaco()`.
   - `backend/app/schemas.py` & `backend/app/routes/search.py`: campo opzionale `suggerimento: str | None = None` in `SearchResponse`.
3. **Implementazione frontend**:
   - `frontend/src/lib/api.ts`: `suggerimento?: string | null` in `SearchResponse`.
   - `frontend/src/lib/farmaci-comuni.ts` & `frontend/src/app/farmaco/[id]/ClientPage.tsx`: dosaggi espliciti nei chip + registrazione nome completo in `ricerche-recenti` all'apertura/cambio formulazione + misurazione dinamica `--fc-header-h`.
   - `frontend/src/components/SearchBar.tsx`: min 2 char, debounce 250 ms, stato `loading` pulito senza risultati stanti, `"Forse cercavi…"` cliccabile, esempio italiano, badge formulazioni deduped per `drug_id`, `onQueryChange` + 3° arg `SearchResult`.
   - `frontend/src/components/ChatPanel.tsx`, `frontend/src/components/OriginalDocument.tsx`, `frontend/src/app/farmaco/[id]/guida/GuidedMode.tsx`: `preventScroll: true` + offset dinamici header/titolo sezione `<h2>`.
4. **Verifiche**:
   - `make check` completo.
   - Verifica live Playwright su home (ricerca `"a"`, `"<script>..."`, `"takipirina"`, `"tachipirina"`, `"moment"`, `"mal di testa"`, chip `"Più consultati"`), pagina farmaco (apertura chat titolo visibile sotto header, `"Vai alla fonte"` con `<h2>` sezione visibile sotto `"Fonte citata"`, cambio formulazione che aggiorna ricerche recenti), guida (passo 5 con `"Passo 5 di 5"` visibile).
