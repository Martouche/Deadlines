import { createClient } from "@supabase/supabase-js"

import { env } from "@/lib/env"
import { describeError, logEvent, newRef } from "@/lib/logger"
import { createMailer } from "@/lib/mail"

export const dynamic = "force-dynamic"
export const maxDuration = 60

/** « Permission refusée » : la réponse vient de Postgres lui-même, la base est donc bien réveillée. */
const PERMISSION_DENIED = "42501"
const RETRY_DELAY_MS = 5_000

/** null si la base répond, sinon l'erreur. */
async function checkDatabase() {
  const supabase = createClient(env.supabaseUrl, env.supabaseAnonKey, { auth: { persistSession: false } })
  const { error } = await supabase.from("labels").select("id").limit(1).abortSignal(AbortSignal.timeout(10_000))
  return !error || error.code === PERMISSION_DENIED ? null : error
}

/** Prévient par e-mail. L'adresse vient de l'environnement : la base, elle, est injoignable. */
async function sendAlert(reason: string, ref: string) {
  const mailer = createMailer()
  const to = process.env.ALERT_EMAIL || process.env.SMTP_USER
  if (!mailer || !to) {
    await logEvent({ level: "error", action: "keep_alive.alert", ref, error: "Alerte non envoyée : configuration SMTP absente" })
    return
  }

  const project = new URL(env.supabaseUrl).hostname.split(".")[0]
  try {
    await mailer.send({
      to,
      subject: "Portail : la base de données ne répond plus",
      text: [
        `La base Supabase du portail (${env.siteUrl}) n'a pas répondu à deux essais. Personne ne peut sans doute se connecter.`,
        `À faire : ouvre https://supabase.com/dashboard/project/${project} et clique sur « Restore » si le projet est en pause. Ne tarde pas, la restauration n'est possible que pendant un temps limité.`,
        "Si le projet est actif, regarde https://status.supabase.com : il peut s'agir d'une panne passagère.",
        `Référence : ${ref}\nErreur : ${reason.slice(0, 300)}`,
        "Tu recevras ce message une fois par jour tant que la base ne répond pas.",
      ].join("\n\n"),
    })
    await logEvent({ level: "info", action: "keep_alive.alert", ref })
  } catch (error) {
    await logEvent({ level: "error", action: "keep_alive.alert", ref, error: describeError(error) })
  } finally {
    mailer.close()
  }
}

/**
 * Appelé chaque jour par le Cron Vercel (vercel.json) : l'offre gratuite de Supabase met un projet
 * en pause faute d'activité. Si la base ne répond pas, un e-mail d'alerte part.
 *
 * Vercel joint CRON_SECRET à ses appels. Sans ce secret configuré, l'adresse reste ouverte mais
 * n'envoie aucun e-mail : n'importe qui pourrait sinon en déclencher en boucle pendant une panne.
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET
  if (secret && request.headers.get("authorization") !== `Bearer ${secret}`) {
    return new Response("Non autorisé.", { status: 401 })
  }

  const ref = newRef()
  let failure = await checkDatabase()
  if (failure) {
    // Un second essai évite d'alerter pour une simple coupure réseau.
    await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS))
    failure = await checkDatabase()
  }

  await logEvent({ level: failure ? "error" : "info", action: "keep_alive", ref, error: failure ? describeError(failure) : undefined })
  if (failure && secret) await sendAlert(failure.message, ref)
  return Response.json({ ok: !failure }, { status: failure ? 503 : 200, headers: { "Cache-Control": "no-store" } })
}
