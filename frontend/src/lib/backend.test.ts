import { afterEach, describe, expect, it, vi } from "vitest"
import {
  proxyAudio,
  proxyStream,
  proxyToBackend,
  readBoundedJsonBody,
  validateRouteId,
} from "./backend"
import {
  fetchDocumentoServer,
  fetchFarmacoServer,
  fetchGuidaServer,
  fetchSchedaServer,
} from "./server-api"
import { api } from "./api"

describe("backend proxy helpers", () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  describe("validateRouteId", () => {
    it("accetta identificativi AIFA e slug validi", () => {
      expect(validateRouteId("012745_01")).toBeNull()
      expect(validateRouteId("dose_doppia")).toBeNull()
      expect(validateRouteId("farmaco-ABC_9")).toBeNull()
    })

    it("rifiuta traversal, punti e stringhe troppo lunghe con 400 INVALID_ID", async () => {
      for (const badId of ["", ".", "..", "bad.id", "a/b", "x".repeat(65)]) {
        const res = validateRouteId(badId)
        expect(res).not.toBeNull()
        expect(res?.status).toBe(400)
        expect(res?.headers.get("cache-control")).toBe("no-store")
        const body = await res?.json()
        expect(body?.error?.code).toBe("INVALID_ID")
      }
    })
  })

  describe("readBoundedJsonBody", () => {
    it("accetta JSON valido entro il limite", async () => {
      const req = new Request("http://localhost/api/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ messaggio: "Posso prenderlo a stomaco vuoto?" }),
      })
      const result = await readBoundedJsonBody(req, 1024)
      expect("body" in result).toBe(true)
      if ("body" in result) {
        expect(JSON.parse(result.body)).toEqual({
          messaggio: "Posso prenderlo a stomaco vuoto?",
        })
      }
    })

    it("rifiuta JSON malformato con 400 INVALID_JSON", async () => {
      const req = new Request("http://localhost/api/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{non valido",
      })
      const result = await readBoundedJsonBody(req, 1024)
      expect("error" in result).toBe(true)
      if ("error" in result) {
        expect(result.error.status).toBe(400)
        const payload = await result.error.json()
        expect(payload.error.code).toBe("INVALID_JSON")
      }
    })

    it("rifiuta payload chunked oltre il limite con 413 anche senza content-length", async () => {
      const chunks = [
        new TextEncoder().encode('{"a":"'),
        new TextEncoder().encode("x".repeat(80)),
        new TextEncoder().encode('"}'),
      ]
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          for (const chunk of chunks) controller.enqueue(chunk)
          controller.close()
        },
      })
      const req = new Request("http://localhost/api/chat", {
        method: "POST",
        body: stream,
        duplex: "half",
      } as RequestInit)
      const result = await readBoundedJsonBody(req, 32)
      expect("error" in result).toBe(true)
      if ("error" in result) {
        expect(result.error.status).toBe(413)
      }
    })
  })

  describe("proxyToBackend & proxyAudio", () => {
    it("inoltra x-vercel-forwarded-for e imposta cache-control no-store", async () => {
      const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
        new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { "content-type": "application/json", "x-request-id": "req-1" },
        })
      )
      const req = new Request("http://localhost/api/farmaci", {
        headers: {
          "x-vercel-forwarded-for": "203.0.113.42",
          "x-forwarded-for": "10.0.0.1",
        },
      })

      const res = await proxyToBackend("/api/farmaci", { method: "GET" }, req)
      expect(res.status).toBe(200)
      expect(res.headers.get("cache-control")).toBe("no-store")
      expect(res.headers.get("x-request-id")).toBe("req-1")

      const init = fetchMock.mock.calls[0][1]
      const sentHeaders = new Headers(init?.headers)
      expect(sentHeaders.get("x-vercel-forwarded-for")).toBe("203.0.113.42")
      expect(sentHeaders.get("x-forwarded-for")).toBe("203.0.113.42")
    })

    it("restituisce 504 su TimeoutError e 502 su errore di rete", async () => {
      const timeoutErr = new Error("timeout")
      timeoutErr.name = "TimeoutError"
      vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(timeoutErr)
      const res504 = await proxyToBackend("/api/health")
      expect(res504.status).toBe(504)

      vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(new Error("ECONNREFUSED"))
      const res502 = await proxyToBackend("/api/health")
      expect(res502.status).toBe(502)
    })

    it("restituisce audio/wav su successo e application/json fallback su errore upstream", async () => {
      vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
        new Response(new Uint8Array([82, 73, 70, 70]), {
          status: 200,
          headers: { "content-type": "audio/wav" },
        })
      )
      const okRes = await proxyAudio("/api/tts", { method: "POST" })
      expect(okRes.status).toBe(200)
      expect(okRes.headers.get("content-type")).toBe("audio/wav")

      vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
        new Response(null, { status: 502 })
      )
      const errRes = await proxyAudio("/api/tts", { method: "POST" })
      expect(errRes.status).toBe(502)
      expect(errRes.headers.get("content-type")).toContain("application/json")
    })

    it("proxyStream inoltra SSE senza buffering e gestisce 429/502/504", async () => {
      const ssePayload = 'event: status\ndata: {"fase":"ricerca"}\n\n'
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new TextEncoder().encode(ssePayload))
          controller.close()
        },
      })
      vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
        new Response(stream, {
          status: 200,
          headers: { "content-type": "text/event-stream; charset=utf-8" },
        })
      )
      const okRes = await proxyStream("/api/chat/stream", { method: "POST" })
      expect(okRes.status).toBe(200)
      expect(okRes.headers.get("content-type")).toContain("text/event-stream")
      expect(okRes.headers.get("cache-control")).toBe("no-store, no-transform")
      expect(okRes.headers.get("x-accel-buffering")).toBe("no")
      expect(await okRes.text()).toBe(ssePayload)

      vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
        new Response(JSON.stringify({ detail: "Troppi tentativi" }), {
          status: 429,
          headers: { "content-type": "application/json", "retry-after": "30" },
        })
      )
      const err429 = await proxyStream("/api/chat/stream", { method: "POST" })
      expect(err429.status).toBe(429)
      expect(err429.headers.get("retry-after")).toBe("30")

      const timeoutErr = new Error("timeout")
      timeoutErr.name = "TimeoutError"
      vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(timeoutErr)
      expect((await proxyStream("/api/chat/stream")).status).toBe(504)
    })
  })

  describe("server-api SSR helpers", () => {
    it("chiama le route plurali /api/farmaci/{id} sul backend e restituisce 404 su id non validi", async () => {
      const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
        new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { "content-type": "application/json" },
        })
      )

      expect((await fetchFarmacoServer("../etc")).status).toBe(404)
      expect(fetchMock).not.toHaveBeenCalled()

      await fetchFarmacoServer("012745_01")
      await fetchDocumentoServer("012745_01")
      await fetchGuidaServer("012745_01")
      await fetchSchedaServer("012745_01")

      const urls = fetchMock.mock.calls.map((c) => String(c[0]))
      expect(urls[0]).toMatch(/\/api\/farmaci\/012745_01$/)
      expect(urls[1]).toMatch(/\/api\/farmaci\/012745_01\/documento$/)
      expect(urls[2]).toMatch(/\/api\/farmaci\/012745_01\/guida$/)
      expect(urls[3]).toMatch(/\/api\/farmaci\/012745_01\/scheda$/)
    })
  })

  describe("api.chatStream abort reale", () => {
    it("cancella davvero il ReadableStream su AbortSignal e ignora eventi tardivi", async () => {
      let cancelled = false
      const encoder = new TextEncoder()
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(
            encoder.encode('event: delta\ndata: {"testo":"Inizio "}\n\n')
          )
        },
        cancel() {
          cancelled = true
        },
      })
      vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
        new Response(stream, {
          status: 200,
          headers: { "content-type": "text/event-stream" },
        })
      )

      const ac = new AbortController()
      const deltas: string[] = []
      const promise = api.chatStream(
        { farmaco_id: "012745_01", messaggio: "Dose?", storico: [] },
        {
          onDelta: (t) => {
            deltas.push(t)
            ac.abort()
          },
        },
        ac.signal
      )

      await expect(promise).rejects.toMatchObject({ name: "AbortError" })
      expect(cancelled).toBe(true)
      expect(deltas).toEqual(["Inizio "])
    })
  })
})
