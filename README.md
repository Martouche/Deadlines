# Deadlines

Portail client / CRM de suivi de projet (Next.js 16 · Supabase · shadcn/ui).
Documentation complète : [PROJECT_DOCS.md](PROJECT_DOCS.md).

## Démarrage

```bash
cp .env.example .env.local   # puis renseigner les valeurs Supabase
npm install
npx supabase link --project-ref <ref>
npx supabase db push         # applique supabase/migrations
npm run dev
```

Après la première connexion, se promouvoir admin (SQL Editor Supabase) :

```sql
update public.profiles set role = 'admin' where email = 'toi@exemple.fr';
```
