-- Money Manager: Sync color palette ('green' | 'gold') in user settings

ALTER TABLE public.settings
  ADD COLUMN IF NOT EXISTS palette text NOT NULL DEFAULT 'green';

ALTER TABLE public.settings
  DROP CONSTRAINT IF EXISTS settings_palette_check;

ALTER TABLE public.settings
  ADD CONSTRAINT settings_palette_check CHECK (palette IN ('green', 'gold'));
