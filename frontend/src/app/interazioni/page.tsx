import { Suspense } from "react"
import type { Metadata } from "next"
import { InterazioniClient } from "./InterazioniClient"

export const metadata: Metadata = {
  title: "Prendo più farmaci — Controllo interazioni",
  description:
    "Confronta da 2 a 6 fogli illustrativi AIFA per verificare principi attivi duplicati e menzioni di possibili interazioni.",
}

export default function InterazioniPage() {
  return (
    <Suspense
      fallback={
        <main
          id="contenuto-principale"
          aria-busy="true"
          className="min-h-screen bg-[#fbfcfe] px-4 py-6"
        >
          <p className="text-sm text-slate-700">
            Sto caricando lo strumento di confronto…
          </p>
        </main>
      }
    >
      <InterazioniClient />
    </Suspense>
  )
}
