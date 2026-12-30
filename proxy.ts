import type { NextRequest } from "next/server"

import { updateSession } from "@/lib/supabase/proxy"

export function proxy(request: NextRequest) {
  return updateSession(request)
}

export const config = {
  // Tout sauf les assets statiques, les images et le Cron (sans session).
  matcher: ["/((?!_next/static|_next/image|favicon.ico|api/keep-alive$|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"],
}
