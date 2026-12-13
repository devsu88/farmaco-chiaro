import { NextResponse } from "next/server"

export const BACKEND_URL = process.env.BACKEND_URL || "http://127.0.0.1:8000"

const rawTimeout = Number(process.env.PROXY_TIMEOUT_MS ?? "100000")
export const PROXY_TIMEOUT_MS =
  Number.isFinite(rawTimeout) && rawTimeout > 0 ? rawTimeout : 100000

const rawMaxBytes = Number(process.env.MAX_REQUEST_BYTES ?? String(2 * 1024 * 1024))
export const MAX_PROXY_BODY_BYTES =
  Number.isFinite(rawMaxBytes) && rawMaxBytes > 0 ? rawMaxBytes : 2 * 1024 * 1024

const ROUTE_ID_RE = /^[A-Za-z0-9_-]{1,64}$/

/**
 * Valida gli identificativi di percorso dinamici (`[id]`) per bloccare
 * path traversal (`..` / `.`) e normalizzazione URL verso route non previste.
 */
export function validateRouteId(id: string): NextResponse | null {
  if (ROUTE_ID_RE.test(id)) return null
  return NextResponse.json(
    {
      error: {
        code: "INVALID_ID",
        message: "Identificativo non valido",
      },
    },
    { status: 400, headers: { "cache-control": "no-store" } }
  )
}

/**
 * Legge e valida un body JSON con limite esplicito in byte prima del parsing,
 * evitando sia 500 su JSON malformato sia allocazioni illimitate su body chunked.
 */
export async function readBoundedJsonBody(
  request: Request,
  maxBytes = MAX_PROXY_BODY_BYTES
): Promise<{ body: string } | { error: NextResponse }> {
  const rawLength = request.headers.get("content-length")
  if (rawLength !== null) {
    const parsedLength = Number(rawLength)
    if (!Number.isInteger(parsedLength) || parsedLength < 0) {
      return {
        error: NextResponse.json(
          { error: { code: "INVALID_CONTENT_LENGTH", message: "Richiesta non valida" } },
          { status: 400, headers: { "cache-control": "no-store" } }
        ),
      }
    }
    if (parsedLength > maxBytes) {
      return {
        error: NextResponse.json(
          { detail: "Richiesta troppo grande" },
          { status: 413, headers: { "cache-control": "no-store" } }
        ),
      }
    }
  }

  let rawText = ""
  if (request.body) {
    const reader = request.body.getReader()
    const decoder = new TextDecoder()
    let totalBytes = 0
    try {
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        if (value) {
          totalBytes += value.byteLength
          if (totalBytes > maxBytes) {
            await reader.cancel().catch(() => {})
            return {
              error: NextResponse.json(
                { detail: "Richiesta troppo grande" },
                { status: 413, headers: { "cache-control": "no-store" } }
              ),
            }
          }
          rawText += decoder.decode(value, { stream: true })
        }
      }
      rawText += decoder.decode()
    } catch {
      return {
        error: NextResponse.json(
          { error: { code: "INVALID_BODY", message: "Corpo della richiesta non leggibile" } },
          { status: 400, headers: { "cache-control": "no-store" } }
        ),
      }
    }
  } else {
    rawText = await request.text()
    if (Buffer.byteLength(rawText, "utf8") > maxBytes) {
      return {
        error: NextResponse.json(
          { detail: "Richiesta troppo grande" },
          { status: 413, headers: { "cache-control": "no-store" } }
        ),
      }
    }
  }

  try {
    JSON.parse(rawText)
  } catch {
    return {
      error: NextResponse.json(
        { error: { code: "INVALID_JSON", message: "JSON non valido nella richiesta" } },
        { status: 400, headers: { "cache-control": "no-store" } }
      ),
    }
  }

  return { body: rawText }
}

function buildSignal(initSignal?: AbortSignal | null, requestSignal?: AbortSignal): AbortSignal {
  const signals: AbortSignal[] = [AbortSignal.timeout(PROXY_TIMEOUT_MS)]
  if (initSignal) signals.push(initSignal)
  if (requestSignal) signals.push(requestSignal)
  return signals.length === 1 ? signals[0] : AbortSignal.any(signals)
}

/**
 * Prepara la chiamata al backend: timeout, same-origin, segreto interno opzionale
 * e IP reale del browser (preferendo gli header gestiti dall'edge Vercel).
 */
