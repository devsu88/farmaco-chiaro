import { Suspense } from "react"
import type { Metadata } from "next"
import { notFound } from "next/navigation"
import ClientPage from "./ClientPage"
import {
  fetchDocumentoServer,
  fetchFarmacoServer,
} from "@/lib/server-api"

type Props = {
  params: Promise<{ id: string }>
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params
  const res = await fetchFarmacoServer(id)
  if (res.status !== 200) {
    return {
      title: "Foglio illustrativo",
    }
  }
  const { nome, principio_attivo } = res.data
  const descrizione = `Foglio illustrativo AIFA di ${nome} (${principio_attivo}) spiegato in modo semplice, con fonti citate.`
  return {
    title: nome,
    description: descrizione,
    openGraph: {
      title: `${nome} | Farmaco Chiaro`,
      description: descrizione,
    },
  }
}

export default async function FarmacoDetailPage({ params }: Props) {
  const { id: farmacoId } = await params
  const [farmacoRes, documentoRes] = await Promise.all([
    fetchFarmacoServer(farmacoId),
    fetchDocumentoServer(farmacoId),
  ])

  if (farmacoRes.status === 404) {
    notFound()
  }

  return (
    <Suspense
      fallback={
        <main
          id="contenuto-principale"
          aria-busy="true"
          className="min-h-screen bg-[#fbfcfe] px-4 py-6"
        >
          <p className="text-sm text-slate-700">
            Sto caricando il foglio illustrativo…
          </p>
        </main>
      }
    >
      <ClientPage
        farmacoId={farmacoId}
        initialFarmaco={farmacoRes.status === 200 ? farmacoRes.data : null}
        initialDocumento={
          documentoRes.status === 200 ? documentoRes.data : null
        }
      />
    </Suspense>
  )
}
