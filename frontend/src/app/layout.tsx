import type { Metadata } from "next"
import { Inter } from "next/font/google"
import { AccessibilitaSync } from "@/components/AccessibilitaBar"
import "./globals.css"

const inter = Inter({ subsets: ["latin"] })

export const metadata: Metadata = {
  title: {
    default: "Farmaco Chiaro",
    template: "%s | Farmaco Chiaro",
  },
  description: "Fogli illustrativi AIFA in linguaggio facile da leggere",
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html lang="it">
      <body className={inter.className}>
        <a
          href="#contenuto-principale"
          className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-blue-700 focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-white focus:outline-none focus:ring-2 focus:ring-blue-400"
        >
          Salta al contenuto principale
        </a>
        <AccessibilitaSync />
        {children}
      </body>
    </html>
  )
}