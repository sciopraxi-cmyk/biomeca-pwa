// Edge Function conventions-client — conventions signées du praticien (lot 2b, livrée DÉSACTIVÉE).
//
// POST { action:'lire', parcours:'essai'|'abonnement' }
//   -> { ok, obligatoire, completes, a_signer:[{ document_id, type, version, titre, empreinte, texte }] }
// POST { action:'accepter', parcours, accepte:true, trace:'data:image/png;base64,…', documents:[{ document_id, empreinte }] }
//   -> { ok, completes:true } | 422 { error } | 409 { error:'convention_obsolete' }
//
// Auth : JWT du praticien (SON compte seulement). Comptes patients refusés (403). L'IP est la 1re valeur de x-forwarded-for
// posée par le serveur, jamais une valeur du corps. Interrupteur CONVENTIONS_OBLIGATOIRES=oui (éteint = rien n'est servi ni écrit).
// Un texte est_test n'est jamais servi ni accepté sans CONVENTIONS_AUTORISER_TEXTES_TEST=oui.
// Déploiement : verify_jwt=true (le JWT est aussi vérifié dans le code).

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import {
  agentClient,
  conventionsRequises,
  ipClient,
  parcoursValide,
  sha256Hex,
  textesTestAutorises,
  validerDemande,
  type Manquante,
} from '../_shared/conventions-v1.ts';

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

  const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  if (!token) return json({ error: 'Missing Authorization header' }, 401);
  const { data: userData, error: authError } = await supaAdmin.auth.getUser(token);
  if (authError || !userData?.user) return json({ error: 'Invalid token' }, 401);
  const user = userData.user;
  if ((user.app_metadata as Record<string, unknown> | undefined)?.role === 'patient') {
    return json({ error: 'forbidden' }, 403);
  }
  if (!user.email) return json({ error: 'No email on user' }, 401);

  let corps: Record<string, unknown> = {};
  try {
    corps = await req.json();
  } catch (_e) {
    return json({ error: 'invalid_json' }, 400);
  }
  if (corps.action !== 'lire' && corps.action !== 'accepter') {
    return json({ error: 'action_inconnue' }, 400);
  }
  const parcours = corps.parcours;
  if (!parcoursValide(parcours)) return json({ error: 'parcours_invalide' }, 400);

  const obligatoire = conventionsRequises(Deno.env.get('CONVENTIONS_OBLIGATOIRES'), user.email);
  const testOk = textesTestAutorises(Deno.env.get('CONVENTIONS_AUTORISER_TEXTES_TEST'));

  if (corps.action === 'lire') {
    // Interrupteur éteint (ou administrateur) : rien n'est lu ni servi.
    if (!obligatoire) return json({ ok: true, obligatoire: false, completes: true, a_signer: [] });
  } else if (!obligatoire) {
    return json({ ok: false, error: 'non_obligatoire' }, 409);
  }

  const pret = await supaAdmin.rpc('conventions_pret', { p_parcours: parcours });
  if (pret.error || pret.data !== true)
    return json({ ok: false, error: 'conventions_indisponibles' }, 503);

  const m = await supaAdmin.rpc('conventions_manquantes', {
    p_user_id: user.id,
    p_parcours: parcours,
  });
  if (m.error || !Array.isArray(m.data))
    return json({ ok: false, error: 'lecture_impossible' }, 500);
  const manquantes = m.data as Manquante[];

  // Aucun texte de test en production.
  if (manquantes.some((d) => d.est_test === true) && !testOk) {
    return json({ ok: false, error: 'textes_de_test_interdits' }, 403);
  }

  if (corps.action === 'lire') {
    if (manquantes.length === 0)
      return json({ ok: true, obligatoire: true, completes: true, a_signer: [] });
    const ids = manquantes.map((d) => d.document_id);
    const t = await supaAdmin.from('conventions_documents').select('id, texte').in('id', ids);
    if (t.error || !Array.isArray(t.data))
      return json({ ok: false, error: 'lecture_impossible' }, 500);
    const textes = new Map<string, string>(
      (t.data as { id: string; texte: string }[]).map((x) => [x.id, x.texte])
    );
    const a_signer = [];
    for (const d of manquantes) {
      const texte = textes.get(d.document_id);
      // Le texte servi doit correspondre à l'empreinte enregistrée : sinon rien n'est servi.
      if (typeof texte !== 'string' || (await sha256Hex(texte)) !== d.empreinte) {
        return json({ ok: false, error: 'texte_incoherent' }, 500);
      }
      a_signer.push({
        document_id: d.document_id,
        type: d.type,
        version: d.version,
        titre: d.titre,
        empreinte: d.empreinte,
        texte,
      });
    }
    return json({ ok: true, obligatoire: true, completes: false, a_signer });
  }

  // ─── accepter ───
  const dem = validerDemande(corps);
  if (!dem.ok) return json({ ok: false, error: dem.error }, 422);
  if (manquantes.length === 0) return json({ ok: true, completes: true });

  // Chaque document encore à signer doit figurer dans la demande avec l'empreinte du texte en vigueur.
  const vues = new Map(dem.vues.map((v) => [v.document_id, v.empreinte]));
  for (const d of manquantes) {
    if (!vues.has(d.document_id)) return json({ ok: false, error: 'acceptation_incomplete' }, 422);
    if (vues.get(d.document_id) !== d.empreinte)
      return json({ ok: false, error: 'convention_obsolete' }, 409);
  }

  const ip = ipClient(req.headers);
  const agent = agentClient(req.headers);
  for (const d of manquantes) {
    const { error } = await supaAdmin.rpc('convention_accepter', {
      p_user_id: user.id,
      p_document_id: d.document_id,
      p_empreinte_vue: d.empreinte,
      p_trace: dem.trace,
      p_ip: ip,
      p_user_agent: agent,
    });
    if (error) {
      console.error('convention_accepter failed', { code: error.code });
      const obsolete = String(error.message || '').includes('convention_obsolete');
      return json(
        { ok: false, error: obsolete ? 'convention_obsolete' : 'enregistrement_impossible' },
        obsolete ? 409 : 500
      );
    }
  }
  return json({ ok: true, completes: true });
});
