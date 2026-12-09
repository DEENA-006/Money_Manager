# Money Manager

Mobile-first Progressive Web App for personal and household income and expense tracking, built with Next.js (App Router, strict TypeScript), Tailwind CSS v4, Supabase (Auth, Postgres, Storage, Row Level Security), Dexie (IndexedDB offline sync), Zod validation, Prettier, Vitest, and Playwright.

## Phase 1: Foundation & Core Logging

- **Database Migrations:** `profiles`, `settings`, `households`, `household_members`, `categories` (13 default categories auto-seeded on signup), `transactions` (`amount numeric(14, 2)`), `shortcuts`, `recurring_rules`, `daily_logs`, and private `receipts` Storage policies with full Row Level Security.
- **Exact Money Handling:** Stored as `numeric(14, 2)` in PostgreSQL and processed in TypeScript via integer minor units (`bigint`) and decimal strings (never floating point).
- **Auth & Onboarding:** Email Magic Link + 6-digit OTP and Email + Password login/signup, session handling, `/onboarding` 4-step setup wizard saved to `settings` and `categories`.
- **Quick Add (`/add`) & Shortcuts:** Large amount display with numeric keypad, Income/Expense toggle, category chips, optional `item`, `note`, and `need_want` tag, duplicate warning (`Add anyway?`), confirmation toast, and user-created one-tap Shortcuts with Undo.
- **Today (`/today`) & Missed-Day Catch-Up:** Today's In/Out/Balance totals, edit/duplicate/delete (with Undo), `"No spending today"` button, streak counter, and catch-up calendar since the user's first entry.
- **History (`/history`) & Recurring (`/recurring`):** Search, filters (date range, category, type, need/want), infinite scroll, pause/edit/delete recurring rules (daily/weekly/monthly with last-day clamping/yearly), and idempotent server-side generation (`/api/recurring/process` and `/api/cron/recurring`).
- **Offline Mode & Sync:** Dexie (IndexedDB) local queue for offline create/edit/delete, last-write-wins sync via `updated_at` and idempotent `client_tx_id`, plus a live Sync Status Badge (`Synced`, `Pending`, `Offline`, `Sync error`).
- **Settings (`/settings`), Security (`/security`), Household (`/household`), & Privacy (`/privacy`):** Language (`en`, `ta`, `hi`), currency with Indian `1,00,000` grouping for `INR`, timezone, theme (`light`/`dark`/`system`), text size (`normal`/`large`/`xl`), week start day, Category Manager, App Lock & backups at `/security`, and household sharing at `/household`.

## Setup

### 1. Environment Variables

Copy `.env.example` to `.env.local`:

```powershell
Copy-Item .env.example .env.local
```

Configure:

- `NEXT_PUBLIC_SUPABASE_URL` — Supabase project URL
- `NEXT_PUBLIC_SUPABASE_ANON_KEY` — Supabase anonymous key
- `NEXT_PUBLIC_APP_URL` — `http://localhost:3000` locally, or your Vercel URL
- `SUPABASE_SERVICE_ROLE_KEY` — server-only service role key
- `CRON_SECRET` — server-only bearer token for `/api/cron/recurring` and `/api/cron/reminders`

### 2. Database Migrations

Run the SQL migrations in order in the Supabase SQL Editor:

1. `supabase/migrations/0001_initial_schema.sql`
2. `supabase/migrations/0002_storage_policies.sql`
3. `supabase/migrations/0003_phase1_core_logging.sql`

### 3. Install & Run

```powershell
npm install
npm run dev
```

Open `http://localhost:3000`.

## Testing & Formatting

```powershell
npm run format:check
npm run typecheck
npm run lint
npm test
npm run build
npm run test:e2e
```

## Phase 2: PWA, Web Push & Scheduled Reminders

### 1. Supabase Migrations

Apply migrations in order in the Supabase SQL Editor (including Phase 2 and Phase 3):

