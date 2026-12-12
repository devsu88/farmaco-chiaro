"use client"

import { useCallback, useEffect, useRef, useState } from "react"

const MAX_CHUNK_CHARS = 1500
const MAX_AUDIO_CACHE = 16
export const VELOCITA_TTS = [0.85, 1, 1.15] as const
export type VelocitaTTS = (typeof VELOCITA_TTS)[number]

function spezzaParole(testo: string, maxChars: number): string[] {
  const parole = testo.trim().split(/\s+/)
  const parti: string[] = []
  let corrente = ""
  for (const parola of parole) {
    if (!parola) continue
    if (parola.length > maxChars) {
      if (corrente) {
        parti.push(corrente)
        corrente = ""
      }
      for (let i = 0; i < parola.length; i += maxChars) {
        parti.push(parola.slice(i, i + maxChars))
      }
      continue
    }
    const candidato = corrente ? `${corrente} ${parola}` : parola
    if (candidato.length > maxChars && corrente) {
      parti.push(corrente)
      corrente = parola
    } else {
      corrente = candidato
    }
  }
  if (corrente) parti.push(corrente)
  return parti
}

/**
 * Divide un testo in chunk adatti al TTS senza spezzare numeri decimali
 * (`0.5 mg`), abbreviazioni comuni (`es.`, `U.I.`), a-capo o parole a metà.
 */
export function dividiInChunk(testo: string, maxChars = MAX_CHUNK_CHARS): string[] {
  const pulito = testo.replace(/\r\n/g, "\n").trim()
  if (!pulito) return []
  if (pulito.length <= maxChars) return [pulito]

  const frasi = pulito
    .split(/(?<!\b(?:es|pag|max|min|dott|dr|sig|ecc|u|i))(?<!\d)(?<=[.!?])\s+|\n{2,}/i)
    .map((f) => f.trim())
    .filter(Boolean)

  const chunk: string[] = []
  let corrente = ""

  for (const frase of frasi) {
    const parti = frase.length > maxChars ? spezzaParole(frase, maxChars) : [frase]
    for (const parte of parti) {
      const candidato = corrente ? `${corrente} ${parte}` : parte
      if (candidato.length > maxChars && corrente) {
        chunk.push(corrente)
        corrente = parte
      } else {
        corrente = candidato
      }
    }
  }
  if (corrente) chunk.push(corrente)
  return chunk.length > 0 ? chunk : [pulito]
}

