import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import en from "@/messages/en.json";
import ta from "@/messages/ta.json";
import hi from "@/messages/hi.json";
import { translate } from "@/lib/i18n";
import {
  addWholeUnitsToDecimalString,
  formatCurrency,
  formatLiveAmountDisplay,
} from "@/lib/format/currency";
import {
  addMinor,
  minorToDecimalString,
  parseDecimalMoneyToMinor,
  subtractMinor,
} from "@/lib/money/amount";
import {
  getLocalDateKeyInTimezone,
  localDateTimeToUtcIso,
  normalizeTimezone,
} from "@/lib/datetime/timezone";
import { DEFAULT_CATEGORY_PACK, resolveCategoryLabel } from "@/lib/categories/defaults";
import {
  magicLinkFormSchema,
  mapAuthErrorToKey,
  otpCodeSchema,
  passwordSignUpSchema,
} from "@/lib/validation/auth";
import {
  positiveMoneySchema,
  recurringRuleCreateSchema,
  settingsPatchSchema,
  transactionCreateSchema,
} from "@/lib/validation/phase1";
import { computeDueOccurrences } from "@/lib/recurring/schedule";
import {
  buildCatchUpMonthGrid,
  computeStreakAndMissedDays,
} from "@/lib/streak/calendar";
import { findLocalDuplicateTransaction } from "@/lib/offline/sync";
import { parseSmartBarInput } from "@/lib/parser/smart-bar";
import {
  buildFrequentSuggestions,
  rankCategoriesByUsage,
} from "@/lib/quick-add/suggestions";
import {
  buildMonthlyCategorySpend,
  buildMonthlyCumulativeNetSeries,
  buildSixMonthBalanceSeries,
  computeMonthOverMonthChange,
  computePeriodTotals,
  getRecentTransactions,
} from "@/lib/dashboard/aggregations";
import type { LocalCategory, LocalShortcut, LocalTransaction } from "@/lib/offline/db";

function collectLeafKeys(obj: Record<string, unknown>, prefix = ""): string[] {
  const keys: string[] = [];
  for (const [k, v] of Object.entries(obj)) {
    const next = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === "object" && !Array.isArray(v)) {
      keys.push(...collectLeafKeys(v as Record<string, unknown>, next));
    } else {
      keys.push(next);
    }
  }
  return keys;
}

