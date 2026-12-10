import { proxyToBackend } from "@/lib/backend"

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const forwarded = new URLSearchParams()
  const q = searchParams.get("q")
  if (q !== null) forwarded.set("q", q)
  if (searchParams.get("semantic") === "true") {
    forwarded.set("semantic", "true")
  }
  const qs = forwarded.toString()
  return proxyToBackend(`/api/search${qs ? `?${qs}` : ""}`, undefined, request)
}
