"use client"

import Link from "next/link"
import { useState, useSyncExternalStore } from "react"
import { useRouter } from "next/navigation"
import { SearchBar } from "@/components/SearchBar"
import { AccessibilitaBar } from "@/components/AccessibilitaBar"
import { SiteFooter } from "@/components/SiteFooter"
import {
  IconaBookOpen,
  IconaCheckCircle,
  IconaHeadphones,
  IconaInfo,
  IconaLayers,
  IconaX,
} from "@/components/Icone"
import { FARMACI_COMUNI, TOTALE_FARMACI } from "@/lib/farmaci-comuni"
import {
  aggiungiRicercaRecente,
  cancellaRicercheRecenti,
  getRicercheRecentiServerSnapshot,
  getRicercheRecentiSnapshot,
  ripristinaRicercheRecenti,
  subscribeRicercheRecenti,
  type RicercaRecente,
} from "@/lib/ricerche-recenti"

const FUNZIONI = [
  {
    icona: IconaBookOpen,
    coloreIcona: "text-blue-700",
    titolo: "Trova",
    descrizione: "Ricerca per nome, principio attivo o sintomo",
  },
  {
    icona: IconaCheckCircle,
    coloreIcona: "text-green-700",
    titolo: "Leggi",
    descrizione: "Versione semplice con fonti AIFA citate",
  },
  {
    icona: IconaHeadphones,
    coloreIcona: "text-blue-700",
    titolo: "Ascolta",
    descrizione: "Lettura audio e chat con rimando al foglio",
  },
]

