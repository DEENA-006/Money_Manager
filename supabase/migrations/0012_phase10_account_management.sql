-- Phase 10: Account Management, Private Avatars Bucket, Deletion Grace Period, Plan Flags, Delivery Telemetry & Owner Aggregate Admin Counts
-- Run this migration in Supabase SQL Editor after 0011_phase8_reports_calendar.sql.

-- 1. Extend profiles with avatar, plan flag ('free' | 'premium'), minimal DAU date, and 7-day deletion window
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS avatar_path text,
  ADD COLUMN IF NOT EXISTS plan text NOT NULL DEFAULT 'free',
  ADD COLUMN IF NOT EXISTS last_active_date date,
  ADD COLUMN IF NOT EXISTS deletion_requested_at timestamptz,
  ADD COLUMN IF NOT EXISTS deletion_scheduled_for timestamptz;

ALTER TABLE public.profiles
  DROP CONSTRAINT IF EXISTS profiles_plan_check;

ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_plan_check CHECK (plan IN ('free', 'premium'));

ALTER TABLE public.profiles
  DROP CONSTRAINT IF EXISTS profiles_avatar_path_check;

ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_avatar_path_check CHECK (
    avatar_path IS NULL
    OR (
      char_length(avatar_path) <= 400
      AND position(user_id::text || '/' in avatar_path) = 1
    )
  );

CREATE INDEX IF NOT EXISTS idx_profiles_deletion_due
  ON public.profiles (deletion_scheduled_for)
  WHERE deletion_requested_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_profiles_last_active_date
  ON public.profiles (last_active_date);

-- Grandfather existing monthly report email opt-in users as 'premium'
INSERT INTO public.profiles (user_id, plan)
SELECT s.user_id, 'premium'
FROM public.settings s
WHERE s.monthly_report_email_enabled = true
ON CONFLICT (user_id) DO UPDATE
SET plan = 'premium', updated_at = now()
WHERE public.profiles.plan <> 'premium';

-- 2. Strict owner-only RLS on profiles (never expose avatar_path, plan, deletion timestamps, or last_active_date to co-members)
DROP POLICY IF EXISTS profiles_select_own_or_co_member ON public.profiles;
DROP POLICY IF EXISTS profiles_select_own ON public.profiles;
DROP POLICY IF EXISTS "profiles_select_own" ON public.profiles;
CREATE POLICY profiles_select_own
  ON public.profiles FOR SELECT
  USING (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS profiles_insert_own ON public.profiles;
DROP POLICY IF EXISTS "profiles_insert_own" ON public.profiles;
CREATE POLICY profiles_insert_own
  ON public.profiles FOR INSERT
  WITH CHECK (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS profiles_update_own ON public.profiles;
DROP POLICY IF EXISTS "profiles_update_own" ON public.profiles;
CREATE POLICY profiles_update_own
  ON public.profiles FOR UPDATE
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));

REVOKE DELETE ON public.profiles FROM anon, authenticated;

-- Protect plan & deletion timestamps from direct client-side mutation
CREATE OR REPLACE FUNCTION public.protect_profile_restricted_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_jwt_role text := coalesce(auth.jwt() ->> 'role', '');
BEGIN
  IF (auth.uid() IS NOT NULL AND v_jwt_role <> 'service_role')
     OR current_user = 'authenticated' THEN
    IF NEW.plan IS DISTINCT FROM OLD.plan THEN
      RAISE EXCEPTION 'Forbidden: plan cannot be changed by user';
    END IF;

    IF coalesce(current_setting('mm.internal_account_op', true), '') <> '1' AND (
      NEW.deletion_requested_at IS DISTINCT FROM OLD.deletion_requested_at
      OR NEW.deletion_scheduled_for IS DISTINCT FROM OLD.deletion_scheduled_for
    ) THEN
      RAISE EXCEPTION 'Forbidden: use account deletion RPC helpers';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_profile_restricted_columns ON public.profiles;
CREATE TRIGGER trg_protect_profile_restricted_columns
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.protect_profile_restricted_columns();

