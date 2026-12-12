"use client"

import {
  useState,
  useEffect,
  useCallback,
  useRef,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react"
import { api, type SearchResult } from "@/lib/api"

const MAX_QUERY_LENGTH = 200
const MIN_QUERY_LENGTH = 2
const DEBOUNCE_MS = 250

interface SearchBarProps {
  onSelect: (farmacoId: string, nome?: string) => void
  onSelectItem?: (item: SearchResult) => void
  onQueryChange?: (query: string) => void
  placeholder?: string
}

type StatoRicerca = "idle" | "corto" | "loading" | "risultati" | "vuoto" | "errore"

export function SearchBar({
  onSelect,
  onSelectItem,
  onQueryChange,
  placeholder = "Cerca un farmaco...",
}: SearchBarProps) {
  const [query, setQuery] = useState("")
  const [risultati, setRisultati] = useState<SearchResult[]>([])
  const [suggerimento, setSuggerimento] = useState<string | null>(null)
  const [stato, setStato] = useState<StatoRicerca>("idle")
  const [isOpen, setIsOpen] = useState(false)
  const [indiceAttivo, setIndiceAttivo] = useState(-1)
  const containerRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const runIdRef = useRef(0)
  const abortRef = useRef<AbortController | null>(null)

  const chiudi = useCallback(() => {
    runIdRef.current += 1
    abortRef.current?.abort()
    abortRef.current = null
    setRisultati([])
    setSuggerimento(null)
    setIsOpen(false)
    setIndiceAttivo(-1)
    setStato("idle")
  }, [])

  const seleziona = useCallback(
    (item: SearchResult) => {
      onSelect(item.id, item.nome)
      onSelectItem?.(item)
      setQuery("")
      chiudi()
    },
    [onSelect, onSelectItem, chiudi]
  )

  const cerca = useCallback(async (q: string) => {
    const runId = ++runIdRef.current
    abortRef.current?.abort()
    const trimmed = q.trim()
    if (!trimmed) {
      setRisultati([])
      setSuggerimento(null)
      setIsOpen(false)
      setIndiceAttivo(-1)
      setStato("idle")
      return
    }
    if (trimmed.length < MIN_QUERY_LENGTH) {
      setRisultati([])
      setSuggerimento(null)
      setIndiceAttivo(-1)
      setStato("corto")
      setIsOpen(true)
      return
    }
    const controller = new AbortController()
    abortRef.current = controller
    setRisultati([])
    setSuggerimento(null)
    setIndiceAttivo(-1)
    setStato("loading")
    setIsOpen(true)
    try {
      const res = await api.search(trimmed, controller.signal)
      if (runId !== runIdRef.current) return
      setRisultati(res.risultati)
      setSuggerimento(res.suggerimento ?? null)
      setIndiceAttivo(-1)
      setStato(res.risultati.length > 0 ? "risultati" : "vuoto")
      setIsOpen(true)
    } catch (err) {
      if (runId !== runIdRef.current) return
      if (err instanceof Error && err.name === "AbortError") return
      console.error("Errore ricerca:", err)
      setRisultati([])
      setSuggerimento(null)
      setIndiceAttivo(-1)
      setStato("errore")
      setIsOpen(true)
    }
  }, [])

  useEffect(() => {
    const trimmed = query.trim()
    if (trimmed.length < MIN_QUERY_LENGTH) {
      return
    }
    const timer = setTimeout(() => void cerca(trimmed), DEBOUNCE_MS)
    return () => clearTimeout(timer)
  }, [query, cerca])

  useEffect(() => {
    return () => {
      abortRef.current?.abort()
    }
  }, [])

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) {
        setIsOpen(false)
        setIndiceAttivo(-1)
      }
    }
    document.addEventListener("pointerdown", onPointerDown)
    return () => document.removeEventListener("pointerdown", onPointerDown)
  }, [])

  const cambiaQuery = (valore: string) => {
    setQuery(valore)
    onQueryChange?.(valore)
    const trimmed = valore.trim()
    if (!trimmed) {
      chiudi()
      return
    }
    runIdRef.current += 1
    abortRef.current?.abort()
    abortRef.current = null
    setRisultati([])
    setSuggerimento(null)
    setIndiceAttivo(-1)
    if (trimmed.length < MIN_QUERY_LENGTH) {
      setStato("corto")
      setIsOpen(true)
    } else {
      setStato("loading")
      setIsOpen(true)
    }
  }

  const applicaSuggerimento = (termine: string) => {
    setQuery(termine)
    onQueryChange?.(termine)
    void cerca(termine)
    inputRef.current?.focus()
  }

  const reset = () => {
    chiudi()
    setQuery("")
    onQueryChange?.("")
    inputRef.current?.focus()
  }

  const haRisultati = risultati.length > 0 && stato === "risultati"
  const mostraMessaggio =
    stato === "corto" || stato === "loading" || stato === "vuoto" || stato === "errore"
  const listaAperta = isOpen && (haRisultati || mostraMessaggio)

  const primaRigaConBadge = new Set<string>()
  const gruppiVisti = new Set<string>()
  for (const r of risultati) {
    const gruppoId = r.id.split("_")[0] || r.id
    if (r.n_formulazioni && r.n_formulazioni > 1 && !gruppiVisti.has(gruppoId)) {
      gruppiVisti.add(gruppoId)
      primaRigaConBadge.add(r.id)
    }
  }

  const onInputKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape") {
      if (listaAperta) {
        event.preventDefault()
        setIsOpen(false)
        setIndiceAttivo(-1)
      }
      return
    }

    if (!haRisultati) return

    if (event.key === "ArrowDown") {
      event.preventDefault()
      setIsOpen(true)
      setIndiceAttivo((prev) => (prev + 1) % risultati.length)
    } else if (event.key === "ArrowUp") {
      event.preventDefault()
      setIsOpen(true)
      setIndiceAttivo((prev) =>
        prev <= 0 ? risultati.length - 1 : prev - 1
      )
    } else if (event.key === "Home" && listaAperta) {
      event.preventDefault()
      setIndiceAttivo(0)
    } else if (event.key === "End" && listaAperta) {
      event.preventDefault()
      setIndiceAttivo(risultati.length - 1)
    } else if (event.key === "Enter" && listaAperta) {
      const target = risultati[indiceAttivo >= 0 ? indiceAttivo : 0]
      if (target) {
        event.preventDefault()
        seleziona(target)
      }
    }
  }

  const activeDescendant =
    listaAperta && haRisultati && indiceAttivo >= 0
      ? `risultato-ricerca-${risultati[indiceAttivo]?.id}`
      : undefined

  return (
    <div ref={containerRef} className="relative w-full max-w-4xl">
      <div className="relative">
        <input
          ref={inputRef}
          type="text"
          value={query}
          maxLength={MAX_QUERY_LENGTH}
          onChange={(e) => cambiaQuery(e.target.value)}
          onKeyDown={onInputKeyDown}
          placeholder={placeholder}
          role="combobox"
          aria-label="Cerca un farmaco"
          aria-autocomplete="list"
          aria-controls={listaAperta ? "risultati-ricerca" : undefined}
          aria-expanded={listaAperta}
          aria-activedescendant={activeDescendant}
          className={`w-full min-h-[48px] py-3 pl-11 text-base border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-600 focus:border-blue-600 outline-none transition-all bg-white text-gray-900 placeholder:text-slate-600 ${
            query ? "pr-20" : "pr-4"
          }`}
          onFocus={() => setIsOpen(haRisultati || mostraMessaggio)}
        />
        <svg
          className="w-5 h-5 text-slate-600 absolute left-3 top-1/2 -translate-y-1/2"
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
          aria-hidden="true"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={2}
            d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
          />
        </svg>

        <div className="absolute right-1.5 top-1/2 -translate-y-1/2 flex items-center gap-1">
          {stato === "loading" && (
            <svg
              className="w-5 h-5 text-blue-600 animate-spin"
              fill="none"
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
              <path
                className="opacity-75"
                fill="currentColor"
                d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
              />
            </svg>
          )}
          {query && (
            <button
              type="button"
              onClick={reset}
              aria-label="Cancella la ricerca"
              title="Cancella la ricerca"
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md text-slate-600 hover:text-slate-900 hover:bg-gray-100 transition-colors focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              <svg
                className="w-5 h-5"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
                aria-hidden="true"
              >
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          )}
        </div>
      </div>

      {listaAperta && (
        <div
          id="risultati-ricerca"
          role={haRisultati ? "listbox" : undefined}
          aria-label="Risultati della ricerca"
          className="absolute z-20 mt-1 w-full bg-white border border-gray-300 rounded-md shadow-lg max-h-72 overflow-y-auto"
        >
          {haRisultati ? (
            risultati.map((r, idx) => {
              const attivo = idx === indiceAttivo
              const mostraBadgeFormulazioni = primaRigaConBadge.has(r.id)
              return (
                <button
                  key={r.id}
                  id={`risultato-ricerca-${r.id}`}
                  type="button"
                  role="option"
                  aria-selected={attivo}
                  onMouseEnter={() => setIndiceAttivo(idx)}
                  onClick={() => seleziona(r)}
                  className={`w-full min-h-[48px] text-left px-4 py-3 text-base transition-colors border-b border-gray-100 last:border-0 ${
                    attivo ? "bg-blue-50 text-blue-950" : "hover:bg-gray-50"
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-semibold text-gray-900">{r.nome}</div>
                    {mostraBadgeFormulazioni && (
                      <span className="inline-flex shrink-0 items-center rounded-full border border-blue-200 bg-blue-50 px-2.5 py-0.5 text-sm font-medium text-blue-900">
                        {r.n_formulazioni} formulazioni
                      </span>
                    )}
                  </div>
                  <div className="text-sm text-gray-600">
                    {r.principio_attivo} — {r.motivo}
                  </div>
                </button>
              )
            })
          ) : stato === "corto" ? (
            <p role="status" className="p-4 text-sm text-slate-700">
              Digita almeno {MIN_QUERY_LENGTH} caratteri per cercare un farmaco, un principio attivo o un sintomo.
            </p>
          ) : stato === "loading" ? (
            <p role="status" className="p-4 text-sm text-slate-700">
              Ricerca in corso…
            </p>
          ) : stato === "errore" ? (
            <p role="alert" className="p-4 text-sm text-red-800">
              La ricerca non è al momento disponibile. Controlla la connessione e riprova.
            </p>
          ) : (
            <div role="status" className="p-4 text-sm text-gray-700 space-y-2">
              <p>
                Non ho trovato «{query.trim()}».{" "}
                {suggerimento ? (
                  <>
                    <button
                      type="button"
                      onClick={() => applicaSuggerimento(suggerimento)}
                      className="font-semibold text-blue-800 underline underline-offset-2 hover:text-blue-950 focus:outline-none focus:ring-2 focus:ring-blue-600 rounded-sm"
                    >
                      Forse cercavi {suggerimento}?
                    </button>
                  </>
                ) : (
                  "Prova con il principio attivo (es. paracetamolo invece di Tachipirina)."
                )}
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
