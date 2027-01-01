-- Attaques sur coordonnees-clients-verticy.sql — base JETABLE seulement. Finit par « TOUT_OK ».
-- Lancement : psql -v ON_ERROR_STOP=1 -v migration_a=…/compta-verticy-a-donnees.sql -v migration_c=…/coordonnees-clients-verticy.sql -f coordonnees-clients-verticy.test.sql
\set ON_ERROR_STOP on
SET client_min_messages = warning;
DO $$ BEGIN CREATE ROLE anon NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE ROLE authenticated NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE ROLE service_role NOLOGIN BYPASSRLS; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
ALTER ROLE service_role BYPASSRLS;
CREATE SCHEMA IF NOT EXISTS auth;
GRANT USAGE ON SCHEMA auth, public TO anon, authenticated, service_role;
CREATE OR REPLACE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$ SELECT coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
\i :migration_a
-- fiche créée AVANT la migration (webhook Stripe) : doit survivre
INSERT INTO public.clients_verticy(id,user_id,email,nom,stripe_customer_id) VALUES ('c1000000-0000-0000-0000-000000000001','a1000000-0000-0000-0000-000000000001'::uuid,'ancien@exemple.invalid','Nom Stripe','cus_ANC1');
\i :migration_c
\i :migration_c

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

SELECT essai.ctrl((SELECT count(*) FROM public.clients_verticy WHERE stripe_customer_id='cus_ANC1')=1, 'fiche existante conservée après la migration (rejouée 2 fois)');
SELECT essai.ctrl(NOT public.coordonnees_completes('a1000000-0000-0000-0000-000000000001'), 'fiche Stripe sans statut ni SIRET = incomplète');
SELECT essai.ctrl(NOT public.coordonnees_completes('a9999999-0000-0000-0000-000000000009'), 'compte sans fiche = incomplet');

-- Enregistrement sur la fiche existante (rattachement par compte) : Stripe intact
SELECT public.coordonnees_enregistrer('a1000000-0000-0000-0000-000000000001'::uuid, 'Ancien@Exemple.invalid',
  '{"statut":"liberal","prenom":"Marie","nom_famille":"Dupont","adresse":"1 rue Fictive","code_postal":"75001","ville":"Paris","pays":"FR","telephone":"0102030405","siret":"73282932000074"}'::jsonb, 'marie@exemple.invalid');
SELECT essai.ctrl(public.coordonnees_completes('a1000000-0000-0000-0000-000000000001'), 'coordonnées complètes après enregistrement');
SELECT essai.ctrl((SELECT stripe_customer_id||nom FROM public.clients_verticy WHERE id='c1000000-0000-0000-0000-000000000001')='cus_ANC1Marie Dupont', 'cus_ conservé, nom calculé « Prénom NOM » (libéral)');
SELECT essai.ctrl((SELECT count(*) FROM public.clients_verticy)=1, 'aucun doublon de fiche');
SELECT essai.ctrl((SELECT count(*) FROM public.clients_verticy_journal WHERE client_id='c1000000-0000-0000-0000-000000000001' AND champ='siret' AND ancienne_valeur IS NULL AND nouvelle_valeur='73282932000074' AND acteur='marie@exemple.invalid')=1, 'journal : SIRET avant/après + acteur');
SELECT essai.ctrl((SELECT count(*) FROM public.clients_verticy_journal WHERE champ='nom' AND ancienne_valeur='Nom Stripe' AND nouvelle_valeur='Marie Dupont')=1, 'journal : ancien nom Stripe conservé');

-- Modification : seule la valeur changée est journalisée
SELECT public.coordonnees_enregistrer('a1000000-0000-0000-0000-000000000001'::uuid, 'ancien@exemple.invalid',
  '{"statut":"liberal","prenom":"Marie","nom_famille":"Dupont","adresse":"2 rue Fictive","code_postal":"75001","ville":"Paris","pays":"FR","telephone":"0102030405","siret":"73282932000074"}'::jsonb, 'marie@exemple.invalid');
SELECT essai.ctrl((SELECT count(*) FROM public.clients_verticy_journal WHERE champ='adresse' AND ancienne_valeur='1 rue Fictive' AND nouvelle_valeur='2 rue Fictive')=1, 'journal : une adresse modifiée = une ligne');
SELECT essai.ctrl((SELECT count(*) FROM public.clients_verticy_journal WHERE champ='ville')=1, 'journal : champ inchangé non journalisé');

