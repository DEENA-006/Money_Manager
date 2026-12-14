import type { SupabaseClient } from "@supabase/supabase-js";
import { APP_CONFIG, type AppLocale } from "@/config/app";
import { buildWorkspaceBackupJson } from "@/lib/backup/backup";
import { normalizeUserPlan } from "@/lib/account/plan";
import type { BudgetRecord, SavingsGoalRecord } from "@/lib/decisions/types";
import { normalizeLocale, translate } from "@/lib/i18n";
import type { LocalCategory, LocalShortcut, LocalTransaction } from "@/lib/offline/db";

const CRON_BATCH_SIZE = 10;
const CRON_MAX_DURATION_MS = 20_000;
const DEFAULT_FROM_EMAIL =
  process.env.RESEND_FROM_EMAIL?.trim() || "Money Manager <noreply@resend.dev>";

export type DeletionEmailEvent = "requested" | "cancelled" | "completed";

export type AccountDeletionEmailSender = (params: {
  to: string;
  subject: string;
  html: string;
  text: string;
}) => Promise<boolean>;

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Best-effort Resend email helper for deletion lifecycle events.
 * Fails quietly when RESEND_API_KEY is unset or delivery encounters an error.
 */
export async function sendResendAccountNotice(params: {
  to: string;
  subject: string;
  html: string;
  text: string;
}): Promise<boolean> {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  if (!apiKey || !params.to) return false;

  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: DEFAULT_FROM_EMAIL,
        to: [params.to],
        subject: params.subject,
        html: params.html,
        text: params.text,
      }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function notifyAccountDeletionLifecycleEmail(params: {
  email: string | null | undefined;
  locale?: string | null;
  event: DeletionEmailEvent;
  scheduledFor?: string | null;
  sender?: AccountDeletionEmailSender;
}): Promise<boolean> {
  if (!params.email) return false;
  const locale = normalizeLocale(params.locale);
  const sender = params.sender ?? sendResendAccountNotice;
  const dateLabel = params.scheduledFor ? params.scheduledFor.slice(0, 10) : "";

  const subjectKey =
    params.event === "requested"
      ? "account.emails.deletionRequestedSubject"
      : params.event === "cancelled"
        ? "account.emails.deletionCancelledSubject"
        : "account.emails.deletionCompletedSubject";

  const bodyKey =
    params.event === "requested"
      ? "account.emails.deletionRequestedBody"
      : params.event === "cancelled"
        ? "account.emails.deletionCancelledBody"
        : "account.emails.deletionCompletedBody";

  const subject = translate(locale, subjectKey);
  const body = translate(locale, bodyKey, { date: dateLabel });
  const html = `<div style="font-family:system-ui,-apple-system,sans-serif;max-width:520px;margin:0 auto;padding:20px;color:#112217;"><h2 style="margin:0 0 10px;">${escapeHtml(
    subject
  )}</h2><p style="margin:0;color:#4B5C52;line-height:1.5;">${escapeHtml(
    body
  )}</p></div>`;

  return sender({
    to: params.email,
    subject,
    html,
    text: `${subject}\n\n${body}`,
  }).catch(() => false);
}

/**
 * Deletes every file stored inside a user's folder (`${userId}/...`) across
 * private buckets ('receipts', 'backups', 'avatars'), ignoring missing files cleanly.
 */
