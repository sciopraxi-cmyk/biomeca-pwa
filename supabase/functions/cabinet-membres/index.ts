// Edge Function cabinet-membres — gestion des accès d'un cabinet de groupe (lot 2).
//
// Actions (POST JSON, JWT d'un praticien PROPRIÉTAIRE du cabinet) :
//   { action: 'inviter', email, role, ouvrir?: boolean }  → inscrit la fiche (accès fermé) ; si ouvrir=true, ouvre aussitôt.
//   { action: 'acces', membre_id, ouvert }                 → interrupteur d'accès.
//
// Les règles (propriétaire seul, sièges, quota du remplaçant) sont appliquées par la BASE (fonctions SQL du lot 1,
// supabase/migrations/cabinet-base.sql), appelées ici avec le JWT de l'appelant : cette fonction n'ajoute que ce que
// la base ne peut pas faire (envoi du lien de choix du mot de passe, héritage des droits).
//
// - 1re ouverture d'un accès : lien Supabase d'invitation ; la personne choisit SON mot de passe (jamais connu du propriétaire).
// - Adresse déjà inscrite ailleurs : réponse identique, rien n'est révélé (spec 01/09 §7).
// - Droits hérités du propriétaire (formule, licence, modules) : copiés sur le compte du membre à l'ouverture
//   (même méthode que partner-activation). Aucun droit si le propriétaire n'a pas d'abonnement.
//
// Déploiement : verify_jwt = false (le JWT est vérifié ici, comme start-trial / admin-users).

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import {
  MESSAGE_NEUTRE,
  adresseDejaInscrite,
  droitsHerites,
  erreurSql,
  normaliserEmail,
  roleInvitable,
  uuidValide,
} from '../_shared/cabinet-v1.ts';

const SUPA_URL = Deno.env.get('SUPABASE_URL')!;
const supaAdmin = createClient(SUPA_URL, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { autoRefreshToken: false, persistSession: false },
});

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

