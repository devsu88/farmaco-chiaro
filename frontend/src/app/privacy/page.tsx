import Link from "next/link"
import { SiteFooter } from "@/components/SiteFooter"

export const metadata = {
  title: "Informativa sulla Privacy — Farmaco Chiaro",
  description:
    "Come Farmaco Chiaro gestisce ricerche recenti, preferenze locali e richieste di chat, semplificazione e audio.",
}

export default function PrivacyPage() {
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
          Informativa sulla Privacy
        </h1>

        <section className="rounded-xl border border-gray-200 bg-white p-6 space-y-3 text-base text-slate-800 leading-relaxed">
          <h2 className="text-lg font-semibold text-slate-900">
            Nessun account, nessuna profilazione sanitaria
          </h2>
          <p>
            Farmaco Chiaro non richiede registrazione, non crea profili personali
            e non utilizza cookie pubblicitari o di tracciamento.
          </p>
        </section>

        <section className="rounded-xl border border-gray-200 bg-white p-6 space-y-3 text-base text-slate-800 leading-relaxed">
          <h2 className="text-lg font-semibold text-slate-900">
            Dati salvati solo sul tuo dispositivo
          </h2>
          <p>
            Le preferenze di accessibilità (dimensione del testo e alto
            contrasto), le ultime 3 ricerche recenti e la memoria delle versioni
            facili già aperte sono salvati esclusivamente nella memoria locale
            del browser (<code>localStorage</code> e <code>sessionStorage</code>)
            e non vengono associati alla tua identità. Puoi cancellarli in
            qualsiasi momento dalla home o dalle impostazioni del browser.
          </p>
        </section>

        <section className="rounded-xl border border-gray-200 bg-white p-6 space-y-3 text-base text-slate-800 leading-relaxed">
          <h2 className="text-lg font-semibold text-slate-900">
            Chat, versione facile, sintesi vocale e scheda condivisibile
          </h2>
          <ul className="list-disc pl-5 space-y-2">
            <li>
              <strong>Chat, semplificazione e audio TTS:</strong> le domande
              inviate in chat e il testo del foglio da semplificare o leggere ad
              alta voce vengono elaborati tramite API di modelli AI (OpenRouter)
              per generare la risposta. Non inserire mai dati personali
              identificativi (nome, codice fiscale, numero di telefono) nella
              chat.
            </li>
            <li>
              <strong>Scheda condivisibile:</strong> il link e il codice QR
              contengono solo l&apos;identificativo pubblico del medicinale AIFA
              e non includono alcun dato personale.
            </li>
            <li>
              <strong>Log tecnici:</strong> il server registra metriche tecniche
              anonimizzate (latenza, stato HTTP, contatori token e IP
              pseudonimizzato con hash) al solo scopo di sicurezza e stabilità
              del servizio.
            </li>
          </ul>
        </section>

        <SiteFooter />
      </main>
    </div>
  )
}