export async function removeUserStorageFolders(
  client: SupabaseClient,
  userId: string
): Promise<number> {
  const buckets = ["receipts", "backups", "avatars"] as const;
  let removedFiles = 0;

  for (const bucket of buckets) {
    try {
      const collected = new Set<string>();
      const queue = [userId];
      while (queue.length > 0) {
        const prefix = queue.shift()!;
        const { data: items } = await client.storage.from(bucket).list(prefix, {
          limit: 1000,
        });
        for (const item of items ?? []) {
          if (!item?.name) continue;
          const fullPath = `${prefix}/${item.name}`;
          if (item.id === null || item.metadata === null) {
            queue.push(fullPath);
          } else {
            collected.add(fullPath);
          }
        }
      }

      const [recRes, backRes, profRes] = await Promise.all([
        bucket === "receipts"
          ? client
              .from("transaction_receipts")
              .select("storage_path")
              .eq("user_id", userId)
          : Promise.resolve({ data: [] as { storage_path: string }[] }),
        bucket === "backups"
          ? client.from("user_backups").select("storage_path").eq("user_id", userId)
          : Promise.resolve({ data: [] as { storage_path: string }[] }),
        bucket === "avatars"
          ? client
              .from("profiles")
              .select("avatar_path")
              .eq("user_id", userId)
              .maybeSingle()
          : Promise.resolve({ data: null as { avatar_path?: string | null } | null }),
      ]);

      for (const row of recRes.data ?? []) {
        if (row.storage_path) collected.add(String(row.storage_path));
      }
      for (const row of backRes.data ?? []) {
        if (row.storage_path) collected.add(String(row.storage_path));
      }
      if (profRes.data?.avatar_path) {
        collected.add(String(profRes.data.avatar_path));
      }

      const paths = Array.from(collected);
      for (let i = 0; i < paths.length; i += 100) {
        const chunk = paths.slice(i, i + 100);
        const { error } = await client.storage.from(bucket).remove(chunk);
        if (!error) removedFiles += chunk.length;
      }
    } catch {
      // Storage bucket may be unprovisioned in unit harnesses; continue cleanup safely
    }
  }

  return removedFiles;
}

/**
 * Permanently deletes a single user's storage objects, database rows, and Auth account.
 * Safe to execute repeatedly (idempotent) if a previous run partially completed.
 */
export async function purgeSingleUserAccount(params: {
  admin: SupabaseClient;
  userId: string;
  emailSender?: AccountDeletionEmailSender;
}): Promise<{ ok: boolean; reason?: "household_owner" | "error" }> {
  const { admin, userId, emailSender } = params;

  try {
    const [profileRes, settingsRes, hhOwnerRes] = await Promise.all([
      admin
        .from("profiles")
        .select("email, deletion_scheduled_for")
        .eq("user_id", userId)
        .maybeSingle(),
      admin.from("settings").select("language").eq("user_id", userId).maybeSingle(),
      admin
        .from("household_members")
        .select("household_id, role")
        .eq("user_id", userId)
        .maybeSingle(),
    ]);

    if (hhOwnerRes.data?.role === "owner") {
      const { count } = await admin
        .from("household_members")
        .select("id", { count: "exact", head: true })
        .eq("household_id", hhOwnerRes.data.household_id)
        .neq("user_id", userId);

      if ((count ?? 0) > 0) {
        return { ok: false, reason: "household_owner" };
      }
    }

    let targetEmail =
      typeof profileRes.data?.email === "string" ? profileRes.data.email : null;
    if (!targetEmail) {
      const authLookup = await admin.auth.admin.getUserById(userId).catch(() => null);
      targetEmail = authLookup?.data?.user?.email ?? null;
    }

    await removeUserStorageFolders(admin, userId);

    const { error: purgeErr } = await admin.rpc("purge_user_app_data", {
      p_target_user_id: userId,
    });
    if (purgeErr) {
      return { ok: false, reason: "error" };
    }

    const { error: authDelErr } = await admin.auth.admin.deleteUser(userId);
    if (
      authDelErr &&
      authDelErr.status !== 404 &&
      !authDelErr.message?.toLowerCase().includes("not found")
    ) {
      return { ok: false, reason: "error" };
    }

    await notifyAccountDeletionLifecycleEmail({
      email: targetEmail,
      locale:
        (settingsRes.data?.language as string | null) ?? APP_CONFIG.defaultLanguage,
      event: "completed",
      sender: emailSender,
    });

    return { ok: true };
  } catch {
    return { ok: false, reason: "error" };
  }
}