function hexLuminance(hex: string): number {
  const clean = hex.replace("#", "");
  const [r, g, b] = [0, 2, 4].map((idx) => {
    const srgb = parseInt(clean.slice(idx, idx + 2), 16) / 255;
    return srgb <= 0.03928 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(hexA: string, hexB: string): number {
  const l1 = hexLuminance(hexA);
  const l2 = hexLuminance(hexB);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

const TEST_CATEGORIES: LocalCategory[] = DEFAULT_CATEGORY_PACK.map((tpl, idx) => ({
  id: `00000000-0000-4000-8000-${String(idx + 1).padStart(12, "0")}`,
  user_id: "11111111-1111-4111-8111-111111111111",
  household_id: null,
  system_key: tpl.systemKey,
  name: tpl.defaultName,
  is_custom_name: false,
  icon: tpl.icon,
  type: tpl.type,
  is_hidden: false,
  sort_order: tpl.sortOrder,
  updated_at: "2026-12-05T00:00:00.000Z",
}));

describe("i18n translation files", () => {
  it("has complete key parity across English, Tamil, and Hindi", () => {
    const enKeys = collectLeafKeys(en).sort();
    const taKeys = collectLeafKeys(ta).sort();
    const hiKeys = collectLeafKeys(hi).sort();

    expect(taKeys).toEqual(enKeys);
    expect(hiKeys).toEqual(enKeys);
  });

  it("interpolates template variables cleanly", () => {
    expect(translate("en", "auth.resendIn", { seconds: 15 })).toBe("Resend in 15s");
    expect(translate("ta", "auth.orEnterCode", { length: 6 })).toContain("6");
    expect(translate("hi", "auth.resendIn", { seconds: 10 })).toContain("10");
  });

  it("defines every static and dynamic translation key referenced across src/ in en, ta, and hi", () => {
    const enKeys = new Set(collectLeafKeys(en));
    const taKeys = new Set(collectLeafKeys(ta));
    const hiKeys = new Set(collectLeafKeys(hi));

    const srcRoot = path.resolve(process.cwd(), "src");
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          walk(full);
        } else if (/\.(ts|tsx)$/.test(entry.name)) {
          files.push(full);
        }
      }
    };
    walk(srcRoot);

    const referencedKeys = new Set<string>();
    const staticCallRe =
      /(?:^|[^a-zA-Z0-9_])(?:t|translate)\(\s*(?:[^,"'`\n]+,\s*)?["']([a-zA-Z0-9_]+\.[a-zA-Z0-9_.]+)["']/g;
    const keyPropRe =
      /(?:titleKey|labelKey|descriptionKey)\s*:\s*["']([a-zA-Z0-9_]+\.[a-zA-Z0-9_.]+)["']/g;

    for (const file of files) {
      const content = fs.readFileSync(file, "utf8");
      for (const re of [staticCallRe, keyPropRe]) {
        re.lastIndex = 0;
        let match: RegExpExecArray | null;
        while ((match = re.exec(content)) !== null) {
          if (match[1]) {
            referencedKeys.add(match[1]);
          }
        }
      }
    }

    // Dynamic template translation keys constructed at runtime in UI components
    for (const mode of ["day", "week", "month"]) {
      referencedKeys.add(`analytics.modes.${mode}`);
    }
    for (const nw of ["need", "want", "untagged"]) {
      referencedKeys.add(`analytics.needWantLabels.${nw}`);
    }
    for (const titleKey of [
      "todayBalance",
      "dayBalance",
      "thisWeekBalance",
      "weekBalance",
      "monthBalance",
      "todaySpend",
      "daySpend",
      "weekSpend",
      "dayOverview",
      "weekOverview",
      "dayTransactions",
      "weekTransactions",
    ]) {
      referencedKeys.add(`dashboard.periodTitles.${titleKey}`);
    }
    for (const kw of ["need", "want", "income", "expense", "goal_transfer"]) {
      referencedKeys.add(`add.${kw}`);
    }
    for (const gt of [
      "savings",
      "investment",
      "emergency_fund",
      "training",
      "custom",
    ]) {
      referencedKeys.add(`decisions.goalTypes.${gt}`);
    }
    for (const lt of ["gold", "bank", "personal", "credit_card", "other"]) {
      referencedKeys.add(`decisions.loanTypes.${lt}`);
    }
    for (const rr of ["none", "weekly", "monthly", "quarterly", "yearly"]) {
      referencedKeys.add(`decisions.repeatRules.${rr}`);
    }
    for (const ld of ["0", "1", "3", "7"]) {
      referencedKeys.add(`decisions.leadDayOptions.${ld}`);
    }
    for (const wd of [
      "sunday",
      "monday",
      "tuesday",
      "wednesday",
      "thursday",
      "friday",
      "saturday",
    ]) {
      referencedKeys.add(`common.weekdays.${wd}`);
    }
    for (const th of ["light", "dark", "system"]) {
      referencedKeys.add(`common.themes.${th}`);
    }
    for (const pal of ["green", "gold"]) {
      referencedKeys.add(`common.palettes.${pal}`);
    }
    for (const ts of ["normal", "large"]) {
      referencedKeys.add(`common.textSizes.${ts}`);
    }
    for (const ao of ["full", "reduced", "off"]) {
      referencedKeys.add(`settings.animationOptions.${ao}`);
    }
    for (const wd of ["monday", "sunday", "saturday"]) {
      referencedKeys.add(`settings.weekDays.${wd}`);
    }
    for (const freq of ["weekly", "monthly"]) {
      referencedKeys.add(`recurring.frequencies.${freq}`);
    }
    for (const fmt of ["indian", "standard"]) {
      referencedKeys.add(`home.numberFormat.${fmt}`);
    }
    for (const src of ["upi_bank", "excel_csv"]) {
      referencedKeys.add(`import.sources.${src}`);
    }
    for (const sec of ["0", "60", "300", "900", "1800"]) {
      referencedKeys.add(`security.timeouts.${sec}`);
    }
    for (const act of [
      "added",
      "edited",
      "deleted",
      "invited",
      "joined",
      "left",
      "removed",
      "created",
      "transferred",
    ]) {
      referencedKeys.add(`household.actions.${act}`);
    }
    for (const sev of ["low", "medium", "high"]) {
      referencedKeys.add(`alerts.sensitivity.${sev}`);
    }
    for (const preset of [
      "this_month",
      "last_month",
      "last_7_days",
      "last_30_days",
      "last_6_months",
    ]) {
      referencedKeys.add(`reports.presets.${preset}`);
    }
    for (const cmp of ["previousWeekday", "previousWeek", "previousMonth"]) {
      referencedKeys.add(`reports.comparison.${cmp}`);
    }
    for (const ch of [
      "overview",
      "category_breakdown",
      "needs_wants",
      "trend_6m",
      "budget_pace",
      "weekday_pattern",
      "top_expenses",
      "pivot_table",
    ]) {
      referencedKeys.add(`reports.chartToggleLabels.${ch}`);
    }
    for (const pack of DEFAULT_CATEGORY_PACK) {
      referencedKeys.add(`categories.${pack.systemKey}`);
    }

    const missing: Array<{ locale: string; key: string }> = [];
    for (const key of Array.from(referencedKeys).sort()) {
      if (!enKeys.has(key)) missing.push({ locale: "en", key });
      if (!taKeys.has(key)) missing.push({ locale: "ta", key });
      if (!hiKeys.has(key)) missing.push({ locale: "hi", key });
    }

    expect(referencedKeys.size).toBeGreaterThan(250);
    expect(missing).toEqual([]);
  });
});

describe("Default category pack", () => {
  it("contains all 13 default categories and translates unrenamed defaults only", () => {
    expect(DEFAULT_CATEGORY_PACK).toHaveLength(13);
    const defaultFood = {
      name: "Food",
      system_key: "food",
      is_custom_name: false,
    };
    expect(resolveCategoryLabel(defaultFood, "en")).toBe("Food");
    expect(resolveCategoryLabel(defaultFood, "ta")).toBe("உணவு");
    expect(resolveCategoryLabel(defaultFood, "hi")).toBe("भोजन");

    const renamedFood = {
      name: "Tiffin & Mess",
      system_key: "food",
      is_custom_name: true,
    };
    expect(resolveCategoryLabel(renamedFood, "ta")).toBe("Tiffin & Mess");
  });
});

describe("Integer minor-unit money and live currency formatting", () => {
  it("performs exact minor-unit math without floating point drift", () => {
    const sum = addMinor(
      parseDecimalMoneyToMinor("0.10", "INR"),
      parseDecimalMoneyToMinor("0.20", "INR")
    );
    expect(sum).toBe(BigInt(30));
    expect(minorToDecimalString(sum, "INR")).toBe("0.30");
    expect(
      minorToDecimalString(
        subtractMinor(parseDecimalMoneyToMinor("1000.00", "INR"), BigInt(25)),
        "INR"
      )
    ).toBe("999.75");
  });

  it("formats live typing amounts and quick-add chips accurately", () => {
    expect(formatLiveAmountDisplay("100000", { currency: "INR" })).toBe("1,00,000");
    expect(formatLiveAmountDisplay("100000.5", { currency: "INR" })).toBe("1,00,000.5");
    expect(formatLiveAmountDisplay("1000.", { currency: "INR" })).toBe("1,000.");
    expect(addWholeUnitsToDecimalString("", 500, "INR")).toBe("500");
    expect(addWholeUnitsToDecimalString("150.25", 100, "INR")).toBe("250.25");
  });

  it("uses Indian 1,00,000 grouping for INR by default and standard for USD", () => {
    expect(formatCurrency("100000", { currency: "INR" })).toBe("₹1,00,000");
    expect(formatCurrency("1234567.50", { currency: "INR" })).toBe("₹12,34,567.50");
    expect(
      formatCurrency("100000", { currency: "INR", numberFormat: "standard" })
    ).toBe("₹100,000");
    expect(formatCurrency("100000", { currency: "USD" })).toBe("$100,000");
  });
});

describe("Smart Bar bilingual parser (18 English & Tamil phrases)", () => {
  const TODAY = "2026-12-05";

  const cases: Array<{
    input: string;
    locale: "en" | "ta";
    expectedAmount: string | null;
    expectedDate: string | null;
    expectedSystemKey: string | null;
    expectedType: "expense" | "income";
    expectedItemIncludes?: string;
  }> = [
    {
      input: "petrol 600 yesterday",
      locale: "en",
      expectedAmount: "600",
      expectedDate: "2026-12-04",
      expectedSystemKey: "transport_fuel",
      expectedType: "expense",
      expectedItemIncludes: "petrol",
    },
    {
      input: "coffee 45 today",
      locale: "en",
      expectedAmount: "45",
      expectedDate: "2026-12-05",
      expectedSystemKey: "snacks",
      expectedType: "expense",
    },
    {
      input: "biryani lunch 220",
      locale: "en",
      expectedAmount: "220",
      expectedDate: null,
      expectedSystemKey: "food",
      expectedType: "expense",
    },
    {
      input: "milk and vegetables 185.50",
      locale: "en",
      expectedAmount: "185.50",
      expectedDate: null,
      expectedSystemKey: "groceries",
      expectedType: "expense",
    },
    {
      input: "house rent 12000 2026-12-01",
      locale: "en",
      expectedAmount: "12000",
      expectedDate: "2026-12-01",
      expectedSystemKey: "rent",
      expectedType: "expense",
    },
    {
      input: "electricity bill 1450",
      locale: "en",
      expectedAmount: "1450",
      expectedDate: null,
      expectedSystemKey: "bills",
      expectedType: "expense",
    },
    {
      input: "doctor medicine 540",
      locale: "en",
      expectedAmount: "540",
      expectedDate: null,
      expectedSystemKey: "health",
      expectedType: "expense",
    },
    {
      input: "shirt 999",
      locale: "en",
      expectedAmount: "999",
      expectedDate: null,
      expectedSystemKey: "clothes",
      expectedType: "expense",
    },
    {
      input: "school fees 3500",
      locale: "en",
      expectedAmount: "3500",
      expectedDate: null,
      expectedSystemKey: "education",
      expectedType: "expense",
    },
    {
      input: "birthday gift 750",
      locale: "en",
      expectedAmount: "750",
      expectedDate: null,
      expectedSystemKey: "gifts_festivals",
      expectedType: "expense",
    },
    {
      input: "home loan emi 8500",
      locale: "en",
      expectedAmount: "8500",
      expectedDate: null,
      expectedSystemKey: "loans",
      expectedType: "expense",
    },
    {
      input: "salary 65000 today",
      locale: "en",
      expectedAmount: "65000",
      expectedDate: "2026-12-05",
      expectedSystemKey: "salary_income",
      expectedType: "income",
    },
    {
      input: "பெட்ரோல் 600 நேற்று",
      locale: "ta",
      expectedAmount: "600",
      expectedDate: "2026-12-04",
      expectedSystemKey: "transport_fuel",
      expectedType: "expense",
    },
    {
      input: "காபி 30 இன்று",
      locale: "ta",
      expectedAmount: "30",
      expectedDate: "2026-12-05",
      expectedSystemKey: "snacks",
      expectedType: "expense",
    },
    {
      input: "சாப்பாடு 150",
      locale: "ta",
      expectedAmount: "150",
      expectedDate: null,
      expectedSystemKey: "food",
      expectedType: "expense",
    },
    {
      input: "மளிகை 420 நேற்று",
      locale: "ta",
      expectedAmount: "420",
      expectedDate: "2026-12-04",
      expectedSystemKey: "groceries",
      expectedType: "expense",
    },
    {
      input: "சம்பளம் 50000",
      locale: "ta",
      expectedAmount: "50000",
      expectedDate: null,
      expectedSystemKey: "salary_income",
      expectedType: "income",
    },
    {
      input: "மருந்து 240",
      locale: "ta",
      expectedAmount: "240",
      expectedDate: null,
      expectedSystemKey: "health",
      expectedType: "expense",
    },
  ];

  it.each(cases)(
    "parses '$input' accurately",
    ({
      input,
      locale,
      expectedAmount,
      expectedDate,
      expectedSystemKey,
      expectedType,
      expectedItemIncludes,
    }) => {
      const res = parseSmartBarInput(input, TEST_CATEGORIES, TODAY, locale);
      expect(res.amount).toBe(expectedAmount);
      expect(res.txDate).toBe(expectedDate);
      expect(res.type).toBe(expectedType);
      const matchedCat = TEST_CATEGORIES.find((c) => c.id === res.categoryId);
      expect(matchedCat?.system_key ?? null).toBe(expectedSystemKey);
      if (expectedItemIncludes) {
        expect(res.item?.toLowerCase()).toContain(expectedItemIncludes);
      }
    }
  );

  it("leaves unclear fields empty and flagged instead of guessing", () => {
    const missingAmt = parseSmartBarInput(
      "petrol yesterday",
      TEST_CATEGORIES,
      TODAY,
      "en"
    );
    expect(missingAmt.amount).toBeNull();
    expect(missingAmt.unclearAmount).toBe(true);
    expect(missingAmt.txDate).toBe("2026-12-04");

    const multiAmt = parseSmartBarInput("2 tea 40", TEST_CATEGORIES, TODAY, "en");
    expect(multiAmt.amount).toBeNull();
    expect(multiAmt.unclearAmount).toBe(true);

    const unknownCat = parseSmartBarInput(
      "mysterybox 300",
      TEST_CATEGORIES,
      TODAY,
      "en"
    );
    expect(unknownCat.amount).toBe("300");
    expect(unknownCat.categoryId).toBeNull();
    expect(unknownCat.unclearCategory).toBe(true);
  });
});

describe("Category usage ranking & frequent pair suggestions", () => {
  it("orders most-used categories first and places user shortcuts before learned items", () => {
    const fuelCat = TEST_CATEGORIES.find((c) => c.system_key === "transport_fuel")!;
    const snacksCat = TEST_CATEGORIES.find((c) => c.system_key === "snacks")!;

    const txs: LocalTransaction[] = [
      {
        id: "1",
        user_id: "u1",
        household_id: null,
        category_id: snacksCat.id,
        type: "expense",
        amount: "30.00",
        currency: "INR",
        item: "Chai",
        note: null,
        tx_date: "2026-12-04",
        tx_at: "2026-12-04T06:00:00.000Z",
        need_want: null,
        is_private: false,
        source: "manual",
        client_tx_id: "1",
        recurring_rule_id: null,
        created_at: "2026-12-04T06:00:00.000Z",
        updated_at: "2026-12-04T06:00:00.000Z",
        deleted_at: null,
      },
      {
        id: "2",
        user_id: "u1",
        household_id: null,
        category_id: fuelCat.id,
        type: "expense",
        amount: "600.00",
        currency: "INR",
        item: "Petrol",
        note: null,
        tx_date: "2026-12-05",
        tx_at: "2026-12-05T06:00:00.000Z",
        need_want: null,
        is_private: false,
        source: "manual",
        client_tx_id: "2",
        recurring_rule_id: null,
        created_at: "2026-12-05T06:00:00.000Z",
        updated_at: "2026-12-05T06:00:00.000Z",
        deleted_at: null,
      },
      {
        id: "3",
        user_id: "u1",
        household_id: null,
        category_id: fuelCat.id,
        type: "expense",
        amount: "600.00",
        currency: "INR",
        item: "Petrol",
        note: null,
        tx_date: "2026-12-03",
        tx_at: "2026-12-03T06:00:00.000Z",
        need_want: null,
        is_private: false,
        source: "manual",
        client_tx_id: "3",
        recurring_rule_id: null,
        created_at: "2026-12-03T06:00:00.000Z",
        updated_at: "2026-12-03T06:00:00.000Z",
        deleted_at: null,
      },
    ];

    const ranked = rankCategoriesByUsage(TEST_CATEGORIES, txs, "expense");
    expect(ranked[0].id).toBe(fuelCat.id);
    expect(ranked[1].id).toBe(snacksCat.id);

    const shortcuts: LocalShortcut[] = [
      {
        id: "s1",
        user_id: "u1",
        household_id: null,
        name: "Metro",
        amount: "40.00",
        category_id: fuelCat.id,
        type: "expense",
        need_want: null,
        is_private: false,
        sort_order: 0,
        deleted_at: null,
        updated_at: "2026-12-05T00:00:00.000Z",
      },
    ];

    const suggestions = buildFrequentSuggestions({ shortcuts, transactions: txs });
    expect(suggestions[0].isShortcut).toBe(true);
    expect(suggestions[0].label).toBe("Metro");
    expect(suggestions[1].isShortcut).toBe(false);
    expect(suggestions[1].label).toBe("Petrol");
    expect(suggestions[1].count).toBe(2);
  });
});

describe("Recurring rules schedule engine", () => {
  it("clamps monthly day_of_month=31 to last day of February and April", () => {
    const { dueDates, nextRunDate } = computeDueOccurrences(
      {
        frequency: "monthly",
        day_of_month: 31,
        start_date: "2026-01-31",
        end_date: null,
        last_generated_date: null,
        is_paused: false,
      },
      "2026-04-30"
    );
    expect(dueDates).toEqual(["2026-01-31", "2026-02-28", "2026-03-31", "2026-04-30"]);
    expect(nextRunDate).toBe("2026-05-31");
  });

  it("handles leap-year February and respects end_date and paused state", () => {
    const leap = computeDueOccurrences(
      {
        frequency: "monthly",
        day_of_month: 31,
        start_date: "2024-01-31",
        end_date: "2024-03-31",
        last_generated_date: "2024-01-31",
        is_paused: false,
      },
      "2024-05-01"
    );
    expect(leap.dueDates).toEqual(["2024-02-29", "2024-03-31"]);
    expect(leap.nextRunDate).toBeNull();

    const paused = computeDueOccurrences(
      {
        frequency: "daily",
        day_of_month: null,
        start_date: "2026-12-01",
        end_date: null,
        last_generated_date: null,
        is_paused: true,
      },
      "2026-12-05"
    );
    expect(paused.dueDates).toEqual([]);
  });
});

describe("Missed-day catch-up calendar & streak engine", () => {
  it("computes consecutive streaks including no-spending days and detects missed days", () => {
    const summary = computeStreakAndMissedDays({
      transactionDates: ["2026-12-01", "2026-12-03", "2026-12-05"],
      noSpendingDates: ["2026-12-04"],
      todayDate: "2026-12-05",
    });

    expect(summary.firstLoggedDate).toBe("2026-12-01");
    expect(summary.missedDates).toEqual(["2026-12-02"]);
    expect(summary.streakDays).toBe(3);
    expect(summary.todayLogged).toBe(true);

    const grid = buildCatchUpMonthGrid({
      year: 2026,
      month1To12: 12,
      weekStartDay: "monday",
      todayDate: "2026-12-05",
      firstLoggedDate: summary.firstLoggedDate,
      transactionDates: new Set(["2026-12-01", "2026-12-03", "2026-12-05"]),
      noSpendingDates: new Set(["2026-12-04"]),
    });
    expect(grid.find((c) => c.date === "2026-12-02")?.status).toBe("missed");
    expect(grid.find((c) => c.date === "2026-12-04")?.status).toBe("no_spending");
  });
});

describe("Duplicate detection and Zod validation", () => {
  it("detects duplicate (tx_date, amount, item) while ignoring soft-deleted rows", () => {
    const baseTx: LocalTransaction = {
      id: "11111111-1111-4111-8111-111111111111",
      user_id: "22222222-2222-4222-8222-222222222222",
      household_id: null,
      category_id: null,
      type: "expense",
      amount: "120.00",
      currency: "INR",
      item: "Coffee",
      note: null,
      tx_date: "2026-12-05",
      tx_at: "2026-12-05T06:30:00.000Z",
      need_want: "want",
      is_private: false,
      source: "manual",
      client_tx_id: "11111111-1111-4111-8111-111111111111",
      recurring_rule_id: null,
      created_at: "2026-12-05T06:30:00.000Z",
      updated_at: "2026-12-05T06:30:00.000Z",
      deleted_at: null,
    };

    expect(
      findLocalDuplicateTransaction([baseTx], {
        tx_date: "2026-12-05",
        amount: "120",
        currency: "INR",
        item: "  coffee ",
      })
    ).not.toBeNull();

    expect(
      findLocalDuplicateTransaction(
        [{ ...baseTx, deleted_at: "2026-12-05T07:00:00.000Z" }],
        {
          tx_date: "2026-12-05",
          amount: "120",
          currency: "INR",
          item: "coffee",
        }
      )
    ).toBeNull();
  });

  it("validates Phase 1 schemas strictly with Zod", () => {
    expect(positiveMoneySchema.safeParse("0").success).toBe(false);
    expect(positiveMoneySchema.safeParse("250.50").success).toBe(true);
    expect(
      transactionCreateSchema.safeParse({
        type: "expense",
        amount: "99.50",
        tx_date: "2026-12-05",
      }).success
    ).toBe(true);
    expect(
      recurringRuleCreateSchema.safeParse({
        type: "expense",
        amount: "500",
        frequency: "monthly",
        start_date: "2026-12-10",
        end_date: "2026-12-01",
      }).success
    ).toBe(false);

    expect(magicLinkFormSchema.safeParse({ email: "bad" }).success).toBe(false);
    expect(otpCodeSchema.safeParse("123456").success).toBe(true);
    expect(
      passwordSignUpSchema.safeParse({
        email: "user@example.com",
        password: "password123",
        confirmPassword: "different123",
      }).success
    ).toBe(false);
    expect(mapAuthErrorToKey("Invalid login credentials")).toBe(
      "auth.errors.invalidCredentials"
    );

    expect(settingsPatchSchema.safeParse({ palette: "green" }).success).toBe(true);
    expect(settingsPatchSchema.safeParse({ palette: "gold" }).success).toBe(true);
    expect(settingsPatchSchema.safeParse({ palette: "purple" }).success).toBe(false);
  });
});

describe("UTC & timezone handling", () => {
  it("converts local Asia/Kolkata date/time to UTC ISO accurately", () => {
    expect(localDateTimeToUtcIso("2026-12-05", "23:45", "Asia/Kolkata")).toBe(
      "2026-12-05T18:15:00.000Z"
    );
    expect(getLocalDateKeyInTimezone("2026-12-05T18:45:00.000Z", "Asia/Kolkata")).toBe(
      "2026-12-06"
    );
    expect(normalizeTimezone("Invalid/Zone")).toBe("Asia/Kolkata");
  });
});

describe("Green (Default) & Gold Money WCAG AA contrast matrix and migration RLS audit", () => {
  it("passes WCAG AA (>= 4.5:1 text, >= 3.0:1 UI borders/rings) for Green Light, Green Dark, Gold Dark, and Gold Light palettes", () => {
    // Green Light Mode (Moneymate default)
    const greenLightPairs: Array<[string, string, string]> = [
      ["green light fg on frame", "#17261D", "#EEF4EF"],
      ["green light fg on bg", "#17261D", "#F3F6F3"],
      ["green light fg on card", "#17261D", "#FFFFFF"],
      ["green light fg on mint hero-from", "#17261D", "#E4F0E4"],
      ["green light fg on mint hero-to", "#17261D", "#D5E8D6"],
      ["green light muted on card", "#5B6B60", "#FFFFFF"],
      ["green light muted on mint pill", "#5B6B60", "#E4F0E4"],
      ["green light hero subtext on hero-to", "#2E4236", "#D5E8D6"],
      ["green light primary btn fg on #1F6B3A", "#FFFFFF", "#1F6B3A"],
      ["green light primary hover fg on #185630", "#FFFFFF", "#185630"],
      ["green light accent fg on mint pill", "#185630", "#E4F0E4"],
      ["green light income on card", "#186F3C", "#FFFFFF"],
      ["green light income on mint badge", "#186F3C", "#E4F0E4"],
      ["green light expense on card", "#B93829", "#FFFFFF"],
      ["green light expense on rose badge", "#B93829", "#FDECEB"],
      ["green light want warning text on chip", "#8A5300", "#FFF4DB"],
      ["green light qa mint", "#1F6B3A", "#E4F0E4"],
      ["green light qa blue", "#1D4ED8", "#E7F0FD"],
      ["green light qa amber", "#9A3412", "#FEF0DB"],
      ["green light qa purple", "#6D28D9", "#EFEAFD"],
    ];

    for (const [label, fg, bg] of greenLightPairs) {
      expect(contrastRatio(fg, bg), label).toBeGreaterThanOrEqual(4.5);
    }
    expect(contrastRatio("#76877C", "#FFFFFF")).toBeGreaterThanOrEqual(3.0);

    // Green Dark Mode
    const greenDarkPairs: Array<[string, string, string]> = [
      ["green dark fg on bg", "#E8F3EC", "#0D1511"],
      ["green dark fg on card", "#E8F3EC", "#131E18"],
      ["green dark fg on mint surface", "#E8F3EC", "#1C2E23"],
      ["green dark muted on card", "#9DB0A3", "#131E18"],
      ["green dark muted on surface", "#9DB0A3", "#1C2E23"],
      ["green dark primary btn dark text on #46C47C", "#071C0F", "#46C47C"],
      ["green dark accent fg on mint surface", "#9EE7BC", "#1C2E23"],
      ["green dark hero subtext", "#C2D6CA", "#112218"],
      ["green dark income on card", "#46C47C", "#131E18"],
      ["green dark income on badge", "#46C47C", "#152D1E"],
      ["green dark expense on card", "#F87171", "#131E18"],
      ["green dark expense on badge", "#F87171", "#2B1314"],
      ["green dark qa mint", "#6EE7A0", "#173021"],
      ["green dark qa blue", "#93C5FD", "#17263C"],
      ["green dark qa amber", "#FDBA74", "#2F2011"],
      ["green dark qa purple", "#C4B5FD", "#241B3C"],
    ];

    for (const [label, fg, bg] of greenDarkPairs) {
      expect(contrastRatio(fg, bg), label).toBeGreaterThanOrEqual(4.5);
    }
    expect(contrastRatio("#587866", "#131E18")).toBeGreaterThanOrEqual(3.0);

    // Dark Mode (#0B0A08 bg, #15130E surface, #1E1B13 elevated) — Gold Money
    const darkTextPairs: Array<[string, string, string]> = [
      ["dark fg on bg", "#F7F1E1", "#0B0A08"],
      ["dark fg on surface", "#F7F1E1", "#15130E"],
      ["dark fg on elevated", "#F7F1E1", "#1E1B13"],
      ["dark muted on bg", "#B8AE96", "#0B0A08"],
      ["dark muted on surface", "#B8AE96", "#15130E"],
      ["dark muted on elevated", "#B8AE96", "#1E1B13"],
      ["dark gold text on bg", "#D4AF37", "#0B0A08"],
      ["dark gold text on surface", "#D4AF37", "#15130E"],
      ["dark gold-light on accent", "#F2D675", "#2B2414"],
      ["dark income on surface", "#4ADE80", "#15130E"],
      ["dark income on badge", "#4ADE80", "#0D2618"],
      ["dark expense on surface", "#F87171", "#15130E"],
      ["dark expense on badge", "#F87171", "#2B1214"],
      ["dark gold button text on #D4AF37", "#1A1405", "#D4AF37"],
      ["dark gold button text on #F2D675", "#1A1405", "#F2D675"],
    ];

    for (const [label, fg, bg] of darkTextPairs) {
      expect(contrastRatio(fg, bg), label).toBeGreaterThanOrEqual(4.5);
    }

    // Dark UI component boundary contrast (>= 3.0:1)
    expect(contrastRatio("#685D42", "#0B0A08")).toBeGreaterThanOrEqual(3.0);
    expect(contrastRatio("#D4AF37", "#0B0A08")).toBeGreaterThanOrEqual(3.0);

    // Light Mode (#FFFBF0 bg, #FFFFFF surface, #F7F0DB muted surface)
    const lightTextPairs: Array<[string, string, string]> = [
      ["light fg on bg", "#1F1A0E", "#FFFBF0"],
      ["light fg on surface", "#1F1A0E", "#FFFFFF"],
      ["light fg on muted", "#1F1A0E", "#F7F0DB"],
      ["light muted on bg", "#6B5F44", "#FFFBF0"],
      ["light muted on surface", "#6B5F44", "#FFFFFF"],
      ["light muted on muted", "#6B5F44", "#F7F0DB"],
      ["light deep gold on bg", "#8A6508", "#FFFBF0"],
      ["light deep gold on surface", "#8A6508", "#FFFFFF"],
      ["light accent text on accent", "#5E4404", "#F7EDCC"],
      ["light income on bg", "#15803D", "#FFFBF0"],
      ["light income on badge", "#15803D", "#ECFDF5"],
      ["light expense on bg", "#B91C1C", "#FFFBF0"],
      ["light expense on badge", "#B91C1C", "#FEF2F2"],
      ["light gold button text on #D4AF37", "#1A1405", "#D4AF37"],
      ["light gold button text on #F2D675", "#1A1405", "#F2D675"],
      ["light primary button fg on #8A6508", "#FFFFFF", "#8A6508"],
    ];

    for (const [label, fg, bg] of lightTextPairs) {
      expect(contrastRatio(fg, bg), label).toBeGreaterThanOrEqual(4.5);
    }

    // Light UI component boundary contrast (>= 3.0:1)
    expect(contrastRatio("#8A7C59", "#FFFFFF")).toBeGreaterThanOrEqual(3.0);
    expect(contrastRatio("#8A6508", "#FFFFFF")).toBeGreaterThanOrEqual(3.0);
  });

  it("ensures all tables have user_id and RLS enabled, and transactions uses numeric(14,2) + tx_date indexes", () => {
    const sql1 = fs.readFileSync(
      path.resolve(process.cwd(), "supabase/migrations/0001_initial_schema.sql"),
      "utf8"
    );
    const sql3 = fs.readFileSync(
      path.resolve(process.cwd(), "supabase/migrations/0003_phase1_core_logging.sql"),
      "utf8"
    );
    const combined = `${sql1}\n${sql3}`;

    const tableMatches = [
      ...combined.matchAll(
        /CREATE TABLE IF NOT EXISTS public\.(\w+)\s*\(([\s\S]*?)\);/g
      ),
    ];
    expect(tableMatches.length).toBeGreaterThanOrEqual(13);

    for (const [, tableName, body] of tableMatches) {
      expect(body, `${tableName} must have user_id`).toMatch(/\buser_id\s+uuid\b/);
      expect(combined, `${tableName} must enable ROW LEVEL SECURITY`).toMatch(
        new RegExp(`ALTER TABLE public\\.${tableName} ENABLE ROW LEVEL SECURITY;`)
      );
    }

    expect(sql1).toMatch(/amount numeric\(14, 2\)/);
    expect(sql3).toMatch(/idx_transactions_user_tx_date/);
    expect(sql3).toMatch(/idx_transactions_household_tx_date/);

    const sql4 = fs.readFileSync(
      path.resolve(process.cwd(), "supabase/migrations/0004_settings_palette.sql"),
      "utf8"
    );
    expect(sql4).toMatch(
      /ADD COLUMN IF NOT EXISTS palette text NOT NULL DEFAULT 'green'/
    );
    expect(sql4).toMatch(/CHECK \(palette IN \('green', 'gold'\)\)/);
  });
});

describe("Dashboard aggregations & /today /history parity", () => {
  it("computes identical minor-unit totals for Dashboard, /today, and /history and safely handles zero/missing baseline month", () => {
    const foodCat = TEST_CATEGORIES.find((c) => c.system_key === "food")!;
    const salaryCat = TEST_CATEGORIES.find((c) => c.system_key === "salary_income")!;

    const sampleTxs: LocalTransaction[] = [
      {
        id: "t1",
        user_id: "u1",
        household_id: null,
        category_id: salaryCat.id,
        type: "income",
        amount: "50000.00",
        currency: "INR",
        item: "Salary",
        note: null,
        tx_date: "2026-12-01",
        tx_at: "2026-12-01T06:00:00.000Z",
        need_want: null,
        is_private: false,
        source: "manual",
        client_tx_id: "t1",
        recurring_rule_id: null,
        created_at: "2026-12-01T06:00:00.000Z",
        updated_at: "2026-12-01T06:00:00.000Z",
        deleted_at: null,
      },
      {
        id: "t2",
        user_id: "u1",
        household_id: null,
        category_id: foodCat.id,
        type: "expense",
        amount: "1250.50",
        currency: "INR",
        item: "Lunch",
        note: null,
        tx_date: "2026-12-06",
        tx_at: "2026-12-06T07:00:00.000Z",
        need_want: "need",
        is_private: false,
        source: "manual",
        client_tx_id: "t2",
        recurring_rule_id: null,
        created_at: "2026-12-06T07:00:00.000Z",
        updated_at: "2026-12-06T07:00:00.000Z",
        deleted_at: null,
      },
      {
        id: "t3",
        user_id: "u1",
        household_id: null,
        category_id: foodCat.id,
        type: "expense",
        amount: "999.00",
        currency: "INR",
        item: "Deleted Row",
        note: null,
        tx_date: "2026-12-06",
        tx_at: "2026-12-06T08:00:00.000Z",
        need_want: "want",
        is_private: false,
        source: "manual",
        client_tx_id: "t3",
        recurring_rule_id: null,
        created_at: "2026-12-06T08:00:00.000Z",
        updated_at: "2026-12-06T08:00:00.000Z",
        deleted_at: "2026-12-06T08:05:00.000Z",
      },
    ];

    const monthDashTotals = computePeriodTotals({
      transactions: sampleTxs,
      currency: "INR",
      filter: { monthKey: "2026-12" },
    });
    const historyMonthTotals = computePeriodTotals({
      transactions: sampleTxs,
      currency: "INR",
      filter: { startDate: "2026-12-01", endDate: "2026-12-31" },
    });
    expect(monthDashTotals).toEqual(historyMonthTotals);
    expect(monthDashTotals.income).toBe("50000.00");
    expect(monthDashTotals.expense).toBe("1250.50");
    expect(monthDashTotals.net).toBe("48749.50");

    const todayTotals = computePeriodTotals({
      transactions: sampleTxs,
      currency: "INR",
      filter: { txDate: "2026-12-06" },
    });
    expect(todayTotals.expense).toBe("1250.50");
    expect(todayTotals.net).toBe("-1250.50");

    // Zero prior month yields "-" cleanly without Infinity or NaN
    const zeroPrevChange = computeMonthOverMonthChange(
      monthDashTotals.netMinor,
      BigInt(0)
    );
    expect(zeroPrevChange.label).toBe("-");
    expect(zeroPrevChange.direction).toBe("none");

    // Non-zero prior month yields accurate signed percentage
    const positiveChange = computeMonthOverMonthChange(BigInt(125000), BigInt(100000));
    expect(positiveChange.label).toBe("+25%");
    expect(positiveChange.direction).toBe("up");

    // Cumulative net last point matches monthly net exactly
    const profitSeries = buildMonthlyCumulativeNetSeries({
      transactions: sampleTxs,
      monthKey: "2026-12",
      todayDate: "2026-12-06",
      currency: "INR",
      locale: "en",
    });
    expect(profitSeries[profitSeries.length - 1]?.cumulativeNetDecimal).toBe(
      "48749.50"
    );

    // 6-month balance series ends with 2026-12 and matches month net
    const sixMonths = buildSixMonthBalanceSeries({
      transactions: sampleTxs,
      endMonthKey: "2026-12",
      currency: "INR",
      locale: "en",
    });
    expect(sixMonths).toHaveLength(6);
    expect(sixMonths[5]?.monthKey).toBe("2026-12");
    expect(sixMonths[5]?.netDecimal).toBe("48749.50");

    // Category spend ignores deleted rows and computes 100% single category slice
    const spend = buildMonthlyCategorySpend({
      transactions: sampleTxs,
      categories: TEST_CATEGORIES,
      monthKey: "2026-12",
      currency: "INR",
      locale: "en",
    });
    expect(spend.totalDecimal).toBe("1250.50");
    expect(spend.slices).toHaveLength(1);
    expect(spend.slices[0]?.percentage).toBe(100);

    // Recent transactions returns active sorted entries
    expect(getRecentTransactions(sampleTxs, 4).map((t) => t.id)).toEqual(["t2", "t1"]);
  });
});
