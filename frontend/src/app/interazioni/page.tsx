import { Suspense } from "react"
import type { Metadata } from "next"
import { InterazioniClient } from "./InterazioniClient"
import { PageLoader } from "@/components/PageLoader"

export const metadata: Metadata = {
  title: "Prendo più farmaci — Controllo interazioni",
  description:
    "Confronta da 2 a 6 fogli illustrativi AIFA per verificare principi attivi duplicati e menzioni di possibili interazioni.",
}

export default function InterazioniPage() {
  return (
    <Suspense
      fallback={
        <PageLoader
          variante="interazioni"
          messaggio="Sto caricando lo strumento di confronto…"
        />
      }
    >
      <InterazioniClient />
    </Suspense>
  )
}
