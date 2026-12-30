// Nettoyage du contexte des logs : ils sont conservés en base et chez l'hébergeur, on n'y
// recopie donc ni secrets, ni contenus rédigés, ni coordonnées.

const HIDDEN = /pass|secret|token|notes?$|description|phone|body/i
const MAX_STRING = 200
const MAX_ITEMS = 50

/** Un lien de partage (« Accès ») peut contenir un secret dans son chemin ou son fragment. */
function urlOrigin(value: string) {
  try {
    return `${new URL(value).origin}/…`
  } catch {
    return "[URL invalide]"
  }
}

export function truncate(value: string, max: number) {
  return value.length > max ? `${value.slice(0, max)}… (${value.length} caractères)` : value
}

function clean(key: string, value: unknown, depth: number): unknown {
  if (value === null || value === undefined || typeof value === "number" || typeof value === "boolean") return value
  if (HIDDEN.test(key)) return typeof value === "string" ? `[masqué, ${value.length} caractères]` : "[masqué]"
  if (typeof value === "string") return key === "url" ? urlOrigin(value) : truncate(value, MAX_STRING)
  if (depth >= 3) return "[…]"
  if (Array.isArray(value)) return value.slice(0, MAX_ITEMS).map((v) => clean(key, v, depth + 1))
  if (typeof value === "object") return redactContext(value as Record<string, unknown>, depth + 1)
  return String(value)
}

export function redactContext(context: Record<string, unknown>, depth = 0): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(context)
      .slice(0, MAX_ITEMS)
      .map(([key, value]) => [truncate(key, 100), clean(key, value, depth)]),
  )
}
