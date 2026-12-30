// Règles d'accès, vérifiées sur un vrai Postgres en mémoire (PGlite) avec toutes les migrations.
import assert from "node:assert/strict"
import { readdirSync, readFileSync } from "node:fs"
import { before, test } from "node:test"
import { PGlite } from "@electric-sql/pglite"

const MIGRATIONS = new URL("../../supabase/migrations/", import.meta.url)
const ADMIN = "00000000-0000-0000-0000-00000000000a"
const MEMBER = "00000000-0000-0000-0000-0000000000c1"
const STRANGER = "00000000-0000-0000-0000-0000000000c2"
const DENIED = /permission denied|row-level security|non autorisée|introuvable/

const db = new PGlite()
const ids: Record<string, string> = {}

/** Exécute une requête comme le ferait l'API pour cet utilisateur (rôle authenticated + RLS). */
async function as(user: string, sql: string) {
  await db.exec(`set role authenticated; set request.jwt.claim.sub = '${user}'`)
  try {
    return (await db.query<Record<string, unknown>>(sql)).rows
  } finally {
    await db.exec("reset role")
  }
}
const insertId = async (sql: string) => (await as(ADMIN, `${sql} returning id`))[0].id as string

before(async () => {
  // Strict nécessaire de l'environnement Supabase, dont ses privilèges par défaut (très larges).
  await db.exec(`
    create role anon nologin; create role authenticated nologin;
    create role service_role nologin bypassrls; create role supabase_admin nologin;
    create schema auth; create schema storage;
    create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb default '{}');
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    create table storage.buckets (id text primary key, name text, public boolean);
    create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
    alter table storage.objects enable row level security;
    create publication supabase_realtime;
    grant usage on schema auth, storage, public to authenticated, anon;
    grant execute on function auth.uid() to authenticated, anon;
    grant all on storage.objects to authenticated;
    alter default privileges in schema public grant all on tables to anon, authenticated;
    alter default privileges in schema public grant execute on functions to anon, authenticated;
  `)
  for (const file of readdirSync(MIGRATIONS).sort()) await db.exec(readFileSync(new URL(file, MIGRATIONS), "utf8"))
  // La migration de durcissement est annoncée comme rejouable.
  await db.exec(readFileSync(new URL("20261230000000_security_hardening.sql", MIGRATIONS), "utf8"))

  await db.exec(`
    insert into auth.users (id, email) values ('${ADMIN}', 'admin@x.fr'), ('${MEMBER}', 'c1@x.fr'), ('${STRANGER}', 'c2@x.fr');
    update public.profiles set role = 'admin' where id = '${ADMIN}';
  `)
  ids.client = await insertId("insert into clients (name, email, notes) values ('Acme', 'c1@x.fr', 'privé')")
  const project = (title: string, status: string) =>
    insertId(`insert into projects (client_id, title, status) values ('${ids.client}', '${title}', '${status}')`)
  ids.active = await project("Actif", "active")
  ids.draft = await project("Brouillon", "draft")
  ids.other = await project("Autre", "active")
  await as(ADMIN, `insert into project_members (project_id, profile_id) values ('${ids.active}', '${MEMBER}'), ('${ids.draft}', '${MEMBER}')`)
  const task = (project: string, title: string, status: string) =>
    insertId(`insert into tasks (project_id, title, status) values ('${project}', '${title}', '${status}')`)
  ids.review = await task(ids.active, "À valider", "review")
  ids.draftTask = await task(ids.draft, "Secrète", "review")
  ids.otherTask = await task(ids.other, "Ailleurs", "review")
  for (const [name, visible, project] of [["public.pdf", true, ids.active], ["prive.pdf", false, ids.active], ["brouillon.pdf", true, ids.draft]] as const) {
    await as(ADMIN, `insert into project_documents (project_id, title, storage_path, visible_to_client) values ('${project}', '${name}', '${project}/${name}', ${visible})`)
    await db.exec(`insert into storage.objects (bucket_id, name) values ('project-files', '${project}/${name}')`)
  }
  await db.exec(`insert into storage.objects (bucket_id, name) values ('project-files', '${ids.active}/orphelin.pdf')`)
  await as(ADMIN, `insert into time_entries (project_id, ended_at) values ('${ids.active}', now() + interval '1 hour')`)
})

test("un client ne lit que ses projets, hors brouillons", async () => {
  assert.deepEqual((await as(MEMBER, "select title from projects")).map((r) => r.title), ["Actif"])
  assert.deepEqual((await as(MEMBER, "select title from project_overview")).map((r) => r.title), ["Actif"])
  assert.deepEqual((await as(MEMBER, "select title from tasks")).map((r) => r.title), ["À valider"])
  assert.equal((await as(MEMBER, `select * from activity_logs where project_id = '${ids.draft}'`)).length, 0)
})

test("un compte sans projet ne voit rien, pas même l'e-mail de l'admin", async () => {
  for (const table of ["projects", "tasks", "project_documents", "activity_logs", "clients", "storage.objects"])
    assert.equal((await as(STRANGER, `select * from ${table}`)).length, 0, table)
  assert.deepEqual((await as(STRANGER, "select email from profiles")).map((r) => r.email), ["c2@x.fr"])
})

test("données réservées à l'admin", async () => {
  for (const table of ["clients", "time_entries", "app_logs", "project_time_summary"])
    assert.equal((await as(MEMBER, `select * from ${table}`)).length, 0, table)
  assert.equal((await as(ADMIN, "select * from time_entries")).length, 1)
  assert.equal((await as(MEMBER, "select * from profiles where role = 'admin'")).length, 1)
})

