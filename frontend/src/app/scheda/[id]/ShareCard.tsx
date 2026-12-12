"use client"

import { useEffect, useState, useSyncExternalStore } from "react"
import Link from "next/link"
import QRCode from "qrcode"
import { api, type SchedaResponse } from "@/lib/api"
import { formattaTestoLeggibile } from "@/lib/format"
import { AccessibilitaBar } from "@/components/AccessibilitaBar"
import { SiteFooter } from "@/components/SiteFooter"

function subscribeNoop() {
  return () => {}
}

function getCanonicalUrlSnapshot(): string {
  if (typeof window === "undefined") return ""
  return `${window.location.origin}${window.location.pathname}`
}

function getEmptyServerSnapshot(): string {
  return ""
}

function getCanNativeShareSnapshot(): boolean {
  return typeof navigator !== "undefined" && typeof navigator.share === "function"
}

function getCanNativeShareServerSnapshot(): boolean {
  return false
}

function Sezione({
  titolo,
  testo,
  icona,
}: {
  titolo: string
  testo: string
  icona: string
}) {
  const contenuto = formattaTestoLeggibile(testo)
  return (
    <section className="border border-gray-200 rounded-xl p-4 bg-white break-inside-avoid print:break-inside-avoid print:border-gray-400">
      <h2 className="text-sm font-semibold text-green-800 uppercase tracking-wide mb-2 print:text-black">
        <span aria-hidden="true" className="mr-2">
          {icona}
        </span>
        {titolo}
      </h2>
      {contenuto ? (
        <p className="text-base text-gray-900 leading-relaxed whitespace-pre-line">
          {contenuto}
        </p>
      ) : (
        <p className="text-sm text-amber-950 bg-amber-50 border border-amber-300 rounded-lg p-3 leading-relaxed">
          Questa informazione non è stata estratta automaticamente dal foglio
          illustrativo. Consulti il foglio originale o chieda al medico o al
          farmacista.
        </p>
      )}
    </section>
  )
}

