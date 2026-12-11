"use client"

import { useEffect } from "react"
import Link from "next/link"

export default function ErrorPage({
  error,
  retry,
  reset,
}: {
  error: unknown
  retry?: () => void
  reset?: () => void
}) {
  useEffect(() => {
    console.error("Errore imprevisto:", error)
  }, [error])

  const riprova = () => {
    if (retry) {
      retry()
    } else if (reset) {
      reset()
    } else {
      window.location.reload()
    }
  }

  return (
    <main
      id="contenuto-principale"
      className="min-h-screen bg-[#fbfcfe] flex flex-col items-center justify-center px-4 py-12 text-center"
    >
      <div
        role="alert"
        className="max-w-md w-full rounded-2xl border-2 border-red-200 bg-white p-8 shadow-sm"
      >
        <h1 className="text-2xl font-bold text-red-900">
          Si è verificato un errore imprevisto
        </h1>
        <p className="mt-3 text-base text-slate-700 leading-relaxed">
          Non è stato possibile completare l&apos;operazione. Puoi riprovare
          subito oppure tornare alla home.
        </p>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={riprova}
            className="inline-flex min-h-[44px] items-center justify-center rounded-lg bg-blue-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:ring-offset-2"
          >
            Riprova
          </button>
          <Link
            href="/"
            className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-gray-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-800 hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-blue-600"
          >
            Torna alla home
          </Link>
        </div>
      </div>
    </main>
  )
}
