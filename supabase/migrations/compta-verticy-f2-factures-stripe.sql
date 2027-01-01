-- Lot F2 — factures Stripe enregistrées dans factures_verticy (idempotent). Aucune donnée patient.
-- À coller dans le SQL Editor de Supabase AVANT de redéployer la fonction stripe-webhook ; l'application v408 lit ces colonnes.
-- Ne touche à aucune ligne existante. Ajoute : identifiant de facture Stripe (unique = anti-doublon), lien de la page Stripe, mode test.
-- Le numéro n'est plus unique seul : unique avec mode_test (un numéro de test identique à un numéro réel ne bloque pas).
ALTER TABLE public.factures_verticy ADD COLUMN IF NOT EXISTS stripe_invoice_id text;
ALTER TABLE public.factures_verticy ADD COLUMN IF NOT EXISTS hosted_url text;
ALTER TABLE public.factures_verticy ADD COLUMN IF NOT EXISTS mode_test boolean NOT NULL DEFAULT true;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.factures_verticy'::regclass AND conname = 'factures_verticy_stripe_invoice_id_key') THEN
    ALTER TABLE public.factures_verticy ADD CONSTRAINT factures_verticy_stripe_invoice_id_key UNIQUE (stripe_invoice_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.factures_verticy'::regclass AND conname = 'factures_verticy_stripe_invoice_id_format') THEN
    ALTER TABLE public.factures_verticy ADD CONSTRAINT factures_verticy_stripe_invoice_id_format CHECK (stripe_invoice_id IS NULL OR stripe_invoice_id ~ '^in_[A-Za-z0-9_]{1,90}$');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.factures_verticy'::regclass AND conname = 'factures_verticy_hosted_url_https') THEN
    ALTER TABLE public.factures_verticy ADD CONSTRAINT factures_verticy_hosted_url_https CHECK (hosted_url IS NULL OR (char_length(hosted_url) <= 500 AND hosted_url ~ '^https://'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.factures_verticy'::regclass AND conname = 'factures_verticy_pdf_url_https') THEN
    ALTER TABLE public.factures_verticy ADD CONSTRAINT factures_verticy_pdf_url_https CHECK (pdf_url IS NULL OR pdf_url ~ '^https://');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.factures_verticy'::regclass AND conname = 'factures_verticy_numero_mode_key') THEN
    ALTER TABLE public.factures_verticy ADD CONSTRAINT factures_verticy_numero_mode_key UNIQUE (numero, mode_test);
  END IF;
END $$;
ALTER TABLE public.factures_verticy DROP CONSTRAINT IF EXISTS factures_verticy_numero_key;
CREATE INDEX IF NOT EXISTS factures_verticy_client ON public.factures_verticy (client_id);
