-- Attaques sur compta-verticy-a-donnees.sql — base JETABLE seulement. Finit par « TOUT_OK ».
-- Lancement : psql -v ON_ERROR_STOP=1 -v migration=/chemin/compta-verticy-a-donnees.sql -f compta-verticy-a-donnees.test.sql
\set ON_ERROR_STOP on
SET client_min_messages = warning;
DO $$ BEGIN CREATE ROLE anon NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE ROLE authenticated NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
CREATE SCHEMA IF NOT EXISTS auth;
GRANT USAGE ON SCHEMA auth, public TO anon, authenticated;
CREATE OR REPLACE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$ SELECT coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
\i :migration
\i :migration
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

-- Données posées par le serveur (service_role = propriétaire, hors RLS)
INSERT INTO public.clients_verticy(id,email,nom,stripe_customer_id) VALUES ('c1000000-0000-0000-0000-000000000001','pod@exemple.invalid','Cabinet Fictif','cus_TEST1');
INSERT INTO public.paiements_verticy(id,type,stripe_objet_id,client_id,montant_ttc_cents,montant_ht_cents,tva_cents,paye_le) VALUES ('d1000000-0000-0000-0000-000000000001','abonnement','in_test1','c1000000-0000-0000-0000-000000000001',6000,5000,1000,now());
INSERT INTO public.factures_verticy(id,paiement_id,client_id,montant_ttc_cents) VALUES ('f1000000-0000-0000-0000-000000000001','d1000000-0000-0000-0000-000000000001','c1000000-0000-0000-0000-000000000001',6000);
SELECT essai.refuse($q$INSERT INTO public.paiements_verticy(type,stripe_objet_id,montant_ttc_cents,montant_ht_cents,tva_cents,paye_le) VALUES ('abonnement','in_test1',6000,5000,1000,now())$q$, 'doublon Stripe refusé (idempotence)');
SELECT essai.refuse($q$INSERT INTO public.paiements_verticy(type,stripe_objet_id,montant_ttc_cents,montant_ht_cents,tva_cents,paye_le) VALUES ('abonnement','in_test2',6000,5000,999,now())$q$, 'HT + TVA doit égaler TTC');
SELECT essai.refuse($q$INSERT INTO public.paiements_verticy(type,stripe_objet_id,montant_ttc_cents,montant_ht_cents,tva_cents,paye_le) VALUES ('autre','in_test3',6000,5000,1000,now())$q$, 'type inconnu refusé');
SELECT essai.refuse($q$INSERT INTO public.paiements_verticy(type,stripe_objet_id,montant_ttc_cents,montant_ht_cents,tva_cents,paye_le) VALUES ('abonnement','in_test4',-6000,-5000,-1000,now())$q$, 'montant négatif refusé');
SELECT essai.refuse($q$INSERT INTO public.avoirs_verticy(facture_id,montant_ttc_cents,motif,cree_par) VALUES ('f1000000-0000-0000-0000-000000000001',1000,'  ','a')$q$, 'avoir sans motif refusé');
SELECT essai.refuse($q$INSERT INTO public.avoirs_verticy(facture_id,montant_ttc_cents,motif,cree_par) VALUES ('f1000000-0000-0000-0000-000000000001',0,'Litige client','a')$q$, 'avoir à 0 refusé');
SELECT essai.refuse($q$INSERT INTO public.clients_verticy(email,siret) VALUES ('x@exemple.invalid','123')$q$, 'SIRET invalide refusé');
INSERT INTO public.avoirs_verticy(facture_id,montant_ttc_cents,motif,cree_par) VALUES ('f1000000-0000-0000-0000-000000000001',1000,'Litige : service indisponible','contact@verticy.fr');

-- ANONYME
SET request.jwt.claims = '{}'; SET ROLE anon;
SELECT essai.refuse($q$SELECT * FROM public.clients_verticy$q$, 'anonyme : pas de clients');
SELECT essai.refuse($q$SELECT * FROM public.paiements_verticy$q$, 'anonyme : pas de paiements');
RESET ROLE;

