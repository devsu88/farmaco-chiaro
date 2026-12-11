import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { ShareCard } from "./ShareCard"
import { fetchSchedaServer } from "@/lib/server-api"

type Props = {
  params: Promise<{ id: string }>
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params
  const res = await fetchSchedaServer(id)
  if (res.status !== 200) {
    return {
      title: "Scheda farmaco",
    }
  }
  const { nome, principio_attivo } = res.data
  const descrizione = `Scheda semplice e stampabile di ${nome} (${principio_attivo}) tratta dal foglio illustrativo ufficiale AIFA.`
  return {
    title: `Scheda — ${nome}`,
    description: descrizione,
    openGraph: {
      title: `Scheda — ${nome} | Farmaco Chiaro`,
      description: descrizione,
    },
  }
}

export default async function SchedaPage({ params }: Props) {
  const { id } = await params
  const schedaRes = await fetchSchedaServer(id)

  if (schedaRes.status === 404) {
    notFound()
  }

  return (
    <ShareCard
      farmacoId={id}
      initialScheda={schedaRes.status === 200 ? schedaRes.data : null}
    />
  )
}
