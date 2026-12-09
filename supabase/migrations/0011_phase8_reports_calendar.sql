-- Phase 8: Reports Studio, Calendar Heatmap, Saved Views, Temporary Share Links & Monthly Report Dispatch

-- 1. Extend user settings with Phase 8 report preferences and monthly PDF email opt-in
ALTER TABLE public.settings
  ADD COLUMN IF NOT EXISTS report_default_tab text NOT NULL DEFAULT 'month',
  ADD COLUMN IF NOT EXISTS report_default_range text NOT NULL DEFAULT 'this_month',
  ADD COLUMN IF NOT EXISTS report_visible_charts text[] NOT NULL DEFAULT ARRAY[
    'overview',
    'category_breakdown',
    'needs_wants',
    'trend_6m',
    'budget_pace',
    'weekday_pattern',
    'top_expenses',
    'pivot_table'
  ]::text[],
  ADD COLUMN IF NOT EXISTS monthly_report_email_enabled boolean NOT NULL DEFAULT false;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'settings_report_default_tab_check'
  ) THEN
    ALTER TABLE public.settings
      ADD CONSTRAINT settings_report_default_tab_check
      CHECK (report_default_tab IN ('day', 'week', 'month'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'settings_report_default_range_check'
  ) THEN
    ALTER TABLE public.settings
      ADD CONSTRAINT settings_report_default_range_check
      CHECK (
        report_default_range IN (
          'this_month',
          'last_month',
          'last_7_days',
          'last_30_days',
          'last_6_months'
        )
      );
  END IF;
END $$;

-- 2. Saved filter views for /reports
CREATE TABLE IF NOT EXISTS public.saved_report_views (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(trim(name)) BETWEEN 1 AND 80),
  tab text NOT NULL DEFAULT 'month' CHECK (tab IN ('day', 'week', 'month')),
  filters jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_saved_report_views_user_updated
  ON public.saved_report_views (user_id, updated_at DESC);

ALTER TABLE public.saved_report_views ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users manage own saved report views" ON public.saved_report_views;
CREATE POLICY "Users manage own saved report views"
  ON public.saved_report_views
  FOR ALL
  TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

-- 3. Opt-in temporary signed sharing links (24h TTL, revocable)
CREATE TABLE IF NOT EXISTS public.report_share_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  title text NOT NULL DEFAULT 'Money Manager Report' CHECK (char_length(trim(title)) BETWEEN 1 AND 120),
  snapshot jsonb NOT NULL,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_report_share_links_user_created
  ON public.report_share_links (user_id, created_at DESC);

ALTER TABLE public.report_share_links ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users manage own report share links" ON public.report_share_links;
CREATE POLICY "Users manage own report share links"
  ON public.report_share_links
  FOR ALL
  TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

-- 4. Deduplication log for scheduled monthly PDF email dispatches
CREATE TABLE IF NOT EXISTS public.monthly_report_dispatch_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  report_month text NOT NULL CHECK (report_month ~ '^[0-9]{4}-[0-9]{2}$'),
  recipient_email text NOT NULL,
  locale text NOT NULL DEFAULT 'en',
  sent_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, report_month)
);

CREATE INDEX IF NOT EXISTS idx_monthly_report_dispatch_user_month
  ON public.monthly_report_dispatch_log (user_id, report_month DESC);

ALTER TABLE public.monthly_report_dispatch_log ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users read own monthly report dispatch log" ON public.monthly_report_dispatch_log;
CREATE POLICY "Users read own monthly report dispatch log"
  ON public.monthly_report_dispatch_log
  FOR SELECT
  TO authenticated
  USING (user_id = auth.uid());

DROP POLICY IF EXISTS "Users insert own monthly report dispatch log" ON public.monthly_report_dispatch_log;
CREATE POLICY "Users insert own monthly report dispatch log"
  ON public.monthly_report_dispatch_log
  FOR INSERT
  TO authenticated
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "Users delete own monthly report dispatch log" ON public.monthly_report_dispatch_log;
CREATE POLICY "Users delete own monthly report dispatch log"
  ON public.monthly_report_dispatch_log
  FOR DELETE
  TO authenticated
  USING (user_id = auth.uid());

