-- Phase 3: Server-Side SQL Analytics Views, Timezone/Week-Start Grouping & Indexes

-- 1. Ensure (user_id, tx_date) and (household_id, tx_date) indexes exist alongside tx_at indexes
CREATE INDEX IF NOT EXISTS idx_transactions_user_tx_date
  ON public.transactions (user_id, tx_date DESC);

CREATE INDEX IF NOT EXISTS idx_transactions_household_tx_date
  ON public.transactions (household_id, tx_date DESC)
  WHERE household_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_transactions_user_tx_at_active
  ON public.transactions (user_id, tx_at DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_transactions_household_tx_at_active
  ON public.transactions (household_id, is_private, tx_at DESC)
  WHERE household_id IS NOT NULL AND deleted_at IS NULL;

-- Helper: maps viewer's week_start_day setting to PostgreSQL EXTRACT(DOW) integer (0=Sun..6=Sat)
CREATE OR REPLACE FUNCTION public.week_start_day_to_dow(p_week_start text)
RETURNS integer
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE lower(coalesce(p_week_start, 'monday'))
    WHEN 'sunday' THEN 0
    WHEN 'saturday' THEN 6
    ELSE 1
  END;
$$;

-- 2. Daily Summary View (RLS-enforced via security_invoker, user timezone-aware)
CREATE OR REPLACE VIEW public.vw_daily_summary
WITH (security_invoker = true) AS
WITH viewer_prefs AS (
  SELECT coalesce(
    (SELECT nullif(s.timezone, '') FROM public.settings s WHERE s.user_id = auth.uid() LIMIT 1),
    'Asia/Kolkata'
  ) AS tz
),
scoped_tx AS (
  SELECT
    (t.tx_at AT TIME ZONE vp.tz)::date AS period_date,
    t.category_id,
    t.type,
    t.amount,
    t.need_want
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
),
by_cat AS (
  SELECT
    period_date,
    category_id,
    coalesce(sum(amount) FILTER (WHERE type = 'income'), 0)::numeric(14, 2) AS cat_in,
    coalesce(sum(amount) FILTER (WHERE type = 'expense'), 0)::numeric(14, 2) AS cat_out,
    count(*)::int AS cat_count
  FROM scoped_tx
  GROUP BY period_date, category_id
),
cat_json AS (
  SELECT
    period_date,
    jsonb_agg(
      jsonb_build_object(
        'category_id', category_id,
        'total_in', cat_in,
        'total_out', cat_out,
        'balance', (cat_in - cat_out)::numeric(14, 2),
        'count', cat_count
      )
      ORDER BY cat_out DESC, cat_in DESC
    ) AS category_totals
  FROM by_cat
  GROUP BY period_date
),
daily_totals AS (
  SELECT
    period_date,
    coalesce(sum(amount) FILTER (WHERE type = 'income'), 0)::numeric(14, 2) AS total_in,
    coalesce(sum(amount) FILTER (WHERE type = 'expense'), 0)::numeric(14, 2) AS total_out,
    count(*)::int AS count,
    coalesce(sum(amount) FILTER (WHERE type = 'expense' AND need_want = 'need'), 0)::numeric(14, 2) AS needs_total,
    coalesce(sum(amount) FILTER (WHERE type = 'expense' AND need_want = 'want'), 0)::numeric(14, 2) AS wants_total,
    coalesce(sum(amount) FILTER (WHERE type = 'expense' AND need_want IS NULL), 0)::numeric(14, 2) AS untagged_spend
  FROM scoped_tx
  GROUP BY period_date
)
SELECT
  dt.period_date,
  to_char(dt.period_date, 'YYYY-MM') AS month_key,
  dt.total_in,
  dt.total_out,
  (dt.total_in - dt.total_out)::numeric(14, 2) AS balance,
  dt.count,
  dt.needs_total,
  dt.wants_total,
  dt.untagged_spend,
  coalesce(cj.category_totals, '[]'::jsonb) AS category_totals
FROM daily_totals dt
LEFT JOIN cat_json cj ON cj.period_date = dt.period_date;

-- 3. Weekly Summary View (respects user timezone and settings.week_start_day)
CREATE OR REPLACE VIEW public.vw_weekly_summary
WITH (security_invoker = true) AS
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
dated_tx AS (
  SELECT
    (t.tx_at AT TIME ZONE vp.tz)::date AS local_date,
    vp.start_dow,
    t.category_id,
    t.type,
    t.amount,
    t.need_want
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
),
scoped_tx AS (
  SELECT
    (local_date - ((extract(dow FROM local_date)::int - start_dow + 7) % 7))::date AS week_start,
    category_id,
    type,
    amount,
    need_want
  FROM dated_tx
),
by_cat AS (
  SELECT
    week_start,
    category_id,
    coalesce(sum(amount) FILTER (WHERE type = 'income'), 0)::numeric(14, 2) AS cat_in,
    coalesce(sum(amount) FILTER (WHERE type = 'expense'), 0)::numeric(14, 2) AS cat_out,
    count(*)::int AS cat_count
  FROM scoped_tx
  GROUP BY week_start, category_id
),
cat_json AS (
  SELECT
    week_start,
    jsonb_agg(
      jsonb_build_object(
        'category_id', category_id,
        'total_in', cat_in,
        'total_out', cat_out,
        'balance', (cat_in - cat_out)::numeric(14, 2),
        'count', cat_count
      )
      ORDER BY cat_out DESC, cat_in DESC
    ) AS category_totals
  FROM by_cat
  GROUP BY week_start
),
weekly_totals AS (
  SELECT
    week_start,
    coalesce(sum(amount) FILTER (WHERE type = 'income'), 0)::numeric(14, 2) AS total_in,
    coalesce(sum(amount) FILTER (WHERE type = 'expense'), 0)::numeric(14, 2) AS total_out,
    count(*)::int AS count,
    coalesce(sum(amount) FILTER (WHERE type = 'expense' AND need_want = 'need'), 0)::numeric(14, 2) AS needs_total,
    coalesce(sum(amount) FILTER (WHERE type = 'expense' AND need_want = 'want'), 0)::numeric(14, 2) AS wants_total,
    coalesce(sum(amount) FILTER (WHERE type = 'expense' AND need_want IS NULL), 0)::numeric(14, 2) AS untagged_spend
  FROM scoped_tx
  GROUP BY week_start
)
SELECT
  wt.week_start,
  (wt.week_start + 6)::date AS week_end,
  wt.total_in,
  wt.total_out,
  (wt.total_in - wt.total_out)::numeric(14, 2) AS balance,
  wt.count,
  wt.needs_total,
  wt.wants_total,
  wt.untagged_spend,
  coalesce(cj.category_totals, '[]'::jsonb) AS category_totals
FROM weekly_totals wt
LEFT JOIN cat_json cj ON cj.week_start = wt.week_start;

-- 4. Monthly Summary View
CREATE OR REPLACE VIEW public.vw_monthly_summary
WITH (security_invoker = true) AS
WITH viewer_prefs AS (
  SELECT coalesce(
    (SELECT nullif(s.timezone, '') FROM public.settings s WHERE s.user_id = auth.uid() LIMIT 1),
    'Asia/Kolkata'
  ) AS tz
),
scoped_tx AS (
  SELECT
    date_trunc('month', (t.tx_at AT TIME ZONE vp.tz))::date AS month_start,
    to_char((t.tx_at AT TIME ZONE vp.tz)::date, 'YYYY-MM') AS month_key,
    t.category_id,
    t.type,
    t.amount,
    t.need_want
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
),
by_cat AS (
  SELECT
    month_key,
    category_id,
    coalesce(sum(amount) FILTER (WHERE type = 'income'), 0)::numeric(14, 2) AS cat_in,
    coalesce(sum(amount) FILTER (WHERE type = 'expense'), 0)::numeric(14, 2) AS cat_out,
    count(*)::int AS cat_count
  FROM scoped_tx
  GROUP BY month_key, category_id
),
cat_json AS (
  SELECT
    month_key,
    jsonb_agg(
      jsonb_build_object(
        'category_id', category_id,
        'total_in', cat_in,
        'total_out', cat_out,
        'balance', (cat_in - cat_out)::numeric(14, 2),
        'count', cat_count
      )
      ORDER BY cat_out DESC, cat_in DESC
    ) AS category_totals
  FROM by_cat
  GROUP BY month_key
),
monthly_totals AS (
  SELECT
    month_key,
    min(month_start) AS month_start,
    coalesce(sum(amount) FILTER (WHERE type = 'income'), 0)::numeric(14, 2) AS total_in,
    coalesce(sum(amount) FILTER (WHERE type = 'expense'), 0)::numeric(14, 2) AS total_out,
    count(*)::int AS count,
    coalesce(sum(amount) FILTER (WHERE type = 'expense' AND need_want = 'need'), 0)::numeric(14, 2) AS needs_total,
    coalesce(sum(amount) FILTER (WHERE type = 'expense' AND need_want = 'want'), 0)::numeric(14, 2) AS wants_total,
    coalesce(sum(amount) FILTER (WHERE type = 'expense' AND need_want IS NULL), 0)::numeric(14, 2) AS untagged_spend
  FROM scoped_tx
  GROUP BY month_key
)
SELECT
  mt.month_key,
  mt.month_start,
  mt.total_in,
  mt.total_out,
  (mt.total_in - mt.total_out)::numeric(14, 2) AS balance,
  mt.count,
  mt.needs_total,
  mt.wants_total,
  mt.untagged_spend,
  coalesce(cj.category_totals, '[]'::jsonb) AS category_totals
FROM monthly_totals mt
LEFT JOIN cat_json cj ON cj.month_key = mt.month_key;

-- 5. Category Monthly Summary View
CREATE OR REPLACE VIEW public.vw_category_monthly
WITH (security_invoker = true) AS
WITH viewer_prefs AS (
  SELECT coalesce(
    (SELECT nullif(s.timezone, '') FROM public.settings s WHERE s.user_id = auth.uid() LIMIT 1),
    'Asia/Kolkata'
  ) AS tz
),
scoped_tx AS (
  SELECT
    to_char((t.tx_at AT TIME ZONE vp.tz)::date, 'YYYY-MM') AS month_key,
    t.category_id,
    t.type,
    t.amount,
    t.need_want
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
),
agg AS (
  SELECT
    month_key,
    category_id,
    coalesce(sum(amount) FILTER (WHERE type = 'income'), 0)::numeric(14, 2) AS total_in,
    coalesce(sum(amount) FILTER (WHERE type = 'expense'), 0)::numeric(14, 2) AS total_out,
    count(*)::int AS count,
    coalesce(sum(amount) FILTER (WHERE type = 'expense' AND need_want = 'need'), 0)::numeric(14, 2) AS needs_total,
    coalesce(sum(amount) FILTER (WHERE type = 'expense' AND need_want = 'want'), 0)::numeric(14, 2) AS wants_total,
    coalesce(sum(amount) FILTER (WHERE type = 'expense' AND need_want IS NULL), 0)::numeric(14, 2) AS untagged_spend
  FROM scoped_tx
  GROUP BY month_key, category_id
)
SELECT
  month_key,
  category_id,
  total_in,
  total_out,
  (total_in - total_out)::numeric(14, 2) AS balance,
  count,
  needs_total,
  wants_total,
  untagged_spend,
  jsonb_build_array(
    jsonb_build_object(
      'category_id', category_id,
      'total_in', total_in,
      'total_out', total_out,
      'balance', (total_in - total_out)::numeric(14, 2),
      'count', count
    )
  ) AS category_totals
FROM agg;

-- 6. Fast arbitrary date-range period aggregator (SECURITY INVOKER respects RLS & timezone)
CREATE OR REPLACE FUNCTION public.fn_period_summary(
  p_start_date date,
  p_end_date date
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

-- 7. Filtered History summary (exact SQL totals across unlimited matching transactions for /history parity)
CREATE OR REPLACE FUNCTION public.fn_history_summary(
  p_start_date date DEFAULT NULL,
  p_end_date date DEFAULT NULL,
  p_category_id uuid DEFAULT NULL,
  p_type text DEFAULT NULL,
  p_need_want text DEFAULT NULL,
  p_q text DEFAULT NULL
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

-- Restrict view and function permissions cleanly to authenticated users
REVOKE ALL ON public.vw_daily_summary, public.vw_weekly_summary, public.vw_monthly_summary, public.vw_category_monthly FROM anon;
GRANT SELECT ON public.vw_daily_summary, public.vw_weekly_summary, public.vw_monthly_summary, public.vw_category_monthly TO authenticated;
REVOKE ALL ON FUNCTION public.fn_period_summary(date, date) FROM anon;
GRANT EXECUTE ON FUNCTION public.fn_period_summary(date, date) TO authenticated;
REVOKE ALL ON FUNCTION public.fn_history_summary(date, date, uuid, text, text, text) FROM anon;
GRANT EXECUTE ON FUNCTION public.fn_history_summary(date, date, uuid, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.week_start_day_to_dow(text) TO authenticated;
