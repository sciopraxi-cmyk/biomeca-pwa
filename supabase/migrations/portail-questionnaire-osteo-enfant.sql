-- Questionnaire d'anamnèse OSTÉO (idempotent). Prérequis : questionnaire A1 à E4.
-- Un 3e type de questionnaire, « osteo » (adulte seulement) : choisi quand le RDV de l'agenda est un RDV ostéopathie,
-- visible par le patient TOUT DE SUITE (visible_des vide), au lieu de J-3. Les types adulte/enfant ne changent pas.
-- À appliquer sur Supabase (SQL Editor) AVANT de se servir de l'application v401.
DO $$ DECLARE c text; BEGIN
  FOR c IN SELECT conname FROM pg_constraint WHERE conrelid = 'public.questionnaires_patient'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) LIKE '%''adulte''%' LOOP
    EXECUTE format('ALTER TABLE public.questionnaires_patient DROP CONSTRAINT %I', c);
  END LOOP;
END $$;
ALTER TABLE public.questionnaires_patient ADD CONSTRAINT questionnaires_patient_type_check CHECK (type IN ('adulte', 'enfant', 'osteo', 'osteo_enfant'));

CREATE OR REPLACE FUNCTION public.questionnaire_valider(p_type text, p_rep jsonb) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE SET search_path = public AS $$
DECLARE
  k text; v jsonb; r jsonb := '{}'; s text; i jsonb; n numeric;
  c_txt text[] := ARRAY['motif_autre_txt','chg_blessure_txt','chg_operation_txt','chg_maladie_txt','chg_examens_txt','chg_traitements_txt','allergies_txt','atcd_familiaux_txt','appareillage_txt','chaussures_gene_txt','notes_txt','sport_txt','sport_freq_txt'];
  a_txt text[] := ARRAY['metier_txt','sport_duree_txt','sport_objectif_txt','sport_chaussures_txt'];
  o_txt text[] := ARRAY['metier_txt','atcd_medicaux_txt','atcd_chirurgicaux_txt','atcd_traumatiques_txt','osteo_motif_txt','osteo_depuis_txt','osteo_declencheur_txt','osteo_traitements_essayes_txt','osteo_alertes_txt','osteo_sommeil_txt','osteo_stress_txt'];
  oe_txt text[] := ARRAY['osteo_motif_txt','osteo_depuis_txt','osteo_declencheur_txt','osteo_traitements_essayes_txt','osteo_alertes_txt','osteo_sommeil_txt','osteo_stress_txt','atcd_medicaux_txt','atcd_chirurgicaux_txt','atcd_traumatiques_txt','enf_grossesse_txt','enf_accouchement_txt','enf_naissance_txt','enf_neonat_txt','enf_allaitement_txt','enf_motricite_txt','enf_langage_txt','enf_dev_inquietude_txt','enf_suivis_txt','enf_orl_txt','enf_alimentation_txt','enf_scolarite_txt','enf_ecrans_txt','enf_cartable_txt'];
  e_txt text[] := ARRAY['atcd_medicaux_txt','atcd_chirurgicaux_txt','atcd_traumatiques_txt'];
  c_on text[] := ARRAY['premiere_fois','douleur','chg_blessure','chg_operation','appareillage'];
  c_arr text[] := ARRAY['motif','douleur_zones','douleur_quand','chg_maladie_types','chg_examens','chaussures'];
