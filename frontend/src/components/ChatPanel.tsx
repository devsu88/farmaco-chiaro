"use client"

import { useEffect, useRef, useState } from "react"
import { api, type FonteCitata } from "@/lib/api"
import { formattaTitoloFonte } from "@/lib/format"
import { scrollBehaviorPreferito } from "@/lib/motion"
import {
  leggiStoricoChat,
  salvaStoricoChat,
  type MessaggioChatSalvato,
} from "@/lib/versioni-generate"

const MAX_STORICO = 10
const MAX_STORICO_TESTO = 2000
const MAX_MESSAGGIO = 1000
const STATO_INIZIALE = "Cerco nel foglio illustrativo..."

const DOMANDE_RAPIDE = [
  "A cosa serve questo farmaco?",
  "Come e quanto devo prenderlo?",
  "Quali sono gli effetti indesiderati più comuni?",
  "Posso prenderlo in gravidanza o con altri farmaci?",
]

type MessaggioChat = MessaggioChatSalvato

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
  const [statoCaricamento, setStatoCaricamento] = useState(STATO_INIZIALE)
  const [testoStreaming, setTestoStreaming] = useState("")
  const [limiteRaggiunto, setLimiteRaggiunto] = useState(false)
  const [sessioneId, setSessioneId] = useState<string | null>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const abortRef = useRef<AbortController | null>(null)
  const requestIdRef = useRef(0)
  const testoStreamingRef = useRef("")
  const isOpenRef = useRef(isOpen)
  const storicoCaricatoPerRef = useRef<string | null>(null)

  // Azzera lo storico in UI solo quando cambia farmaco; chiudere e riaprire la chat
  // sullo stesso farmaco preserva tutta la conversazione.
  if (prevFarmacoId !== farmacoId) {
    setPrevFarmacoId(farmacoId)
    setMessaggi([])
    setSessioneId(null)
    setInput("")
    setLoading(false)
    setStatoCaricamento(STATO_INIZIALE)
    setTestoStreaming("")
  }

  useEffect(() => {
    isOpenRef.current = isOpen
  }, [isOpen])

  useEffect(() => {
    requestIdRef.current += 1
    abortRef.current?.abort()
    abortRef.current = null
    storicoCaricatoPerRef.current = null
    let cancelled = false
    void Promise.resolve().then(() => {
      if (cancelled || storicoCaricatoPerRef.current === farmacoId) return
      const { messaggi: salvati, sessioneId: sid } = leggiStoricoChat(farmacoId)
      storicoCaricatoPerRef.current = farmacoId
      if (salvati.length > 0) {
        setMessaggi(salvati)
        setSessioneId(sid)
      }
    })
    return () => {
      cancelled = true
    }
  }, [farmacoId])

  useEffect(() => {
    if (storicoCaricatoPerRef.current !== farmacoId) return
    salvaStoricoChat(farmacoId, messaggi, sessioneId)
  }, [farmacoId, messaggi, sessioneId])

  useEffect(() => {
    return () => {
      requestIdRef.current += 1
      abortRef.current?.abort()
      abortRef.current = null
    }
  }, [])

  useEffect(() => {
    if (!isOpen || (messaggi.length === 0 && !loading && !testoStreaming)) return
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
  }, [messaggi, loading, testoStreaming, statoCaricamento, isOpen])

  useEffect(() => {
    if (!isOpen) return
    inputRef.current?.focus({ preventScroll: true })
  }, [isOpen])

  const interrompi = () => {
    const controller = abortRef.current
    if (!controller) return
    requestIdRef.current += 1
    abortRef.current = null
    controller.abort()
    storicoCaricatoPerRef.current = farmacoId
    const parziale = testoStreamingRef.current.trim()
    testoStreamingRef.current = ""
    setLoading(false)
    setTestoStreaming("")
    setStatoCaricamento(STATO_INIZIALE)
    setMessaggi((prev) => [
      ...prev,
      {
        ruolo: "assistente",
        testo: parziale || "Risposta interrotta su tua richiesta.",
        interrotta: true,
      },
    ])
    window.requestAnimationFrame(() => {
      inputRef.current?.focus({ preventScroll: true })
    })
  }

  const invia = async (testoEsplicito?: string) => {
    const testo = (testoEsplicito ?? input).trim()
    if (!testo || loading) return

    storicoCaricatoPerRef.current = farmacoId
    const storico = messaggi
      .filter((m) => !m.interrotta)
      .slice(-MAX_STORICO)
      .map((m) => ({
        ruolo: m.ruolo,
        testo: m.testo.slice(0, MAX_STORICO_TESTO),
      }))
    setMessaggi((prev) => [...prev, { ruolo: "utente", testo }])
    setInput("")
    setLimiteRaggiunto(false)
    setLoading(true)
    setStatoCaricamento(STATO_INIZIALE)
    testoStreamingRef.current = ""
    setTestoStreaming("")

    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    const reqId = ++requestIdRef.current

    try {
      const res = await api.chatStream(
        {
          farmaco_id: farmacoId,
          messaggio: testo,
          storico,
          sessione_id: sessioneId ?? undefined,
        },
        {
          onStatus: (messaggio, _fase, reset) => {
            if (controller.signal.aborted || requestIdRef.current !== reqId) return
            if (messaggio) setStatoCaricamento(messaggio)
            if (reset) {
              testoStreamingRef.current = ""
              setTestoStreaming("")
            }
          },
          onDelta: (chunk) => {
            if (controller.signal.aborted || requestIdRef.current !== reqId) return
            testoStreamingRef.current += chunk
            setTestoStreaming((prev) => prev + chunk)
          },
        },
        controller.signal
      )
      if (controller.signal.aborted || requestIdRef.current !== reqId) return

      if (res.sessione_id) setSessioneId(res.sessione_id)
      testoStreamingRef.current = ""
      setTestoStreaming("")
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
        requestIdRef.current !== reqId ||
        (error instanceof DOMException && error.name === "AbortError")
      ) {
        return
      }
      console.error("Errore chat:", error)
      const messaggio =
        error instanceof Error && error.message
          ? error.message
          : "Scusa, c'è stato un errore. Riprova tra poco."
      setTestoStreaming("")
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
        setTestoStreaming("")
        setStatoCaricamento(STATO_INIZIALE)
      }
    }
  }

  return (
    <section
      id="pannello-chat"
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
      } bg-white border border-gray-200 rounded-lg shadow-sm flex-col h-[70vh] lg:h-[calc(100vh-var(--fc-header-h,152px)-28px)] lg:sticky lg:top-[calc(var(--fc-header-h,152px)+12px)] scroll-mt-[calc(var(--fc-header-h,152px)+12px)]`}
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
        {messaggi.length === 0 && !loading && (
          <div className="space-y-3">
            <p className="text-sm text-gray-600 leading-relaxed">
              Fai una domanda sul farmaco o scegli una domanda rapida qui sotto.
              La risposta citerà il punto esatto del foglio illustrativo.
            </p>
            <div aria-label="Domande rapide suggerite" className="space-y-2">
              <p className="text-sm font-semibold text-slate-800">
                Domande rapide:
              </p>
              <div className="grid grid-cols-1 gap-2">
                {DOMANDE_RAPIDE.map((domanda) => (
                  <button
                    key={domanda}
                    type="button"
                    onClick={() => void invia(domanda)}
                    className="w-full min-h-[44px] rounded-lg border border-blue-200 bg-blue-50/70 px-3.5 py-2.5 text-left text-sm font-medium text-blue-950 transition-colors hover:border-blue-600 hover:bg-blue-50 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  >
                    {domanda}
                  </button>
                ))}
              </div>
            </div>
          </div>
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
              {m.interrotta && (
                <p className="text-xs font-semibold uppercase tracking-wider text-amber-900 mb-1">
                  Risposta interrotta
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
                    Vai alla fonte {indice + 1}: {formattaTitoloFonte(fonte)}
                  </button>
                ))}
              </div>
            )}
          </div>
        ))}

        {loading && testoStreaming && (
          <div className="mr-auto max-w-[92%]">
            <div className="bg-gray-100 text-gray-900 px-3.5 py-2.5 rounded-lg text-sm leading-relaxed whitespace-pre-line">
              {testoStreaming}
            </div>
          </div>
        )}
      </div>

      {loading && (
        <div
          role="status"
          aria-live="polite"
          className="flex flex-wrap items-center justify-between gap-2 border-t border-gray-200 bg-gray-50 px-3 py-2"
        >
          <span className="text-sm text-gray-800 animate-pulse">
            {statoCaricamento}
          </span>
          <button
            type="button"
            onClick={interrompi}
            className="inline-flex min-h-[44px] items-center rounded-lg border border-gray-300 bg-white px-3.5 py-2 text-sm font-semibold text-slate-800 hover:bg-gray-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
          >
            Interrompi
          </button>
        </div>
      )}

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
            onChange={(e) => {
              const valore = e.target.value
              if (valore.length > MAX_MESSAGGIO) {
                setInput(valore.slice(0, MAX_MESSAGGIO))
                setLimiteRaggiunto(true)
              } else {
                setInput(valore)
                setLimiteRaggiunto(valore.length >= MAX_MESSAGGIO)
              }
            }}
            onPaste={(e) => {
              const incollato = e.clipboardData?.getData("text") ?? ""
              if (input.length + incollato.length > MAX_MESSAGGIO) {
                setLimiteRaggiunto(true)
              }
            }}
            placeholder="Scrivi una domanda sul farmaco..."
            aria-label="Domanda sul farmaco"
            aria-describedby="chat-limite-caratteri"
            maxLength={MAX_MESSAGGIO}
            className="flex-1 min-w-0 min-h-[44px] px-3 py-2 text-base border border-gray-300 rounded-lg placeholder:text-slate-600 focus:ring-2 focus:ring-blue-600 focus:border-blue-600 outline-none"
            disabled={loading}
          />
          <button
            type="submit"
            disabled={loading || !input.trim()}
            className="min-h-[44px] px-4 py-2 text-sm font-semibold bg-blue-700 text-white rounded-lg disabled:bg-slate-200 disabled:text-slate-700 disabled:border disabled:border-slate-300 hover:bg-blue-800 transition-colors focus:outline-none focus:ring-2 focus:ring-blue-600"
          >
            Invia
          </button>
        </form>
        <div
          id="chat-limite-caratteri"
          className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-xs"
        >
          <span
            role={limiteRaggiunto ? "status" : undefined}
            className={
              limiteRaggiunto || input.length >= 850
                ? "font-medium text-amber-900"
                : "text-slate-600"
            }
          >
            {limiteRaggiunto
              ? `Limite massimo di ${MAX_MESSAGGIO} caratteri raggiunto.`
              : `Massimo ${MAX_MESSAGGIO} caratteri`}
          </span>
          <span
            className={
              input.length >= 850
                ? "font-semibold text-amber-900"
                : "text-slate-600"
            }
          >
            {input.length}/{MAX_MESSAGGIO}
          </span>
        </div>
        <p className="text-sm text-gray-600 mt-1.5 text-center">
          Non sostituisce il medico o il farmacista.
        </p>
      </div>
    </section>
  )
}
