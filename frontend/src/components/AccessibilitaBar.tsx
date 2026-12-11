"use client"

import { IconaContrasto } from "@/components/Icone"
import { usePreferenzeAccessibilita } from "@/hooks/usePreferenzeAccessibilita"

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

  const baseBtn =
    "inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-md border border-gray-300 bg-white px-2.5 py-2 text-sm font-semibold text-slate-800 hover:bg-gray-50 disabled:opacity-40 focus:outline-none focus:ring-2 focus:ring-blue-600"

  return (
    <div
      role="group"
      aria-label="Impostazioni di leggibilità"
      className="flex flex-wrap items-center gap-1.5 print:hidden"
    >
      <button
        type="button"
        onClick={riduciTesto}
        disabled={!puoRidurre}
        aria-label="Riduci dimensione testo"
        title="Riduci dimensione testo"
        className={baseBtn}
      >
        A-
      </button>
      <button
        type="button"
        onClick={aumentaTesto}
        disabled={!puoAumentare}
        aria-label="Aumenta dimensione testo"
        title="Aumenta dimensione testo"
        className={baseBtn}
      >
        A+
      </button>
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
