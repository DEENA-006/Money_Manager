-- Money Manager: Initial Multi-Tenant Schema & Row Level Security
-- All timestamps are stored in UTC (timestamptz) and converted to user timezone at query/display time.

-- 1. Core tables

CREATE TABLE IF NOT EXISTS public.profiles (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text,
  display_name text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.households (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(trim(name)) > 0 AND char_length(name) <= 100),
  currency text NOT NULL DEFAULT 'INR' CHECK (char_length(trim(currency)) BETWEEN 3 AND 6),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.household_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('owner', 'member')),
  joined_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (household_id, user_id)
);

CREATE TABLE IF NOT EXISTS public.household_invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  invited_email text NOT NULL CHECK (position('@' in invited_email) > 1),
  role text NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'member')),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'declined', 'revoked')),
  token_hash text NOT NULL,
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '7 days'),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.user_settings (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  language text NOT NULL DEFAULT 'en' CHECK (language IN ('en', 'ta', 'hi')),
  currency text NOT NULL DEFAULT 'INR' CHECK (char_length(trim(currency)) BETWEEN 3 AND 6),
  number_format text NOT NULL DEFAULT 'auto' CHECK (number_format IN ('auto', 'indian', 'standard')),
  timezone text NOT NULL DEFAULT 'Asia/Kolkata' CHECK (char_length(trim(timezone)) > 0),
  reminder_time time NOT NULL DEFAULT '18:00:00',
  reminder_enabled boolean NOT NULL DEFAULT false,
  weekly_summary_enabled boolean NOT NULL DEFAULT false,
  week_start_day text NOT NULL DEFAULT 'monday' CHECK (week_start_day IN ('sunday', 'monday', 'saturday')),
  theme text NOT NULL DEFAULT 'system' CHECK (theme IN ('light', 'dark', 'system')),
  text_size text NOT NULL DEFAULT 'normal' CHECK (text_size IN ('normal', 'large', 'xl')),
  monthly_income numeric(14, 2) CHECK (monthly_income IS NULL OR monthly_income >= 0),
  monthly_savings_goal numeric(14, 2) CHECK (monthly_savings_goal IS NULL OR monthly_savings_goal >= 0),
  onboarding_completed boolean NOT NULL DEFAULT false,
  active_household_id uuid REFERENCES public.households(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.user_consents (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  notifications_consent boolean NOT NULL DEFAULT false,
  notifications_consented_at timestamptz,
  ai_assistant_consent boolean NOT NULL DEFAULT false,
  ai_consented_at timestamptz,
  privacy_policy_version text NOT NULL DEFAULT '2026-12-01',
  privacy_accepted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  household_id uuid REFERENCES public.households(id) ON DELETE CASCADE,
  system_key text,
  name text NOT NULL CHECK (char_length(trim(name)) > 0 AND char_length(name) <= 80),
  is_custom_name boolean NOT NULL DEFAULT false,
  icon text NOT NULL DEFAULT 'tag' CHECK (char_length(trim(icon)) > 0),
  type text NOT NULL CHECK (type IN ('expense', 'income')),
  is_hidden boolean NOT NULL DEFAULT false,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, system_key)
);

CREATE TABLE IF NOT EXISTS public.transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  household_id uuid REFERENCES public.households(id) ON DELETE SET NULL,
  category_id uuid REFERENCES public.categories(id) ON DELETE SET NULL,
  type text NOT NULL CHECK (type IN ('expense', 'income')),
  amount numeric(14, 2) NOT NULL CHECK (amount > 0),
  currency text NOT NULL DEFAULT 'INR' CHECK (char_length(trim(currency)) BETWEEN 3 AND 6),
  item text NOT NULL CHECK (char_length(trim(item)) > 0 AND char_length(item) <= 200),
  notes text CHECK (notes IS NULL OR char_length(notes) <= 1000),
  occurred_at timestamptz NOT NULL,
  is_private boolean NOT NULL DEFAULT false,
  client_tx_id uuid NOT NULL DEFAULT gen_random_uuid(),
  source text NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'import', 'ai', 'recurring')),
  receipt_path text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, client_tx_id)
);

