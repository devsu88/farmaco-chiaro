"use client"

import { IconaContrasto } from "@/components/Icone"
import {
  usePreferenzeAccessibilita,
  type DimensioneTesto,
} from "@/hooks/usePreferenzeAccessibilita"

const LIVELLO_TESTO: Record<
  DimensioneTesto,
  { percentuale: string; etichetta: string }
> = {
  normale: { percentuale: "100%", etichetta: "normale" },
  grande: { percentuale: "112%", etichetta: "grande" },
  "molto-grande": { percentuale: "125%", etichetta: "molto grande" },
}

export function AccessibilitaSync() {
  usePreferenzeAccessibilita()
  return null
}

export function AccessibilitaBar({ compatta = false }: { compatta?: boolean }) {
  const {
    preferenze,
    aumentaTesto,
    riduciTesto,
    toggleContrasto,
    puoAumentare,
    puoRidurre,
  } = usePreferenzeAccessibilita()

  const livello = LIVELLO_TESTO[preferenze.testo]
  const baseBtn =
    "inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-md border border-gray-300 bg-white px-2.5 py-2 text-sm font-semibold text-slate-800 hover:bg-gray-50 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-600 disabled:border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-600"

  return (
    <div
      role="group"
      aria-label="Impostazioni di leggibilità"
      className="flex flex-wrap items-center gap-1.5 print:hidden"
    >
      <div className="inline-flex items-center rounded-md border border-gray-300 bg-white">
        <button
          type="button"
          onClick={riduciTesto}
          disabled={!puoRidurre}
          aria-label="Riduci dimensione testo"
          title={
            puoRidurre
              ? "Riduci dimensione testo"
              : "Dimensione minima raggiunta (100%)"
          }
          className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-l-md px-2.5 py-2 text-sm font-semibold text-slate-800 hover:bg-gray-50 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-600 focus:outline-none focus:ring-2 focus:ring-inset focus:ring-blue-600"
        >
          A-
        </button>
        <span
          aria-live="polite"
          aria-label={`Dimensione testo: ${livello.percentuale} (${livello.etichetta})`}
          title={`Dimensione testo: ${livello.etichetta}`}
          className="inline-flex min-h-[44px] items-center border-x border-gray-200 px-2 text-xs font-semibold tabular-nums text-slate-700"
        >
          {livello.percentuale}
        </span>
        <button
          type="button"
          onClick={aumentaTesto}
          disabled={!puoAumentare}
          aria-label="Aumenta dimensione testo"
          title={
            puoAumentare
              ? "Aumenta dimensione testo"
              : "Dimensione massima raggiunta (125%)"
          }
          className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-r-md px-2.5 py-2 text-sm font-semibold text-slate-800 hover:bg-gray-50 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-600 focus:outline-none focus:ring-2 focus:ring-inset focus:ring-blue-600"
        >
          A+
        </button>
      </div>
      <button
        type="button"
        onClick={toggleContrasto}
        aria-pressed={preferenze.contrasto}
        aria-label={
          preferenze.contrasto
            ? "Disattiva alto contrasto"
            : "Attiva alto contrasto"
        }
        className={baseBtn}
      >
        <IconaContrasto size={16} aria-hidden="true" />
        {!compatta && (
          <span>
            {preferenze.contrasto ? "Contrasto normale" : "Alto contrasto"}
          </span>
        )}
      </button>
    </div>
  )
}
