const INTERNAL = "http://interne.invalid"

/**
 * N'accepte qu'un chemin interne (« /projets/… »). On laisse le parseur d'URL trancher,
 * comme le fera le navigateur : il ignore tabulations et retours à la ligne, et lit « \ »
 * comme « / » (« /<tab>/evil.com » mène donc à evil.com).
 */
export function safeNextPath(next: string | null | undefined, fallback = "/") {
  if (!next || !next.startsWith("/")) return fallback
  try {
    const url = new URL(next, INTERNAL)
    if (url.origin !== INTERNAL) return fallback
    const path = url.pathname + url.search + url.hash
    // « /..//evil.com » se normalise en « //evil.com » : le résultat doit rester un chemin simple.
    return path.startsWith("//") ? fallback : path
  } catch {
    return fallback
  }
}