CREATE TABLE IF NOT EXISTS public.budgets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  household_id uuid REFERENCES public.households(id) ON DELETE CASCADE,
  category_id uuid REFERENCES public.categories(id) ON DELETE CASCADE,
  amount numeric(14, 2) NOT NULL CHECK (amount > 0),
  period text NOT NULL DEFAULT 'monthly' CHECK (period IN ('weekly', 'monthly')),
  is_private boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.savings_goals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  household_id uuid REFERENCES public.households(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(trim(name)) > 0 AND char_length(name) <= 120),
  target_amount numeric(14, 2) NOT NULL CHECK (target_amount > 0),
  current_amount numeric(14, 2) NOT NULL DEFAULT 0 CHECK (current_amount >= 0),
  target_date timestamptz,
  is_private boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.push_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  endpoint text NOT NULL,
  p256dh text NOT NULL,
  auth_secret text NOT NULL,
  user_agent text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, endpoint)
);

CREATE TABLE IF NOT EXISTS public.rate_limits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  action text NOT NULL CHECK (char_length(trim(action)) > 0),
  window_start timestamptz NOT NULL,
  request_count integer NOT NULL DEFAULT 1 CHECK (request_count >= 0),
  UNIQUE (user_id, action, window_start)
);

-- 2. Indexes for common query patterns

