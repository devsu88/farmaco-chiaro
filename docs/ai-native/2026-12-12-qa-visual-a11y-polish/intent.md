# Intent — QA Wave 4: Tabelle originali, header, skeleton, accessibilità e rifinitura visiva

Risolvere gli ultimi rilievi grafici, di accessibilità e leggibilità emersi dal QA manuale dell'app:

1. **Foglio originale leggibile su tabelle pediatriche e senza doppio scroll**: rendere come vere `<table>` HTML accessibili (senza perdere né alterare alcun testo o numero) le tabelle presenti nei blocchi AIFA (`| ... |` e righe tabellari ` — ` / colonne posologiche) e rimuovere il contenitore `max-h-[70vh] overflow-y-auto` che crea doppio scroll scomodo con testo ingrandito.
2. **Header scheda farmaco bilanciato**: eliminare il vuoto centrale su desktop causato da `ml-auto` isolato sul pulsante `"…"`, raggruppando in modo armonico le azioni con etichetta chiara per il menu secondario.
3. **Stati di caricamento chiari e accessibili anche in Alto Contrasto**: sostituire i fallback testuali minimali in alto a sinistra con skeleton/spinner strutturati (`loading.tsx` e `<Suspense>`) leggibili sia in modalità chiara sia in Alto Contrasto.
4. **Controlli leggibilità coerenti con livello esplicito**: mostrare il livello corrente di dimensione testo (`100% / 112% / 125%`) su `AccessibilitaBar`, riutilizzare `AccessibilitaBar` anche in `GuidedMode` (al posto del toggle binario `"Testo grande"`) e allineare la barra di progresso della guida al contenitore centrato `max-w-5xl`.
5. **Contrasto WCAG e protezione da cancellazione accidentale**: rafforzare il contrasto di placeholder e pulsanti disabilitati e offrire `"Annulla"` dopo `"Cancella ricerche recenti"` in home.
