// Edge Function pennylane-envoi — lot F1 : envoi automatique des factures Stripe vers Pennylane.
// Deux façons d'entrer :
//  - en-tête x-cron-secret (= secret PENNYLANE_CRON_SECRET) : webhook Stripe et tâche planifiée toutes les 15 min → action « traiter » ;
//  - jeton de l'administrateur (contact@verticy.fr) : actions « renvoyer » (une facture) et « etat » (état de l'interrupteur).
// Déploiement : verify_jwt = false (on vérifie nous-mêmes). Jamais de jeton Pennylane dans une réponse ni dans un journal.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import {
  configDepuisEnv,
  traiterLot,
  traiterFacture,
  type Db,
  type Deps,
  type FactureDb,
  type ClientDb,
  type PaiementDb,
} from './pennylane.ts';

const ADMIN_EMAIL = 'contact@verticy.fr';
const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { autoRefreshToken: false, persistSession: false },
});
const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type, x-cron-secret',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

function egalConstant(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

const db: Db = {
  async charger(id) {
    const { data: f } = await sb.from('factures_verticy').select('*').eq('id', id).maybeSingle();
    if (!f) return null;
    const { data: c } = f.client_id
      ? await sb.from('clients_verticy').select('*').eq('id', f.client_id).maybeSingle()
      : { data: null };
    const { data: p } = f.paiement_id
      ? await sb
          .from('paiements_verticy')
          .select('montant_ht_cents,tva_cents,montant_ttc_cents')
          .eq('id', f.paiement_id)
          .maybeSingle()
      : { data: null };
    return {
      facture: f as FactureDb,
      client: (c as ClientDb | null) ?? null,
      paiement: (p as PaiementDb | null) ?? null,
    };
  },
  async lierClient(clientId, pennylaneCustomerId) {
    const { error } = await sb
      .from('clients_verticy')
      .update({ pennylane_customer_id: pennylaneCustomerId })
      .eq('id', clientId);
    if (error) throw new Error('mémorisation du client Pennylane impossible');
  },
  async marquerEnvoyee(id, pennylaneInvoiceId, maintenant) {
    const { error } = await sb
      .from('factures_verticy')
      .update({
        pennylane_statut: 'envoyee',
        pennylane_invoice_id: pennylaneInvoiceId,
        erreur: null,
        pennylane_derniere_tentative: maintenant.toISOString(),
        pennylane_prochaine_tentative: null,
        pennylane_verrou_jusqua: null,
      })
      .eq('id', id);
    if (error) throw new Error('enregistrement du succès impossible');
  },
  async marquerEchec(id, p, maintenant) {
    await sb
      .from('factures_verticy')
      .update({
        pennylane_statut: p.statut,
        erreur: p.erreur,
        pennylane_tentatives: p.tentatives,
        pennylane_prochaine_tentative: p.prochaine ? p.prochaine.toISOString() : null,
        pennylane_derniere_tentative: maintenant.toISOString(),
        pennylane_verrou_jusqua: null,
      })
      .eq('id', id);
  },
  async liberer(id) {
    await sb.from('factures_verticy').update({ pennylane_verrou_jusqua: null }).eq('id', id);
  },
  async journal(e) {
    const { error } = await sb.from('envois_pennylane_verticy').insert(e);
    if (error) console.error('journal pennylane', error.message);
  },
};

function deps(): Deps {
  return {
    fetch: (u, i) => fetch(u, i),
    now: () => new Date(),
    dormir: (ms) => new Promise((r) => setTimeout(r, ms)),
    cfg: configDepuisEnv((k) => Deno.env.get(k)),
    db,
  };
}

async function reserver(max: number, id: string | null): Promise<string[]> {
  const { data, error } = await sb.rpc('pennylane_reserver', { p_max: max, p_id: id });
  if (error) throw new Error('réservation impossible');
  return (data ?? []) as string[];
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  let body: { action?: string; id?: string; declencheur?: string } = {};
  try {
    body = await req.json();
  } catch {
    return json({ error: 'JSON invalide' }, 400);
  }
  const d = deps();
  const secret = Deno.env.get('PENNYLANE_CRON_SECRET') ?? '';
  const recu = req.headers.get('x-cron-secret') ?? '';
  const parSecret = secret.length >= 24 && egalConstant(recu, secret);

  try {
    if (parSecret) {
      if (body.action !== 'traiter') return json({ error: 'Action inconnue' }, 400);
      const ids = await reserver(10, null);
      const bilan = await traiterLot(
        d,
        ids,
        body.declencheur === 'webhook' ? 'webhook' : 'reprise'
      );
      return json({ ok: true, reservees: ids.length, ...bilan });
    }
    // Administrateur
    const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
    if (!token) return json({ error: 'Non autorisé' }, 401);
    const { data: u, error: ea } = await sb.auth.getUser(token);
    if (ea || !u?.user) return json({ error: 'Jeton invalide' }, 401);
    if ((u.user.email ?? '').toLowerCase() !== ADMIN_EMAIL)
      return json({ error: "Réservé à l'administrateur" }, 403);

    if (body.action === 'etat') {
      return json({ ok: true, actif: d.cfg.actif, jeton: !!d.cfg.token, mode: d.cfg.mode });
    }
    if (body.action === 'renvoyer') {
      if (typeof body.id !== 'string' || !/^[0-9a-f-]{36}$/i.test(body.id))
        return json({ error: 'Identifiant invalide' }, 400);
      // Remet la facture dans la file (jamais si elle est déjà envoyée), puis la traite tout de suite.
      const { data: remise, error: er } = await sb
        .from('factures_verticy')
        .update({
          pennylane_statut: 'a_envoyer',
          pennylane_tentatives: 0,
          pennylane_prochaine_tentative: null,
          pennylane_verrou_jusqua: null,
        })
        .eq('id', body.id)
        .neq('pennylane_statut', 'envoyee')
        .select('id');
      if (er) return json({ error: 'Remise en file impossible' }, 500);
      if (!remise?.length)
        return json({ ok: true, resultat: 'ignore', detail: 'déjà envoyée ou introuvable' });
      const ids = await reserver(1, body.id);
      if (!ids.length)
        return json({ ok: true, resultat: 'ignore', detail: 'déjà en cours de traitement' });
      const r = await traiterFacture(d, body.id, 'manuel');
      return json({ ok: true, ...r });
    }
    return json({ error: 'Action inconnue' }, 400);
  } catch (e) {
    console.error('pennylane-envoi', e instanceof Error ? e.message : String(e));
    return json({ error: 'Erreur interne' }, 500);
  }
});
