import { Skeleton } from "./Skeleton"

type VarianteLoader = "farmaco" | "interazioni" | "guida" | "scheda"

interface PageLoaderProps {
  variante?: VarianteLoader
  messaggio?: string
}

export function PageLoader({
  variante = "farmaco",
  messaggio = "Caricamento in corso…",
}: PageLoaderProps) {
  return (
    <div
      aria-busy="true"
      className="min-h-screen bg-[#fbfcfe]"
    >
      <div className="border-b border-gray-200 bg-white">
        <div
          className={`mx-auto flex items-center justify-between gap-3 px-4 py-4 ${
            variante === "farmaco" ? "max-w-6xl" : "max-w-4xl"
          }`}
        >
          <div className="space-y-2 flex-1 max-w-md">
            <Skeleton className="h-6 w-56" />
            <Skeleton className="h-4 w-40" />
          </div>
          <div className="flex gap-2">
            <Skeleton className="h-11 w-11" />
            <Skeleton className="h-11 w-11" />
            <Skeleton className="h-11 w-11" />
          </div>
        </div>
      </div>

      <main
        id="contenuto-principale"
        className={`mx-auto px-4 py-6 ${
          variante === "farmaco" ? "max-w-6xl" : "max-w-4xl"
        }`}
      >
        <div
          role="status"
          aria-live="polite"
          className="mb-5 flex items-center gap-3 rounded-lg border border-gray-200 bg-white px-4 py-3 text-sm font-medium text-slate-800"
        >
          <span
            aria-hidden="true"
            className="inline-block h-5 w-5 shrink-0 animate-spin rounded-full border-2 border-blue-700 border-t-transparent"
          />
          <span>{messaggio}</span>
        </div>

        {variante === "farmaco" && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="space-y-4">
              <Skeleton className="h-44 w-full rounded-lg" />
              <Skeleton className="h-28 w-full rounded-lg" />
            </div>
            <div className="space-y-3 rounded-lg border border-gray-200 bg-white p-5">
              <Skeleton className="h-5 w-48" />
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-5/6" />
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-4/5" />
            </div>
          </div>
        )}

        {variante === "interazioni" && (
          <div className="space-y-4 rounded-xl border border-gray-200 bg-white p-6">
            <Skeleton className="h-6 w-64" />
            <Skeleton className="h-4 w-96 max-w-full" />
            <Skeleton className="h-12 w-full rounded-lg" />
            <div className="flex gap-2 pt-2">
              <Skeleton className="h-11 w-52 rounded-lg" />
              <Skeleton className="h-11 w-32 rounded-lg" />
            </div>
          </div>
        )}

        {(variante === "guida" || variante === "scheda") && (
          <div className="space-y-4">
            <Skeleton className="h-10 w-64" />
            <Skeleton className="h-64 w-full rounded-xl" />
            <Skeleton className="h-32 w-full rounded-xl" />
          </div>
        )}
      </main>
    </div>
  )
}
