# Money Manager

Private, multilingual, offline-first personal and household income/expense manager built with Next.js App Router, Supabase PostgreSQL with Row Level Security (RLS), and client-side IndexedDB sync.

All monetary values are stored and calculated in integer **minor units** (paise/cents) without floating-point arithmetic. There are no AI assistants, ad trackers, or external AI APIs in this application.

## Key Capabilities

- **Fast Capture & Offline Sync**: Smart Bar parsing, calculator keypad, Web Speech voice entry (on supported browsers with review-before-save), receipts (`receipts` private bucket), Dexie IndexedDB queue with duplicate protection, and a caching Service Worker (`public/sw.js`).
- **SQL-Aggregated Dashboard & Analytics**: Day / Week / Month period views, Need vs Want breakdown, 6-month trends, savings rate, reports studio (`/reports`), spending heatmap (`/calendar`), CSV/XLSX/Telegram/UPI imports with 24-hour undo, and Excel + Unicode PDF exports supporting INR (`₹`), USD (`$`), GBP (`£`), English, Tamil (`ta`), and Hindi (`hi`).
- **Decision Tools**: Category and overall monthly budgets (`80%` / `100%` alerts), savings goals & emergency fund runway meter, month-end forecast & safe-to-spend estimates, loans & dues tracking, and rule-based plain-language spending insights + unusual-spending alerts.
- **Safety, Household & Account Management**: Optional PIN + WebAuthn App Lock (`/security`), JSON/Excel manual & weekly private cloud backups, household mode with private-entry isolation & shared activity log (`/household`), profile & avatar management, 7-day grace-period account deletion (`/account`), owner aggregate-only metrics (`/admin`), and Web Push / optional Telegram reminders.
- **Documentation & Legal Pages Inside App**: User Guide (`/help`), Privacy Policy (`/privacy`), Terms of Service (`/terms`), and PWA Install Guide (`/install`).

## Tech Stack

| Layer                | Technology                                                                                                                         |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Framework            | Next.js 16.5 (App Router), React 19.3, TypeScript 5.8                                                                              |
| Styling & Theme      | Tailwind CSS v4, CSS variables (Green & Gold palettes, Light & Dark, `Normal` / `Large` / `Extra large` scaling)                   |
| Database & Auth      | Supabase Auth + PostgreSQL with Row Level Security (`@supabase/supabase-js`, `@supabase/ssr`)                                      |
| Offline Storage      | Dexie (IndexedDB) + custom Service Worker (`public/sw.js`)                                                                         |
| Charts & Reports     | Recharts (lazy-loaded client bundles), ExcelJS (`.xlsx`), jsPDF + `jspdf-autotable` (bundled Noto Sans / Tamil / Devanagari fonts) |
| Notifications        | Web Push (`web-push` VAPID), optional Resend email, optional Telegram Bot webhook                                                  |
| Validation & Testing | Zod v4, Vitest, `@electric-sql/pglite` (live SQL/RLS tests), Playwright (E2E)                                                      |

---

## Local Setup (Step by Step)

### 1. Prerequisites

- Node.js 20 LTS or newer and `npm`
- A Supabase project (or local Supabase CLI / Docker Postgres)
- Chrome/Chromium (only needed for Playwright E2E and mobile Lighthouse checks)

### 2. Install Dependencies

```bash
npm install
```

### 3. Configure Environment Variables

Copy `.env.example` to `.env.local`:

```bash
cp .env.example .env.local
```

Populate `.env.local` using the Environment Variables table below (never commit `.env.local` or paste secrets into code/chat).

To generate Web Push VAPID keys locally:

```bash
npx web-push generate-vapid-keys
```

Set `NEXT_PUBLIC_VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` with the generated values.

### 4. Run Database Migrations in Order

Apply every SQL file in `supabase/migrations/` strictly in numeric order (`0001` through `0015`) via the Supabase Dashboard **SQL Editor** or `supabase db push`:

