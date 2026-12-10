import { proxyToBackend } from "@/lib/backend"

export async function GET(request: Request) {
  return proxyToBackend("/health", undefined, request)
}