-- Société + fiche non rattachée (par e-mail) + création
INSERT INTO public.clients_verticy(id,email,stripe_customer_id) VALUES ('c2000000-0000-0000-0000-000000000002','soc@exemple.invalid','cus_SOC1');
SELECT public.coordonnees_enregistrer('a2000000-0000-0000-0000-000000000002'::uuid, 'SOC@exemple.invalid',
  '{"statut":"societe","raison_sociale":"Cabinet Fictif SAS","prenom":"Paul","nom_famille":"Martin","adresse":"3 av Fictive","code_postal":"69001","ville":"Lyon","pays":"FR","telephone":"+33102030405","siret":"73282932000074","tva_intracom":"FR12345678901"}'::jsonb, 'soc@exemple.invalid');
SELECT essai.ctrl((SELECT user_id::text||nom||tva_intracom FROM public.clients_verticy WHERE id='c2000000-0000-0000-0000-000000000002')='a2000000-0000-0000-0000-000000000002Cabinet Fictif SASFR12345678901', 'fiche rattachée par e-mail, nom = raison sociale, TVA copiée');
SELECT public.coordonnees_enregistrer('a3000000-0000-0000-0000-000000000003'::uuid, 'neuf@exemple.invalid',
  '{"statut":"liberal","prenom":"Lea","nom_famille":"Petit","adresse":"4 rue Fictive","code_postal":"33000","ville":"Bordeaux","pays":"FR","telephone":"0102030405","siret":"73282932000074"}'::jsonb, 'neuf@exemple.invalid');
SELECT essai.ctrl((SELECT count(*) FROM public.clients_verticy)=3, 'compte neuf : une fiche créée');
SELECT essai.ctrl((SELECT raison_sociale IS NULL FROM public.clients_verticy WHERE email='neuf@exemple.invalid'), 'libéral : pas de raison sociale');

-- Refus
SELECT essai.refuse($q$SELECT public.coordonnees_enregistrer('a4000000-0000-0000-0000-000000000004'::uuid,'x@exemple.invalid','{"statut":"liberal","prenom":"A","nom_famille":"B","adresse":"1 rue","code_postal":"75001","ville":"P","pays":"FR","telephone":"0102030405"}'::jsonb,'x')$q$, 'SIRET absent refusé');
SELECT essai.refuse($q$SELECT public.coordonnees_enregistrer('a4000000-0000-0000-0000-000000000004'::uuid,'x@exemple.invalid','{"statut":"particulier","prenom":"A","nom_famille":"B","adresse":"1 rue","code_postal":"75001","ville":"P","pays":"FR","telephone":"0102030405","siret":"73282932000074"}'::jsonb,'x')$q$, 'statut particulier refusé');
SELECT essai.refuse($q$SELECT public.coordonnees_enregistrer('a4000000-0000-0000-0000-000000000004'::uuid,'x@exemple.invalid','{"statut":"societe","prenom":"A","nom_famille":"B","adresse":"1 rue","code_postal":"75001","ville":"P","pays":"FR","telephone":"0102030405","siret":"73282932000074"}'::jsonb,'x')$q$, 'société sans raison sociale refusée');
SELECT essai.refuse($q$SELECT public.coordonnees_enregistrer('a4000000-0000-0000-0000-000000000004'::uuid,'x@exemple.invalid','{"statut":"liberal","prenom":"A","nom_famille":"B","adresse":"1 rue","code_postal":"75001","ville":"P","pays":"FR","telephone":"0102030405","siret":"123"}'::jsonb,'x')$q$, 'SIRET mal formé refusé (contrainte de table)');
SELECT essai.ctrl((SELECT count(*) FROM public.clients_verticy WHERE email='x@exemple.invalid')=0, 'refus = aucune fiche laissée');
-- complétude : un champ vidé côté admin rend la fiche incomplète
UPDATE public.clients_verticy SET telephone='' WHERE email='neuf@exemple.invalid';
SELECT essai.ctrl(NOT public.coordonnees_completes('a3000000-0000-0000-0000-000000000003'), 'téléphone vide = incomplet');

