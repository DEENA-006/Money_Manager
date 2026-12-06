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
- **Settings (`/settings`) & Privacy (`/privacy`):** Language (`en`, `ta`, `hi`), currency with Indian `1,00,000` grouping for `INR`, timezone, theme (`light`/`dark`/`system`), text size (`normal`/`large`/`xl`), week start day, and Category Manager (add, rename, hide, delete with replacement reassignment).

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
- `CRON_SECRET` — server-only bearer token for `/api/cron/recurring`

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