export async function runAccountDeletionsCron(params: {
  admin: SupabaseClient;
  now?: Date;
  maxDurationMs?: number;
  emailSender?: AccountDeletionEmailSender;
}): Promise<{
  checked: number;
  deleted: number;
  skipped: number;
  failed: number;
  stoppedEarly: boolean;
}> {
  const startMs = Date.now();
  const maxDurationMs = params.maxDurationMs ?? CRON_MAX_DURATION_MS;
  const nowIso = (params.now ?? new Date()).toISOString();

  let checked = 0;
  let deleted = 0;
  let skipped = 0;
  let failed = 0;
  let stoppedEarly = false;

  const { data: dueProfiles, error } = await params.admin
    .from("profiles")
    .select("user_id")
    .not("deletion_requested_at", "is", null)
    .not("deletion_scheduled_for", "is", null)
    .lte("deletion_scheduled_for", nowIso)
    .order("deletion_scheduled_for", { ascending: true })
    .limit(CRON_BATCH_SIZE);

  if (error || !dueProfiles || dueProfiles.length === 0) {
    return { checked, deleted, skipped, failed, stoppedEarly };
  }

  for (const row of dueProfiles) {
    if (Date.now() - startMs >= maxDurationMs) {
      stoppedEarly = true;
      break;
    }

    checked += 1;
    const outcome = await purgeSingleUserAccount({
      admin: params.admin,
      userId: String(row.user_id),
      emailSender: params.emailSender,
    });
    if (outcome.ok) {
      deleted += 1;
    } else if (outcome.reason === "household_owner") {
      skipped += 1;
    } else {
      failed += 1;
    }
  }

  return { checked, deleted, skipped, failed, stoppedEarly };
}

export interface FullAccountExportPayload {
  version: 2;
  exportedAt: string;
  currency: string;
  profile: {
    user_id: string;
    email: string | null;
    display_name: string | null;
    plan: "free" | "premium";
    created_at: string | null;
  };
  settings: Record<string, unknown> | null;
  categories: ReturnType<typeof buildWorkspaceBackupJson>["categories"];
  transactions: ReturnType<typeof buildWorkspaceBackupJson>["transactions"];
  shortcuts: ReturnType<typeof buildWorkspaceBackupJson>["shortcuts"];
  budgets: ReturnType<typeof buildWorkspaceBackupJson>["budgets"];
  goals: ReturnType<typeof buildWorkspaceBackupJson>["goals"];
  planned_expenses: Array<Record<string, unknown>>;
  loans: Array<Record<string, unknown>>;
  loan_rate_changes: Array<Record<string, unknown>>;
  bills_dues: Array<Record<string, unknown>>;
  saved_report_views: Array<Record<string, unknown>>;
  recurring_rules: Array<Record<string, unknown>>;
  daily_logs: Array<Record<string, unknown>>;
}

