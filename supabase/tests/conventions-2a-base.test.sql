-- Attaques sur conventions-2a-base.sql — base JETABLE seulement. Finit par « TOUT_OK ».
-- Lancement : psql -v ON_ERROR_STOP=1 -v migration_a=…/compta-verticy-a-donnees.sql -v migration_c=…/conventions-2a-base.sql -f conventions-2a-base.test.sql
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
CREATE OR REPLACE FUNCTION essai.refuse_msg(req text, motif text, nom text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN EXECUTE req; RAISE EXCEPTION 'ECHEC (accepté à tort) : %', nom;
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM LIKE 'ECHEC (accepté%' THEN RAISE; END IF;
    IF SQLERRM NOT LIKE '%' || motif || '%' THEN RAISE EXCEPTION 'ECHEC (mauvais motif : %) : %', SQLERRM, nom; END IF;
    RAISE WARNING 'ok (refusé, motif %) : %', motif, nom;
  END;
END $$;
GRANT EXECUTE ON FUNCTION essai.ctrl(boolean,text), essai.refuse(text,text), essai.refuse_msg(text,text,text) TO PUBLIC;

-- Rien d'exigible tant qu'aucun texte n'est publié
SELECT essai.ctrl(NOT public.conventions_pret('essai') AND NOT public.conventions_pret('abonnement'), 'aucun texte publié : parcours non prêts');
SELECT essai.ctrl(NOT public.conventions_pret('inconnu'), 'parcours inconnu : jamais prêt');
SELECT essai.ctrl((SELECT count(*) FROM public.conventions_manquantes('a1000000-0000-0000-0000-000000000001'::uuid, 'essai'))=0, 'aucun texte publié : rien à signer');

-- Publication + empreinte calculée par la base
SELECT public.convention_publier('essai', 'Convention d essai (TEXTE DE TEST)', 'Texte de test essai v1', true) AS e1 \gset
SELECT public.convention_publier('charte', 'Charte (TEXTE DE TEST)', 'Texte de test charte v1', true) AS c1 \gset
SELECT public.convention_publier('dpa', 'DPA (TEXTE DE TEST)', 'Texte de test dpa v1', true) AS d1 \gset
SELECT essai.ctrl((SELECT empreinte FROM public.conventions_documents WHERE id=:'e1')=encode(sha256(convert_to('Texte de test essai v1','UTF8')),'hex'), 'empreinte = SHA-256 du texte');
SELECT essai.ctrl(public.conventions_pret('essai') AND NOT public.conventions_pret('abonnement'), 'essai prêt, abonnement pas encore (pas de texte abonnement)');
SELECT essai.ctrl((SELECT count(*) FROM public.conventions_manquantes('a1000000-0000-0000-0000-000000000001'::uuid, 'essai'))=3, 'compte neuf : 3 documents à signer pour l essai');
SELECT essai.ctrl((SELECT count(*) FROM public.conventions_manquantes('a1000000-0000-0000-0000-000000000001'::uuid, 'abonnement'))=2, 'abonnement : charte + DPA seulement tant que le texte abonnement manque');
SELECT essai.ctrl(public.conventions_types_requis('essai')=ARRAY['essai','charte','dpa'] AND public.conventions_types_requis('abonnement')=ARRAY['abonnement','charte','dpa'], 'types exigés par parcours');

-- Fixité des textes
SELECT essai.refuse($q$UPDATE public.conventions_documents SET texte='autre' WHERE type='essai'$q$, 'texte publié non modifiable');
SELECT essai.refuse($q$UPDATE public.conventions_documents SET empreinte='x' WHERE type='essai'$q$, 'empreinte non modifiable');
SELECT essai.refuse($q$UPDATE public.conventions_documents SET est_test=false WHERE type='essai'$q$, 'un faux texte ne devient pas « vrai » par UPDATE');
SELECT essai.refuse($q$UPDATE public.conventions_documents SET version=9 WHERE type='essai'$q$, 'version non modifiable');
SELECT essai.refuse_msg($q$DELETE FROM public.conventions_documents$q$, 'non supprimable', 'texte non supprimable (motif : le trigger, pas la clé étrangère)');
-- TRUNCATE : refusé d'abord par la clé étrangère des acceptations (le trigger garde_vidage est une seconde protection, inatteignable tant que la clé existe)
SELECT essai.refuse($q$TRUNCATE public.conventions_documents$q$, 'textes non vidables');
SELECT essai.refuse($q$INSERT INTO public.conventions_documents(type,version,titre,texte) VALUES ('essai',1,'dup','x')$q$, 'même version refusée');
SELECT essai.refuse($q$INSERT INTO public.conventions_documents(type,version,titre,texte) VALUES ('cgu',1,'x','x')$q$, 'type hors liste refusé');
SELECT essai.refuse($q$INSERT INTO public.conventions_documents(type,version,titre,texte,en_vigueur) VALUES ('essai',7,'x','x',true)$q$, 'deux textes en vigueur pour un type refusé');
SELECT essai.refuse($q$SELECT public.convention_publier('essai','vide','   ',true)$q$, 'texte vide refusé');
SELECT essai.refuse($q$SELECT public.convention_publier('essai','x','y',NULL)$q$, 'est_test obligatoire (pas de faux texte par omission)');

-- Acceptation
SELECT public.convention_accepter('a1000000-0000-0000-0000-000000000001'::uuid, :'e1'::uuid, (SELECT empreinte FROM public.conventions_documents WHERE id=:'e1'), 'data:image/png;base64,AAAA', '203.0.113.9', 'Navigateur test') AS acc1 \gset
SELECT essai.ctrl((SELECT count(*) FROM public.conventions_acceptations WHERE id=:acc1 AND type='essai' AND version=1 AND ip='203.0.113.9' AND trace IS NOT NULL AND accepte_le IS NOT NULL AND empreinte=(SELECT empreinte FROM public.conventions_documents WHERE id=:'e1'))=1, 'acceptation enregistrée : version, empreinte, IP, date, tracé');
SELECT essai.ctrl((SELECT count(*) FROM public.conventions_manquantes('a1000000-0000-0000-0000-000000000001'::uuid, 'essai'))=2, 'il reste 2 documents après une acceptation');
SELECT essai.ctrl(public.convention_accepter('a1000000-0000-0000-0000-000000000001'::uuid, :'e1'::uuid, (SELECT empreinte FROM public.conventions_documents WHERE id=:'e1'), NULL, '1.1.1.1', 'autre')=:acc1 AND (SELECT count(*) FROM public.conventions_acceptations)=1, 'accepter deux fois = même ligne, ni doublon ni erreur');
SELECT essai.ctrl((SELECT ip FROM public.conventions_acceptations WHERE id=:acc1)='203.0.113.9', 'la 2e acceptation n écrase pas la preuve d origine');
SELECT essai.ctrl((SELECT count(*) FROM public.conventions_manquantes('a2000000-0000-0000-0000-000000000002'::uuid, 'essai'))=3, 'l acceptation d un compte ne vaut pas pour un autre');
SELECT essai.refuse_msg(format($q$SELECT public.convention_accepter('a2000000-0000-0000-0000-000000000002'::uuid, %L::uuid, 'deadbeef', NULL, NULL, NULL)$q$, :'c1'), 'convention_obsolete', 'empreinte différente de celle en vigueur refusée');
SELECT essai.refuse_msg(format($q$SELECT public.convention_accepter('a2000000-0000-0000-0000-000000000002'::uuid, %L::uuid, NULL, NULL, NULL, NULL)$q$, :'c1'), 'convention_obsolete', 'empreinte absente refusée');
SELECT essai.refuse_msg($q$SELECT public.convention_accepter('a2000000-0000-0000-0000-000000000002'::uuid, 'f0000000-0000-0000-0000-000000000000'::uuid, 'x', NULL, NULL, NULL)$q$, 'convention_invalide', 'document inconnu refusé');
SELECT essai.refuse_msg(format($q$SELECT public.convention_accepter(NULL, %L::uuid, 'x', NULL, NULL, NULL)$q$, :'c1'), 'convention_invalide', 'compte absent refusé');
SELECT essai.refuse(format($q$SELECT public.convention_accepter('a2000000-0000-0000-0000-000000000002'::uuid, %L::uuid, (SELECT empreinte FROM public.conventions_documents WHERE id=%L), 'pas-une-image', NULL, NULL)$q$, :'c1', :'c1'), 'tracé qui n est pas une image refusé');
SELECT essai.refuse(format($q$SELECT public.convention_accepter('a2000000-0000-0000-0000-000000000002'::uuid, %L::uuid, (SELECT empreinte FROM public.conventions_documents WHERE id=%L), 'data:image/png;base64,' || repeat('A',300000), NULL, NULL)$q$, :'c1', :'c1'), 'tracé trop gros refusé');

-- Nouvelle version = re-consentement
SELECT public.convention_publier('essai', 'Convention d essai v2 (TEXTE DE TEST)', 'Texte de test essai v2', true) AS e2 \gset
SELECT essai.ctrl((SELECT count(*) FROM public.conventions_documents WHERE type='essai' AND en_vigueur)=1 AND (SELECT version FROM public.conventions_documents WHERE id=:'e2')=2, 'v2 publiée, v1 plus en vigueur, un seul en vigueur');
SELECT essai.ctrl((SELECT count(*) FROM public.conventions_manquantes('a1000000-0000-0000-0000-000000000001'::uuid, 'essai') WHERE type='essai')=1, 'nouvelle version : le compte doit re-signer');
SELECT essai.refuse_msg(format($q$SELECT public.convention_accepter('a2000000-0000-0000-0000-000000000002'::uuid, %L::uuid, (SELECT empreinte FROM public.conventions_documents WHERE id=%L), NULL, NULL, NULL)$q$, :'e1', :'e1'), 'convention_obsolete', 'signer l ancienne version refusé');
SELECT essai.ctrl((SELECT count(*) FROM public.conventions_manquantes('a2000000-0000-0000-0000-000000000002'::uuid, 'essai'))=3 AND (SELECT count(*) FROM public.conventions_manquantes('a2000000-0000-0000-0000-000000000002'::uuid, 'essai') WHERE document_id=:'e1'::uuid)=0, 'une ancienne version n apparaît jamais dans les documents à signer');
SELECT essai.ctrl((SELECT count(*) FROM public.conventions_acceptations WHERE version=1)=1, 'la preuve de la v1 reste en base');

-- Journal en insertion seule (même pour le propriétaire)
SELECT essai.refuse($q$UPDATE public.conventions_acceptations SET ip='x'$q$, 'journal : UPDATE refusé');
SELECT essai.refuse($q$DELETE FROM public.conventions_acceptations$q$, 'journal : DELETE refusé');
SELECT essai.refuse($q$TRUNCATE public.conventions_acceptations$q$, 'journal : TRUNCATE refusé');

-- Droits
SELECT essai.ctrl(NOT has_function_privilege('anon','public.convention_accepter(uuid,uuid,text,text,text,text)','EXECUTE') AND NOT has_function_privilege('authenticated','public.convention_accepter(uuid,uuid,text,text,text,text)','EXECUTE'), 'anon et praticien ne peuvent pas accepter');
SELECT essai.ctrl(NOT has_function_privilege('authenticated','public.convention_publier(text,text,text,boolean)','EXECUTE') AND NOT has_function_privilege('anon','public.convention_publier(text,text,text,boolean)','EXECUTE'), 'anon et praticien ne peuvent pas publier');
SELECT essai.ctrl(NOT has_function_privilege('authenticated','public.conventions_manquantes(uuid,text)','EXECUTE') AND NOT has_function_privilege('authenticated','public.conventions_pret(text)','EXECUTE'), 'praticien ne peut pas interroger');
SELECT essai.ctrl(has_function_privilege('service_role','public.convention_accepter(uuid,uuid,text,text,text,text)','EXECUTE') AND has_function_privilege('service_role','public.convention_publier(text,text,text,boolean)','EXECUTE') AND has_function_privilege('service_role','public.conventions_manquantes(uuid,text)','EXECUTE') AND has_function_privilege('service_role','public.conventions_pret(text)','EXECUTE'), 'service_role peut appeler les quatre');
SELECT essai.ctrl(NOT has_table_privilege('authenticated','public.conventions_acceptations','INSERT') AND NOT has_table_privilege('authenticated','public.conventions_acceptations','UPDATE') AND NOT has_table_privilege('authenticated','public.conventions_acceptations','DELETE') AND NOT has_table_privilege('authenticated','public.conventions_documents','INSERT') AND NOT has_table_privilege('authenticated','public.conventions_documents','UPDATE') AND NOT has_table_privilege('authenticated','public.conventions_documents','DELETE') AND NOT has_table_privilege('anon','public.conventions_acceptations','SELECT') AND NOT has_table_privilege('anon','public.conventions_documents','SELECT'), 'aucun droit d écriture pour praticien, aucun droit du tout pour anon');

SET ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"email":"praticien@exemple.invalid","app_metadata":{}}', false);
SELECT essai.ctrl((SELECT count(*) FROM public.conventions_acceptations)=0 AND (SELECT count(*) FROM public.conventions_documents)=0, 'praticien ordinaire ne lit ni textes ni acceptations');
SELECT set_config('request.jwt.claims', '{"email":"x@exemple.invalid","app_metadata":{"role":"patient"}}', false);
SELECT essai.ctrl((SELECT count(*) FROM public.conventions_acceptations)=0, 'patient ne lit rien');
SELECT set_config('request.jwt.claims', '{"email":"contact@verticy.fr","app_metadata":{}}', false);
SELECT essai.ctrl((SELECT count(*) FROM public.conventions_acceptations)>0 AND (SELECT count(*) FROM public.conventions_documents)>0, 'admin lit textes et acceptations');
RESET ROLE;

DO $$ BEGIN RAISE WARNING 'TOUT_OK'; END $$;
