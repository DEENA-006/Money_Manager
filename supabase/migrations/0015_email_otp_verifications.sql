-- Phase 11: Real Email OTP Verification Store
-- Stores only HMAC-SHA256 hashed 6-digit verification codes (never plain text).
-- Strict RLS with zero public/authenticated policies: accessible strictly server-side via service role.

CREATE TABLE IF NOT EXISTS public.email_otp_verifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL CHECK (position('@' in email) > 1 AND char_length(email) <= 254),
  purpose text NOT NULL CHECK (purpose IN ('signup', 'email', 'recovery')),
  otp_hash text NOT NULL,
  pending_name text,
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0 AND attempts <= 10),
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  last_sent_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_email_otp_verifications_lookup
  ON public.email_otp_verifications (lower(email), created_at DESC);

CREATE INDEX IF NOT EXISTS idx_email_otp_verifications_active
  ON public.email_otp_verifications (lower(email), consumed_at, expires_at DESC)
  WHERE consumed_at IS NULL;

ALTER TABLE public.email_otp_verifications ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.email_otp_verifications FROM PUBLIC, anon, authenticated;