CREATE INDEX IF NOT EXISTS idx_household_members_user ON public.household_members(user_id, household_id);
CREATE INDEX IF NOT EXISTS idx_household_invitations_email ON public.household_invitations(lower(invited_email), status);
CREATE INDEX IF NOT EXISTS idx_categories_user ON public.categories(user_id, is_hidden, sort_order);
CREATE INDEX IF NOT EXISTS idx_transactions_user_occurred ON public.transactions(user_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_transactions_household_occurred ON public.transactions(household_id, is_private, occurred_at DESC) WHERE household_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_budgets_user ON public.budgets(user_id, household_id);
CREATE INDEX IF NOT EXISTS idx_savings_goals_user ON public.savings_goals(user_id, household_id);
CREATE INDEX IF NOT EXISTS idx_rate_limits_lookup ON public.rate_limits(user_id, action, window_start DESC);

-- 3. Helper & trigger functions

CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.is_household_member(
  p_household_id uuid,
  p_user_id uuid DEFAULT auth.uid()
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
    WHEN auth.uid() IS NOT NULL AND p_user_id IS DISTINCT FROM auth.uid() THEN false
    ELSE EXISTS (
      SELECT 1
      FROM public.household_members hm
      WHERE hm.household_id = p_household_id
        AND hm.user_id = p_user_id
    )
  END;
$$;

CREATE OR REPLACE FUNCTION public.is_household_owner(
  p_household_id uuid,
  p_user_id uuid DEFAULT auth.uid()
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
    WHEN auth.uid() IS NOT NULL AND p_user_id IS DISTINCT FROM auth.uid() THEN false
    ELSE EXISTS (
      SELECT 1
      FROM public.household_members hm
      WHERE hm.household_id = p_household_id
        AND hm.user_id = p_user_id
        AND hm.role = 'owner'
    )
  END;
$$;

CREATE OR REPLACE FUNCTION public.seed_default_categories_for_user(p_user_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.categories (user_id, system_key, name, is_custom_name, icon, type, sort_order)
  VALUES
    (p_user_id, 'food', 'Food', false, 'utensils', 'expense', 10),
    (p_user_id, 'snacks', 'Snacks', false, 'coffee', 'expense', 20),
    (p_user_id, 'transport_fuel', 'Transport/Fuel', false, 'car', 'expense', 30),
    (p_user_id, 'rent', 'Rent', false, 'home', 'expense', 40),
    (p_user_id, 'bills', 'Bills', false, 'receipt', 'expense', 50),
    (p_user_id, 'health', 'Health', false, 'heart-pulse', 'expense', 60),
    (p_user_id, 'groceries', 'Groceries', false, 'shopping-basket', 'expense', 70),
    (p_user_id, 'clothes', 'Clothes', false, 'shirt', 'expense', 80),
    (p_user_id, 'education', 'Education', false, 'graduation-cap', 'expense', 90),
    (p_user_id, 'gifts_festivals', 'Gifts/Festivals', false, 'gift', 'expense', 100),
    (p_user_id, 'loans', 'Loans', false, 'landmark', 'expense', 110),
    (p_user_id, 'others', 'Others', false, 'circle-ellipsis', 'expense', 120),
    (p_user_id, 'salary_income', 'Salary/Income', false, 'wallet', 'income', 130)
  ON CONFLICT (user_id, system_key) DO NOTHING;
END;
$$;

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

  INSERT INTO public.user_settings (user_id)
  VALUES (NEW.id)
  ON CONFLICT (user_id) DO NOTHING;

  INSERT INTO public.user_consents (user_id)
  VALUES (NEW.id)
  ON CONFLICT (user_id) DO NOTHING;

  PERFORM public.seed_default_categories_for_user(NEW.id);

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.handle_new_household()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.household_members (household_id, user_id, role)
  VALUES (NEW.id, NEW.user_id, 'owner')
  ON CONFLICT (household_id, user_id) DO NOTHING;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.validate_active_household()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.active_household_id IS NOT NULL AND NOT public.is_household_member(NEW.active_household_id, NEW.user_id) THEN
    RAISE EXCEPTION 'active_household_id must reference a household the user belongs to';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.accept_household_invitation(p_invitation_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_inv public.household_invitations%ROWTYPE;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT * INTO v_inv
  FROM public.household_invitations
  WHERE id = p_invitation_id
    AND status = 'pending'
    AND expires_at > now()
    AND lower(invited_email) = v_email;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Valid invitation not found for current user';
  END IF;

  UPDATE public.household_invitations
  SET status = 'accepted', updated_at = now()
  WHERE id = v_inv.id;

  INSERT INTO public.household_members (household_id, user_id, role)
  VALUES (v_inv.household_id, v_user_id, v_inv.role)
  ON CONFLICT (household_id, user_id) DO NOTHING;

  RETURN v_inv.household_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.consume_rate_limit(
  p_action text,
  p_max_requests integer,
  p_window_seconds integer
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_window_start timestamptz;
  v_new_count integer;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;
  IF p_max_requests <= 0 OR p_window_seconds <= 0 THEN
    RAISE EXCEPTION 'Invalid rate limit arguments';
  END IF;

  v_window_start := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);

  INSERT INTO public.rate_limits (user_id, action, window_start, request_count)
  VALUES (v_user_id, p_action, v_window_start, 1)
  ON CONFLICT (user_id, action, window_start)
  DO UPDATE SET request_count = public.rate_limits.request_count + 1
  RETURNING request_count INTO v_new_count;

  RETURN v_new_count <= p_max_requests;
END;
$$;

-- 4. Triggers

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

DROP TRIGGER IF EXISTS on_household_created ON public.households;
CREATE TRIGGER on_household_created
  AFTER INSERT ON public.households
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_household();

DROP TRIGGER IF EXISTS validate_user_settings_household ON public.user_settings;
CREATE TRIGGER validate_user_settings_household
  BEFORE INSERT OR UPDATE OF active_household_id ON public.user_settings
  FOR EACH ROW EXECUTE FUNCTION public.validate_active_household();

DROP TRIGGER IF EXISTS set_updated_at_profiles ON public.profiles;
CREATE TRIGGER set_updated_at_profiles BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
DROP TRIGGER IF EXISTS set_updated_at_households ON public.households;
CREATE TRIGGER set_updated_at_households BEFORE UPDATE ON public.households FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
DROP TRIGGER IF EXISTS set_updated_at_household_invitations ON public.household_invitations;
CREATE TRIGGER set_updated_at_household_invitations BEFORE UPDATE ON public.household_invitations FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
DROP TRIGGER IF EXISTS set_updated_at_user_settings ON public.user_settings;
CREATE TRIGGER set_updated_at_user_settings BEFORE UPDATE ON public.user_settings FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
DROP TRIGGER IF EXISTS set_updated_at_user_consents ON public.user_consents;
CREATE TRIGGER set_updated_at_user_consents BEFORE UPDATE ON public.user_consents FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
DROP TRIGGER IF EXISTS set_updated_at_categories ON public.categories;
CREATE TRIGGER set_updated_at_categories BEFORE UPDATE ON public.categories FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
DROP TRIGGER IF EXISTS set_updated_at_transactions ON public.transactions;
CREATE TRIGGER set_updated_at_transactions BEFORE UPDATE ON public.transactions FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
DROP TRIGGER IF EXISTS set_updated_at_budgets ON public.budgets;
CREATE TRIGGER set_updated_at_budgets BEFORE UPDATE ON public.budgets FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
DROP TRIGGER IF EXISTS set_updated_at_savings_goals ON public.savings_goals;
CREATE TRIGGER set_updated_at_savings_goals BEFORE UPDATE ON public.savings_goals FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
DROP TRIGGER IF EXISTS set_updated_at_push_subscriptions ON public.push_subscriptions;
CREATE TRIGGER set_updated_at_push_subscriptions BEFORE UPDATE ON public.push_subscriptions FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 5. Enable Row Level Security on every user data table

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_consents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.households ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.household_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.household_invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.budgets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.savings_goals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rate_limits ENABLE ROW LEVEL SECURITY;

-- 6. RLS Policies

-- profiles
CREATE POLICY "profiles_select_own" ON public.profiles FOR SELECT USING (user_id = auth.uid());
CREATE POLICY "profiles_insert_own" ON public.profiles FOR INSERT WITH CHECK (user_id = auth.uid());
CREATE POLICY "profiles_update_own" ON public.profiles FOR UPDATE USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
CREATE POLICY "profiles_delete_own" ON public.profiles FOR DELETE USING (user_id = auth.uid());

-- user_settings
CREATE POLICY "user_settings_select_own" ON public.user_settings FOR SELECT USING (user_id = auth.uid());
CREATE POLICY "user_settings_insert_own" ON public.user_settings FOR INSERT WITH CHECK (user_id = auth.uid());
CREATE POLICY "user_settings_update_own" ON public.user_settings FOR UPDATE USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
CREATE POLICY "user_settings_delete_own" ON public.user_settings FOR DELETE USING (user_id = auth.uid());

-- user_consents
CREATE POLICY "user_consents_select_own" ON public.user_consents FOR SELECT USING (user_id = auth.uid());
CREATE POLICY "user_consents_insert_own" ON public.user_consents FOR INSERT WITH CHECK (user_id = auth.uid());
CREATE POLICY "user_consents_update_own" ON public.user_consents FOR UPDATE USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
CREATE POLICY "user_consents_delete_own" ON public.user_consents FOR DELETE USING (user_id = auth.uid());

-- households
CREATE POLICY "households_select_member" ON public.households
  FOR SELECT USING (user_id = auth.uid() OR public.is_household_member(id));
CREATE POLICY "households_insert_own" ON public.households
  FOR INSERT WITH CHECK (user_id = auth.uid());
CREATE POLICY "households_update_owner" ON public.households
  FOR UPDATE USING (public.is_household_owner(id)) WITH CHECK (public.is_household_owner(id));
CREATE POLICY "households_delete_owner" ON public.households
  FOR DELETE USING (user_id = auth.uid() AND public.is_household_owner(id));

-- household_members
CREATE POLICY "household_members_select_member" ON public.household_members
  FOR SELECT USING (user_id = auth.uid() OR public.is_household_member(household_id));
CREATE POLICY "household_members_insert_owner" ON public.household_members
  FOR INSERT WITH CHECK (public.is_household_owner(household_id));
CREATE POLICY "household_members_update_owner" ON public.household_members
  FOR UPDATE USING (public.is_household_owner(household_id)) WITH CHECK (public.is_household_owner(household_id));
CREATE POLICY "household_members_delete_owner_or_self" ON public.household_members
  FOR DELETE USING (user_id = auth.uid() OR public.is_household_owner(household_id));

-- household_invitations
CREATE POLICY "household_invitations_select_owner_or_invitee" ON public.household_invitations
  FOR SELECT USING (
    public.is_household_owner(household_id)
    OR lower(invited_email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  );
CREATE POLICY "household_invitations_insert_owner" ON public.household_invitations
  FOR INSERT WITH CHECK (user_id = auth.uid() AND public.is_household_owner(household_id));
CREATE POLICY "household_invitations_update_owner" ON public.household_invitations
  FOR UPDATE USING (public.is_household_owner(household_id))
  WITH CHECK (public.is_household_owner(household_id));
CREATE POLICY "household_invitations_delete_owner" ON public.household_invitations
  FOR DELETE USING (public.is_household_owner(household_id));

-- categories
CREATE POLICY "categories_select_own_or_household" ON public.categories
  FOR SELECT USING (
    user_id = auth.uid()
    OR (household_id IS NOT NULL AND public.is_household_member(household_id))
  );
CREATE POLICY "categories_insert_own" ON public.categories
  FOR INSERT WITH CHECK (
    user_id = auth.uid()
    AND (household_id IS NULL OR public.is_household_member(household_id))
  );
CREATE POLICY "categories_update_own" ON public.categories
  FOR UPDATE USING (user_id = auth.uid())
  WITH CHECK (
    user_id = auth.uid()
    AND (household_id IS NULL OR public.is_household_member(household_id))
  );
CREATE POLICY "categories_delete_own" ON public.categories
  FOR DELETE USING (user_id = auth.uid());

-- transactions (household shared only when is_private = false)
CREATE POLICY "transactions_select_own_or_shared_household" ON public.transactions
  FOR SELECT USING (
    user_id = auth.uid()
    OR (household_id IS NOT NULL AND is_private = false AND public.is_household_member(household_id))
  );
CREATE POLICY "transactions_insert_own" ON public.transactions
  FOR INSERT WITH CHECK (
    user_id = auth.uid()
    AND (household_id IS NULL OR public.is_household_member(household_id))
  );
CREATE POLICY "transactions_update_own" ON public.transactions
  FOR UPDATE USING (user_id = auth.uid())
  WITH CHECK (
    user_id = auth.uid()
    AND (household_id IS NULL OR public.is_household_member(household_id))
  );
CREATE POLICY "transactions_delete_own" ON public.transactions
  FOR DELETE USING (user_id = auth.uid());

-- budgets
CREATE POLICY "budgets_select_own_or_shared_household" ON public.budgets
  FOR SELECT USING (
    user_id = auth.uid()
    OR (household_id IS NOT NULL AND is_private = false AND public.is_household_member(household_id))
  );
CREATE POLICY "budgets_insert_own" ON public.budgets
  FOR INSERT WITH CHECK (
    user_id = auth.uid()
    AND (household_id IS NULL OR public.is_household_member(household_id))
  );
CREATE POLICY "budgets_update_own" ON public.budgets
  FOR UPDATE USING (user_id = auth.uid())
  WITH CHECK (
    user_id = auth.uid()
    AND (household_id IS NULL OR public.is_household_member(household_id))
  );
CREATE POLICY "budgets_delete_own" ON public.budgets
  FOR DELETE USING (user_id = auth.uid());

-- savings_goals
CREATE POLICY "savings_goals_select_own_or_shared_household" ON public.savings_goals
  FOR SELECT USING (
    user_id = auth.uid()
    OR (household_id IS NOT NULL AND is_private = false AND public.is_household_member(household_id))
  );
CREATE POLICY "savings_goals_insert_own" ON public.savings_goals
  FOR INSERT WITH CHECK (
    user_id = auth.uid()
    AND (household_id IS NULL OR public.is_household_member(household_id))
  );
CREATE POLICY "savings_goals_update_own" ON public.savings_goals
  FOR UPDATE USING (user_id = auth.uid())
  WITH CHECK (
    user_id = auth.uid()
    AND (household_id IS NULL OR public.is_household_member(household_id))
  );
CREATE POLICY "savings_goals_delete_own" ON public.savings_goals
  FOR DELETE USING (user_id = auth.uid());

-- push_subscriptions
CREATE POLICY "push_subscriptions_select_own" ON public.push_subscriptions FOR SELECT USING (user_id = auth.uid());
CREATE POLICY "push_subscriptions_insert_own" ON public.push_subscriptions FOR INSERT WITH CHECK (user_id = auth.uid());
CREATE POLICY "push_subscriptions_update_own" ON public.push_subscriptions FOR UPDATE USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
CREATE POLICY "push_subscriptions_delete_own" ON public.push_subscriptions FOR DELETE USING (user_id = auth.uid());

-- rate_limits (users can inspect their usage, but mutations go strictly through consume_rate_limit RPC)
CREATE POLICY "rate_limits_select_own" ON public.rate_limits FOR SELECT USING (user_id = auth.uid());

-- 7. Grants for authenticated role (Supabase Postgres default)
GRANT USAGE ON SCHEMA public TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.rate_limits FROM authenticated;
GRANT EXECUTE ON FUNCTION public.is_household_member(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_household_owner(uuid, uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.seed_default_categories_for_user(uuid) FROM PUBLIC, authenticated;
GRANT EXECUTE ON FUNCTION public.accept_household_invitation(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.consume_rate_limit(text, integer, integer) TO authenticated;
