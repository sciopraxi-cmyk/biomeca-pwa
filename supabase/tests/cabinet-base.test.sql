-- Attaques sur le CABINET DE GROUPE (cabinet-base.sql) — base JETABLE. Lancer : supabase/tests/lancer_cabinet.sh. Finit par « TOUT_OK ».
-- Comptes fictifs : s = SCM (propriétaire), t1/t2 titulaires, c1 collaborateur, r1/r2 remplaçants, o = titulaire seul, x = étranger, y = solo.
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
    IF msg <> '*' AND SQLERRM NOT LIKE msg THEN RAISE EXCEPTION 'ECHEC (message « % » au lieu de « % ») : %', SQLERRM, msg, nom; END IF;
    RAISE WARNING 'ok (refusé « % ») : %', SQLERRM, nom;
  END;
END $$;
INSERT INTO auth.users(id,email) VALUES
 ('00000000-0000-0000-0000-0000000000a0','SCM@exemple.invalid'),
 ('00000000-0000-0000-0000-0000000000a1','t1@exemple.invalid'),
 ('00000000-0000-0000-0000-0000000000a2','t2@exemple.invalid'),
 ('00000000-0000-0000-0000-0000000000a3','c1@exemple.invalid'),
 ('00000000-0000-0000-0000-0000000000a4','r1@exemple.invalid'),
 ('00000000-0000-0000-0000-0000000000a5','r2@exemple.invalid'),
 ('00000000-0000-0000-0000-0000000000b0','o@exemple.invalid'),
 ('00000000-0000-0000-0000-0000000000c0','x@exemple.invalid'),
 ('00000000-0000-0000-0000-0000000000d0','y@exemple.invalid');
\set S '\'{"sub":"00000000-0000-0000-0000-0000000000a0"}\''
\set T1 '\'{"sub":"00000000-0000-0000-0000-0000000000a1"}\''
\set T2 '\'{"sub":"00000000-0000-0000-0000-0000000000a2"}\''
\set C1 '\'{"sub":"00000000-0000-0000-0000-0000000000a3"}\''
\set R1 '\'{"sub":"00000000-0000-0000-0000-0000000000a4"}\''
\set O '\'{"sub":"00000000-0000-0000-0000-0000000000b0"}\''
\set X '\'{"sub":"00000000-0000-0000-0000-0000000000c0"}\''
\set Y '\'{"sub":"00000000-0000-0000-0000-0000000000d0"}\''

-- ═══ Création (service_role seulement) ═══
SELECT essai.refuse_msg($q$SET ROLE authenticated; SELECT public.cabinet_creer('00000000-0000-0000-0000-0000000000a0','scm',2)$q$, '*', 'un utilisateur ne crée pas de cabinet');
RESET ROLE;
SELECT essai.refuse_msg($q$SELECT public.cabinet_creer('00000000-0000-0000-0000-0000000000a0','scm',3)$q$, '*', 'taille 3 refusée (2 / 4 / 6 seulement)');
SELECT essai.refuse_msg($q$SELECT public.cabinet_creer('00000000-0000-0000-0000-0000000000a0','groupe',2)$q$, '*', 'type inconnu refusé');
SELECT essai.refuse_msg($q$SELECT public.cabinet_creer('99999999-0000-0000-0000-000000000000','scm',2)$q$, 'proprietaire_inconnu', 'propriétaire inexistant refusé');
SELECT public.cabinet_creer('00000000-0000-0000-0000-0000000000a0','scm',2,'SCM des Fictifs');
SELECT public.cabinet_creer('00000000-0000-0000-0000-0000000000b0','titulaire_seul',2);
SELECT essai.refuse_msg($q$SELECT public.cabinet_creer('00000000-0000-0000-0000-0000000000a0','scm',4)$q$, '*', 'un propriétaire = un seul cabinet');
SELECT essai.ctrl((SELECT email FROM public.cabinet_membres WHERE role='proprietaire' AND user_id='00000000-0000-0000-0000-0000000000a0') = 'scm@exemple.invalid', 'adresse du propriétaire en minuscules');
SELECT essai.ctrl((SELECT count(*) FROM public.cabinet_acces_periodes) = 2, 'accès du propriétaire journalisé');

