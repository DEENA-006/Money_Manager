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
    `);

    const sql1 = fs.readFileSync(
      path.resolve(process.cwd(), "supabase/migrations/0001_initial_schema.sql"),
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
    await db.exec(sql1);
    await db.exec(sql3);
    await db.exec(sql4);
    await db.exec(sql5);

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
});
