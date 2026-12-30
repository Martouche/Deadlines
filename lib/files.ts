const EXTENSIONS: Record<string, string> = {
  "application/pdf": "pdf",
  "application/zip": "zip",
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/svg+xml": "svg",
  "text/plain": "txt",
  "text/csv": "csv",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
}

/** Nom de fichier sans accents ni caractères spéciaux, accepté par Storage et par les en-têtes HTTP. */
export function safeFileName(name: string) {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\w.-]+/g, "-")
    .slice(-120)
}

/**
 * Nom proposé au téléchargement : celui du fichier d'origine, sinon le titre du document.
 * (D'anciens envois ont été enregistrés sous un nom illisible, du type « -.- ».)
 */
export function downloadFileName(doc: { storage_path: string; title: string; mime_type: string | null }) {
  const stored = (doc.storage_path.split("/").pop() ?? "").replace(/^[0-9a-f-]{36}-/, "")
  if (/[a-z0-9]{2}.*\.\w+$/i.test(stored)) return safeFileName(stored)

  const title = safeFileName(doc.title).replace(/^[-.]+/, "") || "document"
  const extension = EXTENSIONS[doc.mime_type ?? ""]
  return /\.\w{2,5}$/.test(title) || !extension ? title : `${title}.${extension}`
}
