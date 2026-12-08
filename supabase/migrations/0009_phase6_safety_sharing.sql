-- Phase 6: App Lock (PIN & WebAuthn), Cloud Backups (keep last 4), Household Activity Log, Co-Member Profiles & Member Filtering
-- Run this migration in Supabase SQL Editor after 0008_phase5_convenience.sql.

-- 1. Extend settings with App Lock and Weekly Backup preferences
ALTER TABLE public.settings
  ADD COLUMN IF NOT EXISTS app_lock_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS app_lock_pin_hash text,
  ADD COLUMN IF NOT EXISTS app_lock_timeout_seconds integer NOT NULL DEFAULT 300,
  ADD COLUMN IF NOT EXISTS app_lock_biometric_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS weekly_backup_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS last_weekly_backup_at timestamptz;

ALTER TABLE public.settings
  DROP CONSTRAINT IF EXISTS settings_app_lock_timeout_check;

ALTER TABLE public.settings
  ADD CONSTRAINT settings_app_lock_timeout_check
  CHECK (app_lock_timeout_seconds IN (0, 60, 300, 900, 1800));

-- 2. WebAuthn credentials metadata for biometric App Lock unlock (no plain-text secrets)
CREATE TABLE IF NOT EXISTS public.app_lock_credentials (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  credential_id text NOT NULL CHECK (char_length(trim(credential_id)) > 0 AND char_length(credential_id) <= 512),
  public_key text NOT NULL CHECK (char_length(trim(public_key)) > 0),
  counter bigint NOT NULL DEFAULT 0 CHECK (counter >= 0),
  device_label text CHECK (device_label IS NULL OR char_length(device_label) <= 120),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, credential_id)
);

CREATE INDEX IF NOT EXISTS idx_app_lock_credentials_user
  ON public.app_lock_credentials (user_id, created_at DESC);

ALTER TABLE public.app_lock_credentials ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS app_lock_credentials_select_own ON public.app_lock_credentials;
CREATE POLICY app_lock_credentials_select_own
  ON public.app_lock_credentials FOR SELECT USING ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS app_lock_credentials_insert_own ON public.app_lock_credentials;
CREATE POLICY app_lock_credentials_insert_own
  ON public.app_lock_credentials FOR INSERT WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS app_lock_credentials_update_own ON public.app_lock_credentials;
CREATE POLICY app_lock_credentials_update_own
  ON public.app_lock_credentials FOR UPDATE
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS app_lock_credentials_delete_own ON public.app_lock_credentials;
CREATE POLICY app_lock_credentials_delete_own
  ON public.app_lock_credentials FOR DELETE USING ((SELECT auth.uid()) = user_id);

