import { proxyAudio, readBoundedJsonBody } from "@/lib/backend"

export const maxDuration = 60

export async function POST(request: Request) {
  const parsed = await readBoundedJsonBody(request)
  if ("error" in parsed) return parsed.error
  return proxyAudio(
    "/api/tts",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: parsed.body,
    },
    request
  )
}
