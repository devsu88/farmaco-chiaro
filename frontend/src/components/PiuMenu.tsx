"use client"

import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from "react"
import { IconaBookOpen, IconaMore, IconaRefresh, IconaShare } from "./Icone"

interface PiuMenuProps {
  semplificando?: boolean
  mostraRigenera?: boolean
  onCondividi: () => void
  onRigenera: () => void
  onStampa?: () => void
}

const stileVoce =
  "flex min-h-[44px] w-full items-center gap-2.5 px-4 py-2.5 text-left text-sm font-medium text-gray-900 transition-colors enabled:hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-inset focus:ring-blue-600 disabled:text-slate-500 disabled:bg-slate-50 disabled:cursor-not-allowed"

export function PiuMenu({
  semplificando = false,
  mostraRigenera = true,
  onCondividi,
  onRigenera,
  onStampa,
}: PiuMenuProps) {
  const [aperto, setAperto] = useState(false)
  const [allineaDestra, setAllineaDestra] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)

  const chiudi = useCallback(() => setAperto(false), [])

  const toggleMenu = () => {
    const prossimo = !aperto
    if (prossimo && triggerRef.current && typeof window !== "undefined") {
      const rect = triggerRef.current.getBoundingClientRect()
      setAllineaDestra(
        rect.left + 264 > window.innerWidth && rect.right >= 264
      )
    }
    setAperto(prossimo)
  }

  useEffect(() => {
    if (!aperto) return

    const onPointerDown = (event: PointerEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) {
        chiudi()
      }
    }
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        chiudi()
        triggerRef.current?.focus()
      }
    }

    document.addEventListener("pointerdown", onPointerDown)
    document.addEventListener("keydown", onKeyDown)
    return () => {
      document.removeEventListener("pointerdown", onPointerDown)
      document.removeEventListener("keydown", onKeyDown)
    }
  }, [aperto, chiudi])

  useEffect(() => {
    if (!aperto) return
    menuRef.current
      ?.querySelector<HTMLButtonElement>('[role="menuitem"]:not([disabled])')
      ?.focus()
  }, [aperto])

  const vociDisponibili = () =>
    Array.from(
      menuRef.current?.querySelectorAll<HTMLButtonElement>(
        '[role="menuitem"]:not([disabled])'
      ) ?? []
    )

  const onKeyDownMenu = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Tab") {
      chiudi()
      return
    }

    const voci = vociDisponibili()
    if (voci.length === 0) return
    const corrente = voci.indexOf(document.activeElement as HTMLButtonElement)

    if (event.key === "ArrowDown") {
      event.preventDefault()
      voci[corrente < 0 ? 0 : (corrente + 1) % voci.length]?.focus()
    } else if (event.key === "ArrowUp") {
      event.preventDefault()
      voci[
        corrente < 0 ? voci.length - 1 : (corrente - 1 + voci.length) % voci.length
      ]?.focus()
    } else if (event.key === "Home") {
      event.preventDefault()
      voci[0]?.focus()
    } else if (event.key === "End") {
      event.preventDefault()
      voci[voci.length - 1]?.focus()
    }
  }

  const esegui = (azione: () => void) => {
    azione()
    chiudi()
    triggerRef.current?.focus()
  }

  return (
    <div ref={containerRef} className="relative inline-block">
      <button
        ref={triggerRef}
        type="button"
        onClick={toggleMenu}
        aria-label="Altre funzioni"
        aria-haspopup="menu"
        aria-expanded={aperto}
        className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-md border border-gray-300 bg-white px-3 py-2 text-sm font-semibold text-slate-800 hover:bg-gray-50 transition-colors focus:outline-none focus:ring-2 focus:ring-blue-600"
      >
        <IconaMore size={18} />
        <span className="hidden sm:inline">Altro</span>
      </button>

      {aperto && (
        <div
          ref={menuRef}
          role="menu"
          aria-label="Altre funzioni"
          onKeyDown={onKeyDownMenu}
          className={`absolute ${
            allineaDestra ? "right-0" : "left-0"
          } z-30 mt-2 w-64 max-w-[calc(100vw-2rem)] rounded-md border border-gray-200 bg-white py-1 shadow-md`}
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => esegui(onCondividi)}
            className={stileVoce}
          >
            <IconaShare size={15} className="shrink-0 text-slate-600" />
            Condividi scheda
          </button>

          {mostraRigenera && (
            <button
              type="button"
              role="menuitem"
              disabled={semplificando}
              aria-disabled={semplificando ? true : undefined}
              onClick={() => esegui(onRigenera)}
              className={stileVoce}
            >
              <IconaRefresh size={15} className="shrink-0 text-slate-600" />
              {semplificando
                ? "Generazione in corso..."
                : "Rigenera versione facile"}
            </button>
          )}

          {onStampa && (
            <button
              type="button"
              role="menuitem"
              onClick={() => esegui(onStampa)}
              className={stileVoce}
            >
              <IconaBookOpen size={15} className="shrink-0 text-slate-600" />
              Stampa foglio
            </button>
          )}
        </div>
      )}
    </div>
  )
}
