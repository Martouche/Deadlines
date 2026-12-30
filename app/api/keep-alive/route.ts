import { createClient } from "@supabase/supabase-js"

import { env } from "@/lib/env"
import { describeError, logEvent, newRef } from "@/lib/logger"

export const dynamic = "force-dynamic"

/** « Permission refusée » : la réponse vient de Postgres lui-même, la base est donc bien réveillée. */
const PERMISSION_DENIED = "42501"

/**
 * Appelé chaque jour par le Cron Vercel (vercel.json) : l'offre gratuite de Supabase met un projet
 * en pause faute d'activité. Public mais inoffensif : requête anonyme, aucune donnée lue ni renvoyée.
 */
export async function GET() {
  const supabase = createClient(env.supabaseUrl, env.supabaseAnonKey, { auth: { persistSession: false } })
  const { error } = await supabase.from("labels").select("id").limit(1).abortSignal(AbortSignal.timeout(10_000))
  const awake = !error || error.code === PERMISSION_DENIED

  await logEvent({
    level: awake ? "info" : "error",
    action: "keep_alive",
    ref: newRef(),
    error: awake ? undefined : describeError(error),
  })
  return Response.json({ ok: awake }, { status: awake ? 200 : 503, headers: { "Cache-Control": "no-store" } })
}
