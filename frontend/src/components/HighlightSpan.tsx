"use client"

interface HighlightSpanProps {
  testo: string
  evidenzia: string | null
  classeBase?: string
  classeEvidenzia?: string
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

function trovaIntervallo(testo: string, evidenzia: string): [number, number] | null {
  const pulito = evidenzia.trim()
  if (!pulito) return null

  const indice = testo.toLowerCase().indexOf(pulito.toLowerCase())
  if (indice !== -1) {
    return [indice, indice + pulito.length]
  }

  // Fallback tollerante a spazi multipli e a-capo tra citazione e blocco originale.
  const parole = pulito.split(/\s+/).filter(Boolean)
  if (parole.length === 0) return null
  const pattern = parole.map(escapeRegExp).join("\\s+")
  try {
    const match = new RegExp(pattern, "i").exec(testo)
    if (match && match.index >= 0) {
      return [match.index, match.index + match[0].length]
    }
  } catch {
    return null
  }
  return null
}

export function HighlightSpan({
  testo,
  evidenzia,
  classeBase = "",
  classeEvidenzia = "bg-yellow-200",
}: HighlightSpanProps) {
  if (!evidenzia || evidenzia.trim() === "") {
    return <span className={classeBase}>{testo}</span>
  }

  const intervallo = trovaIntervallo(testo, evidenzia)
  if (!intervallo) {
    return <span className={classeBase}>{testo}</span>
  }

  const [inizio, fine] = intervallo
  const prima = testo.slice(0, inizio)
  const parteEvidenziata = testo.slice(inizio, fine)
  const dopo = testo.slice(fine)

  return (
    <span className={classeBase}>
      {prima}
      <mark className={`${classeEvidenzia} rounded px-0.5 text-gray-950`}>
        {parteEvidenziata}
      </mark>
      {dopo}
    </span>
  )
}