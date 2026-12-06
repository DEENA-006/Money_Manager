-- Money Manager: Phase 1 Core Logging Schema Alignment
-- Aligns settings, transactions (numeric(14,2), tx_date, tx_at, need_want, deleted_at),
-- shortcuts, recurring_rules, and daily_logs (no-spending days & streak tracking).

-- 1. Rename user_settings -> settings and update functions/policies

ALTER TABLE IF EXISTS public.user_settings RENAME TO settings;

DROP POLICY IF EXISTS "user_settings_select_own" ON public.settings;
DROP POLICY IF EXISTS "user_settings_insert_own" ON public.settings;
DROP POLICY IF EXISTS "user_settings_update_own" ON public.settings;
DROP POLICY IF EXISTS "user_settings_delete_own" ON public.settings;

CREATE POLICY "settings_select_own" ON public.settings FOR SELECT USING (user_id = auth.uid());
CREATE POLICY "settings_insert_own" ON public.settings FOR INSERT WITH CHECK (user_id = auth.uid());
CREATE POLICY "settings_update_own" ON public.settings FOR UPDATE USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
CREATE POLICY "settings_delete_own" ON public.settings FOR DELETE USING (user_id = auth.uid());

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (user_id, email)
  VALUES (NEW.id, NEW.email)
  ON CONFLICT (user_id) DO NOTHING;

  INSERT INTO public.settings (user_id)
  VALUES (NEW.id)
  ON CONFLICT (user_id) DO NOTHING;

  INSERT INTO public.user_consents (user_id)
  VALUES (NEW.id)
  ON CONFLICT (user_id) DO NOTHING;

  PERFORM public.seed_default_categories_for_user(NEW.id);

  RETURN NEW;
END;
$$;

-- 2. Recurring rules table

CREATE TABLE IF NOT EXISTS public.recurring_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  household_id uuid REFERENCES public.households(id) ON DELETE SET NULL,
  type text NOT NULL CHECK (type IN ('income', 'expense')),
  amount numeric(14, 2) NOT NULL CHECK (amount > 0),
  currency text NOT NULL DEFAULT 'INR' CHECK (char_length(trim(currency)) BETWEEN 3 AND 6),
  category_id uuid REFERENCES public.categories(id) ON DELETE SET NULL,
  item text CHECK (item IS NULL OR char_length(item) <= 200),
  note text CHECK (note IS NULL OR char_length(note) <= 1000),
  need_want text CHECK (need_want IS NULL OR need_want IN ('need', 'want')),
  is_private boolean NOT NULL DEFAULT false,
  frequency text NOT NULL CHECK (frequency IN ('daily', 'weekly', 'monthly', 'yearly')),
  day_of_month integer CHECK (day_of_month IS NULL OR (day_of_month BETWEEN 1 AND 31)),
  start_date date NOT NULL,
  end_date date CHECK (end_date IS NULL OR end_date >= start_date),
  next_run_date date,
  last_generated_date date,
  is_paused boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_recurring_rules_user ON public.recurring_rules(user_id, is_paused, next_run_date);

ALTER TABLE public.recurring_rules ENABLE ROW LEVEL SECURITY;

CREATE POLICY "recurring_rules_select_own" ON public.recurring_rules FOR SELECT USING (user_id = auth.uid());
CREATE POLICY "recurring_rules_insert_own" ON public.recurring_rules
  FOR INSERT WITH CHECK (
    user_id = auth.uid()
    AND (household_id IS NULL OR public.is_household_member(household_id))
  );
CREATE POLICY "recurring_rules_update_own" ON public.recurring_rules
  FOR UPDATE USING (user_id = auth.uid())
  WITH CHECK (
    user_id = auth.uid()
    AND (household_id IS NULL OR public.is_household_member(household_id))
  );
CREATE POLICY "recurring_rules_delete_own" ON public.recurring_rules FOR DELETE USING (user_id = auth.uid());

DROP TRIGGER IF EXISTS set_updated_at_recurring_rules ON public.recurring_rules;
CREATE TRIGGER set_updated_at_recurring_rules
  BEFORE UPDATE ON public.recurring_rules
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 3. Align transactions table with Phase 1 columns & indexes

ALTER TABLE public.transactions RENAME COLUMN occurred_at TO tx_at;
ALTER TABLE public.transactions RENAME COLUMN notes TO note;

ALTER TABLE public.transactions ALTER COLUMN item DROP NOT NULL;
ALTER TABLE public.transactions DROP CONSTRAINT IF EXISTS transactions_item_check;
ALTER TABLE public.transactions
  ADD CONSTRAINT transactions_item_check CHECK (item IS NULL OR char_length(item) <= 200);

ALTER TABLE public.transactions ADD COLUMN IF NOT EXISTS tx_date date;
UPDATE public.transactions
SET tx_date = (tx_at AT TIME ZONE 'Asia/Kolkata')::date
WHERE tx_date IS NULL;
ALTER TABLE public.transactions ALTER COLUMN tx_date SET NOT NULL;

ALTER TABLE public.transactions
  ADD COLUMN IF NOT EXISTS need_want text CHECK (need_want IS NULL OR need_want IN ('need', 'want'));

ALTER TABLE public.transactions
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz;

ALTER TABLE public.transactions
  ADD COLUMN IF NOT EXISTS recurring_rule_id uuid REFERENCES public.recurring_rules(id) ON DELETE SET NULL;

ALTER TABLE public.transactions DROP CONSTRAINT IF EXISTS transactions_source_check;
ALTER TABLE public.transactions
  ADD CONSTRAINT transactions_source_check CHECK (source IN ('manual', 'voice', 'import', 'recurring'));