- `supabase/migrations/0004_settings_palette.sql`
- `supabase/migrations/0005_phase2_pwa_reminders.sql`
- `supabase/migrations/0006_phase3_dashboard_analytics.sql`

### 2. Generate VAPID Keys

Run once locally and store the output in `.env.local` and Vercel Project Environment Variables:

```bash
npx web-push generate-vapid-keys
```

Set:

- `NEXT_PUBLIC_VAPID_PUBLIC_KEY` (public key)
- `VAPID_PRIVATE_KEY` (private key — keep secret, server-only)
- `VAPID_SUBJECT` (e.g. `mailto:you@example.com`)
- `CRON_SECRET` (random 32+ char secret sent as a bearer token by your external cron scheduler)
- `SUPABASE_SERVICE_ROLE_KEY` (needed by `/api/cron/recurring`, `/api/cron/reminders`, and `/api/telegram/webhook`)

### 3. Optional Telegram Fallback

Set `ENABLE_TELEGRAM_REMINDERS=true`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME`, and `TELEGRAM_WEBHOOK_SECRET`, then register your Telegram bot webhook pointing to:
`https://<your-domain>/api/telegram/webhook` with `secret_token = TELEGRAM_WEBHOOK_SECRET`.

### 4. Scheduled Cron Jobs (External Scheduler / cron-job.org)

Because Vercel's free Hobby plan rejects cron schedules more frequent than once per day, `vercel.json` intentionally omits `"crons"`. Configure an external scheduler such as **cron-job.org** to trigger these routes on schedule:

- Reminders: `GET` or `POST` `https://<your-domain>/api/cron/reminders` — every 15 minutes (`*/15 * * * *`)
- Recurring entries: `GET` or `POST` `https://<your-domain>/api/cron/recurring` — hourly (`0 * * * *`)
- Due-date & budget alerts: `GET` or `POST` `https://<your-domain>/api/cron/due-reminders` — hourly (`0 * * * *`) or daily in morning (`0 3 * * *`)
- Unusual spending alerts (rule-based, batched < 25s): `GET` or `POST` `https://<your-domain>/api/cron/unusual-alerts` — daily (`0 4 * * *`)
- Weekly cloud backup snapshot (keeps latest 4): `GET` or `POST` `https://<your-domain>/api/cron/weekly-backup` — weekly (`0 2 * * 0`)
- Monthly scheduled PDF email reports (on the 1st at 9 AM in each user's timezone via `RESEND_API_KEY`): `GET` or `POST` `https://<your-domain>/api/cron/monthly-report` — hourly (`0 * * * *`)

And apply Phase 4–8 migrations before triggering `/api/cron/...` routes:

- `supabase/migrations/0007_phase4_decision_tools.sql`
- `supabase/migrations/0008_phase5_convenience.sql`
- `supabase/migrations/0009_phase6_safety_sharing.sql`
- `supabase/migrations/0010_phase7_unusual_alerts.sql`
- `supabase/migrations/0011_phase8_reports_calendar.sql`

Send the header:

```text
Authorization: Bearer <CRON_SECRET>
```

### 6. Phase 6 Storage Bucket (`backups`)

`supabase/migrations/0009_phase6_safety_sharing.sql` automatically creates the private `backups` Storage bucket and per-user RLS policies on `storage.objects` (verify **Storage -> backups** exists and is set to **Private** in your Supabase Dashboard).

### 5. Local HTTPS Testing (Phones & iOS PWA)

Service workers work on `http://localhost` for desktop testing, while mobile Safari (iOS 16.4+) and Android phone testing require HTTPS:

1. Run `npm run build; npm run start` (service worker caching is designed for production builds), OR expose local HTTPS via `npx next dev --experimental-https` / `ngrok http 3000`.
2. On iPhone Safari, open `/install`, tap **Share -> Add to Home Screen**, open the app from the Home Screen icon, then go to **Settings -> Push notifications & devices -> Enable notifications**.
