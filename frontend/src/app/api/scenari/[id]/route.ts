import {
  proxyToBackend,
  readBoundedJsonBody,
  validateRouteId,
} from "@/lib/backend"

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params
  const invalid = validateRouteId(id)
  if (invalid) return invalid

  const parsed = await readBoundedJsonBody(request)
  if ("error" in parsed) return parsed.error

  return proxyToBackend(
    `/api/scenari/${encodeURIComponent(id)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: parsed.body,
    },
    request
  )
}
