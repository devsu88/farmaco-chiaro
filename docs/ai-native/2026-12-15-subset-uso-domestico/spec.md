# Spec — subset "uso domestico"

1. Selezione dal manifest AIFA `confezioni_fornitura.csv` (160.204
   confezioni, 12.630 farmaci): Tier 1 senza ricetta, Tier 2 cronici
   domiciliari ATC; esclusi omeopatici, importazione parallela, senza FI,
   non autorizzati, regime ospedaliero/limitativo su tutte le confezioni,
   ATC L/V/J06/J07/N01/B02/B05/B06. Target 1.800, cap 6 brand per principio
   attivo, precedenza ai già indicizzati eleggibili.
2. `backend/data/sample.jsonl` = selezione finale (1.800). Testi FI in
   `backend/data/rag/text/`; PDF fuori repo.
3. Eval: rimosse 3 domande su Humira/Ebixa (potati), 27 restanti.
4. Dataset rigenerato con `markdown` + `dataset`; conteggi reali in
   `TOTALE_FARMACI` e negli assert di test.
5. Rischi: foglietti 404 su AIFA (sostituiti in selezione; 2 tra i già in
   catalogo, Berny e Dicolev, ora assenti); markdown quasi vuoti per
   foglietti in formato vecchio (57 farmaci senza chunk); artefatti runtime
   ~165 MB da valutare per Vercel/Qdrant free tier prima del reindex.
