"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import Link from "next/link"
import { useSearchParams } from "next/navigation"
import {
  api,
  type FonteCitata,
  type InterazioniResponse,
} from "@/lib/api"
import { AccessibilitaBar } from "@/components/AccessibilitaBar"
import { SearchBar } from "@/components/SearchBar"
import {
  IconaAllerta,
  IconaArrowLeft,
  IconaDoppia,
  IconaInfo,
  IconaLayers,
  IconaVolume2,
  IconaX,
} from "@/components/Icone"
import { useTTS } from "@/hooks/useTTS"

const MAX_FARMACI = 6

interface FarmacoSelezionato {
  id: string
  nome: string
  principio_attivo?: string
}

const ESEMPI_RAPIDI: {
  etichetta: string
  descrizione: string
  farmaci: FarmacoSelezionato[]
}[] = [
  {
    etichetta: "Tachipirina + Efferalgan",
    descrizione: "Esempio di principio attivo duplicato (paracetamolo)",
    farmaci: [
      {
        id: "012745_01",
        nome: "TACHIPIRINA 1000 mg compresse",
        principio_attivo: "PARACETAMOLO",
      },
      {
        id: "026608_01",
        nome: "Efferalgan adulti 1000 mg compresse effervescenti aroma frutti di bosco",
        principio_attivo: "PARACETAMOLO",
      },
    ],
  },
  {
    etichetta: "Aspirina + Moment",
    descrizione: "Esempio di due antinfiammatori (FANS / acido acetilsalicilico)",
    farmaci: [
      {
        id: "004763_01",
        nome: "Aspirina 500 mg compresse",
        principio_attivo: "ACIDO ACETILSALICILICO, ACIDO ASCORBICO",
      },
      {
        id: "025669_01",
        nome: "MOMENT 200 mg compresse masticabili",
        principio_attivo: "IBUPROFENE",
      },
    ],
  },
  {
    etichetta: "Cialis + Trinitrina",
    descrizione: "Esempio di possibile controindicazione citata nei fogli",
    farmaci: [
      {
        id: "035672_02",
        nome: "CIALIS 2,5 mg compresse rivestite con film",
        principio_attivo: "TADALAFIL",
      },
      {
        id: "006035_01",
        nome: "TRINITRINA 0,3 mg compresse rivestite",
        principio_attivo: "NITROGLICERINA",
      },
    ],
  },
]

function farmacoIdDaFonte(fonte: FonteCitata, fallbackId?: string): string | null {
  if (fonte.blocco_id) {
    const parti = fonte.blocco_id.split("_")
    if (parti.length >= 2) {
      return `${parti[0]}_${parti[1]}`
    }
  }
  return fallbackId ?? null
}

function testoRiepilogoVocale(res: InterazioniResponse): string {
  const parti: string[] = [res.sintesi]
  for (const doppione of res.doppioni) {
    parti.push(
      `Attenzione, principio attivo ripetuto: ${doppione.principio_attivo}. ${doppione.messaggio}`
    )
  }
  for (const interazione of res.interazioni.slice(0, 4)) {
    parti.push(
      `Nel foglio di ${interazione.farmaco_fonte_nome}, ${interazione.motivo}: ${interazione.estratto}`
    )
  }
  parti.push(res.azione)
  return parti.join(" ")
}

