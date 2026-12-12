import Link from "next/link"
import { SiteFooter } from "@/components/SiteFooter"

export const metadata = {
  title: "Termini d'uso e Avvertenze — Farmaco Chiaro",
  description:
    "Condizioni d'uso, fonte ufficiale AIFA e limiti del supporto informativo di Farmaco Chiaro.",
}

export default function TerminiPage() {
  return (
    <div className="min-h-screen bg-[#fbfcfe]">
      <header className="border-b border-gray-200 bg-white">
        <div className="mx-auto flex max-w-3xl items-center justify-between px-4 py-4">
          <Link
            href="/"
            className="text-sm font-semibold text-blue-800 underline underline-offset-2 hover:text-blue-950 focus:outline-none focus:ring-2 focus:ring-blue-600 rounded-sm"
          >
            ← Torna a Farmaco Chiaro
          </Link>
        </div>
      </header>

      <main id="contenuto-principale" className="mx-auto max-w-3xl px-4 py-8 space-y-6">
        <h1 className="text-2xl font-bold text-slate-900">
          Termini d&apos;uso e Avvertenze Mediche
        </h1>

        <section className="rounded-xl border border-amber-300 bg-amber-50 p-6 space-y-2 text-base text-amber-950 leading-relaxed">
          <h2 className="text-lg font-semibold">
            Non è un dispositivo medico né un consulto sanitario
          </h2>
          <p>
            Farmaco Chiaro aiuta a leggere i fogli illustrativi ufficiali AIFA e
            a preparare domande per il medico o il farmacista. Non formula
            diagnosi, non prescrive terapie e non sostituisce mai il parere di
            un professionista sanitario. In caso di emergenza medica chiama
            subito il <strong>112</strong> (o 118) o recati al Pronto Soccorso.
          </p>
        </section>

        <section className="rounded-xl border border-gray-200 bg-white p-6 space-y-3 text-base text-slate-800 leading-relaxed">
          <h2 className="text-lg font-semibold text-slate-900">
            Fonte ufficiale e limiti della sintesi
          </h2>
          <ul className="list-disc pl-5 space-y-2">
            <li>
              I testi originali provengono dai fogli illustrativi pubblici
              dell&apos;Agenzia Italiana del Farmaco (AIFA). Fa sempre fede il
              foglio cartaceo contenuto nella confezione del medicinale in tuo
              possesso.
            </li>
            <li>
              La versione facile e le risposte della chat sono generate con
              modelli di intelligenza artificiale a partire dai soli passaggi del
              foglio illustrativo, ma possono omettere sfumature: verifica
              sempre dosaggi e avvertenze nel foglio originale a fianco.
            </li>
            <li>
              Il controllo <em>Prendo più farmaci</em> confronta i principi
              attivi e le menzioni testuali nei fogli AIFA presenti nel
              catalogo: l&apos;assenza di segnalazioni non garantisce assenza di
              interazioni cliniche.
            </li>
          </ul>
        </section>

        <SiteFooter />
      </main>
    </div>
  )
}