export function ShareCard({
  farmacoId,
  initialScheda = null,
}: {
  farmacoId: string
  initialScheda?: SchedaResponse | null
}) {
  const hasInitial = Boolean(
    initialScheda && initialScheda.farmaco_id === farmacoId
  )
  const [prevFarmacoId, setPrevFarmacoId] = useState(farmacoId)
  const [scheda, setScheda] = useState<SchedaResponse | null>(
    hasInitial ? initialScheda : null
  )
  const [qr, setQr] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(!hasInitial)
  const [copiato, setCopiato] = useState(false)

  if (prevFarmacoId !== farmacoId) {
    setPrevFarmacoId(farmacoId)
    setError(null)
    setCopiato(false)
    setScheda(hasInitial ? initialScheda : null)
    setLoading(!hasInitial)
  }

  const url = useSyncExternalStore(
    subscribeNoop,
    getCanonicalUrlSnapshot,
    getEmptyServerSnapshot
  )
  const canNativeShare = useSyncExternalStore(
    subscribeNoop,
    getCanNativeShareSnapshot,
    getCanNativeShareServerSnapshot
  )

  useEffect(() => {
    if (hasInitial) return

    const controller = new AbortController()
    api
      .getScheda(farmacoId, controller.signal)
      .then((risultato) => {
        if (!controller.signal.aborted) setScheda(risultato)
      })
      .catch((err) => {
        if (controller.signal.aborted) return
        setError(
          err instanceof Error ? err.message : "Scheda non disponibile"
        )
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => {
      controller.abort()
    }
  }, [farmacoId, hasInitial])

  useEffect(() => {
    if (!url) return
    let cancelled = false
    QRCode.toString(url, { type: "svg", width: 180, margin: 1 })
      .then((svg) => {
        if (cancelled) return
        setQr(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`)
      })
      .catch(() => {
        if (!cancelled) setQr(null)
      })
    return () => {
      cancelled = true
    }
  }, [url])

  const condividi = async () => {
    if (!scheda || !canNativeShare) return
    const testo = `${scheda.nome}: scheda semplice con le informazioni principali e le fonti AIFA.`
    try {
      await navigator.share({ title: scheda.nome, text: testo, url })
    } catch {
      // L'utente ha annullato: nessun errore da mostrare.
    }
  }

  const copiaLink = async () => {
    if (!url) return
    try {
      await navigator.clipboard.writeText(url)
      setCopiato(true)
      window.setTimeout(() => setCopiato(false), 3000)
    } catch {
      setCopiato(false)
    }
  }

  if (loading) {
    return (
      <main
        id="contenuto-principale"
        className="min-h-screen flex flex-col items-center justify-center p-8"
      >
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-700 mb-4" />
        <p className="text-gray-800">Preparo la scheda...</p>
      </main>
    )
  }

  if (error || !scheda) {
    return (
      <main
        id="contenuto-principale"
        className="min-h-screen flex flex-col items-center justify-center p-8"
      >
        <div
          role="alert"
          className="max-w-md bg-red-50 border border-red-300 rounded-xl p-6"
        >
          <h1 className="text-lg font-bold text-red-900 mb-2">
            Scheda non disponibile
          </h1>
          <p className="text-sm text-red-900 mb-4">{error}</p>
          <Link
            href={`/farmaco/${farmacoId}`}
            className="inline-flex min-h-[44px] items-center px-4 py-2 bg-blue-700 text-white text-sm font-semibold rounded-lg hover:bg-blue-800 focus:outline-none focus:ring-2 focus:ring-blue-600"
          >
            Torna al foglio illustrativo
          </Link>
        </div>
      </main>
    )
  }

  const messaggioWhatsApp = encodeURIComponent(
    `${scheda.nome} — scheda semplice con le informazioni principali e le fonti AIFA: ${url}`
  )
  const sezioniCitate = Array.from(
    new Set(scheda.fonti.map((f) => f.sezione).filter(Boolean))
  )

  return (
    <div className="min-h-screen bg-gray-50 print:bg-white">
      <header className="bg-white border-b border-gray-200 print:hidden">
        <div className="max-w-5xl mx-auto px-4 py-3 flex flex-wrap items-center justify-between gap-2">
          <Link
            href={`/farmaco/${farmacoId}`}
            className="inline-flex min-h-[44px] items-center text-sm font-medium text-slate-800 underline underline-offset-2 focus:outline-none focus:ring-2 focus:ring-blue-600 rounded px-1"
          >
            ← Torna al foglio
          </Link>
          <div className="flex flex-wrap items-center gap-2">
            <AccessibilitaBar compatta />
            {canNativeShare && (
              <button
                type="button"
                onClick={() => void condividi()}
                className="inline-flex min-h-[44px] items-center px-3.5 py-2 text-sm font-semibold bg-blue-700 text-white rounded-md hover:bg-blue-800 focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                Condividi
              </button>
            )}
            <button
              type="button"
              onClick={() => void copiaLink()}
              className="inline-flex min-h-[44px] items-center px-3.5 py-2 text-sm font-semibold border border-gray-300 bg-white text-gray-800 rounded-md hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              {copiato ? "Link copiato" : "Copia link"}
            </button>
            <a
              href={`https://wa.me/?text=${messaggioWhatsApp}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[44px] items-center px-3.5 py-2 text-sm font-semibold bg-green-700 text-white rounded-md hover:bg-green-800 focus:outline-none focus:ring-2 focus:ring-green-600"
            >
              WhatsApp
            </a>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex min-h-[44px] items-center px-3.5 py-2 text-sm font-semibold border border-gray-300 bg-white text-gray-800 rounded-md hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              Stampa
            </button>
          </div>
        </div>
        <span className="sr-only" aria-live="polite">
          {copiato ? "Indirizzo della scheda copiato negli appunti" : ""}
        </span>
      </header>

      <main
        id="contenuto-principale"
        className="max-w-5xl mx-auto px-4 py-8 space-y-4 print:py-2"
      >
        <div className="bg-white border border-green-300 rounded-2xl p-6 break-inside-avoid print:break-inside-avoid print:border-gray-400">
          <h1 className="text-3xl font-bold text-green-900 print:text-black">
            {scheda.nome}
          </h1>
          <p className="text-sm text-gray-700 mt-1">
            Principio attivo: {scheda.principio_attivo}
          </p>
          <p className="text-sm text-gray-600 mt-2">{scheda.documento}</p>
        </div>

        <Sezione
          titolo="A cosa serve"
          icona="ℹ️"
          testo={scheda.a_cosa_serve}
        />
        <Sezione
          titolo="Come si prende"
          icona="💊"
          testo={scheda.come_si_prende}
        />
        <Sezione
          titolo="Cosa non fare"
          icona="🚫"
          testo={scheda.cosa_non_fare}
        />
        {scheda.sezioni_parziali?.includes("cosa_non_fare") && (
          <p className="-mt-2 px-1 text-sm text-amber-900">
            Il foglio illustrativo riporta altre controindicazioni o avvertenze:
            consulta il foglio originale completo per l&apos;elenco integrale.
          </p>
        )}
        <Sezione
          titolo="Quando chiamare il medico"
          icona="📞"
          testo={scheda.quando_medico}
        />
        {scheda.sezioni_parziali?.includes("quando_medico") && (
          <p className="-mt-2 px-1 text-sm text-amber-900">
            Il foglio illustrativo riporta altri segnali o effetti indesiderati:
            consulta il foglio originale completo per l&apos;elenco integrale.
          </p>
        )}
        <Sezione
          titolo={
            scheda.dose_dimenticata_trovata
              ? "Se dimentica una dose"
              : "Se dimentica una dose (indicazione generale)"
          }
          icona="⏰"
          testo={scheda.dose_dimenticata}
        />
        {!scheda.dose_dimenticata_trovata && (
          <p className="-mt-2 px-1 text-sm text-amber-900">
            Il foglio illustrativo non riporta una regola specifica per la dose
            dimenticata: questo è un consiglio generale di sicurezza.
          </p>
        )}

        <div className="bg-white border border-gray-200 rounded-2xl p-6 flex flex-col sm:flex-row items-center gap-5 break-inside-avoid print:break-inside-avoid print:border-gray-400">
          {qr ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={qr}
              alt="Codice QR per aprire questa scheda"
              width={180}
              height={180}
              className="rounded shrink-0"
            />
          ) : (
            <div className="w-[180px] h-[180px] bg-gray-100 rounded flex items-center justify-center text-sm text-gray-600 shrink-0">
              QR non disponibile
            </div>
          )}
          <div>
            <h2 className="font-semibold text-gray-900 mb-1">
              Porta la scheda con te
            </h2>
            <p className="text-sm text-gray-700 leading-relaxed">
              Inquadra il QR con un altro telefono, oppure invia il link. La
              scheda è pubblica e non contiene dati personali.
            </p>
            {url && (
              <p className="text-sm text-gray-600 mt-2 break-all">{url}</p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap gap-2 print:hidden">
          <Link
            href={`/farmaco/${farmacoId}`}
            className="inline-flex min-h-[44px] items-center px-4 py-2.5 bg-blue-700 text-white rounded-lg text-sm font-semibold hover:bg-blue-800 focus:outline-none focus:ring-2 focus:ring-blue-600"
          >
            Apri il foglio illustrativo originale
          </Link>
          <Link
            href={`/farmaco/${farmacoId}/guida`}
            className="inline-flex min-h-[44px] items-center px-4 py-2.5 border border-gray-300 bg-white rounded-lg text-sm font-semibold text-gray-800 hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-blue-600"
          >
            Percorso guidato
          </Link>
        </div>

        <SiteFooter
          disclaimer={scheda.disclaimer}
          className="break-inside-avoid print:break-inside-avoid"
        >
          <p className="text-sm text-gray-600 leading-relaxed">
            I testi delle sezioni principali sono riportati dal foglio
            illustrativo AIFA; le indicazioni generali di sicurezza sono
            segnalate. Fonti AIFA citate:{" "}
            {scheda.fonti.length === 1
              ? "1 passaggio"
              : `${scheda.fonti.length} passaggi`}
            {sezioniCitate.length > 0
              ? ` da ${sezioniCitate.length} ${
                  sezioniCitate.length === 1 ? "sezione" : "sezioni"
                } (${sezioniCitate.join(" · ")}).`
              : "."}
          </p>
        </SiteFooter>
      </main>
    </div>
  )
}
