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
  suggerimento?: string | null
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

export interface ChatStreamCallbacks {
  onStatus?: (messaggio: string, fase: string, reset?: boolean) => void
  onDelta?: (testo: string) => void
}

export interface SchermataGuida {
  id: string
  titolo: string
  icona: string
  descrizione: string
  testi: string[]
  fonti: FonteCitata[]
  troncato?: boolean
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
  sezioni_parziali?: string[]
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

async function readErrorMessage(res: Response): Promise<string> {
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
  return messaggio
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
    throw new Error(await readErrorMessage(res))
  }

  return res.json()
}

function parseSseBlock(block: string): { event: string; data: unknown } | null {
  const lines = block.split("\n")
  let eventName = "message"
  const dataLines: string[] = []
  for (const rawLine of lines) {
    if (!rawLine || rawLine.startsWith(":")) continue
    if (rawLine.startsWith("event:")) {
      eventName = rawLine.slice(6).trim()
    } else if (rawLine.startsWith("data:")) {
      dataLines.push(rawLine.slice(5).trimStart())
    }
  }
  if (dataLines.length === 0) return null
  const rawData = dataLines.join("\n")
  try {
    return { event: eventName, data: JSON.parse(rawData) }
  } catch {
    return { event: eventName, data: rawData }
  }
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

  chatStream: async (
    body: {
      farmaco_id: string
      messaggio: string
      storico: { ruolo: string; testo: string }[]
      sessione_id?: string
    },
    callbacks?: ChatStreamCallbacks,
    signal?: AbortSignal
  ): Promise<ChatResponse> => {
    const res = await fetch("/api/chat/stream", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "text/event-stream",
      },
      body: JSON.stringify(body),
      cache: "no-store",
      signal,
    })

    if (!res.ok) {
      throw new Error(await readErrorMessage(res))
    }

    if (!res.body) {
      return (await res.json()) as ChatResponse
    }

    const reader = res.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ""
    let finalResponse: ChatResponse | null = null

    const onAbort = () => {
      void reader.cancel().catch(() => {})
    }
    if (signal?.aborted) {
      onAbort()
      throw new DOMException("Aborted", "AbortError")
    }
    signal?.addEventListener("abort", onAbort, { once: true })

    const handleBlock = (block: string) => {
      if (signal?.aborted) return
      const parsed = parseSseBlock(block)
      if (!parsed || typeof parsed.data !== "object" || parsed.data === null) {
        return
      }
      const payload = parsed.data as Record<string, unknown>
      if (parsed.event === "status") {
        callbacks?.onStatus?.(
          String(payload.messaggio ?? ""),
          String(payload.fase ?? ""),
          Boolean(payload.reset)
        )
      } else if (parsed.event === "delta") {
        const testo = typeof payload.testo === "string" ? payload.testo : ""
        if (testo) callbacks?.onDelta?.(testo)
      } else if (parsed.event === "done") {
        finalResponse = payload as unknown as ChatResponse
      } else if (parsed.event === "error") {
        throw new Error(
          typeof payload.messaggio === "string" && payload.messaggio
            ? payload.messaggio
            : "Servizio chat non disponibile al momento."
        )
      }
    }

    try {
      while (true) {
        if (signal?.aborted) {
          throw new DOMException("Aborted", "AbortError")
        }
        const { done, value } = await reader.read()
        if (signal?.aborted) {
          throw new DOMException("Aborted", "AbortError")
        }
        if (done) break
        buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, "\n")
        let sep = buffer.indexOf("\n\n")
        while (sep !== -1) {
          if (signal?.aborted) {
            throw new DOMException("Aborted", "AbortError")
          }
          const block = buffer.slice(0, sep)
          buffer = buffer.slice(sep + 2)
          handleBlock(block)
          sep = buffer.indexOf("\n\n")
        }
      }
      if (signal?.aborted) {
        throw new DOMException("Aborted", "AbortError")
      }
      buffer += decoder.decode().replace(/\r\n/g, "\n")
      if (buffer.trim()) {
        handleBlock(buffer)
      }
    } finally {
      signal?.removeEventListener("abort", onAbort)
      reader.releaseLock()
    }

    if (signal?.aborted) {
      throw new DOMException("Aborted", "AbortError")
    }
    if (!finalResponse) {
      throw new Error("Risposta incompleta dal servizio chat. Riprova tra poco.")
    }
    return finalResponse
  },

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
