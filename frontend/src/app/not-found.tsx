import Link from "next/link"

export default function NotFound() {
  return (
    <main
      id="contenuto-principale"
      className="min-h-screen bg-[#fbfcfe] flex flex-col items-center justify-center px-4 py-12 text-center"
    >
      <div className="max-w-md w-full rounded-2xl border border-gray-200 bg-white p-8 shadow-sm">
        <p className="text-sm font-semibold uppercase tracking-wider text-blue-700">
          Errore 404
        </p>
        <h1 className="mt-2 text-2xl font-bold text-slate-900">
          Pagina o farmaco non trovato
        </h1>
        <p className="mt-3 text-base text-slate-700 leading-relaxed">
          Non siamo riusciti a trovare il foglio illustrativo richiesto.
          Controlla l&apos;indirizzo oppure cerca il farmaco dalla home.
        </p>
        <Link
          href="/"
          className="mt-6 inline-flex min-h-[44px] items-center justify-center rounded-lg bg-blue-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:ring-offset-2"
        >
          Torna alla ricerca dei farmaci
        </Link>
      </div>
    </main>
  )
}
