import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { GuidedMode } from "./GuidedMode"
import { fetchGuidaServer } from "@/lib/server-api"

type Props = {
  params: Promise<{ id: string }>
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params
  const res = await fetchGuidaServer(id)
  if (res.status !== 200) {
    return {
      title: "Percorso guidato",
    }
  }
  const { nome, principio_attivo } = res.data
  const descrizione = `Percorso guidato passo passo del foglio illustrativo AIFA di ${nome} (${principio_attivo}).`
  return {
    title: `Percorso guidato — ${nome}`,
    description: descrizione,
    openGraph: {
      title: `Percorso guidato — ${nome} | Farmaco Chiaro`,
      description: descrizione,
    },
  }
}

export default async function GuidaPage({ params }: Props) {
  const { id } = await params
  const guidaRes = await fetchGuidaServer(id)

  if (guidaRes.status === 404) {
    notFound()
  }

  return (
    <GuidedMode
      farmacoId={id}
      initialGuida={guidaRes.status === 200 ? guidaRes.data : null}
    />
  )
}
