/**
 * Cellule CSV (séparateur « ; », guillemets doublés). Un texte qui commence par = + - @ serait
 * exécuté comme une formule par Excel : on le préfixe d'une apostrophe.
 */
export function csvCell(value: string) {
  const text = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value
  return /[;"\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}
