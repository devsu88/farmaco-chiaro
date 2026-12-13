# Spec — Fix residue QA (`FC-01` – `FC-09`)

1. **FC-01 (`simplify.py`, `cache.py`, `versioni-generate.ts`)**:
   - `verifica_dosaggi(testo_fonte, risultato, nome_farmaco="")` include `nome_farmaco` nella fonte di riferimento, riconosce i totali giornalieri (`<A> <unità> ... fino a <B> volte al giorno` -> `A*B`), esclude `ml/min` (clearance renale) dalle dosi di volume, e controlla anche eventuali omissioni delle riduzioni posologiche per popolazioni speciali (insufficienza renale/epatica).
   - `ETR_SYSTEM_PROMPT` richiede di includere le riduzioni di dose per popolazioni speciali in linguaggio comprensibile con rimando al foglio completo/medico, e di inserire nel glossario solo termini usati nella versione facile.
   - `semplifica()` effettua al più 1 retry mirato se risultano omesse dosi di popolazioni speciali.
   - Cache invalidata tramite `SIMPLIFY_PROMPT_VERSION = "etr-v5-doses-verified"` e `PREFISSO_PAYLOAD = "fc-versione-payload-v5:"`.
2. **FC-02 (`globals.css`)**:
   - In `html[data-fc-contrast="high"]`, `.bg-yellow-50` / `.fc-flash` usano `#111111` con bordo `#fde047` e testo `#fef9c3`; `tbody tr` e `tbody tr:nth-child(even)` usano `#000000` e `#141414` con testo `#fef9c3`.
3. **FC-03 (`api.ts`, `backend.ts`, `chat_graph.py`, `ChatPanel.tsx`)**:
   - `api.chatStream` cancella il `ReadableStreamDefaultReader` su `AbortSignal` e blocca parsing/callback post-abort.
   - `proxyStream` cancella `res.body` su abort del client; `_genera_stream` chiude l'iteratore LLM nel `finally`.
   - `ChatPanel` usa `requestIdRef` anti-race, guardia su `interrompi()`, e sposta stato + bottone `Interrompi` fuori dal contenitore scorrevole `listRef`.
4. **FC-04 (`versioni-generate.ts`, `ChatPanel.tsx`)**:
   - `leggiStoricoChat` / `salvaStoricoChat` in `sessionStorage` (`fc-chat-storico-v1:<farmacoId>`) isolati per farmaco, con validazione difensiva.
5. **FC-05 (`format.ts`, `OriginalDocument.tsx`)**:
   - Parser `analizzaContenutoDocumento` ricostruisce le tabelle pediatriche a 5 colonne (`Peso`, `Età (indicativa)`, `Dose singola`, `Quante volte al giorno?`, `Dose massima (nelle 24 ore)`) con invariante di conservazione di tutti i numeri/valori.
   - `OriginalDocument` rende `<caption>`, `<th scope="col">`, `<th scope="row">` e regione `tabIndex={0}` scrollabile orizzontalmente.
6. **FC-06 (`versioni-generate.ts`, `ClientPage.tsx`)**:
   - Lo stato `"Fonte citata"` è effimero (non persistito in `sessionStorage`); `lg:sticky` è applicato alla colonna sinistra (`#pannello-semplice` con `lg:max-h` e `lg:overflow-y-auto`) invece che a `#pannello-originale`.
7. **FC-07 (`scenari.py`, `interazioni.py`, `format.ts`, `InterazioniClient.tsx`)**:
   - `_estratto_ancorato` non spezza su abbreviazioni (`ad es.`) né a metà parola/parentesi; `_estrai_citazione_blocco` preferisce il singolo punto elenco completo dell'ancora quando il blocco è una lista.
8. **FC-08 (`GuidedMode.tsx`)**:
   - Applica `formattaTestoLeggibile(frase)` anche alle voci del riepilogo passo 5.
9. **FC-09 (`ChatPanel.tsx`, `ClientPage.tsx`)**:
   - `<section id="pannello-chat">` in `ChatPanel`; toggle header con `aria-expanded`, `aria-controls="pannello-chat"`, label `"Nascondi chat"` e ripristino del focus su chiusura desktop.
10. **V-01 (`ClientPage.tsx`, `OriginalDocument.tsx`)**:
    - Classi `print:*` dedicate per stampa pulita senza barra sticky sovrapposta né tabelle tagliate.
