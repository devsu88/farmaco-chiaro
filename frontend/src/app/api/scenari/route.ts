import { proxyToBackend } from "@/lib/backend"

export async function GET(request: Request) {
  return proxyToBackend("/api/scenari", undefined, request)
}
