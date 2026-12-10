import { timingSafeEqual } from "node:crypto"
import { NextResponse } from "next/server"
import { proxyToBackend } from "@/lib/backend"

function isAuthorizedCron(request: Request): boolean {
  const secret = process.env.CRON_SECRET?.trim()
  if (!secret) return true
  const expected = Buffer.from(`Bearer ${secret}`, "utf8")
  const supplied = Buffer.from(request.headers.get("authorization") ?? "", "utf8")
  return expected.length === supplied.length && timingSafeEqual(expected, supplied)
}

/**
 * Keepalive del cluster Qdrant: il cron Vercel chiama questa route ogni
 * giorno con `Authorization: Bearer $CRON_SECRET`.
 */
export async function GET(request: Request) {
  if (!isAuthorizedCron(request)) {
    return NextResponse.json(
      { error: { code: "UNAUTHORIZED", message: "Non autorizzato" } },
      { status: 401, headers: { "cache-control": "no-store" } }
    )
  }
  const auth = request.headers.get("authorization")
  return proxyToBackend(
    "/api/rag/keepalive",
    auth ? { headers: { Authorization: auth } } : undefined,
    request
  )
}