function attesa(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

// `onPronto` scatta una volta per `speak`, quando la riproduzione parte
// davvero: è il segnale che l'audio è pronto (l'errore non lo produce).
export function useTTS(onPronto?: () => void) {
  const [speaking, setSpeaking] = useState(false)
  const [paused, setPaused] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [rate, setRateState] = useState<VelocitaTTS>(1)
  const [progress, setProgress] = useState(0)
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const urlRef = useRef<string | null>(null)
  const runIdRef = useRef(0)
  const rateRef = useRef<VelocitaTTS>(1)
  const abortRef = useRef<AbortController | null>(null)
  const resolvePlaybackRef = useRef<(() => void) | null>(null)
  const cacheRef = useRef<Map<string, Blob>>(new Map())

  const setRate = useCallback((nuovaVelocita: VelocitaTTS) => {
    rateRef.current = nuovaVelocita
    setRateState(nuovaVelocita)
    if (audioRef.current) {
      audioRef.current.playbackRate = nuovaVelocita
    }
  }, [])

  const stop = useCallback(() => {
    runIdRef.current += 1

    if (abortRef.current) {
      abortRef.current.abort()
      abortRef.current = null
    }
    if (resolvePlaybackRef.current) {
      resolvePlaybackRef.current()
      resolvePlaybackRef.current = null
    }
    if (audioRef.current) {
      audioRef.current.onended = null
      audioRef.current.onerror = null
      audioRef.current.ontimeupdate = null
      audioRef.current.pause()
      audioRef.current.currentTime = 0
      audioRef.current.src = ""
      audioRef.current = null
    }
    if (urlRef.current) {
      URL.revokeObjectURL?.(urlRef.current)
      urlRef.current = null
    }
    setSpeaking(false)
    setPaused(false)
    setLoading(false)
    setProgress(0)
  }, [])

  const pause = useCallback(() => {
    const audio = audioRef.current
    if (!audio || audio.paused) return
    audio.pause()
    setPaused(true)
  }, [])

  const resume = useCallback(() => {
    const audio = audioRef.current
    if (!audio || !audio.paused) return
    audio.playbackRate = rateRef.current
    void audio
      .play()
      .then(() => setPaused(false))
      .catch(() => {
        setError("Impossibile riprendere la riproduzione audio.")
      })
  }, [])

  const togglePause = useCallback(() => {
    if (paused) {
      resume()
    } else {
      pause()
    }
  }, [paused, pause, resume])

  useEffect(() => {
    return () => stop()
  }, [stop])

  const scaricaBlob = useCallback(
    async (testo: string, signal: AbortSignal): Promise<Blob> => {
      const chiave = testo.trim()
      const inCache = cacheRef.current.get(chiave)
      if (inCache) return inCache

      const res = await fetch("/api/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ testo: chiave }),
        signal,
      })

      if (!res.ok) {
        let messaggio = "Sintesi vocale non disponibile"
        try {
          const body = await res.json()
          const detail = body?.detail ?? body?.error?.message
          if (typeof detail === "string") messaggio = detail
        } catch {
          // risposta non JSON
        }
        throw new Error(messaggio)
      }

      const blob = await res.blob()
      if (cacheRef.current.size >= MAX_AUDIO_CACHE) {
        const oldestKey = cacheRef.current.keys().next().value
        if (oldestKey) cacheRef.current.delete(oldestKey)
      }
      cacheRef.current.set(chiave, blob)
      return blob
    },
    []
  )

  const riproduciBlob = useCallback(
    async (
      blob: Blob,
      runId: number,
      chunkIndex: number,
      totalChunks: number,
      onProntoChunk?: () => void
    ): Promise<void> => {
      if (runId !== runIdRef.current) return

      const url = URL.createObjectURL(blob)
      urlRef.current = url

      const audio = new Audio(url)
      audio.playbackRate = rateRef.current
      audioRef.current = audio

      await new Promise<void>((resolve) => {
        resolvePlaybackRef.current = resolve
        audio.ontimeupdate = () => {
          if (runId !== runIdRef.current) return
          const frac =
            audio.duration && Number.isFinite(audio.duration) && audio.duration > 0
              ? Math.min(1, audio.currentTime / audio.duration)
              : 0
          const pct = Math.round(((chunkIndex + frac) / Math.max(1, totalChunks)) * 100)
          setProgress(Math.min(100, Math.max(0, pct)))
        }
        audio.onended = () => {
          if (runId === runIdRef.current) {
            setProgress(
              Math.round(((chunkIndex + 1) / Math.max(1, totalChunks)) * 100)
            )
          }
          resolve()
        }
        audio.onerror = () => {
          if (runId === runIdRef.current) {
            setError("Impossibile riprodurre l'audio in questo browser.")
          }
          resolve()
        }
        audio
          .play()
          .then(() => {
            if (runId !== runIdRef.current) {
              audio.pause()
              resolve()
              return
            }
            setSpeaking(true)
            setPaused(false)
            setLoading(false)
            onProntoChunk?.()
          })
          .catch(() => {
            if (runId === runIdRef.current) {
              setError("Il browser ha bloccato la riproduzione audio.")
            }
            resolve()
          })
      })

      if (resolvePlaybackRef.current) {
        resolvePlaybackRef.current = null
      }
      if (audioRef.current === audio) {
        audio.onended = null
        audio.onerror = null
        audio.ontimeupdate = null
        audioRef.current = null
      }
      if (urlRef.current === url) {
        URL.revokeObjectURL(url)
        urlRef.current = null
      }
    },
    []
  )

  const speak = useCallback(
    async (text: string) => {
      if (!text.trim()) return

      stop()
      const runId = runIdRef.current
      const controller = new AbortController()
      abortRef.current = controller
      setError(null)
      setLoading(true)
      setPaused(false)
      setProgress(0)

      try {
        const chunks = dividiInChunk(text)
        if (chunks.length === 0) return

        let notificato = false
        const onProntoChunk = onPronto
          ? () => {
              if (notificato) return
              notificato = true
              onPronto()
            }
          : undefined

        let nextBlobPromise: Promise<Blob> | null = scaricaBlob(
          chunks[0],
          controller.signal
        )

        for (let i = 0; i < chunks.length; i++) {
          if (runId !== runIdRef.current) return
          const blob = await nextBlobPromise!
          if (runId !== runIdRef.current) return

          nextBlobPromise =
            i + 1 < chunks.length
              ? scaricaBlob(chunks[i + 1], controller.signal)
              : null
          nextBlobPromise?.catch(() => undefined)

          await riproduciBlob(blob, runId, i, chunks.length, onProntoChunk)
          if (runId !== runIdRef.current) return
          if (i + 1 < chunks.length) await attesa(120)
        }
      } catch (err) {
        if (runId !== runIdRef.current) return
        if (err instanceof Error && err.name === "AbortError") return
        setSpeaking(false)
        setPaused(false)
        setError(
          err instanceof Error
            ? err.message
            : "Sintesi vocale non disponibile"
        )
      } finally {
        if (runId === runIdRef.current) {
          setLoading(false)
          setSpeaking(false)
          setPaused(false)
          if (abortRef.current === controller) {
            abortRef.current = null
          }
        }
      }
    },
    [scaricaBlob, riproduciBlob, stop, onPronto]
  )

  return {
    speak,
    stop,
    pause,
    resume,
    togglePause,
    speaking,
    paused,
    loading,
    error,
    rate,
    setRate,
    progress,
  }
}
