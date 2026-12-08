import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  createAppUnlockToken,
  createPinResetToken,
  hashPin,
  isAppUnlockTokenValid,
  isPinResetTokenValid,
  verifyPin,
} from "@/lib/security/pin";
import {
  uint8ArrayToBase64Url,
  verifyWebAuthnAssertionSignature,
} from "@/lib/security/webauthn";
import {
  BACKUP_RETENTION_LIMIT,
  buildWorkspaceBackupJson,
  generateWorkspaceBackupExcelBuffer,
  parseWorkspaceBackupFile,
  prepareBackupRestorePreview,
} from "@/lib/backup/backup";
import {
  computePeriodTotals,
  filterTransactionsByMember,
} from "@/lib/dashboard/aggregations";
import {
  deleteAllDataSchema,
  householdCreateSchema,
  householdInviteSchema,
  householdRespondInviteSchema,
  pinConfigUpdateSchema,
  pinSetupSchema,
} from "@/lib/validation/phase6";
import { GET as weeklyBackupCronGet } from "@/app/api/cron/weekly-backup/route";
import type { BudgetRecord, SavingsGoalRecord } from "@/lib/decisions/types";
import type { LocalCategory, LocalShortcut, LocalTransaction } from "@/lib/offline/db";

const USER_A = "11111111-1111-4111-8111-111111111111";
const USER_B = "22222222-2222-4222-8222-222222222222";
const HOUSEHOLD_ID = "99999999-9999-4999-8999-999999999999";
const CAT_FOOD = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

describe("Phase 6 — App Lock PIN hashing, tokens & WebAuthn verification", () => {
  it("hashes PINs with random scrypt salt and never stores plain text", () => {
    const pin = "258044";
    const hash1 = hashPin(pin);
    const hash2 = hashPin(pin);

    expect(hash1).toMatch(/^scrypt\$[0-9a-f]{32}\$[0-9a-f]{64}$/);
    expect(hash2).not.toBe(hash1);
    expect(hash1).not.toContain(pin);

    expect(verifyPin(pin, hash1)).toBe(true);
    expect(verifyPin(pin, hash2)).toBe(true);
    expect(verifyPin("258045", hash1)).toBe(false);
    expect(verifyPin("", hash1)).toBe(false);
    expect(verifyPin(pin, "plain:258044")).toBe(false);
    expect(verifyPin(pin, null)).toBe(false);
  });

  it("creates and validates signed app-unlock & forgot-PIN reset tokens bound to userId", () => {
    const unlockTok = createAppUnlockToken(USER_A, 300);
    expect(isAppUnlockTokenValid(unlockTok, USER_A)).toBe(true);
    expect(isAppUnlockTokenValid(unlockTok, USER_B)).toBe(false);
    expect(isAppUnlockTokenValid(`${unlockTok}x`, USER_A)).toBe(false);

    const resetTok = createPinResetToken(USER_A, 300);
    expect(isPinResetTokenValid(resetTok, USER_A)).toBe(true);
    expect(isPinResetTokenValid(resetTok, USER_B)).toBe(false);
  });

  it("verifies ES256 WebAuthn assertion signatures using stored SPKI public key", () => {
    const { publicKey, privateKey } = crypto.generateKeyPairSync("ec", {
      namedCurve: "P-256",
    });
    const spkiBase64 = publicKey
      .export({ format: "der", type: "spki" })
      .toString("base64");
    const challenge = uint8ArrayToBase64Url(crypto.randomBytes(32));

    const rpIdHash = crypto.createHash("sha256").update("localhost").digest();
    const flags = Buffer.from([0x01]); // UP = 1
    const signCount = Buffer.from([0, 0, 0, 1]);
    const authData = Buffer.concat([rpIdHash, flags, signCount]);

    const clientDataBytes = Buffer.from(
      JSON.stringify({
        type: "webauthn.get",
        challenge,
        origin: "https://localhost:3000",
      }),
      "utf8"
    );
    const clientDataHash = crypto.createHash("sha256").update(clientDataBytes).digest();
    const signedData = Buffer.concat([authData, clientDataHash]);
    const signature = crypto.sign("sha256", signedData, privateKey);

    expect(
      verifyWebAuthnAssertionSignature({
        publicKeySpkiBase64: spkiBase64,
        authenticatorDataB64Url: uint8ArrayToBase64Url(authData),
        clientDataJSONB64Url: uint8ArrayToBase64Url(clientDataBytes),
        signatureB64Url: uint8ArrayToBase64Url(signature),
        expectedChallenge: challenge,
      })
    ).toBe(true);

    // Wrong challenge fails immediately
    expect(
      verifyWebAuthnAssertionSignature({
        publicKeySpkiBase64: spkiBase64,
        authenticatorDataB64Url: uint8ArrayToBase64Url(authData),
        clientDataJSONB64Url: uint8ArrayToBase64Url(clientDataBytes),
        signatureB64Url: uint8ArrayToBase64Url(signature),
        expectedChallenge: "wrong-challenge",
      })
    ).toBe(false);
  });
});

