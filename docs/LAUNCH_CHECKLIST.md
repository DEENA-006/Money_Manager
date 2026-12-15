# Production Launch Checklist

Complete every item **in order** before inviting users to production. Never expose secret values in commits, logs, or issue trackers.

---

## 1. Supabase Authentication — Turn "Confirm email" ON

1. Open **Supabase Dashboard -> Authentication -> Providers -> Email**.
2. Enable **Confirm email** (`ON`) so new accounts must verify inbox ownership before receiving an active session.
3. Verify **Confirm email** is also enforced before allowing sensitive account changes (changing email requires confirmation at the new address; password reset follows signed link verification).

## 2. Custom Email Provider (Resend) + Verified Domain (SPF & DKIM)

1. Create a verified sending domain in **Resend** (for example `mail.yourdomain.com`).
2. Add the DNS **SPF** (`TXT`) and **DKIM** (`TXT`/`CNAME`) records (plus DMARC if desired) in your DNS provider and wait until Resend reports **Verified**.
3. Set `RESEND_API_KEY` and `RESEND_FROM_EMAIL` (for example `Money Manager <no-reply@yourdomain.com>`) in Vercel Production environment variables.
4. Configure Supabase **Custom SMTP** under **Authentication -> SMTP Settings** using Resend SMTP credentials so confirmation emails and magic links avoid Supabase's default rate limits and spam filters.
5. Verify `/settings` -> **Send me a test report now** delivers a PDF email cleanly to your inbox without failing SPF/DKIM checks.

## 3. Supabase Auth URL Settings & Redirect Allowlist

In **Supabase Dashboard -> Authentication -> URL Configuration**:

1. Set **Site URL** to your exact production origin (for example `https://yourdomain.com`).
2. Add the complete **Redirect URLs** allowlist (no wildcard open redirects):
   - `https://yourdomain.com/auth/callback`
   - `https://yourdomain.com/reset-password`
   - `https://yourdomain.com/account`
   - `http://localhost:3000/auth/callback` (development only; remove if using a separate staging Supabase project)
   - `http://localhost:3000/reset-password` (development only)
   - If testing Vercel previews intentionally, list specific preview URLs or test previews against a separate staging Supabase project so production sessions are never redirected elsewhere.

## 4. Rotate Any Secret That Was Ever Exposed

If any credential was ever shared in chat, terminals, screenshots, or local builds outside the owner's machine, rotate it **before** real users onboard. Know what each rotation impacts:

1. **`SUPABASE_SERVICE_ROLE_KEY`** (Supabase Dashboard -> Settings -> API)
   - _Impact when rotated_: All cron jobs, `/admin` owner metrics, and server-side deletions stop immediately until updated; signed-in user sessions (`ANON_KEY`) keep working.
   - _Safe procedure_: Generate new Service Role key in Supabase -> update Vercel `SUPABASE_SERVICE_ROLE_KEY` -> redeploy -> verify `/api/cron/*` succeeds -> revoke the old key if supported.
2. **`CRON_SECRET`**
   - _Impact when rotated_: Scheduled calls on `cron-job.org` receive `401 Unauthorized` until updated.
   - _Safe procedure_: Generate a 32+ byte random string (`openssl rand -hex 32`) -> update `CRON_SECRET` in Vercel -> redeploy -> immediately update all 7 `Authorization: Bearer <CRON_SECRET>` headers on `cron-job.org` and run a manual test execution for each.
3. **`VAPID_PUBLIC_KEY` / `NEXT_PUBLIC_VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY`**
   - _Impact when rotated_: **Breaks existing browser push subscriptions** — users previously subscribed with the old public key will stop receiving push notifications (endpoints return `401`/`403`/`410`) and must re-enable notifications once.
   - _Safe procedure_: Generate a fresh keypair (`npx web-push generate-vapid-keys`) -> update `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PUBLIC_KEY`, and `VAPID_PRIVATE_KEY` together in Vercel -> redeploy -> clear stale `push_subscriptions` if launching fresh or prompt users in release notes to toggle Notifications Off/On.
4. **`RESEND_API_KEY`**
   - _Impact when rotated_: Transactional emails (monthly PDF reports, deletion notices, Supabase custom SMTP) fail while the revoked key is active.
   - _Safe procedure_: Create a **second** active key in Resend -> update Vercel `RESEND_API_KEY` and Supabase Custom SMTP password -> redeploy -> send test report email -> delete the old Resend key.
