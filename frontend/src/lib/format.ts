import type { FonteCitata } from "./api"

/**
 * Formatta il titolo di una fonte evitando di duplicare `sezione` e `paragrafo`
 * quando coincidono (es. nei blocchi body senza sottosezione H3 dedicata).
 */
export function formattaTitoloFonte(
  fonte: Pick<FonteCitata, "sezione" | "paragrafo">
): string {
  const sezione = (fonte.sezione || "").trim()
  const paragrafo = (fonte.paragrafo || "").trim()
  if (!sezione) return paragrafo
  if (!paragrafo) return sezione
  const sezLower = sezione.toLowerCase()
  const parLower = paragrafo.toLowerCase()
  if (sezLower === parLower || sezLower.endsWith(parLower)) {
    return sezione
  }
  return `${sezione}, ${paragrafo}`
}

const HEADING_INLINE_RE =
  /(^|\n)(Adulti(?: e adolescenti[^\n.]{0,50})?|Bambini(?: di peso[^\n.]{0,40}| di età[^\n.]{0,40})?|Adolescenti|Anziani|Uso nei bambini(?: e negli adolescenti)?|Modo di somministrazione|Durata del trattamento|Insufficienza renale|Insufficienza epatica)\s+(?=(?:La dose|Il dosaggio|I bambini|Gli adulti|Prenda|Assuma|Usi|Somministri|Non superare|In caso))/g

/**
 * Ricompone in sola visualizzazione (guida/scheda) le spezzature tipiche dei PDF AIFA
 * senza alterare i dati o gli offset di citazione del foglio originale.
 */
export function formattaTestoLeggibile(testo: string): string {
  if (!testo) return ""
  let out = testo.replace(/\r\n/g, "\n").trim()

  // 1. Ricongiunge a-capo doppi caduti a metà frase (es. "dopo non meno di 4\n\nore."
  //    o "riduzione\n\ndell'appetito)" o "componenti di questo\n\nmedicinale").
  out = out.replace(
    /([^\n.!?:;])\n{2,}(?=[a-zàèéìòù])/g,
    "$1 "
  )

  // 2. Aggiunge un separatore chiaro dopo intestazioni di fascia inline ("Adulti La dose...").
  out = out.replace(HEADING_INLINE_RE, "$1$2 — ")

  return out
}

export type SegmentoDocumento =
  | { tipo: "testo"; contenuto: string }
  | { tipo: "tabella"; intestazione: string[] | null; righe: string[][] }

