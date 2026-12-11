"use client"

import { useEffect, useRef, useState } from "react"
import { api, type FonteCitata } from "@/lib/api"
import { scrollBehaviorPreferito } from "@/lib/motion"

const MAX_STORICO = 10
const MAX_STORICO_TESTO = 2000
const MAX_MESSAGGIO = 1000

interface MessaggioChat {
  ruolo: "utente" | "assistente"
  testo: string
  fonti?: FonteCitata[]
  redFlag?: boolean
}

interface ChatPanelProps {
  farmacoId: string
  isOpen: boolean
  onClose: () => void
  onHighlightSource?: (fonte: FonteCitata, daClickUtente?: boolean) => void
}

export function ChatPanel({
  farmacoId,
  isOpen,
  onClose,
  onHighlightSource,
}: ChatPanelProps) {
  const [prevFarmacoId, setPrevFarmacoId] = useState(farmacoId)
  const [input, setInput] = useState("")
  const [messaggi, setMessaggi] = useState<MessaggioChat[]>([])
  const [loading, setLoading] = useState(false)
  const [sessioneId, setSessioneId] = useState<string | null>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const abortRef = useRef<AbortController | null>(null)
  const isOpenRef = useRef(isOpen)

  // Azzera lo storico solo quando cambia farmaco; chiudere e riaprire la chat
  // sullo stesso farmaco preserva tutta la conversazione.
  if (prevFarmacoId !== farmacoId) {
    setPrevFarmacoId(farmacoId)
    setMessaggi([])
    setSessioneId(null)
    setInput("")
    setLoading(false)
  }

  useEffect(() => {
    isOpenRef.current = isOpen
  }, [isOpen])

  useEffect(() => {
    abortRef.current?.abort()
    abortRef.current = null
  }, [farmacoId])

  useEffect(() => {
    return () => {
      abortRef.current?.abort()
      abortRef.current = null
    }
  }, [])

  useEffect(() => {
    if (!isOpen || (messaggi.length === 0 && !loading)) return
    const container = listRef.current
    if (!container) return
    if (typeof container.scrollTo === "function") {
      container.scrollTo({
        top: container.scrollHeight,
        behavior: scrollBehaviorPreferito(),
      })
    } else {
      container.scrollTop = container.scrollHeight
    }
  }, [messaggi, loading, isOpen])

  useEffect(() => {
    if (!isOpen) return
    inputRef.current?.focus()
  }, [isOpen])

  const invia = async () => {
    const testo = input.trim()
    if (!testo || loading) return

    const storico = messaggi.slice(-MAX_STORICO).map((m) => ({
      ruolo: m.ruolo,
      testo: m.testo.slice(0, MAX_STORICO_TESTO),
    }))
    setMessaggi((prev) => [...prev, { ruolo: "utente", testo }])
    setInput("")
    setLoading(true)

    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller

    try {
      const res = await api.chat(
        {
          farmaco_id: farmacoId,
          messaggio: testo,
          storico,
          sessione_id: sessioneId ?? undefined,
        },
        controller.signal
      )
      if (controller.signal.aborted) return

      if (res.sessione_id) setSessioneId(res.sessione_id)
      setMessaggi((prev) => [
        ...prev,
        {
          ruolo: "assistente",
          testo: res.risposta,
          fonti: res.fonti,
          redFlag: Boolean(res.red_flag),
        },
      ])

      if (res.fonti.length > 0 && isOpenRef.current) {
        onHighlightSource?.(res.fonti[0], false)
      }
    } catch (error) {
      if (
        controller.signal.aborted ||
        (error instanceof DOMException && error.name === "AbortError")
      ) {
        return
      }
      console.error("Errore chat:", error)
      const messaggio =
        error instanceof Error && error.message
          ? error.message
          : "Scusa, c'è stato un errore. Riprova tra poco."
      setMessaggi((prev) => [
        ...prev,
        {
          ruolo: "assistente",
          testo: messaggio,
        },
      ])
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null
        setLoading(false)
      }
    }
  }

  return (
    <section
      aria-label="Chatbot farmaco"
      aria-hidden={!isOpen || undefined}
      onKeyDown={(event) => {
        if (event.key === "Escape" && isOpen) {
          event.stopPropagation()
          onClose()
        }
      }}
      className={`${
        isOpen ? "flex" : "hidden"
      } bg-white border border-gray-200 rounded-lg shadow-sm flex-col h-[70vh] lg:h-[calc(100vh-10rem)] lg:sticky lg:top-36`}
    >
      <div className="border-t-2 border-t-blue-600 p-4 border-b border-gray-200 flex items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold text-blue-900">
            Chatbot Farmaco
          </h2>
          <p className="text-sm text-gray-600 mt-0.5">
            Risponde citando il foglio illustrativo
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Chiudi chat"
          className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center text-gray-600 hover:text-gray-900 rounded hover:bg-gray-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
        >
          <svg
            aria-hidden="true"
            className="w-5 h-5"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M6 18L18 6M6 6l12 12"
            />
          </svg>
        </button>
      </div>

      <div
        ref={listRef}
        className="flex-1 overflow-y-auto p-4 space-y-4"
        aria-live="polite"
        aria-relevant="additions"
      >
        {messaggi.length === 0 && (
          <p className="text-sm text-gray-600 leading-relaxed">
            Fai una domanda sul farmaco. La risposta citerà il punto esatto del
            foglio illustrativo, evidenziato qui a fianco.
          </p>
        )}

        {messaggi.map((m, i) => (
          <div
            key={i}
            className={`flex flex-col gap-1.5 max-w-[92%] ${
              m.ruolo === "utente"
                ? "ml-auto items-end"
                : "mr-auto items-start"
            }`}
          >
            <div
              role={m.redFlag ? "alert" : undefined}
              className={`px-3.5 py-2.5 rounded-lg text-sm leading-relaxed ${
                m.ruolo === "utente"
                  ? "bg-blue-700 text-white"
                  : m.redFlag
                    ? "bg-red-50 border-2 border-red-600 text-red-950 font-medium"
                    : "bg-gray-100 text-gray-900"
              }`}
            >
              {m.redFlag && (
                <p className="text-sm font-bold uppercase tracking-wider text-red-800 mb-1">
                  Emergenza medica
                </p>
              )}
              <p className="whitespace-pre-line">{m.testo}</p>
              {m.redFlag && (
                <a
                  href="tel:112"
                  className="mt-2 inline-flex min-h-[44px] items-center px-4 py-2 bg-red-700 text-white text-sm font-semibold rounded hover:bg-red-800 focus:outline-none focus:ring-2 focus:ring-red-600"
                >
                  Chiama il 112
                </a>
              )}
            </div>
            {m.ruolo === "assistente" && m.fonti && m.fonti.length > 0 && (
              <div className="flex flex-col gap-1">
                {m.fonti.map((fonte, indice) => (
                  <button
                    key={`${fonte.blocco_id ?? "fonte"}-${indice}`}
                    type="button"
                    onClick={() => onHighlightSource?.(fonte, true)}
                    title={fonte.testo_evidenziato.slice(0, 160)}
                    className="inline-flex min-h-[36px] items-center text-left text-sm font-medium text-blue-700 underline underline-offset-2 hover:text-blue-900 rounded px-1 py-1 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  >
                    Vai alla fonte {indice + 1}: {fonte.sezione}
                    {fonte.paragrafo ? `, ${fonte.paragrafo}` : ""}
                  </button>
                ))}
              </div>
            )}
          </div>
        ))}

        {loading && (
          <div className="mr-auto">
            <div className="bg-gray-100 text-gray-800 px-3.5 py-2.5 rounded-lg text-sm animate-pulse">
              Sto cercando nel foglio illustrativo...
            </div>
          </div>
        )}
      </div>

      <div className="p-3 border-t border-gray-200 bg-white">
        <form
          onSubmit={(event) => {
            event.preventDefault()
            void invia()
          }}
          className="flex gap-2"
        >
          <input
            ref={inputRef}
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Scrivi una domanda sul farmaco..."
            aria-label="Domanda sul farmaco"
            maxLength={MAX_MESSAGGIO}
            className="flex-1 min-h-[44px] px-3 py-2 text-base border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-600 focus:border-blue-600 outline-none"
            disabled={loading}
          />
          <button
            type="submit"
            disabled={loading || !input.trim()}
            className="min-h-[44px] px-4 py-2 text-sm font-semibold bg-blue-700 text-white rounded-lg disabled:bg-gray-300 disabled:text-gray-600 hover:bg-blue-800 transition-colors focus:outline-none focus:ring-2 focus:ring-blue-600"
          >
            Invia
          </button>
        </form>
        <p className="text-sm text-gray-600 mt-2 text-center">
          Non sostituisce il medico o il farmacista.
        </p>
      </div>
    </section>
  )
}
