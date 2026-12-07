-- Phase 4: Budgets, Goals, Goal Transfers, Planned Expenses, Loans & Rate History, Bills/Dues & Alert Logs
-- Run this migration in Supabase SQL Editor after 0006_phase3_dashboard_analytics.sql.

-- 1. Extend settings with Phase 4 budget & due reminder notification controls
ALTER TABLE public.settings
  ADD COLUMN IF NOT EXISTS budget_alerts_enabled boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS due_reminders_enabled boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS due_reminder_days_before integer[] NOT NULL DEFAULT ARRAY[3, 1];

ALTER TABLE public.settings
  DROP CONSTRAINT IF EXISTS settings_due_reminder_days_before_check;

ALTER TABLE public.settings
  ADD CONSTRAINT settings_due_reminder_days_before_check
  CHECK (coalesce(cardinality(due_reminder_days_before), 0) <= 6);

-- 2. Support 'goal_transfer' transactions so goal contributions are never double counted as spending
ALTER TABLE public.transactions
  DROP CONSTRAINT IF EXISTS transactions_type_check;

ALTER TABLE public.transactions
  ADD CONSTRAINT transactions_type_check
  CHECK (type IN ('income', 'expense', 'goal_transfer'));

ALTER TABLE public.transactions
  ADD COLUMN IF NOT EXISTS goal_id uuid REFERENCES public.savings_goals(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_transactions_goal_id
  ON public.transactions (user_id, goal_id)
  WHERE goal_id IS NOT NULL AND deleted_at IS NULL;

-- 3. Extend budgets with 80% / 100% alert toggles & uniqueness per scope
ALTER TABLE public.budgets
  ADD COLUMN IF NOT EXISTS alert_80_enabled boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS alert_100_enabled boolean NOT NULL DEFAULT true;

CREATE UNIQUE INDEX IF NOT EXISTS idx_budgets_user_overall_unique
  ON public.budgets (user_id, period)
  WHERE category_id IS NULL AND household_id IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_budgets_user_category_unique
  ON public.budgets (user_id, category_id, period)
  WHERE category_id IS NOT NULL AND household_id IS NULL;

-- 4. Extend savings_goals with goal type suggestions & leftover split percentage
ALTER TABLE public.savings_goals
  ADD COLUMN IF NOT EXISTS goal_type text NOT NULL DEFAULT 'custom',
  ADD COLUMN IF NOT EXISTS leftover_split_pct numeric(5, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS is_archived boolean NOT NULL DEFAULT false;

ALTER TABLE public.savings_goals
  DROP CONSTRAINT IF EXISTS savings_goals_goal_type_check;

ALTER TABLE public.savings_goals
  ADD CONSTRAINT savings_goals_goal_type_check
  CHECK (goal_type IN ('savings', 'investment', 'emergency_fund', 'training', 'custom'));

ALTER TABLE public.savings_goals
  DROP CONSTRAINT IF EXISTS savings_goals_leftover_split_pct_check;

ALTER TABLE public.savings_goals
  ADD CONSTRAINT savings_goals_leftover_split_pct_check
  CHECK (leftover_split_pct >= 0 AND leftover_split_pct <= 100);

-- 5. Extend notifications.type constraint for budget alerts and due-date reminders
ALTER TABLE public.notifications
  DROP CONSTRAINT IF EXISTS notifications_type_check;

ALTER TABLE public.notifications
  ADD CONSTRAINT notifications_type_check
  CHECK (type IN ('reminder', 'nudge', 'weekly_summary', 'budget_alert', 'due_reminder', 'system'));

-- 6. Planned upcoming big expenses (festival, trip, school fees)
CREATE TABLE IF NOT EXISTS public.planned_expenses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(trim(name)) > 0 AND char_length(name) <= 120),
  amount numeric(14, 2) NOT NULL CHECK (amount > 0),
  planned_date date NOT NULL,
  category_hint text CHECK (category_hint IS NULL OR char_length(category_hint) <= 60),
  notes text CHECK (notes IS NULL OR char_length(notes) <= 500),
  status text NOT NULL DEFAULT 'planned' CHECK (status IN ('planned', 'completed', 'cancelled')),
  linked_transaction_id uuid REFERENCES public.transactions(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_planned_expenses_user_date
  ON public.planned_expenses (user_id, status, planned_date ASC);

ALTER TABLE public.planned_expenses ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS planned_expenses_select_own ON public.planned_expenses;
CREATE POLICY planned_expenses_select_own
  ON public.planned_expenses FOR SELECT USING ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS planned_expenses_insert_own ON public.planned_expenses;
CREATE POLICY planned_expenses_insert_own
  ON public.planned_expenses FOR INSERT WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS planned_expenses_update_own ON public.planned_expenses;
CREATE POLICY planned_expenses_update_own
  ON public.planned_expenses FOR UPDATE
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS planned_expenses_delete_own ON public.planned_expenses;
CREATE POLICY planned_expenses_delete_own
  ON public.planned_expenses FOR DELETE USING ((SELECT auth.uid()) = user_id);

DROP TRIGGER IF EXISTS set_updated_at_planned_expenses ON public.planned_expenses;
CREATE TRIGGER set_updated_at_planned_expenses
  BEFORE UPDATE ON public.planned_expenses
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 7. Generic Loans & Rate Change History
CREATE TABLE IF NOT EXISTS public.loans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(trim(name)) > 0 AND char_length(name) <= 120),
  loan_type text NOT NULL CHECK (loan_type IN ('gold', 'bank', 'personal', 'credit_card', 'other')),
  lender text NOT NULL CHECK (char_length(trim(lender)) > 0 AND char_length(lender) <= 120),
  principal_amount numeric(14, 2) NOT NULL CHECK (principal_amount > 0),
  annual_interest_rate numeric(6, 3) NOT NULL DEFAULT 0 CHECK (annual_interest_rate >= 0 AND annual_interest_rate <= 200),
  emi_amount numeric(14, 2) CHECK (emi_amount IS NULL OR emi_amount >= 0),
  paid_amount numeric(14, 2) NOT NULL DEFAULT 0 CHECK (paid_amount >= 0),
  due_date date,
  repeat_rule text NOT NULL DEFAULT 'monthly' CHECK (repeat_rule IN ('none', 'weekly', 'monthly', 'quarterly', 'yearly')),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'closed')),
  notes text CHECK (notes IS NULL OR char_length(notes) <= 500),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_loans_user_status_due
  ON public.loans (user_id, status, due_date ASC);

