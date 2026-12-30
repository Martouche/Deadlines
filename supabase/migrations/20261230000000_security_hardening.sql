-- =============================================================================
-- Durcissement de la sécurité (audit de décembre 2026).
-- Rejouable sans risque. Les contraintes sont « not valid » : elles s'appliquent aux
-- nouvelles écritures sans rejeter les lignes déjà en base.
-- =============================================================================

-- 1. Brouillons -----------------------------------------------------------------
-- L'interface les cachait aux clients, mais l'API les renvoyait. Toute la RLS côté
-- client (projets, tâches, commentaires, documents, journal, fichiers) passe par ici.
create or replace function public.is_project_member(p_project_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.project_members m
    join public.projects p on p.id = m.project_id
    where m.project_id = p_project_id
      and m.profile_id = (select auth.uid())
      and p.status <> 'draft'
  );
$$;

-- 2. Profils admin ----------------------------------------------------------------
-- Visibles seulement par un membre d'au moins un projet, pas par n'importe quel compte.
create or replace function public.has_any_project()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.project_members where profile_id = (select auth.uid()));
$$;
revoke execute on function public.has_any_project() from anon, public;
grant  execute on function public.has_any_project() to authenticated;

drop policy if exists "profiles: select" on public.profiles;
create policy "profiles: select" on public.profiles
  for select to authenticated
  using (
    id = (select auth.uid())
    or (select public.is_admin())
    or (role = 'admin' and (select public.has_any_project()))
    or public.shares_project_with(id)
  );

-- 3. Commentaires -------------------------------------------------------------------
-- Un client pouvait choisir la date de son commentaire (antidater), et modifier ou
-- supprimer ses messages après avoir perdu l'accès au projet.
revoke insert on public.task_comments from authenticated;
grant  insert (task_id, body) on public.task_comments to authenticated;

drop policy if exists "comments: update own" on public.task_comments;
create policy "comments: update own" on public.task_comments
  for update to authenticated
  using (author_id = (select auth.uid()) and public.has_task_access(task_id))
  with check (author_id = (select auth.uid()) and public.has_task_access(task_id));

drop policy if exists "comments: delete own or admin" on public.task_comments;
create policy "comments: delete own or admin" on public.task_comments
  for delete to authenticated
  using ((select public.is_admin()) or (author_id = (select auth.uid()) and public.has_task_access(task_id)));

alter table public.task_comments drop constraint if exists task_comments_body_size;
alter table public.task_comments add constraint task_comments_body_size
  check (char_length(body) <= 10000) not valid;

-- 4. Logs techniques ------------------------------------------------------------------
-- Tout utilisateur connecté peut y écrire : date non falsifiable, taille bornée.
revoke insert on public.app_logs from authenticated;
grant  insert (level, action, ref, duration_ms, context, error) on public.app_logs to authenticated;

alter table public.app_logs drop constraint if exists app_logs_size;
alter table public.app_logs add constraint app_logs_size check (
  char_length(action) <= 100
  and char_length(ref) <= 20
  and octet_length(context::text) <= 32768
  and (error is null or char_length(error) <= 8000)
) not valid;

-- 5. Profils et documents ---------------------------------------------------------------
alter table public.profiles drop constraint if exists profiles_name_size;
alter table public.profiles add constraint profiles_name_size
  check (full_name is null or char_length(full_name) <= 200) not valid;

-- Le nom vient des métadonnées d'inscription : tronqué, pour ne pas bloquer une invitation.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.profiles (id, email, full_name)
  values (
    new.id,
    new.email,
    left(coalesce(new.raw_user_meta_data ->> 'full_name', split_part(new.email, '@', 1)), 200)
  );
  return new;
end;
$$;

-- Dernier rempart contre un lien « javascript: » : l'application le vérifie déjà.
alter table public.project_documents drop constraint if exists document_url_scheme;
alter table public.project_documents add constraint document_url_scheme
  check (url is null or url ~* '^https?://') not valid;

-- 6. Fichiers ------------------------------------------------------------------------------
-- La lecture exigeait une ligne project_documents : l'admin ne pouvait donc pas supprimer un
-- fichier resté orphelin après un envoi interrompu.
drop policy if exists "project-files: admin read" on storage.objects;
create policy "project-files: admin read" on storage.objects
  for select to authenticated
  using (bucket_id = 'project-files' and (select public.is_admin()));

-- 7. Privilèges superflus --------------------------------------------------------------------
-- Accordés par défaut par Supabase, inutiles ici. TRUNCATE ignore la RLS.
revoke truncate, references, trigger on all tables in schema public from anon, authenticated;
