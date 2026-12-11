"use client"

import { useCallback, useSyncExternalStore } from "react"
import Link from "next/link"
import type { FormulazioneItem } from "@/lib/api"

const SOGLIA_COMPATTA = 4
const VISIBILI_COMPATTE = 3

// Stato di espansione condiviso per gruppo farmaco (prefisso drug_id) così
// navigando tra formulazioni dello stesso medicinale l'elenco resta aperto
// nell'ordine naturale senza richiudersi né scambiare posizione.
const gruppiEspansi = new Set<string>()
const listeners = new Set<() => void>()

function subscribeGruppi(callback: () => void): () => void {
  listeners.add(callback)
  return () => {
    listeners.delete(callback)
  }
}

function toggleGruppoEspanso(gruppoKey: string): void {
  if (gruppiEspansi.has(gruppoKey)) {
    gruppiEspansi.delete(gruppoKey)
  } else {
    gruppiEspansi.add(gruppoKey)
  }
  listeners.forEach((fn) => fn())
}

export function resetFormulazioniEspanso(): void {
  gruppiEspansi.clear()
}

function chiaveGruppo(formulazioni: FormulazioneItem[]): string {
  const primo = formulazioni[0]?.id ?? ""
  return primo.split("_")[0] || primo
}

interface FormulazioniSwitcherProps {
  formulazioni: FormulazioneItem[]
  nomeFarmaco: string
}

export function FormulazioniSwitcher({
  formulazioni,
  nomeFarmaco,
}: FormulazioniSwitcherProps) {
  const gruppoKey = chiaveGruppo(formulazioni)
  const getSnapshot = useCallback(
    () => gruppiEspansi.has(gruppoKey),
    [gruppoKey]
  )
  const espanso = useSyncExternalStore(
    subscribeGruppi,
    getSnapshot,
    () => false
  )

  if (formulazioni.length <= 1) {
    return null
  }

  const deveTroncare = !espanso && formulazioni.length > SOGLIA_COMPATTA
  let visibili = formulazioni
  if (deveTroncare) {
    const correnteIdx = formulazioni.findIndex((item) => item.corrente)
    if (correnteIdx >= VISIBILI_COMPATTE) {
      // Finestra contigua che include la formulazione attiva preservando
      // sempre l'ordine naturale delle formulazioni (nessuno scambio di posto).
      const start = Math.max(
        0,
        Math.min(correnteIdx - 1, formulazioni.length - VISIBILI_COMPATTE)
      )
      visibili = formulazioni.slice(start, start + VISIBILI_COMPATTE)
    } else {
      visibili = formulazioni.slice(0, VISIBILI_COMPATTE)
    }
  }

  return (
    <nav
      aria-label={`Formulazioni di ${nomeFarmaco}`}
      className="mb-5 rounded-xl border border-blue-200 bg-blue-50 p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-bold text-slate-900">
            Stai leggendo la formulazione giusta?
          </h2>
          <p className="mt-0.5 text-sm text-slate-700 leading-relaxed">
            Controlla la scatola: dosaggio e modo d&apos;uso cambiano in base a
            forma e forza.
          </p>
        </div>
        <span className="inline-flex items-center rounded-full border border-blue-300 bg-white px-3 py-1 text-sm font-semibold text-blue-900">
          {formulazioni.length} formulazioni
        </span>
      </div>

      <ul className="mt-3 flex flex-wrap gap-2">
        {visibili.map((item) => (
          <li key={item.id}>
            <Link
              href={`/farmaco/${encodeURIComponent(item.id)}`}
              prefetch={false}
              aria-current={item.corrente ? "page" : undefined}
              title={item.nome}
              className={`inline-flex min-h-[44px] items-center rounded-lg border px-3.5 py-2 text-sm font-semibold transition-colors focus:outline-none focus:ring-2 focus:ring-blue-600 focus:ring-offset-2 ${
                item.corrente
                  ? "border-blue-800 bg-blue-700 text-white"
                  : "border-gray-300 bg-white text-slate-900 hover:border-blue-600 hover:bg-blue-50"
              }`}
            >
              {item.etichetta}
            </Link>
          </li>
        ))}
      </ul>

      {formulazioni.length > SOGLIA_COMPATTA && (
        <div className="mt-3">
          <button
            type="button"
            aria-expanded={espanso}
            onClick={() => toggleGruppoEspanso(gruppoKey)}
            className="inline-flex min-h-[44px] items-center rounded-md border border-blue-300 bg-white px-3.5 py-2 text-sm font-semibold text-blue-900 hover:bg-blue-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
          >
            {espanso
              ? "Mostra meno formulazioni"
              : `Mostra tutte le ${formulazioni.length} formulazioni`}
          </button>
        </div>
      )}
    </nav>
  )
}