5. **`TELEGRAM_BOT_TOKEN` & `TELEGRAM_WEBHOOK_SECRET`** (if `ENABLE_TELEGRAM_REMINDERS=true`)
   - _Impact when rotated_: Existing linked users keep their chat link, but outgoing messages/incoming webhooks fail until token/secret and webhook registration match.
   - _Safe procedure_: Revoke token in BotFather -> update `TELEGRAM_BOT_TOKEN` + `TELEGRAM_WEBHOOK_SECRET` in Vercel -> redeploy -> re-register the Telegram webhook URL using the new secret.
6. **`APP_LOCK_COOKIE_SECRET` & `REPORT_SHARE_SECRET`** (if explicitly set)
   - _Impact when rotated_: Existing App Lock unlock cookies become invalid (users simply enter PIN again cleanly on next navigation); previously issued 24-hour signed report share links immediately fail signature verification (`401`/`404`).

## 5. Verify Every Vercel Environment Variable (Production)

Confirm these keys exist in **Vercel -> Project Settings -> Environment Variables** (no empty strings, no trailing quotes/newlines):

- [ ] `NEXT_PUBLIC_SUPABASE_URL` (Public)
- [ ] `NEXT_PUBLIC_SUPABASE_ANON_KEY` (Public)
- [ ] `NEXT_PUBLIC_APP_URL` (Public — must equal production `https://...` domain)
- [ ] `NEXT_PUBLIC_VAPID_PUBLIC_KEY` (Public)
- [ ] `VAPID_PUBLIC_KEY` (Server-only — matching public key)
- [ ] `VAPID_PRIVATE_KEY` (Server-only)
- [ ] `VAPID_SUBJECT` (Server-only — `mailto:...` support address)
- [ ] `SUPABASE_SERVICE_ROLE_KEY` (Server-only)
- [ ] `CRON_SECRET` (Server-only)
- [ ] `OWNER_EMAIL` (Server-only — owner's exact verified login email for `/admin`)
- [ ] `RESEND_API_KEY` (Server-only)
- [ ] `RESEND_FROM_EMAIL` (Server-only)
- [ ] `APP_LOCK_COOKIE_SECRET` (Server-only — recommended dedicated secret)
- [ ] `REPORT_SHARE_SECRET` (Server-only — recommended dedicated secret)
- [ ] `ENABLE_TELEGRAM_REMINDERS` (`false` unless intentionally enabled with `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME`, `TELEGRAM_WEBHOOK_SECRET`)

## 6. Configure All 7 Cron Jobs on cron-job.org

Vercel's Hobby plan rejects sub-daily crons, so `vercel.json` contains no `crons` block. Create 7 jobs on **[cron-job.org](https://cron-job.org)** with **Timeout = 25s**, HTTP `GET` (or `POST`), header `Authorization: Bearer <CRON_SECRET>`, and failure alerts enabled:

| #   | Name                                        | URL (`https://<domain>...`)   | Schedule                                |
| --- | ------------------------------------------- | ----------------------------- | --------------------------------------- |
| 1   | Daily Reminders + Weekly Summary + 2h Nudge | `/api/cron/reminders`         | Every 15 minutes (`*/15 * * * *`)       |
| 2   | Recurring Entries                           | `/api/cron/recurring`         | Hourly at `:00` (`0 * * * *`)           |
| 3   | Loan & Bill Due Reminders                   | `/api/cron/due-reminders`     | Hourly at `:10` (`10 * * * *`)          |
| 4   | Monthly PDF Email Report                    | `/api/cron/monthly-report`    | Hourly at `:15` (`15 * * * *`)          |
| 5   | Account Deletion Grace Processor            | `/api/cron/account-deletions` | Hourly at `:30` (`30 * * * *`)          |
| 6   | Unusual Spending Alerts                     | `/api/cron/unusual-alerts`    | Daily at `04:00 UTC` (`0 4 * * *`)      |
| 7   | Automatic Weekly Cloud Backup               | `/api/cron/weekly-backup`     | Weekly Sunday `02:00 UTC` (`0 2 * * 0`) |

Trigger each job manually once via `cron-job.org` **Test Run** and confirm `HTTP 200` JSON count response. Confirm an unauthenticated request without the Bearer token returns `HTTP 401`.

## 7. Vercel Hobby Plan Commercial-Use Terms Check

- Vercel's **Hobby** tier permits strictly personal, non-commercial deployments.
- Before charging users, monetizing, running a commercial service, or needing native Vercel cron/team roles/higher bandwidth SLAs, upgrade the project to **Vercel Pro** (no code changes needed).

## 8. Professional Review of Privacy Policy & Terms of Service

1. Have a qualified legal/privacy professional review the draft text at `/privacy` and `/terms` (`src/messages/en.json`, `ta.json`, `hi.json`).
2. Add real owner/entity name, jurisdiction, and dedicated privacy contact email in the **Contact** section.
3. Remove the `"Draft - to be reviewed by a qualified professional before launch."` notice (`privacy.draftNotice` and `terms.draftNotice`) only after legal sign-off is complete.

## 9. Error Monitoring & Uptime Checks (Free Options — Awaiting Choice)

Do not add paid monitoring tiers or third-party SDK dependencies until you select an option:

- **Option A — Built-in Zero-Setup (Free)**: Enable **Vercel Speed Insights / Analytics (Free Hobby limits)** and inspect **Vercel Runtime Logs** + enable **cron-job.org** email notifications on HTTP non-200 or timeout failures.
- **Option B — External Uptime Monitor (Free)**: Use **UptimeRobot Free** (50 monitors, 5-min interval) or **Better Stack Free** HTTP ping against `https://<domain>/login` with instant email/webhook downtime alerts.
- **Option C — Application Error Tracking (Free Tier)**: Add **Sentry Developer Free** (`@sentry/nextjs`) in a dedicated future task once approved, capturing unhandled client/server exceptions without sending transaction amounts or notes (strip PII in `beforeSend`).

_Decision needed_: Confirm which option(s) you want enabled (A, B, or C).

## 10. Backups & Verified Restore Procedure

- **Supabase Automated Backups**: Check Supabase project plan backup retention (daily snapshots require Supabase Pro; on Supabase Free, schedule regular manual `pg_dump` exports via CLI).
- **Per-User Cloud & Local Backups**: Verify `/api/cron/weekly-backup` writes snapshots to the private `backups` bucket (`keep latest 4`) and manual **Export JSON/Excel** on `/security` and `/account` completes without errors.
- **Quarterly Restore Drill**: Download a JSON backup for a test account -> erase workspace entries -> upload & preview in `/security` **Restore** -> confirm duplicate guard prevents double entries and totals recover identically.

## 11. Rollback Steps (Bad Deploy & Safe Migration Revert)

### Application Code Rollback (Vercel)

1. Open **Vercel Dashboard -> Deployments**.
2. Locate the last known healthy Production deployment before the faulty release.
3. Click the menu (`...`) -> **Promote to Production** (instant rollback with zero rebuild wait).

### Safe Database Migration Revert Rules

- **Never** run destructive `DROP TABLE` / `DROP COLUMN` commands blindly on live user tables if earlier code is still serving traffic.
- Always write an **additive forward-fix migration** (`0015_rollback_...sql`) — for example:
  - Dropping an index cleanly with `DROP INDEX IF EXISTS ...;`
  - Restoring a view definition with `CREATE OR REPLACE VIEW ...;`
  - Dropping a broken helper function only after rolling back application code that calls it.
- Keep database migrations **backward-compatible** during deployment rollouts so the previous Vercel build can stay online safely.

## 12. 7-Day Multi-User Reminder Soak Test

Before public release, run a continuous 7-day check with **at least 3 test accounts** across distinct timezones and currencies (`Asia/Kolkata`/Tamil/`INR`, `Europe/London`/English/`GBP`, `America/New_York`/English/`USD`):

- Verify daily reminders fire inside each user's local 15-minute window for 7 straight days (`reminder_log` has max 1 daily entry per `user_id` + `local_date` + `type`).
- Verify quiet hours suppress alerts inside restricted windows.
- Verify the 2-hour nudge sends when no entry exists and stays silent when an entry or "No spending today" log exists.
- Verify the Sunday weekly summary totals and top category match dashboard metrics cleanly.
- If the test overlaps month-end -> 1st of month at `09:00` local time, confirm the grandfathered/opted-in monthly PDF arrives once with readable currency symbols.

## 13. Known Limitations

1. **App Lock Scope**: PIN & WebAuthn App Lock guards the UI screen via signed cookies, not encrypted at-rest device IndexedDB/localStorage cache; users on shared physical devices should sign out cleanly.
2. **iOS Safari Constraints**: Web Push on iOS 16.4+ requires installing the app via **Share -> Add to Home Screen** and launching from the home icon; Safari iOS generally does not expose `SpeechRecognition` for Voice Entry (the UI hides the mic gracefully and falls back to typed Smart Bar input).
3. **Single Active Currency per Workspace**: Settings stores one primary display currency without multi-currency FX conversion.
4. **Vercel Hobby Tier Constraints**: Native high-frequency crons require an external caller (`cron-job.org`), and commercial usage requires upgrading to Vercel Pro.
5. **External Monitoring Deferred**: Automated error telemetry (`Sentry`, `UptimeRobot`, etc.) is not yet bundled; owner selection in Section 9 is pending.
6. **Legal Text Status**: `/privacy` and `/terms` carry a `"Draft - to be reviewed by a qualified professional before launch."` banner until formal review.
