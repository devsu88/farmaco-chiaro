"use client"

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import {
  api,
  type DocumentoResponse,
  type FarmacoDetail,
  type FonteCitata,
  type SimplifyResponse,
} from "@/lib/api"
import { AccessibilitaBar } from "@/components/AccessibilitaBar"
import { AudioControls } from "@/components/AudioControls"
import { FormulazioniSwitcher } from "@/components/FormulazioniSwitcher"
import { OriginalDocument } from "@/components/OriginalDocument"
import { EasyText } from "@/components/EasyText"
import { ChatPanel } from "@/components/ChatPanel"
import { ScenarioWizard } from "@/components/ScenarioWizard"
import { PiuMenu } from "@/components/PiuMenu"
import { SiteFooter } from "@/components/SiteFooter"
import { Skeleton } from "@/components/Skeleton"
import { Toast } from "@/components/Toast"
import {
  IconaArrowLeft,
  IconaBookOpen,
  IconaCheckCircle,
  IconaCompass,
  IconaLayers,
  IconaMessage,
} from "@/components/Icone"
import { useTTS } from "@/hooks/useTTS"
import { useDialogFocusTrap } from "@/hooks/useDialogFocusTrap"
import {
  leggiStatoPaginaFarmaco,
  leggiVersioneInSessione,
  registraVersioneGenerata,
  salvaStatoPaginaFarmaco,
  salvaVersioneInSessione,
  versioneGiaGenerata,
} from "@/lib/versioni-generate"
import { aggiungiRicercaRecente } from "@/lib/ricerche-recenti"
import { scrollBehaviorPreferito } from "@/lib/motion"

type Vista = "semplice" | "originale"

const DESKTOP_MEDIA_QUERY = "(min-width: 1024px)"

function subscribeDesktop(callback: () => void) {
  if (typeof window === "undefined" || !window.matchMedia) return () => {}
  const mediaQuery = window.matchMedia(DESKTOP_MEDIA_QUERY)
  mediaQuery.addEventListener("change", callback)
  return () => mediaQuery.removeEventListener("change", callback)
}

function getDesktopSnapshot(): boolean {
  if (typeof window === "undefined" || !window.matchMedia) return false
  return window.matchMedia(DESKTOP_MEDIA_QUERY).matches
}

function getDesktopServerSnapshot(): boolean {
  return false
}

function costruisciDocumentoFallback(
  farmacoCaricato: FarmacoDetail
): DocumentoResponse {
  return {
    farmaco_id: farmacoCaricato.id,
    documento: `Farmaco ${farmacoCaricato.nome}`,
    sezioni: Object.entries(farmacoCaricato.sezioni).map(([titolo, testo]) => ({
      titolo,
      blocchi: [
        {
          blocco_id: `sezione-${titolo}`,
          paragrafo: "1",
          testo,
        },
      ],
    })),
  }
}

function trovaFontePerBlocco(
  documento: DocumentoResponse | null,
  bloccoId: string | null
): FonteCitata | null {
  if (!bloccoId || !documento) return null
  for (const sezione of documento.sezioni) {
    const blocco = sezione.blocchi.find((item) => item.blocco_id === bloccoId)
    if (!blocco) continue
    return {
      blocco_id: blocco.blocco_id,
      documento: documento.documento,
      sezione: sezione.titolo,
      paragrafo: blocco.paragrafo,
      testo_evidenziato: blocco.testo,
      verificata: true,
    }
  }
  return null
}

interface ClientPageProps {
  farmacoId: string
  initialFarmaco?: FarmacoDetail | null
  initialDocumento?: DocumentoResponse | null
}

const stileTabBase =
  "inline-flex min-h-[44px] items-center px-3.5 py-2 text-sm font-semibold transition-colors focus:outline-none focus:ring-2 focus:ring-inset focus:ring-blue-600"

const stileAzione =
  "inline-flex min-h-[44px] items-center gap-1.5 rounded-md border px-3 py-2 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 focus:outline-none focus:ring-2 focus:ring-offset-2"