-- ═══ SCM taille 2 : 2 titulaires + 1 remplaçant, compte SCM hors sièges ═══
SET request.jwt.claims = :S; SET ROLE authenticated;
SELECT essai.ctrl((SELECT public.cabinet_inviter('T1@exemple.invalid ', 'titulaire')->>'ok') = 'true', 'SCM invite le titulaire 1 (adresse nettoyée)');
SELECT essai.ctrl((SELECT public.cabinet_inviter('t2@exemple.invalid', 'titulaire')->>'ok') = 'true', 'SCM invite le titulaire 2');
SELECT essai.refuse_msg($q$SELECT public.cabinet_inviter('t3@exemple.invalid', 'titulaire')$q$, 'sieges_complets', '3e titulaire refusé (formule 2)');
SELECT essai.refuse_msg($q$SELECT public.cabinet_inviter('c1@exemple.invalid', 'collaborateur')$q$, 'sieges_complets', 'collaborateur refusé : sièges pleins');
SELECT essai.ctrl((SELECT public.cabinet_inviter('r1@exemple.invalid', 'remplacant')->>'ok') = 'true', 'SCM invite 1 remplaçant');
SELECT essai.refuse_msg($q$SELECT public.cabinet_inviter('r2@exemple.invalid', 'remplacant')$q$, 'remplacants_complets', '2e remplaçant refusé (formule 2)');
SELECT essai.refuse_msg($q$SELECT public.cabinet_inviter('x@exemple.invalid', 'proprietaire')$q$, 'role_invalide', 'on ne crée pas un 2e propriétaire');
SELECT essai.refuse_msg($q$SELECT public.cabinet_inviter('pas-une-adresse', 'remplacant')$q$, 'adresse_invalide', 'adresse invalide refusée');
SELECT essai.ctrl((SELECT public.cabinet_inviter('t1@exemple.invalid', 'titulaire')->>'message') = 'Si cette adresse est éligible, une invitation vient d''être envoyée.', 'message neutre, même pour un doublon');
SELECT essai.ctrl((SELECT count(*) FROM public.cabinet_membres) = 4, 'doublon ignoré : 4 fiches (SCM, t1, t2, r1)');
SELECT essai.ctrl((SELECT (public.cabinet_mes_droits()->'sieges'->>'cliniques_utilises')::int) = 2, 'sièges cliniques utilisés = 2 (la SCM ne compte pas)');
RESET ROLE;

-- ═══ Écritures directes refusées ═══
SET request.jwt.claims = :S; SET ROLE authenticated;
SELECT essai.refuse_msg($q$UPDATE public.cabinet_membres SET acces_ouvert = true$q$, '*', 'pas d''UPDATE direct, même propriétaire');
SELECT essai.refuse_msg($q$INSERT INTO public.cabinet_membres(cabinet_id,email,role) SELECT cabinet_id,'z@exemple.invalid','titulaire' FROM public.cabinet_membres LIMIT 1$q$, '*', 'pas d''INSERT direct');
SELECT essai.refuse_msg($q$DELETE FROM public.cabinet_membres$q$, '*', 'pas de suppression de membre');
SELECT essai.refuse_msg($q$UPDATE public.cabinets SET taille = 6$q$, '*', 'le propriétaire ne change pas la taille lui-même');
RESET ROLE;

