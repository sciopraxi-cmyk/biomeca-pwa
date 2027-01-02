# Sabotages de conventions-2a-base.sql : lancer depuis la racine du dépôt (python3 supabase/tests/sabotages-conventions-2a.py). Deux « NON DÉTECTÉ » attendus = doubles protections (clé étrangère + trigger de vidage ; NOT NULL + contrôle est_test), détectées ensemble.
import subprocess,sys,os
M='supabase/migrations/conventions-2a-base.sql'
src=open(M).read()
S=[
("empreinte vue non comparée","IF p_empreinte_vue IS DISTINCT FROM d.empreinte THEN RAISE EXCEPTION 'convention_obsolete'; END IF;",""),
("en_vigueur non vérifié","IF NOT d.en_vigueur THEN RAISE EXCEPTION 'convention_obsolete'; END IF;",""),
("texte modifiable","OR NEW.texte IS DISTINCT FROM OLD.texte",""),
("empreinte modifiable","OR NEW.empreinte IS DISTINCT FROM OLD.empreinte",""),
("est_test modifiable","OR NEW.est_test IS DISTINCT FROM OLD.est_test",""),
("version modifiable","OR NEW.version IS DISTINCT FROM OLD.version",""),
("suppression doc permise","BEFORE INSERT OR UPDATE OR DELETE ON public.conventions_documents","BEFORE INSERT OR UPDATE ON public.conventions_documents"),
("vidage doc permis","CREATE TRIGGER garde_vidage BEFORE TRUNCATE ON public.conventions_documents FOR EACH STATEMENT EXECUTE FUNCTION public.conventions_documents_garde();",""),
("index un seul en vigueur supprimé","CREATE UNIQUE INDEX IF NOT EXISTS conventions_documents_un_en_vigueur ON public.conventions_documents (type) WHERE en_vigueur;",""),
("ancienne version reste en vigueur","UPDATE public.conventions_documents SET en_vigueur = false WHERE type = p_type AND en_vigueur;",""),
("empreinte non calculée","NEW.empreinte := encode(sha256(convert_to(NEW.texte, 'UTF8')), 'hex');","NEW.empreinte := 'x';"),
("UPDATE journal permis","BEFORE UPDATE OR DELETE ON public.conventions_acceptations","BEFORE DELETE ON public.conventions_acceptations"),
("DELETE journal permis","BEFORE UPDATE OR DELETE ON public.conventions_acceptations","BEFORE UPDATE ON public.conventions_acceptations"),
("vidage journal permis","CREATE TRIGGER fige_vidage BEFORE TRUNCATE ON public.conventions_acceptations FOR EACH STATEMENT EXECUTE FUNCTION public.conventions_acceptations_fige();",""),
("idempotence retirée","IF v_id IS NOT NULL THEN RETURN v_id; END IF;",""),
("tracé: type d'image","trace LIKE 'data:image/png;base64,%'","true"),
("tracé: taille","char_length(trace) <= 300000 AND ",""),
("droits fonctions (PUBLIC non retiré)","FROM PUBLIC, anon, authenticated;\nGRANT EXECUTE ON FUNCTION public.convention_publier","FROM anon;\nGRANT EXECUTE ON FUNCTION public.convention_publier"),
("service_role sans droit","GRANT EXECUTE ON FUNCTION public.convention_publier(text, text, text, boolean), public.conventions_pret(text), public.conventions_manquantes(uuid, text),\n  public.convention_accepter(uuid, uuid, text, text, text, text), public.conventions_types_requis(text) TO service_role;",""),
("praticien écrit les acceptations","GRANT SELECT ON public.conventions_documents, public.conventions_acceptations TO authenticated;","GRANT SELECT, INSERT ON public.conventions_documents, public.conventions_acceptations TO authenticated;"),
("lecture ouverte (acceptations)","CREATE POLICY admin_lit ON public.conventions_acceptations FOR SELECT TO authenticated USING (public.est_admin_verticy());","CREATE POLICY admin_lit ON public.conventions_acceptations FOR SELECT TO authenticated USING (true);"),
("lecture ouverte (textes)","CREATE POLICY admin_lit ON public.conventions_documents FOR SELECT TO authenticated USING (public.est_admin_verticy());","CREATE POLICY admin_lit ON public.conventions_documents FOR SELECT TO authenticated USING (true);"),
("admin sans lecture (acceptations)","CREATE POLICY admin_lit ON public.conventions_acceptations FOR SELECT TO authenticated USING (public.est_admin_verticy());","CREATE POLICY admin_lit ON public.conventions_acceptations FOR SELECT TO authenticated USING (false);"),
("manquantes sans filtre en vigueur","WHERE d.en_vigueur AND d.type = ANY (public.conventions_types_requis(p_parcours))\n    AND NOT EXISTS","WHERE d.type = ANY (public.conventions_types_requis(p_parcours))\n    AND NOT EXISTS"),
("manquantes sans filtre de type","d.en_vigueur AND d.type = ANY (public.conventions_types_requis(p_parcours))\n    AND NOT EXISTS","d.en_vigueur\n    AND NOT EXISTS"),
("manquantes ignore le compte","WHERE a.user_id = p_user_id AND a.document_id = d.id)","WHERE a.document_id = d.id)"),
("pret trop permissif","= cardinality(public.conventions_types_requis(p_parcours)) $$;",">= 1 $$;"),
("types requis essai sans DPA","WHEN 'essai' THEN ARRAY['essai', 'charte', 'dpa']","WHEN 'essai' THEN ARRAY['essai', 'charte']"),
("types requis abonnement modifié","WHEN 'abonnement' THEN ARRAY['abonnement', 'charte', 'dpa']","WHEN 'abonnement' THEN ARRAY['essai', 'charte', 'dpa']"),
("est_test non exigé (CHECK seul)","IF p_est_test IS NULL THEN RAISE EXCEPTION 'convention_invalide: est_test'; END IF;",""),
("est_test : NOT NULL ET contrôle retirés ensemble","IF p_est_test IS NULL THEN RAISE EXCEPTION 'convention_invalide: est_test'; END IF;","",),
("compte non contrôlé","IF p_user_id IS NULL THEN RAISE EXCEPTION 'convention_invalide: compte'; END IF;",""),
("document inconnu accepté","IF NOT FOUND THEN RAISE EXCEPTION 'convention_invalide: document'; END IF;",""),
("texte vide permis","CHECK (char_length(btrim(texte)) > 0)",""),
("type hors liste permis","CHECK (type IN ('essai', 'abonnement', 'dpa', 'charte'))",""),
("unicité (user,doc) retirée","  UNIQUE (user_id, document_id));",");"),
]
res=[]
for n,a,b in S:
    if src.count(a)<1: res.append((n,'CIBLE ABSENTE'));continue
    s2=src.replace(a,b)
    if n.startswith('est_test : NOT NULL'): s2=s2.replace('est_test boolean NOT NULL DEFAULT true','est_test boolean DEFAULT true')
    open('/tmp/sab.sql','w').write(s2)
    r=subprocess.run(['bash','supabase/tests/lancer-conventions-2a.sh','/tmp/sab.sql'],capture_output=True,text=True).stdout
    res.append((n,'DÉTECTÉ' if 'TOUT_OK' not in r else 'NON DÉTECTÉ'))
for n,x in res: print(x,'|',n)