-- PRATICIEN
SET request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","email":"a@exemple.invalid"}'; SET ROLE authenticated;
SELECT essai.ctrl((SELECT count(*) FROM public.clients_verticy)=0, 'praticien : ne voit aucun client');
SELECT essai.ctrl((SELECT count(*) FROM public.paiements_verticy)=0, 'praticien : ne voit aucun paiement');
SELECT essai.ctrl((SELECT count(*) FROM public.factures_verticy)=0, 'praticien : ne voit aucune facture');
SELECT essai.ctrl((SELECT count(*) FROM public.avoirs_verticy)=0, 'praticien : ne voit aucun avoir');
SELECT essai.refuse($q$INSERT INTO public.clients_verticy(email) VALUES ('pirate@exemple.invalid')$q$, 'praticien : ne crée pas de client');
SELECT essai.refuse($q$INSERT INTO public.paiements_verticy(type,stripe_objet_id,montant_ttc_cents,montant_ht_cents,tva_cents,paye_le) VALUES ('abonnement','in_x',0,0,0,now())$q$, 'praticien : n''écrit pas de paiement');
CREATE TEMP TABLE n1 AS WITH u AS (UPDATE public.clients_verticy SET nom='Piraté' RETURNING 1) SELECT count(*) AS n FROM u;
SELECT essai.ctrl((SELECT n FROM n1)=0, 'praticien : ne modifie aucun client');
RESET ROLE;

-- PATIENT (même e-mail admin impossible : le rôle patient est exclu)
SET request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000ee","email":"contact@verticy.fr","app_metadata":{"role":"patient"}}'; SET ROLE authenticated;
SELECT essai.ctrl((SELECT count(*) FROM public.clients_verticy)=0, 'compte patient (même e-mail) : aucun accès');
RESET ROLE;

-- ADMIN
SET request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000ad","email":"contact@verticy.fr"}'; SET ROLE authenticated;
SELECT essai.ctrl((SELECT count(*) FROM public.clients_verticy)=1, 'admin : lit les clients');
SELECT essai.ctrl((SELECT count(*) FROM public.paiements_verticy)=1, 'admin : lit les paiements');
SELECT essai.ctrl((SELECT count(*) FROM public.factures_verticy)=1, 'admin : lit les factures');
SELECT essai.ctrl((SELECT count(*) FROM public.avoirs_verticy)=1, 'admin : lit les avoirs');
UPDATE public.clients_verticy SET adresse='1 rue Fictive', siret='12345678901234';
SELECT essai.ctrl((SELECT adresse FROM public.clients_verticy)='1 rue Fictive', 'admin : modifie les coordonnées');
SELECT essai.ctrl((SELECT updated_at > created_at FROM public.clients_verticy), 'updated_at mis à jour');
INSERT INTO public.clients_verticy(email,nom) VALUES ('nouveau@exemple.invalid','Nouveau');
SELECT essai.ctrl((SELECT count(*) FROM public.clients_verticy)=2, 'admin : crée un client');
SELECT essai.refuse($q$UPDATE public.paiements_verticy SET montant_ttc_cents=1$q$, 'admin : ne modifie pas un paiement');
SELECT essai.refuse($q$DELETE FROM public.paiements_verticy$q$, 'admin : ne supprime pas un paiement');
SELECT essai.refuse($q$DELETE FROM public.clients_verticy$q$, 'admin : ne supprime pas un client');
SELECT essai.refuse($q$INSERT INTO public.avoirs_verticy(facture_id,montant_ttc_cents,motif,cree_par) VALUES ('f1000000-0000-0000-0000-000000000001',1,'Direct interdit','x')$q$, 'admin : pas d''avoir direct (passe par la fonction serveur)');
SELECT essai.refuse($q$DELETE FROM public.avoirs_verticy$q$, 'admin : ne supprime pas un avoir');
RESET ROLE;
SELECT 'TOUT_OK';