-- 3. Narrow household member profile helper (exposes ONLY display_name & email inside the member's household)
CREATE OR REPLACE FUNCTION public.list_household_member_profiles(p_household_id uuid)
RETURNS TABLE (
  user_id uuid,
  display_name text,
  email text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT p.user_id, p.display_name, p.email
  FROM public.household_members hm
  JOIN public.profiles p ON p.user_id = hm.user_id
  WHERE hm.household_id = p_household_id
    AND public.is_household_member(p_household_id);
$$;

REVOKE ALL ON FUNCTION public.list_household_member_profiles(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_household_member_profiles(uuid) TO authenticated;

-- 4. Support household ownership transfer + activity log action
ALTER TABLE public.household_activity_log
  DROP CONSTRAINT IF EXISTS household_activity_log_action_check;

ALTER TABLE public.household_activity_log
  ADD CONSTRAINT household_activity_log_action_check CHECK (
    action IN (
      'added',
      'edited',
      'deleted',
      'invited',
      'joined',
      'left',
      'removed',
      'created',
      'transferred'
    )
  );

CREATE OR REPLACE FUNCTION public.transfer_household_ownership(
  p_household_id uuid,
  p_new_owner_user_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller uuid := auth.uid();
  v_hh_owner uuid;
  v_target_member_id uuid;
  v_summary text;
BEGIN
  IF v_caller IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF p_new_owner_user_id = v_caller THEN
    RAISE EXCEPTION 'Cannot transfer ownership to yourself';
  END IF;

  SELECT user_id INTO v_hh_owner
  FROM public.households
  WHERE id = p_household_id;

  IF v_hh_owner IS NULL OR v_hh_owner <> v_caller OR NOT public.is_household_owner(p_household_id, v_caller) THEN
    RAISE EXCEPTION 'Only the household owner can transfer ownership';
  END IF;

  SELECT id INTO v_target_member_id
  FROM public.household_members
  WHERE household_id = p_household_id
    AND user_id = p_new_owner_user_id;

  IF v_target_member_id IS NULL THEN
    RAISE EXCEPTION 'Target user is not a member of this household';
  END IF;

  UPDATE public.households
  SET user_id = p_new_owner_user_id,
      updated_at = now()
  WHERE id = p_household_id;

  UPDATE public.household_members
  SET role = 'owner'
  WHERE household_id = p_household_id
    AND user_id = p_new_owner_user_id;

  UPDATE public.household_members
  SET role = 'member'
  WHERE household_id = p_household_id
    AND user_id = v_caller;

  SELECT coalesce(nullif(trim(display_name), ''), email, p_new_owner_user_id::text)
  INTO v_summary
  FROM public.profiles
  WHERE user_id = p_new_owner_user_id;

  INSERT INTO public.household_activity_log (
    household_id,
    actor_user_id,
    entity_type,
    entity_id,
    action,
    summary
  )
  VALUES (
    p_household_id,
    v_caller,
    'member',
    p_new_owner_user_id,
    'transferred',
    left(coalesce(v_summary, p_new_owner_user_id::text), 220)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.transfer_household_ownership(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.transfer_household_ownership(uuid, uuid) TO authenticated;

-- 5. Extend notifications type & add privacy-safe delivery log for sent/failed telemetry
ALTER TABLE public.notifications
  DROP CONSTRAINT IF EXISTS notifications_type_check;

ALTER TABLE public.notifications
  ADD CONSTRAINT notifications_type_check CHECK (
    type IN (
      'reminder',
      'nudge',
      'weekly_summary',
      'budget_alert',
      'due_reminder',
      'unusual_spending',
      'account_security',
      'system'
    )
  );

CREATE TABLE IF NOT EXISTS public.notification_delivery_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  channel text NOT NULL CHECK (channel IN ('push', 'email', 'telegram', 'in_app')),
  status text NOT NULL CHECK (status IN ('sent', 'failed')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_notification_delivery_logs_status_created
  ON public.notification_delivery_logs (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_notification_delivery_logs_user
  ON public.notification_delivery_logs (user_id, created_at DESC);

ALTER TABLE public.notification_delivery_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS notification_delivery_logs_select_own ON public.notification_delivery_logs;
CREATE POLICY notification_delivery_logs_select_own
  ON public.notification_delivery_logs FOR SELECT USING ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS notification_delivery_logs_insert_own ON public.notification_delivery_logs;
CREATE POLICY notification_delivery_logs_insert_own
  ON public.notification_delivery_logs FOR INSERT WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS notification_delivery_logs_delete_own ON public.notification_delivery_logs;
CREATE POLICY notification_delivery_logs_delete_own
  ON public.notification_delivery_logs FOR DELETE USING ((SELECT auth.uid()) = user_id);

REVOKE ALL ON public.notification_delivery_logs FROM anon;
GRANT SELECT, INSERT, DELETE ON public.notification_delivery_logs TO authenticated;

-- 6. Account deletion grace-period RPCs (enforces household owner blocker & member removal atomically)
CREATE OR REPLACE FUNCTION public.request_account_deletion()
RETURNS TABLE (
  deletion_requested_at timestamptz,
  deletion_scheduled_for timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_hh RECORD;
  v_other_members integer := 0;
  v_now timestamptz := now();
  v_sched timestamptz := now() + interval '7 days';
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT hm.id, hm.household_id, hm.role
  INTO v_hh
  FROM public.household_members hm
  WHERE hm.user_id = v_user_id
  LIMIT 1;

  IF FOUND THEN
    IF v_hh.role = 'owner' THEN
      SELECT count(*)::int INTO v_other_members
      FROM public.household_members
      WHERE household_id = v_hh.household_id
        AND user_id <> v_user_id;

      IF v_other_members > 0 THEN
        RAISE EXCEPTION 'household_owner_transfer_required';
      END IF;
    ELSE
      -- Non-owner member: immediately remove membership so nothing of theirs remains visible
      DELETE FROM public.household_members
      WHERE id = v_hh.id
        AND user_id = v_user_id;
    END IF;
  END IF;

  PERFORM set_config('mm.internal_account_op', '1', true);

  INSERT INTO public.profiles (user_id, deletion_requested_at, deletion_scheduled_for)
  VALUES (v_user_id, v_now, v_sched)
  ON CONFLICT (user_id) DO UPDATE
  SET deletion_requested_at = v_now,
      deletion_scheduled_for = v_sched,
      updated_at = v_now;

  RETURN QUERY SELECT v_now, v_sched;
END;
$$;

REVOKE ALL ON FUNCTION public.request_account_deletion() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_account_deletion() TO authenticated;

CREATE OR REPLACE FUNCTION public.cancel_account_deletion()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  PERFORM set_config('mm.internal_account_op', '1', true);

  UPDATE public.profiles
  SET deletion_requested_at = NULL,
      deletion_scheduled_for = NULL,
      updated_at = now()
  WHERE user_id = v_user_id;
END;
$$;

REVOKE ALL ON FUNCTION public.cancel_account_deletion() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cancel_account_deletion() TO authenticated;

-- 7. Service-role-only permanent user purge (called by hourly cron after 7-day grace expires; idempotent)
CREATE OR REPLACE FUNCTION public.purge_user_app_data(p_target_user_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_jwt_role text := coalesce(auth.jwt() ->> 'role', '');
  v_owned_hh uuid;
  v_other_members integer := 0;
BEGIN
  IF (auth.uid() IS NOT NULL AND v_jwt_role <> 'service_role')
     OR current_user = 'authenticated' THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;

  -- Safety check: never orphan a multi-member household if ownership changed during grace window
  FOR v_owned_hh IN
    SELECT h.id FROM public.households h WHERE h.user_id = p_target_user_id
  LOOP
    SELECT count(*)::int INTO v_other_members
    FROM public.household_members hm
    WHERE hm.household_id = v_owned_hh
      AND hm.user_id <> p_target_user_id;

    IF v_other_members > 0 THEN
      RAISE EXCEPTION 'household_owner_transfer_required';
    END IF;
  END LOOP;

  -- Remove non-owner household memberships first so triggers detach household_id cleanly
  DELETE FROM public.household_members WHERE user_id = p_target_user_id;

  -- Wipe user-owned data across every table in FK-safe order
  DELETE FROM public.transaction_receipts WHERE user_id = p_target_user_id;
  DELETE FROM public.merchant_category_mappings WHERE user_id = p_target_user_id;
  DELETE FROM public.import_batches WHERE user_id = p_target_user_id;
  DELETE FROM public.alert_dispatch_log WHERE user_id = p_target_user_id;
  DELETE FROM public.loan_rate_changes WHERE user_id = p_target_user_id;
  DELETE FROM public.loans WHERE user_id = p_target_user_id;
  DELETE FROM public.bills_dues WHERE user_id = p_target_user_id;
  DELETE FROM public.planned_expenses WHERE user_id = p_target_user_id;
  DELETE FROM public.unusual_alerts WHERE user_id = p_target_user_id;
  DELETE FROM public.unusual_alert_feedback WHERE user_id = p_target_user_id;
  DELETE FROM public.saved_report_views WHERE user_id = p_target_user_id;
  DELETE FROM public.report_share_links WHERE user_id = p_target_user_id;
  DELETE FROM public.monthly_report_dispatch_log WHERE user_id = p_target_user_id;
  DELETE FROM public.user_backups WHERE user_id = p_target_user_id;
  DELETE FROM public.app_lock_credentials WHERE user_id = p_target_user_id;
  DELETE FROM public.notification_delivery_logs WHERE user_id = p_target_user_id;
  DELETE FROM public.notifications WHERE user_id = p_target_user_id;
  DELETE FROM public.reminder_log WHERE user_id = p_target_user_id;
  DELETE FROM public.telegram_link_codes WHERE user_id = p_target_user_id;
  DELETE FROM public.push_subscriptions WHERE user_id = p_target_user_id;
  DELETE FROM public.daily_logs WHERE user_id = p_target_user_id;
  DELETE FROM public.transactions WHERE user_id = p_target_user_id;
  DELETE FROM public.recurring_rules WHERE user_id = p_target_user_id;
  DELETE FROM public.shortcuts WHERE user_id = p_target_user_id;
  DELETE FROM public.budgets WHERE user_id = p_target_user_id;
  DELETE FROM public.savings_goals WHERE user_id = p_target_user_id;
  DELETE FROM public.categories WHERE user_id = p_target_user_id;
  DELETE FROM public.household_invitations WHERE user_id = p_target_user_id;
  DELETE FROM public.household_activity_log WHERE actor_user_id = p_target_user_id;
  DELETE FROM public.households WHERE user_id = p_target_user_id;
  DELETE FROM public.rate_limits WHERE user_id = p_target_user_id;
  DELETE FROM public.user_consents WHERE user_id = p_target_user_id;
  DELETE FROM public.settings WHERE user_id = p_target_user_id;
  DELETE FROM public.profiles WHERE user_id = p_target_user_id;

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.purge_user_app_data(uuid) FROM PUBLIC, anon, authenticated;

-- 8. Server-only aggregate admin counts RPC (returns integer counts ONLY — zero personal or financial rows)
CREATE OR REPLACE FUNCTION public.admin_dashboard_counts()
RETURNS TABLE (
  total_users bigint,
  new_users_7d bigint,
  new_users_30d bigint,
  daily_active_users bigint,
  notifications_sent bigint,
  notifications_failed bigint,
  pending_deletions bigint
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_jwt_role text := coalesce(auth.jwt() ->> 'role', '');
BEGIN
  IF (auth.uid() IS NOT NULL AND v_jwt_role <> 'service_role')
     OR current_user = 'authenticated' THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;

  RETURN QUERY
  SELECT
    (SELECT count(*) FROM public.profiles)::bigint AS total_users,
    (SELECT count(*) FROM public.profiles WHERE created_at >= now() - interval '7 days')::bigint AS new_users_7d,
    (SELECT count(*) FROM public.profiles WHERE created_at >= now() - interval '30 days')::bigint AS new_users_30d,
    (SELECT count(*) FROM public.profiles WHERE last_active_date = (now() AT TIME ZONE 'UTC')::date)::bigint AS daily_active_users,
    (
      (SELECT count(*) FROM public.notification_delivery_logs WHERE status = 'sent')
      + (SELECT count(*) FROM public.reminder_log)
      + (SELECT count(*) FROM public.alert_dispatch_log)
      + (SELECT count(*) FROM public.monthly_report_dispatch_log)
    )::bigint AS notifications_sent,
    (SELECT count(*) FROM public.notification_delivery_logs WHERE status = 'failed')::bigint AS notifications_failed,
    (SELECT count(*) FROM public.profiles WHERE deletion_requested_at IS NOT NULL)::bigint AS pending_deletions;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_dashboard_counts() FROM PUBLIC, anon, authenticated;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT EXECUTE ON FUNCTION public.purge_user_app_data(uuid) TO service_role;
    GRANT EXECUTE ON FUNCTION public.admin_dashboard_counts() TO service_role;
  END IF;
END $$;

-- 9. Private 'avatars' Storage Bucket & RLS Policies (2 MB limit, JPG / PNG / WebP)
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'storage' AND table_name = 'buckets'
  ) THEN
    INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    VALUES (
      'avatars',
      'avatars',
      false,
      2097152,
      ARRAY['image/jpeg', 'image/png', 'image/webp']
    )
    ON CONFLICT (id) DO UPDATE SET
      public = false,
      file_size_limit = 2097152,
      allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp'];
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'storage' AND table_name = 'objects'
  ) THEN
    DROP POLICY IF EXISTS "avatars_select_own" ON storage.objects;
    CREATE POLICY "avatars_select_own"
      ON storage.objects FOR SELECT TO authenticated
      USING (bucket_id = 'avatars' AND (storage.foldername(name))[1] = auth.uid()::text);

    DROP POLICY IF EXISTS "avatars_insert_own" ON storage.objects;
    CREATE POLICY "avatars_insert_own"
      ON storage.objects FOR INSERT TO authenticated
      WITH CHECK (bucket_id = 'avatars' AND (storage.foldername(name))[1] = auth.uid()::text);

    DROP POLICY IF EXISTS "avatars_update_own" ON storage.objects;
    CREATE POLICY "avatars_update_own"
      ON storage.objects FOR UPDATE TO authenticated
      USING (bucket_id = 'avatars' AND (storage.foldername(name))[1] = auth.uid()::text)
      WITH CHECK (bucket_id = 'avatars' AND (storage.foldername(name))[1] = auth.uid()::text);

    DROP POLICY IF EXISTS "avatars_delete_own" ON storage.objects;
    CREATE POLICY "avatars_delete_own"
      ON storage.objects FOR DELETE TO authenticated
      USING (bucket_id = 'avatars' AND (storage.foldername(name))[1] = auth.uid()::text);
  END IF;
END $$;
