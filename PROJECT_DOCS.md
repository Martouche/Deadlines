# PROJECT_DOCS — Portail client « Deadlines »

Document de référence du projet, à lire en premier. Dernière mise à jour : 30 décembre 2026.

## 1. Vue d'ensemble

Portail client et CRM pour un freelance, en ligne sur `https://app.martinvantalon.com`.

- **L'admin** gère clients, projets, tâches, documents, temps passé et logs.
- **Un client** ne voit que les projets qu'on lui a attribués, en lecture seule. Il peut commenter, télécharger les documents visibles et valider une étape « En révision ».

| Domaine | Choix |
|---|---|
| Framework | Next.js 16.5 (App Router, Turbopack), React 19, TypeScript strict |
| Interface | Tailwind CSS 4, shadcn/ui sur **Base UI** (`render`, pas `asChild`), Lucide, motion, @hello-pangea/dnd |
| Données | Supabase : Postgres + RLS, Auth, Storage, Realtime |
| E-mails | nodemailer, boîte OVH en SMTP |
| Hébergement | Vercel ; un push sur `main` déploie en production |

Prérequis : Node ≥ 22.18 (les tests exécutent TypeScript directement), un projet Supabase.

## 2. Arborescence annotée

```
proxy.ts                     Ancien « middleware » : rafraîchit la session, renvoie vers /login
next.config.ts               En-têtes de sécurité, optimiseur d'images désactivé
app/
  layout.tsx                 Racine : polices, thème (cookie), toasts
  globals.css                Jetons de couleur clair/sombre, règles de focus
  error.tsx                  Erreurs des layouts
  (auth)/login/              Page et actions de connexion (lien magique, mot de passe)
  api/keep-alive/route.ts    Appel quotidien (Cron, vercel.json) contre la mise en pause de Supabase
  auth/confirm/route.ts      Arrivée des liens e-mail → ouverture de session
  auth/expired/route.ts      Nettoie une session révoquée (évite une boucle /login ↔ /)
  (portal)/                  Espace connecté (requireUser dans le layout)
    page.tsx                 Aiguillage : admin → /admin, client → /projects
    template.tsx, loading.tsx, error.tsx   Transition, squelettes, écran d'erreur
    admin/                   Tableau de bord, clients, logs (requireAdmin dans le layout)
    projects/                Liste, création, et [projectId]/ : tâches, documents, journal,
                             temps (+ export CSV), paramètres
    echeances/  recherche/  compte/mot-de-passe/
components/
  app/                       Briques communes : useAction, confirmation, erreurs, navigation, thème
  auth/ clients/ documents/ logs/ project/ tasks/ time/     Un dossier par domaine
  ui/                        Composants shadcn (générés)
lib/
  actions/                   Server Actions, un fichier par domaine
  actions/run.ts             runAction, check, checkRows, ActionError : socle de toutes les actions
  actions/form.ts            Lecture des FormData
  supabase/                  Clients : server (session), client (navigateur), proxy, admin (service role)
  auth.ts                    getProfile, requireUser, requireAdmin, assertAdmin
  data.ts                    read (erreur explicite), readAll (pagination au-delà de 1000 lignes)
  logger.ts, redact.ts       Logs structurés, masquage des données sensibles
  mail.ts, notify.ts         Envoi SMTP, e-mails de notification
  safe-redirect.ts           Filtre anti-redirection ouverte
  format.ts                  Dates (fuseau Europe/Paris), montants, durées
  files.ts, csv.ts           Noms de fichiers, cellules CSV
  constants.ts, types.ts     Libellés français, types (écrits à la main, miroir du SQL)
  project-views.ts, task-groups.ts, unread.ts, activity.ts, projects.ts, theme.ts, motion-tokens.ts
supabase/migrations/         Schéma, RLS, triggers — à appliquer dans l'ordre des noms
tests/unit/                  Fonctions sensibles (redirection, masquage, CSV, fichiers, dates)
tests/db/                    Règles d'accès sur un Postgres en mémoire
docs/ARCHITECTURE.md         Document d'origine (conception, guide initial), conservé pour l'historique
```

## 3. Architecture et flux de données

**Lecture.** Navigateur → `proxy.ts` (session) → Server Component → `requireUser()` / `getProject()` → `read()` avec la session de l'utilisateur → Postgres filtre par RLS.

**Écriture.** Composant client → `useAction()` / `useFormAction()` → Server Action → `runAction()` (log, durée, référence) → `assertAdmin()` si besoin → Supabase → `check()` / `checkRows()` → `refresh()`. Toute erreur revient en `{ error }` avec une référence.

**Fichiers.** Envoi direct du navigateur vers le bucket privé `project-files`, puis `registerUpload` crée la ligne. Téléchargement par URL signée d'une minute.

**Temps réel.** `realtime-refresh.tsx` écoute `tasks` et `task_comments`, puis rafraîchit la page.

**Automatismes SQL.** Des triggers créent les profils, alimentent `activity_logs`, protègent le rôle et annulent une validation si la tâche repart en développement.

| Table | Admin | Client |
|---|---|---|
| `clients`, `time_entries`, `app_logs` (lecture) | tout | rien |
| `projects`, `tasks`, étiquettes, sous-tâches | tout | lecture de ses projets, hors brouillons |
| `task_comments` | tout | lire, écrire, modifier et supprimer les siens |
| `project_documents`, fichiers | tout | lecture si `visible_to_client` |
| `activity_logs` | lecture | lecture, hors événements privés |
| `profiles` | tout | soi-même, l'admin, les membres de ses projets |
| `task_reads` | les siennes | les siennes |

