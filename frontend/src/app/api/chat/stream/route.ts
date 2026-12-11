import { proxyStream, readBoundedJsonBody } from "@/lib/backend"

export const maxDuration = 60
export const dynamic = "force-dynamic"

export async function POST(request: Request) {
  const parsed = await readBoundedJsonBody(request)
  if ("error" in parsed) return parsed.error
  return proxyStream(
    "/api/chat/stream",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "text/event-stream",
      },
      body: parsed.body,
    },
    request
  )
}
