import { createServerClient } from "@supabase/ssr"
import { NextResponse, type NextRequest } from "next/server"

import { env } from "@/lib/env"

const PUBLIC_PATHS = ["/login", "/auth"]

/** Redirection qui conserve les cookies de session posés par Supabase (sinon le jeton rafraîchi est perdu). */
function redirectWithSession(url: URL, response: NextResponse) {
  const redirect = NextResponse.redirect(url)
  response.cookies.getAll().forEach((cookie) => redirect.cookies.set(cookie))
  redirect.headers.set("Cache-Control", "private, no-store")
  return redirect
}

/**
 * Rafraîchit la session Supabase à chaque requête et redirige les visiteurs
 * non connectés vers /login. Contrôle « optimiste » : l'autorisation réelle
 * est faite par la RLS et par requireUser()/requireAdmin().
 */
export async function updateSession(request: NextRequest) {
  let response = NextResponse.next({ request })

  const supabase = createServerClient(env.supabaseUrl, env.supabaseAnonKey, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (cookiesToSet, headers) => {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value))
        response = NextResponse.next({ request })
        cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options))
        Object.entries(headers).forEach(([key, value]) => response.headers.set(key, value))
      },
    },
  })

  // Ne rien intercaler entre createServerClient et getClaims :
  // c'est cet appel qui rafraîchit le jeton expiré.
  const { data } = await supabase.auth.getClaims()
  const isLoggedIn = Boolean(data?.claims)
  const { pathname, search } = request.nextUrl
  const isPublic = PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`))

  if (!isLoggedIn && !isPublic) {
    const url = request.nextUrl.clone()
    url.pathname = "/login"
    // Avec la query : les liens des e-mails pointent sur ?task=…
    url.search = pathname === "/" ? "" : `?next=${encodeURIComponent(pathname + search)}`
    return redirectWithSession(url, response)
  }

  if (isLoggedIn && pathname === "/login") {
    const url = request.nextUrl.clone()
    url.pathname = "/"
    url.search = ""
    return redirectWithSession(url, response)
  }

  return response
}
