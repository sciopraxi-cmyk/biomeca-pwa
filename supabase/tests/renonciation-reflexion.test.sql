-- Attaques sur la RENONCIATION AU DROIT DE RÉFLEXION (renonciation-reflexion.sql) — base JETABLE. Lancer : EXTRA=renonciation-reflexion TEST=<ce fichier> lancer_sql_signature.sh.
-- Patients fictifs : a1 mineur (code), a2 adulte, b1 autre praticien. Finit par « TOUT_OK ».
\set ON_ERROR_STOP on
SET client_min_messages = warning;
CREATE SCHEMA IF NOT EXISTS essai; GRANT USAGE ON SCHEMA essai TO PUBLIC;
CREATE OR REPLACE FUNCTION essai.ctrl(ok boolean, nom text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF ok IS NOT TRUE THEN RAISE EXCEPTION 'ECHEC : %', nom; END IF; RAISE WARNING 'ok : %', nom; END $$;
CREATE OR REPLACE FUNCTION essai.refuse_msg(req text, msg text, nom text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN EXECUTE req; RAISE EXCEPTION 'ECHEC (accepté à tort) : %', nom;
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM LIKE 'ECHEC (accepté%' THEN RAISE; END IF;
    IF msg <> '*' AND SQLERRM <> msg THEN RAISE EXCEPTION 'ECHEC (message « % » au lieu de « % ») : %', SQLERRM, msg, nom; END IF;
    RAISE WARNING 'ok (refusé « % ») : %', SQLERRM, nom;
  END;
END $$;
DROP TABLE IF EXISTS essai.mem; CREATE TABLE essai.mem(k text PRIMARY KEY, v text); GRANT ALL ON essai.mem TO PUBLIC;
DELETE FROM auth.users;
INSERT INTO auth.users(id,email) VALUES
 ('00000000-0000-0000-0000-00000000000a','a@exemple.invalid'),('00000000-0000-0000-0000-00000000000b','b@exemple.invalid'),
 ('00000000-0000-0000-0000-0000000000a1','pa@exemple.invalid'),('00000000-0000-0000-0000-0000000000a2','pa2@exemple.invalid'),('00000000-0000-0000-0000-0000000000b1','pb@exemple.invalid');
INSERT INTO public.patients(id,user_id,nom,prenom,ddn) VALUES
 ('10000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-00000000000a','Fictif','Alice', (current_date - interval '10 years')::date),
 ('10000000-0000-0000-0000-0000000000a2','00000000-0000-0000-0000-00000000000a','Fictif','Adulte','1990-01-01'),
 ('10000000-0000-0000-0000-0000000000b1','00000000-0000-0000-0000-00000000000b','Fictif','Bruno','1980-01-02');
INSERT INTO public.patient_comptes(praticien_id,patient_id,auth_user_id,identifiant,statut) VALUES
 ('00000000-0000-0000-0000-00000000000a','10000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-0000000000a1','AAAA-AAAA','actif'),
 ('00000000-0000-0000-0000-00000000000a','10000000-0000-0000-0000-0000000000a2','00000000-0000-0000-0000-0000000000a2','CCCC-CCCC','actif'),
 ('00000000-0000-0000-0000-00000000000b','10000000-0000-0000-0000-0000000000b1','00000000-0000-0000-0000-0000000000b1','BBBB-BBBB','actif');
-- Copies figées de devis : e1/e2 mineur valides, e3 mineur EXPIRÉ, e4 mineur RETIRÉ, e5/e7/e8 adulte, e6 patient de l'autre praticien.
INSERT INTO public.documents_partages(id,praticien_id,patient_id,type,source_ref,titre,fichier_chemin,contenu,retire)
SELECT ('50000000-0000-0000-0000-0000000000e' || n)::uuid, ('00000000-0000-0000-0000-00000000000' || CASE WHEN n = 6 THEN 'b' ELSE 'a' END)::uuid,
       ('10000000-0000-0000-0000-0000000000' || CASE WHEN n IN (5,7,8) THEN 'a2' WHEN n = 6 THEN 'b1' ELSE 'a1' END)::uuid,
       'devis', 's' || n, 'Devis D-' || n, 'x/f' || n || '.html',
       jsonb_build_object('numero', 'D-' || n, 'valide_jusqu_au', CASE WHEN n = 3 THEN current_date - 1 ELSE current_date + 30 END, 'total_cents', 4000), n = 4
  FROM generate_series(1, 8) n;
SELECT set_config('t.trace', 'data:image/png;base64,' || repeat('iVBORw0KGgo', 30), false);
\set PA '''{"sub":"00000000-0000-0000-0000-0000000000a1","app_metadata":{"role":"patient"}}'''
\set PA2 '''{"sub":"00000000-0000-0000-0000-0000000000a2","app_metadata":{"role":"patient"}}'''
\set PB '''{"sub":"00000000-0000-0000-0000-0000000000b1","app_metadata":{"role":"patient"}}'''
\set PRA '''{"sub":"00000000-0000-0000-0000-00000000000a"}'''
\set PRB '''{"sub":"00000000-0000-0000-0000-00000000000b"}'''
\set E1 50000000-0000-0000-0000-0000000000e1
\set E2 50000000-0000-0000-0000-0000000000e2
\set E3 50000000-0000-0000-0000-0000000000e3
\set E4 50000000-0000-0000-0000-0000000000e4
\set E5 50000000-0000-0000-0000-0000000000e5
\set E6 50000000-0000-0000-0000-0000000000e6
\set E7 50000000-0000-0000-0000-0000000000e7
\set E8 50000000-0000-0000-0000-0000000000e8


-- ═══ Aucun droit direct ═══
SET request.jwt.claims = :PA; SET ROLE authenticated;
SELECT essai.ctrl((SELECT count(*) FROM public.renonciations_reflexion) = 0, 'patient : ne lit pas la table directement');
SELECT essai.refuse_msg($q$INSERT INTO public.renonciations_reflexion(document_id,praticien_id,patient_id,trace,ip) VALUES ('50000000-0000-0000-0000-0000000000e1','00000000-0000-0000-0000-00000000000a','10000000-0000-0000-0000-0000000000a1',current_setting('t.trace'),'1.1.1.1')$q$, '*', 'patient : pas d''insertion directe');
RESET ROLE;
SET request.jwt.claims = :PRA; SET ROLE authenticated;
SELECT essai.refuse_msg($q$INSERT INTO public.renonciations_reflexion(document_id,praticien_id,patient_id,trace,ip) VALUES ('50000000-0000-0000-0000-0000000000e1','00000000-0000-0000-0000-00000000000a','10000000-0000-0000-0000-0000000000a1',current_setting('t.trace'),'1.1.1.1')$q$, '*', 'praticien : ne fabrique pas de renonciation');
SELECT essai.refuse_msg($q$SELECT public.renonciation_signer('50000000-0000-0000-0000-0000000000e5', current_setting('t.trace'))$q$, 'non autorisé', 'praticien : ne signe pas à la place du patient');
RESET ROLE;
-- anon : aucune fonction
SET ROLE anon;
SELECT essai.refuse_msg($q$SELECT public.renonciation_signer('50000000-0000-0000-0000-0000000000e5', current_setting('t.trace'))$q$, '*', 'anon : pas de signature');
SELECT essai.refuse_msg($q$SELECT * FROM public.renonciations_etats_patient()$q$, '*', 'anon : pas d''états');
RESET ROLE;

-- ═══ Refus de la fonction de signature ═══
SET request.jwt.claims = :PA2; SET ROLE authenticated;
SELECT essai.refuse_msg($q$SELECT public.renonciation_signer('50000000-0000-0000-0000-0000000000e1', current_setting('t.trace'))$q$, 'devis introuvable', 'patient : devis d''un autre patient');
SELECT essai.refuse_msg($q$SELECT public.renonciation_signer('50000000-0000-0000-0000-0000000000e6', current_setting('t.trace'))$q$, 'devis introuvable', 'patient : devis de l''autre praticien');
SELECT essai.refuse_msg($q$SELECT public.renonciation_signer('50000000-0000-0000-0000-0000000000e4', current_setting('t.trace'))$q$, 'devis introuvable', 'devis retiré');
SELECT essai.refuse_msg($q$SELECT public.renonciation_signer('50000000-0000-0000-0000-0000000000e5', 'pas une image')$q$, 'trace invalide', 'tracé non PNG');
SELECT essai.refuse_msg($q$SELECT public.renonciation_signer('50000000-0000-0000-0000-0000000000e5', 'data:image/png;base64,AAAA')$q$, 'trace invalide', 'tracé trop court');
SELECT essai.refuse_msg($q$SELECT public.renonciation_signer('50000000-0000-0000-0000-0000000000e5', 'data:image/png;base64,' || repeat('A', 150001))$q$, 'trace invalide', 'tracé trop gros');
SELECT essai.refuse_msg($q$SELECT public.renonciation_signer('50000000-0000-0000-0000-0000000000e5', NULL)$q$, 'trace invalide', 'tracé nul');
SELECT essai.ctrl((SELECT count(*) FROM public.renonciations_etats_patient()) = 0, 'aucune ligne créée par les refus');
RESET ROLE;
SET request.jwt.claims = :PA; SET ROLE authenticated;
SELECT essai.refuse_msg($q$SELECT public.renonciation_signer('50000000-0000-0000-0000-0000000000e3', current_setting('t.trace'))$q$, 'devis expire', 'devis expiré');
RESET ROLE;

-- ═══ Signature valide ═══
SET request.jwt.claims = :PA2; SET ROLE authenticated;
SELECT essai.ctrl((SELECT (public.renonciation_signer('50000000-0000-0000-0000-0000000000e5', current_setting('t.trace')))->>'ok' = 'true'), 'patient adulte : signe la renonciation de son devis');
SELECT essai.refuse_msg($q$SELECT public.renonciation_signer('50000000-0000-0000-0000-0000000000e5', current_setting('t.trace'))$q$, 'deja_signe', 'une seule renonciation par devis');
SELECT essai.ctrl((SELECT count(*) FROM public.renonciations_etats_patient()) = 1, 'le patient voit son état');
SELECT essai.ctrl((SELECT document_id::text FROM public.renonciations_etats_patient()) = '50000000-0000-0000-0000-0000000000e5', 'état = bon document');
RESET ROLE;
SET request.jwt.claims = :PA; SET ROLE authenticated;
SELECT essai.ctrl((SELECT count(*) FROM public.renonciations_etats_patient()) = 0, 'un autre patient ne voit pas cet état');
RESET ROLE;

-- ═══ Lecture praticien, preuve figée ═══
SET request.jwt.claims = :PRA; SET ROLE authenticated;
SELECT essai.ctrl((SELECT count(*) FROM public.renonciations_reflexion) = 1, 'praticien propriétaire : lit la preuve');
SELECT essai.ctrl((SELECT ip FROM public.renonciations_reflexion) = '0.0.0.0', 'IP posée par le serveur (jamais par le client)');
SELECT essai.refuse_msg($q$UPDATE public.renonciations_reflexion SET ip = '9.9.9.9'$q$, '*', 'praticien : pas de modification (droit retiré)');
SELECT essai.refuse_msg($q$DELETE FROM public.renonciations_reflexion$q$, '*', 'praticien : pas de suppression');
RESET ROLE;
SET request.jwt.claims = :PRB; SET ROLE authenticated;
SELECT essai.ctrl((SELECT count(*) FROM public.renonciations_reflexion) = 0, 'autre praticien : ne voit rien');
RESET ROLE;
-- même le propriétaire de la base ne peut pas modifier la ligne (trigger)
SELECT essai.refuse_msg($q$UPDATE public.renonciations_reflexion SET signe_at = now() - interval '30 days'$q$, 'renonciation_figee', 'trigger : ligne figée');
-- la renonciation disparaît avec son devis (cascade), sans erreur
DELETE FROM public.documents_partages WHERE id = '50000000-0000-0000-0000-0000000000e5';
SELECT essai.ctrl((SELECT count(*) FROM public.renonciations_reflexion) = 0, 'cascade : suppression du document');
SELECT 'TOUT_OK';
