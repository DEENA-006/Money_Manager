import Dexie, { type Table } from "dexie";
import type { AppLocale } from "@/config/app";
import type { NumberFormatMode } from "@/lib/format/currency";
import type {
  TextSizePreference,
  ThemePalette,
  ThemePreference,
} from "@/components/providers/theme-provider";

export interface LocalTransaction {
  id: string;
  user_id: string;
  household_id: string | null;
  category_id: string | null;
  type: "income" | "expense";
  amount: string; // numeric(14,2) decimal string
  currency: string;
  item: string | null;
  note: string | null;
  tx_date: string; // YYYY-MM-DD in user's timezone
  tx_at: string; // UTC ISO string
  need_want: "need" | "want" | null;
  is_private: boolean;
  source: "manual" | "voice" | "import" | "recurring";
  client_tx_id: string;
  recurring_rule_id: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface LocalCategory {
  id: string;
  user_id: string;
  household_id: string | null;
  system_key: string | null;
  name: string;
  is_custom_name: boolean;
  icon: string;
  type: "income" | "expense";
  is_hidden: boolean;
  sort_order: number;
  updated_at: string;
}

export interface LocalShortcut {
  id: string;
  user_id: string;
  household_id: string | null;
  name: string;
  amount: string;
  category_id: string | null;
  type: "income" | "expense";
  need_want: "need" | "want" | null;
  is_private: boolean;
  sort_order: number;
  deleted_at: string | null;
  updated_at: string;
}

export interface LocalDailyLog {
  id: string;
  user_id: string;
  log_date: string;
  status: "no_spending";
  updated_at: string;
}

export interface LocalSettings {
  user_id: string;
  language: AppLocale;
  currency: string;
  number_format: NumberFormatMode;
  timezone: string;
  reminder_time: string;
  reminder_enabled: boolean;
  weekly_summary_enabled: boolean;
  weekly_summary_day?:
    "sunday" | "monday" | "tuesday" | "wednesday" | "thursday" | "friday" | "saturday";
  weekly_summary_time?: string;
  quiet_hours_start?: string | null;
  quiet_hours_end?: string | null;
  telegram_enabled?: boolean;
  telegram_linked?: boolean;
  week_start_day: "sunday" | "monday" | "saturday";
  theme: ThemePreference;
  palette?: ThemePalette;
  text_size: TextSizePreference;
  monthly_income: string | null;
  monthly_savings_goal: string | null;
  onboarding_completed: boolean;
  active_household_id: string | null;
  updated_at: string;
}

export interface LocalOutboxItem {
  seq?: number;
  user_id: string;
  entity: "transaction" | "daily_log";
  op: "upsert" | "delete";
  record_id: string;
  client_tx_id?: string;
  client_updated_at: string;
  payload: Record<string, unknown>;
  attempts: number;
  last_error: string | null;
}

class MoneyManagerDexie extends Dexie {
  transactions!: Table<LocalTransaction, string>;
  categories!: Table<LocalCategory, string>;
  shortcuts!: Table<LocalShortcut, string>;
  dailyLogs!: Table<LocalDailyLog, string>;
  settings!: Table<LocalSettings, string>;
  outbox!: Table<LocalOutboxItem, number>;

  constructor() {
    super("money-manager-v1");
    this.version(1).stores({
      transactions:
        "id, user_id, tx_date, [user_id+tx_date], client_tx_id, deleted_at, updated_at",
      categories: "id, user_id, [user_id+sort_order]",
      shortcuts: "id, user_id, deleted_at",
      dailyLogs: "id, user_id, [user_id+log_date]",
      settings: "user_id",
      outbox: "++seq, user_id, entity, record_id",
    });
  }
}

let dbInstance: MoneyManagerDexie | null = null;

export function getLocalDb(): MoneyManagerDexie {
  if (!dbInstance) {
    dbInstance = new MoneyManagerDexie();
  }
  return dbInstance;
}
