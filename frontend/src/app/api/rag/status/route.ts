import { proxyToBackend } from "@/lib/backend"

/** Stato del RAG: conteggi, modalità di retrieval e disponibilità Qdrant. */
export async function GET(request: Request) {
  return proxyToBackend("/api/rag/status", undefined, request)
}
