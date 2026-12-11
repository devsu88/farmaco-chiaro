# Intent — Streaming SSE Chat & Domande Rapide Suggerite (F5)

## Problema
1. **Attesa percepita di 15–30 secondi senza feedback progressivo**: i modelli LLM su OpenRouter possono impiegare 15–30 s prima di completare la risposta. Oggi `POST /api/chat` blocca l'utente davanti a una singola scritta statica *"Sto cercando nel foglio illustrativo..."* senza mostrare avanzamento di fase né testo progressivo e senza un modo per interrompere la richiesta.
2. **Difficoltà di digitazione nella chat vuota**: per molti anziani e caregiver (soprattutto su smartphone) scrivere da zero una domanda nella chat vuota rappresenta una barriera d'ingresso.

## Obiettivo
1. Aggiungere un endpoint **Server-Sent Events (`POST /api/chat/stream`)** e il relativo proxy streaming Next.js (`proxyStream` + `/api/chat/stream`) che:
   - emetta eventi di stato comprensibili in italiano (*"Cerco nel foglio illustrativo..."*, *"Amplio la ricerca nel foglio..."*, *"Preparo la risposta con le fonti..."*),
   - trasmetta in streaming incrementale il testo del campo `"risposta"` del JSON LLM **senza mai esporre parentesi o chiavi JSON grezze**,
   - emetta un evento finale `done` con lo stesso contratto verificato di `ChatResponse` (citazioni validate su `documento.jsonl`, red-flag 112/118 immediato a latenza zero, disclaimer),
   - mantenga `POST /api/chat` pienamente funzionante e retrocompatibile.
2. Arricchire `ChatPanel.tsx` con:
   - **4 domande rapide suggerite** nella chat vuota (1 click, zero digitazione, target tattili `>= 44 px`),
   - rendering progressivo degli stati e del testo in arrivo,
   - pulsante **"Interrompi"** (`AbortController`) durante la generazione.

## Non obiettivi
- Nessuna modifica ai prompt di sicurezza medica, alle regole red-flag o agli artefatti RAG.
- Nessuno store di sessione lato server (la chat resta stateless).
