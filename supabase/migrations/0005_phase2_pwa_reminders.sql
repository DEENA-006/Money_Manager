-- Phase 2: PWA Push Subscriptions, In-App Notifications, Reminder Logs, Quiet Hours & Telegram Fallback

-- 1. Align existing push_subscriptions table with Phase 2 contract:
--    (id, user_id, endpoint, p256dh, auth, user_agent, created_at, last_seen_at)
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'push_subscriptions'
      AND column_name = 'auth_secret'
  ) AND NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'push_subscriptions'
      AND column_name = 'auth'
  ) THEN
    ALTER TABLE public.push_subscriptions RENAME COLUMN auth_secret TO auth;
  END IF;
END $$;

ALTER TABLE public.push_subscriptions
  ADD COLUMN IF NOT EXISTS last_seen_at timestamptz NOT NULL DEFAULT now();

CREATE INDEX IF NOT EXISTS idx_push_subscriptions_user_last_seen
  ON public.push_subscriptions (user_id, last_seen_at DESC);

-- 2. In-app notifications table (persists reminders, nudges, weekly summaries, system notices)
CREATE TABLE IF NOT EXISTS public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  type text NOT NULL CHECK (type IN ('reminder', 'nudge', 'weekly_summary', 'system')),
  title text NOT NULL,
  body text NOT NULL,
  link text,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_notifications_user_created
  ON public.notifications (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_notifications_user_read
  ON public.notifications (user_id, read_at);

ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS notifications_select_own ON public.notifications;
CREATE POLICY notifications_select_own
  ON public.notifications
  FOR SELECT
  USING ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS notifications_insert_own ON public.notifications;
CREATE POLICY notifications_insert_own
  ON public.notifications
  FOR INSERT
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS notifications_update_own ON public.notifications;
CREATE POLICY notifications_update_own
  ON public.notifications
  FOR UPDATE
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS notifications_delete_own ON public.notifications;
CREATE POLICY notifications_delete_own
  ON public.notifications
  FOR DELETE
  USING ((SELECT auth.uid()) = user_id);

-- 3. Reminder deduplication log (prevents duplicate reminders/nudges/weekly summaries per user local date)
CREATE TABLE IF NOT EXISTS public.reminder_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  local_date date NOT NULL,
  type text NOT NULL CHECK (type IN ('reminder', 'nudge', 'weekly_summary')),
  sent_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, local_date, type)
);

CREATE INDEX IF NOT EXISTS idx_reminder_log_user_date
  ON public.reminder_log (user_id, local_date DESC);

ALTER TABLE public.reminder_log ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS reminder_log_select_own ON public.reminder_log;
CREATE POLICY reminder_log_select_own
  ON public.reminder_log
  FOR SELECT
  USING ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS reminder_log_insert_own ON public.reminder_log;
CREATE POLICY reminder_log_insert_own
  ON public.reminder_log
  FOR INSERT
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS reminder_log_update_own ON public.reminder_log;
CREATE POLICY reminder_log_update_own
  ON public.reminder_log
  FOR UPDATE
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS reminder_log_delete_own ON public.reminder_log;
CREATE POLICY reminder_log_delete_own
  ON public.reminder_log
  FOR DELETE
  USING ((SELECT auth.uid()) = user_id);

-- 4. Extend settings with weekly summary schedule, quiet hours, and optional Telegram fallback
ALTER TABLE public.settings
  ADD COLUMN IF NOT EXISTS weekly_summary_day text NOT NULL DEFAULT 'sunday',
  ADD COLUMN IF NOT EXISTS weekly_summary_time time NOT NULL DEFAULT '19:00:00',
  ADD COLUMN IF NOT EXISTS quiet_hours_start time,
  ADD COLUMN IF NOT EXISTS quiet_hours_end time,
  ADD COLUMN IF NOT EXISTS telegram_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS telegram_chat_id text;

ALTER TABLE public.settings
  DROP CONSTRAINT IF EXISTS settings_weekly_summary_day_check;

ALTER TABLE public.settings
  ADD CONSTRAINT settings_weekly_summary_day_check
  CHECK (
    weekly_summary_day IN (
      'sunday',
      'monday',
      'tuesday',
      'wednesday',
      'thursday',
      'friday',
      'saturday'
    )
  );

-- 5. One-time Telegram link verification codes
CREATE TABLE IF NOT EXISTS public.telegram_link_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  code text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_telegram_link_codes_user_created
  ON public.telegram_link_codes (user_id, created_at DESC);

ALTER TABLE public.telegram_link_codes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS telegram_link_codes_select_own ON public.telegram_link_codes;
CREATE POLICY telegram_link_codes_select_own
  ON public.telegram_link_codes
  FOR SELECT
  USING ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS telegram_link_codes_insert_own ON public.telegram_link_codes;
CREATE POLICY telegram_link_codes_insert_own
  ON public.telegram_link_codes
  FOR INSERT
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS telegram_link_codes_update_own ON public.telegram_link_codes;
CREATE POLICY telegram_link_codes_update_own
  ON public.telegram_link_codes
  FOR UPDATE
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS telegram_link_codes_delete_own ON public.telegram_link_codes;
CREATE POLICY telegram_link_codes_delete_own
  ON public.telegram_link_codes
  FOR DELETE
  USING ((SELECT auth.uid()) = user_id);

-- Grant table privileges to authenticated users (enforced by RLS policies above)
REVOKE ALL ON public.notifications, public.reminder_log, public.telegram_link_codes FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.notifications TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.reminder_log TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.telegram_link_codes TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.push_subscriptions TO authenticated;
