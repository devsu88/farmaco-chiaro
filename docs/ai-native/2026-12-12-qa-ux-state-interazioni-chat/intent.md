# Intent — QA Wave 3: Stato navigazione, Interazioni, Chat, Audio/Menu, Scheda condivisibile e Footer legale

## Perché
Il report QA manuale ha evidenziato 6 aree di gravità **Media** che impattano affidabilità, chiarezza e trasparenza dell'esperienza utente:

1. **Ritorno da Guida o Scheda condivisibile**: tornando alla scheda farmaco ricompare `"Sto generando la versione semplificata…"` anche quando la versione è già in cache, e vista/banner/scroll non vengono ripristinati.
2. **Interazioni (`/interazioni`)**: ricaricando la pagina si perdono i farmaci aggiunti manualmente; manca un indicatore di caricamento iniziale su `?farmaco=`; la CTA disabilitata dice sempre *"Aggiungi almeno 2 medicinali"* con basso contrasto (~2.2:1); l'avviso *"già nell'elenco"* resta bloccato digitando nuove ricerche; il principio attivo appare solo dopo il controllo; `?farmaco=xyz` inesistente è ignorato in silenzio e resta nell'URL.
3. **Chat**: premendo *"Interrompi"* la domanda resta orfana senza etichetta *"Risposta interrotta"*; i messaggi lunghi vengono troncati silenziosamente senza contatore né limite dichiarato; i titoli delle fonti appaiono duplicati (`sezione === paragrafo` o duplicati per `blocco_id`).
4. **Audio e menu "Altre funzioni"**: `"Ascolta/Ferma"` sono duplicati tra header e fondo pagina; durante l'audio compare `"Riascolta"` senza pausa, progresso né velocità; `PiuMenu` replica voci già presenti nell'header.
5. **Scheda condivisibile**: il riepilogo fonti indica *"5 passaggi"* elencando 4 sezioni senza chiarire il rapporto; alcuni testi presentano spezzature PDF (`"Adulti La dose…"`, `"non meno di 4\n\nore."`).
6. **Footer**: mancano pagine e link per **Privacy**, **Termini** e **Contatti** nonostante chat, audio, condivisione e ricerche recenti locali.

## Obiettivo
Risolvere tutte le 6 aree in modo deterministico, accessibile e coerente con gli invarianti di sicurezza medica (disclaimer sempre visibile, nessun dato sanitario personale profilato, fonti verificate).