-- 3. Cloud backups metadata (retaining latest 4 weekly/cloud snapshots per user in private storage)
CREATE TABLE IF NOT EXISTS public.user_backups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  source text NOT NULL CHECK (source IN ('manual', 'weekly_cron')),
  storage_path text NOT NULL CHECK (
    char_length(storage_path) > 0
    AND char_length(storage_path) <= 400
    AND position(user_id::text || '/' in storage_path) = 1
  ),
  file_name text NOT NULL CHECK (char_length(trim(file_name)) > 0 AND char_length(file_name) <= 180),
  file_size integer NOT NULL CHECK (file_size > 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_user_backups_user_created
  ON public.user_backups (user_id, created_at DESC);

ALTER TABLE public.user_backups ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS user_backups_select_own ON public.user_backups;
CREATE POLICY user_backups_select_own
  ON public.user_backups FOR SELECT USING ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS user_backups_insert_own ON public.user_backups;
CREATE POLICY user_backups_insert_own
  ON public.user_backups FOR INSERT WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS user_backups_delete_own ON public.user_backups;
CREATE POLICY user_backups_delete_own
  ON public.user_backups FOR DELETE USING ((SELECT auth.uid()) = user_id);

-- 4. Shared household activity log (strictly records non-private shared household activity ONLY)
CREATE TABLE IF NOT EXISTS public.household_activity_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  actor_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  entity_type text NOT NULL CHECK (entity_type IN ('transaction', 'budget', 'goal', 'household', 'member')),
  entity_id uuid,
  action text NOT NULL CHECK (action IN ('added', 'edited', 'deleted', 'invited', 'joined', 'left', 'removed', 'created')),
  summary text CHECK (summary IS NULL OR char_length(summary) <= 220),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_household_activity_hh_created
  ON public.household_activity_log (household_id, created_at DESC);

ALTER TABLE public.household_activity_log ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS household_activity_select_member ON public.household_activity_log;
CREATE POLICY household_activity_select_member
  ON public.household_activity_log
  FOR SELECT USING (public.is_household_member(household_id));

DROP POLICY IF EXISTS household_activity_insert_member ON public.household_activity_log;
CREATE POLICY household_activity_insert_member
  ON public.household_activity_log
  FOR INSERT WITH CHECK (
    actor_user_id = (SELECT auth.uid())
    AND public.is_household_member(household_id)
  );

-- 5. Automatic DB audit trigger: logs ONLY shared (non-private, household-linked) transaction events
CREATE OR REPLACE FUNCTION public.log_shared_transaction_activity()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_label text;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.household_id IS NOT NULL AND NEW.is_private = false AND NEW.deleted_at IS NULL THEN
      v_label := coalesce(nullif(trim(NEW.item), ''), NEW.type) || ' · ' || NEW.amount::text;
      INSERT INTO public.household_activity_log (household_id, actor_user_id, entity_type, entity_id, action, summary)
      VALUES (NEW.household_id, NEW.user_id, 'transaction', NEW.id, 'added', left(v_label, 220));
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD.household_id IS NOT NULL AND OLD.is_private = false AND NEW.is_private = true THEN
      -- If entry becomes private, erase any prior activity entry about it
      DELETE FROM public.household_activity_log
      WHERE household_id = OLD.household_id
        AND entity_type = 'transaction'
        AND entity_id = NEW.id;
      RETURN NEW;
    END IF;

    IF NEW.household_id IS NOT NULL AND NEW.is_private = false THEN
      v_label := coalesce(nullif(trim(NEW.item), ''), NEW.type) || ' · ' || NEW.amount::text;
      IF OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL THEN
        INSERT INTO public.household_activity_log (household_id, actor_user_id, entity_type, entity_id, action, summary)
        VALUES (NEW.household_id, NEW.user_id, 'transaction', NEW.id, 'deleted', left(v_label, 220));
      ELSIF NEW.deleted_at IS NULL AND (
        OLD.amount IS DISTINCT FROM NEW.amount
        OR OLD.item IS DISTINCT FROM NEW.item
        OR OLD.note IS DISTINCT FROM NEW.note
        OR OLD.category_id IS DISTINCT FROM NEW.category_id
        OR OLD.tx_date IS DISTINCT FROM NEW.tx_date
        OR OLD.type IS DISTINCT FROM NEW.type
      ) THEN
        INSERT INTO public.household_activity_log (household_id, actor_user_id, entity_type, entity_id, action, summary)
        VALUES (NEW.household_id, NEW.user_id, 'transaction', NEW.id, 'edited', left(v_label, 220));
      END IF;
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'DELETE' THEN
    IF OLD.household_id IS NOT NULL AND OLD.is_private = false THEN
      v_label := coalesce(nullif(trim(OLD.item), ''), OLD.type) || ' · ' || OLD.amount::text;
      INSERT INTO public.household_activity_log (household_id, actor_user_id, entity_type, entity_id, action, summary)
      VALUES (OLD.household_id, OLD.user_id, 'transaction', OLD.id, 'deleted', left(v_label, 220));
    END IF;
    RETURN OLD;
  END IF;

  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_log_shared_tx_activity ON public.transactions;
CREATE TRIGGER trg_log_shared_tx_activity
  AFTER INSERT OR UPDATE OR DELETE ON public.transactions
  FOR EACH ROW EXECUTE FUNCTION public.log_shared_transaction_activity();

-- 6. Co-member profiles policy + immediate cleanup when a household member is removed/leaves
DROP POLICY IF EXISTS profiles_select_own ON public.profiles;
DROP POLICY IF EXISTS "profiles_select_own" ON public.profiles;
DROP POLICY IF EXISTS profiles_select_own_or_co_member ON public.profiles;
CREATE POLICY profiles_select_own_or_co_member
  ON public.profiles FOR SELECT
  USING (
    user_id = (SELECT auth.uid())
    OR EXISTS (
      SELECT 1
      FROM public.household_members m1
      JOIN public.household_members m2 ON m1.household_id = m2.household_id
      WHERE m1.user_id = (SELECT auth.uid())
        AND m2.user_id = profiles.user_id
    )
  );

CREATE OR REPLACE FUNCTION public.clear_active_household_on_member_delete()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.settings
  SET active_household_id = NULL,
      updated_at = now()
  WHERE user_id = OLD.user_id
    AND active_household_id = OLD.household_id;

  -- Detach non-private items authored by the departing user from household visibility cleanly
  UPDATE public.transactions
  SET household_id = NULL,
      updated_at = now()
  WHERE user_id = OLD.user_id
    AND household_id = OLD.household_id;

  UPDATE public.budgets
  SET household_id = NULL,
      updated_at = now()
  WHERE user_id = OLD.user_id
    AND household_id = OLD.household_id;

  UPDATE public.savings_goals
  SET household_id = NULL,
      updated_at = now()
  WHERE user_id = OLD.user_id
    AND household_id = OLD.household_id;

  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS trg_clear_active_household_on_member_delete ON public.household_members;
CREATE TRIGGER trg_clear_active_household_on_member_delete
  AFTER DELETE ON public.household_members
  FOR EACH ROW EXECUTE FUNCTION public.clear_active_household_on_member_delete();

-- Ensure household creator's active_household_id sets immediately and accept/decline updates active_household_id cleanly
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

  UPDATE public.settings
  SET active_household_id = NEW.id,
      updated_at = now()
  WHERE user_id = NEW.user_id;

  INSERT INTO public.household_activity_log (household_id, actor_user_id, entity_type, entity_id, action, summary)
  VALUES (NEW.id, NEW.user_id, 'household', NEW.id, 'created', NEW.name);

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.respond_household_invitation(
  p_invitation_id uuid,
  p_decision text
)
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

  IF p_decision NOT IN ('accepted', 'declined') THEN
    RAISE EXCEPTION 'Invalid invitation decision';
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
  SET status = p_decision, updated_at = now()
  WHERE id = v_inv.id;

  IF p_decision = 'accepted' THEN
    INSERT INTO public.household_members (household_id, user_id, role)
    VALUES (v_inv.household_id, v_user_id, v_inv.role)
    ON CONFLICT (household_id, user_id) DO NOTHING;

    UPDATE public.settings
    SET active_household_id = v_inv.household_id,
        updated_at = now()
    WHERE user_id = v_user_id;

    INSERT INTO public.household_activity_log (household_id, actor_user_id, entity_type, entity_id, action, summary)
    VALUES (v_inv.household_id, v_user_id, 'member', v_user_id, 'joined', v_email);
  END IF;

  RETURN v_inv.household_id;
END;
$$;

-- 7. Member-aware Analytics & History SQL aggregators (SECURITY INVOKER preserves strict RLS + excludes co-member is_private = true)
CREATE OR REPLACE FUNCTION public.fn_period_summary_member(
  p_start_date date,
  p_end_date date,
  p_member_id uuid DEFAULT NULL
)
RETURNS TABLE (
  total_in numeric(14, 2),
  total_out numeric(14, 2),
  balance numeric(14, 2),
  count integer,
  needs_total numeric(14, 2),
  wants_total numeric(14, 2),
  untagged_spend numeric(14, 2),
  category_totals jsonb
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  WITH viewer_prefs AS (
    SELECT coalesce(
      (SELECT nullif(s.timezone, '') FROM public.settings s WHERE s.user_id = auth.uid() LIMIT 1),
      'Asia/Kolkata'
    ) AS tz
  ),
  scoped_tx AS (
    SELECT
      t.category_id,
      t.type,
      t.amount,
      t.need_want
    FROM public.transactions t
    CROSS JOIN viewer_prefs vp
    WHERE t.deleted_at IS NULL
      AND (t.tx_at AT TIME ZONE vp.tz)::date BETWEEN p_start_date AND p_end_date
      AND (p_member_id IS NULL OR t.user_id = p_member_id)
      AND (
        t.user_id = auth.uid()
        OR (
          t.household_id IS NOT NULL
          AND t.is_private = false
          AND public.is_household_member(t.household_id)
        )
      )
  ),
  by_cat AS (
    SELECT
      category_id,
      coalesce(sum(amount) FILTER (WHERE type = 'income'), 0)::numeric(14, 2) AS cat_in,
      coalesce(sum(amount) FILTER (WHERE type = 'expense'), 0)::numeric(14, 2) AS cat_out,
      count(*)::int AS cat_count
    FROM scoped_tx
    GROUP BY category_id
  ),
  cat_json AS (
    SELECT
      coalesce(
        jsonb_agg(
          jsonb_build_object(
            'category_id', category_id,
            'total_in', cat_in,
            'total_out', cat_out,
            'balance', (cat_in - cat_out)::numeric(14, 2),
            'count', cat_count
          )
          ORDER BY cat_out DESC, cat_in DESC
        ),
        '[]'::jsonb
      ) AS category_totals
    FROM by_cat
  ),
  totals AS (
    SELECT
      coalesce(sum(amount) FILTER (WHERE type = 'income'), 0)::numeric(14, 2) AS total_in,
      coalesce(sum(amount) FILTER (WHERE type = 'expense'), 0)::numeric(14, 2) AS total_out,
      count(*)::int AS count,
      coalesce(sum(amount) FILTER (WHERE type = 'expense' AND need_want = 'need'), 0)::numeric(14, 2) AS needs_total,
      coalesce(sum(amount) FILTER (WHERE type = 'expense' AND need_want = 'want'), 0)::numeric(14, 2) AS wants_total,
      coalesce(sum(amount) FILTER (WHERE type = 'expense' AND need_want IS NULL), 0)::numeric(14, 2) AS untagged_spend
    FROM scoped_tx
  )
  SELECT
    totals.total_in,
    totals.total_out,
    (totals.total_in - totals.total_out)::numeric(14, 2) AS balance,
    totals.count,
    totals.needs_total,
    totals.wants_total,
    totals.untagged_spend,
    cat_json.category_totals
  FROM totals
  CROSS JOIN cat_json;
$$;

CREATE OR REPLACE FUNCTION public.fn_history_summary_member(
  p_start_date date DEFAULT NULL,
  p_end_date date DEFAULT NULL,
  p_category_id uuid DEFAULT NULL,
  p_type text DEFAULT NULL,
  p_need_want text DEFAULT NULL,
  p_q text DEFAULT NULL,
  p_member_id uuid DEFAULT NULL
)
RETURNS TABLE (
  total_in numeric(14, 2),
  total_out numeric(14, 2),
  balance numeric(14, 2),
  count integer
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  WITH scoped AS (
    SELECT t.type, t.amount
    FROM public.transactions t
    WHERE t.deleted_at IS NULL
      AND (p_member_id IS NULL OR t.user_id = p_member_id)
      AND (
        t.user_id = auth.uid()
        OR (
          t.household_id IS NOT NULL
          AND t.is_private = false
          AND public.is_household_member(t.household_id)
        )
      )
      AND (p_start_date IS NULL OR t.tx_date >= p_start_date)
      AND (p_end_date IS NULL OR t.tx_date <= p_end_date)
      AND (p_category_id IS NULL OR t.category_id = p_category_id)
      AND (p_type IS NULL OR t.type = p_type)
      AND (p_need_want IS NULL OR t.need_want = p_need_want)
      AND (
        p_q IS NULL
        OR p_q = ''
        OR t.item ILIKE ('%' || replace(replace(replace(p_q, '%', ''), '_', ''), ',', '') || '%')
        OR t.note ILIKE ('%' || replace(replace(replace(p_q, '%', ''), '_', ''), ',', '') || '%')
      )
  )
  SELECT
    coalesce(sum(amount) FILTER (WHERE type = 'income'), 0)::numeric(14, 2) AS total_in,
    coalesce(sum(amount) FILTER (WHERE type = 'expense'), 0)::numeric(14, 2) AS total_out,
    (
      coalesce(sum(amount) FILTER (WHERE type = 'income'), 0) -
      coalesce(sum(amount) FILTER (WHERE type = 'expense'), 0)
    )::numeric(14, 2) AS balance,
    count(*)::int AS count
  FROM scoped;
$$;

CREATE OR REPLACE FUNCTION public.fn_member_daily_series(
  p_start_date date,
  p_end_date date,
  p_member_id uuid DEFAULT NULL
)
RETURNS TABLE (
  period_date date,
  month_key text,
  total_in numeric(14, 2),
  total_out numeric(14, 2),
  balance numeric(14, 2),
  count integer,
  needs_total numeric(14, 2),
  wants_total numeric(14, 2),
  untagged_spend numeric(14, 2),
  category_totals jsonb
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  WITH viewer_prefs AS (
    SELECT coalesce(
      (SELECT nullif(s.timezone, '') FROM public.settings s WHERE s.user_id = auth.uid() LIMIT 1),
      'Asia/Kolkata'
    ) AS tz
  ),
  scoped AS (
    SELECT
      (t.tx_at AT TIME ZONE vp.tz)::date AS period_date,
      to_char((t.tx_at AT TIME ZONE vp.tz)::date, 'YYYY-MM') AS month_key,
      t.category_id,
      t.type,
      t.amount,
      t.need_want
    FROM public.transactions t
    CROSS JOIN viewer_prefs vp
    WHERE t.deleted_at IS NULL
      AND (t.tx_at AT TIME ZONE vp.tz)::date BETWEEN p_start_date AND p_end_date
      AND (p_member_id IS NULL OR t.user_id = p_member_id)
      AND (
        t.user_id = auth.uid()
        OR (
          t.household_id IS NOT NULL
          AND t.is_private = false
          AND public.is_household_member(t.household_id)
        )
      )
  ),
  agg AS (
    SELECT
      period_date,
      month_key,
      coalesce(sum(amount) FILTER (WHERE type = 'income'), 0)::numeric(14, 2) AS total_in,
      coalesce(sum(amount) FILTER (WHERE type = 'expense'), 0)::numeric(14, 2) AS total_out,
      count(*)::int AS count,
      coalesce(sum(amount) FILTER (WHERE type = 'expense' AND need_want = 'need'), 0)::numeric(14, 2) AS needs_total,
      coalesce(sum(amount) FILTER (WHERE type = 'expense' AND need_want = 'want'), 0)::numeric(14, 2) AS wants_total,
      coalesce(sum(amount) FILTER (WHERE type = 'expense' AND need_want IS NULL), 0)::numeric(14, 2) AS untagged_spend
    FROM scoped
    GROUP BY period_date, month_key
  )
  SELECT
    period_date,
    month_key,
    total_in,
    total_out,
    (total_in - total_out)::numeric(14, 2) AS balance,
    count,
    needs_total,
    wants_total,
    untagged_spend,
    '[]'::jsonb AS category_totals
  FROM agg
  ORDER BY period_date ASC;
$$;

CREATE OR REPLACE FUNCTION public.fn_member_monthly_series(
  p_start_month text,
  p_end_month text,
  p_member_id uuid DEFAULT NULL
)
RETURNS TABLE (
  month_key text,
  month_start date,
  total_in numeric(14, 2),
  total_out numeric(14, 2),
  balance numeric(14, 2),
  count integer,
  needs_total numeric(14, 2),
  wants_total numeric(14, 2),
  untagged_spend numeric(14, 2),
  category_totals jsonb
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  WITH viewer_prefs AS (
    SELECT coalesce(
      (SELECT nullif(s.timezone, '') FROM public.settings s WHERE s.user_id = auth.uid() LIMIT 1),
      'Asia/Kolkata'
    ) AS tz
  ),
  scoped AS (
    SELECT
      to_char((t.tx_at AT TIME ZONE vp.tz)::date, 'YYYY-MM') AS month_key,
      date_trunc('month', (t.tx_at AT TIME ZONE vp.tz))::date AS month_start,
      t.type,
      t.amount,
      t.need_want
    FROM public.transactions t
    CROSS JOIN viewer_prefs vp
    WHERE t.deleted_at IS NULL
      AND (p_member_id IS NULL OR t.user_id = p_member_id)
      AND (
        t.user_id = auth.uid()
        OR (
          t.household_id IS NOT NULL
          AND t.is_private = false
          AND public.is_household_member(t.household_id)
        )
      )
  ),
  agg AS (
    SELECT
      month_key,
      min(month_start) AS month_start,
      coalesce(sum(amount) FILTER (WHERE type = 'income'), 0)::numeric(14, 2) AS total_in,
      coalesce(sum(amount) FILTER (WHERE type = 'expense'), 0)::numeric(14, 2) AS total_out,
      count(*)::int AS count,
      coalesce(sum(amount) FILTER (WHERE type = 'expense' AND need_want = 'need'), 0)::numeric(14, 2) AS needs_total,
      coalesce(sum(amount) FILTER (WHERE type = 'expense' AND need_want = 'want'), 0)::numeric(14, 2) AS wants_total,
      coalesce(sum(amount) FILTER (WHERE type = 'expense' AND need_want IS NULL), 0)::numeric(14, 2) AS untagged_spend
    FROM scoped
    WHERE month_key BETWEEN p_start_month AND p_end_month
    GROUP BY month_key
  )
  SELECT
    month_key,
    month_start,
    total_in,
    total_out,
    (total_in - total_out)::numeric(14, 2) AS balance,
    count,
    needs_total,
    wants_total,
    untagged_spend,
    '[]'::jsonb AS category_totals
  FROM agg
  ORDER BY month_key ASC;
$$;

-- 8. Privileges
REVOKE ALL ON
  public.app_lock_credentials,
  public.user_backups,
  public.household_activity_log
FROM anon;

GRANT SELECT, INSERT, UPDATE, DELETE ON
  public.app_lock_credentials
TO authenticated;

GRANT SELECT, INSERT, DELETE ON
  public.user_backups
TO authenticated;

GRANT SELECT, INSERT ON
  public.household_activity_log
TO authenticated;

REVOKE ALL ON FUNCTION public.respond_household_invitation(uuid, text) FROM anon;
GRANT EXECUTE ON FUNCTION public.respond_household_invitation(uuid, text) TO authenticated;
REVOKE ALL ON FUNCTION public.fn_period_summary_member(date, date, uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.fn_period_summary_member(date, date, uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.fn_history_summary_member(date, date, uuid, text, text, text, uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.fn_history_summary_member(date, date, uuid, text, text, text, uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.fn_member_daily_series(date, date, uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.fn_member_daily_series(date, date, uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.fn_member_monthly_series(text, text, uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.fn_member_monthly_series(text, text, uuid) TO authenticated;

-- 9. Private 'backups' Storage Bucket & Policies (runs when Supabase Storage schema exists)
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'storage' AND table_name = 'buckets'
  ) THEN
    INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    VALUES (
      'backups',
      'backups',
      false,
      10485760,
      ARRAY['application/json', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']
    )
    ON CONFLICT (id) DO UPDATE SET
      public = false,
      file_size_limit = 10485760,
      allowed_mime_types = ARRAY['application/json', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'];
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'storage' AND table_name = 'objects'
  ) THEN
    DROP POLICY IF EXISTS "backups_select_own" ON storage.objects;
    CREATE POLICY "backups_select_own"
      ON storage.objects FOR SELECT TO authenticated
      USING (bucket_id = 'backups' AND (storage.foldername(name))[1] = auth.uid()::text);

    DROP POLICY IF EXISTS "backups_insert_own" ON storage.objects;
    CREATE POLICY "backups_insert_own"
      ON storage.objects FOR INSERT TO authenticated
      WITH CHECK (bucket_id = 'backups' AND (storage.foldername(name))[1] = auth.uid()::text);

    DROP POLICY IF EXISTS "backups_update_own" ON storage.objects;
    CREATE POLICY "backups_update_own"
      ON storage.objects FOR UPDATE TO authenticated
      USING (bucket_id = 'backups' AND (storage.foldername(name))[1] = auth.uid()::text)
      WITH CHECK (bucket_id = 'backups' AND (storage.foldername(name))[1] = auth.uid()::text);

    DROP POLICY IF EXISTS "backups_delete_own" ON storage.objects;
    CREATE POLICY "backups_delete_own"
      ON storage.objects FOR DELETE TO authenticated
      USING (bucket_id = 'backups' AND (storage.foldername(name))[1] = auth.uid()::text);
  END IF;
END $$;
