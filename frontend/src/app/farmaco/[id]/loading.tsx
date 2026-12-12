import { PageLoader } from "@/components/PageLoader"

export default function Loading() {
  return (
    <PageLoader
      variante="farmaco"
      messaggio="Sto caricando il foglio illustrativo…"
    />
  )
}
