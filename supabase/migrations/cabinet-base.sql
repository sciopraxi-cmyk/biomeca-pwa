-- Cabinet de groupe (lot 1 : base) — formules 2 / 4 / 6 personnes, titulaire seul ou SCM.
-- Spec : un seul PROPRIÉTAIRE par cabinet (la SCM, ou le titulaire seul) ; titulaires et collaborateurs
-- sont des membres ; remplaçants inclus (1 par tranche de 2 personnes) avec un quota de 84 jours
-- (12 semaines) d'accès ouvert sur une année glissante ; accès ouvert/fermé par interrupteur, personne n'est supprimé.
--
-- ADDITIF : ne touche à aucune table ni règle existante (patients, bilans, user_data… restent filtrés par user_id).
-- Un compte sans ligne dans cabinet_membres = compte historique « solo » (aucun changement de comportement).
-- Le partage réel de la patientèle viendra avec la migration Clever Cloud (#102-C) : cabinet_courant() est
-- prévu comme brique de ces règles futures.
-- Idempotent : IF NOT EXISTS, DROP POLICY/TRIGGER IF EXISTS, CREATE OR REPLACE.

CREATE TABLE IF NOT EXISTS public.cabinets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nom text NOT NULL DEFAULT '' CHECK (char_length(nom) <= 120),
  type text NOT NULL CHECK (type IN ('titulaire_seul', 'scm')),
  taille int NOT NULL CHECK (taille IN (2, 4, 6)),
  proprietaire_id uuid NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.cabinet_membres (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cabinet_id uuid NOT NULL REFERENCES public.cabinets(id) ON DELETE CASCADE,
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL, -- NULL tant que l'invitation n'est pas acceptée
  email text NOT NULL CHECK (email = lower(email) AND char_length(email) BETWEEN 3 AND 254),
  role text NOT NULL CHECK (role IN ('proprietaire', 'titulaire', 'collaborateur', 'remplacant')),
  acces_ouvert boolean NOT NULL DEFAULT false,
  quota_jours int NOT NULL DEFAULT 84 CHECK (quota_jours BETWEEN 0 AND 365), -- dérogation = valeur posée par l'administration
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS cabinet_membres_email_uniq ON public.cabinet_membres (cabinet_id, email);
-- Un compte = un cabinet (un praticien dans deux cabinets = deux comptes, deux adresses).
CREATE UNIQUE INDEX IF NOT EXISTS cabinet_membres_user_uniq ON public.cabinet_membres (user_id) WHERE user_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS cabinet_membres_proprietaire_uniq ON public.cabinet_membres (cabinet_id) WHERE role = 'proprietaire';

-- Périodes d'accès ouvert (sert au quota du remplaçant ; base du journal #136).
CREATE TABLE IF NOT EXISTS public.cabinet_acces_periodes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  membre_id uuid NOT NULL REFERENCES public.cabinet_membres(id) ON DELETE CASCADE,
  debut timestamptz NOT NULL DEFAULT now(),
  fin timestamptz
);
CREATE INDEX IF NOT EXISTS cabinet_acces_periodes_membre_idx ON public.cabinet_acces_periodes (membre_id);

-- ─── Fonctions de lecture (SECURITY DEFINER : évitent la récursion des règles RLS) ───
CREATE OR REPLACE FUNCTION public.cabinet_courant() RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT cabinet_id FROM public.cabinet_membres WHERE user_id = auth.uid() AND acces_ouvert LIMIT 1
$$;

CREATE OR REPLACE FUNCTION public.cabinet_est_proprietaire(p_cabinet uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.cabinet_membres
                  WHERE cabinet_id = p_cabinet AND user_id = auth.uid() AND role = 'proprietaire' AND acces_ouvert)
$$;

CREATE OR REPLACE FUNCTION public.cabinet_est_membre(p_cabinet uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.cabinet_membres WHERE cabinet_id = p_cabinet AND user_id = auth.uid())
$$;

-- Jours d'accès ouvert d'un membre sur les 365 derniers jours (arrondi au jour supérieur).
CREATE OR REPLACE FUNCTION public.cabinet_jours_utilises(p_membre uuid) RETURNS int
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE(ceil(sum(GREATEST(0, extract(epoch FROM
           (LEAST(COALESCE(fin, now()), now()) - GREATEST(debut, now() - interval '365 days'))) / 86400.0))), 0)::int
    FROM public.cabinet_acces_periodes WHERE membre_id = p_membre
$$;

-- ─── Règles de sièges, appliquées par la base (pas seulement par l'interface) ───
-- Cliniques = titulaires + collaborateurs (+ le propriétaire si titulaire seul). Compte SCM = administratif, hors sièges.
-- Remplaçants : au plus taille / 2. Les invitations en attente comptent (siège réservé).
CREATE OR REPLACE FUNCTION public.cabinet_membres_sieges() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c public.cabinets; n_clin int; n_rempl int;
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.cabinet_id IS DISTINCT FROM OLD.cabinet_id OR NEW.role IS DISTINCT FROM OLD.role) THEN
    RAISE EXCEPTION 'role_cabinet_figes';
  END IF;
  IF TG_OP = 'UPDATE' THEN RETURN NEW; END IF;
  SELECT * INTO c FROM public.cabinets WHERE id = NEW.cabinet_id;
  IF NEW.role = 'titulaire' AND c.type = 'titulaire_seul' THEN RAISE EXCEPTION 'titulaire_seul_sans_autre_titulaire'; END IF;
  SELECT count(*) FILTER (WHERE role IN ('titulaire', 'collaborateur') OR (role = 'proprietaire' AND c.type = 'titulaire_seul')),
         count(*) FILTER (WHERE role = 'remplacant')
    INTO n_clin, n_rempl FROM public.cabinet_membres WHERE cabinet_id = NEW.cabinet_id;
  IF NEW.role IN ('titulaire', 'collaborateur') OR (NEW.role = 'proprietaire' AND c.type = 'titulaire_seul') THEN
    IF n_clin + 1 > c.taille THEN RAISE EXCEPTION 'sieges_complets'; END IF;
  ELSIF NEW.role = 'remplacant' THEN
    IF n_rempl + 1 > c.taille / 2 THEN RAISE EXCEPTION 'remplacants_complets'; END IF;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.cabinet_membres_sieges() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS cabinet_membres_sieges ON public.cabinet_membres;
CREATE TRIGGER cabinet_membres_sieges BEFORE INSERT OR UPDATE ON public.cabinet_membres
  FOR EACH ROW EXECUTE FUNCTION public.cabinet_membres_sieges();

-- ─── RLS : lecture seule pour les utilisateurs ; toute écriture passe par les fonctions ci-dessous ───
ALTER TABLE public.cabinets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cabinet_membres ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cabinet_acces_periodes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.cabinets, public.cabinet_membres, public.cabinet_acces_periodes FROM anon, authenticated;
GRANT SELECT ON public.cabinets, public.cabinet_membres, public.cabinet_acces_periodes TO authenticated;

DROP POLICY IF EXISTS select_membre ON public.cabinets;
CREATE POLICY select_membre ON public.cabinets FOR SELECT TO authenticated
  USING (public.cabinet_est_membre(id));

-- Chacun voit sa propre fiche ; le propriétaire les voit toutes.
DROP POLICY IF EXISTS select_fiche ON public.cabinet_membres;
CREATE POLICY select_fiche ON public.cabinet_membres FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.cabinet_est_proprietaire(cabinet_id));

