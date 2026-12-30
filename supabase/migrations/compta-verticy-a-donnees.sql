-- Lot B — données clients et comptabilité de la SOCIÉTÉ Verticy (idempotent). Visible de l'administrateur (contact@verticy.fr) SEUL.
-- Aucune donnée patient ici. Les écritures automatiques (paiements, remboursements) viennent du webhook Stripe (rôle service_role, hors RLS).
-- À appliquer sur Supabase (SQL Editor) AVANT de se servir de l'application v404 ; puis redéployer la fonction stripe-webhook.
-- Montants en CENTIMES. TVA 20 % calculée à partir du TTC (HT = TTC / 1,2). Facture et avoir sont émis par Pennylane (lots F/G).
CREATE OR REPLACE FUNCTION public.est_admin_verticy() RETURNS boolean
LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT lower(coalesce(auth.jwt() ->> 'email', '')) = 'contact@verticy.fr'
     AND (auth.jwt() -> 'app_metadata' ->> 'role') IS DISTINCT FROM 'patient' $$;

CREATE TABLE IF NOT EXISTS public.clients_verticy (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid UNIQUE,                       -- compte praticien (auth.users) ; pas de clé étrangère : on garde la trace comptable si le compte est purgé
  email text NOT NULL CHECK (char_length(email) BETWEEN 3 AND 200),
  nom text CHECK (nom IS NULL OR char_length(nom) <= 200),                 -- nom ou raison sociale
  adresse text CHECK (adresse IS NULL OR char_length(adresse) <= 300),
  code_postal text CHECK (code_postal IS NULL OR char_length(code_postal) <= 20),
  ville text CHECK (ville IS NULL OR char_length(ville) <= 120),
  pays text NOT NULL DEFAULT 'FR' CHECK (char_length(pays) BETWEEN 2 AND 60),
  telephone text CHECK (telephone IS NULL OR char_length(telephone) <= 30),
  siret text CHECK (siret IS NULL OR siret ~ '^[0-9]{14}$'),
  tva_intracom text CHECK (tva_intracom IS NULL OR char_length(tva_intracom) <= 20),
  stripe_customer_id text UNIQUE CHECK (stripe_customer_id IS NULL OR stripe_customer_id ~ '^cus_[A-Za-z0-9]+$'),
  pennylane_customer_id text UNIQUE CHECK (pennylane_customer_id IS NULL OR char_length(pennylane_customer_id) <= 60),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now());

CREATE TABLE IF NOT EXISTS public.paiements_verticy (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  type text NOT NULL CHECK (type IN ('abonnement', 'mise_en_service', 'remboursement')),
  stripe_objet_id text NOT NULL CHECK (char_length(stripe_objet_id) BETWEEN 3 AND 100),   -- in_… (facture Stripe), cs_… (Checkout sans facture) ou ch_… (remboursement)
  stripe_customer_id text,
  client_id uuid REFERENCES public.clients_verticy(id),
  email text,
  formule text CHECK (formule IS NULL OR formule ~ '^formule_[1-5]$'),
  engagement text CHECK (engagement IS NULL OR engagement IN ('sans', '1_an')),
  montant_ttc_cents integer NOT NULL CHECK (montant_ttc_cents >= 0),
  montant_ht_cents integer NOT NULL CHECK (montant_ht_cents >= 0),
  tva_cents integer NOT NULL CHECK (tva_cents >= 0),
  devise text NOT NULL DEFAULT 'eur' CHECK (devise = 'eur'),
  paye_le timestamptz NOT NULL,
  lignes jsonb NOT NULL DEFAULT '[]'::jsonb,
  mode_test boolean NOT NULL DEFAULT true,   -- true = Stripe en mode test (exclu de la comptabilité réelle)
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (stripe_objet_id, type),
  CHECK (montant_ht_cents + tva_cents = montant_ttc_cents));
CREATE INDEX IF NOT EXISTS paiements_verticy_paye_le ON public.paiements_verticy (paye_le);

CREATE TABLE IF NOT EXISTS public.factures_verticy (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  paiement_id uuid REFERENCES public.paiements_verticy(id),
  client_id uuid REFERENCES public.clients_verticy(id),
  pennylane_invoice_id text UNIQUE,
  numero text UNIQUE CHECK (numero IS NULL OR char_length(numero) <= 40),
  montant_ttc_cents integer NOT NULL CHECK (montant_ttc_cents >= 0),
  statut text NOT NULL DEFAULT 'a_emettre' CHECK (statut IN ('a_emettre', 'emise', 'payee', 'en_erreur', 'annulee')),
  emise_le date,
  echeance date,
  pdf_url text CHECK (pdf_url IS NULL OR char_length(pdf_url) <= 500),
  erreur text CHECK (erreur IS NULL OR char_length(erreur) <= 500),
  created_at timestamptz NOT NULL DEFAULT now());

CREATE TABLE IF NOT EXISTS public.avoirs_verticy (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  facture_id uuid NOT NULL REFERENCES public.factures_verticy(id),
  pennylane_avoir_id text UNIQUE,
  numero text UNIQUE CHECK (numero IS NULL OR char_length(numero) <= 40),
  montant_ttc_cents integer NOT NULL CHECK (montant_ttc_cents > 0),
  motif text NOT NULL CHECK (char_length(btrim(motif)) BETWEEN 5 AND 500),
  cree_par text NOT NULL CHECK (char_length(cree_par) <= 200),
  remboursement text NOT NULL DEFAULT 'a_faire' CHECK (remboursement IN ('a_faire', 'fait', 'non_applicable')),
  created_at timestamptz NOT NULL DEFAULT now());

-- Accès : l'administrateur lit tout ; il écrit seulement les coordonnées clients. Le reste est écrit par le webhook et les fonctions serveur (service_role).
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['clients_verticy', 'paiements_verticy', 'factures_verticy', 'avoirs_verticy'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon, authenticated', t);
    EXECUTE format('GRANT SELECT ON public.%I TO authenticated', t);
    EXECUTE format('DROP POLICY IF EXISTS admin_lit ON public.%I', t);
    EXECUTE format('CREATE POLICY admin_lit ON public.%I FOR SELECT TO authenticated USING (public.est_admin_verticy())', t);
  END LOOP;
END $$;
GRANT INSERT, UPDATE ON public.clients_verticy TO authenticated;
DROP POLICY IF EXISTS admin_ecrit ON public.clients_verticy;
CREATE POLICY admin_ecrit ON public.clients_verticy FOR INSERT TO authenticated WITH CHECK (public.est_admin_verticy());
DROP POLICY IF EXISTS admin_modifie ON public.clients_verticy;
CREATE POLICY admin_modifie ON public.clients_verticy FOR UPDATE TO authenticated USING (public.est_admin_verticy()) WITH CHECK (public.est_admin_verticy());

CREATE OR REPLACE FUNCTION public.clients_verticy_maj() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN NEW.updated_at := now(); RETURN NEW; END $$;
DROP TRIGGER IF EXISTS clients_verticy_maj ON public.clients_verticy;
CREATE TRIGGER clients_verticy_maj BEFORE UPDATE ON public.clients_verticy FOR EACH ROW EXECUTE FUNCTION public.clients_verticy_maj();

-- Aucune suppression ni modification d'un paiement, d'une facture ou d'un avoir par un humain (comptabilité) : pas de GRANT, pas de policy.