BEGIN
  IF p_type NOT IN ('adulte','enfant','osteo','osteo_enfant') OR jsonb_typeof(p_rep) IS DISTINCT FROM 'object' OR length(p_rep::text) > 12000 THEN RAISE EXCEPTION 'reponses_invalides'; END IF;
  FOR k, v IN SELECT * FROM jsonb_each(p_rep) LOOP
    CONTINUE WHEN jsonb_typeof(v) = 'null';
    IF k = ANY (c_txt) OR (p_type = 'adulte' AND k = ANY (a_txt)) OR (p_type = 'enfant' AND k = ANY (e_txt)) OR (p_type = 'osteo' AND k = ANY (o_txt)) OR (p_type = 'osteo_enfant' AND k = ANY (oe_txt)) THEN
      IF jsonb_typeof(v) <> 'string' THEN RAISE EXCEPTION 'reponses_invalides'; END IF;
      s := btrim(v #>> '{}');
      IF char_length(s) > 1000 THEN RAISE EXCEPTION 'texte_trop_long'; END IF;
      IF s <> '' THEN r := r || jsonb_build_object(k, s); END IF;
    ELSIF k = ANY (c_on) OR (p_type IN ('adulte','osteo') AND k = 'sport_pratique') OR (p_type = 'osteo' AND k = 'osteo_grossesse') OR (p_type = 'osteo_enfant' AND k = 'enf_vaccins') OR (p_type = 'enfant' AND k = 'premature') THEN
      IF v NOT IN ('"oui"'::jsonb, '"non"'::jsonb) THEN RAISE EXCEPTION 'reponses_invalides'; END IF;
      r := r || jsonb_build_object(k, v);
    ELSIF (p_type IN ('adulte','osteo') AND k = 'position' AND v IN ('"assis"'::jsonb,'"debout"'::jsonb,'"marche"'::jsonb,'"mixte"'::jsonb))
       OR (p_type = 'adulte' AND k = 'sport_niveau' AND v IN ('"loisir"'::jsonb,'"competition"'::jsonb)) THEN
      r := r || jsonb_build_object(k, v);
    ELSIF (p_type IN ('osteo','osteo_enfant') AND k = 'osteo_debut' AND v IN ('"brutal"'::jsonb,'"progressif"'::jsonb))
       OR (p_type IN ('osteo','osteo_enfant') AND k = 'osteo_evolution' AND v IN ('"mieux"'::jsonb,'"stable"'::jsonb,'"pire"'::jsonb)) THEN
      r := r || jsonb_build_object(k, v);
    ELSIF k = ANY (c_arr) OR (p_type IN ('osteo','osteo_enfant') AND k = 'osteo_alertes') THEN
      IF jsonb_typeof(v) <> 'array' OR jsonb_array_length(v) > 12 THEN RAISE EXCEPTION 'reponses_invalides'; END IF;
      FOR i IN SELECT * FROM jsonb_array_elements(v) LOOP
        IF jsonb_typeof(i) <> 'string' OR (i #>> '{}') !~ '^[a-z_]{1,40}$' THEN RAISE EXCEPTION 'reponses_invalides'; END IF;
      END LOOP;
      IF jsonb_array_length(v) > 0 THEN r := r || jsonb_build_object(k, v); END IF;
    ELSIF k IN ('eva','poids','taille') OR (p_type IN ('enfant','osteo_enfant') AND k IN ('age_marche_mois','terme_sa')) THEN
      IF jsonb_typeof(v) <> 'number' THEN RAISE EXCEPTION 'reponses_invalides'; END IF;
      n := (v #>> '{}')::numeric;
      IF NOT (CASE k WHEN 'eva' THEN n BETWEEN 0 AND 10 WHEN 'poids' THEN n BETWEEN 1 AND 400 WHEN 'taille' THEN n BETWEEN 30 AND 250
                     WHEN 'age_marche_mois' THEN n BETWEEN 0 AND 60 ELSE n BETWEEN 20 AND 45 END) THEN RAISE EXCEPTION 'valeur_hors_limites'; END IF;
      r := r || jsonb_build_object(k, v);
    ELSE
      RAISE EXCEPTION 'cle_inconnue';
    END IF;
  END LOOP;
  RETURN r;
END $$;
REVOKE ALL ON FUNCTION public.questionnaire_valider(text, jsonb) FROM PUBLIC, anon, authenticated;

-- p_type = 'osteo' : questionnaire ostéo si le patient est adulte (sinon, enfant : O5 viendra plus tard) ; visible tout de suite.
CREATE OR REPLACE FUNCTION public.questionnaire_demander(p_patient uuid, p_rdv timestamptz DEFAULT NULL, p_source text DEFAULT NULL, p_type text DEFAULT NULL) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_ddn date; v_id uuid; v_type text;
BEGIN
  PERFORM public.messagerie_praticien_ok(p_patient);
  IF p_type IS NOT NULL AND p_type <> 'osteo' THEN RAISE EXCEPTION 'type_inconnu'; END IF;
  IF p_rdv IS NOT NULL AND p_rdv < now() THEN RAISE EXCEPTION 'rdv_passe'; END IF;
  IF p_source IS NOT NULL THEN
    SELECT id INTO v_id FROM public.questionnaires_patient WHERE praticien_id = auth.uid() AND patient_id = p_patient AND source_rdv = p_source AND retire_at IS NULL;
    IF FOUND THEN RETURN v_id; END IF;
  END IF;
  SELECT ddn INTO v_ddn FROM public.patients WHERE id = p_patient;
  v_type := CASE WHEN v_ddn IS NULL OR v_ddn <= (public.portail_aujourdhui() - interval '18 years')::date THEN 'adulte' ELSE 'enfant' END;
  -- RDV d'ostéopathie : adulte -> questionnaire ostéo, mineur -> questionnaire ostéo enfant (le client envoie toujours p_type = 'osteo').
  IF p_type = 'osteo' THEN v_type := CASE WHEN v_type = 'adulte' THEN 'osteo' ELSE 'osteo_enfant' END; END IF;
  INSERT INTO public.questionnaires_patient (patient_id, praticien_id, type, rdv_at, visible_des, source_rdv)
  VALUES (p_patient, auth.uid(), v_type, p_rdv,
          CASE WHEN v_type IN ('osteo','osteo_enfant') OR p_rdv IS NULL OR p_rdv - interval '3 days' <= now() THEN NULL ELSE p_rdv - interval '3 days' END, p_source)
  RETURNING id INTO v_id;
  RETURN v_id;
EXCEPTION WHEN unique_violation THEN RAISE EXCEPTION 'questionnaire_deja_ouvert';
END $$;
REVOKE ALL ON FUNCTION public.questionnaire_demander(uuid, timestamptz, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.questionnaire_demander(uuid, timestamptz, text, text) TO authenticated;