DROP POLICY IF EXISTS select_periodes ON public.cabinet_acces_periodes;
CREATE POLICY select_periodes ON public.cabinet_acces_periodes FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.cabinet_membres m
                  WHERE m.id = membre_id AND (m.user_id = auth.uid() OR public.cabinet_est_proprietaire(m.cabinet_id))));

-- ─── Création d'un cabinet (appelée par le webhook Stripe / l'administration : service_role seulement) ───
CREATE OR REPLACE FUNCTION public.cabinet_creer(p_proprietaire uuid, p_type text, p_taille int, p_nom text DEFAULT '')
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id uuid; v_email text; v_membre uuid;
BEGIN
  SELECT lower(email) INTO v_email FROM auth.users WHERE id = p_proprietaire;
  IF v_email IS NULL THEN RAISE EXCEPTION 'proprietaire_inconnu'; END IF;
  INSERT INTO public.cabinets (nom, type, taille, proprietaire_id) VALUES (COALESCE(p_nom, ''), p_type, p_taille, p_proprietaire)
    RETURNING id INTO v_id;
  INSERT INTO public.cabinet_membres (cabinet_id, user_id, email, role, acces_ouvert)
    VALUES (v_id, p_proprietaire, v_email, 'proprietaire', true) RETURNING id INTO v_membre;
  INSERT INTO public.cabinet_acces_periodes (membre_id) VALUES (v_membre);
  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.cabinet_creer(uuid, text, int, text) FROM PUBLIC, anon, authenticated;

