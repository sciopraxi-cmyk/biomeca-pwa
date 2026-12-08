-- Renonciation au droit de réflexion (15 jours) pour les semelles orthopédiques.
-- Patient : signe la renonciation depuis son portail. Praticien : consulte l'état.
-- Prérequis : portail-documents-partages.sql, portail-devis-signature-a1-tables.sql (patients, documents_partages).
-- Idempotent : IF NOT EXISTS, DROP POLICY/TABLE/FUNCTION IF EXISTS, CREATE OR REPLACE.

CREATE TABLE IF NOT EXISTS public.renonciations_reflexion (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id uuid NOT NULL UNIQUE REFERENCES public.documents_partages(id) ON DELETE CASCADE,
  praticien_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  patient_id uuid NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
  trace text NOT NULL CHECK (trace ~ '^data:image/png;base64,[A-Za-z0-9+/=]+$' AND char_length(trace) BETWEEN 200 AND 150000),
  signe_at timestamptz NOT NULL DEFAULT now(),
  ip text NOT NULL CHECK (char_length(ip) <= 64),
  user_agent text CHECK (user_agent IS NULL OR char_length(user_agent) <= 200)
);
ALTER TABLE public.renonciations_reflexion ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.renonciations_reflexion FROM anon, authenticated;
GRANT SELECT ON public.renonciations_reflexion TO authenticated;
DROP POLICY IF EXISTS select_praticien ON public.renonciations_reflexion;
CREATE POLICY select_praticien ON public.renonciations_reflexion
  FOR SELECT TO authenticated USING (praticien_id = auth.uid());

CREATE OR REPLACE FUNCTION public.renonciations_fige() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF to_jsonb(NEW) IS DISTINCT FROM to_jsonb(OLD) THEN
    RAISE EXCEPTION 'renonciation_figee';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.renonciations_fige() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS renonciations_fige ON public.renonciations_reflexion;
CREATE TRIGGER renonciations_fige BEFORE UPDATE ON public.renonciations_reflexion
  FOR EACH ROW EXECUTE FUNCTION public.renonciations_fige();

CREATE OR REPLACE FUNCTION public.renonciations_etats_patient()
RETURNS TABLE (document_id uuid, signe_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT r.document_id, r.signe_at
    FROM public.renonciations_reflexion r
    JOIN public.documents_partages d ON d.id = r.document_id
   WHERE d.patient_id = public.portail_patient_actuel() AND d.type = 'devis' AND NOT d.retire
$$;
REVOKE ALL ON FUNCTION public.renonciations_etats_patient() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.renonciations_etats_patient() TO authenticated;

CREATE OR REPLACE FUNCTION public.renonciation_signer(p_document uuid, p_trace text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_pat uuid := public.portail_patient_actuel();
  d public.documents_partages;
  ip text;
  ua text;
BEGIN
  IF v_pat IS NULL THEN RAISE EXCEPTION 'non autorisé'; END IF;
  SELECT * INTO d FROM public.documents_partages
    WHERE id = p_document AND type = 'devis' AND NOT retire AND patient_id = v_pat;
  IF NOT FOUND THEN RAISE EXCEPTION 'devis introuvable'; END IF;
  IF (d.contenu ->> 'valide_jusqu_au')::date < public.portail_aujourdhui() THEN
    RAISE EXCEPTION 'devis expire';
  END IF;
  IF EXISTS (SELECT 1 FROM public.renonciations_reflexion WHERE document_id = p_document) THEN
    RAISE EXCEPTION 'deja_signe';
  END IF;
  IF p_trace IS NULL OR char_length(p_trace) < 200 OR char_length(p_trace) > 150000
     OR p_trace !~ '^data:image/png;base64,[A-Za-z0-9+/=]+$' THEN
    RAISE EXCEPTION 'trace invalide';
  END IF;
  BEGIN
    ip := (current_setting('request.headers', true)::json ->> 'x-forwarded-for');
  EXCEPTION WHEN OTHERS THEN ip := '0.0.0.0'; END;
  IF ip IS NULL OR ip = '' THEN ip := '0.0.0.0'; END IF;
  ip := split_part(ip, ',', 1);
  BEGIN
    ua := (current_setting('request.headers', true)::json ->> 'user-agent');
  EXCEPTION WHEN OTHERS THEN ua := NULL; END;
  INSERT INTO public.renonciations_reflexion (document_id, praticien_id, patient_id, trace, ip, user_agent)
  VALUES (p_document, d.praticien_id, v_pat, p_trace, left(ip, 64), left(ua, 200));
  RETURN jsonb_build_object('ok', true, 'signe_at', now());
END $$;
REVOKE ALL ON FUNCTION public.renonciation_signer(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.renonciation_signer(uuid, text) TO authenticated;
