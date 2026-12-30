import assert from "node:assert/strict"
import { test } from "node:test"

import { csvCell } from "../../lib/csv.ts"
import { downloadFileName, safeFileName } from "../../lib/files.ts"
import { daysUntil, formatDate, isoDay } from "../../lib/format.ts"
import { redactContext } from "../../lib/redact.ts"
import { safeNextPath } from "../../lib/safe-redirect.ts"

test("safeNextPath garde les chemins internes, query comprise", () => {
  for (const path of ["/", "/projects/1?task=2", "/projects?vue=tout#haut"]) assert.equal(safeNextPath(path), path)
})

test("safeNextPath refuse toute sortie du site", () => {
  const attacks = [
    "//evil.com", "/\\evil.com", "/\t/evil.com", "/\n/evil.com", "/\r/evil.com", "/\t\\evil.com",
    "/..//evil.com", "/.//evil.com", "https://evil.com", "javascript:alert(1)", " //evil.com", "", null, undefined,
  ]
  for (const attack of attacks) {
    const target = new URL(safeNextPath(attack), "https://app.test")
    assert.equal(target.origin, "https://app.test", `échappe avec ${JSON.stringify(attack)}`)
  }
})

test("redactContext masque secrets, contenus et coordonnées, à tous les niveaux", () => {
  const out = redactContext({
    notes: "client difficile", phone: "0600000000", password: "x", note: "privé",
    patch: { description: "texte long", status: "done" },
    url: "https://send.bitwarden.com/#abc/SECRET", title: "a".repeat(500), projectId: "p1", visible: true,
  })
  const text = JSON.stringify(out)
  for (const leak of ["difficile", "0600000000", "texte long", "SECRET", "privé"]) assert.ok(!text.includes(leak), leak)
  assert.equal(out.projectId, "p1")
  assert.equal(out.visible, true)
  assert.deepEqual((out.patch as Record<string, unknown>).status, "done")
  assert.ok((out.title as string).length < 250)
})

test("safeFileName conserve le nom et l'extension", () => {
  assert.equal(safeFileName("Facture n°3 été.pdf"), "Facture-n-3-ete.pdf")
})

test("downloadFileName retrouve un nom lisible pour les anciens envois", () => {
  const id = "123e4567-e89b-12d3-a456-426614174000"
  assert.equal(downloadFileName({ storage_path: `p/${id}-devis.pdf`, title: "Autre", mime_type: null }), "devis.pdf")
  assert.equal(downloadFileName({ storage_path: `p/${id}--.-`, title: "devis mars.pdf", mime_type: null }), "devis-mars.pdf")
  assert.equal(downloadFileName({ storage_path: `p/${id}--.-`, title: "Devis", mime_type: "application/pdf" }), "Devis.pdf")
})

test("csvCell neutralise les formules et échappe les séparateurs", () => {
  assert.equal(csvCell('=HYPERLINK("http://x")'), `"'=HYPERLINK(""http://x"")"`)
  assert.equal(csvCell("a;b"), '"a;b"')
  assert.equal(csvCell("Maquette"), "Maquette")
})

test("les horodatages s'affichent à l'heure de Paris, quel que soit le fuseau du serveur", () => {
  assert.equal(formatDate("2026-07-14T22:30:00+00:00", "dd/MM HH:mm"), "15/07 00:30")
  assert.equal(formatDate("2026-01-14T10:00:00Z", "HH:mm"), "11:00")
  assert.equal(isoDay("2026-07-14T22:30:00Z"), "2026-07-15")
  assert.equal(formatDate("2026-07-14", "dd/MM/yyyy"), "14/07/2026")
  assert.equal(daysUntil(isoDay()), 0)
})
