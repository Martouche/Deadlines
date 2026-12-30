import "server-only"
import { cache } from "react"
import { notFound, redirect } from "next/navigation"
import { isAuthRetryableFetchError } from "@supabase/supabase-js"

import { ActionError } from "@/lib/actions/run"
import { read } from "@/lib/data"
import { createClient } from "@/lib/supabase/server"

export type UserRole = "admin" | "client"

export type Profile = {
  id: string
  email: string
  full_name: string | null
  avatar_url: string | null
  role: UserRole
  client_id: string | null
}

/** Profil de l'utilisateur connecté (mis en cache pour la durée de la requête). */
export const getProfile = cache(async (): Promise<Profile | null> => {
  const supabase = await createClient()
  const { data: { user }, error } = await supabase.auth.getUser()
  // Panne réseau / Supabase : ce n'est pas une déconnexion, on le dit au lieu de renvoyer vers /login.
  if (isAuthRetryableFetchError(error)) throw new Error("Service d'authentification indisponible. Réessaie dans un instant.")
  if (!user) return null

  const data = await read(
    "profil",
    supabase.from("profiles").select("id, email, full_name, avatar_url, role, client_id").eq("id", user.id).maybeSingle<Profile>(),
  )

  // Connecté mais sans profil : la migration n'est pas appliquée (ou le trigger a échoué).
  // On lève une erreur plutôt que de renvoyer vers /login (boucle de redirection).
  if (!data) throw new Error("Profil introuvable. La migration Supabase a-t-elle été appliquée ?")
  return data
})

export async function requireUser() {
  const profile = await getProfile()
  // Le proxy a laissé passer mais la session est révoquée : nettoyer les cookies avant /login.
  if (!profile) redirect("/auth/expired")
  return profile
}

export async function requireAdmin() {
  const profile = await requireUser()
  if (profile.role !== "admin") notFound()
  return profile
}

/** Pour les Server Actions : erreur explicite plutôt qu'une page 404. La RLS reste la vraie barrière. */
export async function assertAdmin() {
  const profile = await getProfile()
  if (!profile) throw new ActionError("Session expirée : reconnecte-toi.")
  if (profile.role !== "admin") throw new ActionError("Action réservée à l'administrateur.")
  return profile
}
