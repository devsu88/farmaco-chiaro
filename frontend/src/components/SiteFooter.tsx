import Link from "next/link"

interface SiteFooterProps {
  disclaimer?: string
  contrasto?: boolean
  className?: string
  children?: React.ReactNode
}

export function SiteFooter({
  disclaimer = "Fonte ufficiale: fogli illustrativi AIFA · Non sostituisce il parere del medico o del farmacista.",
  contrasto = false,
  className = "",
  children,
}: SiteFooterProps) {
  const testoCls = contrasto ? "text-yellow-200" : "text-slate-600"
  const linkCls = contrasto
    ? "underline underline-offset-2 text-yellow-200 hover:text-yellow-100 focus:outline-none focus:ring-2 focus:ring-yellow-300 rounded-sm"
    : "underline underline-offset-2 text-slate-700 hover:text-blue-800 focus:outline-none focus:ring-2 focus:ring-blue-600 rounded-sm"

  return (
    <footer
      className={`border-t ${
        contrasto ? "border-yellow-300" : "border-gray-200"
      } pt-4 space-y-2 ${className}`}
    >
      <p className={`text-sm leading-relaxed ${testoCls}`}>{disclaimer}</p>
      {children}
      <nav
        aria-label="Informazioni legali e contatti"
        className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm print:hidden"
      >
        <Link href="/privacy" className={linkCls}>
          Privacy
        </Link>
        <Link href="/termini" className={linkCls}>
          Termini d&apos;uso
        </Link>
        <Link href="/contatti" className={linkCls}>
          Contatti
        </Link>
      </nav>
    </footer>
  )
}
