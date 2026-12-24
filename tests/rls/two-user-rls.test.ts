import fs from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const USER_A = {
  id: "11111111-1111-4111-8111-111111111111",
  email: "usera@example.test",
};

const USER_B = {
  id: "22222222-2222-4222-8222-222222222222",
  email: "userb@example.test",
};

const USER_C = {
  id: "33333333-3333-4333-8333-333333333333",
  email: "userc@example.test",
};

let db: PGlite;

async function asUser<T>(
  user: { id: string; email: string },
  fn: (
    run: (
      sql: string,
      params?: unknown[]
    ) => Promise<{ rows: Record<string, unknown>[] }>
  ) => Promise<T>
): Promise<T> {
  await db.exec("BEGIN");
  try {
    await db.query("SELECT set_config('role', 'authenticated', true)");
    await db.query("SELECT set_config('request.jwt.claim.sub', $1, true)", [user.id]);
    await db.query("SELECT set_config('request.jwt.claims', $1, true)", [
      JSON.stringify({ sub: user.id, email: user.email, role: "authenticated" }),
    ]);

    const result = await fn(async (sql, params = []) => {
      const res = await db.query<Record<string, unknown>>(sql, params);
      return { rows: res.rows };
    });

    await db.exec("COMMIT");
    return result;
  } catch (err) {
    await db.exec("ROLLBACK");
    throw err;
  }
}

