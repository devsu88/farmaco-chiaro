# Intent — QA Wave 1: Blocco dei troncamenti di sicurezza e rimozione note interne QA

## Perché
Un test manuale end-to-end su home, Tachipirina 500/1000, Moment, versione facile, guida in 5 passi e scheda condivisibile ha individuato due difetti **Critici** di sicurezza medica:

1. **Elenchi di sicurezza troncati in modalità guidata e scheda condivisibile**:
   - In `guida` (passo *"Quando chiamare il medico"* e riepilogo) e in `scheda` (*"Cosa non fare"*), frasi che annunciano un elenco di sintomi di emergenza o controindicazioni si interrompono sui due punti (`:`), sul punto e virgola (`;`) o con puntini (`…`) a metà parola.
   - Una scansione su tutti i 610 fogli del catalogo ha rilevato `113` schermate che terminano con `:`, `46` voci di riepilogo che terminano con `:` e `938` troncamenti con `…`. Su Tachipirina 500 vengono tagliati tutti i 5 segnali di anafilassi/angioedema/edema della laringe; su Aspirina, Moment e Plasil vengono tagliate le controindicazioni dopo il primo punto sull'allergia; su Tachipirina 500 `"Cosa non fare"` riporta solo l'allergia omettendo le precauzioni chiave (alcol, fegato, reni).
2. **Nota interna QA esposta all'utente e incoerenze nella versione facile ETR**:
   - `EasyText` mostra direttamente `entita_verificate.note` (pensato per audit interno/log) esponendo all'utente testo tecnico di controllo qualità.
   - Su Tachipirina 1000 il foglio scrive `"quattro ore"` in lettere: `verifica_dosaggi()` estrae solo cifre e genera un falso positivo. Inoltre il foglio AIFA multi-forma cita *"bustine"* anche sulla scheda *"compresse"*, lascia gergo clinico come *"clearance della creatinina"* e mescola *"tu"* e *"Lei"*.

## Obiettivo
- Garantire che nessun elenco di sicurezza (controindicazioni, avvertenze, sintomi gravi) venga mai troncato su `:` / `;` o a metà elenco nella modalità guidata, nel riepilogo e nella scheda condivisibile, assicurando al contempo che `Cosa non fare` non riduca il profilo di sicurezza alla sola allergia quando il foglio riporta precauzioni rilevanti.
- Eliminare completamente l'esposizione di note interne QA/LLM nella UI della versione facile, azzerare i falsi positivi di `verifica_dosaggi()` sui numeri in lettere e rafforzare il prompt ETR (solo *"tu"*, forma farmaceutica esatta selezionata, divieto di gergo clinico non tradotto).

## Fuori ambito (Wave 2–4)
- Ricerca, ranking formulazioni, dosaggi nei chip, offset di scroll (Wave 2).
- Ripristino stato navigazione, Interazioni, Chat, Audio/Menu, Footer (Wave 3).
- Tabelle foglio originale, header, skeleton, `A+`, contrasto (Wave 4).