-- ═══ Comptes liés, accès ouvert/fermé ═══
SELECT essai.ctrl(public.cabinet_lier_compte('T1@exemple.invalid', '00000000-0000-0000-0000-0000000000a1'), 'compte t1 rattaché à sa fiche');
SELECT essai.ctrl(public.cabinet_lier_compte('t2@exemple.invalid', '00000000-0000-0000-0000-0000000000a2'), 'compte t2 rattaché');
SELECT essai.ctrl(public.cabinet_lier_compte('r1@exemple.invalid', '00000000-0000-0000-0000-0000000000a4'), 'compte r1 rattaché');
SELECT essai.ctrl(NOT public.cabinet_lier_compte('inconnu@exemple.invalid', '00000000-0000-0000-0000-0000000000c0'), 'adresse sans invitation : rien rattaché');
SELECT essai.refuse_msg($q$UPDATE public.cabinet_membres SET user_id = '00000000-0000-0000-0000-0000000000a1' WHERE email = 't2@exemple.invalid'$q$, '*', 'un compte ne rejoint pas deux fiches');
-- accès fermé par défaut : t1 ne peut rien administrer, et est vu comme « accès fermé »
SET request.jwt.claims = :T1; SET ROLE authenticated;
SELECT essai.ctrl((SELECT public.cabinet_mes_droits()->>'acces_ouvert') = 'false', 'accès fermé : statut explicite');
SELECT essai.ctrl((SELECT public.cabinet_mes_droits()->'cabinet_id') IS NULL, 'accès fermé : aucun détail du cabinet');
SELECT essai.ctrl(public.cabinet_courant() IS NULL, 'accès fermé : cabinet_courant vide');
SELECT essai.refuse_msg($q$SELECT public.cabinet_inviter('z@exemple.invalid','remplacant')$q$, 'reserve_proprietaire', 'fermé : pas d''invitation');
RESET ROLE;
-- le propriétaire ouvre t1, t2
SET request.jwt.claims = :S; SET ROLE authenticated;
SELECT public.cabinet_definir_acces(id, true) FROM public.cabinet_membres WHERE role = 'titulaire';
SELECT essai.ctrl((SELECT count(*) FROM public.cabinet_membres WHERE acces_ouvert) = 3, 'SCM + 2 titulaires ouverts');
SELECT essai.refuse_msg($q$SELECT public.cabinet_definir_acces(id, false) FROM public.cabinet_membres WHERE role='proprietaire'$q$, 'proprietaire_non_modifiable', 'le propriétaire ne se ferme pas');
RESET ROLE;
-- un titulaire (accès ouvert) ne peut pas administrer ni voir les autres fiches
SET request.jwt.claims = :T1; SET ROLE authenticated;
SELECT essai.ctrl((SELECT public.cabinet_mes_droits()->>'role') = 'titulaire', 'titulaire : droits lus');
SELECT essai.ctrl((SELECT public.cabinet_mes_droits()->>'peut_administrer') = 'false', 'titulaire : pas administrateur');
SELECT essai.ctrl((SELECT count(*) FROM public.cabinet_membres) = 1, 'titulaire : ne voit que sa fiche');
SELECT essai.ctrl((SELECT count(*) FROM public.cabinets) = 1, 'titulaire : voit son cabinet');
SELECT essai.ctrl((SELECT count(*) FROM public.cabinet_acces_periodes) = 1, 'titulaire : voit ses propres périodes');
SELECT essai.refuse_msg($q$SELECT public.cabinet_inviter('z@exemple.invalid','remplacant')$q$, 'reserve_proprietaire', 'titulaire : pas d''invitation');
SELECT essai.refuse_msg($q$SELECT public.cabinet_definir_acces(id, false) FROM public.cabinet_membres LIMIT 1$q$, 'reserve_proprietaire', 'titulaire : ne ferme pas son propre accès');
RESET ROLE;
-- le propriétaire voit tout ; l'étranger et le solo rien
SET request.jwt.claims = :S; SET ROLE authenticated;
SELECT essai.ctrl((SELECT count(*) FROM public.cabinet_membres) = 4, 'propriétaire : voit les 4 fiches');
RESET ROLE;
SET request.jwt.claims = :X; SET ROLE authenticated;
SELECT essai.ctrl((SELECT count(*) FROM public.cabinet_membres) = 0 AND (SELECT count(*) FROM public.cabinets) = 0 AND (SELECT count(*) FROM public.cabinet_acces_periodes) = 0, 'étranger : ne voit rien');
SELECT essai.refuse_msg($q$SELECT public.cabinet_inviter('z@exemple.invalid','remplacant')$q$, 'reserve_proprietaire', 'étranger : pas d''invitation');
RESET ROLE;
SET request.jwt.claims = :Y; SET ROLE authenticated;
SELECT essai.ctrl(public.cabinet_mes_droits() IS NULL, 'compte solo : aucun droit cabinet (comportement historique)');
SELECT essai.ctrl(public.cabinet_courant() IS NULL, 'compte solo : cabinet_courant vide');
RESET ROLE;
SELECT id AS t1id FROM public.cabinet_membres WHERE email = 't1@exemple.invalid' \gset
-- le propriétaire d'un AUTRE cabinet ne touche pas aux fiches de celui-ci
SET request.jwt.claims = :O; SET ROLE authenticated;
SELECT essai.ctrl((SELECT count(*) FROM public.cabinet_membres) = 1, 'autre propriétaire : ne voit que son cabinet');
SELECT essai.refuse_msg('SELECT public.cabinet_definir_acces(''' || :'t1id' || ''', false)', 'membre_inconnu', 'autre propriétaire : ne ferme pas un membre étranger');
RESET ROLE;

-- ═══ Fermeture, réouverture, message neutre à l'écran ═══
SET request.jwt.claims = :S; SET ROLE authenticated;
SELECT public.cabinet_definir_acces(id, false) FROM public.cabinet_membres WHERE email = 't2@exemple.invalid';
RESET ROLE;
SELECT essai.ctrl((SELECT count(*) FROM public.cabinet_acces_periodes p JOIN public.cabinet_membres m ON m.id=p.membre_id WHERE m.email='t2@exemple.invalid' AND p.fin IS NOT NULL) = 1, 'fermeture : période close, personne supprimé');
SELECT essai.ctrl((SELECT count(*) FROM public.cabinet_membres WHERE email='t2@exemple.invalid') = 1, 'la fiche du titulaire fermé est conservée');
SET request.jwt.claims = :S; SET ROLE authenticated;
SELECT public.cabinet_definir_acces(id, true) FROM public.cabinet_membres WHERE email = 't2@exemple.invalid';
RESET ROLE;
SELECT essai.ctrl((SELECT count(*) FROM public.cabinet_acces_periodes p JOIN public.cabinet_membres m ON m.id=p.membre_id WHERE m.email='t2@exemple.invalid') = 2, 'réouverture : nouvelle période');

-- ═══ Quota du remplaçant : 84 jours, année glissante, alerte aux 3/4 (63 j) ═══
SET request.jwt.claims = :S; SET ROLE authenticated;
SELECT public.cabinet_definir_acces(id, true) FROM public.cabinet_membres WHERE role = 'remplacant';
SELECT public.cabinet_definir_acces(id, false) FROM public.cabinet_membres WHERE role = 'remplacant';
RESET ROLE;
-- 50 jours cumulés (il y a 100 à 50 jours) + une vieille période de 200 jours il y a 400 jours (hors fenêtre)
DELETE FROM public.cabinet_acces_periodes WHERE membre_id = (SELECT id FROM public.cabinet_membres WHERE role='remplacant');
INSERT INTO public.cabinet_acces_periodes(membre_id, debut, fin)
 SELECT id, now() - interval '100 days', now() - interval '50 days' FROM public.cabinet_membres WHERE role='remplacant';
INSERT INTO public.cabinet_acces_periodes(membre_id, debut, fin)
 SELECT id, now() - interval '600 days', now() - interval '400 days' FROM public.cabinet_membres WHERE role='remplacant';
SELECT essai.ctrl((SELECT public.cabinet_jours_utilises(id) FROM public.cabinet_membres WHERE role='remplacant') = 50, 'quota : 50 jours, la période de 400 jours est hors année glissante');
SET request.jwt.claims = :S; SET ROLE authenticated;
SELECT essai.ctrl((SELECT public.cabinet_definir_acces(id, true)->>'alerte_quota' FROM public.cabinet_membres WHERE role='remplacant') = 'false', 'ouverture à 50 jours : pas d''alerte');
SELECT public.cabinet_definir_acces(id, false) FROM public.cabinet_membres WHERE role='remplacant';
RESET ROLE;
-- 70 jours cumulés : alerte aux 3/4, ouverture encore permise
DELETE FROM public.cabinet_acces_periodes WHERE membre_id = (SELECT id FROM public.cabinet_membres WHERE role='remplacant');
INSERT INTO public.cabinet_acces_periodes(membre_id, debut, fin)
 SELECT id, now() - interval '100 days', now() - interval '30 days' FROM public.cabinet_membres WHERE role='remplacant';
SET request.jwt.claims = :S; SET ROLE authenticated;
SELECT essai.ctrl((SELECT public.cabinet_definir_acces(id, true)->>'alerte_quota' FROM public.cabinet_membres WHERE role='remplacant') = 'true', 'à 70 jours : alerte des 3/4 (seuil 63)');
SELECT public.cabinet_definir_acces(id, false) FROM public.cabinet_membres WHERE role='remplacant';
RESET ROLE;
-- 84 jours atteints : réouverture refusée
DELETE FROM public.cabinet_acces_periodes WHERE membre_id = (SELECT id FROM public.cabinet_membres WHERE role='remplacant');
INSERT INTO public.cabinet_acces_periodes(membre_id, debut, fin)
 SELECT id, now() - interval '100 days', now() - interval '16 days' FROM public.cabinet_membres WHERE role='remplacant';
SET request.jwt.claims = :S; SET ROLE authenticated;
SELECT essai.refuse_msg($q$SELECT public.cabinet_definir_acces(id, true) FROM public.cabinet_membres WHERE role='remplacant'$q$, 'quota_remplacant_atteint', 'quota de 84 jours atteint : accès refusé');
RESET ROLE;
-- dérogation (congé maternité) : l'administration relève le quota
UPDATE public.cabinet_membres SET quota_jours = 120 WHERE role='remplacant';
SET request.jwt.claims = :S; SET ROLE authenticated;
SELECT essai.ctrl((SELECT public.cabinet_definir_acces(id, true)->>'ok' FROM public.cabinet_membres WHERE role='remplacant') = 'true', 'dérogation : quota relevé par l''administration, accès rouvert');
RESET ROLE;
-- un remplaçant ne peut pas se relever son quota
SET request.jwt.claims = :R1; SET ROLE authenticated;
SELECT essai.refuse_msg($q$UPDATE public.cabinet_membres SET quota_jours = 365$q$, '*', 'remplaçant : pas de modification de son quota');
SELECT essai.ctrl((SELECT public.cabinet_mes_droits()->'quota'->>'quota_jours') = '120', 'remplaçant : voit son quota');
RESET ROLE;

-- ═══ Rôle et cabinet figés ═══
SELECT essai.refuse_msg($q$UPDATE public.cabinet_membres SET role = 'collaborateur' WHERE role = 'remplacant'$q$, 'role_cabinet_figes', 'changer le rôle est refusé (supprimerait un siège)');
SELECT essai.refuse_msg($q$UPDATE public.cabinet_membres SET cabinet_id = (SELECT id FROM public.cabinets WHERE type='titulaire_seul') WHERE role = 'remplacant'$q$, 'role_cabinet_figes', 'changer de cabinet est refusé');

-- ═══ Titulaire seul, formule 2 : lui + 1 collaborateur + 1 remplaçant ═══
SET request.jwt.claims = :O; SET ROLE authenticated;
SELECT essai.ctrl((SELECT public.cabinet_mes_droits()->'sieges'->>'cliniques_utilises') = '1', 'titulaire seul : son propre siège compte');
SELECT essai.refuse_msg($q$SELECT public.cabinet_inviter('t9@exemple.invalid', 'titulaire')$q$, 'titulaire_seul_sans_autre_titulaire', 'titulaire seul : pas d''autre titulaire');
SELECT essai.ctrl((SELECT public.cabinet_inviter('c1@exemple.invalid', 'collaborateur')->>'ok') = 'true', 'titulaire seul invite son collaborateur');
SELECT essai.refuse_msg($q$SELECT public.cabinet_inviter('c2@exemple.invalid', 'collaborateur')$q$, 'sieges_complets', '2e collaborateur refusé (formule 2)');
SELECT essai.ctrl((SELECT public.cabinet_inviter('r5@exemple.invalid', 'remplacant')->>'ok') = 'true', 'titulaire seul invite 1 remplaçant');
RESET ROLE;
-- la même adresse peut figurer dans deux cabinets en attente (aucune fuite), mais pas deux comptes liés
SELECT essai.ctrl(public.cabinet_lier_compte('c1@exemple.invalid', '00000000-0000-0000-0000-0000000000a3'), 'collaborateur rattaché');

-- ═══ Formules 4 et 6 : sièges et remplaçants ═══
SELECT public.cabinet_creer('00000000-0000-0000-0000-0000000000c0','scm',4);
SELECT essai.ctrl((SELECT count(*) FROM public.cabinets WHERE taille = 4) = 1, 'cabinet de 4 créé');
INSERT INTO public.cabinet_membres(cabinet_id,email,role) SELECT id,'a1@exemple.invalid','titulaire' FROM public.cabinets WHERE taille=4;
INSERT INTO public.cabinet_membres(cabinet_id,email,role) SELECT id,'a2@exemple.invalid','titulaire' FROM public.cabinets WHERE taille=4;
INSERT INTO public.cabinet_membres(cabinet_id,email,role) SELECT id,'a3@exemple.invalid','titulaire' FROM public.cabinets WHERE taille=4;
INSERT INTO public.cabinet_membres(cabinet_id,email,role) SELECT id,'a4@exemple.invalid','collaborateur' FROM public.cabinets WHERE taille=4;
SELECT essai.refuse_msg($q$INSERT INTO public.cabinet_membres(cabinet_id,email,role) SELECT id,'a5@exemple.invalid','collaborateur' FROM public.cabinets WHERE taille=4$q$, 'sieges_complets', 'formule 4 : 5e personne refusée (SCM 3 titulaires + 1 collaborateur = 4)');
INSERT INTO public.cabinet_membres(cabinet_id,email,role) SELECT id,'r1@exemple.invalid','remplacant' FROM public.cabinets WHERE taille=4;
INSERT INTO public.cabinet_membres(cabinet_id,email,role) SELECT id,'r2@exemple.invalid','remplacant' FROM public.cabinets WHERE taille=4;
SELECT essai.refuse_msg($q$INSERT INTO public.cabinet_membres(cabinet_id,email,role) SELECT id,'r3@exemple.invalid','remplacant' FROM public.cabinets WHERE taille=4$q$, 'remplacants_complets', 'formule 4 : 3e remplaçant refusé (2 inclus)');
SELECT public.cabinet_creer('00000000-0000-0000-0000-0000000000d0','titulaire_seul',6);
INSERT INTO public.cabinet_membres(cabinet_id,email,role) SELECT id,'b'||g||'@exemple.invalid','collaborateur' FROM public.cabinets, generate_series(1,5) g WHERE taille=6;
SELECT essai.refuse_msg($q$INSERT INTO public.cabinet_membres(cabinet_id,email,role) SELECT id,'b6@exemple.invalid','collaborateur' FROM public.cabinets WHERE taille=6$q$, 'sieges_complets', 'formule 6 titulaire seul : lui + 5 collaborateurs = 6, le 7e refusé');
INSERT INTO public.cabinet_membres(cabinet_id,email,role) SELECT id,'rr'||g||'@exemple.invalid','remplacant' FROM public.cabinets, generate_series(1,3) g WHERE taille=6;
SELECT essai.refuse_msg($q$INSERT INTO public.cabinet_membres(cabinet_id,email,role) SELECT id,'rr4@exemple.invalid','remplacant' FROM public.cabinets WHERE taille=6$q$, 'remplacants_complets', 'formule 6 : 4e remplaçant refusé (3 inclus)');

-- ═══ Droits de fonction ═══
SET ROLE anon;
SELECT essai.refuse_msg($q$SELECT public.cabinet_mes_droits()$q$, '*', 'anonyme : pas d''accès aux fonctions');
SELECT essai.refuse_msg($q$SELECT count(*) FROM public.cabinet_membres$q$, '*', 'anonyme : pas de lecture des membres');
RESET ROLE;
SET request.jwt.claims = :S; SET ROLE authenticated;
SELECT essai.refuse_msg($q$SELECT public.cabinet_lier_compte('t1@exemple.invalid', '00000000-0000-0000-0000-0000000000c0')$q$, '*', 'utilisateur : ne rattache pas un compte (service_role seulement)');
RESET ROLE;
SELECT 'TOUT_OK';
