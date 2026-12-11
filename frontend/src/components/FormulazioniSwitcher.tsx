"use client"

import { useState } from "react"
import Link from "next/link"
import type { FormulazioneItem } from "@/lib/api"

const SOGLIA_COMPATTA = 4
const VISIBILI_COMPATTE = 3

interface FormulazioniSwitcherProps {
  formulazioni: FormulazioneItem[]
  nomeFarmaco: string
}

export function FormulazioniSwitcher({
  formulazioni,
  nomeFarmaco,
}: FormulazioniSwitcherProps) {
  const [espanso, setEspanso] = useState(false)

  if (formulazioni.length <= 1) {
    return null
  }

  const deveTroncare = !espanso && formulazioni.length > SOGLIA_COMPATTA
  let visibili = formulazioni
  if (deveTroncare) {
    const prime = formulazioni.slice(0, VISIBILI_COMPATTE)
    const corrente = formulazioni.find((item) => item.corrente)
    if (corrente && !prime.some((item) => item.id === corrente.id)) {
      visibili = [...prime.slice(0, VISIBILI_COMPATTE - 1), corrente]
    } else {
      visibili = prime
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
            onClick={() => setEspanso((prev) => !prev)}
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