export async function collectFullAccountExportForUser(
  supabase: SupabaseClient,
  userId: string,
  authEmail: string | null
): Promise<{
  payload: FullAccountExportPayload;
  rawCategories: LocalCategory[];
  locale: AppLocale;
}> {
  const [
    profileRes,
    settingsRes,
    catsRes,
    txRes,
    scRes,
    budgetsRes,
    goalsRes,
    plannedRes,
    loansRes,
    rateRes,
    duesRes,
    viewsRes,
    recRes,
    dailyRes,
  ] = await Promise.all([
    supabase
      .from("profiles")
      .select("user_id, email, display_name, plan, created_at")
      .eq("user_id", userId)
      .maybeSingle(),
    supabase.from("settings").select("*").eq("user_id", userId).maybeSingle(),
    supabase
      .from("categories")
      .select("*")
      .eq("user_id", userId)
      .order("sort_order", { ascending: true }),
    supabase
      .from("transactions")
      .select("*")
      .eq("user_id", userId)
      .is("deleted_at", null)
      .order("tx_date", { ascending: false }),
    supabase.from("shortcuts").select("*").eq("user_id", userId).is("deleted_at", null),
    supabase.from("budgets").select("*").eq("user_id", userId),
    supabase.from("savings_goals").select("*").eq("user_id", userId),
    supabase.from("planned_expenses").select("*").eq("user_id", userId),
    supabase.from("loans").select("*").eq("user_id", userId),
    supabase.from("loan_rate_changes").select("*").eq("user_id", userId),
    supabase.from("bills_dues").select("*").eq("user_id", userId),
    supabase.from("saved_report_views").select("*").eq("user_id", userId),
    supabase.from("recurring_rules").select("*").eq("user_id", userId),
    supabase.from("daily_logs").select("*").eq("user_id", userId),
  ]);

  const rawSettings = (settingsRes.data ?? null) as Record<string, unknown> | null;
  let sanitizedSettings: Record<string, unknown> | null = null;
  if (rawSettings) {
    const rest = { ...rawSettings };
    delete rest.app_lock_pin_hash;
    delete rest.telegram_chat_id;
    sanitizedSettings = rest;
  }

  const currency =
    (rawSettings?.currency as string | undefined) ?? APP_CONFIG.defaultCurrency;
  const locale = normalizeLocale(
    (rawSettings?.language as string | undefined) ?? APP_CONFIG.defaultLanguage
  );
  const rawCategories = (catsRes.data ?? []) as LocalCategory[];

  const coreBackup = buildWorkspaceBackupJson({
    currency,
    categories: rawCategories,
    transactions: (txRes.data ?? []) as LocalTransaction[],
    shortcuts: (scRes.data ?? []) as LocalShortcut[],
    budgets: (budgetsRes.data ?? []) as BudgetRecord[],
    goals: (goalsRes.data ?? []) as SavingsGoalRecord[],
  });

  const payload: FullAccountExportPayload = {
    version: 2,
    exportedAt: new Date().toISOString(),
    currency,
    profile: {
      user_id: userId,
      email: (profileRes.data?.email as string | null | undefined) ?? authEmail ?? null,
      display_name:
        (profileRes.data?.display_name as string | null | undefined) ?? null,
      plan: normalizeUserPlan(profileRes.data?.plan as string | null | undefined),
      created_at: (profileRes.data?.created_at as string | null | undefined) ?? null,
    },
    settings: sanitizedSettings,
    categories: coreBackup.categories,
    transactions: coreBackup.transactions,
    shortcuts: coreBackup.shortcuts,
    budgets: coreBackup.budgets,
    goals: coreBackup.goals,
    planned_expenses: (plannedRes.data ?? []) as Array<Record<string, unknown>>,
    loans: (loansRes.data ?? []) as Array<Record<string, unknown>>,
    loan_rate_changes: (rateRes.data ?? []) as Array<Record<string, unknown>>,
    bills_dues: (duesRes.data ?? []) as Array<Record<string, unknown>>,
    saved_report_views: (viewsRes.data ?? []) as Array<Record<string, unknown>>,
    recurring_rules: (recRes.data ?? []) as Array<Record<string, unknown>>,
    daily_logs: (dailyRes.data ?? []) as Array<Record<string, unknown>>,
  };

  return { payload, rawCategories, locale };
}

