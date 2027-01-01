-- Attaques sur compta-verticy-f1-envoi-pennylane.sql — base JETABLE seulement. Finit par « TOUT_OK ».
-- Lancement : psql -v ON_ERROR_STOP=1 -v migration_a=…/compta-verticy-a-donnees.sql -v migration_f2=…/compta-verticy-f2-factures-stripe.sql -v migration_f1=…/compta-verticy-f1-envoi-pennylane.sql -f compta-verticy-f1-envoi.test.sql
\set ON_ERROR_STOP on
SET client_min_messages = warning;
DO $$ BEGIN CREATE ROLE anon NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE ROLE authenticated NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE ROLE service_role NOLOGIN BYPASSRLS; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
ALTER ROLE service_role BYPASSRLS;  -- comme sur Supabase, même si le rôle existait déjà dans la base jetable
CREATE SCHEMA IF NOT EXISTS auth;
GRANT USAGE ON SCHEMA auth, public TO anon, authenticated, service_role;
CREATE OR REPLACE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$ SELECT coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
\i :migration_a
\i :migration_f2
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
-- lignes posées AVANT la migration F1 : doivent devenir « ignoree »
INSERT INTO public.factures_verticy(id,montant_ttc_cents,numero,stripe_invoice_id,mode_test,statut) VALUES ('f1000000-0000-0000-0000-000000000001',100,'ANC-1','in_ANC1',true,'payee');
\i :migration_f1
\i :migration_f1
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
CREATE SCHEMA IF NOT EXISTS essai; GRANT USAGE ON SCHEMA essai TO PUBLIC;
CREATE OR REPLACE FUNCTION essai.ctrl(ok boolean, nom text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF ok IS NOT TRUE THEN RAISE EXCEPTION 'ECHEC : %', nom; END IF; RAISE WARNING 'ok : %', nom; END $$;
CREATE OR REPLACE FUNCTION essai.refuse(req text, nom text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN EXECUTE req; RAISE EXCEPTION 'ECHEC (accepté à tort) : %', nom;
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM LIKE 'ECHEC (accepté%' THEN RAISE; END IF;
    RAISE WARNING 'ok (refusé) : %', nom;
  END;
END $$;
GRANT EXECUTE ON FUNCTION essai.ctrl(boolean,text), essai.refuse(text,text) TO PUBLIC;

-- 1. migration rejouable, anciennes lignes ignorées, nouvelles lignes « a_envoyer »
SELECT essai.ctrl((SELECT pennylane_statut FROM public.factures_verticy WHERE numero='ANC-1')='ignoree', 'ancienne facture = ignoree');
INSERT INTO public.factures_verticy(id,stripe_invoice_id,montant_ttc_cents,numero,mode_test,statut,pdf_url) VALUES
 ('f1000000-0000-0000-0000-000000000002','in_N1',6000,'VRV-1',true,'payee','https://pay.stripe.com/a.pdf'),
 ('f1000000-0000-0000-0000-000000000003','in_N2',6000,'VRV-2',true,'payee','https://pay.stripe.com/b.pdf'),
 ('f1000000-0000-0000-0000-000000000004','in_N3',6000,'VRV-3',true,'payee','https://pay.stripe.com/c.pdf');
SELECT essai.ctrl((SELECT count(*) FROM public.factures_verticy WHERE pennylane_statut='a_envoyer')=3, 'nouvelles factures = a_envoyer par défaut');
SELECT essai.ctrl((SELECT pennylane_tentatives FROM public.factures_verticy WHERE numero='VRV-1')=0, 'tentatives = 0 par défaut');

-- 2. contraintes
SELECT essai.refuse($q$UPDATE public.factures_verticy SET pennylane_statut='envoyee' WHERE numero='VRV-1'$q$, 'envoyee sans identifiant Pennylane refusée');
SELECT essai.refuse($q$UPDATE public.factures_verticy SET pennylane_statut='nimporte' WHERE numero='VRV-1'$q$, 'statut inconnu refusé');
SELECT essai.refuse($q$UPDATE public.factures_verticy SET pennylane_tentatives=51 WHERE numero='VRV-1'$q$, '51 tentatives refusées');
SELECT essai.refuse($q$UPDATE public.factures_verticy SET pennylane_tentatives=-1 WHERE numero='VRV-1'$q$, 'tentatives négatives refusées');
SELECT essai.refuse($q$UPDATE public.factures_verticy SET pennylane_statut=NULL WHERE numero='VRV-1'$q$, 'statut vide refusé');
UPDATE public.factures_verticy SET pennylane_statut='envoyee', pennylane_invoice_id='5678' WHERE numero='VRV-3';
SELECT essai.ctrl((SELECT pennylane_statut FROM public.factures_verticy WHERE numero='VRV-3')='envoyee', 'envoyee avec identifiant acceptée');
SELECT essai.refuse($q$UPDATE public.factures_verticy SET pennylane_invoice_id='5678' WHERE numero='VRV-2'$q$, 'même identifiant Pennylane pour 2 factures refusé');

-- 3. réservation : atomique, 1 seule prise par facture, bornée, respecte la date de reprise
SET ROLE service_role;
CREATE TEMP TABLE pris1 AS SELECT * FROM public.pennylane_reserver(10, NULL);
SELECT essai.ctrl((SELECT count(*) FROM pris1)=2, 'réserve exactement les 2 factures à envoyer (pas l''ignorée, pas l''envoyée)');
CREATE TEMP TABLE pris2 AS SELECT * FROM public.pennylane_reserver(10, NULL);
SELECT essai.ctrl((SELECT count(*) FROM pris2)=0, 'deuxième appel immédiat : rien (déjà verrouillées)');
RESET ROLE;
UPDATE public.factures_verticy SET pennylane_verrou_jusqua = now() - interval '1 minute' WHERE numero='VRV-1';
SET ROLE service_role;
SELECT essai.ctrl((SELECT count(*) FROM public.pennylane_reserver(10, NULL))=1, 'verrou expiré : la facture redevient réservable (plantage d''une exécution)');
RESET ROLE;
UPDATE public.factures_verticy SET pennylane_verrou_jusqua = NULL, pennylane_statut='en_erreur', pennylane_prochaine_tentative = now() + interval '1 hour' WHERE numero IN ('VRV-1','VRV-2');
SET ROLE service_role;
SELECT essai.ctrl((SELECT count(*) FROM public.pennylane_reserver(10, NULL))=0, 'reprise pas avant la date prévue');
SELECT essai.ctrl((SELECT count(*) FROM public.pennylane_reserver(10, 'f1000000-0000-0000-0000-000000000002'))=1, '« Renvoyer » (id donné) ignore la date de reprise');
SELECT essai.ctrl((SELECT count(*) FROM public.pennylane_reserver(10, 'f1000000-0000-0000-0000-000000000004'))=0, 'id donné mais déjà envoyée : jamais réservée');
SELECT essai.ctrl((SELECT count(*) FROM public.pennylane_reserver(10, 'f1000000-0000-0000-0000-000000000001'))=0, 'id donné mais ignoree : jamais réservée sans remise en file');
RESET ROLE;
-- borne du lot
INSERT INTO public.factures_verticy(stripe_invoice_id,montant_ttc_cents,numero,mode_test,statut) SELECT 'in_L'||g, 100, 'L-'||g, true, 'payee' FROM generate_series(1,60) g;
SET ROLE service_role;
SELECT essai.ctrl((SELECT count(*) FROM public.pennylane_reserver(1000, NULL))=50, 'lot borné à 50 même si on en demande 1000');
RESET ROLE;

-- 4. droits : ni anon ni utilisateur connecté n'appellent la réservation ni n'écrivent
SET ROLE authenticated;
SELECT essai.refuse($q$SELECT * FROM public.pennylane_reserver(10, NULL)$q$, 'utilisateur connecté ne peut pas réserver');
SELECT essai.refuse($q$UPDATE public.factures_verticy SET pennylane_statut='envoyee'$q$, 'utilisateur connecté ne peut pas modifier une facture');
SELECT essai.refuse($q$INSERT INTO public.envois_pennylane_verticy(facture_id,resultat,declencheur) VALUES ('f1000000-0000-0000-0000-000000000002','ok','manuel')$q$, 'utilisateur connecté ne peut pas écrire le journal');
RESET ROLE;
SET ROLE anon;
SELECT essai.refuse($q$SELECT * FROM public.pennylane_reserver(10, NULL)$q$, 'anon ne peut pas réserver');
SELECT essai.refuse($q$SELECT * FROM public.envois_pennylane_verticy$q$, 'anon ne lit pas le journal');
RESET ROLE;

SELECT essai.ctrl(NOT has_function_privilege('authenticated', 'public.pennylane_reserver(integer,uuid)', 'EXECUTE'), 'droit EXECUTE retiré à authenticated');
SELECT essai.ctrl(NOT has_function_privilege('anon', 'public.pennylane_reserver(integer,uuid)', 'EXECUTE'), 'droit EXECUTE retiré à anon');
SELECT essai.ctrl(has_function_privilege('service_role', 'public.pennylane_reserver(integer,uuid)', 'EXECUTE'), 'droit EXECUTE donné à service_role');
SELECT essai.ctrl(NOT has_table_privilege('authenticated', 'public.envois_pennylane_verticy', 'INSERT') AND NOT has_table_privilege('authenticated', 'public.envois_pennylane_verticy', 'UPDATE') AND NOT has_table_privilege('authenticated', 'public.envois_pennylane_verticy', 'DELETE'), 'journal : aucun droit d''écriture pour authenticated');
SELECT essai.ctrl(NOT has_table_privilege('anon', 'public.envois_pennylane_verticy', 'SELECT'), 'journal : aucun droit pour anon');

-- 5. journal : lecture admin seul ; valeurs contrôlées
INSERT INTO public.envois_pennylane_verticy(facture_id,resultat,declencheur,detail) VALUES ('f1000000-0000-0000-0000-000000000002','erreur','webhook','Pennylane 422');
SELECT essai.refuse($q$INSERT INTO public.envois_pennylane_verticy(facture_id,resultat,declencheur) VALUES ('f1000000-0000-0000-0000-000000000002','peut-etre','manuel')$q$, 'résultat inconnu refusé');
SELECT essai.refuse($q$INSERT INTO public.envois_pennylane_verticy(facture_id,resultat,declencheur) VALUES ('f1000000-0000-0000-0000-000000000002','ok','robot')$q$, 'déclencheur inconnu refusé');
SELECT essai.refuse($q$INSERT INTO public.envois_pennylane_verticy(facture_id,resultat,declencheur,detail) VALUES ('f1000000-0000-0000-0000-000000000002','ok','manuel', repeat('x',301))$q$, 'détail > 300 caractères refusé');
SELECT essai.refuse($q$INSERT INTO public.envois_pennylane_verticy(facture_id,resultat,declencheur) VALUES (gen_random_uuid(),'ok','manuel')$q$, 'journal d''une facture inexistante refusé');
SET ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"email":"autre@exemple.invalid"}', false);
SELECT essai.ctrl((SELECT count(*) FROM public.envois_pennylane_verticy)=0, 'un autre utilisateur ne voit aucune ligne du journal');
SELECT set_config('request.jwt.claims', '{"email":"contact@verticy.fr"}', false);
SELECT essai.ctrl((SELECT count(*) FROM public.envois_pennylane_verticy)=1, 'l''administrateur lit le journal');
RESET ROLE;
SELECT 'TOUT_OK';