## 4. Installation et commandes

```bash
cp .env.example .env.local   # renseigner les valeurs
npm install
npm run dev
```

| Commande | Effet |
|---|---|
| `npm run dev` / `npm run build` / `npm start` | Développement / build / serveur de production |
| `npm test` | Tests unitaires et règles d'accès (aucune base requise) |
| `npm run typecheck` / `npm run lint` | Types / ESLint |

**Variables** (détail dans `.env.example`) : `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_SITE_URL` (obligatoires, figées au build), `SUPABASE_SERVICE_ROLE_KEY` (invitations), `SMTP_*` et `NOTIFY_FROM` (e-mails), `CRON_SECRET` et `ALERT_EMAIL` (alerte base injoignable).

**Base** : exécuter les fichiers de `supabase/migrations/` dans l'ordre, dans le SQL Editor. Puis, une fois son compte créé : `update public.profiles set role = 'admin' where email = '…';`

**Réglages Supabase** : inscriptions publiques désactivées, Site URL et Redirect URLs renseignées, modèles d'e-mail pointant sur `/auth/confirm?token_hash=…&type=…`.

**Déploiement** : push sur `main`. Lancer d'abord `npm test && npm run lint && npm run build`.

**Maintien en éveil** : `vercel.json` appelle `/api/keep-alive` chaque jour vers 6 h UTC. Suivi dans Vercel → Settings → Cron Jobs ; un échec répond 503 et envoie un e-mail à `ALERT_EMAIL` (à défaut `SMTP_USER`), à condition que `CRON_SECRET` soit défini. L'appel réduit le risque de mise en pause sans le supprimer.

## 5. Conventions et points de vigilance

- **La RLS est la vraie barrière.** Les contrôles côté application servent aux messages et à l'affichage. Toute nouvelle table a besoin de `enable row level security`, de politiques et d'un test dans `tests/db/`.
- **`is_project_member()` porte tout l'accès client**, brouillons compris. La modifier touche projets, tâches, commentaires, documents, journal et fichiers.
- **Clé `service_role`** : seulement dans `lib/supabase/admin.ts`, seulement pour les invitations.
- **Server Actions** : publiques par nature, leurs types ne protègent de rien. Toujours `runAction` + `assertAdmin`, et ne retenir que les colonnes attendues (voir `taskFields`).
- **Un UPDATE bloqué par la RLS ne lève pas d'erreur** : ajouter `.select("id")` et `checkRows()`.
- **Au-delà de 1000 lignes l'API tronque sans prévenir** : utiliser `readAll()`.
- **Logs** : `redactContext` masque selon le nom du champ. Un nouveau champ sensible doit y correspondre.
- **Redirections** : toute destination venant de l'extérieur passe par `safeNextPath()`.
- **Dates** : passer par `lib/format.ts`. Le serveur est en UTC.
- **Formulaires avec `<select>` non contrôlé** : mettre `key={updated_at}`, sinon React réaffiche l'ancienne valeur après envoi.
- **Animations** : tokens de `lib/motion-tokens.ts`, `initial` identique au rendu serveur.
- **Migrations** : ne jamais modifier un fichier déjà appliqué, en créer un nouveau.
- **Style** : pas de point-virgule, guillemets doubles, commentaires et textes en français.

## 6. Journal des modifications et roadmap

### 30 décembre 2026 — audit sécurité et qualité

**Critique**
- Dépendances : 27 vulnérabilités connues → 0 (Next.js 16.3.6 → 16.5.3, nodemailer 10.6). `shadcn` passe en dépendance de développement, `next-themes` est retiré.
- Redirection ouverte à la connexion (`/<tabulation>/site-pirate`) — `lib/safe-redirect.ts`.
- Projets « Brouillon » lisibles par le client via l'API — migration `20261230000000`.

**Majeur**
- Commentaires antidatables, et modifiables après retrait du projet ; logs falsifiables et sans limite de taille — même migration.
- Notes privées, téléphones et liens d'accès recopiés dans les logs — `lib/redact.ts`.
- Boucle de redirection sur session révoquée ; jeton rafraîchi perdu lors d'une redirection — `app/auth/expired`, `lib/supabase/proxy.ts`.
- Fichiers déposés enregistrés et téléchargés sous le nom « -.- » — `lib/files.ts` (corrige aussi les anciens).
- Heures affichées en UTC — `lib/format.ts`.
- Temps passé et export CSV tronqués à 1000 lignes — `readAll()`.
- Un échec de notification faisait croire que l'action avait échoué ; erreurs de destinataires ignorées ; pas de délai maximal SMTP — `lib/notify.ts`.
- Fichiers orphelins impossibles à supprimer ; duplication de projet pouvant rester à moitié faite.
- Compte existant ré-invité : détaché de son client d'origine sans avertissement.

**Mineur**
- En-têtes de sécurité, optimiseur d'images fermé, formules neutralisées dans le CSV, énumération de comptes par le lien magique, colonnes de tâche filtrées, étiquettes mises à jour sans tout effacer.
- Lien d'e-mail : `?task=…` conservé après connexion.
- Première suite de tests (18).

### Roadmap

- [ ] CSP complète avec nonce (`script-src`), dans `proxy.ts`
- [ ] Intégration continue : tests, lint et build avant chaque déploiement
- [ ] Types générés depuis Supabase à la place de `lib/types.ts`
- [ ] Purge automatique des logs de plus de 30 jours (pg_cron)
- [ ] Double authentification pour le compte admin
- [ ] Duplication de projet dans une fonction SQL transactionnelle
- [ ] Kanban : renuméroter les positions si l'écart entre deux cartes devient trop petit
