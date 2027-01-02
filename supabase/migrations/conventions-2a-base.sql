-- Lot 2a « conventions signées » — idempotent. À coller dans Supabase (SQL Editor). AUCUN effet visible : rien ne l'appelle encore (lot 2b).
-- Textes versionnés (fixes une fois créés) + journal d'acceptation en insertion seule (version, empreinte recalculée par la base, IP/date/agent fournis par le serveur, tracé facultatif).
-- Tout passe par des fonctions réservées au service_role ; lecture des deux tables par l'administrateur seulement.
-- Prérequis : compta-verticy-a-donnees.sql (est_admin_verticy).

CREATE TABLE IF NOT EXISTS public.conventions_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  type text NOT NULL CHECK (type IN ('essai', 'abonnement', 'dpa', 'charte')),
  version integer NOT NULL CHECK (version > 0),
  titre text NOT NULL CHECK (char_length(btrim(titre)) BETWEEN 1 AND 200),
  texte text NOT NULL CHECK (char_length(btrim(texte)) > 0),
  empreinte text NOT NULL DEFAULT '',        -- SHA-256 du texte, calculée par la base (trigger), jamais par l'appelant
  est_test boolean NOT NULL DEFAULT true,    -- faux texte de test : ne doit jamais être servi en production
  en_vigueur boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (type, version));
CREATE UNIQUE INDEX IF NOT EXISTS conventions_documents_un_en_vigueur ON public.conventions_documents (type) WHERE en_vigueur;

CREATE OR REPLACE FUNCTION public.conventions_documents_garde() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.empreinte := encode(sha256(convert_to(NEW.texte, 'UTF8')), 'hex');
    RETURN NEW;
  ELSIF TG_OP = 'UPDATE' THEN
    -- un texte publié ne change jamais : seul l'état « en vigueur » peut bouger
    IF NEW.id IS DISTINCT FROM OLD.id OR NEW.type IS DISTINCT FROM OLD.type OR NEW.version IS DISTINCT FROM OLD.version
       OR NEW.titre IS DISTINCT FROM OLD.titre OR NEW.texte IS DISTINCT FROM OLD.texte OR NEW.empreinte IS DISTINCT FROM OLD.empreinte
       OR NEW.est_test IS DISTINCT FROM OLD.est_test OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
      RAISE EXCEPTION 'texte de convention non modifiable : publier une nouvelle version';
    END IF;
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'texte de convention non supprimable';
END $$;
DROP TRIGGER IF EXISTS garde ON public.conventions_documents;
CREATE TRIGGER garde BEFORE INSERT OR UPDATE OR DELETE ON public.conventions_documents FOR EACH ROW EXECUTE FUNCTION public.conventions_documents_garde();
DROP TRIGGER IF EXISTS garde_vidage ON public.conventions_documents;
CREATE TRIGGER garde_vidage BEFORE TRUNCATE ON public.conventions_documents FOR EACH STATEMENT EXECUTE FUNCTION public.conventions_documents_garde();

CREATE TABLE IF NOT EXISTS public.conventions_acceptations (
  id bigserial PRIMARY KEY,
  user_id uuid NOT NULL,                     -- pas de clé étrangère vers auth.users : la preuve survit à une purge de compte
  document_id uuid NOT NULL REFERENCES public.conventions_documents (id),
  type text NOT NULL,
  version integer NOT NULL,
  empreinte text NOT NULL,                   -- recopiée du document par la base
  trace text CHECK (trace IS NULL OR (char_length(trace) <= 300000 AND trace LIKE 'data:image/png;base64,%')),
  ip text,
  user_agent text CHECK (user_agent IS NULL OR char_length(user_agent) <= 400),
  accepte_le timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, document_id));

CREATE OR REPLACE FUNCTION public.conventions_acceptations_fige() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'journal des acceptations en insertion seule'; END $$;
DROP TRIGGER IF EXISTS fige_modif ON public.conventions_acceptations;
CREATE TRIGGER fige_modif BEFORE UPDATE OR DELETE ON public.conventions_acceptations FOR EACH ROW EXECUTE FUNCTION public.conventions_acceptations_fige();
DROP TRIGGER IF EXISTS fige_vidage ON public.conventions_acceptations;
CREATE TRIGGER fige_vidage BEFORE TRUNCATE ON public.conventions_acceptations FOR EACH STATEMENT EXECUTE FUNCTION public.conventions_acceptations_fige();

ALTER TABLE public.conventions_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.conventions_acceptations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.conventions_documents, public.conventions_acceptations FROM anon, authenticated;
GRANT SELECT ON public.conventions_documents, public.conventions_acceptations TO authenticated;
DROP POLICY IF EXISTS admin_lit ON public.conventions_documents;
CREATE POLICY admin_lit ON public.conventions_documents FOR SELECT TO authenticated USING (public.est_admin_verticy());
DROP POLICY IF EXISTS admin_lit ON public.conventions_acceptations;
CREATE POLICY admin_lit ON public.conventions_acceptations FOR SELECT TO authenticated USING (public.est_admin_verticy());