// Copie formule / licence / modules du propriétaire sur le membre. Renvoie false si le propriétaire n'a rien à donner.
async function heriterDroits(
  cabinetId: string,
  membreUserId: string,
  email: string
): Promise<boolean> {
  const { data: cab } = await supaAdmin
    .from('cabinets')
    .select('proprietaire_id')
    .eq('id', cabinetId)
    .maybeSingle();
  if (!cab) return false;
  const { data: ud } = await supaAdmin
    .from('user_data')
    .select('licence_payee, formule, engagement, date_debut_abonnement')
    .eq('user_id', cab.proprietaire_id)
    .maybeSingle();
  const { data: proprio } = await supaAdmin.auth.admin.getUserById(cab.proprietaire_id);
  const modules = (proprio?.user?.app_metadata as Record<string, unknown> | undefined)?.modules;
  const droits = droitsHerites(ud, modules);
  if (!droits) return false;

  const { error: e1 } = await supaAdmin
    .from('user_data')
    .upsert({ user_id: membreUserId, email, ...droits.userData }, { onConflict: 'user_id' });
  if (e1) {
    console.error('[cabinet-membres] upsert user_data', e1.message);
    return false;
  }
  const { data: membre } = await supaAdmin.auth.admin.getUserById(membreUserId);
  const appMeta = (membre?.user?.app_metadata as Record<string, unknown>) ?? {};
  const { error: e2 } = await supaAdmin.auth.admin.updateUserById(membreUserId, {
    app_metadata: { ...appMeta, modules: droits.modules },
  });
  if (e2) {
    console.error('[cabinet-membres] updateUserById', e2.message);
    return false;
  }
  return true;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  if (!token) return json({ error: 'Missing Authorization header' }, 401);
  const { data: userData, error: authError } = await supaAdmin.auth.getUser(token);
  if (authError || !userData?.user) return json({ error: 'Invalid token' }, 401);
  if ((userData.user.app_metadata as Record<string, unknown> | undefined)?.role === 'patient') {
    return json({ error: 'forbidden' }, 403);
  }

  // Client « au nom de l'appelant » : les fonctions SQL lisent auth.uid() = lui.
  const userClient = createClient(SUPA_URL, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: 'Bearer ' + token } },
    auth: { autoRefreshToken: false, persistSession: false },
  });

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json({ error: 'bad_request' }, 400);
  }

  const { data: moi } = await supaAdmin
    .from('cabinet_membres')
    .select('cabinet_id')
    .eq('user_id', userData.user.id)
    .maybeSingle();
  if (!moi) return json({ error: 'reserve_proprietaire' }, 403);
  const cabinetId = moi.cabinet_id as string;

  // Ouvre un accès (SQL) puis, à la 1re ouverture, envoie le lien d'invitation ; hérite des droits.
  async function ouvrirEtInviter(membreId: string, ouvert: boolean) {
    const { data: res, error } = await userClient.rpc('cabinet_definir_acces', {
      p_membre: membreId,
      p_ouvert: ouvert,
    });
    if (error) {
      const e = erreurSql(error.message);
      return json({ error: e.code }, e.status);
    }
    if (!ouvert) return json({ ok: true, ...res });

    const { data: fiche } = await supaAdmin
      .from('cabinet_membres')
      .select('id, email, user_id')
      .eq('id', membreId)
      .maybeSingle();
    if (!fiche) return json({ error: 'membre_inconnu' }, 404);

    let userId = fiche.user_id as string | null;
    if (!userId) {
      const redirectTo = Deno.env.get('APP_URL') || undefined;
      const { data: invite, error: errInvite } = await supaAdmin.auth.admin.inviteUserByEmail(
        fiche.email as string,
        redirectTo ? { redirectTo } : undefined
      );
      if (errInvite || !invite?.user) {
        if (adresseDejaInscrite(errInvite?.message)) {
          // Rien n'est révélé : même réponse qu'une invitation partie.
          return json({ ok: true, message: MESSAGE_NEUTRE, ...res });
        }
        // Échec d'envoi : on annule l'ouverture pour ne pas laisser un accès « ouvert » sans lien envoyé.
        console.error('[cabinet-membres] invitation', errInvite?.message ?? 'sans utilisateur');
        await userClient.rpc('cabinet_definir_acces', { p_membre: membreId, p_ouvert: false });
        return json({ error: 'invitation_indisponible' }, 503);
      }
      userId = invite.user.id;
      const { error: errLien } = await supaAdmin.rpc('cabinet_lier_compte', {
        p_email: fiche.email,
        p_user: userId,
      });
      if (errLien) {
        console.error('[cabinet-membres] lier_compte', errLien.message);
        return json({ ok: true, message: MESSAGE_NEUTRE, ...res });
      }
    }
    const herite = await heriterDroits(cabinetId, userId!, fiche.email as string);
    return json({ ok: true, message: MESSAGE_NEUTRE, droits_herites: herite, ...res });
  }

  if (body.action === 'inviter') {
    const email = normaliserEmail(body.email);
    if (!email) return json({ error: 'adresse_invalide' }, 400);
    if (!roleInvitable(body.role)) return json({ error: 'role_invalide' }, 400);
    const { error } = await userClient.rpc('cabinet_inviter', {
      p_email: email,
      p_role: body.role,
    });
    if (error) {
      const e = erreurSql(error.message);
      return json({ error: e.code }, e.status);
    }
    if (body.ouvrir !== true) return json({ ok: true, message: MESSAGE_NEUTRE });
    const { data: fiche } = await supaAdmin
      .from('cabinet_membres')
      .select('id')
      .eq('cabinet_id', cabinetId)
      .eq('email', email)
      .maybeSingle();
    if (!fiche) return json({ ok: true, message: MESSAGE_NEUTRE });
    return await ouvrirEtInviter(fiche.id as string, true);
  }

  if (body.action === 'acces') {
    if (!uuidValide(body.membre_id) || typeof body.ouvert !== 'boolean')
      return json({ error: 'bad_request' }, 400);
    return await ouvrirEtInviter(body.membre_id, body.ouvert);
  }

  return json({ error: 'Unknown action' }, 400);
});