const PIPE_SEP_RE = /^\|(?:\s*:?-{2,}:?\s*\|)+\s*$/
const TABELLA_HEADER_WORD_RE =
  /\b(?:PESO|ET[AÀ']|DOSE|DOSAGGIO|GIORNO|GIORNALIERA|POSOLOGIA|FREQUENZA|VOLUME|DILUIZIONE|SOMMINISTRAZION[EI]|COMPRESSE|BUSTINE|SUPPOSTE|GOCCE|ML|MG)\b/
const TABELLA_ROW_KEY_RE =
  /^(?:peso|et[àa']|adulti|bambini|adolescenti|lattanti|neonati|diluizione|volume|soluzione|\d+(?:[.,]\d+)?\s*(?:[-–]\s*\d+(?:[.,]\d+)?)?\s*(?:kg|g|mg|ml|mesi|anni|ore))/i
const TABELLA_VALORE_RE =
  /(?:\b(?:kg|mg|ml|mesi|anni|ore|compress[ae]|bustin[ae]|suppost[ae]|gocc[ei]|volta|ripetere|dose|dosi)\b|\d)/i

function èRigaPipe(riga: string): boolean {
  const t = riga.trim()
  return t.startsWith("|") && t.endsWith("|") && t.split("|").length >= 4
}

function dividiCellePipe(riga: string): string[] {
  return riga
    .trim()
    .slice(1, -1)
    .split("|")
    .map((c) => c.trim())
}

function èIntestazioneTabella(celle: string[]): boolean {
  if (celle.length < 2) return false
  const testo = celle.join(" ")
  if (!TABELLA_HEADER_WORD_RE.test(testo)) return false
  const maiuscole = celle.filter((c) => {
    const lettere = c.replace(/[^A-Za-zÀ-ÖØ-öø-ÿ]/g, "")
    return lettere.length > 0 && lettere === lettere.toUpperCase()
  })
  return maiuscole.length >= Math.ceil(celle.length / 2)
}

function normalizzaRighe(
  intestazione: string[] | null,
  righe: string[][]
): { intestazione: string[] | null; righe: string[][] } {
  const tutte = intestazione ? [intestazione, ...righe] : righe
  const maxCols = Math.max(...tutte.map((r) => r.length), 0)
  const pad = (r: string[]) =>
    r.length < maxCols ? [...r, ...Array<string>(maxCols - r.length).fill("")] : r
  return {
    intestazione: intestazione ? pad(intestazione) : null,
    righe: righe.map(pad),
  }
}

function estraiCelleEmDash(riga: string, consentiDueColonne = false): string[] | null {
  const parti = riga
    .trim()
    .split(" — ")
    .map((p) => p.trim())
    .filter((p) => p.length > 0)
  const minCols = consentiDueColonne ? 2 : 3
  return parti.length >= minCols ? parti : null
}

function estraiCelleSpaziLarghi(riga: string): string[] | null {
  const t = riga.trim()
  if (!t || !/ {5,}/.test(t)) return null
  const celle = t
    .split(/ {5,}/)
    .map((c) => c.trim())
    .filter(Boolean)
  if (celle.length < 3) return null
  if (èIntestazioneTabella(celle)) return celle
  if (
    TABELLA_ROW_KEY_RE.test(celle[0]) &&
    celle.slice(1).some((c) => TABELLA_VALORE_RE.test(c))
  ) {
    return celle
  }
  return null
}

/**
 * Divide un blocco testuale AIFA in paragrafi e tabelle strutturate (Markdown pipe,
 * righe tabellari separate da ` — ` e righe posologiche a colonne) senza rimuovere
 * né alterare alcun carattere o dosaggio del testo originale.
 */
export function analizzaContenutoDocumento(testo: string): SegmentoDocumento[] {
  if (!testo) return []
  const righe = testo.replace(/\r\n/g, "\n").split("\n")
  const segmenti: SegmentoDocumento[] = []
  let bufferTesto: string[] = []

  const svuotaTesto = () => {
    const unito = bufferTesto.join("\n").replace(/^\n+|\n+$/g, "")
    if (unito) {
      segmenti.push({ tipo: "testo", contenuto: unito })
    }
    bufferTesto = []
  }

  let i = 0
  while (i < righe.length) {
    const riga = righe[i]

    // 1. Tabella Markdown pipe (| col1 | col2 | ...)
    if (èRigaPipe(riga)) {
      const gruppo: string[] = []
      while (i < righe.length && èRigaPipe(righe[i])) {
        gruppo.push(righe[i])
        i += 1
      }
      const haSeparatore = gruppo.length >= 2 && PIPE_SEP_RE.test(gruppo[1].trim())
      const righeDati = gruppo
        .filter((r) => !PIPE_SEP_RE.test(r.trim()))
        .map(dividiCellePipe)
      if (righeDati.length > 0) {
        svuotaTesto()
        let intestazione: string[] | null = null
        let corpo = righeDati
        if (
          haSeparatore &&
          righeDati.length >= 2 &&
          (èIntestazioneTabella(righeDati[0]) ||
            !/^\d/.test(righeDati[0][0] ?? ""))
        ) {
          intestazione = righeDati[0]
          corpo = righeDati.slice(1)
        } else if (èIntestazioneTabella(righeDati[0]) && righeDati.length >= 2) {
          intestazione = righeDati[0]
          corpo = righeDati.slice(1)
        }
        const norm = normalizzaRighe(intestazione, corpo)
        segmenti.push({
          tipo: "tabella",
          intestazione: norm.intestazione,
          righe: norm.righe,
        })
      }
      continue
    }

    // 2. Righe tabellari separate da " — " (almeno 3 celle nella prima riga)
    const celleDash = estraiCelleEmDash(riga, false)
    if (celleDash) {
      svuotaTesto()
      const gruppo: string[][] = [celleDash]
      i += 1
      while (i < righe.length) {
        const prox = estraiCelleEmDash(righe[i], true)
        if (!prox) break
        gruppo.push(prox)
        i += 1
      }
      const haHeader = gruppo.length >= 2 && èIntestazioneTabella(gruppo[0])
      const norm = normalizzaRighe(
        haHeader ? gruppo[0] : null,
        haHeader ? gruppo.slice(1) : gruppo
      )
      segmenti.push({
        tipo: "tabella",
        intestazione: norm.intestazione,
        righe: norm.righe,
      })
      continue
    }

    // 3. Righe posologiche/pediatriche a colonne larghe (es. PESO  ETÀ  DOSE  GIORNALIERA)
    const celleSpazi = estraiCelleSpaziLarghi(riga)
    if (celleSpazi) {
      svuotaTesto()
      const gruppo: string[][] = [celleSpazi]
      i += 1
      while (i < righe.length) {
        const prox = estraiCelleSpaziLarghi(righe[i])
        if (!prox) break
        gruppo.push(prox)
        i += 1
      }
      const haHeader = èIntestazioneTabella(gruppo[0])
      const norm = normalizzaRighe(
        haHeader ? gruppo[0] : null,
        haHeader ? gruppo.slice(1) : gruppo
      )
      segmenti.push({
        tipo: "tabella",
        intestazione: norm.intestazione,
        righe: norm.righe,
      })
      continue
    }

    bufferTesto.push(riga)
    i += 1
  }

  svuotaTesto()
  return segmenti
}
