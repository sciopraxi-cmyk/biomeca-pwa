// Edge Function start-trial — démarre l'essai gratuit 14 jours d'un user (Task #57).
//
// Le client (checkAccessStatus) déclenche cet appel quand il détecte un user
// authentifié qui n'a ni licence, ni formule, ni trial_start. La fonction
// écrit user_metadata.trial_start, user_metadata.acces='essai' et
// user_metadata.modules (array complet ['postural', 'podopedia', 'podo_sport'])
// via service_role.
//
// Le client ne peut PAS écrire ces champs directement : un trigger SQL bloque
// le rôle authenticated sur user_metadata pour ces colonnes critiques (cohérent
// avec l'audit RLS task #21).
//
// Auth : tout user authentifié peut appeler la fonction pour son propre compte.
// Pas de check admin.
//
// Anti-reset : si trial_start ou acces existe déjà, refus → le user ne peut pas
// reset son essai en spammant la fonction. Le refus est silencieux côté business
// (retour { ok:false, error:'trial_already_started' | 'acces_already_set' }) :
// le caller peut ignorer.
//
// Refs : incident #29 (clé admin retirée du client), audit RLS task #21,
// PR D (admin-users), task #57 (architecture commerce), task #58 (refonte
// droits enum → modules array : trial démarre avec accès complet à tous
// les modules pendant 14j, cohérent avec l'esprit "découverte plein
// produit" de l'essai).
//
// Déploiement : supabase functions deploy start-trial --no-verify-jwt
// (on fait notre propre vérif du JWT côté code pour homogénéité avec admin-users).

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { coordonneesManquantes } from '../_shared/coordonnees-v1.ts';
import { conventionsManquantes } from '../_shared/conventions-v1.ts';

const supaAdmin = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  { auth: { autoRefreshToken: false, persistSession: false } }
);

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  // ─── Auth : JWT user authentifié (pas de check admin) ──────────────
  const authHeader = req.headers.get('Authorization') || '';
  const token = authHeader.replace(/^Bearer\s+/i, '');
  if (!token) return json({ error: 'Missing Authorization header' }, 401);

  const { data: userData, error: authError } = await supaAdmin.auth.getUser(token);
  if (authError || !userData?.user) return json({ error: 'Invalid token' }, 401);
  // Portail patient (lot b) : un compte patient n'a rien à faire ici.
  if ((userData.user.app_metadata as Record<string, unknown> | undefined)?.role === 'patient') {
    return json({ error: 'forbidden' }, 403);
  }
  const user = userData.user;

  // Lot 1 : coordonnées obligatoires AVANT l'essai (interrupteur serveur COORDONNEES_OBLIGATOIRES=oui).
  if (await coordonneesManquantes(supaAdmin, user, Deno.env.get('COORDONNEES_OBLIGATOIRES'))) {
    return json({ ok: false, error: 'coordonnees_manquantes' }, 403);
  }

  // Lot 2b : conventions signées APRÈS les coordonnées (interrupteur serveur CONVENTIONS_OBLIGATOIRES=oui).
  if (
    await conventionsManquantes(supaAdmin, user, Deno.env.get('CONVENTIONS_OBLIGATOIRES'), 'essai')
  ) {
    return json({ ok: false, error: 'conventions_manquantes' }, 403);
  }

  // ─── Anti-reset : refus si trial déjà démarré ─────────────────────
  // GET preliminaire explicite — on lit l'état le plus récent côté serveur
  // (le JWT pourrait avoir des claims périmées).
  // #74 E2 phase 4 — VERROUILLAGE : les 3 champs (trial_start, acces, modules)
  // vivent désormais UNIQUEMENT dans app_metadata (infalsifiable). Les gardes
  // ci-dessous lisent app_metadata, plus user_metadata (que le user pouvait
  // forger via PUT /auth/v1/user pour reset son propre trial).
  const { data: freshData, error: getErr } = await supaAdmin.auth.admin.getUserById(user.id);
  if (getErr || !freshData?.user) return json({ error: 'User lookup failed' }, 500);
  const appMeta = (freshData.user.app_metadata ?? {}) as Record<string, unknown>;

  if (appMeta.trial_start) {
    return json({ ok: false, error: 'trial_already_started' }, 409);
  }
  // Anti-double-trial : si acces est déjà set (gratuit, integral, essai créé
  // manuellement par l'admin, etc.), on respecte la décision admin et on refuse
  // l'auto-démarrage. Cohérent avec Q2 — le checkAccessStatus côté client a la
  // même garde, c'est juste une seconde ligne de défense.
  if (appMeta.acces) {
    return json({ ok: false, error: 'acces_already_set' }, 409);
  }

  // ─── Action : merge + write ────────────────────────────────────────
  // Préservation explicite des autres champs (nom, prenom, etc.) :
  // updateUserById merge déjà, mais le GET + spread garantit qu'on contrôle
  // le payload final côté code — pas de surprise si Supabase change le
  // comportement default. Pattern identique à handleSetModules dans admin-users.
  //
  // modules (task #58) : array complet à la création du trial → le user
  // découvre l'intégralité du produit pendant 14j. Source de vérité ici =
  // le canon ['postural', 'podopedia', 'podo_sport'] (test-mirror avec
  // js/subscription.mjs et prepare-module-change/index.ts).
  // NB : on écrase volontairement `modules` même si présent dans meta —
  // au stade trial, on n'a aucune raison d'avoir un set restreint, et
  // start-trial est gardé par anti-reset (trial_start absent + acces absent).
  const trialStart = new Date().toISOString();
  const accesEssai = 'essai';
  const modulesFull = ['postural', 'podopedia', 'podo_sport'];
  // #74 E2 phase 4 — VERROUILLAGE : écriture UNIQUEMENT dans app_metadata.
  // user_metadata n'est plus touché : les lectures serveur et client passent
  // toutes par app_metadata depuis la phase 4.
  const newAppMeta = {
    ...appMeta,
    trial_start: trialStart,
    acces: accesEssai,
    modules: modulesFull,
  };
  const { error: updErr } = await supaAdmin.auth.admin.updateUserById(user.id, {
    app_metadata: newAppMeta,
  });
  if (updErr) return json({ error: 'updateUser: ' + updErr.message }, 500);

  return json({
    ok: true,
    trial_start: trialStart,
    acces: accesEssai,
    modules: modulesFull,
  });
});
