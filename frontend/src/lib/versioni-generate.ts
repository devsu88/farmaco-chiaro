import type { FonteCitata, SimplifyResponse } from "./api"

// Registro locale dei farmaci per cui l'utente ha già generato la versione facile,
// più cache di sessione del payload e dello stato pagina per ripristino immediato
// tornando da guida o scheda condivisibile senza mostrare "Sto generando...".

const CHIAVE = "fc-versioni-generate"
const PREFISSO_PAYLOAD = "fc-versione-payload:"
const PREFISSO_STATO = "fc-pagina-stato:"

export interface StatoPaginaFarmaco {
  vista: "semplice" | "originale"
  fonteEvidenziata: FonteCitata | null
  scrollY: number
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
    const grezzo = sessionStorage.getItem(`${PREFISSO_PAYLOAD}${farmacoId}`)
    if (!grezzo) return null
    const parsed = JSON.parse(grezzo) as SimplifyResponse
    if (
      parsed &&
      !parsed.errore &&
      Array.isArray(parsed.versione_facile) &&
      parsed.versione_facile.length > 0
    ) {
      return { ...parsed, cached: true }
    }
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
    !Array.isArray(versione.versione_facile) ||
    versione.versione_facile.length === 0
  ) {
    return
  }
  try {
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
    const grezzo = sessionStorage.getItem(`${PREFISSO_STATO}${farmacoId}`)
    if (!grezzo) return null
    const parsed = JSON.parse(grezzo) as Partial<StatoPaginaFarmaco>
    if (parsed.vista !== "semplice" && parsed.vista !== "originale") return null
    return {
      vista: parsed.vista,
      fonteEvidenziata: parsed.fonteEvidenziata ?? null,
      scrollY: typeof parsed.scrollY === "number" ? parsed.scrollY : 0,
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
    sessionStorage.setItem(
      `${PREFISSO_STATO}${farmacoId}`,
      JSON.stringify(stato)
    )
  } catch {
    // sessionStorage non disponibile
  }
}
