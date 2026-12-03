# Neon commands — cheat sheet

Branches: `production` (real user data, Vercel prod uses this) · `dev` (schema-only, local development).
Env files: `.env.local` → dev · `.env.prod` → production. Both are gitignored.

> ⚠️ **Rule eka:** `neon` commands default widihata run wenne `.neon` eke thiyena branch eke, ehema nathnam production eke. `neon psql` branch ekak nathuwa run kaloth, eka yanne **production** ekata (dev ekata nemei). Ehema nisa hama welema `dev` hari `production` hari type karanna.

---

## 1. Dan mona branch ekeda?

```bash
cat .neon                     # "branch": "dev" kiyala thiyenna one
neon branches list            # okkoma branches
grep NEON_BRANCH= .env.local  # app eka connect wenne mona branch ekatada
```

## 2. Database eka balanna / query karanna

```bash
neon psql dev                          # dev database eke psql
neon psql production                   # production (balala karanna!)
neon psql dev -- -c "\dt"              # tables list eka
neon psql dev -- -c "select count(*) from tenants"
```

## 3. Aluth migration ekak add karanna *(Day 2 idan)*

`db/migrate.mjs` eka `db/migrations/` eke run nokarapu files, number piliwelata, ekin eka transaction ekaka run karanawa (`schema_migrations` table eke record wenawa).

```bash
# 1. aluth file ekak hadanna (number eka ilaga eka)
touch db/migrations/003_add_closures.sql
# 2. SQL eka liyanna, ita passe dev eke run karanna
npm run db:migrate
# 3. tenant isolation check eka (data ithuru karanne nehe)
npm run db:check
```

Aluth table ekak hadanawa nam: `grant ... to app_user` + `enable row level security` + policies ekama migration eke danna. Nathnam `/app` eken "permission denied" enawa.

## 4. Dev saha prod schema wenas monawada?

```bash
neon diff production       # dev (+++) vs production (---)
```

Prod ekata yawanna kalin meka balanna. Oyage migration eke wenas witharak pennanna one.

## 5. Final migration eka prod ekata

```bash
neon diff production                                          # 1. wenas check karanna
neon snapshots create --branch production --name pre-003     # 2. backup eka
npm run db:migrate:prod                                       # 3. prod eke run karanna
neon diff production                                          # 4. diff eka dan empty wenna one
```

Ita passe code eka `main` ekata push karanna, Vercel deploy eka ethakota wenawa.

Piliwela wadagath: **migration eka mulinma, code eka deweniyata.** Aluth code eka parana schema ekak ekka run unoth app eka break wenawa.

## 6. Prod eke migration eka awul unoth

```bash
neon snapshots list                                   # snapshot eke id eka ganna
neon snapshots restore <id>                           # snapshot ekata restore
# nathnam welawakata (restore window eka athule):
neon branches restore production ^self@2026-12-03T10:00:00Z
```

Restore kaloth eke welawen passe wela thiyena **okkoma** prod data nathi wenawa. Eka antimata witharai.

## 7. Branch maru karanna (local app eka)

```bash
neon checkout dev          # .env.local → dev
```

**`neon checkout production` karanna epa.** Eka `.env.local` eke Neon vars production ewata maru karanawa, ethakota `npm run dev` production ekata liyanawa. Prod ekata one nam `--branch production` danna, nathnam `node --env-file=.env.prod …`.

## 8. Dev branch eka awul unoth, aluthen hadanna

Schema-only branch ekak `reset` karanna bha, ehema nisa delete karala aluthen hadanna:

```bash
neon branches delete dev
# Console eke: Create branch → name "dev" → "Branch schema only"
neon checkout dev
neon deploy                # Neon Auth + uploads bucket
echo "NEON_AUTH_COOKIE_SECRET=$(openssl rand -base64 32)" >> .env.local
```

## 9. Env vars refresh karanna

```bash
neon env pull              # .env.local eke Neon vars witharai update wenne
```

## 10. Branch expiry (dawas 7 rule eka)

`neon.ts` eke policy eka:

- `production`, `dev`, `staging` kawadawath expire wenne nehe.
- Anith hama aluth branch ekakma dawas 7kin auto-delete wenawa.

```ts
branch: (branch) => {
  if (branch.isDefault || ["dev", "staging"].includes(branch.name)) return {};
  if (!branch.exists) return { ttl: "7d" };
  return {};
},
```

Thawa branch ekak sadahatama thiyaganna one nam, eke nama `["dev", "staging"]` list ekata add karanna.

Danaganna one dewal:

- **Me rule eka wada karanne `neon` CLI eken hadana branches walata witharai** (`neon checkout <name>` wage). Console eken branch ekak hadaddi `neon.ts` eka run wenne nehe. Ethakota form eke expiration option eka oyama balanna one.
- **Staging hadaddi `neon checkout staging` use karanna epa.** Eka `.env.local` eka staging ekata maru karanawa. Me command eka use karanna:

  ```bash
  neon branches create --name staging --parent production
  ```

  Eken production data copy wenawa. Schema witharak one nam Console eke "Branch schema only" ganna.

- **Branch ekakata waradilawa expiry ekak watunoth**, eka ain karanna:

  ```bash
  neon branches set-expiration staging    # --expires-at nathuwa run kaloth expiry eka ain wenawa
  ```

- **Branch ekaka expiry eka check karanna:**

  ```bash
  neon branches get staging --output json | grep expires_at    # mukuth pennanne nethnam expiry nehe
  ```

- **Policy eka branch ekakata match da kiyala check karanna:**

  ```bash
  neon config plan --branch staging    # "No changes" kiyala enna one
  ```
