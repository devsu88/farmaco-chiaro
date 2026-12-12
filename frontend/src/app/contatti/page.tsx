import Link from "next/link"
import { SiteFooter } from "@/components/SiteFooter"

export const metadata = {
  title: "Contatti e Segnalazioni — Farmaco Chiaro",
  description:
    "Come segnalare errori tecnici sui fogli o reazioni avverse tramite il portale ufficiale AIFA.",
}

export default function ContattiPage() {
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
          Contatti e Segnalazioni
        </h1>

        <section className="rounded-xl border border-red-300 bg-red-50 p-6 space-y-2 text-base text-red-950 leading-relaxed">
          <h2 className="text-lg font-semibold">Emergenze o dubbi clinici</h2>
          <p>
            Non possiamo fornire consigli medici o risposte su terapie
            personali. Per un dubbio su un medicinale rivolgiti al tuo medico o
            farmacista; per sintomi gravi o emergenze chiama subito il{" "}
            <a
              href="tel:112"
              className="font-bold underline underline-offset-2"
            >
              112
            </a>
            .
          </p>
        </section>

        <section className="rounded-xl border border-gray-200 bg-white p-6 space-y-3 text-base text-slate-800 leading-relaxed">
          <h2 className="text-lg font-semibold text-slate-900">
            Segnalazione di effetti indesiderati (AIFA)
          </h2>
          <p>
            Se sospetti una reazione avversa a un medicinale puoi segnalarla
            direttamente sul portale ufficiale di farmacovigilanza AIFA:{" "}
            <a
              href="https://www.aifa.gov.it/content/segnalazioni-reazioni-avverse"
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold text-blue-800 underline underline-offset-2 hover:text-blue-950"
            >
              aifa.gov.it/content/segnalazioni-reazioni-avverse
            </a>
            .
          </p>
        </section>

        <section className="rounded-xl border border-gray-200 bg-white p-6 space-y-3 text-base text-slate-800 leading-relaxed">
          <h2 className="text-lg font-semibold text-slate-900">
            Segnalazioni tecniche sul progetto
          </h2>
          <p>
            Farmaco Chiaro è un progetto open-source. Puoi segnalare bug,
            problemi di accessibilità o errori di formattazione aprendo una
            segnalazione sul repository GitHub:{" "}
            <a
              href="https://github.com/devsu88/farmaco-chiaro/issues"
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold text-blue-800 underline underline-offset-2 hover:text-blue-950"
            >
              github.com/devsu88/farmaco-chiaro/issues
            </a>
            .
          </p>
        </section>

        <SiteFooter />
      </main>
    </div>
  )
}
