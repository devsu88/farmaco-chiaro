"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import Link from "next/link"
import {
  api,
  type FonteCitata,
  type ScenarioPreview,
  type ScenarioResponse,
} from "@/lib/api"
import { IconaGuida } from "@/components/Icone"
import { useTTS } from "@/hooks/useTTS"
import { useDialogFocusTrap } from "@/hooks/useDialogFocusTrap"

interface ScenarioWizardProps {
  farmacoId: string
  open: boolean
  onClose: () => void
  onHighlightSource?: (fonte: FonteCitata) => void
}

const URGENZE = {
  normale: {
    etichetta: "Situazione non urgente",
    classi: "bg-green-50 text-green-900 border-green-300",
  },
  contatta_medico: {
    etichetta: "Contatta il medico",
    classi: "bg-amber-50 text-amber-950 border-amber-300",
  },
  emergenza: {
    etichetta: "Possibile emergenza",
    classi: "bg-red-50 text-red-900 border-red-300",
  },
}

export function ScenarioWizard({
  farmacoId,
  open,
  onClose,
  onHighlightSource,
}: ScenarioWizardProps) {
  const [prevFarmacoId, setPrevFarmacoId] = useState(farmacoId)
  const [prevOpen, setPrevOpen] = useState(open)
  const [scenari, setScenari] = useState<ScenarioPreview[]>([])
  const [risultato, setRisultato] = useState<ScenarioResponse | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const closeRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const abortRef = useRef<AbortController | null>(null)
  const saltatoAFonteRef = useRef(false)
  const { speak, stop, speaking, loading: ttsLoading, error: ttsError } = useTTS()

  if (prevFarmacoId !== farmacoId) {
    setPrevFarmacoId(farmacoId)
    setRisultato(null)
    setLoading(false)
    setError(null)
  }
  if (prevOpen !== open) {
    setPrevOpen(open)
    if (open) {
      setError(null)
    }
  }

  const chiudi = useCallback(() => {
    abortRef.current?.abort()
    abortRef.current = null
    stop()
    setLoading(false)
    setRisultato(null)
    setError(null)
    onClose()
  }, [onClose, stop])

  useDialogFocusTrap({
    open,
    containerRef: panelRef,
    initialFocusRef: closeRef,
    onClose: chiudi,
    shouldRestoreFocus: () => !saltatoAFonteRef.current,
  })

  useEffect(() => {
    if (open) {
      saltatoAFonteRef.current = false
    } else {
      abortRef.current?.abort()
      abortRef.current = null
      stop()
    }
  }, [open, stop])

  // Su cambio farmaco annulliamo eventuali risoluzioni in volo.
  useEffect(() => {
    abortRef.current?.abort()
    abortRef.current = null
    stop()
  }, [farmacoId, stop])

  useEffect(() => {
    if (!open || scenari.length > 0) return
    const controller = new AbortController()
    api
      .getScenari(controller.signal)
      .then((risposta) => {
        if (!controller.signal.aborted) setScenari(risposta.scenari)
      })
      .catch((err) => {
        if (controller.signal.aborted) return
        setError(err instanceof Error ? err.message : "Scenari non disponibili")
      })
    return () => {
      controller.abort()
    }
  }, [open, scenari.length])

  const scegli = async (scenarioId: string) => {
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    setLoading(true)
    setError(null)
    try {
      const risposta = await api.risolviScenario(
        scenarioId,
        farmacoId,
        controller.signal
      )
      if (!controller.signal.aborted) {
        setRisultato(risposta)
      }
    } catch (err) {
      if (
        controller.signal.aborted ||
        (err instanceof DOMException && err.name === "AbortError")
      ) {
        return
      }
      setError(err instanceof Error ? err.message : "Risposta non disponibile")
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null
        setLoading(false)
      }
    }
  }

  const ricomincia = () => {
    abortRef.current?.abort()
    abortRef.current = null
    stop()
    setLoading(false)
    setRisultato(null)
    setError(null)
  }

  if (!open) return null

  const urgenza = risultato ? URGENZE[risultato.urgenza] : null

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) chiudi()
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="scenario-titolo"
        className="w-full sm:max-w-2xl max-h-[92vh] overflow-y-auto bg-white rounded-t-2xl sm:rounded-2xl shadow-xl"
      >
        <div className="sticky top-0 bg-white border-b border-gray-200 p-4 flex items-start justify-between gap-3">
          <div>
            <h2 id="scenario-titolo" className="text-xl font-bold text-gray-900">
              Cosa faccio se…?
            </h2>
            <p className="text-sm text-gray-600 mt-0.5">
              Scegli una situazione. La risposta cita il foglio illustrativo.
            </p>
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={chiudi}
            aria-label="Chiudi"
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center text-gray-600 hover:text-gray-900 rounded hover:bg-gray-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
          >
            <span aria-hidden="true">✕</span>
          </button>
        </div>

        <div className="p-4">
          {error && (
            <p
              role="alert"
              className="mb-4 p-3 bg-red-50 border border-red-200 rounded text-sm text-red-800"
            >
              {error}
            </p>
          )}

          {loading && (
            <div className="py-10 flex flex-col items-center">
              <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-blue-600 mb-3" />
              <p className="text-sm text-gray-700">
                Cerco nel foglio illustrativo...
              </p>
            </div>
          )}

          {!loading && !risultato && (
            <>
              {scenari.length === 0 && !error && (
                <p className="text-sm text-gray-600">Carico gli scenari...</p>
              )}
              <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {scenari.map((scenario) => (
                  <li key={scenario.id} className="flex">
                    <button
                      type="button"
                      onClick={() => void scegli(scenario.id)}
                      className="flex w-full min-h-[44px] items-start gap-3 text-left p-4 border border-gray-200 rounded-xl hover:border-blue-500 hover:bg-blue-50 transition-colors focus:outline-none focus:ring-2 focus:ring-blue-600"
                    >
                      <span
                        className="mt-0.5 shrink-0"
                        aria-hidden="true"
                      >
                        <IconaGuida
                          nome={scenario.icona}
                          size={22}
                          className="text-blue-700"
                        />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block font-semibold text-gray-900">
                          {scenario.titolo}
                        </span>
                        <span className="block text-sm text-gray-700 mt-1 leading-snug">
                          {scenario.descrizione}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}

          {!loading && risultato && (
            <div>
              {urgenza && (
                <p
                  className={`inline-block text-sm font-semibold px-3 py-1 rounded-full border mb-3 ${urgenza.classi}`}
                >
                  {urgenza.etichetta}
                </p>
              )}
              <h3 className="text-lg font-bold text-gray-900 mb-2">
                {risultato.titolo}
              </h3>

              <blockquote className="text-base leading-relaxed text-gray-900 bg-gray-50 border-l-4 border-blue-600 rounded-r-lg p-4 whitespace-pre-line">
                {risultato.risposta}
              </blockquote>

              <div className="mt-4 p-4 bg-blue-50 border border-blue-200 rounded-lg">
                <h4 className="text-sm font-semibold text-blue-950 mb-1">
                  Cosa fare
                </h4>
                <p className="text-sm text-blue-950 leading-relaxed">
                  {risultato.azione}
                </p>
              </div>

              {risultato.fonti.length > 0 && (
                <div className="mt-4 space-y-2">
                  {risultato.fonti.map((fonte, indice) => (
                    <button
                      key={`${fonte.blocco_id ?? "fonte"}-${indice}`}
                      type="button"
                      onClick={() => {
                        saltatoAFonteRef.current = true
                        onHighlightSource?.(fonte)
                        chiudi()
                      }}
                      className="flex min-h-[44px] items-center text-left text-sm font-medium text-blue-700 underline underline-offset-2 hover:text-blue-900 focus:outline-none focus:ring-2 focus:ring-blue-600 rounded px-1"
                    >
                      Vai alla fonte: {fonte.sezione}
                      {fonte.paragrafo ? `, ${fonte.paragrafo}` : ""}
                    </button>
                  ))}
                </div>
              )}

              {!risultato.trovato && (
                <p className="mt-3 text-sm text-amber-950 bg-amber-50 border border-amber-300 rounded p-3 leading-relaxed">
                  Il foglio non riporta un passaggio specifico per questa
                  situazione. La risposta è un&apos;indicazione generale di
                  sicurezza.
                </p>
              )}

              <div className="mt-5 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() =>
                    speak(`${risultato.risposta} ${risultato.azione}`)
                  }
                  disabled={ttsLoading}
                  className="inline-flex min-h-[44px] items-center px-4 py-2.5 bg-green-700 text-white rounded-lg text-sm font-semibold hover:bg-green-800 disabled:opacity-60 focus:outline-none focus:ring-2 focus:ring-green-600"
                >
                  {ttsLoading
                    ? "Preparo l'audio..."
                    : speaking
                      ? "Riascolta"
                      : "Ascolta"}
                </button>
                {(speaking || ttsLoading) && (
                  <button
                    type="button"
                    onClick={stop}
                    className="inline-flex min-h-[44px] items-center px-4 py-2.5 border border-gray-400 rounded-lg text-sm font-semibold text-gray-800 hover:bg-gray-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  >
                    Ferma
                  </button>
                )}
                <Link
                  href={`/scheda/${farmacoId}`}
                  className="inline-flex min-h-[44px] items-center px-4 py-2.5 bg-blue-700 text-white rounded-lg text-sm font-semibold hover:bg-blue-800 focus:outline-none focus:ring-2 focus:ring-blue-600"
                >
                  Invia a un familiare
                </Link>
                <button
                  type="button"
                  onClick={ricomincia}
                  className="inline-flex min-h-[44px] items-center px-4 py-2.5 border border-gray-300 rounded-lg text-sm font-medium text-gray-800 hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-blue-600"
                >
                  Un altro scenario
                </button>
              </div>
              {ttsError && (
                <p role="alert" className="text-sm text-red-700 mt-2">
                  {ttsError}
                </p>
              )}
            </div>
          )}

          <p className="text-sm text-gray-600 mt-6 text-center">
            Questa guida non sostituisce il medico o il farmacista. In caso di
            sintomi gravi chiama il 112.
          </p>
        </div>
      </div>
    </div>
  )
}
