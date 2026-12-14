-- Phase 9A Security Hardening: fix request_account_deletion() to check ALL owned households
-- instead of LIMIT 1 so a user owning multiple households cannot bypass ownership transfer checks.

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
  v_now timestamptz := now();
  v_sched timestamptz := now() + interval '7 days';
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  -- Block deletion if the user owns ANY household that still has other members
  IF EXISTS (
    SELECT 1
    FROM public.household_members owned
    JOIN public.household_members other
      ON other.household_id = owned.household_id
     AND other.user_id <> v_user_id
    WHERE owned.user_id = v_user_id
      AND owned.role = 'owner'
  ) OR EXISTS (
    SELECT 1
    FROM public.households h
    JOIN public.household_members other
      ON other.household_id = h.id
     AND other.user_id <> v_user_id
    WHERE h.user_id = v_user_id
  ) THEN
    RAISE EXCEPTION 'household_owner_transfer_required';
  END IF;

  -- Remove non-owner memberships cleanly so member rows are detached before grace window
  DELETE FROM public.household_members hm
  WHERE hm.user_id = v_user_id
    AND hm.role <> 'owner';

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
