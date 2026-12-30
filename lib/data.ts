import "server-only"
import type { PostgrestError } from "@supabase/supabase-js"

import { describeError, logEvent, newRef } from "@/lib/logger"

/**
 * Lecture côté Server Component : journalise et lève une erreur explicite si la
 * requête échoue (au lieu d'afficher silencieusement une page vide).
 * L'erreur est rattrapée par error.tsx, qui affiche la référence.
 */
export async function read<T>(label: string, query: PromiseLike<{ data: T; error: PostgrestError | null }>): Promise<T> {
  const { data, error } = await query
  if (error) {
    const ref = newRef()
    await logEvent({ level: "error", action: `read:${label}`, ref, error: describeError(error) })
    throw new Error(`Chargement impossible (${label}) : ${error.message} — réf. ${ref}`)
  }
  return data
}

const PAGE_SIZE = 1000

/**
 * Lit toutes les lignes, page par page : l'API Supabase tronque sans erreur au-delà de 1000.
 * La requête doit être triée sur une clé unique, sinon les pages peuvent se chevaucher.
 */
export async function readAll<T>(
  label: string,
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: PostgrestError | null }>,
): Promise<T[]> {
  const rows: T[] = []
  for (;;) {
    const batch = (await read(label, page(rows.length, rows.length + PAGE_SIZE - 1))) ?? []
    rows.push(...batch)
    if (batch.length < PAGE_SIZE) return rows
  }
}
