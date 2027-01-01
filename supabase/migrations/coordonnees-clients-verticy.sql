-- Lot 1 « coordonnées obligatoires » — idempotent. À coller dans Supabase (SQL Editor) AVANT de déployer les fonctions.
-- Aucune donnée patient ici. Les coordonnées du praticien (libéral ou société) sont copiées dans clients_verticy.
-- Écriture par la seule fonction coordonnees_enregistrer (service_role) ; journal des modifications en insertion seule.
-- Prérequis : compta-verticy-a-donnees.sql (table clients_verticy, est_admin_verticy).

ALTER TABLE public.clients_verticy
  ADD COLUMN IF NOT EXISTS statut text,
  ADD COLUMN IF NOT EXISTS prenom text,
  ADD COLUMN IF NOT EXISTS nom_famille text,
  ADD COLUMN IF NOT EXISTS raison_sociale text,
  ADD COLUMN IF NOT EXISTS coordonnees_le timestamptz;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'clients_verticy_statut_chk') THEN
    ALTER TABLE public.clients_verticy ADD CONSTRAINT clients_verticy_statut_chk CHECK (statut IS NULL OR statut IN ('liberal', 'societe'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'clients_verticy_identite_chk') THEN
    ALTER TABLE public.clients_verticy ADD CONSTRAINT clients_verticy_identite_chk CHECK (
      (prenom IS NULL OR char_length(prenom) <= 100) AND (nom_famille IS NULL OR char_length(nom_famille) <= 100)
      AND (raison_sociale IS NULL OR char_length(raison_sociale) <= 200));
  END IF;
END $$;

-- Journal : insertion seule (qui, quel champ, avant, après, quand). Lecture par l'administrateur.
CREATE TABLE IF NOT EXISTS public.clients_verticy_journal (
  id bigserial PRIMARY KEY,
  client_id uuid NOT NULL,                  -- pas de clé étrangère : la trace survit à une purge
  champ text NOT NULL,
  ancienne_valeur text,
  nouvelle_valeur text,
  acteur text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now());
ALTER TABLE public.clients_verticy_journal ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.clients_verticy_journal FROM anon, authenticated;
GRANT SELECT ON public.clients_verticy_journal TO authenticated;
DROP POLICY IF EXISTS admin_lit ON public.clients_verticy_journal;
CREATE POLICY admin_lit ON public.clients_verticy_journal FOR SELECT TO authenticated USING (public.est_admin_verticy());

CREATE OR REPLACE FUNCTION public.clients_verticy_journal_fige() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'journal en insertion seule'; END $$;
DROP TRIGGER IF EXISTS fige_modif ON public.clients_verticy_journal;
CREATE TRIGGER fige_modif BEFORE UPDATE OR DELETE ON public.clients_verticy_journal FOR EACH ROW EXECUTE FUNCTION public.clients_verticy_journal_fige();
DROP TRIGGER IF EXISTS fige_vidage ON public.clients_verticy_journal;
CREATE TRIGGER fige_vidage BEFORE TRUNCATE ON public.clients_verticy_journal FOR EACH STATEMENT EXECUTE FUNCTION public.clients_verticy_journal_fige();

-- Toute création/modification d'une coordonnée est journalisée, quel que soit l'auteur (fonction serveur, administrateur du CRM, webhook).
CREATE OR REPLACE FUNCTION public.clients_verticy_journaliser() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  champ text;
  acteur text := coalesce(nullif(current_setting('verticy.acteur', true), ''), nullif(auth.jwt() ->> 'email', ''), 'serveur');
  ancien jsonb := CASE WHEN TG_OP = 'UPDATE' THEN to_jsonb(OLD) ELSE '{}'::jsonb END;
  nouveau jsonb := to_jsonb(NEW);
BEGIN
  FOREACH champ IN ARRAY ARRAY['email', 'statut', 'prenom', 'nom_famille', 'raison_sociale', 'nom', 'adresse', 'code_postal', 'ville', 'pays', 'telephone', 'siret', 'tva_intracom'] LOOP
    IF (ancien ->> champ) IS DISTINCT FROM (nouveau ->> champ) THEN
      INSERT INTO public.clients_verticy_journal (client_id, champ, ancienne_valeur, nouvelle_valeur, acteur)
      VALUES (NEW.id, champ, ancien ->> champ, nouveau ->> champ, acteur);
    END IF;
  END LOOP;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS journaliser ON public.clients_verticy;
CREATE TRIGGER journaliser AFTER INSERT OR UPDATE ON public.clients_verticy FOR EACH ROW EXECUTE FUNCTION public.clients_verticy_journaliser();

-- Règle unique de « coordonnées complètes » (lue par les fonctions serveur).
CREATE OR REPLACE FUNCTION public.clients_verticy_complet(c public.clients_verticy) RETURNS boolean
LANGUAGE sql IMMUTABLE AS $$
  SELECT c.statut IN ('liberal', 'societe')
    AND coalesce(btrim(c.prenom), '') <> '' AND coalesce(btrim(c.nom_famille), '') <> ''
    AND (c.statut <> 'societe' OR coalesce(btrim(c.raison_sociale), '') <> '')
    AND coalesce(btrim(c.adresse), '') <> '' AND coalesce(btrim(c.code_postal), '') <> ''
    AND coalesce(btrim(c.ville), '') <> '' AND coalesce(btrim(c.pays), '') <> ''
    AND coalesce(btrim(c.telephone), '') <> '' AND c.siret IS NOT NULL $$;

CREATE OR REPLACE FUNCTION public.coordonnees_completes(p_user_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT coalesce((SELECT public.clients_verticy_complet(c) FROM public.clients_verticy c WHERE c.user_id = p_user_id), false) $$;

-- Écriture unique : rattache à la fiche existante (par compte, sinon par e-mail non rattaché), sinon la crée.
-- Ne touche jamais stripe_customer_id / pennylane_customer_id. Renvoie l'identifiant de la fiche.
CREATE OR REPLACE FUNCTION public.coordonnees_enregistrer(p_user_id uuid, p_email text, p_d jsonb, p_acteur text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_id uuid;
  v_nom text;
  k text;
BEGIN
  IF p_user_id IS NULL OR coalesce(btrim(p_email), '') = '' THEN RAISE EXCEPTION 'coordonnees_invalides: compte'; END IF;
  FOREACH k IN ARRAY ARRAY['statut', 'prenom', 'nom_famille', 'adresse', 'code_postal', 'ville', 'pays', 'telephone', 'siret'] LOOP
    IF coalesce(btrim(p_d ->> k), '') = '' THEN RAISE EXCEPTION 'coordonnees_invalides: %', k; END IF;
  END LOOP;
  IF p_d ->> 'statut' NOT IN ('liberal', 'societe') THEN RAISE EXCEPTION 'coordonnees_invalides: statut'; END IF;
  IF p_d ->> 'statut' = 'societe' AND coalesce(btrim(p_d ->> 'raison_sociale'), '') = '' THEN RAISE EXCEPTION 'coordonnees_invalides: raison_sociale'; END IF;
  v_nom := CASE WHEN p_d ->> 'statut' = 'societe' THEN btrim(p_d ->> 'raison_sociale') ELSE btrim(p_d ->> 'prenom') || ' ' || btrim(p_d ->> 'nom_famille') END;
  PERFORM set_config('verticy.acteur', coalesce(nullif(p_acteur, ''), 'serveur'), true);

  SELECT id INTO v_id FROM public.clients_verticy WHERE user_id = p_user_id;
  IF v_id IS NULL THEN
    SELECT id INTO v_id FROM public.clients_verticy WHERE user_id IS NULL AND lower(email) = lower(p_email) ORDER BY created_at LIMIT 1;
  END IF;
  IF v_id IS NULL THEN
    INSERT INTO public.clients_verticy (user_id, email) VALUES (p_user_id, lower(p_email)) RETURNING id INTO v_id;
  END IF;
  UPDATE public.clients_verticy SET
    user_id = p_user_id,
    statut = p_d ->> 'statut',
    prenom = btrim(p_d ->> 'prenom'),
    nom_famille = btrim(p_d ->> 'nom_famille'),
    raison_sociale = CASE WHEN p_d ->> 'statut' = 'societe' THEN btrim(p_d ->> 'raison_sociale') ELSE NULL END,
    nom = v_nom,
    adresse = btrim(p_d ->> 'adresse'),
    code_postal = btrim(p_d ->> 'code_postal'),
    ville = btrim(p_d ->> 'ville'),
    pays = btrim(p_d ->> 'pays'),
    telephone = btrim(p_d ->> 'telephone'),
    siret = p_d ->> 'siret',
    tva_intracom = nullif(btrim(coalesce(p_d ->> 'tva_intracom', '')), ''),
    coordonnees_le = coalesce(coordonnees_le, now()),
    updated_at = now()
  WHERE id = v_id;
  RETURN v_id;
END $$;

REVOKE ALL ON FUNCTION public.coordonnees_completes(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.coordonnees_enregistrer(uuid, text, jsonb, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.clients_verticy_journaliser() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.coordonnees_completes(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.coordonnees_enregistrer(uuid, text, jsonb, text) TO service_role;