describe("Phase 6 — Backup JSON & Excel Export, Restore Deduplication & Cloud Cron", () => {
  const categories: LocalCategory[] = [
    {
      id: CAT_FOOD,
      user_id: USER_A,
      household_id: null,
      system_key: "food",
      name: "Food",
      is_custom_name: false,
      icon: "utensils",
      type: "expense",
      is_hidden: false,
      sort_order: 1,
      updated_at: "2026-12-01T00:00:00.000Z",
    },
  ];
  const txExisting: LocalTransaction = {
    id: "33333333-3333-4333-8333-333333333331",
    user_id: USER_A,
    household_id: null,
    category_id: CAT_FOOD,
    type: "expense",
    amount: "240.00",
    currency: "INR",
    item: "Lunch Combo",
    note: null,
    tx_date: "2026-12-07",
    tx_at: "2026-12-07T07:00:00.000Z",
    need_want: "need",
    is_private: false,
    source: "manual",
    client_tx_id: "client-1",
    recurring_rule_id: null,
    created_at: "2026-12-07T07:00:00.000Z",
    updated_at: "2026-12-07T07:00:00.000Z",
    deleted_at: null,
  };
  const txNew: LocalTransaction = {
    ...txExisting,
    id: "33333333-3333-4333-8333-333333333332",
    amount: "120.00",
    item: "Evening Tea",
    client_tx_id: "client-2",
  };
  const shortcuts: LocalShortcut[] = [];
  const budgets: BudgetRecord[] = [
    {
      id: "44444444-4444-4444-8444-444444444441",
      user_id: USER_A,
      household_id: null,
      category_id: CAT_FOOD,
      amount: "5000.00",
      period: "monthly",
      alert_80_enabled: true,
      alert_100_enabled: true,
      is_private: false,
      created_at: "2026-12-01T00:00:00.000Z",
      updated_at: "2026-12-01T00:00:00.000Z",
    },
  ];
  const goals: SavingsGoalRecord[] = [
    {
      id: "55555555-5555-4555-8555-555555555551",
      user_id: USER_A,
      household_id: null,
      name: "Emergency Cushion",
      goal_type: "emergency_fund",
      target_amount: "30000.00",
      current_amount: "5000.00",
      target_date: "2027-06-01T00:00:00.000Z",
      leftover_split_pct: 50,
      is_private: false,
      is_archived: false,
      created_at: "2026-12-01T00:00:00.000Z",
      updated_at: "2026-12-01T00:00:00.000Z",
    },
  ];

  it("exports valid JSON and Excel (.xlsx) backups and parses both back cleanly", async () => {
    const backup = buildWorkspaceBackupJson({
      currency: "INR",
      categories,
      transactions: [txExisting, txNew],
      shortcuts,
      budgets,
      goals,
    });
    expect(backup.transactions).toHaveLength(2);
    expect(backup.budgets).toHaveLength(1);
    expect(backup.goals).toHaveLength(1);

    const jsonBuf = new TextEncoder().encode(JSON.stringify(backup)).buffer;
    const parsedJson = await parseWorkspaceBackupFile({
      fileName: "moneymate-backup.json",
      buffer: jsonBuf,
      defaultCurrency: "INR",
    });
    expect(parsedJson.transactions).toHaveLength(2);

    const xlsxBuf = await generateWorkspaceBackupExcelBuffer({
      backup,
      categories,
      locale: "en",
    });
    const parsedXlsx = await parseWorkspaceBackupFile({
      fileName: "moneymate-backup.xlsx",
      buffer: xlsxBuf,
      defaultCurrency: "INR",
    });
    expect(parsedXlsx.transactions).toHaveLength(2);
    expect(parsedXlsx.transactions.map((t) => t.item)).toContain("Evening Tea");
    expect(parsedXlsx.categories).toHaveLength(1);
  });

  it("restores missing entries with 0 duplicates on repeat restore", () => {
    const backup = buildWorkspaceBackupJson({
      currency: "INR",
      categories,
      transactions: [txExisting, txNew],
      shortcuts,
      budgets,
      goals,
    });

    const preview = prepareBackupRestorePreview({
      backup,
      existingTransactions: [txExisting],
      existingCategories: categories,
      existingShortcuts: [],
      existingGoals: goals,
      existingBudgets: budgets,
      currency: "INR",
    });

    expect(preview.transactionsDuplicatesCount).toBe(1);
    expect(preview.transactionsToAddCount).toBe(1);
    expect(preview.newTransactions[0]!.item).toBe("Evening Tea");
    expect(preview.categoriesToAddCount).toBe(0);
    expect(preview.budgetsToAddCount).toBe(0);
    expect(preview.goalsToAddCount).toBe(0);
  });

  it("enforces weekly retention limit = 4, omits vercel crons, and protects /api/cron/weekly-backup", async () => {
    expect(BACKUP_RETENTION_LIMIT).toBe(4);

    const vercelConfig = JSON.parse(
      fs.readFileSync(path.resolve(process.cwd(), "vercel.json"), "utf8")
    ) as Record<string, unknown>;
    expect(vercelConfig.crons).toBeUndefined();

    const unauthRes = await weeklyBackupCronGet(
      new Request("http://localhost:3000/api/cron/weekly-backup")
    );
    expect(unauthRes.status).toBe(401);
  });
});