ALTER TABLE public.loans ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS loans_select_own ON public.loans;
CREATE POLICY loans_select_own
  ON public.loans FOR SELECT USING ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS loans_insert_own ON public.loans;
CREATE POLICY loans_insert_own
  ON public.loans FOR INSERT WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS loans_update_own ON public.loans;
CREATE POLICY loans_update_own
  ON public.loans FOR UPDATE
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS loans_delete_own ON public.loans;
CREATE POLICY loans_delete_own
  ON public.loans FOR DELETE USING ((SELECT auth.uid()) = user_id);

DROP TRIGGER IF EXISTS set_updated_at_loans ON public.loans;
CREATE TRIGGER set_updated_at_loans
  BEFORE UPDATE ON public.loans
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.loan_rate_changes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  loan_id uuid NOT NULL REFERENCES public.loans(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  previous_rate numeric(6, 3) NOT NULL CHECK (previous_rate >= 0 AND previous_rate <= 200),
  new_rate numeric(6, 3) NOT NULL CHECK (new_rate >= 0 AND new_rate <= 200),
  effective_date date NOT NULL,
  note text CHECK (note IS NULL OR char_length(note) <= 300),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_loan_rate_changes_loan
  ON public.loan_rate_changes (loan_id, effective_date DESC, created_at DESC);

ALTER TABLE public.loan_rate_changes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS loan_rate_changes_select_own ON public.loan_rate_changes;
CREATE POLICY loan_rate_changes_select_own
  ON public.loan_rate_changes FOR SELECT USING ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS loan_rate_changes_insert_own ON public.loan_rate_changes;
CREATE POLICY loan_rate_changes_insert_own
  ON public.loan_rate_changes FOR INSERT
  WITH CHECK (
    (SELECT auth.uid()) = user_id
    AND EXISTS (
      SELECT 1 FROM public.loans l WHERE l.id = loan_id AND l.user_id = (SELECT auth.uid())
    )
  );

DROP POLICY IF EXISTS loan_rate_changes_delete_own ON public.loan_rate_changes;
CREATE POLICY loan_rate_changes_delete_own
  ON public.loan_rate_changes FOR DELETE USING ((SELECT auth.uid()) = user_id);

-- 8. Bills and Dues
CREATE TABLE IF NOT EXISTS public.bills_dues (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(trim(name)) > 0 AND char_length(name) <= 120),
  amount numeric(14, 2) NOT NULL CHECK (amount > 0),
  category_id uuid REFERENCES public.categories(id) ON DELETE SET NULL,
  due_date date NOT NULL,
  repeat_rule text NOT NULL DEFAULT 'none' CHECK (repeat_rule IN ('none', 'weekly', 'monthly', 'quarterly', 'yearly')),
  status text NOT NULL DEFAULT 'upcoming' CHECK (status IN ('upcoming', 'paid')),
  paid_at timestamptz,
  linked_transaction_id uuid REFERENCES public.transactions(id) ON DELETE SET NULL,
  notes text CHECK (notes IS NULL OR char_length(notes) <= 500),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_bills_dues_user_status_due
  ON public.bills_dues (user_id, status, due_date ASC);

ALTER TABLE public.bills_dues ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS bills_dues_select_own ON public.bills_dues;
CREATE POLICY bills_dues_select_own
  ON public.bills_dues FOR SELECT USING ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS bills_dues_insert_own ON public.bills_dues;
CREATE POLICY bills_dues_insert_own
  ON public.bills_dues FOR INSERT WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS bills_dues_update_own ON public.bills_dues;
CREATE POLICY bills_dues_update_own
  ON public.bills_dues FOR UPDATE
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS bills_dues_delete_own ON public.bills_dues;
CREATE POLICY bills_dues_delete_own
  ON public.bills_dues FOR DELETE USING ((SELECT auth.uid()) = user_id);

DROP TRIGGER IF EXISTS set_updated_at_bills_dues ON public.bills_dues;
CREATE TRIGGER set_updated_at_bills_dues
  BEFORE UPDATE ON public.bills_dues
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 9. Deduplication log for Phase 4 due-date reminders & budget alerts
CREATE TABLE IF NOT EXISTS public.alert_dispatch_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  alert_key text NOT NULL,
  local_date date NOT NULL,
  sent_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, alert_key)
);

