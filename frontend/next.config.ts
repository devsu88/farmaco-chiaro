import type { NextConfig } from "next"

const isDev = process.env.NODE_ENV !== "production"

const securityHeaders = [
  {
    key: "Content-Security-Policy",
    value: [
      "default-src 'self'",
      isDev
        ? "script-src 'self' 'unsafe-inline' 'unsafe-eval'"
        : "script-src 'self' 'unsafe-inline'",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob:",
      "media-src 'self' blob:",
      "font-src 'self' data:",
      "connect-src 'self'",
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "form-action 'self'",
    ].join("; "),
  },
  {
    key: "X-Content-Type-Options",
    value: "nosniff",
  },
  {
    key: "X-Frame-Options",
    value: "DENY",
  },
  {
    key: "Referrer-Policy",
    value: "strict-origin-when-cross-origin",
  },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=()",
  },
  {
    key: "Strict-Transport-Security",
    value: "max-age=31536000; includeSubDomains",
  },
]

const nextConfig: NextConfig = {
  poweredByHeader: false,
  output: process.env.NEXT_STANDALONE === "1" ? "standalone" : undefined,
  async headers() {
    return [
      {
        source: "/:path*",
        headers: securityHeaders,
      },
    ]
  },
  async redirects() {
    return [
      { source: "/farmaco/tachipirina_1000", destination: "/farmaco/012745_01", permanent: true },
      { source: "/farmaco/tachipirina_1000/:path*", destination: "/farmaco/012745_01/:path*", permanent: true },
      { source: "/farmaco/aspirina_500", destination: "/farmaco/004763_01", permanent: true },
      { source: "/farmaco/aspirina_500/:path*", destination: "/farmaco/004763_01/:path*", permanent: true },
      { source: "/farmaco/augmentin", destination: "/farmaco/026089_01", permanent: true },
      { source: "/farmaco/augmentin/:path*", destination: "/farmaco/026089_01/:path*", permanent: true },
      { source: "/farmaco/moment", destination: "/farmaco/025669_01", permanent: true },
      { source: "/farmaco/moment/:path*", destination: "/farmaco/025669_01/:path*", permanent: true },
      { source: "/farmaco/plasil", destination: "/farmaco/020766_02", permanent: true },
      { source: "/farmaco/plasil/:path*", destination: "/farmaco/020766_02/:path*", permanent: true },
      { source: "/scheda/tachipirina_1000", destination: "/scheda/012745_01", permanent: true },
      { source: "/scheda/aspirina_500", destination: "/scheda/004763_01", permanent: true },
      { source: "/scheda/augmentin", destination: "/scheda/026089_01", permanent: true },
      { source: "/scheda/moment", destination: "/scheda/025669_01", permanent: true },
      { source: "/scheda/plasil", destination: "/scheda/020766_02", permanent: true },
    ]
  },
}

export default nextConfig
