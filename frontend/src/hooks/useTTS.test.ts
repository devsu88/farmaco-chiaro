import { act, renderHook } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { dividiInChunk, useTTS } from "./useTTS"

class FakeAudio {
  static instances: FakeAudio[] = []
  src: string
  currentTime = 0
  duration = 10
  playbackRate = 1
  onended: (() => void) | null = null
  onerror: (() => void) | null = null
  ontimeupdate: (() => void) | null = null
  paused = false

  constructor(url: string) {
    this.src = url
    FakeAudio.instances.push(this)
  }

  play() {
    this.paused = false
    return Promise.resolve()
  }

  pause() {
    this.paused = true
  }
}

describe("dividiInChunk", () => {
  it("restituisce lista vuota per testo vuoto e singolo chunk per testi brevi", () => {
    expect(dividiInChunk("   ")).toEqual([])
    expect(dividiInChunk("Prendere 1 compressa da 500 mg.")).toEqual([
      "Prendere 1 compressa da 500 mg.",
    ])
  })

  it("non spezza decimali come 0.5 mg o abbreviazioni come es.", () => {
    const testo =
      "La dose iniziale è di 0.5 mg al giorno, ad es. dopo colazione. Proseguire solo se indicato dal medico curante."
    const chunks = dividiInChunk(testo, 75)
    expect(chunks.length).toBeGreaterThanOrEqual(2)
    expect(chunks[0]).toContain("0.5 mg")
    expect(chunks[0]).toContain("es. dopo colazione.")
  })

  it("spezza frasi lunghissime sui confini di parola senza troncare le parole", () => {
    const parole = Array.from({ length: 30 }, (_, i) => `parola${i}`).join(" ")
    const chunks = dividiInChunk(parole, 40)
    expect(chunks.length).toBeGreaterThan(2)
    for (const chunk of chunks) {
      expect(chunk.length).toBeLessThanOrEqual(40)
    }
    expect(chunks.join(" ")).toBe(parole)
  })
})

describe("useTTS", () => {
  const originalAudio = globalThis.Audio
  const originalCreateObjectURL = URL.createObjectURL
  const originalRevokeObjectURL = URL.revokeObjectURL

  beforeEach(() => {
    FakeAudio.instances = []
    globalThis.Audio = FakeAudio as unknown as typeof Audio
    URL.createObjectURL = vi.fn(() => "blob:fake-audio")
    URL.revokeObjectURL = vi.fn()
  })

  afterEach(() => {
    vi.restoreAllMocks()
    globalThis.Audio = originalAudio
    URL.createObjectURL = originalCreateObjectURL
    URL.revokeObjectURL = originalRevokeObjectURL
  })

  it("riproduce audio, notifica onPronto e usa la cache in memoria al secondo ascolto", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(new Blob(["RIFF"], { type: "audio/wav" }), {
        status: 200,
        headers: { "content-type": "audio/wav" },
      })
    )
    const onPronto = vi.fn()
    const { result } = renderHook(() => useTTS(onPronto))

    let promessa!: Promise<void>
    await act(async () => {
      promessa = result.current.speak("Tachipirina 1000 mg.")
      await Promise.resolve()
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(FakeAudio.instances.length).toBe(1)
    expect(result.current.speaking).toBe(true)
    expect(onPronto).toHaveBeenCalledTimes(1)

    await act(async () => {
      FakeAudio.instances[0].onended?.()
      await promessa
    })

    expect(result.current.speaking).toBe(false)
    expect(fetchMock).toHaveBeenCalledTimes(1)

    // Riascolto dello stesso testo: deve usare la cache Blob senza chiamare /api/tts.
    await act(async () => {
      promessa = result.current.speak("Tachipirina 1000 mg.")
      await Promise.resolve()
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(FakeAudio.instances.length).toBe(2)
    await act(async () => {
      FakeAudio.instances[1].onended?.()
      await promessa
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it("annulla la fetch in corso con AbortController quando stop() viene invocato", async () => {
    let capturedSignal: AbortSignal | undefined
    vi.spyOn(globalThis, "fetch").mockImplementation((_url, init) => {
      capturedSignal = init?.signal ?? undefined
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          const err = new Error("Aborted")
          err.name = "AbortError"
          reject(err)
        })
      })
    })

    const { result } = renderHook(() => useTTS())

    let promessa!: Promise<void>
    act(() => {
      promessa = result.current.speak("Testo da interrompere subito.")
    })
    expect(result.current.loading).toBe(true)

    await act(async () => {
      result.current.stop()
      await promessa
    })

    expect(capturedSignal?.aborted).toBe(true)
    expect(result.current.loading).toBe(false)
    expect(result.current.speaking).toBe(false)
    expect(result.current.error).toBeNull()
  })

  it("supporta pausa, ripresa, velocità 1.15x e avanzamento progressivo", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(new Blob(["RIFF"], { type: "audio/wav" }), {
        status: 200,
        headers: { "content-type": "audio/wav" },
      })
    )
    const { result } = renderHook(() => useTTS())

    let promessa!: Promise<void>
    await act(async () => {
      promessa = result.current.speak("Leggi questo testo con controlli.")
      await Promise.resolve()
      await Promise.resolve()
      await Promise.resolve()
    })

    const audio = FakeAudio.instances[0]
    expect(result.current.speaking).toBe(true)
    expect(result.current.paused).toBe(false)
    expect(result.current.rate).toBe(1)

    act(() => {
      audio.currentTime = 5
      audio.ontimeupdate?.()
    })
    expect(result.current.progress).toBe(50)

    act(() => {
      result.current.setRate(1.15)
    })
    expect(result.current.rate).toBe(1.15)
    expect(audio.playbackRate).toBe(1.15)

    act(() => {
      result.current.togglePause()
    })
    expect(result.current.paused).toBe(true)
    expect(audio.paused).toBe(true)

    await act(async () => {
      result.current.togglePause()
      await Promise.resolve()
    })
    expect(result.current.paused).toBe(false)
    expect(audio.paused).toBe(false)

    await act(async () => {
      audio.onended?.()
      await promessa
    })
    expect(result.current.speaking).toBe(false)
    expect(result.current.paused).toBe(false)
    expect(result.current.progress).toBe(100)
  })
})
