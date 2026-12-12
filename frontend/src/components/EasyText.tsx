"use client"

interface EasyTextProps {
  unaFrase: string | null
  versioneFacile: string[] | null
  glossario: { termine: string; spiegazione: string }[] | null
  domandeFarmacista: string[] | null
  dosaggiPreservati?: boolean
  /** Campo diagnostico mantenuto solo per retrocompatibilità: non viene mai mostrato in UI (SKILL #10). */
  noteVerifica?: string | null
  errore?: string | null
}

export function EasyText({
  unaFrase,
  versioneFacile,
  glossario,
  domandeFarmacista,
  dosaggiPreservati = true,
  errore,
}: EasyTextProps) {
  const haVersione = !errore && !!versioneFacile && versioneFacile.length > 0

  if (!haVersione) {
    return (
      <div className="bg-white border border-green-200 rounded-lg p-5">
        <div className="flex items-center gap-2 mb-2">
          <span aria-hidden="true" className="w-2 h-2 rounded-full bg-green-600"></span>
          <span className="text-sm font-semibold text-green-800 uppercase tracking-wider">Versione facile da leggere</span>
        </div>
        <div role="alert" className="p-3 bg-amber-50 rounded border border-amber-300">
          <p className="text-sm text-amber-950 leading-relaxed">
            {errore
              ? `${errore}. Puoi comunque leggere il foglio illustrativo completo nel tab Originale.`
              : "La versione semplificata non è disponibile al momento. Puoi comunque leggere il foglio illustrativo completo nel tab Originale."}
          </p>
        </div>
      </div>
    )
  }

  return (
    <div className="bg-white border border-green-200 rounded-lg p-5">
      <div className="mb-4 flex items-center gap-2">
        <span aria-hidden="true" className="w-2 h-2 rounded-full bg-green-600"></span>
        <span className="text-sm font-semibold text-green-800 uppercase tracking-wider">Versione facile da leggere</span>
      </div>

      {dosaggiPreservati === false && (
        <div
          role="alert"
          className="mb-4 p-3.5 bg-amber-50 rounded border border-amber-300 text-sm text-amber-950"
        >
          <p className="font-semibold">
            Verifica sempre i dosaggi nel foglio illustrativo originale.
          </p>
          <p className="mt-1 text-sm text-amber-900">
            Non è stato possibile verificare automaticamente tutte le dosi in
            questa sintesi: controlla numeri e intervalli nel foglio originale o
            chiedi al medico o al farmacista.
          </p>
        </div>
      )}

      {/* Una frase */}
      <div className="mb-4 p-3.5 bg-blue-50 rounded border border-blue-200">
        <p className="text-base font-semibold text-blue-950 leading-relaxed">{unaFrase}</p>
      </div>

      {/* Versione facile */}
      <div className="mb-4">
        <p className="text-sm font-semibold text-gray-700 uppercase tracking-wider mb-2">Cosa devi sapere</p>
        <ul className="space-y-2.5 text-base text-gray-900 leading-relaxed">
          {versioneFacile.map((frase, i) => (
            <li key={i} className="flex gap-2">
              <span aria-hidden="true" className="text-green-700 font-bold">✓</span>
              <span>{frase}</span>
            </li>
          ))}
        </ul>
      </div>

      {/* Glossario */}
      {glossario && glossario.length > 0 && (
        <div className="mb-4">
          <p className="text-sm font-semibold text-gray-700 uppercase tracking-wider mb-2">Parole difficili</p>
          <dl className="space-y-2 text-sm">
            {glossario.map((g, i) => (
              <div key={i} className="flex flex-col sm:flex-row sm:justify-between gap-1 sm:gap-4 border-b border-gray-100 pb-2 last:border-0">
                <dt className="text-gray-900 font-semibold">{g.termine}</dt>
                <dd className="text-gray-700">{g.spiegazione}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}

      {/* Domande al farmacista */}
      {domandeFarmacista && domandeFarmacista.length > 0 && (
        <div className="pt-4 border-t border-gray-200">
          <p className="text-sm font-semibold text-gray-700 uppercase tracking-wider mb-2">Domande da fare al farmacista</p>
          <ul className="space-y-1.5 text-sm text-gray-900">
            {domandeFarmacista.map((d, i) => (
              <li key={i} className="flex items-start gap-2">
                <span aria-hidden="true" className="text-gray-600 mt-0.5">•</span>
                <span>{d}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
