import "server-only"
import nodemailer from "nodemailer"

export type Mail = { to: string; subject: string; text: string; html?: string }

/**
 * Boîte d'envoi SMTP (OVH : ssl0.ovh.net:465). Identifiants lus dans les variables
 * d'environnement, jamais dans le code. null si la configuration est incomplète.
 */
export function createMailer() {
  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, NOTIFY_FROM } = process.env
  if (!SMTP_HOST || !SMTP_USER || !SMTP_PASS) return null
  const port = Number(SMTP_PORT ?? 465)
  const transport = nodemailer.createTransport({
    host: SMTP_HOST,
    port,
    secure: port === 465, // 465 : TLS direct ; 587 : STARTTLS
    auth: { user: SMTP_USER, pass: SMTP_PASS },
    // Par défaut 2 min : la fonction serveur serait coupée avant d'avoir journalisé l'échec.
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  })
  return {
    send: (mail: Mail) => transport.sendMail({ from: NOTIFY_FROM || SMTP_USER, ...mail }),
    close: () => transport.close(),
  }
}
