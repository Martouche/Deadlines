import { getProfile } from "@/lib/auth"
import { csvCell } from "@/lib/csv"
import { read, readAll } from "@/lib/data"
import { safeFileName } from "@/lib/files"
import { formatDate, isoDay } from "@/lib/format"
import { describeError, logEvent, newRef } from "@/lib/logger"
import { createClient } from "@/lib/supabase/server"

type Row = {
  started_at: string
  minutes: number | null
  note: string | null
  billable: boolean
  task: { title: string } | null
}

/** Export du temps passé d'un projet, prêt pour Excel (UTF-8 avec BOM, séparateur « ; »). */
export async function GET(_request: Request, { params }: RouteContext<"/projects/[projectId]/time/export">) {
  const { projectId } = await params
  const ref = newRef()

  try {
    const profile = await getProfile()
    if (profile?.role !== "admin") return new Response("Accès réservé à l'administrateur.", { status: 403 })

    const supabase = await createClient()
    const project = await read("projects", supabase.from("projects").select("title").eq("id", projectId).maybeSingle())
    if (!project) return new Response("Projet introuvable.", { status: 404 })

    const rows = await readAll<Row>("time_entries", (from, to) =>
      supabase
        .from("time_entries")
        .select("started_at, minutes, note, billable, task:tasks(title)")
        .eq("project_id", projectId)
        .not("ended_at", "is", null)
        .order("started_at")
        .order("id")
        .range(from, to)
        .returns<Row[]>(),
    )

    const lines = [
      ["Date", "Tâche", "Durée (min)", "Heures", "Facturable", "Note"].join(";"),
      ...rows.map((e) =>
        [
          formatDate(e.started_at, "dd/MM/yyyy"),
          csvCell(e.task?.title ?? "Temps général"),
          String(e.minutes ?? 0),
          ((e.minutes ?? 0) / 60).toFixed(2).replace(".", ","),
          e.billable ? "oui" : "non",
          csvCell(e.note ?? ""),
        ].join(";"),
      ),
    ]
    await logEvent({ level: "info", action: "time.export", ref, context: { projectId, rows: rows.length } })

    return new Response("\uFEFF" + lines.join("\r\n"), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="temps-${safeFileName(project.title).toLowerCase()}-${isoDay()}.csv"`,
        "Cache-Control": "no-store",
      },
    })
  } catch (error) {
    await logEvent({ level: "error", action: "time.export", ref, context: { projectId }, error: describeError(error) })
    return new Response(`Export impossible (réf. ${ref}).`, { status: 500 })
  }
}
