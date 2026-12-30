import { isAuthRetryableFetchError } from "@supabase/supabase-js"
import { NextResponse, type NextRequest } from "next/server"

import { createClient } from "@/lib/supabase/server"

/**
 * Sortie de secours quand le jeton est encore valide pour le proxy mais que Supabase a révoqué
 * la session (déconnexion depuis un autre appareil, compte supprimé). Sans nettoyage des cookies,
 * /login et / se renverraient l'un à l'autre en boucle.
 */
export async function GET(request: NextRequest) {
  const { origin } = request.nextUrl
  const supabase = await createClient()
  const { data, error } = await supabase.auth.getUser()

  // Session finalement valide : ne pas déconnecter (lien piégé, simple rafraîchissement).
  if (data.user) return NextResponse.redirect(new URL("/", origin))
  // Panne de Supabase : la session est peut-être bonne, on la garde.
  if (isAuthRetryableFetchError(error)) {
    return new Response("Service d'authentification indisponible. Réessaie dans un instant.", { status: 503 })
  }

  await supabase.auth.signOut({ scope: "local" })
  return NextResponse.redirect(new URL("/login", origin))
}
