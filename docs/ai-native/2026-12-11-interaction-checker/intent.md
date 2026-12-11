# Intent — Controllo Interazioni & Doppione Principio Attivo ("Prendo più farmaci", F1)

## Problema
Molti anziani e caregiver assumono più medicinali contemporaneamente e affrontano due rischi clinici quotidiani:
1. **Duplicazione involontaria del principio attivo**: assumere due marchi diversi che contengono la stessa molecola (es. *Tachipirina* + *Efferalgan* o *Tachipirina* + *Tachidol* = doppio **paracetamolo**; *Losartan* + *Losazid* = doppio **losartan**), rischiando di superare la dose massima giornaliera.
2. **Interazioni e controindicazioni note nei fogli illustrativi AIFA**: combinazioni che i rispettivi foglietti segnalano esplicitamente in *Non prenda* o *Altri medicinali* (es. *Cialis* + *Trinitrina*/nitrati; *Aspirina* + *Moment*/FANS; anticoagulanti/antiaggreganti + FANS).

Oggi l'app permette di consultare un solo foglio illustrativo alla volta, costringendo l'utente a incrociare manualmente lunghi elenchi di interazioni tra schede diverse.

## Obiettivo
Offrire uno strumento deterministico, istantaneo (zero chiamate LLM, nessuna allucinazione) e interamente citato dai fogli AIFA (**"Prendo più farmaci"**, pagina `/interazioni` e API `POST /api/interazioni`) che, dati da 2 a 6 medicinali del catalogo:
1. Rilevi subito eventuali **doppioni di principio attivo** (normalizzando sali/idrati e codici ATC a 7 caratteri).
2. Incroci i blocchi `non_prenda` e `altri_medicinali` dei rispettivi foglietti per nome del principio attivo, classe farmacologica ATC e nome commerciale, restituendo **passaggi letterali verificati** con link diretto al blocco originale (`/farmaco/{id}?fonte={blocco_id}`).
3. Rispetti rigorosamente `medical-content-safety/SKILL.md`: nessuna diagnosi, nessuna raccomandazione di sospendere/modificare terapie, mai affermare che una combinazione è "sicura" o "senza rischi" anche in assenza di menzioni, rimando esplicito a medico/farmacista e disclaimer sempre visibile.

## Non obiettivi
- Nessun database proprietario esterno di interazioni né triage clinico personalizzato: la fonte di verità resta esclusivamente il catalogo AIFA indicizzato.
- Nessuna chiamata LLM o embedding online per il controllo interazioni (deve rispondere offline e in `< 100 ms`).
- Nessuna modifica agli artefatti generati `backend/data/rag/*`.
