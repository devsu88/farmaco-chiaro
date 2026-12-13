# Intent — Fix residue QA 12 dicembre 2026 (`FC-01` – `FC-09`, `V-01` – `V-03`)

Chiudere le fix residue emerse dal retest QA del 12 dicembre 2026 sulla demo Farmaco Chiaro senza redesign, senza nuove funzionalità fuori scope e senza toccare i non-difetti confermati:
- **FC-01**: verificare e completare le dosi di Tachipirina 1000 (`012745_01`) includendo le riduzioni per insufficienza renale e rimuovendo l'avviso falso-negativo su `dosaggi_preservati` solo quando la verifica completa passa davvero.
- **FC-02**: correggere l'alto contrasto illeggibile nella card `"Fonte citata"` e nelle righe alternate delle tabelle.
- **FC-03**: garantire l'interruzione reale dello streaming chat al click su `"Interrompi"` (annullando `ReadableStream`/upstream, bloccando callback tardivi, posizionando il pulsante fuori dall'area in scorrimento).
- **FC-04**: conservare la cronologia chat per singolo farmaco in `sessionStorage` attraverso Guida → Indietro e reload.
- **FC-05**: ricostruire in modo semantico e non distruttivo le tabelle pediatriche a 5 colonne nel foglio originale.
- **FC-06**: risolvere la colonna sinistra vuota tornando dalla scheda condivisibile e mantenere effimero/coerente lo stato `"Fonte citata"`.
- **FC-07**: evitare estratti troncati a metà frase (es. `ad es.`) nelle segnalazioni di doppione in `/interazioni`.
- **FC-08**: applicare `formattaTestoLeggibile` al riepilogo passo 5 della Guida (`"Adulti — La dose..."`).
- **FC-09**: distinguere i nomi accessibili di `"Nascondi chat"` (toggle header con `aria-expanded` / `aria-controls`) e `"Chiudi chat"` (`×` nel pannello) con ripristino del focus.
- **V-01 / V-02 / V-03**: rifinire stampa/PDF e verificare mobile ~390 px, alto contrasto, 125% e accessibilità ARIA/tastiera.