const azioneBlu = `${stileAzione} border-blue-700 bg-white text-blue-800 hover:bg-blue-50 focus:ring-blue-600`
const azioneBluAttiva = `${stileAzione} border-blue-800 bg-blue-800 text-white hover:bg-blue-900 focus:ring-blue-600`
const azioneScenario = `${stileAzione} border-amber-700 bg-amber-50 text-amber-950 hover:bg-amber-100 focus:ring-amber-600`
const azioneNeutra = `${stileAzione} border-gray-300 bg-white text-slate-800 hover:bg-gray-50 focus:ring-blue-600`

export default function ClientPage({
  farmacoId,
  initialFarmaco = null,
  initialDocumento = null,
}: ClientPageProps) {
  const router = useRouter()
  const searchParams = useSearchParams()
  const fonteParam = searchParams.get("fonte")
  const isDesktop = useSyncExternalStore(
    subscribeDesktop,
    getDesktopSnapshot,
    getDesktopServerSnapshot
  )

  const [toast, setToast] = useState<string | null>(null)
  const notificaAudioPronto = useCallback(() => setToast("Audio pronto"), [])
  const {
    speak,
    stop,
    togglePause,
    speaking,
    paused,
    loading: ttsLoading,
    error: ttsError,
    rate: ttsRate,
    setRate: setTtsRate,
    progress: ttsProgress,
  } = useTTS(notificaAudioPronto)

  const hasInitial = Boolean(initialFarmaco && initialFarmaco.id === farmacoId)
  const [prevFarmacoId, setPrevFarmacoId] = useState(farmacoId)
  const [prevFonteParam, setPrevFonteParam] = useState<string | null>(fonteParam)
  const [farmaco, setFarmaco] = useState<FarmacoDetail | null>(
    hasInitial ? initialFarmaco : null
  )
  const [documento, setDocumento] = useState<DocumentoResponse | null>(
    hasInitial
      ? (initialDocumento ??
          (initialFarmaco ? costruisciDocumentoFallback(initialFarmaco) : null))
      : null
  )
  const [versioneFacile, setVersioneFacile] = useState<SimplifyResponse | null>(
    null
  )
  const [semplificando, setSemplificando] = useState(false)
  const [caricamentoDaCache, setCaricamentoDaCache] = useState(false)
  const [vista, setVista] = useState<Vista>(
    fonteParam ? "originale" : "semplice"
  )
  const [loading, setLoading] = useState(!hasInitial)
  const [error, setError] = useState<string | null>(null)
  const [simplifyError, setSimplifyError] = useState<string | null>(null)
  const [chatOpen, setChatOpen] = useState(false)
  const [scenarioOpen, setScenarioOpen] = useState(false)
  const [fonteEvidenziata, setFonteEvidenziata] = useState<FonteCitata | null>(
    null
  )
  const [focusFonte, setFocusFonte] = useState(0)

  if (prevFarmacoId !== farmacoId) {
    setPrevFarmacoId(farmacoId)
    setPrevFonteParam(fonteParam)
    setFarmaco(hasInitial ? initialFarmaco : null)
    setDocumento(
      hasInitial
        ? (initialDocumento ??
            (initialFarmaco
              ? costruisciDocumentoFallback(initialFarmaco)
              : null))
        : null
    )
    setLoading(!hasInitial)
    setSemplificando(false)
    setCaricamentoDaCache(false)
    setError(null)
    setSimplifyError(null)
    setVersioneFacile(null)
    setChatOpen(false)
    setScenarioOpen(false)
    setFonteEvidenziata(null)
    setToast(null)
    setVista(fonteParam ? "originale" : "semplice")
  } else if (prevFonteParam !== fonteParam) {
    setPrevFonteParam(fonteParam)
    if (fonteParam) {
      setFonteEvidenziata(null)
      setVista("originale")
      setFocusFonte((valore) => valore + 1)
    }
  }

  const semplificandoRef = useRef(false)
  const farmacoIdRef = useRef(farmacoId)
  const fonteEvidenziataRef = useRef<FonteCitata | null>(null)
  const fonteParamRef = useRef<string | null>(fonteParam)
  const chatDrawerRef = useRef<HTMLDivElement>(null)
  const chatSaltatoAFonteRef = useRef(false)
  const statoRipristinatoPerRef = useRef<string | null>(null)
  const headerRef = useRef<HTMLElement>(null)
  const [headerHeight, setHeaderHeight] = useState(152)

  useEffect(() => {
    const el = headerRef.current
    if (!el) return
    const aggiorna = () => {
      const h = Math.ceil(el.getBoundingClientRect().height)
      if (h > 0) setHeaderHeight(h)
    }
    aggiorna()
    if (typeof ResizeObserver === "undefined") return
    const ro = new ResizeObserver(aggiorna)
    ro.observe(el)
    return () => ro.disconnect()
  }, [loading, farmaco?.id])

  useEffect(() => {
    if (farmaco?.id && farmaco?.nome) {
      aggiungiRicercaRecente({ id: farmaco.id, nome: farmaco.nome })
    }
  }, [farmaco?.id, farmaco?.nome])

  useEffect(() => {
    if (!chatOpen || !isDesktop) return
    const frame = window.requestAnimationFrame(() => {
      const panel = chatDrawerRef.current
      if (!panel) return
      const rect = panel.getBoundingClientRect()
      const minTop = headerHeight + 12
      if (rect.top < minTop) {
        window.scrollBy({
          top: rect.top - minTop,
          behavior: scrollBehaviorPreferito(),
        })
      }
    })
    return () => window.cancelAnimationFrame(frame)
  }, [chatOpen, isDesktop, headerHeight])

  useEffect(() => {
    fonteParamRef.current = fonteParam
  }, [fonteParam])

  const impostaFonte = useCallback((fonte: FonteCitata | null) => {
    fonteEvidenziataRef.current = fonte
    setFonteEvidenziata(fonte)
  }, [])

  const evidenziaFonte = useCallback(
    (fonte: FonteCitata) => {
      impostaFonte(fonte)
      setFocusFonte((valore) => valore + 1)
      setVista("originale")
    },
    [impostaFonte]
  )

  const evidenziaFonteDaChat = useCallback(
    (fonte: FonteCitata, daClickUtente = false) => {
      impostaFonte(fonte)
      setFocusFonte((valore) => valore + 1)
      if (daClickUtente) {
        setVista("originale")
        if (!isDesktop) {
          chatSaltatoAFonteRef.current = true
          setChatOpen(false)
        }
      }
    },
    [impostaFonte, isDesktop]
  )

  const chiudiChat = useCallback(() => {
    setChatOpen(false)
  }, [])

  useEffect(() => {
    if (chatOpen) {
      chatSaltatoAFonteRef.current = false
    }
  }, [chatOpen])

  useDialogFocusTrap({
    open: chatOpen && !isDesktop,
    containerRef: chatDrawerRef,
    onClose: chiudiChat,
    shouldRestoreFocus: () => !chatSaltatoAFonteRef.current,
  })

  const semplifica = useCallback(
    async (forza = false, notifica = true, daCache = false) => {
      if (semplificandoRef.current) return
      const idChiamata = farmacoId
      semplificandoRef.current = true
      setCaricamentoDaCache(daCache && !forza)
      setSemplificando(true)
      setSimplifyError(null)

      try {
        const versione = await api.simplify({
          farmaco_id: farmacoId,
          sezione: "tutta",
          forza,
        })
        if (farmacoIdRef.current !== idChiamata) return
        const versioneValida =
          !versione.errore && versione.versione_facile.length > 0
        if (!versioneValida) {
          setVersioneFacile(null)
          setSimplifyError(
            versione.errore ||
              "La versione semplificata non è disponibile al momento. Consulta il foglio illustrativo originale."
          )
          return
        }
        setVersioneFacile(versione)
        if (!fonteEvidenziataRef.current) impostaFonte(null)
        registraVersioneGenerata(farmacoId)
        salvaVersioneInSessione(farmacoId, versione)
        if (notifica) {
          setToast(
            versione.cached
              ? "Versione già disponibile"
              : "Versione facile generata"
          )
        }
      } catch (err) {
        if (farmacoIdRef.current !== idChiamata) return
        setSimplifyError(
          err instanceof Error ? err.message : "Semplificazione non disponibile"
        )
      } finally {
        if (farmacoIdRef.current === idChiamata) {
          semplificandoRef.current = false
          setSemplificando(false)
          setCaricamentoDaCache(false)
        }
      }
    },
    [farmacoId, impostaFonte]
  )

  // Ripristina stato vista/banner/scroll salvato in sessione quando si torna da guida o scheda.
  useEffect(() => {
    if (fonteParamRef.current) {
      statoRipristinatoPerRef.current = farmacoId
      return
    }
    const salvato = leggiStatoPaginaFarmaco(farmacoId)
    if (!salvato) {
      statoRipristinatoPerRef.current = farmacoId
      return
    }
    let frameScroll = 0
    const frame = window.requestAnimationFrame(() => {
      setVista(salvato.vista)
      if (salvato.fonteEvidenziata) {
        impostaFonte(salvato.fonteEvidenziata)
      }
      statoRipristinatoPerRef.current = farmacoId
      if (salvato.scrollY > 0) {
        frameScroll = window.requestAnimationFrame(() => {
          window.scrollTo({ top: salvato.scrollY, behavior: "auto" })
        })
      }
    })
    return () => {
      window.cancelAnimationFrame(frame)
      if (frameScroll) window.cancelAnimationFrame(frameScroll)
    }
  }, [farmacoId, impostaFonte])

  // Salva stato vista/banner/scroll durante la permanenza e allo smontaggio.
  useEffect(() => {
    const salva = () => {
      if (statoRipristinatoPerRef.current !== farmacoId) return
      salvaStatoPaginaFarmaco(farmacoId, {
        vista,
        fonteEvidenziata: fonteEvidenziataRef.current,
        scrollY: typeof window !== "undefined" ? Math.round(window.scrollY) : 0,
      })
    }
    salva()
    window.addEventListener("pagehide", salva)
    return () => {
      salva()
      window.removeEventListener("pagehide", salva)
    }
  }, [farmacoId, vista, fonteEvidenziata])

  useEffect(() => {
    let cancelled = false
    const controller = new AbortController()

    farmacoIdRef.current = farmacoId
    semplificandoRef.current = false
    stop()

    const ripristinaVersioneFacile = () => {
      const inSessione = leggiVersioneInSessione(farmacoId)
      if (inSessione) {
        setVersioneFacile(inSessione)
        return
      }
      if (!fonteParamRef.current && versioneGiaGenerata(farmacoId)) {
        void semplifica(false, false, true)
      }
    }

    if (hasInitial) {
      ripristinaVersioneFacile()
      return () => {
        cancelled = true
        controller.abort()
      }
    }

    const carica = async () => {
      const [farmacoRes, documentoRes] = await Promise.allSettled([
        api.getFarmaco(farmacoId, controller.signal),
        api.getDocumento(farmacoId, controller.signal),
      ])

      if (cancelled || controller.signal.aborted) return

      if (farmacoRes.status === "rejected") {
        setError(
          farmacoRes.reason instanceof Error
            ? farmacoRes.reason.message
            : "Errore nel caricamento del farmaco"
        )
        setLoading(false)
        return
      }

      const farmacoCaricato = farmacoRes.value
      const documentoCaricato =
        documentoRes.status === "fulfilled"
          ? documentoRes.value
          : costruisciDocumentoFallback(farmacoCaricato)

      setFarmaco(farmacoCaricato)
      setDocumento(documentoCaricato)
      setLoading(false)

      ripristinaVersioneFacile()
    }

    void carica()
    return () => {
      cancelled = true
      controller.abort()
    }
  }, [farmacoId, hasInitial, semplifica, stop])

  const fonteDaUrl = trovaFontePerBlocco(documento, fonteParam)
  const fonteAttiva = fonteEvidenziata ?? fonteDaUrl

  const versioneFacileValida = Boolean(
    versioneFacile &&
      !versioneFacile.errore &&
      versioneFacile.versione_facile.length > 0
  )

  const testoDaLeggere = versioneFacileValida && versioneFacile
    ? [versioneFacile.una_frase, ...versioneFacile.versione_facile].join(" ")
    : ""

  const onKeyDownTab = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return
    event.preventDefault()
    const nuova: Vista = vista === "semplice" ? "originale" : "semplice"
    setVista(nuova)
    document.getElementById(`tab-${nuova}`)?.focus()
  }

  if (loading) {
    return (
      <main
        id="contenuto-principale"
        aria-busy="true"
        className="min-h-screen bg-[#fbfcfe] px-4 py-6"
      >
        <p className="sr-only">Sto caricando il foglio illustrativo…</p>
        <div
          aria-hidden="true"
          className="mx-auto max-w-6xl rounded-md border border-gray-200 bg-white p-5"
        >
          <div className="flex items-center gap-2">
            <Skeleton className="h-2.5 w-2.5 rounded-full" />
            <Skeleton className="h-2 w-[120px]" />
          </div>
          <Skeleton className="mt-3 h-3.5 w-3/5" />
          <Skeleton className="mt-3 h-2.5 w-[90%]" />
          <Skeleton className="mt-2 h-2.5 w-[84%]" />
          <Skeleton className="mt-2 h-2.5 w-[55%]" />
          <div className="mt-4 flex gap-2">
            <Skeleton className="h-[44px] w-[110px] rounded-md" />
            <Skeleton className="h-[44px] w-[80px] rounded-md" />
          </div>
        </div>
      </main>
    )
  }

  if (error) {
    return (
      <main
        id="contenuto-principale"
        className="min-h-screen bg-red-50 flex flex-col items-center justify-center p-8"
      >
        <div
          role="alert"
          className="bg-white border-2 border-red-300 rounded-xl p-6 max-w-lg w-full shadow-sm"
        >
          <h1 className="text-xl font-bold text-red-900 mb-2">
            Errore nel caricamento
          </h1>
          <p className="text-sm text-red-900 mb-5 leading-relaxed">{error}</p>
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex min-h-[44px] items-center px-4 py-2 bg-blue-700 text-white text-sm font-semibold rounded-lg hover:bg-blue-800 focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              Riprova
            </button>
            <Link
              href="/"
              className="inline-flex min-h-[44px] items-center px-4 py-2 text-sm font-semibold border border-gray-300 text-gray-800 hover:bg-gray-100 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              Torna alla lista
            </Link>
          </div>
        </div>
      </main>
    )
  }

  if (!farmaco) {
    return (
      <main
        id="contenuto-principale"
        className="min-h-screen bg-gray-50 flex flex-col items-center justify-center p-8 text-center"
      >
        <h1 className="text-xl font-bold text-gray-900">Farmaco non trovato</h1>
        <p className="mt-2 text-sm text-gray-700">
          Controlla l&apos;indirizzo o cerca un altro farmaco nel catalogo AIFA.
        </p>
        <Link
          href="/"
          className="mt-5 inline-flex min-h-[44px] items-center px-4 py-2 bg-blue-700 text-white text-sm font-semibold rounded-lg hover:bg-blue-800 focus:outline-none focus:ring-2 focus:ring-blue-600"
        >
          Torna alla home
        </Link>
      </main>
    )
  }

  const mostraPannelloSemplice =
    vista === "semplice"
      ? chatOpen
        ? "block lg:hidden"
        : "block"
      : chatOpen
        ? "hidden"
        : "hidden lg:block"

  return (
    <div
      className="min-h-screen bg-[#fbfcfe]"
      style={{ "--fc-header-h": `${headerHeight}px` } as CSSProperties}
    >
      <header
        ref={headerRef}
        className="sticky top-0 z-20 border-b border-gray-200 bg-white"
      >
        <div className="mx-auto max-w-6xl px-4 py-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex min-w-0 flex-1 items-start gap-2">
              <Link
                href="/"
                aria-label="Torna alla home"
                className="-ml-1.5 inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-md text-slate-700 transition-colors hover:bg-gray-100 hover:text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                <IconaArrowLeft size={20} />
              </Link>
              <div className="min-w-0">
                <h1 className="truncate text-lg font-bold text-slate-900">
                  {farmaco.nome}
                </h1>
                <p className="truncate text-sm text-slate-600">
                  {farmaco.principio_attivo} · Foglio illustrativo AIFA
                </p>
              </div>
            </div>
            <AccessibilitaBar compatta />
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <div
              role="tablist"
              aria-label="Vista del foglio illustrativo"
              onKeyDown={onKeyDownTab}
              className="inline-flex rounded-md border border-gray-300 p-0.5 lg:hidden"
            >
              <button
                id="tab-semplice"
                type="button"
                role="tab"
                tabIndex={vista === "semplice" ? 0 : -1}
                aria-selected={vista === "semplice"}
                aria-controls="pannello-semplice"
                onClick={() => setVista("semplice")}
                className={`${stileTabBase} rounded-sm ${
                  vista === "semplice"
                    ? "bg-gray-900 text-white"
                    : "text-slate-700 hover:text-slate-900"
                }`}
              >
                Semplice
              </button>
              <button
                id="tab-originale"
                type="button"
                role="tab"
                tabIndex={vista === "originale" ? 0 : -1}
                aria-selected={vista === "originale"}
                aria-controls="pannello-originale"
                onClick={() => setVista("originale")}
                className={`${stileTabBase} rounded-sm ${
                  vista === "originale"
                    ? "bg-gray-900 text-white"
                    : "text-slate-700 hover:text-slate-900"
                }`}
              >
                Originale
              </button>
            </div>

            <Link
              href={`/farmaco/${farmacoId}/guida`}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md bg-blue-700 px-3.5 py-2 text-sm font-semibold text-white transition-colors hover:bg-blue-800 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:ring-offset-2"
            >
              <IconaCompass size={16} />
              Guidami
            </Link>

            <button
              type="button"
              onClick={() => setScenarioOpen(true)}
              className={azioneScenario}
            >
              Cosa faccio se…?
            </button>

            <Link
              href={`/interazioni?farmaco=${encodeURIComponent(farmacoId)}`}
              className={azioneNeutra}
            >
              <IconaLayers size={16} />
              Prendo altri farmaci
            </Link>

            <button
              type="button"
              aria-pressed={chatOpen}
              onClick={() => setChatOpen((prev) => !prev)}
              className={chatOpen ? azioneBluAttiva : azioneBlu}
            >
              <IconaMessage size={16} />
              {chatOpen ? "Chiudi chat" : "Chat"}
            </button>

            <div className="ml-auto">
              <PiuMenu
                semplificando={semplificando}
                mostraRigenera={versioneFacileValida}
                onCondividi={() => router.push(`/scheda/${farmacoId}`)}
                onRigenera={() => {
                  setChatOpen(false)
                  setVista("semplice")
                  void semplifica(true)
                }}
                onStampa={() => window.print()}
              />
            </div>
          </div>
        </div>
      </header>

      <main
        id="contenuto-principale"
        className="mx-auto max-w-6xl px-4 py-6"
      >
        <FormulazioniSwitcher
          formulazioni={farmaco.formulazioni ?? []}
          nomeFarmaco={farmaco.nome}
        />

        {!semplificando && simplifyError && (
          <div
            role="alert"
            className="mb-4 p-4 bg-red-50 rounded-lg border border-red-300 text-sm text-red-900"
          >
            {simplifyError}
          </div>
        )}

        <div className="lg:grid lg:grid-cols-2 lg:items-start lg:gap-6">
          <div className="min-w-0">
            <div
              id="pannello-semplice"
              role={!isDesktop ? "tabpanel" : undefined}
              aria-labelledby={!isDesktop ? "tab-semplice" : undefined}
              className={`space-y-4 ${mostraPannelloSemplice}`}
            >
              {semplificando && (
                <div className="bg-white border border-green-200 rounded-lg p-8 flex flex-col items-center justify-center min-h-[200px]">
                  <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-green-700 mb-4" />
                  <p className="text-sm font-medium text-gray-800">
                    {caricamentoDaCache
                      ? "Recupero la versione facile salvata…"
                      : "Sto generando la versione semplificata..."}
                  </p>
                  {!caricamentoDaCache && (
                    <p className="text-sm text-gray-600 mt-1">
                      Può richiedere fino a 30 secondi
                    </p>
                  )}
                </div>
              )}

              {!semplificando && versioneFacileValida && versioneFacile && (
                <>
                  <EasyText
                    unaFrase={versioneFacile.una_frase}
                    versioneFacile={versioneFacile.versione_facile}
                    glossario={versioneFacile.glossario}
                    domandeFarmacista={versioneFacile.domande_farmacista}
                    dosaggiPreservati={
                      versioneFacile.entita_verificate?.dosaggi_preservati
                    }
                    errore={versioneFacile.errore}
                  />

                  <div className="border border-gray-200 border-l-4 border-l-blue-700 bg-white p-4 rounded-r-lg">
                    <p className="text-sm text-slate-700 leading-relaxed">
                      Qui trovi solo l&apos;essenziale. Per un dettaglio o un
                      dubbio specifico, approfondisci con la chat citata.
                    </p>
                    <button
                      type="button"
                      onClick={() => setChatOpen(true)}
                      disabled={chatOpen}
                      className={`${azioneBlu} mt-3`}
                    >
                      <IconaMessage size={16} />
                      {chatOpen ? "Chat aperta" : "Chiedi alla chat"}
                    </button>
                  </div>

                  <div className="border-t border-gray-200 pt-4 space-y-2">
                    {versioneFacile.cached && (
                      <p className="text-sm text-slate-600">
                        Versione già disponibile, caricata dalla cache.
                      </p>
                    )}
                    <AudioControls
                      labelAscolta="Ascolta la versione facile"
                      speaking={speaking}
                      paused={paused}
                      loading={ttsLoading}
                      progress={ttsProgress}
                      rate={ttsRate}
                      error={ttsError}
                      onSpeak={() => speak(testoDaLeggere)}
                      onTogglePause={togglePause}
                      onStop={stop}
                      onChangeRate={setTtsRate}
                    />
                  </div>
                </>
              )}

              {!semplificando && !versioneFacileValida && (
                <>
                  <section className="border border-gray-200 border-l-4 border-l-green-700 bg-white rounded-r-lg p-5">
                    <p className="text-sm font-semibold uppercase tracking-wider text-green-800">
                      Versione facile da leggere
                    </p>
                    <h2 className="mt-2 text-lg font-semibold text-slate-900">
                      Faccio una versione semplice e chiara del foglio
                      illustrativo.
                    </h2>
                    <p className="mt-1 text-sm text-slate-700 leading-relaxed">
                      Parte dal testo AIFA e non cambia dosi né avvertenze.
                    </p>
                    <div className="mt-4 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => void semplifica()}
                        disabled={semplificando}
                        className="inline-flex min-h-[44px] items-center gap-2 rounded-md bg-green-700 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-green-800 disabled:cursor-not-allowed disabled:opacity-60 focus:outline-none focus:ring-2 focus:ring-green-600 focus:ring-offset-2"
                      >
                        <IconaCheckCircle size={16} />
                        Genera la versione facile
                      </button>
                      <button
                        type="button"
                        onClick={() => setVista("originale")}
                        className={`${azioneNeutra} lg:hidden`}
                      >
                        <IconaBookOpen size={16} />
                        Leggi il foglio originale
                      </button>
                    </div>
                  </section>
                </>
              )}
            </div>

            {chatOpen && !isDesktop && (
              <div
                aria-hidden="true"
                onClick={chiudiChat}
                className="fixed inset-0 z-20 bg-black/40 lg:hidden"
              />
            )}

            <div
              ref={chatDrawerRef}
              role={chatOpen && !isDesktop ? "dialog" : undefined}
              aria-modal={chatOpen && !isDesktop ? true : undefined}
              aria-label={
                chatOpen && !isDesktop ? "Chat sul farmaco" : undefined
              }
              className={
                chatOpen
                  ? isDesktop
                    ? "block"
                    : "fixed inset-y-0 right-0 z-30 flex h-dvh w-full max-w-md flex-col overflow-hidden border-l border-gray-200 bg-white shadow-xl [&>section]:h-full [&>section]:rounded-none [&>section]:border-0 [&>section]:shadow-none"
                  : "hidden"
              }
            >
              <ChatPanel
                farmacoId={farmacoId}
                isOpen={chatOpen}
                onClose={chiudiChat}
                onHighlightSource={evidenziaFonteDaChat}
              />
            </div>
          </div>

          <div
            id="pannello-originale"
            role={!isDesktop ? "tabpanel" : undefined}
            aria-labelledby={!isDesktop ? "tab-originale" : undefined}
            className={`min-w-0 lg:sticky lg:top-[calc(var(--fc-header-h,152px)+12px)] ${
              vista === "originale" ? "block" : "hidden lg:block"
            }`}
          >
            <OriginalDocument
              documento={documento}
              fonte={fonteAttiva}
              focusNonce={focusFonte}
            />
          </div>
        </div>

        <SiteFooter
          disclaimer="Fonte: fogli illustrativi AIFA · Non sostituisce il parere del medico o del farmacista."
          className="mt-8"
        />
      </main>

      <ScenarioWizard
        farmacoId={farmacoId}
        open={scenarioOpen}
        onClose={() => setScenarioOpen(false)}
        onHighlightSource={evidenziaFonte}
      />

      {toast && (
        <Toast
          key={toast}
          messaggio={toast}
          onChiuso={() => setToast(null)}
        />
      )}
    </div>
  )
}