-- Rattache un compte (créé après invitation) à sa fiche en attente. service_role seulement (lot 2).
CREATE OR REPLACE FUNCTION public.cabinet_lier_compte(p_email text, p_user uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE n int;
BEGIN
  UPDATE public.cabinet_membres SET user_id = p_user
   WHERE email = lower(p_email) AND user_id IS NULL;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n > 0;
END $$;
REVOKE ALL ON FUNCTION public.cabinet_lier_compte(text, uuid) FROM PUBLIC, anon, authenticated;

-- ─── Actions du propriétaire ───
-- Invitation : réponse toujours neutre (on ne révèle jamais si l'adresse existe ailleurs). Un siège est réservé.
CREATE OR REPLACE FUNCTION public.cabinet_inviter(p_email text, p_role text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_cab uuid; v_email text := lower(btrim(COALESCE(p_email, '')));
BEGIN
  v_cab := public.cabinet_courant();
  IF v_cab IS NULL OR NOT public.cabinet_est_proprietaire(v_cab) THEN RAISE EXCEPTION 'reserve_proprietaire'; END IF;
  IF p_role NOT IN ('titulaire', 'collaborateur', 'remplacant') THEN RAISE EXCEPTION 'role_invalide'; END IF;
  IF v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' OR char_length(v_email) > 254 THEN RAISE EXCEPTION 'adresse_invalide'; END IF;
  -- Doublon : réponse neutre sans rien écrire (le contrôle des sièges ne doit pas le transformer en erreur).
  IF NOT EXISTS (SELECT 1 FROM public.cabinet_membres WHERE cabinet_id = v_cab AND email = v_email) THEN
    INSERT INTO public.cabinet_membres (cabinet_id, email, role) VALUES (v_cab, v_email, p_role);
  END IF;
  RETURN jsonb_build_object('ok', true,
    'message', 'Si cette adresse est éligible, une invitation vient d''être envoyée.');
END $$;

-- Interrupteur d'accès. Remplaçant : refus si le quota des 12 semaines est atteint ; alerte aux 3/4.
CREATE OR REPLACE FUNCTION public.cabinet_definir_acces(p_membre uuid, p_ouvert boolean) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_cab uuid; m public.cabinet_membres; v_jours int;
BEGIN
  v_cab := public.cabinet_courant();
  IF v_cab IS NULL OR NOT public.cabinet_est_proprietaire(v_cab) THEN RAISE EXCEPTION 'reserve_proprietaire'; END IF;
  SELECT * INTO m FROM public.cabinet_membres WHERE id = p_membre AND cabinet_id = v_cab FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'membre_inconnu'; END IF;
  IF m.role = 'proprietaire' THEN RAISE EXCEPTION 'proprietaire_non_modifiable'; END IF;
  IF p_ouvert = m.acces_ouvert THEN
    RETURN jsonb_build_object('ok', true, 'acces_ouvert', m.acces_ouvert, 'jours_utilises', public.cabinet_jours_utilises(m.id));
  END IF;
  IF p_ouvert THEN
    IF m.role = 'remplacant' AND public.cabinet_jours_utilises(m.id) >= m.quota_jours THEN
      RAISE EXCEPTION 'quota_remplacant_atteint';
    END IF;
    INSERT INTO public.cabinet_acces_periodes (membre_id) VALUES (m.id);
  ELSE
    UPDATE public.cabinet_acces_periodes SET fin = now() WHERE membre_id = m.id AND fin IS NULL;
  END IF;
  UPDATE public.cabinet_membres SET acces_ouvert = p_ouvert WHERE id = m.id;
  v_jours := public.cabinet_jours_utilises(m.id);
  RETURN jsonb_build_object('ok', true, 'acces_ouvert', p_ouvert, 'jours_utilises', v_jours,
    'alerte_quota', m.role = 'remplacant' AND v_jours >= ceil(m.quota_jours * 0.75));
END $$;

-- Droits du compte connecté (lecture seule). Accès fermé : rien d'autre que le statut (message « accès fermé »).
CREATE OR REPLACE FUNCTION public.cabinet_mes_droits() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE m public.cabinet_membres; c public.cabinets; v_jours int;
BEGIN
  SELECT * INTO m FROM public.cabinet_membres WHERE user_id = auth.uid();
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF NOT m.acces_ouvert THEN RETURN jsonb_build_object('role', m.role, 'acces_ouvert', false); END IF;
  SELECT * INTO c FROM public.cabinets WHERE id = m.cabinet_id;
  v_jours := public.cabinet_jours_utilises(m.id);
  RETURN jsonb_build_object(
    'cabinet_id', c.id, 'type', c.type, 'taille', c.taille, 'role', m.role, 'acces_ouvert', true,
    'peut_administrer', m.role = 'proprietaire',
    'sieges', jsonb_build_object(
      'cliniques_max', c.taille,
      'remplacants_max', c.taille / 2,
      'cliniques_utilises', (SELECT count(*) FROM public.cabinet_membres x WHERE x.cabinet_id = c.id
          AND (x.role IN ('titulaire', 'collaborateur') OR (x.role = 'proprietaire' AND c.type = 'titulaire_seul'))),
      'remplacants_utilises', (SELECT count(*) FROM public.cabinet_membres x WHERE x.cabinet_id = c.id AND x.role = 'remplacant')),
    'quota', CASE WHEN m.role = 'remplacant' THEN
      jsonb_build_object('jours_utilises', v_jours, 'quota_jours', m.quota_jours, 'alerte', v_jours >= ceil(m.quota_jours * 0.75))
      END);
END $$;

REVOKE ALL ON FUNCTION public.cabinet_courant(), public.cabinet_est_proprietaire(uuid), public.cabinet_est_membre(uuid),
  public.cabinet_jours_utilises(uuid), public.cabinet_inviter(text, text), public.cabinet_definir_acces(uuid, boolean),
  public.cabinet_mes_droits() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cabinet_courant(), public.cabinet_est_proprietaire(uuid), public.cabinet_est_membre(uuid),
  public.cabinet_jours_utilises(uuid), public.cabinet_inviter(text, text), public.cabinet_definir_acces(uuid, boolean),
  public.cabinet_mes_droits() TO authenticated;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT EXECUTE ON FUNCTION public.cabinet_creer(uuid, text, int, text), public.cabinet_lier_compte(text, uuid) TO service_role;
  END IF;
END $$;
