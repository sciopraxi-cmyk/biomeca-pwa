-- Attaques sur compta-verticy-f2-factures-stripe.sql — base JETABLE seulement. Finit par « TOUT_OK ».
-- Lancement : psql -v ON_ERROR_STOP=1 -v migration_a=…/compta-verticy-a-donnees.sql -v migration_f2=…/compta-verticy-f2-factures-stripe.sql -f compta-verticy-f2-factures.test.sql
\set ON_ERROR_STOP on
SET client_min_messages = warning;
DO $$ BEGIN CREATE ROLE anon NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE ROLE authenticated NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
CREATE SCHEMA IF NOT EXISTS auth;
GRANT USAGE ON SCHEMA auth, public TO anon, authenticated;
CREATE OR REPLACE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$ SELECT coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
\i :migration_a
-- ligne posée AVANT la migration F2 : doit survivre
INSERT INTO public.factures_verticy(id,montant_ttc_cents,numero) VALUES ('f1000000-0000-0000-0000-000000000009',100,'ANC-1');
\i :migration_f2
\i :migration_f2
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

SELECT essai.ctrl((SELECT count(*) FROM public.factures_verticy WHERE numero='ANC-1' AND mode_test)=1, 'ligne existante conservée (mode_test vrai par défaut)');
INSERT INTO public.factures_verticy(stripe_invoice_id,montant_ttc_cents,numero,mode_test,statut,pdf_url,hosted_url) VALUES ('in_F2A',6000,'VRV-0001',true,'payee','https://pay.stripe.com/x.pdf','https://invoice.stripe.com/i/x');
SELECT essai.refuse($q$INSERT INTO public.factures_verticy(stripe_invoice_id,montant_ttc_cents) VALUES ('in_F2A',1)$q$, 'même facture Stripe deux fois refusée (idempotence)');
SELECT essai.refuse($q$INSERT INTO public.factures_verticy(stripe_invoice_id,montant_ttc_cents,numero,mode_test) VALUES ('in_F2B',1,'VRV-0001',true)$q$, 'même numéro, même mode refusé');
INSERT INTO public.factures_verticy(stripe_invoice_id,montant_ttc_cents,numero,mode_test) VALUES ('in_F2C',1,'VRV-0001',false);
SELECT essai.ctrl(true, 'même numéro en mode réel accepté (test ne bloque pas le réel)');
INSERT INTO public.factures_verticy(stripe_invoice_id,montant_ttc_cents) VALUES ('in_F2D',1),('in_F2E',1);
SELECT essai.ctrl(true, 'factures sans numéro ni PDF acceptées (C1)');
SELECT essai.refuse($q$INSERT INTO public.factures_verticy(stripe_invoice_id,montant_ttc_cents,hosted_url) VALUES ('in_F2F',1,'javascript:alert(1)')$q$, 'lien non https refusé (page Stripe)');
SELECT essai.refuse($q$INSERT INTO public.factures_verticy(stripe_invoice_id,montant_ttc_cents,pdf_url) VALUES ('in_F2G',1,'http://exemple.invalid/x.pdf')$q$, 'lien non https refusé (PDF)');
SELECT essai.refuse($q$INSERT INTO public.factures_verticy(stripe_invoice_id,montant_ttc_cents) VALUES ('pas-un-id',1)$q$, 'identifiant Stripe mal formé refusé');

-- ANONYME / PRATICIEN / ADMIN / PATIENT
SET request.jwt.claims = '{}'; SET ROLE anon;
SELECT essai.refuse($q$SELECT * FROM public.factures_verticy$q$, 'anonyme : pas de factures');
RESET ROLE;
SET request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","email":"a@exemple.invalid"}'; SET ROLE authenticated;
SELECT essai.ctrl((SELECT count(*) FROM public.factures_verticy)=0, 'praticien : ne voit aucune facture');
SELECT essai.refuse($q$INSERT INTO public.factures_verticy(stripe_invoice_id,montant_ttc_cents) VALUES ('in_PIRATE',1)$q$, 'praticien : n''écrit pas de facture');
SELECT essai.refuse($q$UPDATE public.factures_verticy SET hosted_url='https://pirate.invalid'$q$, 'praticien : ne modifie pas de facture');
RESET ROLE;
SET request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000ad","email":"contact@verticy.fr"}'; SET ROLE authenticated;
SELECT essai.ctrl((SELECT count(*) FROM public.factures_verticy)=5, 'admin : lit les 5 factures');
SELECT essai.refuse($q$INSERT INTO public.factures_verticy(stripe_invoice_id,montant_ttc_cents) VALUES ('in_ADM',1)$q$, 'admin : n''écrit pas de facture à la main');
SELECT essai.refuse($q$DELETE FROM public.factures_verticy$q$, 'admin : ne supprime aucune facture');
RESET ROLE;
SET request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000ee","email":"contact@verticy.fr","app_metadata":{"role":"patient"}}'; SET ROLE authenticated;
SELECT essai.ctrl((SELECT count(*) FROM public.factures_verticy)=0, 'compte patient (même e-mail) : aucune facture');
RESET ROLE;
SELECT 'TOUT_OK';
