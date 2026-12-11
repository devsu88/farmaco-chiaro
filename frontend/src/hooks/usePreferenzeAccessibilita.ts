"use client"

import { useEffect, useSyncExternalStore } from "react"

export type DimensioneTesto = "normale" | "grande" | "molto-grande"

export interface PreferenzeAccessibilita {
  testo: DimensioneTesto
  contrasto: boolean
}

const STORAGE_KEY = "fc_preferenze_accessibilita"
const DEFAULT_PREFS: PreferenzeAccessibilita = {
  testo: "normale",
  contrasto: false,
}

const listeners = new Set<() => void>()
let cachedRaw: string | null = null
let cachedValue: PreferenzeAccessibilita = DEFAULT_PREFS

function parsePrefs(raw: string | null): PreferenzeAccessibilita {
  if (!raw) return DEFAULT_PREFS
  try {
    const parsed = JSON.parse(raw) as Partial<PreferenzeAccessibilita>
    const testo: DimensioneTesto =
      parsed.testo === "grande" || parsed.testo === "molto-grande"
        ? parsed.testo
        : "normale"
    return {
      testo,
      contrasto: Boolean(parsed.contrasto),
    }
  } catch {
    return DEFAULT_PREFS
  }
}

function getSnapshot(): PreferenzeAccessibilita {
  if (typeof window === "undefined") return DEFAULT_PREFS
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (raw === cachedRaw) return cachedValue
    cachedRaw = raw
    cachedValue = parsePrefs(raw)
    return cachedValue
  } catch {
    return DEFAULT_PREFS
  }
}

function getServerSnapshot(): PreferenzeAccessibilita {
  return DEFAULT_PREFS
}

function subscribe(callback: () => void): () => void {
  listeners.add(callback)
  const onStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY) callback()
  }
  if (typeof window !== "undefined") {
    window.addEventListener("storage", onStorage)
  }
  return () => {
    listeners.delete(callback)
    if (typeof window !== "undefined") {
      window.removeEventListener("storage", onStorage)
    }
  }
}

function salvaPreferenze(nuove: PreferenzeAccessibilita): void {
  const raw = JSON.stringify(nuove)
  cachedRaw = raw
  cachedValue = nuove
  try {
    window.localStorage.setItem(STORAGE_KEY, raw)
  } catch {
    // Modalità navigazione privata: manteniamo le preferenze in memoria.
  }
  applicaSuDocumento(nuove)
  listeners.forEach((fn) => fn())
}

export function applicaSuDocumento(prefs: PreferenzeAccessibilita): void {
  if (typeof document === "undefined") return
  const root = document.documentElement
  if (prefs.testo === "normale") {
    delete root.dataset.fcFont
  } else {
    root.dataset.fcFont = prefs.testo
  }
  if (prefs.contrasto) {
    root.dataset.fcContrast = "high"
  } else {
    delete root.dataset.fcContrast
  }
}

const ORDINE_TESTO: DimensioneTesto[] = ["normale", "grande", "molto-grande"]

export function usePreferenzeAccessibilita() {
  const preferenze = useSyncExternalStore(
    subscribe,
    getSnapshot,
    getServerSnapshot
  )

  useEffect(() => {
    applicaSuDocumento(preferenze)
  }, [preferenze])

  const impostaTesto = (testo: DimensioneTesto) => {
    salvaPreferenze({ ...preferenze, testo })
  }

  const aumentaTesto = () => {
    const idx = ORDINE_TESTO.indexOf(preferenze.testo)
    const prossimo = ORDINE_TESTO[Math.min(idx + 1, ORDINE_TESTO.length - 1)]
    impostaTesto(prossimo)
  }

  const riduciTesto = () => {
    const idx = ORDINE_TESTO.indexOf(preferenze.testo)
    const precedente = ORDINE_TESTO[Math.max(idx - 1, 0)]
    impostaTesto(precedente)
  }

  const toggleContrasto = () => {
    salvaPreferenze({ ...preferenze, contrasto: !preferenze.contrasto })
  }

  const impostaContrasto = (contrasto: boolean) => {
    salvaPreferenze({ ...preferenze, contrasto })
  }

  return {
    preferenze,
    impostaTesto,
    aumentaTesto,
    riduciTesto,
    toggleContrasto,
    impostaContrasto,
    puoAumentare: preferenze.testo !== "molto-grande",
    puoRidurre: preferenze.testo !== "normale",
  }
}
