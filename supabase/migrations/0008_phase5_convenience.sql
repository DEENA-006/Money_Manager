-- Phase 5: Voice/Receipts Metadata, Import Batches, Merchant Category Mappings & Private Storage Policies
-- Run this migration in Supabase SQL Editor after 0007_phase4_decision_tools.sql.

-- 1. Import batches (24-hour undo window + summary counters)
CREATE TABLE IF NOT EXISTS public.import_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  source text NOT NULL CHECK (source IN ('upi_bank', 'excel_csv')),
  file_name text CHECK (file_name IS NULL OR char_length(file_name) <= 180),
  added_count integer NOT NULL DEFAULT 0 CHECK (added_count >= 0),
  skipped_count integer NOT NULL DEFAULT 0 CHECK (skipped_count >= 0),
  needs_review_count integer NOT NULL DEFAULT 0 CHECK (needs_review_count >= 0),
  undone_at timestamptz,
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '24 hours'),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_import_batches_user_created
  ON public.import_batches (user_id, created_at DESC);

ALTER TABLE public.import_batches ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS import_batches_select_own ON public.import_batches;
CREATE POLICY import_batches_select_own
  ON public.import_batches FOR SELECT USING ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS import_batches_insert_own ON public.import_batches;
CREATE POLICY import_batches_insert_own
  ON public.import_batches FOR INSERT WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS import_batches_update_own ON public.import_batches;
CREATE POLICY import_batches_update_own
  ON public.import_batches FOR UPDATE
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS import_batches_delete_own ON public.import_batches;
CREATE POLICY import_batches_delete_own
  ON public.import_batches FOR DELETE USING ((SELECT auth.uid()) = user_id);

-- 2. Link imported transactions cleanly to import_batches
ALTER TABLE public.transactions
  ADD COLUMN IF NOT EXISTS import_batch_id uuid REFERENCES public.import_batches(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_transactions_import_batch
  ON public.transactions (user_id, import_batch_id)
  WHERE import_batch_id IS NOT NULL AND deleted_at IS NULL;

-- 3. Remembered merchant-to-category mappings for UPI/Bank and CSV imports
CREATE TABLE IF NOT EXISTS public.merchant_category_mappings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  normalized_merchant text NOT NULL CHECK (char_length(trim(normalized_merchant)) > 0 AND char_length(normalized_merchant) <= 160),
  category_id uuid NOT NULL REFERENCES public.categories(id) ON DELETE CASCADE,
  type text NOT NULL DEFAULT 'expense' CHECK (type IN ('income', 'expense')),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, normalized_merchant, type)
);

CREATE INDEX IF NOT EXISTS idx_merchant_mappings_user
  ON public.merchant_category_mappings (user_id, normalized_merchant);

ALTER TABLE public.merchant_category_mappings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS merchant_mappings_select_own ON public.merchant_category_mappings;
CREATE POLICY merchant_mappings_select_own
  ON public.merchant_category_mappings FOR SELECT USING ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS merchant_mappings_insert_own ON public.merchant_category_mappings;
CREATE POLICY merchant_mappings_insert_own
  ON public.merchant_category_mappings FOR INSERT WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS merchant_mappings_update_own ON public.merchant_category_mappings;
CREATE POLICY merchant_mappings_update_own
  ON public.merchant_category_mappings FOR UPDATE
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS merchant_mappings_delete_own ON public.merchant_category_mappings;
CREATE POLICY merchant_mappings_delete_own
  ON public.merchant_category_mappings FOR DELETE USING ((SELECT auth.uid()) = user_id);