export default function Home() {
  const router = useRouter()
  // La cronologia vive in localStorage: lo snapshot del server è vuoto, quindi
  // il primo render del client coincide con quello del server e si aggiorna
  // solo dopo l'idratazione.
  const ricercheRecenti = useSyncExternalStore(
    subscribeRicercheRecenti,
    getRicercheRecentiSnapshot,
    getRicercheRecentiServerSnapshot
  )
  const [ricercheCancellate, setRicercheCancellate] = useState<
    RicercaRecente[] | null
  >(null)

  const apriFarmaco = (id: string, nome?: string) => {
    const etichetta =
      nome?.trim() || FARMACI_COMUNI.find((farmaco) => farmaco.id === id)?.nome
    if (etichetta) {
      setRicercheCancellate(null)
      aggiungiRicercaRecente({ id, nome: etichetta })
    }
    router.push(`/farmaco/${id}`)
  }

  const ricordaRicerca = (ricerca: RicercaRecente) => {
    setRicercheCancellate(null)
    aggiungiRicercaRecente(ricerca)
  }

  const gestisciCancellaRecenti = () => {
    if (ricercheRecenti.length === 0) return
    setRicercheCancellate(ricercheRecenti)
    cancellaRicercheRecenti()
  }

  const annullaCancellazioneRecenti = () => {
    if (!ricercheCancellate || ricercheCancellate.length === 0) return
    ripristinaRicercheRecenti(ricercheCancellate)
    setRicercheCancellate(null)
  }

  return (
    <div className="min-h-screen bg-[#fbfcfe]">
      <header className="border-b border-gray-200 bg-white">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div>
            <p className="text-base font-bold tracking-wider text-slate-900">
              FARMACO<span className="text-blue-700">CHIARO</span>
            </p>
            <p className="text-sm text-slate-600">Fogli illustrativi AIFA</p>
          </div>
          <AccessibilitaBar />
        </div>
      </header>

      <main id="contenuto-principale" className="mx-auto max-w-4xl px-4 py-6">
        <div className="border-l-4 border-blue-700 pl-3.5">
          <h1 className="text-xl font-bold text-slate-900 leading-snug">
            Il foglio illustrativo, spiegato in modo facile da leggere
          </h1>
        </div>

        <div className="mt-5">
          <SearchBar
            onSelect={apriFarmaco}
            placeholder="Cerca farmaco, principio attivo o sintomo…"
          />
        </div>

        <div className="mx-auto mt-4">
          <div className="flex items-start gap-2.5 border border-gray-200 border-l-4 border-l-blue-700 bg-gray-50 p-3.5 rounded-r-md">
            <IconaBookOpen
              size={18}
              className="mt-0.5 shrink-0 text-blue-700"
            />
            <p className="text-sm text-gray-800 leading-relaxed">
              <strong className="font-semibold text-gray-900">
                {TOTALE_FARMACI} fogli illustrativi ufficiali AIFA
              </strong>{" "}
              consultabili con linguaggio semplice e fonti citate.
            </p>
          </div>
          <p className="mt-2 flex items-center gap-1.5 text-sm text-gray-600">
            <IconaInfo size={15} className="shrink-0" />
            Il catalogo è in aggiornamento: nuovi farmaci vengono aggiunti man
            mano.
          </p>
        </div>

        <section
          aria-labelledby="titolo-piu-farmaci"
          className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-blue-200 bg-blue-50 p-4"
        >
          <div className="flex min-w-0 flex-1 items-start gap-2.5">
            <IconaLayers
              size={20}
              className="mt-0.5 shrink-0 text-blue-700"
            />
            <div>
              <h2
                id="titolo-piu-farmaci"
                className="text-base font-bold text-slate-900"
              >
                Prendi più di un farmaco?
              </h2>
              <p className="mt-0.5 text-sm text-slate-700 leading-relaxed">
                Controlla doppioni di principio attivo e possibili interazioni
                citate nei fogli illustrativi AIFA.
              </p>
            </div>
          </div>
          <Link
            href="/interazioni"
            className="inline-flex min-h-[44px] shrink-0 items-center rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-blue-800 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:ring-offset-2"
          >
            Controlla più farmaci
          </Link>
        </section>

        <section aria-labelledby="titolo-piu-consultati" className="mt-6">
          <h2
            id="titolo-piu-consultati"
            className="text-sm font-semibold uppercase tracking-wider text-slate-700"
          >
            Più consultati
          </h2>
          <div className="mt-2.5 flex flex-wrap gap-2">
            {FARMACI_COMUNI.map((farmaco) => (
              <Link
                key={farmaco.id}
                href={`/farmaco/${farmaco.id}`}
                onClick={() => ricordaRicerca(farmaco)}
                className="inline-flex min-h-[44px] items-center rounded-md border border-blue-200 bg-white px-3.5 py-2 text-sm font-medium text-blue-800 transition-colors hover:border-blue-600 hover:bg-blue-50 hover:text-blue-950 focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                {farmaco.nome}
              </Link>
            ))}
          </div>
        </section>

        {ricercheRecenti.length > 0 && (
          <section
            aria-label="Le tue ricerche recenti"
            className="mt-5 flex flex-wrap items-center gap-2 text-sm text-slate-700"
          >
            <IconaInfo size={15} className="shrink-0 text-slate-600" />
            <span>Le tue ricerche recenti:</span>
            {ricercheRecenti.map((ricerca) => (
              <Link
                key={ricerca.id}
                href={`/farmaco/${ricerca.id}`}
                onClick={() => ricordaRicerca(ricerca)}
                title={`Apri ${ricerca.nome}`}
                className="inline-flex min-h-[44px] items-center rounded-md border border-gray-200 bg-white px-3 py-1.5 font-semibold text-slate-800 hover:border-blue-600 hover:text-blue-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                {ricerca.nome}
              </Link>
            ))}
            <span className="text-slate-600">(solo sul tuo dispositivo)</span>
            <button
              type="button"
              onClick={gestisciCancellaRecenti}
              aria-label="Cancella le ricerche recenti"
              title="Cancella le ricerche recenti"
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md text-slate-600 transition-colors hover:bg-gray-100 hover:text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              <IconaX size={18} />
            </button>
          </section>
        )}

        {ricercheRecenti.length === 0 &&
          ricercheCancellate &&
          ricercheCancellate.length > 0 && (
            <div
              role="status"
              aria-live="polite"
              className="mt-5 flex flex-wrap items-center gap-3 rounded-lg border border-gray-200 bg-white px-4 py-2.5 text-sm text-slate-800"
            >
              <span>Ricerche recenti rimosse da questo dispositivo.</span>
              <button
                type="button"
                onClick={annullaCancellazioneRecenti}
                className="inline-flex min-h-[44px] items-center rounded-md border border-blue-700 bg-white px-3 py-1.5 text-sm font-semibold text-blue-800 hover:bg-blue-50 focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                Annulla
              </button>
              <button
                type="button"
                onClick={() => setRicercheCancellate(null)}
                aria-label="Chiudi avviso ricerche rimosse"
                className="inline-flex min-h-[44px] items-center rounded-md px-2.5 py-1.5 text-sm font-medium text-slate-700 hover:bg-gray-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                Chiudi
              </button>
            </div>
          )}

        <ul className="mt-8 grid grid-cols-1 sm:grid-cols-3 border-t border-gray-200 divide-y sm:divide-y-0 sm:divide-x divide-gray-200">
          {FUNZIONI.map((funzione) => {
            const Icona = funzione.icona
            return (
              <li key={funzione.titolo} className="px-3 py-4">
                <Icona size={18} className={funzione.coloreIcona} />
                <p className="mt-2 text-sm font-semibold uppercase tracking-wider text-slate-900">
                  {funzione.titolo}
                </p>
                <p className="mt-1 text-sm text-slate-700 leading-relaxed">
                  {funzione.descrizione}
                </p>
              </li>
            )
          })}
        </ul>
      </main>

      <div className="mx-auto max-w-4xl px-4 pb-8">
        <SiteFooter />
      </div>
    </div>
  )
}