function buildInit(init?: RequestInit, request?: Request): RequestInit {
  const headers = new Headers(init?.headers)
  const vercelForwarded = request?.headers.get("x-vercel-forwarded-for")
  const realIp = request?.headers.get("x-real-ip")
  const forwarded = vercelForwarded ?? realIp ?? request?.headers.get("x-forwarded-for")

  if (vercelForwarded) headers.set("x-vercel-forwarded-for", vercelForwarded)
  if (realIp) headers.set("x-real-ip", realIp)
  if (forwarded) headers.set("x-forwarded-for", forwarded)

  const requestId = request?.headers.get("x-request-id")
  if (requestId) headers.set("x-request-id", requestId)

  const internalSecret = process.env.INTERNAL_PROXY_SECRET
  if (internalSecret) headers.set("x-internal-proxy-secret", internalSecret)

  return {
    ...init,
    headers,
    cache: "no-store",
    signal: buildSignal(init?.signal, request?.signal),
  }
}

function isTimeout(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error.name === "TimeoutError" || error.name === "AbortError")
  )
}

function timeoutResponse(): NextResponse {
  return NextResponse.json(
    {
      error: {
        code: "BACKEND_TIMEOUT",
        message: "Il servizio sta impiegando troppo tempo. Riprova.",
      },
    },
    { status: 504, headers: { "cache-control": "no-store" } }
  )
}

function backendUnavailable(): NextResponse {
  return NextResponse.json(
    {
      error: {
        code: "BACKEND_UNAVAILABLE",
        message: "Backend non disponibile",
      },
    },
    { status: 502, headers: { "cache-control": "no-store" } }
  )
}

function passthroughHeaders(
  res: Response,
  fallbackContentType: string,
  extraNames: string[] = []
): Record<string, string> {
  const headers: Record<string, string> = {
    "content-type": res.headers.get("content-type") || fallbackContentType,
    "cache-control": "no-store",
  }
  for (const name of ["retry-after", "x-request-id", "x-ratelimit-limit", ...extraNames]) {
    const value = res.headers.get(name)
    if (value) headers[name] = value
  }
  return headers
}

/**
 * Inoltra una richiesta audio al backend FastAPI mantenendo il browser same-origin.
 * Gli errori di rete diventano un 502 JSON, i timeout un 504, senza esporre
 * dettagli interni.
 */
export async function proxyAudio(
  path: string,
  init?: RequestInit,
  request?: Request
): Promise<NextResponse> {
  try {
    const res = await fetch(`${BACKEND_URL}${path}`, buildInit(init, request))

    if (!res.ok) {
      return new NextResponse(await res.text(), {
        status: res.status,
        headers: passthroughHeaders(res, "application/json"),
      })
    }

    const headers = passthroughHeaders(res, "audio/wav", [
      "content-length",
      "content-disposition",
    ])
    return new NextResponse(res.body, { status: res.status, headers })
  } catch (error) {
    return isTimeout(error) ? timeoutResponse() : backendUnavailable()
  }
}

export async function proxyToBackend(
  path: string,
  init?: RequestInit,
  request?: Request
): Promise<NextResponse> {
  try {
    const res = await fetch(`${BACKEND_URL}${path}`, buildInit(init, request))
    const body = await res.text()
    return new NextResponse(body, {
      status: res.status,
      headers: passthroughHeaders(res, "application/json"),
    })
  } catch (error) {
    return isTimeout(error) ? timeoutResponse() : backendUnavailable()
  }
}

/**
 * Inoltra uno stream Server-Sent Events (text/event-stream) dal backend
 * senza buffering intermedio. Errori non-2xx restano JSON con lo status reale.
 */
export async function proxyStream(
  path: string,
  init?: RequestInit,
  request?: Request
): Promise<NextResponse> {
  try {
    const res = await fetch(`${BACKEND_URL}${path}`, buildInit(init, request))
    if (!res.ok) {
      return new NextResponse(await res.text(), {
        status: res.status,
        headers: passthroughHeaders(res, "application/json"),
      })
    }

    if (request?.signal && res.body) {
      const onAbort = () => {
        void res.body?.cancel().catch(() => {})
      }
      if (request.signal.aborted) {
        onAbort()
      } else {
        request.signal.addEventListener("abort", onAbort, { once: true })
      }
    }

    const headers = passthroughHeaders(res, "text/event-stream; charset=utf-8")
    headers["cache-control"] = "no-store, no-transform"
    headers["x-accel-buffering"] = "no"
    return new NextResponse(res.body, { status: res.status, headers })
  } catch (error) {
    return isTimeout(error) ? timeoutResponse() : backendUnavailable()
  }
}
