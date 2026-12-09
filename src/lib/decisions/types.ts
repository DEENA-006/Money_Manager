export type BudgetPeriod = "weekly" | "monthly";

export interface BudgetRecord {
  id: string;
  user_id: string;
  household_id: string | null;
  category_id: string | null;
  amount: string;
  period: BudgetPeriod;
  alert_80_enabled: boolean;
  alert_100_enabled: boolean;
  is_private: boolean;
  created_at: string;
  updated_at: string;
}

export type GoalTypeSuggestion =
  "savings" | "investment" | "emergency_fund" | "training" | "custom";

export interface SavingsGoalRecord {
  id: string;
  user_id: string;
  household_id: string | null;
  name: string;
  goal_type: GoalTypeSuggestion;
  target_amount: string;
  current_amount: string;
  target_date: string | null;
  leftover_split_pct: number | string;
  is_archived: boolean;
  is_private: boolean;
  created_at: string;
  updated_at: string;
}

export interface PlannedExpenseRecord {
  id: string;
  user_id: string;
  name: string;
  amount: string;
  planned_date: string;
  category_hint: string | null;
  notes: string | null;
  status: "planned" | "completed" | "cancelled";
  linked_transaction_id: string | null;
  created_at: string;
  updated_at: string;
}

export type LoanType = "gold" | "bank" | "personal" | "credit_card" | "other";
export type DueRepeatRule = "none" | "weekly" | "monthly" | "quarterly" | "yearly";

export interface LoanRateChangeRecord {
  id: string;
  loan_id: string;
  user_id: string;
  previous_rate: string | number;
  new_rate: string | number;
  effective_date: string;
  note: string | null;
  created_at: string;
}

export interface LoanRecord {
  id: string;
  user_id: string;
  name: string;
  loan_type: LoanType;
  lender: string;
  principal_amount: string;
  annual_interest_rate: string | number;
  emi_amount: string | null;
  paid_amount: string;
  due_date: string | null;
  repeat_rule: DueRepeatRule;
  status: "active" | "closed";
  notes: string | null;
  created_at: string;
  updated_at: string;
  rate_changes?: LoanRateChangeRecord[];
}

export interface BillDueRecord {
  id: string;
  user_id: string;
  name: string;
  amount: string;
  category_id: string | null;
  due_date: string;
  repeat_rule: DueRepeatRule;
  status: "upcoming" | "paid";
  paid_at: string | null;
  linked_transaction_id: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export type UnusualAlertRuleType = "daily_spike" | "single_expense" | "category_spike";
export type UnusualAlertSensitivity = "low" | "medium" | "high";

export interface UnusualAlertRecord {
  id: string;
  user_id: string;
  alert_key: string;
  rule_type: UnusualAlertRuleType;
  pattern_key: string;
  category_id: string | null;
  transaction_id: string | null;
  notification_id: string | null;
  local_date: string;
  month_key: string;
  amount: string;
  baseline_amount: string;
  percent_above: number;
  reason_key: string;
  reason_params: Record<string, string | number>;
  title: string;
  body: string;
  link: string;
  status: "active" | "dismissed" | "normal";
  resolved_at: string | null;
  created_at: string;
}

export interface Phase4WorkspaceBundle {
  budgets: BudgetRecord[];
  goals: SavingsGoalRecord[];
  plannedExpenses: PlannedExpenseRecord[];
  loans: LoanRecord[];
  billsDues: BillDueRecord[];
  unusualAlerts?: UnusualAlertRecord[];
}
