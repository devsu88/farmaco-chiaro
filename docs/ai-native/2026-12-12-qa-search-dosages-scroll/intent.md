# Intent — QA Wave 2: Ricerca pulita, ranking formulazioni, dosaggi espliciti e offset di scroll

## Perché
Il report QA manuale ha evidenziato 4 problemi di gravità **Alta** (più 1 **Medio** collegato alla ricerca):

1. **Ricerca con risultati transitori/irrilevanti, 1 carattere e input speciali**:
   - Digitando *"Moment"* o *"mal di testa"* compaiono prima risultati transitori fuorvianti (*MuscoRil*, *Mogadon*, *Xamamina*, *maleato*) cliccabili prima che arrivi la risposta finale; riducendo la query a `"a"` restano risultati vecchi; input speciali come `<script>alert(1)</script> %_';--` producono suggerimenti reali ma irrilevanti perché il tokenizzatore estrae `'1'` con semantica OR.
   - Cercando `"takipirina"` manca un suggerimento *"Forse cercavi Tachipirina?"* e l'esempio nel messaggio vuoto cita *"Tylenol"*, poco utile nel contesto italiano.
2. **Dosaggi aperti senza dichiararli**:
   - I chip *"Più consultati"* in home etichettati solo *"Tachipirina"* e *"Moment"* aprono implicitamente `1000 mg` e `200 mg compresse masticabili`; le ricerche recenti mostrano solo il nome brand senza dosaggio e non si aggiornano al cambio formulazione.
3. **Ranking formulazioni fuorviante e badge ripetuto**:
   - Per *Tachipirina* compaiono in cima `soluzione per infusione` (ospedaliera) o `1000 mg / 125 mg / 500 mg`; per *Efferalgan* compaiono prima `lattanti 80 mg supposte`; il badge `"12 formulazioni"` è ripetuto identico su ogni riga della stessa specialità.
4. **Offset di scroll coperti dall'header fisso / banner "Fonte citata"**:
   - Aprendo la chat, `inputRef.focus()` senza `preventScroll` e `lg:top-36` fisso spingono il titolo *"Chatbot Farmaco"* sotto l'header sticky; *"Vai alla fonte"* copre il titolo `<h2>` della sezione sotto il banner *"Fonte citata"*; in guida `titoloRef.focus()` spinge *"Passo N di 5"* sotto l'header.

## Obiettivo
- Rendere la ricerca sicura contro click accidentali (min 2 caratteri, nessuna lista stantia cliccabile durante il caricamento, zero risultati su input rumore/speciali, suggerimento fuzzy `"Forse cercavi…"` ed esempio italiano).
- Dichiarare sempre dosaggio e forma sui chip *"Più consultati"* e nelle ricerche recenti (anche dopo cambio formulazione).
- Ordinare formulazioni e risultati di ricerca con priorità consumer/adulti (compresse orali standard prima di pediatriche e ospedaliere/infusione) e mostrare il badge `"{n} formulazioni"` solo una volta per specialità nel dropdown.
- Garantire offset di scroll puliti e dinamici per `ChatPanel`, `OriginalDocument` (`"Vai alla fonte"`) e `GuidedMode`.