CREATE INDEX IF NOT EXISTS idx_alert_dispatch_log_user_date
  ON public.alert_dispatch_log (user_id, local_date DESC);

ALTER TABLE public.alert_dispatch_log ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS alert_dispatch_log_select_own ON public.alert_dispatch_log;
CREATE POLICY alert_dispatch_log_select_own
  ON public.alert_dispatch_log FOR SELECT USING ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS alert_dispatch_log_insert_own ON public.alert_dispatch_log;
CREATE POLICY alert_dispatch_log_insert_own
  ON public.alert_dispatch_log FOR INSERT WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS alert_dispatch_log_update_own ON public.alert_dispatch_log;
CREATE POLICY alert_dispatch_log_update_own
  ON public.alert_dispatch_log FOR UPDATE
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS alert_dispatch_log_delete_own ON public.alert_dispatch_log;
CREATE POLICY alert_dispatch_log_delete_own
  ON public.alert_dispatch_log FOR DELETE USING ((SELECT auth.uid()) = user_id);

-- 10. Explicit privileges
REVOKE ALL ON
  public.planned_expenses,
  public.loans,
  public.loan_rate_changes,
  public.bills_dues,
  public.alert_dispatch_log
FROM anon;

GRANT SELECT, INSERT, UPDATE, DELETE ON
  public.planned_expenses,
  public.loans,
  public.loan_rate_changes,
  public.bills_dues,
  public.alert_dispatch_log
TO authenticated;