-- Documents exigés selon le parcours : essai = essai + charte + DPA ; abonnement = abonnement + charte + DPA.
CREATE OR REPLACE FUNCTION public.conventions_types_requis(p_parcours text) RETURNS text[]
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE p_parcours WHEN 'essai' THEN ARRAY['essai', 'charte', 'dpa'] WHEN 'abonnement' THEN ARRAY['abonnement', 'charte', 'dpa'] END $$;

-- Publication : nouvelle version ; l'ancienne cesse d'être en vigueur (donc re-consentement). Un seul « en vigueur » par type.
CREATE OR REPLACE FUNCTION public.convention_publier(p_type text, p_titre text, p_texte text, p_est_test boolean) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_id uuid; v_version integer;
BEGIN
  IF p_est_test IS NULL THEN RAISE EXCEPTION 'convention_invalide: est_test'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('convention_publier:' || coalesce(p_type, '')));
  SELECT coalesce(max(version), 0) + 1 INTO v_version FROM public.conventions_documents WHERE type = p_type;
  UPDATE public.conventions_documents SET en_vigueur = false WHERE type = p_type AND en_vigueur;
  INSERT INTO public.conventions_documents (type, version, titre, texte, est_test, en_vigueur)
  VALUES (p_type, v_version, p_titre, p_texte, p_est_test, true) RETURNING id INTO v_id;
  RETURN v_id;
END $$;

-- true = chaque type exigé a un texte en vigueur (sinon l'écran n'aurait rien à faire signer).
CREATE OR REPLACE FUNCTION public.conventions_pret(p_parcours text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT public.conventions_types_requis(p_parcours) IS NOT NULL
     AND (SELECT count(DISTINCT d.type) FROM public.conventions_documents d
          WHERE d.en_vigueur AND d.type = ANY (public.conventions_types_requis(p_parcours)))
       = cardinality(public.conventions_types_requis(p_parcours)) $$;

-- Documents en vigueur que ce compte n'a pas encore acceptés (version en vigueur, empreinte comprise).
CREATE OR REPLACE FUNCTION public.conventions_manquantes(p_user_id uuid, p_parcours text)
RETURNS TABLE (document_id uuid, type text, version integer, titre text, empreinte text, est_test boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT d.id, d.type, d.version, d.titre, d.empreinte, d.est_test
  FROM public.conventions_documents d
  WHERE d.en_vigueur AND d.type = ANY (public.conventions_types_requis(p_parcours))
    AND NOT EXISTS (SELECT 1 FROM public.conventions_acceptations a WHERE a.user_id = p_user_id AND a.document_id = d.id)
  ORDER BY d.type $$;

-- Acceptation : le texte vu doit être celui en vigueur (empreinte identique), sinon refus. Idempotente (déjà accepté = même ligne).
CREATE OR REPLACE FUNCTION public.convention_accepter(p_user_id uuid, p_document_id uuid, p_empreinte_vue text, p_trace text, p_ip text, p_user_agent text) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE d public.conventions_documents; v_id bigint;
BEGIN
  IF p_user_id IS NULL THEN RAISE EXCEPTION 'convention_invalide: compte'; END IF;
  SELECT * INTO d FROM public.conventions_documents WHERE id = p_document_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'convention_invalide: document'; END IF;
  IF NOT d.en_vigueur THEN RAISE EXCEPTION 'convention_obsolete'; END IF;
  IF p_empreinte_vue IS DISTINCT FROM d.empreinte THEN RAISE EXCEPTION 'convention_obsolete'; END IF;
  SELECT id INTO v_id FROM public.conventions_acceptations WHERE user_id = p_user_id AND document_id = p_document_id;
  IF v_id IS NOT NULL THEN RETURN v_id; END IF;
  INSERT INTO public.conventions_acceptations (user_id, document_id, type, version, empreinte, trace, ip, user_agent)
  VALUES (p_user_id, d.id, d.type, d.version, d.empreinte, nullif(p_trace, ''), nullif(left(p_ip, 100), ''), nullif(left(p_user_agent, 400), ''))
  RETURNING id INTO v_id;
  RETURN v_id;
END $$;

REVOKE ALL ON FUNCTION public.convention_publier(text, text, text, boolean), public.conventions_pret(text), public.conventions_manquantes(uuid, text),
  public.convention_accepter(uuid, uuid, text, text, text, text), public.conventions_types_requis(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.convention_publier(text, text, text, boolean), public.conventions_pret(text), public.conventions_manquantes(uuid, text),
  public.convention_accepter(uuid, uuid, text, text, text, text), public.conventions_types_requis(text) TO service_role;