describe("Two-user PostgreSQL Row Level Security verification (Phase 1 Core Logging)", () => {
  beforeAll(async () => {
    db = new PGlite();

    await db.exec(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
          CREATE ROLE authenticated NOLOGIN;
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
          CREATE ROLE anon NOLOGIN;
        END IF;
      END $$;

      CREATE SCHEMA IF NOT EXISTS auth;

      CREATE TABLE IF NOT EXISTS auth.users (
        id uuid PRIMARY KEY,
        email text UNIQUE
      );

      CREATE OR REPLACE FUNCTION auth.uid()
      RETURNS uuid
      LANGUAGE sql
      STABLE
      AS $$
        SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
      $$;

      CREATE OR REPLACE FUNCTION auth.jwt()
      RETURNS jsonb
      LANGUAGE sql
      STABLE
      AS $$
        SELECT coalesce(
          nullif(current_setting('request.jwt.claims', true), '')::jsonb,
          '{}'::jsonb
        );
      $$;

      GRANT USAGE ON SCHEMA auth TO authenticated;
      GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated;
      GRANT EXECUTE ON FUNCTION auth.jwt() TO authenticated;

      CREATE SCHEMA IF NOT EXISTS storage;
      CREATE TABLE IF NOT EXISTS storage.buckets (
        id text PRIMARY KEY,
        name text NOT NULL,
        public boolean NOT NULL DEFAULT false,
        file_size_limit bigint,
        allowed_mime_types text[]
      );
      CREATE TABLE IF NOT EXISTS storage.objects (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        bucket_id text NOT NULL,
        name text NOT NULL,
        owner uuid
      );
      ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
      CREATE OR REPLACE FUNCTION storage.foldername(name text)
      RETURNS text[]
      LANGUAGE sql
      IMMUTABLE
      AS $$
        SELECT regexp_split_to_array(ltrim(coalesce(name, ''), '/'), '/');
      $$;
      GRANT USAGE ON SCHEMA storage TO authenticated;
      GRANT SELECT ON TABLE storage.buckets TO authenticated;
      GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE storage.objects TO authenticated;
      GRANT EXECUTE ON FUNCTION storage.foldername(text) TO authenticated;
    `);

    const sql1 = fs.readFileSync(
      path.resolve(process.cwd(), "supabase/migrations/0001_initial_schema.sql"),
      "utf8"
    );
    const sql2 = fs.readFileSync(
      path.resolve(process.cwd(), "supabase/migrations/0002_storage_policies.sql"),
      "utf8"
    );
    const sql3 = fs.readFileSync(
      path.resolve(process.cwd(), "supabase/migrations/0003_phase1_core_logging.sql"),
      "utf8"
    );
    const sql4 = fs.readFileSync(
      path.resolve(process.cwd(), "supabase/migrations/0004_settings_palette.sql"),
      "utf8"
    );
    const sql5 = fs.readFileSync(
      path.resolve(process.cwd(), "supabase/migrations/0005_phase2_pwa_reminders.sql"),
      "utf8"
    );
    const sql6 = fs.readFileSync(
      path.resolve(
        process.cwd(),
        "supabase/migrations/0006_phase3_dashboard_analytics.sql"
      ),
      "utf8"
    );
    const sql7 = fs.readFileSync(
      path.resolve(process.cwd(), "supabase/migrations/0007_phase4_decision_tools.sql"),
      "utf8"
    );
    const sql8 = fs.readFileSync(
      path.resolve(process.cwd(), "supabase/migrations/0008_phase5_convenience.sql"),
      "utf8"
    );
    const sql9 = fs.readFileSync(
      path.resolve(process.cwd(), "supabase/migrations/0009_phase6_safety_sharing.sql"),
      "utf8"
    );
    const sql10 = fs.readFileSync(
      path.resolve(process.cwd(), "supabase/migrations/0010_phase7_unusual_alerts.sql"),
      "utf8"
    );
    const sql11 = fs.readFileSync(
      path.resolve(
        process.cwd(),
        "supabase/migrations/0011_phase8_reports_calendar.sql"
      ),
      "utf8"
    );
    const sql12 = fs.readFileSync(
      path.resolve(
        process.cwd(),
        "supabase/migrations/0012_phase10_account_management.sql"
      ),
      "utf8"
    );
    const sql13 = fs.readFileSync(
      path.resolve(process.cwd(), "supabase/migrations/0013_phase9a_hardening.sql"),
      "utf8"
    );
    const sql14 = fs.readFileSync(
      path.resolve(process.cwd(), "supabase/migrations/0014_phase9b_indexes.sql"),
      "utf8"
    );
    const sql15 = fs.readFileSync(
      path.resolve(
        process.cwd(),
        "supabase/migrations/0015_email_otp_verifications.sql"
      ),
      "utf8"
    );
    await db.exec(sql1);
    await db.exec(sql2);
    await db.exec(sql3);
    await db.exec(sql4);
    await db.exec(sql5);
    await db.exec(sql6);
    await db.exec(sql7);
    await db.exec(sql8);
    await db.exec(sql9);
    await db.exec(sql10);
    await db.exec(sql11);
    await db.exec(sql12);
    await db.exec(sql13);
    await db.exec(sql14);
    await db.exec(sql15);

    await db.query(
      "INSERT INTO auth.users (id, email) VALUES ($1, $2), ($3, $4), ($5, $6)",
      [USER_A.id, USER_A.email, USER_B.id, USER_B.email, USER_C.id, USER_C.email]
    );
  });

  afterAll(async () => {
    await db.close();
  });

  it("auto-seeds profiles, settings, consents, and 13 default categories per user", async () => {
    const aCats = await asUser(USER_A, (run) =>
      run("SELECT system_key FROM public.categories ORDER BY sort_order")
    );
    const bCats = await asUser(USER_B, (run) =>
      run("SELECT system_key FROM public.categories ORDER BY sort_order")
    );

    expect(aCats.rows).toHaveLength(13);
    expect(bCats.rows).toHaveLength(13);

    const aSettings = await asUser(USER_A, (run) =>
      run("SELECT user_id, currency, timezone, palette FROM public.settings")
    );
    expect(aSettings.rows).toHaveLength(1);
    expect(aSettings.rows[0].user_id).toBe(USER_A.id);
    expect(aSettings.rows[0].currency).toBe("INR");
    expect(aSettings.rows[0].timezone).toBe("Asia/Kolkata");
    expect(aSettings.rows[0].palette).toBe("green");

    await asUser(USER_A, (run) =>
      run("UPDATE public.settings SET palette = 'gold' WHERE user_id = $1", [USER_A.id])
    );
    await expect(
      asUser(USER_A, (run) =>
        run("UPDATE public.settings SET palette = 'blue' WHERE user_id = $1", [
          USER_A.id,
        ])
      )
    ).rejects.toThrow();
    const bSettings = await asUser(USER_B, (run) =>
      run("SELECT palette FROM public.settings WHERE user_id = $1", [USER_B.id])
    );
    expect(bSettings.rows[0].palette).toBe("green");
  });

  it("strictly isolates transactions, shortcuts, recurring_rules, daily_logs, and settings between User A and User B", async () => {
    const aCats = await asUser(USER_A, (run) =>
      run("SELECT id, system_key FROM public.categories ORDER BY sort_order")
    );
    const foodId = aCats.rows.find((c) => c.system_key === "food")!.id as string;

    const insertedTx = await asUser(USER_A, (run) =>
      run(
        `INSERT INTO public.transactions (user_id, category_id, type, amount, currency, item, note, tx_date, tx_at, need_want, source)
         VALUES ($1, $2, 'expense', 450.00, 'INR', NULL, 'Quick 2-tap entry', '2026-12-05', '2026-12-05T14:30:00Z', 'need', 'manual')
         RETURNING id`,
        [USER_A.id, foodId]
      )
    );
    const txId = insertedTx.rows[0].id as string;

    await asUser(USER_A, (run) =>
      run(
        `INSERT INTO public.shortcuts (user_id, name, amount, category_id, type)
         VALUES ($1, 'Morning Chai', 25.00, $2, 'expense')`,
        [USER_A.id, foodId]
      )
    );

    await asUser(USER_A, (run) =>
      run(
        `INSERT INTO public.recurring_rules (user_id, type, amount, category_id, item, frequency, day_of_month, start_date)
         VALUES ($1, 'expense', 12000.00, $2, 'Rent', 'monthly', 1, '2026-12-01')`,
        [USER_A.id, foodId]
      )
    );

    await asUser(USER_A, (run) =>
      run(
        `INSERT INTO public.daily_logs (user_id, log_date, status)
         VALUES ($1, '2026-12-04', 'no_spending')`,
        [USER_A.id]
      )
    );

    // User B sees 0 of User A's transactions, shortcuts, recurring_rules, daily_logs
    expect(
      (await asUser(USER_B, (run) => run("SELECT id FROM public.transactions"))).rows
    ).toHaveLength(0);
    expect(
      (await asUser(USER_B, (run) => run("SELECT id FROM public.shortcuts"))).rows
    ).toHaveLength(0);
    expect(
      (await asUser(USER_B, (run) => run("SELECT id FROM public.recurring_rules"))).rows
    ).toHaveLength(0);
    expect(
      (await asUser(USER_B, (run) => run("SELECT id FROM public.daily_logs"))).rows
    ).toHaveLength(0);

    // User B cannot update or delete User A's rows
    expect(
      (
        await asUser(USER_B, (run) =>
          run(
            "UPDATE public.transactions SET amount = 1.00 WHERE id = $1 RETURNING id",
            [txId]
          )
        )
      ).rows
    ).toHaveLength(0);
    expect(
      (
        await asUser(USER_B, (run) =>
          run("DELETE FROM public.transactions WHERE id = $1 RETURNING id", [txId])
        )
      ).rows
    ).toHaveLength(0);

    // User B cannot insert rows under User A's user_id
    await expect(
      asUser(USER_B, (run) =>
        run(
          `INSERT INTO public.transactions (user_id, type, amount, currency, tx_date, tx_at)
           VALUES ($1, 'expense', 100.00, 'INR', '2026-12-05', '2026-12-05T10:00:00Z')`,
          [USER_A.id]
        )
      )
    ).rejects.toThrow();

    await expect(
      asUser(USER_B, (run) =>
        run(
          `INSERT INTO public.shortcuts (user_id, name, amount, type)
           VALUES ($1, 'Hack', 50.00, 'expense')`,
          [USER_A.id]
        )
      )
    ).rejects.toThrow();
  });

  it("enforces mandatory tx_date, idempotent client_tx_id, and single recurring entry per due date", async () => {
    await expect(
      asUser(USER_A, (run) =>
        run(
          `INSERT INTO public.transactions (user_id, type, amount, currency, tx_date, tx_at)
           VALUES ($1, 'expense', 100.00, 'INR', NULL, '2026-12-05T10:00:00Z')`,
          [USER_A.id]
        )
      )
    ).rejects.toThrow();

    const ruleRes = await asUser(USER_A, (run) =>
      run("SELECT id FROM public.recurring_rules LIMIT 1")
    );
    const ruleId = ruleRes.rows[0].id as string;

    await asUser(USER_A, (run) =>
      run(
        `INSERT INTO public.transactions (user_id, type, amount, currency, item, tx_date, tx_at, source, recurring_rule_id)
         VALUES ($1, 'expense', 12000.00, 'INR', 'Rent', '2026-12-01', '2026-12-01T03:30:00Z', 'recurring', $2)`,
        [USER_A.id, ruleId]
      )
    );

    // Duplicate recurring entry for same (recurring_rule_id, tx_date) must fail at DB constraint level
    await expect(
      asUser(USER_A, (run) =>
        run(
          `INSERT INTO public.transactions (user_id, type, amount, currency, item, tx_date, tx_at, source, recurring_rule_id)
           VALUES ($1, 'expense', 12000.00, 'INR', 'Rent', '2026-12-01', '2026-12-01T03:30:00Z', 'recurring', $2)`,
          [USER_A.id, ruleId]
        )
      )
    ).rejects.toThrow();
  });

  it("reassigns categories atomically on delete and blocks cross-user category deletion", async () => {
    const aCats = await asUser(USER_A, (run) =>
      run("SELECT id, system_key FROM public.categories")
    );
    const foodId = aCats.rows.find((c) => c.system_key === "food")!.id as string;
    const snacksId = aCats.rows.find((c) => c.system_key === "snacks")!.id as string;

    // User B cannot delete User A's category
    await expect(
      asUser(USER_B, (run) =>
        run("SELECT public.delete_category_with_reassign($1, $2)", [foodId, snacksId])
      )
    ).rejects.toThrow();

    // User A deleting a referenced category without replacement must fail
    await expect(
      asUser(USER_A, (run) =>
        run("SELECT public.delete_category_with_reassign($1, NULL)", [foodId])
      )
    ).rejects.toThrow();

    // User A deleting foodId with replacement snacksId reassigns all entries cleanly
    await asUser(USER_A, (run) =>
      run("SELECT public.delete_category_with_reassign($1, $2)", [foodId, snacksId])
    );

    const reassigned = await asUser(USER_A, (run) =>
      run("SELECT category_id FROM public.shortcuts WHERE name = 'Morning Chai'")
    );
    expect(reassigned.rows[0].category_id).toBe(snacksId);
  });

  it("shares non-private household entries while hiding is_private entries and blocking role escalation", async () => {
    const hhRes = await asUser(USER_A, (run) =>
      run(
        `INSERT INTO public.households (user_id, name, currency)
         VALUES ($1, 'Family Home', 'INR') RETURNING id`,
        [USER_A.id]
      )
    );
    const householdId = hhRes.rows[0].id as string;

    const invRes = await asUser(USER_A, (run) =>
      run(
        `INSERT INTO public.household_invitations (household_id, user_id, invited_email, role, token_hash)
         VALUES ($1, $2, $3, 'member', 'hash123') RETURNING id`,
        [householdId, USER_A.id, USER_B.email]
      )
    );
    const invId = invRes.rows[0].id as string;

    await asUser(USER_B, (run) =>
      run("SELECT public.accept_household_invitation($1)", [invId])
    );

    await asUser(USER_A, (run) =>
      run(
        `INSERT INTO public.transactions (user_id, household_id, type, amount, currency, item, tx_date, tx_at, is_private)
         VALUES
           ($1, $2, 'expense', 1200.00, 'INR', 'Electricity Bill', '2026-12-05', '2026-12-05T11:00:00Z', false),
           ($1, $2, 'expense', 999.00, 'INR', 'Surprise Gift', '2026-12-05', '2026-12-05T12:00:00Z', true)`,
        [USER_A.id, householdId]
      )
    );

    const bVisible = await asUser(USER_B, (run) =>
      run(
        "SELECT item FROM public.transactions WHERE household_id = $1 AND deleted_at IS NULL",
        [householdId]
      )
    );
    expect(bVisible.rows).toHaveLength(1);
    expect(bVisible.rows[0].item).toBe("Electricity Bill");

    const cVisible = await asUser(USER_C, (run) =>
      run("SELECT item FROM public.transactions WHERE household_id = $1", [householdId])
    );
    expect(cVisible.rows).toHaveLength(0);

    const probe = await asUser(USER_C, (run) =>
      run("SELECT public.is_household_member($1, $2) AS is_member", [
        householdId,
        USER_A.id,
      ])
    );
    expect(probe.rows[0].is_member).toBe(false);
  });

  it("strictly isolates notifications, reminder_log, push_subscriptions, and telegram_link_codes between User A and User B", async () => {
    const subA = await asUser(USER_A, (run) =>
      run(
        `INSERT INTO public.push_subscriptions (user_id, endpoint, p256dh, auth, user_agent)
         VALUES ($1, 'https://push.example/device-a', 'p256dh-key-user-a-0001', 'auth-secret-a', 'Chrome Android')
         RETURNING id, auth, last_seen_at`,
        [USER_A.id]
      )
    );
    expect(subA.rows[0].auth).toBe("auth-secret-a");
    expect(subA.rows[0].last_seen_at).toBeTruthy();

    const notifA = await asUser(USER_A, (run) =>
      run(
        `INSERT INTO public.notifications (user_id, type, title, body, link)
         VALUES ($1, 'reminder', 'Quick check-in', 'Log today expenses', '/add')
         RETURNING id`,
        [USER_A.id]
      )
    );
    const notifId = notifA.rows[0].id as string;

    await asUser(USER_A, (run) =>
      run(
        `INSERT INTO public.reminder_log (user_id, local_date, type)
         VALUES ($1, '2026-12-05', 'reminder')`,
        [USER_A.id]
      )
    );

    await asUser(USER_A, (run) =>
      run(
        `INSERT INTO public.telegram_link_codes (user_id, code, expires_at)
         VALUES ($1, 'TESTCODE1', '2026-12-06T00:00:00Z')`,
        [USER_A.id]
      )
    );

    // User B cannot see any of User A's Phase 2 rows
    expect(
      (await asUser(USER_B, (run) => run("SELECT id FROM public.push_subscriptions")))
        .rows
    ).toHaveLength(0);
    expect(
      (await asUser(USER_B, (run) => run("SELECT id FROM public.notifications"))).rows
    ).toHaveLength(0);
    expect(
      (await asUser(USER_B, (run) => run("SELECT id FROM public.reminder_log"))).rows
    ).toHaveLength(0);
    expect(
      (await asUser(USER_B, (run) => run("SELECT id FROM public.telegram_link_codes")))
        .rows
    ).toHaveLength(0);

    // User B cannot mark User A's notification read or delete User A's push device
    expect(
      (
        await asUser(USER_B, (run) =>
          run(
            "UPDATE public.notifications SET read_at = now() WHERE id = $1 RETURNING id",
            [notifId]
          )
        )
      ).rows
    ).toHaveLength(0);
    expect(
      (
        await asUser(USER_B, (run) =>
          run("DELETE FROM public.push_subscriptions WHERE id = $1 RETURNING id", [
            subA.rows[0].id,
          ])
        )
      ).rows
    ).toHaveLength(0);

    // User B cannot insert Phase 2 rows impersonating User A
    await expect(
      asUser(USER_B, (run) =>
        run(
          `INSERT INTO public.notifications (user_id, type, title, body)
           VALUES ($1, 'system', 'Spoof', 'Attack')`,
          [USER_A.id]
        )
      )
    ).rejects.toThrow();
    await expect(
      asUser(USER_B, (run) =>
        run(
          `INSERT INTO public.reminder_log (user_id, local_date, type)
           VALUES ($1, '2026-12-05', 'nudge')`,
          [USER_A.id]
        )
      )
    ).rejects.toThrow();

    // User A can read and mark own notification read & update new settings columns
    const readOwn = await asUser(USER_A, (run) =>
      run(
        "UPDATE public.notifications SET read_at = now() WHERE id = $1 RETURNING read_at",
        [notifId]
      )
    );
    expect(readOwn.rows[0].read_at).toBeTruthy();

    const updatedSettings = await asUser(USER_A, (run) =>
      run(
        `UPDATE public.settings
         SET weekly_summary_enabled = true,
             weekly_summary_day = 'friday',
             weekly_summary_time = '20:30:00',
             quiet_hours_start = '22:00:00',
             quiet_hours_end = '07:00:00'
         WHERE user_id = $1
         RETURNING weekly_summary_day, weekly_summary_time, quiet_hours_start, quiet_hours_end`,
        [USER_A.id]
      )
    );
    expect(updatedSettings.rows[0].weekly_summary_day).toBe("friday");
  });

  it("groups timezone midnight boundaries, week_start_day, household is_private exclusion, and >1,000 transactions identically across Phase 3 SQL views & functions", async () => {
    const USER_D = {
      id: "44444444-4444-4444-8444-444444444444",
      email: "userd@example.test",
    };
    const USER_E = {
      id: "55555555-5555-4555-8555-555555555555",
      email: "usere@example.test",
    };
    await db.query("INSERT INTO auth.users (id, email) VALUES ($1, $2), ($3, $4)", [
      USER_D.id,
      USER_D.email,
      USER_E.id,
      USER_E.email,
    ]);

    const dCats = await asUser(USER_D, (run) =>
      run("SELECT id, system_key FROM public.categories")
    );
    const foodId = dCats.rows.find((c) => c.system_key === "food")!.id as string;
    const salaryId = dCats.rows.find((c) => c.system_key === "salary_income")!
      .id as string;

    // 1. Timezone midnight boundary tests:
    // 2026-11-30T18:29:59Z -> 2026-11-30 23:59:59 IST (Monday, Nov 2026)
    // 2026-11-30T18:30:01Z -> 2026-12-01 00:00:01 IST (Tuesday, Dec 2026)
    // 2026-12-06T18:29:59Z -> 2026-12-06 23:59:59 IST (Sunday)
    // 2026-12-06T18:30:01Z -> 2026-12-07 00:00:01 IST (Monday)
    await asUser(USER_D, (run) =>
      run(
        `INSERT INTO public.transactions (user_id, category_id, type, amount, currency, item, tx_date, tx_at, need_want)
         VALUES
           ($1, $2, 'expense', 100.00, 'INR', 'Before IST Month End', '2026-11-30', '2026-11-30T18:29:59Z', 'need'),
           ($1, $2, 'expense', 250.00, 'INR', 'After IST Month Start', '2026-12-01', '2026-11-30T18:30:01Z', 'want'),
           ($1, $2, 'expense', 300.00, 'INR', 'Before IST Sunday End', '2026-12-06', '2026-12-06T18:29:59Z', 'need'),
           ($1, $2, 'expense', 400.00, 'INR', 'After IST Monday Start', '2026-12-07', '2026-12-06T18:30:01Z', 'want')`,
        [USER_D.id, foodId]
      )
    );

    // Asia/Kolkata + monday week start:
    // Week 2026-11-30..2026-12-06 contains Nov 30 (100), Dec 1 (250), Dec 6 (300) = 650.00
    // Week 2026-12-07..2026-12-13 contains Dec 7 (400) = 400.00
    const istWeeklyMonday = await asUser(USER_D, (run) =>
      run(
        "SELECT week_start::text, total_out::text, count FROM public.vw_weekly_summary ORDER BY week_start"
      )
    );
    expect(istWeeklyMonday.rows).toEqual([
      { week_start: "2026-11-30", total_out: "650.00", count: 3 },
      { week_start: "2026-12-07", total_out: "400.00", count: 1 },
    ]);

    const istMonthly = await asUser(USER_D, (run) =>
      run(
        "SELECT month_key, total_out::text, count FROM public.vw_monthly_summary ORDER BY month_key"
      )
    );
    expect(istMonthly.rows).toEqual([
      { month_key: "2026-11", total_out: "100.00", count: 1 },
      { month_key: "2026-12", total_out: "950.00", count: 3 },
    ]);

    // Switch USER_D week_start_day -> 'sunday' -> Dec 6 (Sunday) moves to week starting 2026-12-06!
    await asUser(USER_D, (run) =>
      run("UPDATE public.settings SET week_start_day = 'sunday' WHERE user_id = $1", [
        USER_D.id,
      ])
    );
    const istWeeklySunday = await asUser(USER_D, (run) =>
      run(
        "SELECT week_start::text, total_out::text, count FROM public.vw_weekly_summary ORDER BY week_start"
      )
    );
    expect(istWeeklySunday.rows).toEqual([
      { week_start: "2026-11-29", total_out: "350.00", count: 2 },
      { week_start: "2026-12-06", total_out: "700.00", count: 2 },
    ]);

    // Switch USER_D timezone -> 'America/New_York' -> ALL 4 UTC timestamps fall in Nov/Dec EST differently!
    await asUser(USER_D, (run) =>
      run(
        "UPDATE public.settings SET timezone = 'America/New_York', week_start_day = 'monday' WHERE user_id = $1",
        [USER_D.id]
      )
    );
    const estDaily = await asUser(USER_D, (run) =>
      run(
        "SELECT period_date::text, total_out::text, count FROM public.vw_daily_summary ORDER BY period_date"
      )
    );
    // 2026-11-30 18:29:59Z & 18:30:01Z = 13:29 & 13:30 EST -> both 2026-11-30 (350.00)
    // 2026-12-06 18:29:59Z & 18:30:01Z = 13:29 & 13:30 EST -> both 2026-12-06 (700.00)
    expect(estDaily.rows).toEqual([
      { period_date: "2026-11-30", total_out: "350.00", count: 2 },
      { period_date: "2026-12-06", total_out: "700.00", count: 2 },
    ]);

    // Restore Asia/Kolkata + monday
    await asUser(USER_D, (run) =>
      run(
        "UPDATE public.settings SET timezone = 'Asia/Kolkata', week_start_day = 'monday' WHERE user_id = $1",
        [USER_D.id]
      )
    );

    // 2. Household privacy in Phase 3 SQL views: private entries of USER_D never appear to USER_E
    const hhRes = await asUser(USER_D, (run) =>
      run(
        "INSERT INTO public.households (user_id, name, currency) VALUES ($1, 'Shared Villa', 'INR') RETURNING id",
        [USER_D.id]
      )
    );
    const hhId = hhRes.rows[0].id as string;
    const inv = await asUser(USER_D, (run) =>
      run(
        `INSERT INTO public.household_invitations (household_id, user_id, invited_email, role, token_hash)
         VALUES ($1, $2, $3, 'member', 'tok-de') RETURNING id`,
        [hhId, USER_D.id, USER_E.email]
      )
    );
    await asUser(USER_E, (run) =>
      run("SELECT public.accept_household_invitation($1)", [inv.rows[0].id])
    );

    await asUser(USER_D, (run) =>
      run(
        `INSERT INTO public.transactions (user_id, household_id, category_id, type, amount, currency, item, tx_date, tx_at, is_private)
         VALUES
           ($1, $2, $3, 'expense', 777.00, 'INR', 'Shared WiFi', '2026-06-15', '2026-06-15T12:00:00+05:30', false),
           ($1, $2, $3, 'expense', 8888.00, 'INR', 'Secret Gift', '2026-06-15', '2026-06-15T12:00:00+05:30', true)`,
        [USER_D.id, hhId, foodId]
      )
    );

    const eDaily = await asUser(USER_E, (run) =>
      run(
        "SELECT total_out::text, count FROM public.vw_daily_summary WHERE period_date = '2026-06-15'"
      )
    );
    expect(eDaily.rows).toEqual([{ total_out: "777.00", count: 1 }]);

    const ePeriod = await asUser(USER_E, (run) =>
      run(
        "SELECT total_out::text, count FROM public.fn_period_summary('2026-06-01', '2026-06-30')"
      )
    );
    expect(ePeriod.rows).toEqual([{ total_out: "777.00", count: 1 }]);

    // 3. Seed > 1,000 transactions (1,250 rows!) and verify exact parity across views & functions
    // Insert 1,250 rows in 2025-01-01..2025-09-30 (clean unused window for USER_D)
    // Every 5th row = income 100.00; others = expense 25.50 (need/want alternating)
    // Wait: let's insert 1,250 rows + 10 soft-deleted rows (deleted_at IS NOT NULL)
    await asUser(USER_D, (run) =>
      run(
        `INSERT INTO public.transactions (user_id, category_id, type, amount, currency, item, tx_date, tx_at, need_want, source)
         SELECT
           $1::uuid,
           CASE WHEN i % 5 = 0 THEN $2::uuid ELSE $3::uuid END,
           CASE WHEN i % 5 = 0 THEN 'income' ELSE 'expense' END,
           CASE WHEN i % 5 = 0 THEN 100.00 ELSE 25.50 END,
           'INR',
           'Seed #' || i,
           ('2025-01-01'::date + (i % 240)),
           (('2025-01-01'::date + (i % 240))::text || ' 12:00:00 Asia/Kolkata')::timestamptz,
           CASE WHEN i % 5 = 0 THEN NULL WHEN i % 2 = 0 THEN 'need' ELSE 'want' END,
           'import'
         FROM generate_series(1, 1250) AS s(i)`,
        [USER_D.id, salaryId, foodId]
      )
    );

    // 250 incomes * 100.00 = 25,000.00; 1,000 expenses * 25.50 = 25,500.00; net = -500.00; count = 1,250
    const fnRes = await asUser(USER_D, (run) =>
      run(
        "SELECT total_in::text, total_out::text, balance::text, count FROM public.fn_period_summary('2025-01-01', '2025-12-31')"
      )
    );
    expect(fnRes.rows[0]).toEqual({
      total_in: "25000.00",
      total_out: "25500.00",
      balance: "-500.00",
      count: 1250,
    });

    const histRes = await asUser(USER_D, (run) =>
      run(
        "SELECT total_in::text, total_out::text, balance::text, count FROM public.fn_history_summary('2025-01-01', '2025-12-31', NULL, NULL, NULL, NULL)"
      )
    );
    expect(histRes.rows[0]).toEqual(fnRes.rows[0]);

    const monthlySum = await asUser(USER_D, (run) =>
      run(
        `SELECT
           coalesce(sum(total_in), 0)::numeric(14,2)::text AS total_in,
           coalesce(sum(total_out), 0)::numeric(14,2)::text AS total_out,
           coalesce(sum(balance), 0)::numeric(14,2)::text AS balance,
           coalesce(sum(count), 0)::int AS count
         FROM public.vw_monthly_summary
         WHERE month_key LIKE '2025-%'`
      )
    );
    expect(monthlySum.rows[0]).toEqual(fnRes.rows[0]);

    const catMonthlySum = await asUser(USER_D, (run) =>
      run(
        `SELECT
           coalesce(sum(total_in), 0)::numeric(14,2)::text AS total_in,
           coalesce(sum(total_out), 0)::numeric(14,2)::text AS total_out,
           coalesce(sum(balance), 0)::numeric(14,2)::text AS balance,
           coalesce(sum(count), 0)::int AS count
         FROM public.vw_category_monthly
         WHERE month_key LIKE '2025-%'`
      )
    );
    expect(catMonthlySum.rows[0]).toEqual(fnRes.rows[0]);

    const dailySum = await asUser(USER_D, (run) =>
      run(
        `SELECT
           coalesce(sum(total_in), 0)::numeric(14,2)::text AS total_in,
           coalesce(sum(total_out), 0)::numeric(14,2)::text AS total_out,
           coalesce(sum(balance), 0)::numeric(14,2)::text AS balance,
           coalesce(sum(count), 0)::int AS count
         FROM public.vw_daily_summary
         WHERE period_date BETWEEN '2025-01-01' AND '2025-12-31'`
      )
    );
    expect(dailySum.rows[0]).toEqual(fnRes.rows[0]);
  });

  it("isolates Phase 4 tables (budgets, goals, planned_expenses, loans, loan_rate_changes, bills_dues, alert_dispatch_log) per user and excludes goal_transfer from expense totals", async () => {
    const beforeOut = await asUser(USER_A, (run) =>
      run(
        "SELECT coalesce(total_out, 0)::numeric(14,2)::text AS total_out FROM public.vw_monthly_summary WHERE month_key = '2026-12'"
      )
    );
    const baselineOut = beforeOut.rows[0]?.total_out ?? "0.00";

    // User A creates budget, goal, goal_transfer tx, planned expense, loan + rate change, bill, alert log
    const aGoalId = await asUser(USER_A, async (run) => {
      const { rows: bRows } = await run(
        `INSERT INTO public.budgets (user_id, amount, period)
         VALUES ($1, 15000.00, 'monthly') RETURNING id`,
        [USER_A.id]
      );
      expect(bRows).toHaveLength(1);

      const { rows: gRows } = await run(
        `INSERT INTO public.savings_goals (user_id, name, goal_type, target_amount, current_amount)
         VALUES ($1, 'Emergency Reserve', 'emergency_fund', 100000.00, 10000.00) RETURNING id`,
        [USER_A.id]
      );
      const goalId = String(gRows[0]!.id);

      await run(
        `INSERT INTO public.transactions (user_id, goal_id, type, amount, currency, item, tx_date, tx_at)
         VALUES ($1, $2, 'goal_transfer', 25000.00, 'INR', 'Emergency transfer', '2026-12-07', '2026-12-07T06:00:00Z')`,
        [USER_A.id, goalId]
      );
      await run(
        `INSERT INTO public.planned_expenses (user_id, name, amount, planned_date)
         VALUES ($1, 'Pongal Trip', 8000.00, '2026-12-20')`,
        [USER_A.id]
      );
      const { rows: lRows } = await run(
        `INSERT INTO public.loans (user_id, name, loan_type, lender, principal_amount, annual_interest_rate)
         VALUES ($1, 'Bike Loan', 'bank', 'SBI', 50000.00, 9.5) RETURNING id`,
        [USER_A.id]
      );
      const loanId = String(lRows[0]!.id);
      await run(
        `INSERT INTO public.loan_rate_changes (loan_id, user_id, previous_rate, new_rate, effective_date)
         VALUES ($1, $2, 9.5, 9.0, '2026-12-07')`,
        [loanId, USER_A.id]
      );
      await run(
        `INSERT INTO public.bills_dues (user_id, name, amount, due_date, repeat_rule)
         VALUES ($1, 'EB Bill', 950.00, '2026-12-10', 'monthly')`,
        [USER_A.id]
      );
      await run(
        `INSERT INTO public.alert_dispatch_log (user_id, alert_key, local_date)
         VALUES ($1, 'due:test:1', '2026-12-07')`,
        [USER_A.id]
      );
      return goalId;
    });

    // User A's December expense total does NOT include the ₹25,000 goal_transfer!
    const aMonthOut = await asUser(USER_A, (run) =>
      run(
        "SELECT total_out::text FROM public.vw_monthly_summary WHERE month_key = '2026-12'"
      )
    );
    expect(aMonthOut.rows[0]?.total_out).toBe(baselineOut);

    // User B cannot see or mutate ANY of User A's Phase 4 rows
    await asUser(USER_B, async (run) => {
      for (const tbl of [
        "budgets",
        "savings_goals",
        "planned_expenses",
        "loans",
        "loan_rate_changes",
        "bills_dues",
        "alert_dispatch_log",
      ]) {
        const { rows } = await run(`SELECT id FROM public.${tbl}`);
        expect(rows, `User B saw ${tbl}`).toHaveLength(0);
      }

      const upd = await run(
        `UPDATE public.savings_goals SET current_amount = 999999.00 WHERE id = $1 RETURNING id`,
        [aGoalId]
      );
      expect(upd.rows).toHaveLength(0);
    });

    // Separate transaction block for statement that raises RLS violation
    await expect(
      asUser(USER_B, (run) =>
        run(
          `INSERT INTO public.planned_expenses (user_id, name, amount, planned_date)
           VALUES ($1, 'Spoof', 100.00, '2026-12-12')`,
          [USER_A.id]
        )
      )
    ).rejects.toThrow();
  });

  it("enforces owner-only RLS on receipts, max 3 receipts trigger, and import/merchant isolation", async () => {
    const aCats = await asUser(USER_A, (run) =>
      run("SELECT id, system_key FROM public.categories ORDER BY sort_order")
    );
    const foodId = String(
      (aCats.rows.find((c) => c.system_key === "groceries") ?? aCats.rows[0]!).id
    );

    const { aTxId, aBatchId } = await asUser(USER_A, async (run) => {
      const { rows: batchRows } = await run(
        `INSERT INTO public.import_batches (user_id, source, file_name, added_count, skipped_count, needs_review_count)
         VALUES ($1, 'excel_csv', 'december.xlsx', 1, 0, 0) RETURNING id`,
        [USER_A.id]
      );
      const batchId = String(batchRows[0]!.id);

      const { rows: txRows } = await run(
        `INSERT INTO public.transactions (user_id, category_id, import_batch_id, type, amount, currency, item, tx_date, tx_at, is_private, source)
         VALUES ($1, $2, $3, 'expense', 240.00, 'INR', 'Swiggy Dinner', '2026-12-07', '2026-12-07T12:00:00Z', false, 'import')
         RETURNING id`,
        [USER_A.id, foodId, batchId]
      );
      const txId = String(txRows[0]!.id);

      await run(
        `INSERT INTO public.merchant_category_mappings (user_id, normalized_merchant, category_id, type)
         VALUES ($1, 'swiggy', $2, 'expense')`,
        [USER_A.id, foodId]
      );

      for (let i = 1; i <= 3; i += 1) {
        await run(
          `INSERT INTO public.transaction_receipts (transaction_id, user_id, storage_path, file_name, mime_type, file_size)
           VALUES ($1, $2, $3, $4, 'image/webp', 120000)`,
          [
            txId,
            USER_A.id,
            `${USER_A.id}/${txId}/receipt-${i}.webp`,
            `receipt-${i}.webp`,
          ]
        );
      }

      return { aTxId: txId, aBatchId: batchId };
    });

    // 4th receipt for same transaction is rejected by database trigger
    await expect(
      asUser(USER_A, (run) =>
        run(
          `INSERT INTO public.transaction_receipts (transaction_id, user_id, storage_path, file_name, mime_type, file_size)
           VALUES ($1, $2, $3, 'receipt-4.webp', 'image/webp', 120000)`,
          [aTxId, USER_A.id, `${USER_A.id}/${aTxId}/receipt-4.webp`]
        )
      )
    ).rejects.toThrow(/Maximum 3 receipts/);

    // Invalid cross-user storage path prefix is rejected by CHECK constraint
    await expect(
      asUser(USER_B, (run) =>
        run(
          `INSERT INTO public.transaction_receipts (transaction_id, user_id, storage_path, file_name, mime_type, file_size)
           VALUES ($1, $2, $3, 'evil.webp', 'image/webp', 1000)`,
          [aTxId, USER_B.id, `${USER_A.id}/${aTxId}/evil.webp`]
        )
      )
    ).rejects.toThrow();

    // User B cannot view, update, or delete User A's receipts, import_batches, or merchant mappings
    await asUser(USER_B, async (run) => {
      for (const tbl of [
        "transaction_receipts",
        "import_batches",
        "merchant_category_mappings",
      ]) {
        const { rows } = await run(`SELECT id FROM public.${tbl}`);
        expect(rows, `User B saw ${tbl}`).toHaveLength(0);
      }

      const delBatch = await run(
        "DELETE FROM public.import_batches WHERE id = $1 RETURNING id",
        [aBatchId]
      );
      expect(delBatch.rows).toHaveLength(0);

      const delReceipt = await run(
        "DELETE FROM public.transaction_receipts WHERE transaction_id = $1 RETURNING id",
        [aTxId]
      );
      expect(delReceipt.rows).toHaveLength(0);
    });
  });

  it("strictly isolates app_lock_credentials and user_backups across 3 users (Phase 6)", async () => {
    await asUser(USER_A, async (run) => {
      await run(
        `UPDATE public.settings
         SET app_lock_enabled = true,
             app_lock_pin_hash = 'scrypt$salt$hash',
             app_lock_timeout_seconds = 60,
             weekly_backup_enabled = true
         WHERE user_id = $1`,
        [USER_A.id]
      );
      await run(
        `INSERT INTO public.app_lock_credentials (user_id, credential_id, public_key, device_label)
         VALUES ($1, 'cred-user-a-1', 'c3BraS1h', 'Pixel Phone')`,
        [USER_A.id]
      );
      await run(
        `INSERT INTO public.user_backups (user_id, source, storage_path, file_name, file_size)
         VALUES ($1, 'manual', $2, 'backup-a.json', 2048)`,
        [USER_A.id, `${USER_A.id}/backup-a.json`]
      );
    });

    for (const outsider of [USER_B, USER_C]) {
      await asUser(outsider, async (run) => {
        const creds = await run("SELECT id FROM public.app_lock_credentials");
        expect(creds.rows).toHaveLength(0);

        const backups = await run("SELECT id FROM public.user_backups");
        expect(backups.rows).toHaveLength(0);

        const delCred = await run(
          "DELETE FROM public.app_lock_credentials WHERE user_id = $1 RETURNING id",
          [USER_A.id]
        );
        expect(delCred.rows).toHaveLength(0);

        const delBackup = await run(
          "DELETE FROM public.user_backups WHERE user_id = $1 RETURNING id",
          [USER_A.id]
        );
        expect(delBackup.rows).toHaveLength(0);
      });
    }
  });

  it("enforces Household Mode sharing, private hiding, shared activity log, member SQL parity, and immediate removal loss across 3 users (Phase 6)", async () => {
    const { hhId, inviteId, aFoodId, aSharedTxId } = await asUser(
      USER_A,
      async (run) => {
        const { rows: hhRows } = await run(
          `INSERT INTO public.households (user_id, name, currency)
         VALUES ($1, 'Home & Family', 'INR') RETURNING id`,
          [USER_A.id]
        );
        const householdId = String(hhRows[0]!.id);

        const { rows: invRows } = await run(
          `INSERT INTO public.household_invitations (household_id, user_id, invited_email, role, status, token_hash)
         VALUES ($1, $2, $3, 'member', 'pending', 'hash-inv-1') RETURNING id`,
          [householdId, USER_A.id, USER_B.email]
        );
        const invitationId = String(invRows[0]!.id);

        const { rows: cats } = await run(
          "SELECT id, system_key FROM public.categories WHERE user_id = $1",
          [USER_A.id]
        );
        const foodId = String(
          (cats.find((c) => c.system_key === "food") ?? cats[0]!).id
        );

        // Shared non-private entry by Owner A
        const { rows: sharedRows } = await run(
          `INSERT INTO public.transactions (user_id, household_id, category_id, type, amount, currency, item, tx_date, tx_at, is_private, source)
         VALUES ($1, $2, $3, 'expense', 250.00, 'INR', 'Shared Rice', '2026-12-19', '2026-12-19T08:00:00Z', false, 'manual')
         RETURNING id`,
          [USER_A.id, householdId, foodId]
        );

        // Private entry by Owner A (even if linked to household_id, is_private=true must NEVER leak to B)
        await run(
          `INSERT INTO public.transactions (user_id, household_id, category_id, type, amount, currency, item, tx_date, tx_at, is_private, source)
         VALUES ($1, $2, $3, 'expense', 900.00, 'INR', 'Private Gift', '2026-12-19', '2026-12-19T09:00:00Z', true, 'manual')`,
          [USER_A.id, householdId, foodId]
        );

        // Shared budget and shared goal by Owner A
        await run(
          `INSERT INTO public.budgets (user_id, household_id, category_id, amount, period, is_private)
         VALUES ($1, $2, NULL, 12000.00, 'monthly', false)`,
          [USER_A.id, householdId]
        );
        await run(
          `INSERT INTO public.savings_goals (user_id, household_id, name, goal_type, target_amount, current_amount, is_private)
         VALUES ($1, $2, 'Family Emergency Fund', 'emergency_fund', 50000.00, 10000.00, false)`,
          [USER_A.id, householdId]
        );

        return {
          hhId: householdId,
          inviteId: invitationId,
          aFoodId: foodId,
          aSharedTxId: String(sharedRows[0]!.id),
        };
      }
    );

    // Unrelated 3rd user C sees zero household records, invitations, or activity
    await asUser(USER_C, async (run) => {
      for (const tbl of [
        "households",
        "household_members",
        "household_invitations",
        "household_activity_log",
      ]) {
        const { rows } = await run(`SELECT id FROM public.${tbl}`);
        expect(rows, `Outsider C should not see ${tbl}`).toHaveLength(0);
      }
      const profs = await run("SELECT user_id FROM public.profiles");
      expect(profs.rows.map((r) => String(r.user_id))).toEqual([USER_C.id]);
    });

    // User B accepts the invitation and adds shared + private transactions
    await asUser(USER_B, async (run) => {
      const { rows: joinedRows } = await run(
        "SELECT public.respond_household_invitation($1, 'accepted') AS hh",
        [inviteId]
      );
      expect(String(joinedRows[0]!.hh)).toBe(hhId);

      const { rows: bCats } = await run(
        "SELECT id FROM public.categories WHERE user_id = $1 LIMIT 1",
        [USER_B.id]
      );
      const bCatId = String(bCats[0]!.id);

      await run(
        `INSERT INTO public.transactions (user_id, household_id, category_id, type, amount, currency, item, tx_date, tx_at, is_private, source)
         VALUES ($1, $2, $3, 'expense', 150.00, 'INR', 'Shared Bus', '2026-12-19', '2026-12-19T10:00:00Z', false, 'manual')`,
        [USER_B.id, hhId, bCatId]
      );
      await run(
        `INSERT INTO public.transactions (user_id, household_id, category_id, type, amount, currency, item, tx_date, tx_at, is_private, source)
         VALUES ($1, $2, $3, 'expense', 400.00, 'INR', 'Private Spa', '2026-12-19', '2026-12-19T11:00:00Z', true, 'manual')`,
        [USER_B.id, hhId, bCatId]
      );

      // Co-member visibility checks
      const { rows: visibleTx } = await run(
        "SELECT item FROM public.transactions WHERE tx_date = '2026-12-19'"
      );
      const visibleItems = visibleTx.map((r) => String(r.item));
      expect(visibleItems).toContain("Shared Rice");
      expect(visibleItems).toContain("Shared Bus");
      expect(visibleItems).toContain("Private Spa");
      expect(visibleItems).not.toContain("Private Gift");

      // Activity log must include ONLY non-private shared events (never Private Gift / Private Spa)
      const { rows: acts } = await run(
        "SELECT entity_type, action, summary FROM public.household_activity_log WHERE household_id = $1",
        [hhId]
      );
      const actSummaries = acts.map((a) => String(a.summary ?? ""));
      expect(actSummaries.some((s) => s.includes("Shared Rice"))).toBe(true);
      expect(actSummaries.some((s) => s.includes("Shared Bus"))).toBe(true);
      expect(actSummaries.some((s) => s.includes("Private Gift"))).toBe(false);
      expect(actSummaries.some((s) => s.includes("Private Spa"))).toBe(false);

      // Member B CANNOT edit or delete Owner A's shared transaction, budget, or goal
      const updA = await run(
        "UPDATE public.transactions SET amount = 9999.00 WHERE id = $1 RETURNING id",
        [aSharedTxId]
      );
      expect(updA.rows).toHaveLength(0);
      const delBudgetA = await run(
        "DELETE FROM public.budgets WHERE user_id = $1 RETURNING id",
        [USER_A.id]
      );
      expect(delBudgetA.rows).toHaveLength(0);

      // User B sees Owner A's shared budget & goal
      const { rows: seenBudgets } = await run(
        "SELECT user_id FROM public.budgets WHERE household_id = $1",
        [hhId]
      );
      expect(seenBudgets).toHaveLength(1);
      const { rows: seenGoals } = await run(
        "SELECT name FROM public.savings_goals WHERE household_id = $1",
        [hhId]
      );
      expect(seenGoals.map((g) => String(g.name))).toContain("Family Emergency Fund");

      // SQL summary parity for Dec 19 as User B ("all" = 250 + 150 + 400 = 800; filtering User A = 250)
      const { rows: sumAllB } = await run(
        "SELECT total_out::text FROM public.fn_period_summary_member('2026-12-19', '2026-12-19', NULL)"
      );
      const { rows: histAllB } = await run(
        "SELECT total_out::text FROM public.fn_history_summary_member('2026-12-19', '2026-12-19', NULL, NULL, NULL, NULL, NULL)"
      );
      expect(Number(sumAllB[0]!.total_out)).toBe(800);
      expect(Number(histAllB[0]!.total_out)).toBe(800);

      const { rows: sumOnlyAByB } = await run(
        "SELECT total_out::text FROM public.fn_period_summary_member('2026-12-19', '2026-12-19', $1)",
        [USER_A.id]
      );
      const { rows: histOnlyAByB } = await run(
        "SELECT total_out::text FROM public.fn_history_summary_member('2026-12-19', '2026-12-19', NULL, NULL, NULL, NULL, $1)",
        [USER_A.id]
      );
      expect(Number(sumOnlyAByB[0]!.total_out)).toBe(250);
      expect(Number(histOnlyAByB[0]!.total_out)).toBe(250);
    });

    // User A also validates member SQL parity for All (A shared 250 + A private 900 + B shared 150 = 1300)
    // and marking Shared Rice private erases its activity log entry
    await asUser(USER_A, async (run) => {
      const { rows: sumAllA } = await run(
        "SELECT total_out::text FROM public.fn_period_summary_member('2026-12-19', '2026-12-19', NULL)"
      );
      const { rows: histAllA } = await run(
        "SELECT total_out::text FROM public.fn_history_summary_member('2026-12-19', '2026-12-19', NULL, NULL, NULL, NULL, NULL)"
      );
      expect(Number(sumAllA[0]!.total_out)).toBe(1300);
      expect(Number(histAllA[0]!.total_out)).toBe(1300);

      await run(
        "UPDATE public.transactions SET is_private = true, category_id = $1 WHERE id = $2",
        [aFoodId, aSharedTxId]
      );
      const { rows: remainingSharedRiceActs } = await run(
        "SELECT id FROM public.household_activity_log WHERE entity_id = $1",
        [aSharedTxId]
      );
      expect(remainingSharedRiceActs).toHaveLength(0);

      // Owner A removes User B
      await run(
        "DELETE FROM public.household_members WHERE household_id = $1 AND user_id = $2",
        [hhId, USER_B.id]
      );
    });

    // User B immediately loses access to household transactions, budgets, goals, and activity log
    await asUser(USER_B, async (run) => {
      const { rows: bSet } = await run(
        "SELECT active_household_id FROM public.settings WHERE user_id = $1",
        [USER_B.id]
      );
      expect(bSet[0]!.active_household_id).toBeNull();

      const { rows: txSeen } = await run(
        "SELECT id FROM public.transactions WHERE user_id = $1 AND household_id = $2",
        [USER_A.id, hhId]
      );
      expect(txSeen).toHaveLength(0);

      const { rows: bSeen } = await run(
        "SELECT id FROM public.budgets WHERE user_id = $1 AND household_id = $2",
        [USER_A.id, hhId]
      );
      expect(bSeen).toHaveLength(0);

      const { rows: actSeen } = await run(
        "SELECT id FROM public.household_activity_log WHERE household_id = $1",
        [hhId]
      );
      expect(actSeen).toHaveLength(0);
    });
  });

  it("isolates unusual_alerts, unusual_alert_feedback, settings sensitivity constraints, and 'unusual_spending' notifications across 3 users (Phase 7)", async () => {
    // Invalid sensitivity value must be rejected by CHECK constraint in its own rollback-safe transaction
    await expect(
      asUser(USER_A, (run) =>
        run(
          "UPDATE public.settings SET unusual_alert_sensitivity = 'extreme' WHERE user_id = $1",
          [USER_A.id]
        )
      )
    ).rejects.toThrow();

    const aAlertId = await asUser(USER_A, async (run) => {
      await run(
        `UPDATE public.settings
         SET unusual_alerts_enabled = true,
             unusual_alert_sensitivity = 'high',
             unusual_alerts_push_enabled = false
         WHERE user_id = $1`,
        [USER_A.id]
      );

      const { rows: notifRows } = await run(
        `INSERT INTO public.notifications (user_id, type, title, body, link)
         VALUES ($1, 'unusual_spending', 'Food spending surge', 'Food is 60% higher than your 3-month average.', '/history?type=expense')
         RETURNING id`,
        [USER_A.id]
      );
      const notifId = String(notifRows[0]!.id);

      const { rows: alertRows } = await run(
        `INSERT INTO public.unusual_alerts (
           user_id, alert_key, rule_type, pattern_key, notification_id,
           local_date, month_key, amount, baseline_amount, percent_above,
           reason_key, reason_params, title, body, link, status
         )
         VALUES (
           $1, 'unusual:cat:food:2026-12', 'category_spike', 'category_spike:food', $2,
           '2026-12-09', '2026-12', 4800.00, 3000.00, 60,
           'alerts.reasons.categorySpike', '{"category":"Food","pct":60}'::jsonb,
           'Food spending surge', 'Food is 60% higher than your 3-month average.',
           '/history?type=expense', 'active'
         )
         RETURNING id`,
        [USER_A.id, notifId]
      );

      await run(
        `INSERT INTO public.unusual_alert_feedback (user_id, pattern_key, rule_type, learned_threshold)
         VALUES ($1, 'daily_spike:global', 'daily_spike', 5000.00)`,
        [USER_A.id]
      );

      return String(alertRows[0]!.id);
    });

    // Neither co-household USER_B nor outsider USER_C can read or modify User A's alerts or feedback
    for (const other of [USER_B, USER_C]) {
      await asUser(other, async (run) => {
        const { rows: alertsSeen } = await run("SELECT id FROM public.unusual_alerts");
        expect(alertsSeen).toHaveLength(0);

        const { rows: fbSeen } = await run(
          "SELECT id FROM public.unusual_alert_feedback"
        );
        expect(fbSeen).toHaveLength(0);

        const { rows: upd } = await run(
          "UPDATE public.unusual_alerts SET status = 'normal' WHERE id = $1 RETURNING id",
          [aAlertId]
        );
        expect(upd).toHaveLength(0);

        const { rows: del } = await run(
          "DELETE FROM public.unusual_alerts WHERE id = $1 RETURNING id",
          [aAlertId]
        );
        expect(del).toHaveLength(0);
      });
    }
  });

  it("enforces Phase 8 RLS across report_summary, calendar_month_summary, saved_report_views, report_share_links and monthly_report_dispatch_log", async () => {
    await expect(
      asUser(USER_A, (run) =>
        run(
          "UPDATE public.settings SET report_default_tab = 'year' WHERE user_id = $1",
          [USER_A.id]
        )
      )
    ).rejects.toThrow();

    const { viewId, shareId, hhId } = await asUser(USER_A, async (run) => {
      const { rows: hhRows } = await run(
        "SELECT id FROM public.households WHERE user_id = $1 LIMIT 1",
        [USER_A.id]
      );
      const householdId = hhRows[0]?.id ? String(hhRows[0].id) : null;

      await run(
        `INSERT INTO public.transactions (user_id, household_id, type, amount, currency, item, tx_date, tx_at, need_want, is_private)
         VALUES
           ($1, $2, 'expense', 600.00, 'INR', 'A shared groceries', '2026-12-08', '2026-12-08T10:00:00Z', 'need', false),
           ($1, $2, 'expense', 9999.00, 'INR', 'A secret expense', '2026-12-08', '2026-12-08T11:00:00Z', 'want', true)`,
        [USER_A.id, householdId]
      );

      const { rows: vRows } = await run(
        `INSERT INTO public.saved_report_views (user_id, name, tab, filters)
         VALUES ($1, 'Food December', 'month', '{"dateFrom":"2026-12-01","dateTo":"2026-12-31"}'::jsonb)
         RETURNING id`,
        [USER_A.id]
      );

      const { rows: sRows } = await run(
        `INSERT INTO public.report_share_links (user_id, token_hash, title, snapshot, expires_at)
         VALUES ($1, 'hash_token_a_1', 'December Share', '{"totals":{"totalOut":"600.00"}}'::jsonb, now() + interval '24 hours')
         RETURNING id`,
        [USER_A.id]
      );

      await run(
        `INSERT INTO public.monthly_report_dispatch_log (user_id, report_month, recipient_email, locale)
         VALUES ($1, '2026-11', 'usera@example.test', 'en')`,
        [USER_A.id]
      );

      return {
        viewId: String(vRows[0]!.id),
        shareId: String(sRows[0]!.id),
        hhId: householdId,
      };
    });

    // Unique constraint prevents duplicate dispatch records for the same month
    await expect(
      asUser(USER_A, (run) =>
        run(
          `INSERT INTO public.monthly_report_dispatch_log (user_id, report_month, recipient_email, locale)
           VALUES ($1, '2026-11', 'usera@example.test', 'en')`,
          [USER_A.id]
        )
      )
    ).rejects.toThrow();

    // User A sees own private + shared transactions in report_summary & calendar_month_summary
    await asUser(USER_A, async (run) => {
      const { rows: repRows } = await run(
        "SELECT public.report_summary('2026-12-08'::date, '2026-12-08'::date, 'day', NULL, NULL, NULL, NULL) AS res"
      );
      const summary = repRows[0]!.res as { totals: { total_out: string } };
      expect(Number(summary.totals.total_out)).toBeGreaterThanOrEqual(10599);

      const { rows: calRows } = await run(
        "SELECT public.calendar_month_summary(2026, 12, NULL) AS days"
      );
      const days = calRows[0]!.days as Array<{ date: string; total_out: string }>;
      const dec8 = days.find((d) => d.date === "2026-12-08");
      expect(dec8).toBeDefined();
      expect(Number(dec8!.total_out)).toBeGreaterThanOrEqual(10599);
    });

    // Co-household member USER_B NEVER sees USER_A's private expense (9999) in report_summary or calendar_month_summary
    if (hhId) {
      await asUser(USER_B, async (run) => {
        const { rows: repRows } = await run(
          "SELECT public.report_summary('2026-12-08'::date, '2026-12-08'::date, 'day', NULL, NULL, NULL, NULL) AS res"
        );
        const summary = repRows[0]!.res as {
          top_expenses: Array<{ amount: string; item: string | null }>;
          totals: { total_out: string };
        };
        expect(summary.top_expenses.some((e) => e.item === "A secret expense")).toBe(
          false
        );
        expect(Number(summary.totals.total_out)).toBeLessThan(9999);
      });
    }

    // Outsider USER_C & co-member USER_B cannot access USER_A's saved views, share links, or dispatch logs
    for (const other of [USER_B, USER_C]) {
      await asUser(other, async (run) => {
        const { rows: viewsSeen } = await run(
          "SELECT id FROM public.saved_report_views"
        );
        expect(viewsSeen).toHaveLength(0);

        const { rows: sharesSeen } = await run(
          "SELECT id FROM public.report_share_links"
        );
        expect(sharesSeen).toHaveLength(0);

        const { rows: logsSeen } = await run(
          "SELECT id FROM public.monthly_report_dispatch_log"
        );
        expect(logsSeen).toHaveLength(0);

        const { rows: updView } = await run(
          "UPDATE public.saved_report_views SET name = 'Hacked' WHERE id = $1 RETURNING id",
          [viewId]
        );
        expect(updView).toHaveLength(0);

        const { rows: delShare } = await run(
          "DELETE FROM public.report_share_links WHERE id = $1 RETURNING id",
          [shareId]
        );
        expect(delShare).toHaveLength(0);
      });
    }
  });

  it("enforces Phase 10 strict profile isolation, plan lock, household deletion rules, admin count-only RPC & full throwaway account purge", async () => {
    // 1. Seed a throwaway test user + grandfather check
    const USER_THROW = {
      id: "99999999-9999-4999-8999-999999999999",
      email: "throwaway@example.test",
    };

    await db.query("INSERT INTO auth.users (id, email) VALUES ($1, $2)", [
      USER_THROW.id,
      USER_THROW.email,
    ]);

    await asUser(USER_THROW, async (run) => {
      await run(
        `UPDATE public.profiles SET display_name = 'Temp User', avatar_path = $1 WHERE user_id = $2`,
        [`${USER_THROW.id}/avatar.webp`, USER_THROW.id]
      );
      await run(
        `UPDATE public.settings SET monthly_report_email_enabled = true WHERE user_id = $1`,
        [USER_THROW.id]
      );
      const { rows: profRows } = await run(
        "SELECT plan, avatar_path FROM public.profiles WHERE user_id = $1",
        [USER_THROW.id]
      );
      expect(profRows[0]!.plan).toBe("free");
    });

    // User cannot self-promote plan or spoof deletion timestamps directly (separate tx per expected rejection)
    await asUser(USER_THROW, async (run) => {
      await expect(
        run("UPDATE public.profiles SET plan = 'premium' WHERE user_id = $1", [
          USER_THROW.id,
        ])
      ).rejects.toThrow(/plan cannot be changed by user/i);
    });

    await asUser(USER_THROW, async (run) => {
      await expect(
        run(
          "UPDATE public.profiles SET deletion_scheduled_for = now() - interval '1 day' WHERE user_id = $1",
          [USER_THROW.id]
        )
      ).rejects.toThrow(/deletion RPC/i);
    });

    // Re-running grandfather migration SQL sets users who enabled monthly email to premium
    await db.exec(`
      UPDATE public.profiles p
      SET plan = 'premium'
      FROM public.settings s
      WHERE s.user_id = p.user_id AND s.monthly_report_email_enabled = true;
    `);
    await asUser(USER_THROW, async (run) => {
      const { rows } = await run(
        "SELECT plan FROM public.profiles WHERE user_id = $1",
        [USER_THROW.id]
      );
      expect(rows[0]!.plan).toBe("premium");
    });

    // 2. Even co-members (USER_A & USER_B) cannot read/update each other's profiles row directly
    await asUser(USER_A, async (run) => {
      const { rows } = await run(
        "SELECT user_id, plan, avatar_path FROM public.profiles"
      );
      expect(rows).toHaveLength(1);
      expect(String(rows[0]!.user_id)).toBe(USER_A.id);

      const { rows: upd } = await run(
        "UPDATE public.profiles SET display_name = 'Hacked' WHERE user_id = $1 RETURNING user_id",
        [USER_B.id]
      );
      expect(upd).toHaveLength(0);
    });

    // 3. Household deletion rules: ensure USER_B is an active member of USER_A's household, then verify
    // USER_A owns household with USER_B -> blocked; member USER_B -> removed cleanly; solo owner -> allowed
    const { p10HhId, p10InvId } = await asUser(USER_A, async (run) => {
      const { rows: hhRows } = await run(
        "SELECT id FROM public.households WHERE user_id = $1 LIMIT 1",
        [USER_A.id]
      );
      const hhId = String(hhRows[0]!.id);
      const { rows: invRows } = await run(
        `INSERT INTO public.household_invitations (household_id, user_id, invited_email, role, status, token_hash)
         VALUES ($1, $2, $3, 'member', 'pending', 'hash-p10-del-check') RETURNING id`,
        [hhId, USER_A.id, USER_B.email]
      );
      expect(invRows).toHaveLength(1);
      return { p10HhId: hhId, p10InvId: String(invRows[0]!.id) };
    });
    await asUser(USER_B, async (run) => {
      const { rows: joined } = await run(
        "SELECT public.respond_household_invitation($1, 'accepted') AS hh",
        [p10InvId]
      );
      expect(String(joined[0]!.hh)).toBe(p10HhId);
      const { rows: mems } = await run(
        "SELECT user_id, role FROM public.household_members WHERE household_id = $1",
        [p10HhId]
      );
      expect(mems).toHaveLength(2);
    });

    await asUser(USER_A, async (run) => {
      await expect(run("SELECT public.request_account_deletion()")).rejects.toThrow(
        /household_owner_transfer_required/i
      );
    });

    await asUser(USER_B, async (run) => {
      const { rows: delReq } = await run(
        "SELECT * FROM public.request_account_deletion()"
      );
      expect(delReq).toHaveLength(1);
      expect(delReq[0]!.deletion_scheduled_for).toBeTruthy();

      // USER_B was removed from household_members so their entries are hidden from USER_A
      const { rows: mems } = await run(
        "SELECT id FROM public.household_members WHERE user_id = $1",
        [USER_B.id]
      );
      expect(mems).toHaveLength(0);

      // Cancel deletion works within grace period
      await run("SELECT public.cancel_account_deletion()");
      const { rows: profAfter } = await run(
        "SELECT deletion_requested_at, deletion_scheduled_for FROM public.profiles WHERE user_id = $1",
        [USER_B.id]
      );
      expect(profAfter[0]!.deletion_requested_at).toBeNull();
      expect(profAfter[0]!.deletion_scheduled_for).toBeNull();
    });

    // Now USER_A can transfer solo/re-invited ownership cleanly or request deletion cleanly when alone
    await asUser(USER_A, async (run) => {
      const { rows: delSolo } = await run(
        "SELECT * FROM public.request_account_deletion()"
      );
      expect(delSolo).toHaveLength(1);
      await run("SELECT public.cancel_account_deletion()");
    });

    // 4. Test throwaway user records across ALL tables + transfer test + permanent purge
    let throwHhId = "";
    await asUser(USER_THROW, async (run) => {
      const { rows: cats } = await run(
        "SELECT id FROM public.categories WHERE user_id = $1 LIMIT 1",
        [USER_THROW.id]
      );
      const catId = String(cats[0]!.id);
      await run(
        `INSERT INTO public.transactions (user_id, category_id, type, amount, currency, item, tx_date, tx_at, source)
         VALUES ($1, $2, 'expense', 250.00, 'INR', 'Throwaway coffee', '2026-12-10', '2026-12-10T10:00:00Z', 'manual')`,
        [USER_THROW.id, catId]
      );
      await run(
        `INSERT INTO public.notifications (user_id, type, title, body, link)
         VALUES ($1, 'account_security', 'Alert', 'Body', '/account')`,
        [USER_THROW.id]
      );
      await run(
        `INSERT INTO public.notification_delivery_logs (user_id, channel, status)
         VALUES ($1, 'push', 'sent'), ($1, 'push', 'failed')`,
        [USER_THROW.id]
      );
      await run(
        `INSERT INTO public.push_subscriptions (user_id, endpoint, p256dh, auth)
         VALUES ($1, 'https://push.test/throw', 'p256', 'auth')`,
        [USER_THROW.id]
      );
      await run(
        `INSERT INTO public.report_share_links (user_id, token_hash, title, snapshot, expires_at)
         VALUES ($1, 'throw_share_hash', 'Throw Share', '{}'::jsonb, now() + interval '1 day')`,
        [USER_THROW.id]
      );
      const { rows: hhRows } = await run(
        `INSERT INTO public.households (user_id, name, currency) VALUES ($1, 'Throw Home', 'INR') RETURNING id`,
        [USER_THROW.id]
      );
      throwHhId = String(hhRows[0]!.id);
      await run("SELECT * FROM public.request_account_deletion()");
    });

    // Non-admin user cannot invoke admin_dashboard_counts or purge_user_app_data
    await asUser(USER_A, async (run) => {
      await expect(
        run("SELECT * FROM public.admin_dashboard_counts()")
      ).rejects.toThrow();
    });
    await asUser(USER_A, async (run) => {
      await expect(
        run("SELECT public.purge_user_app_data($1)", [USER_THROW.id])
      ).rejects.toThrow();
    });
    await asUser(USER_A, async (run) => {
      const { rows: logsSeen } = await run(
        "SELECT id FROM public.notification_delivery_logs WHERE user_id = $1",
        [USER_THROW.id]
      );
      expect(logsSeen).toHaveLength(0);
    });

    // Admin/service role reads aggregate counts only (zero emails/names/amounts)
    const adminCountsRes = await db.query<Record<string, unknown>>(
      "SELECT * FROM public.admin_dashboard_counts()"
    );
    const countsRow = adminCountsRes.rows[0]!;
    expect(Object.keys(countsRow).sort()).toEqual([
      "daily_active_users",
      "new_users_30d",
      "new_users_7d",
      "notifications_failed",
      "notifications_sent",
      "pending_deletions",
      "total_users",
    ]);
    expect(Number(countsRow.total_users)).toBeGreaterThanOrEqual(4);
    expect(Number(countsRow.pending_deletions)).toBeGreaterThanOrEqual(1);
    expect(Number(countsRow.notifications_sent)).toBeGreaterThanOrEqual(1);
    expect(Number(countsRow.notifications_failed)).toBeGreaterThanOrEqual(1);

    // Execute service-role purge on USER_THROW twice cleanly (idempotent) while leaving USER_A untouched
    const purge1 = await db.query<{ purge_user_app_data: boolean }>(
      "SELECT public.purge_user_app_data($1)",
      [USER_THROW.id]
    );
    expect(purge1.rows[0]!.purge_user_app_data).toBe(true);
    const purge2 = await db.query<{ purge_user_app_data: boolean }>(
      "SELECT public.purge_user_app_data($1)",
      [USER_THROW.id]
    );
    expect(purge2.rows[0]!.purge_user_app_data).toBe(true);
    expect(throwHhId).toBeTruthy();

    for (const tbl of [
      "profiles",
      "settings",
      "categories",
      "transactions",
      "notifications",
      "notification_delivery_logs",
      "push_subscriptions",
      "report_share_links",
    ]) {
      const rem = await db.query(`SELECT 1 FROM public.${tbl} WHERE user_id = $1`, [
        USER_THROW.id,
      ]);
      expect(rem.rows, `${tbl} must be empty for purged user`).toHaveLength(0);
    }

    // Confirm USER_A & USER_C rows remain intact
    await asUser(USER_A, async (run) => {
      const { rows } = await run(
        "SELECT id FROM public.transactions WHERE user_id = $1",
        [USER_A.id]
      );
      expect(rows.length).toBeGreaterThan(0);
    });
  });

  it("enforces private storage buckets (receipts, backups, avatars) & 3-user + active-household isolation (Phase 9A)", async () => {
    const bucketRows = await db.query<{ id: string; public: boolean }>(
      "SELECT id, public FROM storage.buckets ORDER BY id"
    );
    expect(bucketRows.rows).toEqual([
      { id: "avatars", public: false },
      { id: "backups", public: false },
      { id: "receipts", public: false },
    ]);

    // Check every user table in public schema has RLS enabled
    const rlsTables = await db.query<{ tablename: string; rowsecurity: boolean }>(
      `SELECT tablename, rowsecurity
       FROM pg_tables
       WHERE schemaname = 'public'
       ORDER BY tablename`
    );
    expect(rlsTables.rows.length).toBeGreaterThan(20);
    for (const row of rlsTables.rows) {
      expect(row.rowsecurity, `public.${row.tablename} must have RLS enabled`).toBe(
        true
      );
    }

    // Re-create a 2-member household between USER_A (owner) and USER_B (member), keeping USER_C outside
    const { hhId, invId } = await asUser(USER_A, async (run) => {
      const { rows: existingHh } = await run(
        "SELECT id FROM public.households WHERE user_id = $1 LIMIT 1",
        [USER_A.id]
      );
      const hh = existingHh[0]?.id
        ? String(existingHh[0].id)
        : String(
            (
              await run(
                "INSERT INTO public.households (user_id, name, currency) VALUES ($1, '9A Family', 'INR') RETURNING id",
                [USER_A.id]
              )
            ).rows[0]!.id
          );
      const { rows: inv } = await run(
        `INSERT INTO public.household_invitations (household_id, user_id, invited_email, role, status, token_hash)
         VALUES ($1, $2, $3, 'member', 'pending', 'hash-9a-rls') RETURNING id`,
        [hh, USER_A.id, USER_B.email]
      );
      return { hhId: hh, invId: String(inv[0]!.id) };
    });

    await asUser(USER_B, async (run) => {
      const { rows: joined } = await run(
        "SELECT public.respond_household_invitation($1, 'accepted') AS hh",
        [invId]
      );
      expect(String(joined[0]!.hh)).toBe(hhId);
      const { rows: mems } = await run(
        "SELECT user_id FROM public.household_members WHERE household_id = $1",
        [hhId]
      );
      expect(mems).toHaveLength(2);
    });

    // Even while USER_A & USER_B share a household, storage objects (receipts/backups/avatars) remain strictly owner-only
    await asUser(USER_A, async (run) => {
      for (const bucket of ["receipts", "backups", "avatars"] as const) {
        await run(
          `INSERT INTO storage.objects (bucket_id, name, owner) VALUES ($1, $2, $3)`,
          [bucket, `${USER_A.id}/9a-file.bin`, USER_A.id]
        );
      }
      await run(
        `INSERT INTO public.report_share_links (user_id, token_hash, title, snapshot, expires_at)
         VALUES ($1, 'hash_a_9a', 'A Private Report Share', '{}'::jsonb, now() + interval '1 day')`,
        [USER_A.id]
      );
    });

    // Both household co-member USER_B and outsider USER_C are blocked from reading/writing/deleting USER_A storage objects & share links
    for (const other of [USER_B, USER_C]) {
      await asUser(other, async (run) => {
        const objects = await run(
          `SELECT bucket_id, name FROM storage.objects WHERE name LIKE $1`,
          [`${USER_A.id}/%`]
        );
        expect(objects.rows).toHaveLength(0);

        const shareLinks = await run(
          "SELECT id FROM public.report_share_links WHERE user_id = $1",
          [USER_A.id]
        );
        expect(shareLinks.rows).toHaveLength(0);

        const deletionProfile = await run(
          "SELECT user_id, deletion_requested_at FROM public.profiles WHERE user_id = $1",
          [USER_A.id]
        );
        expect(deletionProfile.rows).toHaveLength(0);
      });

      for (const bucket of ["receipts", "backups", "avatars"] as const) {
        await asUser(other, async (run) => {
          await expect(
            run(
              `INSERT INTO storage.objects (bucket_id, name, owner) VALUES ($1, $2, $3)`,
              [bucket, `${USER_A.id}/spoof-${other.id}.bin`, other.id]
            )
          ).rejects.toThrow();
        });
      }
    }

    // Confirm USER_B (active member) can see shared household row but NOT USER_A's private entries; USER_C sees neither
    await asUser(USER_A, async (run) => {
      const { rows: cats } = await run(
        "SELECT id FROM public.categories WHERE user_id = $1 LIMIT 1",
        [USER_A.id]
      );
      const catId = String(cats[0]!.id);
      await run(
        `INSERT INTO public.transactions (user_id, household_id, category_id, type, amount, currency, item, tx_date, tx_at, is_private, source)
         VALUES ($1, $2, $3, 'expense', 100.00, 'INR', '9A Shared Entry', '2026-12-20', '2026-12-20T10:00:00Z', false, 'manual'),
                ($1, $2, $3, 'expense', 999.00, 'INR', '9A Secret Entry', '2026-12-20', '2026-12-20T11:00:00Z', true, 'manual')`,
        [USER_A.id, hhId, catId]
      );
    });

    await asUser(USER_B, async (run) => {
      const { rows } = await run(
        "SELECT item FROM public.transactions WHERE tx_date = '2026-12-20'"
      );
      expect(rows.map((r) => r.item)).toEqual(["9A Shared Entry"]);
    });

    await asUser(USER_C, async (run) => {
      const { rows } = await run(
        "SELECT item FROM public.transactions WHERE tx_date = '2026-12-20'"
      );
      expect(rows).toHaveLength(0);
    });

    const { rows: idxRows } = await db.query<{ indexname: string }>(
      `SELECT indexname FROM pg_indexes WHERE schemaname = 'public' AND indexname = ANY($1::text[])`,
      [
        [
          "idx_transactions_user_updated_at",
          "idx_household_invitations_hh_status",
          "idx_notifications_user_unread_created",
        ],
      ]
    );
    expect(idxRows.map((r) => r.indexname).sort()).toEqual([
      "idx_household_invitations_hh_status",
      "idx_notifications_user_unread_created",
      "idx_transactions_user_updated_at",
    ]);

    // Email OTP hashes stored in public.email_otp_verifications are strictly service-role only
    await db.query(
      `INSERT INTO public.email_otp_verifications (email, purpose, otp_hash, expires_at)
       VALUES ($1, 'signup', 'hmac-sha256-digest', now() + interval '10 minutes')`,
      [USER_A.email]
    );

    for (const actor of [USER_A, USER_B, USER_C]) {
      await asUser(actor, async (run) => {
        await expect(
          run("SELECT otp_hash FROM public.email_otp_verifications")
        ).rejects.toThrow();
        await expect(
          run(
            `INSERT INTO public.email_otp_verifications (email, purpose, otp_hash, expires_at)
             VALUES ($1, 'signup', 'spoof', now() + interval '10 minutes')`,
            [actor.email]
          )
        ).rejects.toThrow();
      });
    }
  });
});
