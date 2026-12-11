"use client"

import { useCallback, useEffect, useRef, useState } from "react"

const MAX_CHUNK_CHARS = 1500
const MAX_AUDIO_CACHE = 16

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

  // Separa su fine frase reale (non dopo cifre come 0.5 né abbreviazioni comuni) o paragrafo.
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
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const urlRef = useRef<string | null>(null)
  const runIdRef = useRef(0)
  const abortRef = useRef<AbortController | null>(null)
  const resolvePlaybackRef = useRef<(() => void) | null>(null)
  const cacheRef = useRef<Map<string, Blob>>(new Map())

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
      audioRef.current.pause()
      audioRef.current.currentTime = 0
      audioRef.current.src = ""
      audioRef.current = null
    }
    if (urlRef.current) {
      URL.revokeObjectURL(urlRef.current)
      urlRef.current = null
    }
    setSpeaking(false)
    setLoading(false)
  }, [])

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
      onProntoChunk?: () => void
    ): Promise<void> => {
      if (runId !== runIdRef.current) return

      const url = URL.createObjectURL(blob)
      urlRef.current = url

      const audio = new Audio(url)
      audioRef.current = audio

      await new Promise<void>((resolve) => {
        resolvePlaybackRef.current = resolve
        audio.onended = () => resolve()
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

      try {
        const chunks = dividiInChunk(text)
        if (chunks.length === 0) return

        // Il primo chunk che parte avvisa una sola volta, anche quando il
        // testo è spezzato in più richieste.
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

          // Prefetch del chunk successivo mentre quello corrente viene riprodotto.
          // Agganciamo un handler no-op per evitare unhandledRejection se `stop()`
          // interrompe la riproduzione prima che il ciclo faccia `await`.
          nextBlobPromise =
            i + 1 < chunks.length
              ? scaricaBlob(chunks[i + 1], controller.signal)
              : null
          nextBlobPromise?.catch(() => undefined)

          await riproduciBlob(blob, runId, onProntoChunk)
          if (runId !== runIdRef.current) return
          if (i + 1 < chunks.length) await attesa(120)
        }
      } catch (err) {
        if (runId !== runIdRef.current) return
        if (err instanceof Error && err.name === "AbortError") return
        setSpeaking(false)
        setError(
          err instanceof Error
            ? err.message
            : "Sintesi vocale non disponibile"
        )
      } finally {
        if (runId === runIdRef.current) {
          setLoading(false)
          setSpeaking(false)
          if (abortRef.current === controller) {
            abortRef.current = null
          }
        }
      }
    },
    [scaricaBlob, riproduciBlob, stop, onPronto]
  )

  return { speak, stop, speaking, loading, error }
}