| Order | Migration File                                            | Purpose                                                                                                                                                                                                                                                      |
| ----- | --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1     | `supabase/migrations/0001_initial_schema.sql`             | Core tables (`profiles`, `user_settings`, `user_consents`, `households`, `household_members`, `household_invitations`, `categories`, `transactions`, `budgets`, `savings_goals`, `recurring_rules`, `daily_logs`, `attachments`), triggers, and baseline RLS |
| 2     | `supabase/migrations/0002_storage_policies.sql`           | Baseline private storage policies                                                                                                                                                                                                                            |
| 3     | `supabase/migrations/0003_phase1_core_logging.sql`        | Phase 1 transactions, shortcuts, recurring additions, constraints, and indexes                                                                                                                                                                               |
| 4     | `supabase/migrations/0004_settings_palette.sql`           | `palette` (`'green'` / `'gold'`) column + constraint on `user_settings`                                                                                                                                                                                      |
| 5     | `supabase/migrations/0005_phase2_pwa_reminders.sql`       | `push_subscriptions`, `notifications`, `reminder_log`, reminder preferences, Telegram link state, RLS                                                                                                                                                        |
| 6     | `supabase/migrations/0006_phase3_dashboard_analytics.sql` | SQL views/functions (`vw_daily_summary`, `vw_weekly_summary`, `vw_monthly_summary`, `vw_category_monthly`, `fn_*`) & `(user_id, tx_date)` indexes                                                                                                            |
| 7     | `supabase/migrations/0007_phase4_decision_tools.sql`      | Loans, loan rate history, bills/dues, planned expenses, budget/goal updates, due reminder preferences & logs                                                                                                                                                 |
| 8     | `supabase/migrations/0008_phase5_convenience.sql`         | Receipt metadata, `import_batches`, merchant category memory, private `receipts` bucket & storage RLS                                                                                                                                                        |
| 9     | `supabase/migrations/0009_phase6_safety_sharing.sql`      | `app_lock_credentials`, `user_backups`, `household_activity`, household co-member profile view, private `backups` bucket                                                                                                                                     |
| 10    | `supabase/migrations/0010_phase7_unusual_alerts.sql`      | `unusual_alerts`, `unusual_alert_feedback`, alert sensitivity & push settings                                                                                                                                                                                |
| 11    | `supabase/migrations/0011_phase8_reports_calendar.sql`    | `report_summary` RPC, `saved_report_views`, `report_share_links`, monthly PDF dispatch logs, report preferences                                                                                                                                              |
| 12    | `supabase/migrations/0012_phase10_account_management.sql` | `plan` flag, `deletion_requests`/grace window, `last_active_date`, owner count-only RPCs, private `avatars` bucket                                                                                                                                           |
| 13    | `supabase/migrations/0013_phase9a_hardening.sql`          | Security hardening constraints, RLS refinements, and rate/policy checks                                                                                                                                                                                      |
| 14    | `supabase/migrations/0014_phase9b_indexes.sql`            | Composite query speed indexes (`idx_transactions_user_updated_at`, `idx_household_invitations_hh_status`, `idx_notifications_user_unread_created`)                                                                                                           |
| 15    | `supabase/migrations/0015_email_otp_verifications.sql`    | Service-role-only `email_otp_verifications` table storing HMAC-SHA256 6-digit email OTP hashes, expiry, cooldown & attempt counts with strict RLS                                                                                                            |

Verify in Supabase Storage that private buckets `receipts`, `backups`, and `avatars` exist with `Public = false`.

### 5. Run the Development Server

```bash
npm run dev
```

Open `http://localhost:3000`. Note: testing Web Push, camera receipts, or WebAuthn biometrics on a phone requires HTTPS (either deploy to Vercel Preview/Production or tunnel via HTTPS).

---

## Environment Variables Reference

All server-only variables are read only in Server Components, Server Actions, or Route Handlers. Only `NEXT_PUBLIC_*` variables are exposed to browser code.