DROP TRIGGER IF EXISTS set_updated_at_merchant_mappings ON public.merchant_category_mappings;
CREATE TRIGGER set_updated_at_merchant_mappings
  BEFORE UPDATE ON public.merchant_category_mappings
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 4. Private per-owner receipts metadata (up to 3 attachments <= 5 MB per transaction)
CREATE TABLE IF NOT EXISTS public.transaction_receipts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  transaction_id uuid NOT NULL REFERENCES public.transactions(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  storage_path text NOT NULL CHECK (
    char_length(storage_path) > 0
    AND char_length(storage_path) <= 400
    AND position(user_id::text || '/' in storage_path) = 1
  ),
  file_name text NOT NULL CHECK (char_length(trim(file_name)) > 0 AND char_length(file_name) <= 200),
  mime_type text NOT NULL CHECK (mime_type IN ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')),
  file_size integer NOT NULL CHECK (file_size > 0 AND file_size <= 5242880),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_transaction_receipts_tx
  ON public.transaction_receipts (transaction_id, user_id, created_at ASC);

CREATE OR REPLACE FUNCTION public.enforce_max_three_receipts_per_tx()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_count integer;
BEGIN
  SELECT count(*)::int INTO v_count
  FROM public.transaction_receipts
  WHERE transaction_id = NEW.transaction_id;

  IF v_count >= 3 THEN
    RAISE EXCEPTION 'Maximum 3 receipts allowed per transaction';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS check_max_three_receipts ON public.transaction_receipts;
CREATE TRIGGER check_max_three_receipts
  BEFORE INSERT ON public.transaction_receipts
  FOR EACH ROW EXECUTE FUNCTION public.enforce_max_three_receipts_per_tx();

ALTER TABLE public.transaction_receipts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS transaction_receipts_select_own ON public.transaction_receipts;
CREATE POLICY transaction_receipts_select_own
  ON public.transaction_receipts FOR SELECT USING ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS transaction_receipts_insert_own ON public.transaction_receipts;
CREATE POLICY transaction_receipts_insert_own
  ON public.transaction_receipts FOR INSERT
  WITH CHECK (
    (SELECT auth.uid()) = user_id
    AND EXISTS (
      SELECT 1 FROM public.transactions t
      WHERE t.id = transaction_id AND t.user_id = (SELECT auth.uid())
    )
  );

DROP POLICY IF EXISTS transaction_receipts_delete_own ON public.transaction_receipts;
CREATE POLICY transaction_receipts_delete_own
  ON public.transaction_receipts FOR DELETE USING ((SELECT auth.uid()) = user_id);

-- 5. Privileges
REVOKE ALL ON
  public.import_batches,
  public.merchant_category_mappings,
  public.transaction_receipts
FROM anon;

GRANT SELECT, INSERT, UPDATE, DELETE ON
  public.import_batches,
  public.merchant_category_mappings,
  public.transaction_receipts
TO authenticated;

-- 6. Idempotent Private Storage Bucket & Policies (runs when storage schema is present)
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'storage' AND table_name = 'buckets'
  ) THEN
    INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    VALUES (
      'receipts',
      'receipts',
      false,
      5242880,
      ARRAY['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
    )
    ON CONFLICT (id) DO UPDATE SET
      public = false,
      file_size_limit = 5242880,
      allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'storage' AND table_name = 'objects'
  ) THEN
    DROP POLICY IF EXISTS "receipts_select_own" ON storage.objects;
    CREATE POLICY "receipts_select_own"
      ON storage.objects FOR SELECT TO authenticated
      USING (bucket_id = 'receipts' AND (storage.foldername(name))[1] = auth.uid()::text);

    DROP POLICY IF EXISTS "receipts_insert_own" ON storage.objects;
    CREATE POLICY "receipts_insert_own"
      ON storage.objects FOR INSERT TO authenticated
      WITH CHECK (bucket_id = 'receipts' AND (storage.foldername(name))[1] = auth.uid()::text);

    DROP POLICY IF EXISTS "receipts_update_own" ON storage.objects;
    CREATE POLICY "receipts_update_own"
      ON storage.objects FOR UPDATE TO authenticated
      USING (bucket_id = 'receipts' AND (storage.foldername(name))[1] = auth.uid()::text)
      WITH CHECK (bucket_id = 'receipts' AND (storage.foldername(name))[1] = auth.uid()::text);

    DROP POLICY IF EXISTS "receipts_delete_own" ON storage.objects;
    CREATE POLICY "receipts_delete_own"
      ON storage.objects FOR DELETE TO authenticated
      USING (bucket_id = 'receipts' AND (storage.foldername(name))[1] = auth.uid()::text);
  END IF;
END $$;
