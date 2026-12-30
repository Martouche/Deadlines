import type { NextConfig } from "next"

// En-têtes de sécurité. La CSP ne couvre volontairement pas script-src : cela demande un nonce
// par requête (voir la roadmap de PROJECT_DOCS.md).
const securityHeaders = [
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
]

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // next/image n'est pas utilisé : on ferme le point d'entrée public /_next/image.
  images: { unoptimized: true },
  headers: async () => [{ source: "/:path*", headers: securityHeaders }],
}

export default nextConfig