export function InterazioniClient() {
  const searchParams = useSearchParams()
  const farmacoIniziale = searchParams.get("farmaco")

  const [selezionati, setSelezionati] = useState<FarmacoSelezionato[]>([])
  const [avvisoSelezione, setAvvisoSelezione] = useState<string | null>(null)
  const [risultato, setRisultato] = useState<InterazioniResponse | null>(null)
  const [loading, setLoading] = useState(false)
  const [errore, setErrore] = useState<string | null>(null)
  const abortRef = useRef<AbortController | null>(null)
  const preloadedRef = useRef<string | null>(null)
  const risultatiRef = useRef<HTMLDivElement>(null)
  const { speak, stop, speaking, loading: ttsLoading, error: ttsError } = useTTS()

  // Precarica eventuale ?farmaco=<id> passato dalla pagina di un medicinale.
  useEffect(() => {
    if (!farmacoIniziale || preloadedRef.current === farmacoIniziale) return
    preloadedRef.current = farmacoIniziale
    const controller = new AbortController()
    api
      .getFarmaco(farmacoIniziale, controller.signal)
      .then((dettaglio) => {
        if (controller.signal.aborted) return
        setSelezionati((prev) => {
          if (prev.some((item) => item.id === dettaglio.id)) return prev
          return [
            ...prev,
            {
              id: dettaglio.id,
              nome: dettaglio.nome,
              principio_attivo: dettaglio.principio_attivo,
            },
          ].slice(0, MAX_FARMACI)
        })
      })
      .catch(() => {
        // ID non valido o non trovato: l'utente può comunque cercare normalmente.
      })
    return () => {
      controller.abort()
    }
  }, [farmacoIniziale])

  useEffect(() => {
    return () => {
      abortRef.current?.abort()
    }
  }, [])

  useEffect(() => {
    if (!risultato) return
    risultatiRef.current?.scrollIntoView?.({
      behavior: "smooth",
      block: "start",
    })
  }, [risultato])

  const eseguiControllo = useCallback(
    async (ids: string[]) => {
      if (ids.length < 2) return
      abortRef.current?.abort()
      stop()
      const controller = new AbortController()
      abortRef.current = controller
      setLoading(true)
      setErrore(null)
      try {
        const res = await api.controllaInterazioni(ids, controller.signal)
        if (!controller.signal.aborted) {
          setRisultato(res)
          setSelezionati(
            res.farmaci.map((f) => ({
              id: f.id,
              nome: f.nome,
              principio_attivo: f.principio_attivo,
            }))
          )
        }
      } catch (err) {
        if (
          controller.signal.aborted ||
          (err instanceof DOMException && err.name === "AbortError")
        ) {
          return
        }
        setErrore(
          err instanceof Error
            ? err.message
            : "Controllo non disponibile al momento"
        )
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null
          setLoading(false)
        }
      }
    },
    [stop]
  )

  const aggiungiFarmaco = useCallback(
    (id: string, nome?: string) => {
      setAvvisoSelezione(null)
      setRisultato(null)
      setErrore(null)
      stop()
      setSelezionati((prev) => {
        if (prev.some((item) => item.id === id)) {
          setAvvisoSelezione("Questo medicinale è già nell'elenco.")
          return prev
        }
        if (prev.length >= MAX_FARMACI) {
          setAvvisoSelezione(
            `Puoi confrontare al massimo ${MAX_FARMACI} medicinali per volta.`
          )
          return prev
        }
        return [...prev, { id, nome: nome?.trim() || id }]
      })
    },
    [stop]
  )

  const rimuoviFarmaco = (id: string) => {
    stop()
    setAvvisoSelezione(null)
    setRisultato(null)
    setErrore(null)
    setSelezionati((prev) => prev.filter((item) => item.id !== id))
  }

  const svuota = () => {
    abortRef.current?.abort()
    abortRef.current = null
    stop()
    setSelezionati([])
    setRisultato(null)
    setErrore(null)
    setAvvisoSelezione(null)
    setLoading(false)
  }

  const caricaEsempio = (farmaci: FarmacoSelezionato[]) => {
    setAvvisoSelezione(null)
    setSelezionati(farmaci)
    void eseguiControllo(farmaci.map((f) => f.id))
  }

  const stileBanner =
    risultato?.stato === "segnalazioni_alte"
      ? {
          box: "border-red-300 bg-red-50 text-red-950",
          badge: "bg-red-700 text-white",
          etichetta: "Segnalazioni importanti",
        }
      : risultato?.stato === "attenzione"
        ? {
            box: "border-amber-300 bg-amber-50 text-amber-950",
            badge: "bg-amber-700 text-white",
            etichetta: "Richiede attenzione",
          }
        : {
            box: "border-blue-300 bg-blue-50 text-blue-950",
            badge: "bg-blue-700 text-white",
            etichetta: "Nessuna menzione trovata nei fogli",
          }

  return (
    <div className="min-h-screen bg-[#fbfcfe]">
      <header className="sticky top-0 z-20 border-b border-gray-200 bg-white">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex min-w-0 items-center gap-2">
            <Link
              href="/"
              aria-label="Torna alla home"
              className="-ml-1.5 inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-md text-slate-700 transition-colors hover:bg-gray-100 hover:text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              <IconaArrowLeft size={20} />
            </Link>
            <div className="min-w-0">
              <h1 className="truncate text-lg font-bold text-slate-900">
                Prendo più farmaci
              </h1>
              <p className="truncate text-sm text-slate-600">
                Controllo doppioni di principio attivo e menzioni nei fogli AIFA
              </p>
            </div>
          </div>
          <AccessibilitaBar compatta />
        </div>
      </header>

      <main id="contenuto-principale" className="mx-auto max-w-4xl px-4 py-6">
        <section className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
          <div className="flex items-start gap-3">
            <IconaLayers size={22} className="mt-0.5 shrink-0 text-blue-700" />
            <div>
              <h2 className="text-lg font-bold text-slate-900">
                Aggiungi i medicinali che stai assumendo (da 2 a {MAX_FARMACI})
              </h2>
              <p className="mt-1 text-sm text-slate-700 leading-relaxed">
                Verifichiamo subito se contengono lo stesso principio attivo e
                se i rispettivi fogli illustrativi AIFA riportano avvertenze o
                controindicazioni nell&apos;assunzione insieme.
              </p>
            </div>
          </div>

          <div className="mt-4">
            <SearchBar
              onSelect={aggiungiFarmaco}
              placeholder="Cerca e aggiungi un medicinale (es. Tachipirina, Aspirina, Moment)…"
            />
          </div>

          {avvisoSelezione && (
            <p
              role="status"
              className="mt-3 rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-sm text-amber-950"
            >
              {avvisoSelezione}
            </p>
          )}

          {selezionati.length > 0 && (
            <div className="mt-4">
              <p className="text-sm font-semibold text-slate-800">
                Medicinali selezionati ({selezionati.length}/{MAX_FARMACI}):
              </p>
              <ul className="mt-2 space-y-2">
                {selezionati.map((farmaco) => (
                  <li
                    key={farmaco.id}
                    className="flex items-center justify-between gap-3 rounded-lg border border-gray-200 bg-gray-50 px-3.5 py-2.5"
                  >
                    <div className="min-w-0">
                      <Link
                        href={`/farmaco/${encodeURIComponent(farmaco.id)}`}
                        prefetch={false}
                        className="font-semibold text-slate-900 underline-offset-2 hover:text-blue-800 hover:underline"
                      >
                        {farmaco.nome}
                      </Link>
                      {farmaco.principio_attivo && (
                        <p className="text-sm text-slate-600">
                          {farmaco.principio_attivo}
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => rimuoviFarmaco(farmaco.id)}
                      aria-label={`Rimuovi ${farmaco.nome}`}
                      className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-md border border-gray-300 bg-white text-slate-700 hover:bg-gray-100 hover:text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                    >
                      <IconaX size={18} />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="mt-5 flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={selezionati.length < 2 || loading}
              onClick={() =>
                void eseguiControllo(selezionati.map((item) => item.id))
              }
              className="inline-flex min-h-[48px] items-center gap-2 rounded-lg bg-green-700 px-5 py-2.5 text-base font-semibold text-white transition-colors hover:bg-green-800 disabled:cursor-not-allowed disabled:opacity-50 focus:outline-none focus:ring-2 focus:ring-green-600 focus:ring-offset-2"
            >
              {loading
                ? "Controllo nei fogli AIFA..."
                : selezionati.length < 2
                  ? "Aggiungi almeno 2 medicinali"
                  : `Controlla questi ${selezionati.length} farmaci`}
            </button>
            {selezionati.length > 0 && (
              <button
                type="button"
                onClick={svuota}
                className="inline-flex min-h-[48px] items-center rounded-lg border border-gray-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                Svuota elenco
              </button>
            )}
          </div>

          {selezionati.length === 0 && (
            <div className="mt-6 border-t border-gray-200 pt-4">
              <p className="text-sm font-semibold text-slate-700">
                Oppure prova subito un esempio reale dal catalogo AIFA:
              </p>
              <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-3">
                {ESEMPI_RAPIDI.map((esempio) => (
                  <button
                    key={esempio.etichetta}
                    type="button"
                    onClick={() => caricaEsempio(esempio.farmaci)}
                    className="flex min-h-[44px] flex-col items-start rounded-lg border border-blue-200 bg-blue-50/70 p-3 text-left transition-colors hover:border-blue-600 hover:bg-blue-50 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  >
                    <span className="text-sm font-semibold text-blue-950">
                      {esempio.etichetta}
                    </span>
                    <span className="mt-0.5 text-sm text-slate-700 leading-snug">
                      {esempio.descrizione}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </section>

        {errore && (
          <div
            role="alert"
            className="mt-5 rounded-xl border border-red-300 bg-red-50 p-4 text-sm text-red-900"
          >
            {errore}
          </div>
        )}

        <div
          ref={risultatiRef}
          aria-live="polite"
          className="mt-6 scroll-mt-36 sm:scroll-mt-24 space-y-5"
        >
          {risultato && (
            <>
              <section
                className={`rounded-xl border-2 p-5 ${stileBanner.box}`}
              >
                <span
                  className={`inline-block rounded-full px-3 py-1 text-sm font-semibold ${stileBanner.badge}`}
                >
                  {stileBanner.etichetta}
                </span>
                <h2 className="mt-3 text-lg font-bold leading-snug">
                  {risultato.sintesi}
                </h2>
                <p className="mt-2 text-base leading-relaxed">
                  {risultato.azione}
                </p>

                <div className="mt-4 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => speak(testoRiepilogoVocale(risultato))}
                    disabled={ttsLoading}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-green-700 px-4 py-2 text-sm font-semibold text-white hover:bg-green-800 disabled:opacity-60 focus:outline-none focus:ring-2 focus:ring-green-600"
                  >
                    <IconaVolume2 size={16} />
                    {ttsLoading
                      ? "Preparo l'audio..."
                      : speaking
                        ? "Riascolta riepilogo"
                        : "Ascolta il riepilogo"}
                  </button>
                  {(speaking || ttsLoading) && (
                    <button
                      type="button"
                      onClick={stop}
                      className="inline-flex min-h-[44px] items-center rounded-lg border border-gray-400 bg-white px-4 py-2 text-sm font-semibold text-slate-900 hover:bg-gray-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                    >
                      Ferma
                    </button>
                  )}
                </div>
                {ttsError && (
                  <p role="alert" className="mt-2 text-sm text-red-800">
                    {ttsError}
                  </p>
                )}
              </section>

              {risultato.doppioni.length > 0 && (
                <section aria-labelledby="titolo-doppioni" className="space-y-3">
                  <h3
                    id="titolo-doppioni"
                    className="flex items-center gap-2 text-lg font-bold text-red-900"
                  >
                    <IconaAllerta size={20} className="shrink-0 text-red-700" />
                    Principio attivo duplicato ({risultato.doppioni.length})
                  </h3>

                  {risultato.doppioni.map((doppione) => (
                    <article
                      key={doppione.principio_attivo}
                      className="rounded-xl border border-red-300 border-l-4 border-l-red-700 bg-white p-5 shadow-sm"
                    >
                      <p className="text-base font-bold text-red-900">
                        Stesso principio attivo: {doppione.principio_attivo}
                      </p>
                      <p className="mt-1 text-sm font-medium text-slate-800">
                        Presente in:{" "}
                        {doppione.farmaci_coinvolti
                          .map((f) => f.nome)
                          .join(" · ")}
                      </p>
                      <p className="mt-2 text-base text-slate-900 leading-relaxed">
                        {doppione.messaggio}
                      </p>

                      {doppione.fonti.length > 0 && (
                        <div className="mt-4 space-y-2.5">
                          {doppione.fonti.map((fonte, idx) => {
                            const targetId = farmacoIdDaFonte(
                              fonte,
                              doppione.farmaci_coinvolti[0]?.id
                            )
                            return (
                              <div
                                key={`${fonte.blocco_id ?? "fonte"}-${idx}`}
                                className="rounded-lg bg-gray-50 border-l-4 border-blue-700 p-3.5"
                              >
                                <blockquote className="text-sm text-slate-900 leading-relaxed whitespace-pre-line">
                                  {fonte.testo_evidenziato}
                                </blockquote>
                                {targetId && (
                                  <Link
                                    href={`/farmaco/${encodeURIComponent(targetId)}${
                                      fonte.blocco_id
                                        ? `?fonte=${encodeURIComponent(fonte.blocco_id)}`
                                        : ""
                                    }`}
                                    prefetch={false}
                                    className="mt-2 inline-flex min-h-[44px] items-center text-sm font-semibold text-blue-700 underline underline-offset-2 hover:text-blue-900 focus:outline-none focus:ring-2 focus:ring-blue-600 rounded px-1"
                                  >
                                    Leggi nel foglio originale: {fonte.documento}
                                    {fonte.paragrafo
                                      ? ` (${fonte.paragrafo})`
                                      : ""}
                                  </Link>
                                )}
                              </div>
                            )
                          })}
                        </div>
                      )}
                    </article>
                  ))}
                </section>
              )}

              {risultato.interazioni.length > 0 && (
                <section
                  aria-labelledby="titolo-interazioni"
                  className="space-y-3"
                >
                  <h3
                    id="titolo-interazioni"
                    className="flex items-center gap-2 text-lg font-bold text-slate-900"
                  >
                    <IconaDoppia
                      size={20}
                      className="shrink-0 text-amber-700"
                    />
                    Menzioni trovate nei fogli illustrativi (
                    {risultato.interazioni.length})
                  </h3>

                  {risultato.interazioni.map((item, idx) => {
                    const isAlta = item.gravita === "alta"
                    return (
                      <article
                        key={`${item.farmaco_fonte_id}-${item.farmaco_altro_id}-${item.fonte.blocco_id ?? idx}`}
                        className={`rounded-xl border border-l-4 bg-white p-5 shadow-sm ${
                          isAlta
                            ? "border-red-300 border-l-red-700"
                            : "border-amber-300 border-l-amber-600"
                        }`}
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`inline-block rounded-full px-3 py-0.5 text-sm font-semibold ${
                              isAlta
                                ? "bg-red-50 text-red-900 border border-red-300"
                                : "bg-amber-50 text-amber-950 border border-amber-300"
                            }`}
                          >
                            {item.tipo === "controindicazione"
                              ? "Possibile controindicazione"
                              : isAlta
                                ? "Avvertenza importante"
                                : "Precauzione dal foglio"}
                          </span>
                          <span className="text-sm text-slate-700">
                            {item.motivo}
                          </span>
                        </div>

                        <h4 className="mt-2.5 text-base font-bold text-slate-900">
                          Nel foglio di {item.farmaco_fonte_nome}
                        </h4>
                        <p className="text-sm text-slate-700">
                          In riferimento a: {item.farmaco_altro_nome}
                        </p>

                        <blockquote className="mt-3 rounded-r-lg border-l-4 border-blue-700 bg-gray-50 p-3.5 text-sm text-slate-900 leading-relaxed whitespace-pre-line">
                          {item.estratto}
                        </blockquote>

                        <div className="mt-2">
                          <Link
                            href={`/farmaco/${encodeURIComponent(item.farmaco_fonte_id)}${
                              item.fonte.blocco_id
                                ? `?fonte=${encodeURIComponent(item.fonte.blocco_id)}`
                                : ""
                            }`}
                            prefetch={false}
                            className="inline-flex min-h-[44px] items-center text-sm font-semibold text-blue-700 underline underline-offset-2 hover:text-blue-900 focus:outline-none focus:ring-2 focus:ring-blue-600 rounded px-1"
                          >
                            Leggi nel foglio originale di{" "}
                            {item.farmaco_fonte_nome} ({item.fonte.sezione}
                            {item.fonte.paragrafo
                              ? `, ${item.fonte.paragrafo}`
                              : ""}
                            )
                          </Link>
                        </div>
                      </article>
                    )
                  })}
                </section>
              )}

              {risultato.doppioni.length === 0 &&
                risultato.interazioni.length === 0 && (
                  <section className="rounded-xl border border-gray-200 bg-white p-5">
                    <div className="flex items-start gap-2.5">
                      <IconaInfo
                        size={20}
                        className="mt-0.5 shrink-0 text-blue-700"
                      />
                      <p className="text-sm text-slate-800 leading-relaxed">
                        Questo controllo confronta i principi attivi e i testi
                        delle sezioni &ldquo;Non prenda&rdquo; e &ldquo;Altri
                        medicinali&rdquo; dei fogli AIFA selezionati. Alcune
                        interazioni dipendono da dosaggi, integratori, cibi o
                        condizioni individuali: chieda sempre conferma al medico
                        o al farmacista.
                      </p>
                    </div>
                  </section>
                )}
            </>
          )}
        </div>

        <footer className="mt-8 border-t border-gray-200 pt-4">
          <p className="text-sm text-slate-600 leading-relaxed">
            {risultato?.disclaimer ||
              "Le informazioni provengono dai fogli illustrativi AIFA. Non sostituisce il medico o il farmacista."}
          </p>
        </footer>
      </main>
    </div>
  )
}