| Name                            | Scope       | Required    | Where Used                                                               | Purpose                                                                         |
| ------------------------------- | ----------- | ----------- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------- |
| `NEXT_PUBLIC_SUPABASE_URL`      | Public      | Yes         | Client + Server (`src/lib/env.ts`)                                       | Supabase project HTTPS URL                                                      |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Public      | Yes         | Client + Server (`src/lib/env.ts`)                                       | Supabase public anonymous/publishable key (enforced by RLS)                     |
| `NEXT_PUBLIC_APP_URL`           | Public      | Recommended | Auth callbacks, emails, manifests, report links                          | Canonical base URL (for example `https://your-app.vercel.app`)                  |
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY`  | Public      | Optional    | Browser PushManager + Web Push                                           | Public VAPID key for browser push subscriptions                                 |
| `VAPID_PUBLIC_KEY`              | Server-only | Optional    | `src/lib/push/vapid.ts`                                                  | Server fallback public VAPID key if `NEXT_PUBLIC_VAPID_PUBLIC_KEY` is unset     |
| `VAPID_PRIVATE_KEY`             | Server-only | Optional    | `src/lib/push/vapid.ts`                                                  | Private VAPID key used to sign Web Push requests                                |
| `VAPID_SUBJECT`                 | Server-only | Optional    | `src/lib/push/vapid.ts`                                                  | Contact `mailto:` URI for Web Push push-service identification                  |
| `SUPABASE_SERVICE_ROLE_KEY`     | Server-only | Yes (prod)  | Cron jobs, account deletion, owner aggregate metrics, email checks       | Privileged server client key (never expose to client)                           |
| `CRON_SECRET`                   | Server-only | Yes (prod)  | All `/api/cron/*` routes (`Authorization: Bearer <CRON_SECRET>`)         | Constant-time shared secret authenticating external cron requests               |
| `OWNER_EMAIL`                   | Server-only | Optional    | `src/lib/admin/owner.ts` (`/admin`)                                      | Exact email address permitted to view aggregate `/admin` owner metrics          |
| `APP_LOCK_COOKIE_SECRET`        | Server-only | Optional    | `src/lib/security/pin.ts`                                                | Dedicated HMAC secret for signed App Lock / re-auth cookies                     |
| `REPORT_SHARE_SECRET`           | Server-only | Optional    | Report share-link signing & verification                                 | Dedicated HMAC secret for 24-hour expiring report share links                   |
| `RESEND_API_KEY`                | Server-only | Optional    | Email OTP (`/api/auth/send-otp`), monthly email reports, account notices | API key for transactional & OTP emails via Resend                               |
| `EMAIL_FROM`                    | Server-only | Optional    | `src/lib/auth/otp-service.ts`                                            | Verified sender address for OTP emails (defaults to `RESEND_FROM_EMAIL` / SMTP) |
| `RESEND_FROM_EMAIL`             | Server-only | Optional    | Resend mail sender                                                       | Verified sender address (for example `Money Manager <reports@yourdomain.com>`)  |
| `SMTP_HOST` / `SMTP_PORT`       | Server-only | Optional    | `src/lib/auth/otp-service.ts` (Nodemailer fallback)                      | SMTP server host & port (e.g. `smtp.gmail.com` / `465`) when using Gmail SMTP   |
| `SMTP_USER` / `SMTP_PASS`       | Server-only | Optional    | `src/lib/auth/otp-service.ts` (Nodemailer fallback)                      | SMTP username and Gmail App Password for zero-domain email OTP delivery         |
| `OTP_HMAC_SECRET`               | Server-only | Optional    | `src/lib/auth/otp-service.ts`                                            | Dedicated HMAC-SHA256 key for Email OTP digests (falls back to service role)    |
| `ENABLE_TELEGRAM_REMINDERS`     | Server-only | Optional    | Reminder dispatcher + `/settings` Telegram link API (`true` / `false`)   | Feature flag enabling optional Telegram reminder linking                        |
| `TELEGRAM_BOT_TOKEN`            | Server-only | Optional    | Telegram Bot API calls (when enabled)                                    | Secret bot token from BotFather                                                 |
| `TELEGRAM_BOT_USERNAME`         | Server-only | Optional    | Telegram link prompt (`@username`)                                       | Public Telegram bot handle shown when linking                                   |
| `TELEGRAM_WEBHOOK_SECRET`       | Server-only | Optional    | `/api/telegram/webhook`                                                  | Header verification secret for incoming Telegram updates                        |
| `SUPABASE_DB_URL`               | Test-only   | Optional    | Live PostgreSQL integration check (PGlite runs locally without it)       | Direct PostgreSQL connection string for external DB test runs                   |

---

## Test & Verification Commands

| Command                | Description                                                                     |
| ---------------------- | ------------------------------------------------------------------------------- |
| `npm run format:check` | Check code formatting with Prettier (`npm run format` fixes formatting)         |
| `npm run typecheck`    | Run strict TypeScript check (`tsc --noEmit`)                                    |
| `npm run lint`         | Run ESLint across the codebase                                                  |
| `npm test`             | Run all Vitest unit suites and real PostgreSQL RLS isolation tests (via PGlite) |
| `npm run build`        | Build production Next.js bundle                                                 |
| `npm run test:e2e`     | Run Playwright end-to-end tests across mobile (`360px`) & desktop viewports     |

---

## Deploying to Vercel & External Cron Jobs

1. Push the repository to a private Git repository (do **not** commit `.env.local`).
2. Import the project into Vercel and add all required **Production** environment variables (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_APP_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `CRON_SECRET`, `OWNER_EMAIL`, VAPID keys, Resend keys, etc.).
3. In **Supabase Dashboard -> Authentication -> URL Configuration**, set **Site URL** to your production domain and add allowed Redirect URLs (`/auth/callback`, `/reset-password`, `/account`).
4. **No `crons` in `vercel.json`**: Vercel's Hobby plan limits native cron schedules to once per day, so `vercel.json` omits `crons` intentionally. Configure an external scheduler such as **[cron-job.org](https://cron-job.org)** to trigger every route below (all routes accept `GET` or `POST`, verify `Authorization: Bearer <CRON_SECRET>` using constant-time comparison, are idempotent, and complete within 25 seconds per call):

| Cron Endpoint                 | Frequency                 | Suggested Cron Expression | Header                                |
| ----------------------------- | ------------------------- | ------------------------- | ------------------------------------- |
| `/api/cron/reminders`         | Every 15 minutes          | `*/15 * * * *`            | `Authorization: Bearer <CRON_SECRET>` |
| `/api/cron/recurring`         | Hourly (top of hour)      | `0 * * * *`               | `Authorization: Bearer <CRON_SECRET>` |
| `/api/cron/due-reminders`     | Hourly (10 min past)      | `10 * * * *`              | `Authorization: Bearer <CRON_SECRET>` |
| `/api/cron/monthly-report`    | Hourly (15 min past)      | `15 * * * *`              | `Authorization: Bearer <CRON_SECRET>` |
| `/api/cron/account-deletions` | Hourly (30 min past)      | `30 * * * *`              | `Authorization: Bearer <CRON_SECRET>` |
| `/api/cron/unusual-alerts`    | Daily (04:00 UTC)         | `0 4 * * *`               | `Authorization: Bearer <CRON_SECRET>` |
| `/api/cron/weekly-backup`     | Weekly (Sunday 02:00 UTC) | `0 2 * * 0`               | `Authorization: Bearer <CRON_SECRET>` |

See [`docs/MANUAL_TEST_CHECKLIST.md`](docs/MANUAL_TEST_CHECKLIST.md) for pre-launch device testing and [`docs/LAUNCH_CHECKLIST.md`](docs/LAUNCH_CHECKLIST.md) for full production launch steps.
