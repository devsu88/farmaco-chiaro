"use client"

import { useEffect, useRef, useState } from "react"
import Link from "next/link"
import { api, type GuidaResponse } from "@/lib/api"
import { scrollBehaviorPreferito } from "@/lib/motion"
import {
  IconaArrowLeft,
  IconaArrowRight,
  IconaCheckCircle,
  IconaContrasto,
  IconaGuida,
  IconaShare,
  IconaTestoGrande,
  IconaVolume2,
} from "@/components/Icone"
import { Skeleton } from "@/components/Skeleton"
import { usePreferenzeAccessibilita } from "@/hooks/usePreferenzeAccessibilita"
import { useTTS } from "@/hooks/useTTS"

export function GuidedMode({
  farmacoId,
  initialGuida = null,
}: {
  farmacoId: string
  initialGuida?: GuidaResponse | null
}) {
  const hasInitial = Boolean(initialGuida && initialGuida.farmaco_id === farmacoId)
  const [prevFarmacoId, setPrevFarmacoId] = useState(farmacoId)
  const [guida, setGuida] = useState<GuidaResponse | null>(
    hasInitial ? initialGuida : null
  )
  const [indice, setIndice] = useState(0)
  const [loading, setLoading] = useState(!hasInitial)
  const [error, setError] = useState<string | null>(null)
  const { preferenze, impostaTesto, toggleContrasto } =
    usePreferenzeAccessibilita()
  const contrasto = preferenze.contrasto
  const testoGrande = preferenze.testo !== "normale"
  const titoloRef = useRef<HTMLHeadingElement>(null)
  const { speak, stop, speaking, loading: ttsLoading, error: ttsError } = useTTS()

  if (prevFarmacoId !== farmacoId) {
    setPrevFarmacoId(farmacoId)
    setIndice(0)
    setError(null)
    setGuida(hasInitial ? initialGuida : null)
    setLoading(!hasInitial)
  }

  useEffect(() => {
    stop()
    if (hasInitial) return

    const controller = new AbortController()
    api
      .getGuida(farmacoId, controller.signal)
      .then((risultato) => {
        if (!controller.signal.aborted) setGuida(risultato)
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setError(
            err instanceof Error ? err.message : "Guida non disponibile"
          )
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => {
      controller.abort()
    }
  }, [farmacoId, hasInitial, stop])

  useEffect(() => {
    titoloRef.current?.focus({ preventScroll: true })
  }, [indice, guida])

  if (loading) {
    return (
      <main
        id="contenuto-principale"
        aria-busy="true"
        className="min-h-screen bg-[#fbfcfe] flex flex-col items-center justify-center p-8"
      >
        <Skeleton className="h-8 w-48 mb-6" />
        <Skeleton className="h-72 w-full max-w-5xl" />
        <p className="sr-only">Preparo il percorso guidato...</p>
      </main>
    )
  }

  if (error || !guida) {
    return (
      <main
        id="contenuto-principale"
        className="min-h-screen bg-[#fbfcfe] flex flex-col items-center justify-center p-8"
      >
        <div
          role="alert"
          className="max-w-md bg-white border border-gray-200 border-l-[3px] border-l-red-600 rounded-md p-6"
        >
          <h1 className="text-lg font-semibold text-red-900 mb-2">
            Guida non disponibile
          </h1>
          <p className="text-sm text-red-800 mb-4">{error}</p>
          <Link
            href={`/farmaco/${farmacoId}`}
            className="inline-flex min-h-[44px] items-center gap-1.5 border-b-2 border-blue-700 pb-0.5 text-sm font-semibold uppercase tracking-wider text-blue-800 hover:text-blue-900 focus:outline-none focus:ring-2 focus:ring-blue-500 rounded-sm"
          >
            <IconaArrowLeft size={14} aria-hidden="true" />
            Torna al foglio illustrativo
          </Link>
        </div>
      </main>
    )
  }

  const schermate = guida.schermate
  const riepilogo = indice >= schermate.length
  const schermata = riepilogo ? null : schermate[indice]
  const totale = schermate.length + 1
  const passo = indice + 1
  const testoSchermata = schermata
    ? [schermata.titolo, ...schermata.testi].join(" ")
    : ["Riepilogo", ...guida.riepilogo].join(" ")

  const classiContenitore = contrasto
    ? "bg-black text-yellow-100"
    : "bg-[#fbfcfe] text-gray-900"
  const classiCard = contrasto
    ? "bg-black border-yellow-300 text-yellow-100"
    : "bg-white border-gray-200 text-gray-900"
  const classiTesto = testoGrande ? "text-2xl md:text-3xl" : "text-lg md:text-xl"
  const classiAzioneAscolta = contrasto
    ? "border-yellow-300 text-yellow-200"
    : "border-green-700 text-green-800"
  const classiEtichettaTecnica = contrasto
    ? "text-yellow-200"
    : "text-gray-600"
  const classiPulsantiAccessibilita = contrasto
    ? "border-yellow-300 bg-black text-yellow-100 hover:bg-yellow-300 hover:text-black"
    : "border-gray-300 bg-white text-gray-800 hover:bg-gray-50"
  const classiPulsanteAvanti = contrasto
    ? "bg-yellow-300 text-black hover:bg-yellow-200"
    : "bg-gray-900 text-white hover:bg-gray-800"
  const classiPulsanteIndietro = contrasto
    ? "border border-yellow-300 text-yellow-100 hover:bg-yellow-300 hover:text-black"
    : "border border-gray-300 text-gray-800 hover:bg-gray-100"
  const classiLinkTorna = contrasto
    ? "border-yellow-300 text-yellow-200 hover:text-yellow-100"
    : "border-blue-700 text-blue-800 hover:text-blue-900"
  const classiErroreTts = contrasto
    ? "text-yellow-200 bg-black border border-yellow-300 px-3 py-2 rounded"
    : "text-red-700"
  const classiIconaSchermata = contrasto ? "text-yellow-200" : "text-blue-700"

  const vaiA = (nuovoIndice: number) => {
    stop()
    setIndice(Math.max(0, Math.min(nuovoIndice, totale - 1)))
    window.scrollTo({ top: 0, behavior: scrollBehaviorPreferito() })
  }

  return (
    <div className={`min-h-screen ${classiContenitore}`}>
      <header
        className={`border-b sticky top-0 z-20 ${
          contrasto ? "bg-black border-yellow-300" : "bg-white border-gray-200"
        }`}
      >
        <div className="max-w-5xl mx-auto px-4 py-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-3">
            <Link
              href={`/farmaco/${farmacoId}`}
              className={`inline-flex min-h-[44px] items-center gap-1.5 border-b-2 pb-0.5 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500 rounded-sm ${classiLinkTorna}`}
            >
              <IconaArrowLeft size={16} aria-hidden="true" />
              Torna al foglio
            </Link>
            <span className="text-sm font-semibold">{guida.nome}</span>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => impostaTesto(testoGrande ? "normale" : "grande")}
              aria-pressed={testoGrande}
              className={`inline-flex min-h-[44px] items-center gap-1.5 border px-3 py-2 text-sm font-semibold rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 ${classiPulsantiAccessibilita}`}
            >
              <IconaTestoGrande size={16} aria-hidden="true" />
              {testoGrande ? "Testo normale" : "Testo grande"}
            </button>
            <button
              type="button"
              onClick={toggleContrasto}
              aria-pressed={contrasto}
              className={`inline-flex min-h-[44px] items-center gap-1.5 border px-3 py-2 text-sm font-semibold rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 ${classiPulsantiAccessibilita}`}
            >
              <IconaContrasto size={16} aria-hidden="true" />
              {contrasto ? "Contrasto normale" : "Alto contrasto"}
            </button>
          </div>
        </div>
        <div
          className={`h-2 ${contrasto ? "bg-gray-900 border-t border-yellow-300/60" : "bg-gray-200"}`}
          role="progressbar"
          aria-valuenow={passo}
          aria-valuemin={1}
          aria-valuemax={totale}
          aria-label="Avanzamento del percorso"
        >
          <div
            className={`h-2 transition-all ${contrasto ? "bg-yellow-300" : "bg-blue-700"}`}
            style={{ width: `${(passo / totale) * 100}%` }}
          />
        </div>
      </header>

      <main id="contenuto-principale" className="max-w-5xl mx-auto px-4 py-8">
        <p
          className={`text-sm font-semibold uppercase tracking-wider mb-2 ${classiEtichettaTecnica}`}
        >
          Passo {passo} di {totale}
        </p>

        <section
          className={`rounded-md border p-6 md:p-10 ${classiCard}`}
        >
          {schermata ? (
            <>
              <div className="mb-4" aria-hidden="true">
                <IconaGuida nome={schermata.icona} size={32} className={classiIconaSchermata} />
              </div>
              <h1
                ref={titoloRef}
                tabIndex={-1}
                className="text-3xl md:text-4xl font-bold mb-4 outline-none"
              >
                {schermata.titolo}
              </h1>
              <p className={`${classiTesto} leading-relaxed whitespace-pre-line`}>
                {schermata.testi.join("\n\n")}
              </p>

              {schermata.troncato && (
                <div
                  role="note"
                  className={`mt-4 rounded-md border p-3.5 text-sm leading-relaxed ${
                    contrasto
                      ? "border-yellow-300 bg-black text-yellow-200"
                      : "border-amber-300 bg-amber-50 text-amber-950"
                  }`}
                >
                  Nel foglio illustrativo originale ci sono altre avvertenze:{" "}
                  <Link
                    href={`/farmaco/${farmacoId}`}
                    className="underline underline-offset-2 font-semibold"
                  >
                    apri il foglio completo per leggerle tutte
                  </Link>
                  .
                </div>
              )}

              <div className="mt-6 flex flex-wrap items-center gap-4">
                <button
                  type="button"
                  onClick={() => speak(testoSchermata)}
                  disabled={ttsLoading}
                  className={`inline-flex min-h-[44px] items-center gap-1.5 border-b-2 px-1 py-2 text-sm font-semibold uppercase tracking-wider hover:opacity-80 disabled:opacity-60 focus:outline-none focus:ring-2 focus:ring-green-500 rounded-sm ${classiAzioneAscolta}`}
                >
                  <IconaVolume2 size={16} aria-hidden="true" />
                  {ttsLoading ? "Preparo l'audio..." : speaking ? "Riascolta" : "Ascolta"}
                </button>
                {(speaking || ttsLoading) && (
                  <button
                    type="button"
                    onClick={stop}
                    className={`min-h-[44px] px-4 py-2 border rounded-md text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-gray-400 ${classiPulsanteIndietro}`}
                  >
                    Ferma
                  </button>
                )}
              </div>
              {ttsError && (
                <p role="alert" className={`text-sm mt-3 ${classiErroreTts}`}>
                  {ttsError}
                </p>
              )}

              {schermata.fonti.map((fonte, posizione) => (
                <details
                  key={`${fonte.blocco_id ?? "fonte"}-${posizione}`}
                  className={`mt-6 rounded-md border p-4 text-sm ${
                    contrasto ? "border-yellow-300 bg-black" : "border-gray-200 bg-gray-50"
                  }`}
                >
                  <summary className="cursor-pointer font-semibold py-1">
                    Vedi la fonte nel foglio illustrativo
                  </summary>
                  <blockquote className="mt-3 italic border-l-2 border-gray-400 pl-3">
                    “{fonte.testo_evidenziato}”
                  </blockquote>
                  <p className={`mt-2 text-sm ${classiEtichettaTecnica}`}>
                    {fonte.sezione}
                    {fonte.paragrafo ? `, ${fonte.paragrafo}` : ""}
                  </p>
                  {fonte.blocco_id && (
                    <Link
                      href={`/farmaco/${farmacoId}?fonte=${encodeURIComponent(
                        fonte.blocco_id
                      )}`}
                      className="inline-flex min-h-[44px] items-center mt-2 underline underline-offset-2 font-semibold"
                    >
                      Apri nel foglio originale
                    </Link>
                  )}
                </details>
              ))}
            </>
          ) : (
            <>
              <div className="mb-4" aria-hidden="true">
                <IconaCheckCircle size={32} className={contrasto ? "text-yellow-200" : "text-green-700"} />
              </div>
              <h1
                ref={titoloRef}
                tabIndex={-1}
                className="text-3xl md:text-4xl font-bold mb-4 outline-none"
              >
                Riepilogo
              </h1>
              <ul className={`${classiTesto} space-y-3 list-disc pl-6`}>
                {guida.riepilogo.map((frase, i) => (
                  <li key={`${i}-${frase}`}>{frase}</li>
                ))}
              </ul>

              <div className="mt-8 flex flex-wrap items-center gap-4">
                <button
                  type="button"
                  onClick={() => speak(testoSchermata)}
                  disabled={ttsLoading}
                  className={`inline-flex min-h-[44px] items-center gap-1.5 border-b-2 px-1 py-2 text-sm font-semibold uppercase tracking-wider hover:opacity-80 disabled:opacity-60 focus:outline-none focus:ring-2 focus:ring-green-500 rounded-sm ${classiAzioneAscolta}`}
                >
                  <IconaVolume2 size={16} aria-hidden="true" />
                  {ttsLoading ? "Preparo l'audio..." : speaking ? "Riascolta" : "Ascolta tutto"}
                </button>
                {(speaking || ttsLoading) && (
                  <button
                    type="button"
                    onClick={stop}
                    className={`min-h-[44px] px-4 py-2 border rounded-md text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-gray-400 ${classiPulsanteIndietro}`}
                  >
                    Ferma
                  </button>
                )}
                <Link
                  href={`/scheda/${farmacoId}`}
                  className={`inline-flex min-h-[44px] items-center gap-1.5 border-b-2 px-1 py-2 text-sm font-semibold uppercase tracking-wider hover:opacity-80 focus:outline-none focus:ring-2 focus:ring-blue-500 rounded-sm ${classiLinkTorna}`}
                >
                  <IconaShare size={16} aria-hidden="true" />
                  Invia a un familiare
                </Link>
              </div>
              {ttsError && (
                <p role="alert" className={`text-sm mt-3 ${classiErroreTts}`}>
                  {ttsError}
                </p>
              )}
            </>
          )}
        </section>

        <nav
          aria-label="Navigazione percorso guidato"
          className="mt-6 flex items-center justify-between gap-3"
        >
          <button
            type="button"
            onClick={() => vaiA(indice - 1)}
            disabled={indice === 0}
            className={`inline-flex min-h-[44px] items-center gap-1.5 px-4 py-2 text-sm font-semibold disabled:opacity-40 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 ${classiPulsanteIndietro}`}
          >
            <IconaArrowLeft size={16} aria-hidden="true" />
            Indietro
          </button>
          {!riepilogo ? (
            <button
              type="button"
              onClick={() => vaiA(indice + 1)}
              className={`inline-flex min-h-[44px] items-center gap-2 px-5 py-2.5 text-sm font-semibold uppercase tracking-wider rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 ${classiPulsanteAvanti}`}
            >
              {indice === schermate.length - 1 ? "Vedi il riepilogo" : "Avanti"}
              <IconaArrowRight size={16} aria-hidden="true" />
            </button>
          ) : (
            <Link
              href={`/farmaco/${farmacoId}`}
              className={`inline-flex min-h-[44px] items-center gap-2 px-5 py-2.5 text-sm font-semibold uppercase tracking-wider rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 ${classiPulsanteAvanti}`}
            >
              Torna al foglio
              <IconaArrowRight size={16} aria-hidden="true" />
            </Link>
          )}
        </nav>

        <p
          className={`text-sm mt-8 text-center ${classiEtichettaTecnica}`}
        >
          La guida riporta il testo del foglio illustrativo AIFA. Non sostituisce
          il medico o il farmacista.
        </p>
      </main>
    </div>
  )
}
