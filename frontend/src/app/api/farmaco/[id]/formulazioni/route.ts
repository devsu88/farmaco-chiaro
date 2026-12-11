import { proxyToBackend, validateRouteId } from "@/lib/backend"

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params
  const invalid = validateRouteId(id)
  if (invalid) return invalid
  return proxyToBackend(
    `/api/farmaci/${encodeURIComponent(id)}/formulazioni`,
    undefined,
    request
  )
}