test("un client ne modifie ni la structure, ni son rôle", async () => {
  assert.equal((await as(MEMBER, "update tasks set title = 'x' returning id")).length, 0)
  assert.equal((await as(MEMBER, "delete from projects returning id")).length, 0)
  await assert.rejects(as(MEMBER, `insert into tasks (project_id, title) values ('${ids.active}', 'x')`), DENIED)
  await assert.rejects(as(MEMBER, `insert into project_members (project_id, profile_id) values ('${ids.other}', '${MEMBER}')`), DENIED)
  await assert.rejects(as(MEMBER, `update profiles set role = 'admin' where id = '${MEMBER}'`), DENIED)
  await assert.rejects(as(MEMBER, `insert into activity_logs (project_id, action) values ('${ids.active}', 'faux')`), DENIED)
  await assert.rejects(as(MEMBER, "truncate tasks cascade"), DENIED)
})

test("commentaires : accès au projet, auteur et date non falsifiables, taille bornée", async () => {
  await as(MEMBER, `insert into task_comments (task_id, body) values ('${ids.review}', 'Bonjour')`)
  assert.equal((await as(MEMBER, "select author_id from task_comments"))[0].author_id, MEMBER)
  for (const id of [ids.draftTask, ids.otherTask])
    await assert.rejects(as(MEMBER, `insert into task_comments (task_id, body) values ('${id}', 'x')`), DENIED)
  await assert.rejects(as(MEMBER, `insert into task_comments (task_id, body, created_at) values ('${ids.review}', 'x', '2020-01-01')`), DENIED)
  await assert.rejects(as(MEMBER, `insert into task_comments (task_id, body, author_id) values ('${ids.review}', 'x', '${ADMIN}')`), DENIED)
  await assert.rejects(as(MEMBER, `insert into task_comments (task_id, body) values ('${ids.review}', repeat('x', 10001))`), /task_comments_body_size/)
})

test("validation : seulement en révision, par un membre", async () => {
  await assert.rejects(as(STRANGER, `select validate_task('${ids.review}')`), DENIED)
  await assert.rejects(as(MEMBER, `select validate_task('${ids.draftTask}')`), DENIED)
  await assert.rejects(as(ADMIN, `select validate_task('${ids.review}')`), DENIED)
  await as(MEMBER, `select validate_task('${ids.review}')`)
  assert.equal((await as(ADMIN, `select client_validated_by from tasks where id = '${ids.review}'`))[0].client_validated_by, MEMBER)
  await as(ADMIN, `update tasks set status = 'in_progress' where id = '${ids.review}'`)
  assert.equal((await as(ADMIN, `select client_validated_at from tasks where id = '${ids.review}'`))[0].client_validated_at, null)
})

test("fichiers : un client ne lit que les documents visibles ; l'admin voit aussi les orphelins", async () => {
  const names = async (user: string) => (await as(user, "select name from storage.objects")).map((r) => String(r.name).split("/")[1]).sort()
  assert.deepEqual(await names(MEMBER), ["public.pdf"])
  assert.deepEqual(await names(ADMIN), ["brouillon.pdf", "orphelin.pdf", "prive.pdf", "public.pdf"])
  assert.equal((await as(MEMBER, "delete from storage.objects returning id")).length, 0)
})

test("lien de document : http(s) uniquement", async () => {
  await assert.rejects(as(ADMIN, `insert into project_documents (project_id, title, url) values ('${ids.active}', 'x', 'javascript:alert(1)')`), /document_url_scheme/)
  await as(ADMIN, `insert into project_documents (project_id, title, url) values ('${ids.active}', 'x', 'https://figma.com/a')`)
})

test("logs : écriture pour soi, sans date choisie, lecture admin", async () => {
  await as(MEMBER, "insert into app_logs (level, action, ref) values ('info', 'x', 'r1')")
  assert.equal((await as(ADMIN, "select user_id from app_logs"))[0].user_id, MEMBER)
  await assert.rejects(as(MEMBER, "insert into app_logs (level, action, ref, created_at) values ('info', 'x', 'r', '2020-01-01')"), DENIED)
  await assert.rejects(as(MEMBER, "insert into app_logs (level, action, ref, error) values ('info', 'x', 'r', repeat('x', 9000))"), /app_logs_size/)
})

test("suivi de lecture : ses propres tâches seulement", async () => {
  const read = (task: string) => `insert into task_reads (task_id, last_read_at) values ('${task}', now()) on conflict (user_id, task_id) do update set last_read_at = excluded.last_read_at`
  await as(MEMBER, read(ids.review))
  await as(MEMBER, read(ids.review))
  await assert.rejects(as(MEMBER, read(ids.otherTask)), DENIED)
  assert.equal((await as(ADMIN, "select * from task_reads")).length, 0)
})

// En dernier : retire l'accès du client.
test("après retrait du projet, un client perd aussi la main sur ses anciens messages", async () => {
  await as(ADMIN, `delete from project_members where profile_id = '${MEMBER}'`)
  assert.equal((await as(MEMBER, "update task_comments set body = 'effacé' returning id")).length, 0)
  assert.equal((await as(MEMBER, "delete from task_comments returning id")).length, 0)
  assert.equal((await as(ADMIN, "select * from task_comments")).length, 1)
})
