"use client"

import { useEffect, useMemo, useRef } from "react"
import { HighlightSpan } from "./HighlightSpan"
import type { DocumentoResponse, FonteCitata } from "@/lib/api"
import {
  analizzaContenutoDocumento,
  formattaTitoloFonte,
} from "@/lib/format"
import { scrollBehaviorPreferito } from "@/lib/motion"

interface OriginalDocumentProps {
  documento: DocumentoResponse | null
  fonte?: FonteCitata | null
  focusNonce?: number
}

export function OriginalDocument({
  documento,
  fonte,
  focusNonce = 0,
}: OriginalDocumentProps) {
  const containerRef = useRef<HTMLElement>(null)
  const stickyHeaderRef = useRef<HTMLDivElement>(null)

  const bloccoAttivo = useMemo(() => {
    if (!documento || !fonte) return null

    const blocchi = documento.sezioni.flatMap((sezione) => sezione.blocchi)
    if (fonte.blocco_id && blocchi.some((b) => b.blocco_id === fonte.blocco_id)) {
      return fonte.blocco_id
    }

    const span = fonte.testo_evidenziato?.toLowerCase()
    if (!span) return null
    return (
      blocchi.find((b) => b.testo.toLowerCase().includes(span))?.blocco_id ?? null
    )
  }, [documento, fonte])

  useEffect(() => {
    if (!bloccoAttivo) return
    const frame = window.requestAnimationFrame(() => {
      const container = containerRef.current
      const elemento = document.getElementById(`blocco-${bloccoAttivo}`)
      if (!elemento) return
      // Se il blocco citato è il primo della sua sezione, includi anche il titolo <h2>
      // sopra di esso per non lasciarlo nascosto sotto il banner "Fonte citata".
      const sezioneHeading = elemento.closest("section")?.querySelector("h2")
      const targetEl =
        sezioneHeading && elemento.previousElementSibling === sezioneHeading
          ? sezioneHeading
          : elemento

      if (container && container.scrollHeight > container.clientHeight) {
        const containerRect = container.getBoundingClientRect()
        const elemRect = targetEl.getBoundingClientRect()
        const headerOffset = (stickyHeaderRef.current?.offsetHeight ?? 0) + 16
        const targetTop =
          container.scrollTop +
          (elemRect.top - containerRect.top) -
          headerOffset
        if (typeof container.scrollTo === "function") {
          container.scrollTo({
            top: Math.max(0, targetTop),
            behavior: scrollBehaviorPreferito(),
          })
        } else {
          container.scrollTop = Math.max(0, targetTop)
        }
      } else {
        const pageHeader = document.querySelector("header")
        const pageHeaderH = pageHeader?.getBoundingClientRect().height ?? 0
        const innerHeaderH = stickyHeaderRef.current?.offsetHeight ?? 0
        const targetY =
          targetEl.getBoundingClientRect().top +
          window.scrollY -
          pageHeaderH -
          innerHeaderH -
          16
        if (typeof window.scrollTo === "function") {
          window.scrollTo({
            top: Math.max(0, targetY),
            behavior: scrollBehaviorPreferito(),
          })
        } else {
          targetEl.scrollIntoView?.({
            behavior: scrollBehaviorPreferito(),
            block: "start",
          })
        }
      }
    })
    return () => window.cancelAnimationFrame(frame)
  }, [bloccoAttivo, focusNonce])

  if (!documento) {
    return (
      <div className="bg-gray-50 border border-gray-200 rounded-lg p-4 text-sm text-gray-700">
        Documento originale non disponibile.
      </div>
    )
  }

  return (
    <section
      ref={containerRef}
      aria-label="Foglio illustrativo originale"
      className="max-w-full bg-gray-50 border border-gray-200 rounded-lg"
    >
      <div
        ref={stickyHeaderRef}
        className="sticky top-[var(--fc-header-h,152px)] z-10 bg-gray-50 px-4 pt-4 pb-3 border-b border-gray-200 rounded-t-lg print:static print:bg-white"
      >
        <div className="flex items-center gap-2">
          <span aria-hidden="true" className="w-2 h-2 rounded-full bg-gray-500" />
          <span className="text-sm font-semibold text-gray-700 uppercase tracking-wider">
            {documento.documento}
          </span>
        </div>
        {fonte && (
          <div
            role="status"
            className="mt-2 p-2.5 bg-blue-50 rounded border border-blue-200"
          >
            <p className="text-sm font-medium text-blue-900">
              Fonte citata: {formattaTitoloFonte(fonte)}
              {fonte.verificata === false ? " (non verificata)" : ""}
            </p>
          </div>
        )}
      </div>

      <div className="px-4 py-4 text-base text-gray-800 leading-relaxed">
        {documento.sezioni.map((sezione) => (
          <section key={sezione.titolo} className="mb-6">
            <h2 className="text-base font-bold text-gray-900 mb-2">
              {sezione.titolo}
            </h2>
            {sezione.blocchi.map((blocco) => {
              const attivo = blocco.blocco_id === bloccoAttivo
              const segmenti = analizzaContenutoDocumento(blocco.testo)
              const renderTesto = (valore: string) =>
                attivo && fonte ? (
                  <HighlightSpan
                    testo={valore}
                    evidenzia={fonte.testo_evidenziato}
                  />
                ) : (
                  valore
                )
              return (
                <div
                  key={attivo ? `${blocco.blocco_id}-${focusNonce}` : blocco.blocco_id}
                  id={`blocco-${blocco.blocco_id}`}
                  className={`mb-3 space-y-2 rounded px-2 py-1 ${
                    attivo ? "fc-flash bg-yellow-50 ring-1 ring-yellow-300" : ""
                  }`}
                >
                  {segmenti.map((seg, idx) => {
                    if (seg.tipo === "testo") {
                      return (
                        <div key={idx} className="whitespace-pre-line">
                          {renderTesto(seg.contenuto)}
                        </div>
                      )
                    }
                    const colCount =
                      seg.intestazione?.length ?? seg.righe[0]?.length ?? 0
                    const larghezzeCol =
                      colCount === 5
                        ? ["15%", "21%", "16%", "32%", "16%"]
                        : colCount === 4
                          ? ["20%", "25%", "25%", "30%"]
                          : null
                    return (
                      <div key={idx} className="my-2">
                        {colCount >= 4 && (
                          <p className="mb-1 text-xs text-slate-600 lg:hidden print:hidden">
                            Scorri la tabella lateralmente per leggere tutte le colonne →
                          </p>
                        )}
                        <div
                          tabIndex={0}
                          role="region"
                          aria-label={
                            seg.didascalia ?? "Tabella del foglio illustrativo"
                          }
                          className="w-full max-w-full overflow-x-auto rounded-md border border-gray-300 bg-white focus:outline-none focus:ring-2 focus:ring-blue-600 print:overflow-visible"
                        >
                          <table
                            lang="it"
                            className={`w-full border-collapse text-left text-xs leading-snug lg:table-fixed ${
                              colCount >= 4 ? "min-w-[460px] lg:min-w-0" : ""
                            }`}
                          >
                            {seg.didascalia && (
                              <caption className="sr-only">
                                {seg.didascalia}
                              </caption>
                            )}
                            {larghezzeCol && (
                              <colgroup>
                                {larghezzeCol.map((w, colIdx) => (
                                  <col key={colIdx} style={{ width: w }} />
                                ))}
                              </colgroup>
                            )}
                            {seg.intestazione && (
                              <thead>
                                <tr className="border-b border-gray-300 bg-slate-100">
                                  {seg.intestazione.map((cella, colIdx) => (
                                    <th
                                      key={colIdx}
                                      scope="col"
                                      className="border-r border-gray-200 px-1.5 py-1.5 sm:px-2 sm:py-1.5 font-semibold text-slate-900 last:border-r-0 align-top hyphens-auto [overflow-wrap:anywhere]"
                                    >
                                      {renderTesto(cella)}
                                    </th>
                                  ))}
                                </tr>
                              </thead>
                            )}
                            <tbody>
                              {seg.righe.map((riga, rowIdx) => (
                                <tr
                                  key={rowIdx}
                                  className="border-b border-gray-200 last:border-b-0 even:bg-slate-50/70"
                                >
                                  {riga.map((cella, colIdx) =>
                                    colIdx === 0 && seg.intestazione ? (
                                      <th
                                        key={colIdx}
                                        scope="row"
                                        className="border-r border-gray-200 px-1.5 py-1.5 sm:px-2 sm:py-1.5 font-semibold text-slate-900 last:border-r-0 align-top hyphens-auto [overflow-wrap:anywhere]"
                                      >
                                        {renderTesto(cella)}
                                      </th>
                                    ) : (
                                      <td
                                        key={colIdx}
                                        className="border-r border-gray-200 px-1.5 py-1.5 sm:px-2 sm:py-1.5 text-slate-900 last:border-r-0 align-top hyphens-auto [overflow-wrap:anywhere]"
                                      >
                                        {renderTesto(cella)}
                                      </td>
                                    )
                                  )}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )
                  })}
                </div>
              )
            })}
          </section>
        ))}
      </div>
    </section>
  )
}
