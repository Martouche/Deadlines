"use server"

import { refresh } from "next/cache"

import { formContext, requiredText, text } from "@/lib/actions/form"
import { ActionError, check, checkRows, runAction } from "@/lib/actions/run"
import { assertAdmin } from "@/lib/auth"
import { downloadFileName } from "@/lib/files"
import { describeError, logEvent, newRef } from "@/lib/logger"
import { notify } from "@/lib/notify"
import { createClient } from "@/lib/supabase/server"
import type { ActionResult, DocumentKind } from "@/lib/types"

/** Prévient le client qu'un document visible a été ajouté. */
async function notifyDocument(projectId: string, title: string) {
  await notify({
    event: "document",
    projectId,
    subject: `Nouveau document : ${title}`,
    heading: "Un nouveau document est disponible",
    body: `« ${title} » a été ajouté à l'espace Documents & livrables du projet.`,
    path: `/projects/${projectId}/documents`,
  })
}

export async function addLinkDocument(projectId: string, _prev: ActionResult, formData: FormData): Promise<ActionResult> {
  return runAction("documents.link.add", { projectId, ...formContext(formData) }, async () => {
    await assertAdmin()
    const url = requiredText(formData, "url", "L'URL")
    if (!/^https?:\/\//i.test(url) || !URL.canParse(url)) throw new ActionError("L'URL n'est pas valide : elle doit commencer par https://")
    const title = requiredText(formData, "title", "Le titre")
    const visible = formData.get("visible_to_client") === "on"
    const supabase = await createClient()
    check(
      await supabase.from("project_documents").insert({
        project_id: projectId,
        kind: (text(formData, "kind") ?? "link") as DocumentKind,
        title,
        description: text(formData, "description"),
        url,
        visible_to_client: visible,
      }),
      "Ajout du lien",
    )
    if (visible) await notifyDocument(projectId, title)
    refresh()
  })
}

/** Enregistre un fichier déjà envoyé dans le bucket par le navigateur. */
export async function registerUpload(
  projectId: string,
  file: { path: string; title: string; kind: DocumentKind; mimeType: string; size: number; visibleToClient: boolean },
): Promise<ActionResult> {
  return runAction("documents.upload.register", { projectId, ...file }, async () => {
    await assertAdmin()
    if (!file.path.startsWith(`${projectId}/`)) throw new ActionError("Chemin de fichier invalide.")

    const supabase = await createClient()
    const { error } = await supabase.from("project_documents").insert({
      project_id: projectId,
      kind: file.kind,
      title: file.title,
      storage_path: file.path,
      mime_type: file.mimeType,
      size_bytes: file.size,
      visible_to_client: file.visibleToClient,
    })
    if (error) {
      // Pas de fichier orphelin dans le bucket.
      const cleanup = await supabase.storage.from("project-files").remove([file.path])
      if (cleanup.error || cleanup.data.length === 0) {
        await logEvent({
          level: "error",
          action: "documents.upload.orphan",
          ref: newRef(),
          context: { path: file.path },
          error: cleanup.error ? describeError(cleanup.error) : "Fichier non supprimé du bucket",
        })
      }
      check({ data: null, error }, "Enregistrement du fichier")
    }
    if (file.visibleToClient) await notifyDocument(projectId, file.title)
    refresh()
  })
}

export async function setDocumentVisibility(documentId: string, visible: boolean): Promise<ActionResult> {
  return runAction("documents.visibility", { documentId, visible }, async () => {
    await assertAdmin()
    const supabase = await createClient()
    checkRows(
      await supabase.from("project_documents").update({ visible_to_client: visible }).eq("id", documentId).select("id"),
      "Changement de visibilité",
    )
    refresh()
  })
}

export async function deleteDocument(documentId: string): Promise<ActionResult> {
  return runAction("documents.delete", { documentId }, async () => {
    await assertAdmin()
    const supabase = await createClient()
    const doc = check(
      await supabase.from("project_documents").select("storage_path").eq("id", documentId).single(),
      "Lecture du document",
    )
    if (doc.storage_path) {
      check(await supabase.storage.from("project-files").remove([doc.storage_path]), "Suppression du fichier")
    }
    checkRows(
      await supabase.from("project_documents").delete().eq("id", documentId).select("id"),
      "Suppression du document",
    )
    refresh()
  })
}

type DownloadResult = ActionResult & { url?: string }

/** URL signée d'une minute. La RLS Storage refuse si l'utilisateur n'a pas accès au document. */
export async function getDownloadUrl(documentId: string): Promise<DownloadResult> {
  return runAction("documents.download", { documentId }, async (): Promise<DownloadResult> => {
    const supabase = await createClient()
    const doc = check(
      await supabase.from("project_documents").select("storage_path, title, mime_type").eq("id", documentId).maybeSingle(),
      "Lecture du document",
    )
    if (!doc?.storage_path) throw new ActionError("Document introuvable.")

    const signed = check(
      await supabase.storage.from("project-files").createSignedUrl(doc.storage_path, 60, { download: downloadFileName(doc) }),
      "Préparation du téléchargement",
    )
    return { url: signed.signedUrl }
  })
}
