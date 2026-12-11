// Client API same-origin: il browser chiama sempre le route proxy di Next.

export interface FormulazioneItem {
  id: string
  nome: string
  etichetta: string
  corrente: boolean
}

export interface FarmacoDetail {
  id: string
  nome: string
  principio_attivo: string
  sezioni: Record<string, string>
  formulazioni?: FormulazioneItem[]
}

export interface SearchResult {
  id: string
  nome: string
  principio_attivo: string
  score: number
  motivo: string
  n_formulazioni?: number
}

export interface SearchResponse {
  query: string
  risultati: SearchResult[]
}

export interface BloccoDocumento {
  blocco_id: string
  paragrafo: string
  testo: string
  sezione_key?: string | null
  sottosezione_key?: string | null
}

export interface SezioneDocumento {
  titolo: string
  blocchi: BloccoDocumento[]
}

export interface DocumentoResponse {
  farmaco_id: string
  documento: string
  sezioni: SezioneDocumento[]
}

export interface SimplifyResponse {
  una_frase: string
  versione_facile: string[]
  glossario: { termine: string; spiegazione: string }[]
  domande_farmacista: string[]
  entita_verificate: {
    dosaggi_preservati: boolean
    note: string
  }
  errore?: string | null
  cached?: boolean
  disclaimer?: string
}

export interface FonteCitata {
  blocco_id?: string | null
  documento: string
  sezione: string
  paragrafo: string
  testo_evidenziato: string
  verificata?: boolean
}

export interface ChatResponse {
  risposta: string
  fonti: FonteCitata[]
  sessione_id: string
  fallback_usato: boolean
  red_flag?: boolean
  urgenza?: string | null
  disclaimer?: string
}

export interface SchermataGuida {
  id: string
  titolo: string
  icona: string
  descrizione: string
  testi: string[]
  fonti: FonteCitata[]
}

export interface GuidaResponse {
  farmaco_id: string
  nome: string
  principio_attivo: string
  documento: string
  schermate: SchermataGuida[]
  riepilogo: string[]
  disclaimer?: string
}

export interface ScenarioPreview {
  id: string
  titolo: string
  icona: string
  descrizione: string
  urgenza: "normale" | "contatta_medico" | "emergenza"
}

export interface ScenariResponse {
  scenari: ScenarioPreview[]
}

export interface ScenarioResponse {
  scenario_id: string
  farmaco_id: string
  titolo: string
  risposta: string
  azione: string
  urgenza: "normale" | "contatta_medico" | "emergenza"
  trovato: boolean
  fonti: FonteCitata[]
  disclaimer?: string
}

export interface SchedaResponse {
  farmaco_id: string
  nome: string
  principio_attivo: string
  documento: string
  a_cosa_serve: string
  come_si_prende: string
  cosa_non_fare: string
  quando_medico: string
  dose_dimenticata: string
  dose_dimenticata_trovata: boolean
  fonti: FonteCitata[]
  disclaimer: string
}

export interface FarmacoRiferimento {
  id: string
  nome: string
}

export interface FarmacoSintesi {
  id: string
  nome: string
  principio_attivo: string
  atc: string
}

export interface DoppionePrincipioAttivo {
  principio_attivo: string
  farmaci_coinvolti: FarmacoRiferimento[]
  stessa_specialita: boolean
  gravita: "alta"
  messaggio: string
  fonti: FonteCitata[]
}

export interface InterazioneSegnalata {
  farmaco_fonte_id: string
  farmaco_fonte_nome: string
  farmaco_altro_id: string
  farmaco_altro_nome: string
  gravita: "alta" | "attenzione"
  tipo: "controindicazione" | "interazione_foglio"
  motivo: string
  estratto: string
  fonte: FonteCitata
}

export interface InterazioniResponse {
  farmaci: FarmacoSintesi[]
  stato: "segnalazioni_alte" | "attenzione" | "nessuna_menzione_trovata"
  sintesi: string
  azione: string
  doppioni: DoppionePrincipioAttivo[]
  interazioni: InterazioneSegnalata[]
  disclaimer: string
}

async function fetchJSON<T>(input: RequestInfo | URL, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers)
  if (!headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json")
  }
  const res = await fetch(input, {
    cache: "no-store",
    ...init,
    headers,
  })

  if (!res.ok) {
    let messaggio = `Errore API ${res.status}`
    try {
      const body = await res.json()
      const detail = body?.error?.message ?? body?.detail
      if (typeof detail === "string") {
        messaggio = detail
      } else if (Array.isArray(detail)) {
        messaggio = "Dati non validi"
      }
    } catch {
      // risposta non JSON: manteniamo il messaggio generico
    }
    throw new Error(messaggio)
  }

  return res.json()
}

export const api = {
  getFarmaco: (id: string, signal?: AbortSignal): Promise<FarmacoDetail> =>
    fetchJSON(`/api/farmaco/${encodeURIComponent(id)}`, { signal }),

  getDocumento: (id: string, signal?: AbortSignal): Promise<DocumentoResponse> =>
    fetchJSON(`/api/farmaco/${encodeURIComponent(id)}/documento`, { signal }),

  search: (q: string, signal?: AbortSignal): Promise<SearchResponse> =>
    fetchJSON(`/api/search?q=${encodeURIComponent(q)}`, { signal }),

  simplify: (
    body: {
      farmaco_id: string
      sezione?: string
      testo?: string
      forza?: boolean
    },
    signal?: AbortSignal
  ): Promise<SimplifyResponse> =>
    fetchJSON("/api/simplify", {
      method: "POST",
      body: JSON.stringify(body),
      signal,
    }),

  chat: (
    body: {
      farmaco_id: string
      messaggio: string
      storico: { ruolo: string; testo: string }[]
      sessione_id?: string
    },
    signal?: AbortSignal
  ): Promise<ChatResponse> =>
    fetchJSON("/api/chat", {
      method: "POST",
      body: JSON.stringify(body),
      signal,
    }),

  getGuida: (id: string, signal?: AbortSignal): Promise<GuidaResponse> =>
    fetchJSON(`/api/farmaco/${encodeURIComponent(id)}/guida`, { signal }),

  getScheda: (id: string, signal?: AbortSignal): Promise<SchedaResponse> =>
    fetchJSON(`/api/farmaco/${encodeURIComponent(id)}/scheda`, { signal }),

  getScenari: (signal?: AbortSignal): Promise<ScenariResponse> =>
    fetchJSON("/api/scenari", { signal }),

  risolviScenario: (
    scenarioId: string,
    farmacoId: string,
    signal?: AbortSignal
  ): Promise<ScenarioResponse> =>
    fetchJSON(`/api/scenari/${encodeURIComponent(scenarioId)}`, {
      method: "POST",
      body: JSON.stringify({ farmaco_id: farmacoId }),
      signal,
    }),

  controllaInterazioni: (
    farmacoIds: string[],
    signal?: AbortSignal
  ): Promise<InterazioniResponse> =>
    fetchJSON("/api/interazioni", {
      method: "POST",
      body: JSON.stringify({ farmaco_ids: farmacoIds }),
      signal,
    }),
}