REVOKE ALL ON
  public.saved_report_views,
  public.report_share_links,
  public.monthly_report_dispatch_log
FROM anon;

GRANT SELECT, INSERT, UPDATE, DELETE ON
  public.saved_report_views,
  public.report_share_links,
  public.monthly_report_dispatch_log
TO authenticated;

-- 5. Supporting index for filtered analytics and report queries
CREATE INDEX IF NOT EXISTS idx_transactions_user_type_tx_at
  ON public.transactions (user_id, type, tx_at DESC)
  WHERE deleted_at IS NULL;

-- 6. Server-side RLS-enforced Report Summary RPC
CREATE OR REPLACE FUNCTION public.report_summary(
  date_from date,
  date_to date,
  group_by text DEFAULT 'day',
  category_ids uuid[] DEFAULT NULL,
  need_want text DEFAULT NULL,
  member_ids uuid[] DEFAULT NULL,
  tx_type text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public, auth
AS $$
  WITH viewer_prefs AS (
    SELECT
      coalesce(
        (SELECT nullif(s.timezone, '') FROM public.settings s WHERE s.user_id = auth.uid() LIMIT 1),
        'Asia/Kolkata'
      ) AS tz,
      public.week_start_day_to_dow(
        (SELECT s.week_start_day FROM public.settings s WHERE s.user_id = auth.uid() LIMIT 1)
      ) AS start_dow
  ),
  scoped_tx AS (
    SELECT
      t.id,
      t.user_id,
      t.category_id,
      t.type,
      t.amount,
      t.item,
      t.need_want,
      t.is_private,
      (t.tx_at AT TIME ZONE vp.tz)::date AS local_date,
      vp.start_dow
    FROM public.transactions t
    CROSS JOIN viewer_prefs vp
    WHERE t.deleted_at IS NULL
      AND (
        t.user_id = auth.uid()
        OR (
          t.household_id IS NOT NULL
          AND t.is_private = false
          AND public.is_household_member(t.household_id)
        )
      )
      AND (t.tx_at AT TIME ZONE vp.tz)::date >= date_from
      AND (t.tx_at AT TIME ZONE vp.tz)::date <= date_to
      AND (
        category_ids IS NULL
        OR coalesce(cardinality(category_ids), 0) = 0
        OR t.category_id = ANY(category_ids)
      )
      AND (
        need_want IS NULL
        OR need_want = ''
        OR (need_want = 'untagged' AND t.need_want IS NULL)
        OR (need_want IN ('need', 'want') AND t.need_want = need_want)
      )
      AND (
        member_ids IS NULL
        OR coalesce(cardinality(member_ids), 0) = 0
        OR t.user_id = ANY(member_ids)
      )
      AND (
        tx_type IS NULL
        OR tx_type = ''
        OR tx_type = 'all'
        OR t.type = tx_type
      )
  ),
  totals_cte AS (
    SELECT
      coalesce(sum(amount) FILTER (WHERE type = 'income'), 0)::numeric(14, 2) AS total_in,
      coalesce(sum(amount) FILTER (WHERE type = 'expense'), 0)::numeric(14, 2) AS total_out,
      coalesce(sum(amount) FILTER (WHERE type = 'goal_transfer'), 0)::numeric(14, 2) AS goal_transfers,
      count(*)::int AS count,
      coalesce(sum(amount) FILTER (WHERE type = 'expense' AND need_want = 'need'), 0)::numeric(14, 2) AS needs_total,
      coalesce(sum(amount) FILTER (WHERE type = 'expense' AND need_want = 'want'), 0)::numeric(14, 2) AS wants_total,
      coalesce(sum(amount) FILTER (WHERE type = 'expense' AND need_want IS NULL), 0)::numeric(14, 2) AS untagged_spend
    FROM scoped_tx
  ),
  series_cte AS (
    SELECT
      CASE lower(coalesce(group_by, 'day'))
        WHEN 'month' THEN to_char(local_date, 'YYYY-MM')
        WHEN 'week' THEN to_char(
          (local_date - ((extract(dow FROM local_date)::int - start_dow + 7) % 7))::date,
          'YYYY-MM-DD'
        )
        WHEN 'category' THEN coalesce(category_id::text, 'uncategorized')
        WHEN 'weekday' THEN extract(dow FROM local_date)::int::text
        ELSE to_char(local_date, 'YYYY-MM-DD')
      END AS bucket_key,
      coalesce(sum(amount) FILTER (WHERE type = 'income'), 0)::numeric(14, 2) AS total_in,
      coalesce(sum(amount) FILTER (WHERE type = 'expense'), 0)::numeric(14, 2) AS total_out,
      coalesce(sum(amount) FILTER (WHERE type = 'goal_transfer'), 0)::numeric(14, 2) AS goal_transfers,
      count(*)::int AS count
    FROM scoped_tx
    GROUP BY 1
    ORDER BY 1 ASC
  ),
  cat_cte AS (
    SELECT
      category_id,
      coalesce(sum(amount) FILTER (WHERE type = 'income'), 0)::numeric(14, 2) AS total_in,
      coalesce(sum(amount) FILTER (WHERE type = 'expense'), 0)::numeric(14, 2) AS total_out,
      count(*)::int AS count
    FROM scoped_tx
    GROUP BY category_id
    ORDER BY total_out DESC, total_in DESC
  ),
  pivot_cte AS (
    SELECT
      category_id,
      to_char(local_date, 'YYYY-MM') AS month_key,
      coalesce(sum(amount) FILTER (WHERE type = 'income'), 0)::numeric(14, 2) AS total_in,
      coalesce(sum(amount) FILTER (WHERE type = 'expense'), 0)::numeric(14, 2) AS total_out,
      count(*)::int AS count
    FROM scoped_tx
    GROUP BY category_id, to_char(local_date, 'YYYY-MM')
    ORDER BY month_key ASC, total_out DESC
  ),
  top_exp_cte AS (
    SELECT
      id,
      user_id,
      category_id,
      amount::numeric(14, 2) AS amount,
      item,
      need_want,
      local_date AS tx_date,
      is_private
    FROM scoped_tx
    WHERE type = 'expense'
    ORDER BY amount DESC, local_date DESC
    LIMIT 10
  )
  SELECT jsonb_build_object(
    'date_from', date_from::text,
    'date_to', date_to::text,
    'group_by', lower(coalesce(group_by, 'day')),
    'totals', jsonb_build_object(
      'total_in', t.total_in::text,
      'total_out', t.total_out::text,
      'goal_transfers', t.goal_transfers::text,
      'balance', (t.total_in - t.total_out)::numeric(14, 2)::text,
      'count', t.count,
      'needs_total', t.needs_total::text,
      'wants_total', t.wants_total::text,
      'untagged_spend', t.untagged_spend::text
    ),
    'series', coalesce(
      (
        SELECT jsonb_agg(
          jsonb_build_object(
            'key', s.bucket_key,
            'total_in', s.total_in::text,
            'total_out', s.total_out::text,
            'goal_transfers', s.goal_transfers::text,
            'balance', (s.total_in - s.total_out)::numeric(14, 2)::text,
            'count', s.count
          )
        )
        FROM series_cte s
      ),
      '[]'::jsonb
    ),
    'category_breakdown', coalesce(
      (
        SELECT jsonb_agg(
          jsonb_build_object(
            'category_id', c.category_id,
            'total_in', c.total_in::text,
            'total_out', c.total_out::text,
            'balance', (c.total_in - c.total_out)::numeric(14, 2)::text,
            'count', c.count
          )
        )
        FROM cat_cte c
      ),
      '[]'::jsonb
    ),
    'pivot_rows', coalesce(
      (
        SELECT jsonb_agg(
          jsonb_build_object(
            'category_id', p.category_id,
            'month_key', p.month_key,
            'total_in', p.total_in::text,
            'total_out', p.total_out::text,
            'count', p.count
          )
        )
        FROM pivot_cte p
      ),
      '[]'::jsonb
    ),
    'top_expenses', coalesce(
      (
        SELECT jsonb_agg(
          jsonb_build_object(
            'id', e.id,
            'user_id', e.user_id,
            'category_id', e.category_id,
            'amount', e.amount::text,
            'item', e.item,
            'need_want', e.need_want,
            'tx_date', e.tx_date::text,
            'is_private', e.is_private
          )
        )
        FROM top_exp_cte e
      ),
      '[]'::jsonb
    )
  )
  FROM totals_cte t;
$$;

REVOKE ALL ON FUNCTION public.report_summary(date, date, text, uuid[], text, uuid[], text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.report_summary(date, date, text, uuid[], text, uuid[], text) TO authenticated;

-- 7. Server-side Calendar Month Heatmap RPC (combines daily spend + missed-day no_spending log status)
CREATE OR REPLACE FUNCTION public.calendar_month_summary(
  p_year int,
  p_month int,
  member_ids uuid[] DEFAULT NULL
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public, auth
AS $$
  WITH bounds AS (
    SELECT
      make_date(p_year, p_month, 1) AS month_start,
      (make_date(p_year, p_month, 1) + interval '1 month - 1 day')::date AS month_end
  ),
  viewer_prefs AS (
    SELECT coalesce(
      (SELECT nullif(s.timezone, '') FROM public.settings s WHERE s.user_id = auth.uid() LIMIT 1),
      'Asia/Kolkata'
    ) AS tz
  ),
  tx_days AS (
    SELECT
      (t.tx_at AT TIME ZONE vp.tz)::date AS local_date,
      coalesce(sum(t.amount) FILTER (WHERE t.type = 'income'), 0)::numeric(14, 2) AS total_in,
      coalesce(sum(t.amount) FILTER (WHERE t.type = 'expense'), 0)::numeric(14, 2) AS total_out,
      count(*)::int AS tx_count
    FROM public.transactions t
    CROSS JOIN viewer_prefs vp
    CROSS JOIN bounds b
    WHERE t.deleted_at IS NULL
      AND (
        t.user_id = auth.uid()
        OR (
          t.household_id IS NOT NULL
          AND t.is_private = false
          AND public.is_household_member(t.household_id)
        )
      )
      AND (
        member_ids IS NULL
        OR coalesce(cardinality(member_ids), 0) = 0
        OR t.user_id = ANY(member_ids)
      )
      AND (t.tx_at AT TIME ZONE vp.tz)::date BETWEEN b.month_start AND b.month_end
    GROUP BY 1
  ),
  log_days AS (
    SELECT dl.log_date, true AS is_no_spend
    FROM public.daily_logs dl
    CROSS JOIN bounds b
    WHERE dl.user_id = auth.uid()
      AND dl.status = 'no_spending'
      AND dl.log_date BETWEEN b.month_start AND b.month_end
  ),
  all_days AS (
    SELECT d::date AS day_date
    FROM bounds b,
    LATERAL generate_series(b.month_start, b.month_end, interval '1 day') AS d
  )
  SELECT coalesce(
    jsonb_agg(
      jsonb_build_object(
        'date', a.day_date::text,
        'total_in', coalesce(tx.total_in, 0)::text,
        'total_out', coalesce(tx.total_out, 0)::text,
        'tx_count', coalesce(tx.tx_count, 0),
        'no_spending', coalesce(lg.is_no_spend, false)
      )
      ORDER BY a.day_date ASC
    ),
    '[]'::jsonb
  )
  FROM all_days a
  LEFT JOIN tx_days tx ON tx.local_date = a.day_date
  LEFT JOIN log_days lg ON lg.log_date = a.day_date;
$$;

REVOKE ALL ON FUNCTION public.calendar_month_summary(int, int, uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.calendar_month_summary(int, int, uuid[]) TO authenticated;
