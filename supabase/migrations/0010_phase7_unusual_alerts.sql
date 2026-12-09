-- Phase 7 (Reduced): Rule-Based Unusual Spending Alerts & User Pattern Feedback (No AI)
-- Run this migration in Supabase SQL Editor after 0009_phase6_safety_sharing.sql.

-- 1. Extend settings with Unusual Spending Alert preferences
ALTER TABLE public.settings
  ADD COLUMN IF NOT EXISTS unusual_alerts_enabled boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS unusual_alert_sensitivity text NOT NULL DEFAULT 'medium',
  ADD COLUMN IF NOT EXISTS unusual_alerts_push_enabled boolean NOT NULL DEFAULT true;

ALTER TABLE public.settings
  DROP CONSTRAINT IF EXISTS settings_unusual_alert_sensitivity_check;

ALTER TABLE public.settings
  ADD CONSTRAINT settings_unusual_alert_sensitivity_check
  CHECK (unusual_alert_sensitivity IN ('low', 'medium', 'high'));

-- 2. Extend notifications.type constraint to support 'unusual_spending'
ALTER TABLE public.notifications
  DROP CONSTRAINT IF EXISTS notifications_type_check;

ALTER TABLE public.notifications
  ADD CONSTRAINT notifications_type_check
  CHECK (
    type IN (
      'reminder',
      'nudge',
      'weekly_summary',
      'budget_alert',
      'due_reminder',
      'unusual_spending',
      'system'
    )
  );

-- 3. Active & historical unusual spending alerts (strictly per-user; never reveals other household members' entries)
CREATE TABLE IF NOT EXISTS public.unusual_alerts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  alert_key text NOT NULL,
  rule_type text NOT NULL CHECK (rule_type IN ('daily_spike', 'single_expense', 'category_spike')),
  pattern_key text NOT NULL CHECK (char_length(trim(pattern_key)) > 0 AND char_length(pattern_key) <= 160),
  category_id uuid REFERENCES public.categories(id) ON DELETE SET NULL,
  transaction_id uuid REFERENCES public.transactions(id) ON DELETE CASCADE,
  notification_id uuid REFERENCES public.notifications(id) ON DELETE SET NULL,
  local_date date NOT NULL,
  month_key text NOT NULL CHECK (month_key ~ '^\d{4}-\d{2}$'),
  amount numeric(14, 2) NOT NULL CHECK (amount >= 0),
  baseline_amount numeric(14, 2) NOT NULL CHECK (baseline_amount >= 0),
  percent_above integer NOT NULL DEFAULT 0,
  reason_key text NOT NULL,
  reason_params jsonb NOT NULL DEFAULT '{}'::jsonb,
  title text NOT NULL,
  body text NOT NULL,
  link text NOT NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'dismissed', 'normal')),
  resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, alert_key)
);

CREATE INDEX IF NOT EXISTS idx_unusual_alerts_user_status_created
  ON public.unusual_alerts (user_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_unusual_alerts_notification
  ON public.unusual_alerts (notification_id)
  WHERE notification_id IS NOT NULL;

ALTER TABLE public.unusual_alerts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS unusual_alerts_select_own ON public.unusual_alerts;
CREATE POLICY unusual_alerts_select_own
  ON public.unusual_alerts FOR SELECT USING ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS unusual_alerts_insert_own ON public.unusual_alerts;
CREATE POLICY unusual_alerts_insert_own
  ON public.unusual_alerts FOR INSERT WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS unusual_alerts_update_own ON public.unusual_alerts;
CREATE POLICY unusual_alerts_update_own
  ON public.unusual_alerts FOR UPDATE
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS unusual_alerts_delete_own ON public.unusual_alerts;
CREATE POLICY unusual_alerts_delete_own
  ON public.unusual_alerts FOR DELETE USING ((SELECT auth.uid()) = user_id);

-- 4. Learned 'This is normal' suppressions so flagged patterns do not repeat
CREATE TABLE IF NOT EXISTS public.unusual_alert_feedback (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  pattern_key text NOT NULL CHECK (char_length(trim(pattern_key)) > 0 AND char_length(pattern_key) <= 160),
  rule_type text NOT NULL CHECK (rule_type IN ('daily_spike', 'single_expense', 'category_spike')),
  category_id uuid REFERENCES public.categories(id) ON DELETE SET NULL,
  learned_threshold numeric(14, 2),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, pattern_key)
);

CREATE INDEX IF NOT EXISTS idx_unusual_alert_feedback_user
  ON public.unusual_alert_feedback (user_id, created_at DESC);

ALTER TABLE public.unusual_alert_feedback ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS unusual_alert_feedback_select_own ON public.unusual_alert_feedback;
CREATE POLICY unusual_alert_feedback_select_own
  ON public.unusual_alert_feedback FOR SELECT USING ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS unusual_alert_feedback_insert_own ON public.unusual_alert_feedback;
CREATE POLICY unusual_alert_feedback_insert_own
  ON public.unusual_alert_feedback FOR INSERT WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS unusual_alert_feedback_update_own ON public.unusual_alert_feedback;
CREATE POLICY unusual_alert_feedback_update_own
  ON public.unusual_alert_feedback FOR UPDATE
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS unusual_alert_feedback_delete_own ON public.unusual_alert_feedback;
CREATE POLICY unusual_alert_feedback_delete_own
  ON public.unusual_alert_feedback FOR DELETE USING ((SELECT auth.uid()) = user_id);

DROP TRIGGER IF EXISTS set_updated_at_unusual_alert_feedback ON public.unusual_alert_feedback;
CREATE TRIGGER set_updated_at_unusual_alert_feedback
  BEFORE UPDATE ON public.unusual_alert_feedback
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 5. Privileges
REVOKE ALL ON
  public.unusual_alerts,
  public.unusual_alert_feedback
FROM anon;

GRANT SELECT, INSERT, UPDATE, DELETE ON
  public.unusual_alerts,
  public.unusual_alert_feedback
TO authenticated;