describe("Phase 6 — Household Member Filter Parity & Validation Schemas", () => {
  const sample: LocalTransaction[] = [
    {
      id: "tx-a-shared",
      user_id: USER_A,
      household_id: HOUSEHOLD_ID,
      category_id: null,
      type: "expense",
      amount: "300.00",
      currency: "INR",
      item: "A Shared",
      note: null,
      tx_date: "2026-12-07",
      tx_at: "2026-12-07T08:00:00Z",
      need_want: "need",
      is_private: false,
      source: "manual",
      client_tx_id: "c1",
      recurring_rule_id: null,
      created_at: "2026-12-07T08:00:00Z",
      updated_at: "2026-12-07T08:00:00Z",
      deleted_at: null,
    },
    {
      id: "tx-a-private",
      user_id: USER_A,
      household_id: HOUSEHOLD_ID,
      category_id: null,
      type: "expense",
      amount: "700.00",
      currency: "INR",
      item: "A Private",
      note: null,
      tx_date: "2026-12-07",
      tx_at: "2026-12-07T09:00:00Z",
      need_want: "want",
      is_private: true,
      source: "manual",
      client_tx_id: "c2",
      recurring_rule_id: null,
      created_at: "2026-12-07T09:00:00Z",
      updated_at: "2026-12-07T09:00:00Z",
      deleted_at: null,
    },
    {
      id: "tx-b-shared",
      user_id: USER_B,
      household_id: HOUSEHOLD_ID,
      category_id: null,
      type: "income",
      amount: "1000.00",
      currency: "INR",
      item: "B Shared Salary",
      note: null,
      tx_date: "2026-12-07",
      tx_at: "2026-12-07T10:00:00Z",
      need_want: null,
      is_private: false,
      source: "manual",
      client_tx_id: "c3",
      recurring_rule_id: null,
      created_at: "2026-12-07T10:00:00Z",
      updated_at: "2026-12-07T10:00:00Z",
      deleted_at: null,
    },
    {
      id: "tx-b-private-leaked",
      user_id: USER_B,
      household_id: HOUSEHOLD_ID,
      category_id: null,
      type: "expense",
      amount: "9999.00",
      currency: "INR",
      item: "B Private",
      note: null,
      tx_date: "2026-12-07",
      tx_at: "2026-12-07T11:00:00Z",
      need_want: "want",
      is_private: true,
      source: "manual",
      client_tx_id: "c4",
      recurring_rule_id: null,
      created_at: "2026-12-07T11:00:00Z",
      updated_at: "2026-12-07T11:00:00Z",
      deleted_at: null,
    },
  ];

  it("filters member views accurately and never exposes co-member private entries in totals", () => {
    const allAsA = filterTransactionsByMember(sample, {
      viewerUserId: USER_A,
      memberFilter: "all",
    });
    expect(allAsA.map((t) => t.id)).toEqual([
      "tx-a-shared",
      "tx-a-private",
      "tx-b-shared",
    ]);
    const totalsAllA = computePeriodTotals({
      transactions: allAsA,
      currency: "INR",
    });
    expect(totalsAllA.income).toBe("1000.00");
    expect(totalsAllA.expense).toBe("1000.00");
    expect(totalsAllA.net).toBe("0.00");

    const meAsA = filterTransactionsByMember(sample, {
      viewerUserId: USER_A,
      memberFilter: "me",
    });
    expect(meAsA.map((t) => t.id)).toEqual(["tx-a-shared", "tx-a-private"]);

    const partnerBViewedByA = filterTransactionsByMember(sample, {
      viewerUserId: USER_A,
      memberFilter: USER_B,
    });
    expect(partnerBViewedByA.map((t) => t.id)).toEqual(["tx-b-shared"]);
  });

  it("validates Phase 6 Zod schemas strictly", () => {
    expect(pinSetupSchema.safeParse({ pin: "1234" }).success).toBe(true);
    expect(pinSetupSchema.safeParse({ pin: "123" }).success).toBe(false);
    expect(pinSetupSchema.safeParse({ pin: "abcd" }).success).toBe(false);
    expect(
      pinConfigUpdateSchema.safeParse({ app_lock_timeout_seconds: 900 }).success
    ).toBe(true);
    expect(
      pinConfigUpdateSchema.safeParse({ app_lock_timeout_seconds: 45 }).success
    ).toBe(false);

    expect(deleteAllDataSchema.safeParse({ confirmation: "DELETE" }).success).toBe(
      true
    );
    expect(deleteAllDataSchema.safeParse({ confirmation: "delete" }).success).toBe(
      false
    );

    expect(
      householdCreateSchema.safeParse({ name: "Family", currency: "inr" }).success
    ).toBe(true);
    expect(
      householdInviteSchema.safeParse({
        household_id: HOUSEHOLD_ID,
        email: "partner@example.com",
      }).success
    ).toBe(true);
    expect(
      householdRespondInviteSchema.safeParse({
        invitation_id: HOUSEHOLD_ID,
        decision: "accepted",
      }).success
    ).toBe(true);
  });
});
