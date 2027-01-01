// Edge Function coordonnees-client — coordonnées obligatoires du praticien (lot 1).
//
// POST { action: 'lire' }                      -> { ok, obligatoire, completes, donnees }
// POST { action: 'enregistrer', donnees: {…} } -> { ok, completes:true } | 422 { error:'coordonnees_invalides', champs }
//
// Auth : JWT du praticien (pour SON compte seulement). Comptes patients refusés. L'écriture passe par la fonction SQL
// coordonnees_enregistrer (service_role) : copie dans clients_verticy + journal des modifications.
// `obligatoire` reflète l'interrupteur serveur COORDONNEES_OBLIGATOIRES=oui (éteint = l'écran ne bloque personne).
// Déploiement : verify_jwt=false (le JWT est vérifié dans le code, comme start-trial).

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { coordonneesRequises, validerCoordonnees } from '../_shared/coordonnees-v1.ts';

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

const CHAMPS_LUS =
  'statut, prenom, nom_famille, raison_sociale, adresse, code_postal, ville, pays, telephone, siret, tva_intracom';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  if (!token) return json({ error: 'Missing Authorization header' }, 401);
  const { data: userData, error: authError } = await supaAdmin.auth.getUser(token);
  if (authError || !userData?.user) return json({ error: 'Invalid token' }, 401);
  const user = userData.user;
  if ((user.app_metadata as Record<string, unknown> | undefined)?.role === 'patient') {
    return json({ error: 'forbidden' }, 403);
  }
  const email = user.email;
  if (!email) return json({ error: 'No email on user' }, 401);

  const obligatoire = coordonneesRequises(Deno.env.get('COORDONNEES_OBLIGATOIRES'), email);

  let corps: Record<string, unknown> = {};
  try {
    corps = await req.json();
  } catch (_e) {
    return json({ error: 'invalid_json' }, 400);
  }

  const { data: existante, error: lectErr } = await supaAdmin
    .from('clients_verticy')
    .select(CHAMPS_LUS)
    .eq('user_id', user.id)
    .maybeSingle();
  if (lectErr) return json({ error: 'lecture_impossible' }, 500);

  if (corps.action === 'lire') {
    const { data: complet, error: rpcErr } = await supaAdmin.rpc('coordonnees_completes', {
      p_user_id: user.id,
    });
    if (rpcErr) return json({ error: 'lecture_impossible' }, 500);
    return json({ ok: true, obligatoire, completes: complet === true, donnees: existante ?? null });
  }

  if (corps.action === 'enregistrer') {
    const r = validerCoordonnees(corps.donnees);
    if (!r.ok) return json({ ok: false, error: 'coordonnees_invalides', champs: r.champs }, 422);
    const { error: ecrErr } = await supaAdmin.rpc('coordonnees_enregistrer', {
      p_user_id: user.id,
      p_email: email,
      p_d: r.valeurs,
      p_acteur: email,
    });
    if (ecrErr) {
      console.error('coordonnees_enregistrer failed', { code: ecrErr.code });
      return json({ ok: false, error: 'enregistrement_impossible' }, 500);
    }
    return json({ ok: true, obligatoire, completes: true });
  }

  return json({ error: 'action_inconnue' }, 400);
});