UPDATE public.clients_verticy SET telephone='0102030405', siret=NULL WHERE email='neuf@exemple.invalid';
SELECT essai.ctrl(NOT public.coordonnees_completes('a3000000-0000-0000-0000-000000000003'), 'SIRET vide = incomplet');
UPDATE public.clients_verticy SET siret='73282932000074' WHERE email='neuf@exemple.invalid';
SELECT essai.ctrl(public.coordonnees_completes('a3000000-0000-0000-0000-000000000003'), 'fiche réparée = complète de nouveau');
UPDATE public.clients_verticy SET statut='societe', raison_sociale=NULL WHERE email='neuf@exemple.invalid';
SELECT essai.ctrl(NOT public.coordonnees_completes('a3000000-0000-0000-0000-000000000003'), 'société sans raison sociale = incomplet');
UPDATE public.clients_verticy SET statut='liberal' WHERE email='neuf@exemple.invalid';
SELECT essai.refuse($q$UPDATE public.clients_verticy SET statut='particulier' WHERE email='neuf@exemple.invalid'$q$, 'statut hors liste refusé par la table (écriture directe)');

-- Journal en insertion seule (même pour le propriétaire de la table)
SELECT essai.refuse($q$UPDATE public.clients_verticy_journal SET acteur='x'$q$, 'journal : UPDATE refusé');
SELECT essai.refuse($q$DELETE FROM public.clients_verticy_journal$q$, 'journal : DELETE refusé');
SELECT essai.refuse($q$TRUNCATE public.clients_verticy_journal$q$, 'journal : TRUNCATE refusé');

-- Droits : anonyme / praticien / admin / service_role
SELECT essai.ctrl(NOT has_function_privilege('anon','public.coordonnees_enregistrer(uuid,text,jsonb,text)','EXECUTE'), 'anon ne peut pas enregistrer');
SELECT essai.ctrl(NOT has_function_privilege('authenticated','public.coordonnees_enregistrer(uuid,text,jsonb,text)','EXECUTE'), 'praticien ne peut pas appeler la fonction directement');
SELECT essai.ctrl(NOT has_function_privilege('authenticated','public.coordonnees_completes(uuid)','EXECUTE'), 'praticien ne peut pas interroger la complétude');
SELECT essai.ctrl(has_function_privilege('service_role','public.coordonnees_enregistrer(uuid,text,jsonb,text)','EXECUTE') AND has_function_privilege('service_role','public.coordonnees_completes(uuid)','EXECUTE'), 'service_role peut appeler les deux');
SELECT essai.ctrl(NOT has_table_privilege('authenticated','public.clients_verticy_journal','INSERT') AND NOT has_table_privilege('authenticated','public.clients_verticy_journal','UPDATE') AND NOT has_table_privilege('anon','public.clients_verticy_journal','SELECT'), 'journal : aucun droit d écriture pour les clients, anon sans lecture');

SET ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"email":"praticien@exemple.invalid","app_metadata":{}}', false);
SELECT essai.ctrl((SELECT count(*) FROM public.clients_verticy_journal)=0, 'praticien ordinaire ne lit pas le journal');
SELECT essai.ctrl((SELECT count(*) FROM public.clients_verticy)=0, 'praticien ordinaire ne lit pas les fiches');
UPDATE public.clients_verticy SET nom='pirate';
SELECT set_config('request.jwt.claims', '{"email":"contact@verticy.fr","app_metadata":{}}', false);
SELECT essai.ctrl((SELECT count(*) FROM public.clients_verticy_journal)>0, 'admin lit le journal');
UPDATE public.clients_verticy SET ville='Lille' WHERE email='neuf@exemple.invalid';
RESET ROLE;
SELECT essai.ctrl((SELECT count(*) FROM public.clients_verticy WHERE nom='pirate')=0, 'praticien ordinaire ne modifie aucune fiche');
SELECT essai.ctrl((SELECT count(*) FROM public.clients_verticy_journal WHERE champ='ville' AND nouvelle_valeur='Lille' AND acteur='contact@verticy.fr')=1, 'modification par l admin journalisée avec son e-mail');

DO $$ BEGIN RAISE WARNING 'TOUT_OK'; END $$;