export async function generateFullAccountExportExcelBuffer(params: {
  exportData: FullAccountExportPayload;
  categories: LocalCategory[];
  locale?: AppLocale;
}): Promise<ArrayBuffer> {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  const catMap = new Map(params.categories.map((c) => [c.id, c.name]));

  const profSheet = wb.addWorksheet("Profile & Settings");
  profSheet.addRow(["Field", "Value"]);
  profSheet.addRow(["Email", params.exportData.profile.email ?? ""]);
  profSheet.addRow(["Display Name", params.exportData.profile.display_name ?? ""]);
  profSheet.addRow(["Plan", params.exportData.profile.plan]);
  profSheet.addRow(["Currency", params.exportData.currency]);
  if (params.exportData.settings) {
    profSheet.addRow(["Language", String(params.exportData.settings.language ?? "en")]);
    profSheet.addRow([
      "Timezone",
      String(params.exportData.settings.timezone ?? APP_CONFIG.defaultTimezone),
    ]);
  }

  const txSheet = wb.addWorksheet("Transactions");
  txSheet.addRow([
    "Date",
    "Type",
    "Amount",
    "Currency",
    "Category",
    "Item",
    "Note",
    "Need/Want",
    "Private",
  ]);
  for (const tx of params.exportData.transactions) {
    txSheet.addRow([
      tx.tx_date,
      tx.type,
      Number(tx.amount),
      tx.currency,
      tx.category_name ||
        (tx.category_id ? (catMap.get(tx.category_id) ?? "Others") : "Others"),
      tx.item ?? "",
      tx.note ?? "",
      tx.need_want ?? "",
      tx.is_private ? "yes" : "no",
    ]);
  }

  const catSheet = wb.addWorksheet("Categories");
  catSheet.addRow(["Name", "Type", "System Key", "Hidden"]);
  for (const cat of params.exportData.categories) {
    catSheet.addRow([
      cat.name,
      cat.type,
      cat.system_key ?? "",
      cat.is_hidden ? "yes" : "no",
    ]);
  }

  const budgetSheet = wb.addWorksheet("Budgets");
  budgetSheet.addRow(["Category", "Amount", "Period", "Private"]);
  for (const b of params.exportData.budgets) {
    budgetSheet.addRow([
      b.category_id ? (catMap.get(b.category_id) ?? "Others") : "Overall",
      Number(b.amount),
      b.period,
      b.is_private ? "yes" : "no",
    ]);
  }

  const goalSheet = wb.addWorksheet("Goals");
  goalSheet.addRow(["Name", "Type", "Target", "Saved", "Target Date", "Private"]);
  for (const g of params.exportData.goals) {
    goalSheet.addRow([
      g.name,
      g.goal_type,
      Number(g.target_amount),
      Number(g.current_amount),
      g.target_date ?? "",
      g.is_private ? "yes" : "no",
    ]);
  }

  const loansSheet = wb.addWorksheet("Loans & Dues");
  loansSheet.addRow(["Kind", "Name", "Amount / Outstanding", "Due Date", "Status"]);
  for (const l of params.exportData.loans) {
    loansSheet.addRow([
      "loan",
      String(l.name ?? l.lender_name ?? ""),
      Number(l.outstanding_balance ?? l.principal_amount ?? 0),
      String(l.due_date ?? ""),
      String(l.status ?? ""),
    ]);
  }
  for (const d of params.exportData.bills_dues) {
    loansSheet.addRow([
      "bill_due",
      String(d.name ?? ""),
      Number(d.amount ?? 0),
      String(d.due_date ?? ""),
      String(d.status ?? ""),
    ]);
  }

  const plannedSheet = wb.addWorksheet("Planned Expenses & Views");
  plannedSheet.addRow(["Kind", "Name", "Amount / Tab", "Date / Updated"]);
  for (const p of params.exportData.planned_expenses) {
    plannedSheet.addRow([
      "planned_expense",
      String(p.name ?? ""),
      Number(p.amount ?? 0),
      String(p.expected_date ?? ""),
    ]);
  }
  for (const v of params.exportData.saved_report_views) {
    plannedSheet.addRow([
      "saved_view",
      String(v.name ?? ""),
      String(v.tab ?? "month"),
      String(v.updated_at ?? ""),
    ]);
  }

  const buf = await wb.xlsx.writeBuffer();
  return buf as ArrayBuffer;
}
