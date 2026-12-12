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