DROP INDEX IF EXISTS idx_transactions_user_occurred;
DROP INDEX IF EXISTS idx_transactions_household_occurred;

CREATE INDEX IF NOT EXISTS idx_transactions_user_tx_date
  ON public.transactions(user_id, tx_date DESC);

CREATE INDEX IF NOT EXISTS idx_transactions_household_tx_date
  ON public.transactions(household_id, tx_date DESC)
  WHERE household_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_transactions_recurring_unique
  ON public.transactions(recurring_rule_id, tx_date)
  WHERE recurring_rule_id IS NOT NULL;

-- 4. Shortcuts table

CREATE TABLE IF NOT EXISTS public.shortcuts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  household_id uuid REFERENCES public.households(id) ON DELETE SET NULL,
  name text NOT NULL CHECK (char_length(trim(name)) > 0 AND char_length(name) <= 80),
  amount numeric(14, 2) NOT NULL CHECK (amount > 0),
  category_id uuid REFERENCES public.categories(id) ON DELETE SET NULL,
  type text NOT NULL CHECK (type IN ('income', 'expense')),
  need_want text CHECK (need_want IS NULL OR need_want IN ('need', 'want')),
  is_private boolean NOT NULL DEFAULT false,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_shortcuts_user ON public.shortcuts(user_id, sort_order) WHERE deleted_at IS NULL;

ALTER TABLE public.shortcuts ENABLE ROW LEVEL SECURITY;

CREATE POLICY "shortcuts_select_own" ON public.shortcuts FOR SELECT USING (user_id = auth.uid());
CREATE POLICY "shortcuts_insert_own" ON public.shortcuts
  FOR INSERT WITH CHECK (
    user_id = auth.uid()
    AND (household_id IS NULL OR public.is_household_member(household_id))
  );
CREATE POLICY "shortcuts_update_own" ON public.shortcuts
  FOR UPDATE USING (user_id = auth.uid())
  WITH CHECK (
    user_id = auth.uid()
    AND (household_id IS NULL OR public.is_household_member(household_id))
  );
CREATE POLICY "shortcuts_delete_own" ON public.shortcuts FOR DELETE USING (user_id = auth.uid());

DROP TRIGGER IF EXISTS set_updated_at_shortcuts ON public.shortcuts;
CREATE TRIGGER set_updated_at_shortcuts
  BEFORE UPDATE ON public.shortcuts
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 5. Daily logs table ("No spending today" and catch-up day markers)

CREATE TABLE IF NOT EXISTS public.daily_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  log_date date NOT NULL,
  status text NOT NULL DEFAULT 'no_spending' CHECK (status IN ('no_spending')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, log_date)
);

CREATE INDEX IF NOT EXISTS idx_daily_logs_user_date ON public.daily_logs(user_id, log_date DESC);

ALTER TABLE public.daily_logs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "daily_logs_select_own" ON public.daily_logs FOR SELECT USING (user_id = auth.uid());
CREATE POLICY "daily_logs_insert_own" ON public.daily_logs FOR INSERT WITH CHECK (user_id = auth.uid());
CREATE POLICY "daily_logs_update_own" ON public.daily_logs FOR UPDATE USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
CREATE POLICY "daily_logs_delete_own" ON public.daily_logs FOR DELETE USING (user_id = auth.uid());

DROP TRIGGER IF EXISTS set_updated_at_daily_logs ON public.daily_logs;
CREATE TRIGGER set_updated_at_daily_logs
  BEFORE UPDATE ON public.daily_logs
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 6. Atomic category deletion with reassignment RPC

CREATE OR REPLACE FUNCTION public.delete_category_with_reassign(
  p_category_id uuid,
  p_replacement_category_id uuid DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_cat_type text;
  v_repl_type text;
  v_ref_count integer := 0;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT type INTO v_cat_type
  FROM public.categories
  WHERE id = p_category_id AND user_id = v_user_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Category not found';
  END IF;

  SELECT
    (SELECT count(*) FROM public.transactions WHERE category_id = p_category_id AND user_id = v_user_id AND deleted_at IS NULL) +
    (SELECT count(*) FROM public.shortcuts WHERE category_id = p_category_id AND user_id = v_user_id AND deleted_at IS NULL) +
    (SELECT count(*) FROM public.recurring_rules WHERE category_id = p_category_id AND user_id = v_user_id)
  INTO v_ref_count;

  IF v_ref_count > 0 THEN
    IF p_replacement_category_id IS NULL OR p_replacement_category_id = p_category_id THEN
      RAISE EXCEPTION 'Replacement category required when entries reference this category';
    END IF;

    SELECT type INTO v_repl_type
    FROM public.categories
    WHERE id = p_replacement_category_id AND user_id = v_user_id;

    IF NOT FOUND OR v_repl_type <> v_cat_type THEN
      RAISE EXCEPTION 'Replacement category must belong to user and share the same type';
    END IF;

    UPDATE public.transactions
    SET category_id = p_replacement_category_id, updated_at = now()
    WHERE category_id = p_category_id AND user_id = v_user_id;

    UPDATE public.shortcuts
    SET category_id = p_replacement_category_id, updated_at = now()
    WHERE category_id = p_category_id AND user_id = v_user_id;

    UPDATE public.recurring_rules
    SET category_id = p_replacement_category_id, updated_at = now()
    WHERE category_id = p_category_id AND user_id = v_user_id;
  END IF;

  DELETE FROM public.categories
  WHERE id = p_category_id AND user_id = v_user_id;
END;
$$;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.settings, public.recurring_rules, public.shortcuts, public.daily_logs TO authenticated;
GRANT EXECUTE ON FUNCTION public.delete_category_with_reassign(uuid, uuid) TO authenticated;
