import type { FonteCitata, SimplifyResponse } from "./api"

// Registro locale dei farmaci per cui l'utente ha già generato la versione facile,
// cache di sessione del payload, vista tab mobile e cronologia chat circoscritta
// alla singola scheda/sessione del browser.

const CHIAVE = "fc-versioni-generate"
const PREFISSO_PAYLOAD = "fc-versione-payload-v7:"
const PREFISSO_PAYLOAD_LEGACY = "fc-versione-payload:"
const PREFISSO_PAYLOAD_V5 = "fc-versione-payload-v5:"
const PREFISSO_PAYLOAD_V6 = "fc-versione-payload-v6:"
const PREFISSO_STATO = "fc-pagina-stato-v2:"
const PREFISSO_STATO_LEGACY = "fc-pagina-stato:"
const PREFISSO_CHAT = "fc-chat-storico-v1:"
const MAX_MESSAGGI_CHAT_SALVATI = 30

export interface StatoPaginaFarmaco {
  vista: "semplice" | "originale"
}

export interface MessaggioChatSalvato {
  ruolo: "utente" | "assistente"
  testo: string
  fonti?: FonteCitata[]
  redFlag?: boolean
  interrotta?: boolean
}

export function versioneGiaGenerata(farmacoId: string): boolean {
  try {
    const salvate = localStorage.getItem(CHIAVE)
    if (!salvate) return false

    const registro: unknown = JSON.parse(salvate)
    return Array.isArray(registro) && registro.includes(farmacoId)
  } catch {
    return false
  }
}

export function registraVersioneGenerata(farmacoId: string): void {
  try {
    const salvate = localStorage.getItem(CHIAVE)
    const registro: unknown = salvate ? JSON.parse(salvate) : []

    const ids = Array.isArray(registro)
      ? registro.filter((valore): valore is string => typeof valore === "string")
      : []
    if (ids.includes(farmacoId)) return

    localStorage.setItem(CHIAVE, JSON.stringify([...ids, farmacoId]))
  } catch {
    // storage non disponibile: la versione resta visibile ma non viene ricordata
  }
}

export function leggiVersioneInSessione(
  farmacoId: string
): SimplifyResponse | null {
  try {
    sessionStorage.removeItem(`${PREFISSO_PAYLOAD_LEGACY}${farmacoId}`)
    sessionStorage.removeItem(`${PREFISSO_PAYLOAD_V5}${farmacoId}`)
    sessionStorage.removeItem(`${PREFISSO_PAYLOAD_V6}${farmacoId}`)
    const grezzo = sessionStorage.getItem(`${PREFISSO_PAYLOAD}${farmacoId}`)
    if (!grezzo) return null
    const parsed = JSON.parse(grezzo) as SimplifyResponse
    if (
      parsed &&
      !parsed.errore &&
      parsed.entita_verificate?.dosaggi_preservati !== false &&
      Array.isArray(parsed.versione_facile) &&
      parsed.versione_facile.length > 0
    ) {
      return { ...parsed, cached: true }
    }
    sessionStorage.removeItem(`${PREFISSO_PAYLOAD}${farmacoId}`)
    return null
  } catch {
    return null
  }
}

export function salvaVersioneInSessione(
  farmacoId: string,
  versione: SimplifyResponse
): void {
  if (
    versione.errore ||
    versione.entita_verificate?.dosaggi_preservati === false ||
    !Array.isArray(versione.versione_facile) ||
    versione.versione_facile.length === 0
  ) {
    return
  }
  try {
    sessionStorage.removeItem(`${PREFISSO_PAYLOAD_LEGACY}${farmacoId}`)
    sessionStorage.removeItem(`${PREFISSO_PAYLOAD_V5}${farmacoId}`)
    sessionStorage.removeItem(`${PREFISSO_PAYLOAD_V6}${farmacoId}`)
    sessionStorage.setItem(
      `${PREFISSO_PAYLOAD}${farmacoId}`,
      JSON.stringify(versione)
    )
  } catch {
    // sessionStorage pieno o non disponibile
  }
}

export function leggiStatoPaginaFarmaco(
  farmacoId: string
): StatoPaginaFarmaco | null {
  try {
    sessionStorage.removeItem(`${PREFISSO_STATO_LEGACY}${farmacoId}`)
    const grezzo = sessionStorage.getItem(`${PREFISSO_STATO}${farmacoId}`)
    if (!grezzo) return null
    const parsed = JSON.parse(grezzo) as Partial<StatoPaginaFarmaco>
    if (parsed.vista !== "semplice" && parsed.vista !== "originale") return null
    return {
      vista: parsed.vista,
    }
  } catch {
    return null
  }
}

export function salvaStatoPaginaFarmaco(
  farmacoId: string,
  stato: StatoPaginaFarmaco
): void {
  try {
    sessionStorage.removeItem(`${PREFISSO_STATO_LEGACY}${farmacoId}`)
    sessionStorage.setItem(
      `${PREFISSO_STATO}${farmacoId}`,
      JSON.stringify({ vista: stato.vista })
    )
  } catch {
    // sessionStorage non disponibile
  }
}

function validaMessaggioSalvato(valore: unknown): valore is MessaggioChatSalvato {
  if (typeof valore !== "object" || valore === null) return false
  const v = valore as Record<string, unknown>
  if (v.ruolo !== "utente" && v.ruolo !== "assistente") return false
  if (typeof v.testo !== "string" || !v.testo.trim()) return false
  return true
}

export function leggiStoricoChat(farmacoId: string): {
  messaggi: MessaggioChatSalvato[]
  sessioneId: string | null
} {
  try {
    const chiave = `${PREFISSO_CHAT}${farmacoId}`
    const grezzo = sessionStorage.getItem(chiave)
    if (!grezzo) return { messaggi: [], sessioneId: null }
    const parsed = JSON.parse(grezzo) as {
      v?: unknown
      sessioneId?: unknown
      messaggi?: unknown
    }
    if (!parsed || parsed.v !== 1 || !Array.isArray(parsed.messaggi)) {
      sessionStorage.removeItem(chiave)
      return { messaggi: [], sessioneId: null }
    }
    const messaggi = parsed.messaggi
      .filter(validaMessaggioSalvato)
      .slice(-MAX_MESSAGGI_CHAT_SALVATI)
    const sessioneId =
      typeof parsed.sessioneId === "string" && parsed.sessioneId.trim()
        ? parsed.sessioneId
        : null
    return { messaggi, sessioneId }
  } catch {
    return { messaggi: [], sessioneId: null }
  }
}

export function salvaStoricoChat(
  farmacoId: string,
  messaggi: MessaggioChatSalvato[],
  sessioneId: string | null
): void {
  try {
    const chiave = `${PREFISSO_CHAT}${farmacoId}`
    if (!messaggi.length) {
      sessionStorage.removeItem(chiave)
      return
    }
    sessionStorage.setItem(
      chiave,
      JSON.stringify({
        v: 1,
        sessioneId,
        messaggi: messaggi.slice(-MAX_MESSAGGI_CHAT_SALVATI),
      })
    )
  } catch {
    // sessionStorage pieno o non disponibile
  }
}
