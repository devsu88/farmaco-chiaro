"use client"

import { useEffect, useRef, useState } from "react"

interface ToastProps {
  messaggio: string
  onChiuso: () => void
}

const DURATA_MS = 6000

export function Toast({ messaggio, onChiuso }: ToastProps) {
  const [visibile, setVisibile] = useState(false)
  const onChiusoRef = useRef(onChiuso)

  useEffect(() => {
    onChiusoRef.current = onChiuso
  }, [onChiuso])

  useEffect(() => {
    const frame = requestAnimationFrame(() => setVisibile(true))
    return () => cancelAnimationFrame(frame)
  }, [])

  useEffect(() => {
    const timer = setTimeout(() => onChiusoRef.current(), DURATA_MS)
    return () => clearTimeout(timer)
  }, [])

  return (
    <div
      role="status"
      aria-live="polite"
      className={`fixed bottom-4 left-1/2 z-40 flex -translate-x-1/2 items-center gap-3 rounded-lg bg-gray-900 px-4 py-3 text-sm font-medium text-white shadow-lg transition-opacity duration-200 ${
        visibile ? "opacity-100" : "opacity-0"
      }`}
    >
      <span>{messaggio}</span>
      <button
        type="button"
        onClick={() => onChiusoRef.current()}
        aria-label="Chiudi notifica"
        className="min-h-[36px] rounded px-2 py-1 text-xs font-semibold text-gray-200 hover:bg-gray-800 hover:text-white focus:outline-none focus:ring-2 focus:ring-white"
      >
        Chiudi
      </button>
    </div>
  )
}
