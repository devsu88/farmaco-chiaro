import type {
  DocumentoResponse,
  FarmacoDetail,
  GuidaResponse,
  SchedaResponse,
} from "@/lib/api"

const BACKEND_URL = process.env.BACKEND_URL || "http://127.0.0.1:8000"
const SSR_TIMEOUT_MS = 5000
const ROUTE_ID_RE = /^[A-Za-z0-9_-]{1,64}$/

export type ServerFetchResult<T> =
  | { status: 200; data: T }
  | { status: 404 }
  | { status: 0 }

async function fetchBackendServer<T>(path: string): Promise<ServerFetchResult<T>> {
  const headers: Record<string, string> = {
    accept: "application/json",
  }
  const internalSecret = process.env.INTERNAL_PROXY_SECRET
  if (internalSecret) {
    headers["x-internal-proxy-secret"] = internalSecret
  }

  try {
    const res = await fetch(`${BACKEND_URL}${path}`, {
      headers,
      cache: "no-store",
      signal: AbortSignal.timeout(SSR_TIMEOUT_MS),
    })

    if (res.status === 404 || res.status === 400) {
      return { status: 404 }
    }
    if (!res.ok) {
      return { status: 0 }
    }
    const data = (await res.json()) as T
    return { status: 200, data }
  } catch {
    return { status: 0 }
  }
}

export function isValidFarmacoId(id: string): boolean {
  return ROUTE_ID_RE.test(id)
}

export async function fetchFarmacoServer(
  id: string
): Promise<ServerFetchResult<FarmacoDetail>> {
  if (!isValidFarmacoId(id)) return { status: 404 }
  return fetchBackendServer<FarmacoDetail>(`/api/farmaci/${encodeURIComponent(id)}`)
}

export async function fetchDocumentoServer(
  id: string
): Promise<ServerFetchResult<DocumentoResponse>> {
  if (!isValidFarmacoId(id)) return { status: 404 }
  return fetchBackendServer<DocumentoResponse>(
    `/api/farmaci/${encodeURIComponent(id)}/documento`
  )
}

export async function fetchGuidaServer(
  id: string
): Promise<ServerFetchResult<GuidaResponse>> {
  if (!isValidFarmacoId(id)) return { status: 404 }
  return fetchBackendServer<GuidaResponse>(
    `/api/farmaci/${encodeURIComponent(id)}/guida`
  )
}

export async function fetchSchedaServer(
  id: string
): Promise<ServerFetchResult<SchedaResponse>> {
  if (!isValidFarmacoId(id)) return { status: 404 }
  return fetchBackendServer<SchedaResponse>(
    `/api/farmaci/${encodeURIComponent(id)}/scheda`
  )
}
