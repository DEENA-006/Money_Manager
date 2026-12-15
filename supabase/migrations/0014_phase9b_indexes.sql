-- Phase 9B Performance Indexes
-- Additive only; never modifies existing migrations (0001-0013).

-- 1. Speeds up delta/sync pulls and bootstrap ordered recent queries per user
CREATE INDEX IF NOT EXISTS idx_transactions_user_updated_at
  ON public.transactions (user_id, updated_at DESC)
  WHERE deleted_at IS NULL;

-- 2. Speeds up pending household invitation lookups by household and status
CREATE INDEX IF NOT EXISTS idx_household_invitations_hh_status
  ON public.household_invitations (household_id, status, expires_at DESC);

-- 3. Speeds up unread notification bell counts and recent unread lists
CREATE INDEX IF NOT EXISTS idx_notifications_user_unread_created
  ON public.notifications (user_id, created_at DESC)
  WHERE read_at IS NULL;
