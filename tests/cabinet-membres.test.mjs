// Cabinet de groupe (lot 2) — fonctions pures + parcours de l'Edge Function `cabinet-membres` sur une base simulée.
// Les règles elles-mêmes (propriétaire seul, sièges, quota) sont attaquées sur une vraie base Postgres jetable :
// supabase/tests/cabinet-base.test.sql. Ici : l'orchestration (invitation, héritage des droits, neutralité).
import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as C from '../supabase/functions/_shared/cabinet-v1.ts';

describe('cabinet-v1 — fonctions pures', () => {
  it('normaliserEmail : minuscules, espaces retirés, formes invalides refusées', () => {
    expect(C.normaliserEmail('  Dr.X@Exemple.INVALID ')).toBe('dr.x@exemple.invalid');
    for (const mauvais of ['', 'abc', 'a@b', 'a b@c.d', null, 12, 'x'.repeat(260) + '@a.bc']) {
      expect(C.normaliserEmail(mauvais)).toBeNull();
    }
  });
  it('roleInvitable : jamais propriétaire', () => {
    expect(C.roleInvitable('titulaire')).toBe(true);
    expect(C.roleInvitable('collaborateur')).toBe(true);
    expect(C.roleInvitable('remplacant')).toBe(true);
    expect(C.roleInvitable('proprietaire')).toBe(false);
    expect(C.roleInvitable('admin')).toBe(false);
    expect(C.roleInvitable(undefined)).toBe(false);
  });
  it('uuidValide', () => {
    expect(C.uuidValide('00000000-0000-0000-0000-0000000000a1')).toBe(true);
    expect(C.uuidValide("1' or '1'='1")).toBe(false);
    expect(C.uuidValide(5)).toBe(false);
  });
  it('erreurSql : codes connus relayés, texte interne jamais', () => {
    expect(C.erreurSql('sieges_complets')).toEqual({ code: 'sieges_complets', status: 409 });
    expect(C.erreurSql('reserve_proprietaire')).toEqual({
      code: 'reserve_proprietaire',
      status: 403,
    });
    expect(C.erreurSql('quota_remplacant_atteint').status).toBe(409);
    const inconnu = C.erreurSql('relation "cabinet_membres" does not exist (secret interne)');
    expect(inconnu).toEqual({ code: 'indisponible', status: 503 });
  });
  it('droitsHerites : copie formule/licence/modules ; rien sans abonnement actif', () => {
    const ok = C.droitsHerites(
      {
        licence_payee: true,
        formule: 'formule_3',
        engagement: '1_an',
        date_debut_abonnement: '2026-01-01',
      },
      ['postural', 'podopedia', 42]
    );
    expect(ok).toEqual({
      userData: {
        licence_payee: true,
        formule: 'formule_3',
        engagement: '1_an',
        date_debut_abonnement: '2026-01-01',
      },
      modules: ['postural', 'podopedia'],
    });
    expect(C.droitsHerites({ licence_payee: true, formule: null }, [])).toBeNull();
    expect(C.droitsHerites({ licence_payee: false, formule: 'formule_1' }, [])).toBeNull();
    expect(C.droitsHerites(null, [])).toBeNull();
  });
  it('adresseDejaInscrite reconnaît le refus Supabase', () => {
    expect(
      C.adresseDejaInscrite('A user with this email address has already been registered')
    ).toBe(true);
    expect(C.adresseDejaInscrite('SMTP rate limit exceeded')).toBe(false);
  });
});

// ─── Edge Function sur base simulée ───
const SERVICE = 'service-key';
const PROPRIO = 'u-proprio';
const CAB = 'cab-1';

function creerBase() {
  return {
    users: { [PROPRIO]: { app_metadata: { modules: ['postural', 'podopedia'] } } },
    tables: {
      cabinet_membres: [
        {
          id: 'm-prop',
          cabinet_id: CAB,
          user_id: PROPRIO,
          email: 'scm@exemple.invalid',
          role: 'proprietaire',
        },
      ],
      cabinets: [{ id: CAB, proprietaire_id: PROPRIO }],
      user_data: [
        {
          user_id: PROPRIO,
          licence_payee: true,
          formule: 'formule_3',
          engagement: '1_an',
          date_debut_abonnement: '2026-02-01',
        },
      ],
    },
    jwt: {
      'jeton-proprio': { id: PROPRIO, app_metadata: {} },
      'jeton-patient': { id: 'p-1', app_metadata: { role: 'patient' } },
    },
    // réponses scriptées des fonctions SQL appelées « au nom de l'appelant »
    rpcUser: {},
    rpcAdmin: [],
    appelsRpcUser: [],
    invitations: [],
    invitationRefus: null,
    liens: [],
    upserts: [],
    majMeta: [],
    nouveauxComptes: 0,
  };
}

function monterSupabaseFactice(db, opts) {
  if (opts && opts.global) {
    return {
      rpc: async (nom, args) => {
        db.appelsRpcUser.push({ nom, args });
        const h = db.rpcUser[nom];
        return h ? h(args) : { data: { ok: true }, error: null };
      },
    };
  }
  const constructeur = (table) => {
    const filtres = [];
    const b = {
      select: () => b,
      eq: (k, v) => (filtres.push([k, v]), b),
      maybeSingle: async () => ({
        data: (db.tables[table] || []).find((l) => filtres.every(([k, v]) => l[k] === v)) || null,
        error: null,
      }),
      upsert: async (ligne) => {
        db.upserts.push({ table, ligne });
        return { error: null };
      },
    };
    return b;
  };
  return {
    from: constructeur,
    rpc: async (nom, args) => {
      db.rpcAdmin.push({ nom, args });
      if (nom === 'cabinet_lier_compte') {
        const f = db.tables.cabinet_membres.find((m) => m.email === args.p_email && !m.user_id);
        if (f) f.user_id = args.p_user;
        db.liens.push(args);
      }
      return { data: true, error: null };
    },
    auth: {
      getUser: async (jeton) => {
        const u = db.jwt[jeton];
        return u ? { data: { user: u }, error: null } : { data: null, error: { message: 'bad' } };
      },
      admin: {
        getUserById: async (id) => ({
          data: { user: { id, app_metadata: db.users[id]?.app_metadata || {} } },
          error: null,
        }),
        updateUserById: async (id, a) => (db.majMeta.push({ id, ...a }), { data: {}, error: null }),
        inviteUserByEmail: async (email, o) => {
          db.invitations.push({ email, o });
          if (db.invitationRefus) return { data: null, error: { message: db.invitationRefus } };
          const id = 'u-nouveau-' + ++db.nouveauxComptes;
          db.users[id] = { app_metadata: {} };
          return { data: { user: { id } }, error: null };
        },
      },
    },
  };
}

async function charger(db) {
  vi.resetModules();
  let h = null;
  globalThis.Deno = {
    env: {
      get: (k) =>
        ({
          SUPABASE_URL: 'https://x.supabase.co',
          SUPABASE_SERVICE_ROLE_KEY: SERVICE,
          SUPABASE_ANON_KEY: 'anon',
        })[k],
    },
    serve: (f) => {
      h = f;
    },
  };
  vi.doMock('https://esm.sh/@supabase/supabase-js@2', () => ({
    createClient: (_u, _k, o) => monterSupabaseFactice(db, o),
  }));
  await import(/* @vite-ignore */ '../supabase/functions/cabinet-membres/index.ts');
  return h;
}
async function appeler(h, corps, jeton = 'jeton-proprio') {
  const r = await h(
    new Request('http://local/fn', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(jeton ? { authorization: 'Bearer ' + jeton } : {}),
      },
      body: JSON.stringify(corps),
    })
  );
  return { statut: r.status, corps: await r.json() };
}

describe('cabinet-membres — Edge Function', () => {
  let db, h;
  beforeEach(async () => {
    db = creerBase();
    // fiche invitée par la fonction SQL : ajoutée à la table simulée
    db.rpcUser.cabinet_inviter = (a) => {
      if (!db.tables.cabinet_membres.some((m) => m.email === a.p_email)) {
        db.tables.cabinet_membres.push({
          id: 'm-' + a.p_email,
          cabinet_id: CAB,
          user_id: null,
          email: a.p_email,
          role: a.p_role,
        });
      }
      return { data: { ok: true }, error: null };
    };
    db.rpcUser.cabinet_definir_acces = (a) => ({
      data: { ok: true, acces_ouvert: a.p_ouvert, jours_utilises: 0, alerte_quota: false },
      error: null,
    });
    h = await charger(db);
  });

  it('refuse sans jeton (401), avec un compte patient (403), et hors cabinet (403)', async () => {
    expect((await appeler(h, { action: 'acces' }, null)).statut).toBe(401);
    expect((await appeler(h, { action: 'acces' }, 'jeton-faux')).statut).toBe(401);
    expect((await appeler(h, { action: 'acces' }, 'jeton-patient')).statut).toBe(403);
    db.jwt['jeton-solo'] = { id: 'u-solo', app_metadata: {} };
    const r = await appeler(
      h,
      { action: 'inviter', email: 'a@exemple.invalid', role: 'collaborateur' },
      'jeton-solo'
    );
    expect(r.statut).toBe(403);
    expect(r.corps.error).toBe('reserve_proprietaire');
    expect(db.appelsRpcUser).toHaveLength(0);
    expect(db.invitations).toHaveLength(0);
  });

  it('valide les entrées (adresse, rôle, uuid, action)', async () => {
    expect(
      (await appeler(h, { action: 'inviter', email: 'pas', role: 'titulaire' })).corps.error
    ).toBe('adresse_invalide');
    expect(
      (await appeler(h, { action: 'inviter', email: 'a@exemple.invalid', role: 'proprietaire' }))
        .corps.error
    ).toBe('role_invalide');
    expect(
      (await appeler(h, { action: 'acces', membre_id: "x'; drop", ouvert: true })).statut
    ).toBe(400);
    expect(
      (
        await appeler(h, {
          action: 'acces',
          membre_id: '00000000-0000-0000-0000-0000000000a1',
          ouvert: 'oui',
        })
      ).statut
    ).toBe(400);
    expect((await appeler(h, { action: 'autre' })).statut).toBe(400);
    expect(db.invitations).toHaveLength(0);
  });

  it('inscrire SANS ouvrir : fiche créée par la base, aucun e-mail, aucun droit', async () => {
    const r = await appeler(h, {
      action: 'inviter',
      email: ' T1@Exemple.invalid ',
      role: 'titulaire',
      ouvrir: false,
    });
    expect(r.statut).toBe(200);
    expect(r.corps).toEqual({ ok: true, message: C.MESSAGE_NEUTRE });
    expect(db.appelsRpcUser).toEqual([
      { nom: 'cabinet_inviter', args: { p_email: 't1@exemple.invalid', p_role: 'titulaire' } },
    ]);
    expect(db.invitations).toHaveLength(0);
    expect(db.upserts).toHaveLength(0);
  });

  it('inscrire ET ouvrir : une invitation, compte rattaché, droits copiés du propriétaire', async () => {
    const r = await appeler(h, {
      action: 'inviter',
      email: 'c1@exemple.invalid',
      role: 'collaborateur',
      ouvrir: true,
    });
    expect(r.statut).toBe(200);
    expect(r.corps.ok).toBe(true);
    expect(r.corps.droits_herites).toBe(true);
    expect(db.invitations).toHaveLength(1);
    expect(db.invitations[0].email).toBe('c1@exemple.invalid');
    expect(db.liens).toEqual([{ p_email: 'c1@exemple.invalid', p_user: 'u-nouveau-1' }]);
    expect(db.upserts).toHaveLength(1);
    expect(db.upserts[0].ligne).toMatchObject({
      user_id: 'u-nouveau-1',
      email: 'c1@exemple.invalid',
      licence_payee: true,
      formule: 'formule_3',
      engagement: '1_an',
    });
    expect(db.majMeta[0]).toMatchObject({
      id: 'u-nouveau-1',
      app_metadata: { modules: ['postural', 'podopedia'] },
    });
    // l'ordre : la base ouvre l'accès AVANT l'envoi
    expect(db.appelsRpcUser.map((a) => a.nom)).toEqual([
      'cabinet_inviter',
      'cabinet_definir_acces',
    ]);
  });

  it('adresse déjà inscrite ailleurs : réponse identique à un succès, rien rattaché, rien copié', async () => {
    db.invitationRefus = 'A user with this email address has already been registered';
    const r = await appeler(h, {
      action: 'inviter',
      email: 'deja@exemple.invalid',
      role: 'collaborateur',
      ouvrir: true,
    });
    expect(r.statut).toBe(200);
    expect(r.corps.ok).toBe(true);
    expect(r.corps.message).toBe(C.MESSAGE_NEUTRE);
    expect(JSON.stringify(r.corps)).not.toMatch(/registered|déjà|existe/i);
    expect(db.liens).toHaveLength(0);
    expect(db.upserts).toHaveLength(0);
  });

  it("échec d'envoi (SMTP) : l'ouverture est annulée, jamais d'accès « ouvert » sans lien envoyé", async () => {
    db.invitationRefus = 'Error sending invite email: rate limit';
    const r = await appeler(h, {
      action: 'inviter',
      email: 'c2@exemple.invalid',
      role: 'collaborateur',
      ouvrir: true,
    });
    expect(r.statut).toBe(503);
    expect(r.corps.error).toBe('invitation_indisponible');
    const dernier = db.appelsRpcUser[db.appelsRpcUser.length - 1];
    expect(dernier).toEqual({
      nom: 'cabinet_definir_acces',
      args: { p_membre: 'm-c2@exemple.invalid', p_ouvert: false },
    });
    expect(db.upserts).toHaveLength(0);
  });

  it('erreur de la base : code connu relayé, texte interne jamais', async () => {
    db.rpcUser.cabinet_inviter = () => ({ data: null, error: { message: 'sieges_complets' } });
    const a = await appeler(h, {
      action: 'inviter',
      email: 'c3@exemple.invalid',
      role: 'collaborateur',
    });
    expect(a.statut).toBe(409);
    expect(a.corps).toEqual({ error: 'sieges_complets' });
    db.rpcUser.cabinet_inviter = () => ({
      data: null,
      error: { message: 'duplicate key value violates unique constraint "x" (interne)' },
    });
    const b = await appeler(h, {
      action: 'inviter',
      email: 'c4@exemple.invalid',
      role: 'collaborateur',
    });
    expect(b.statut).toBe(503);
    expect(JSON.stringify(b.corps)).not.toMatch(/duplicate|constraint|interne/);
  });

  it('quota du remplaçant atteint : refus relayé, aucun e-mail', async () => {
    db.tables.cabinet_membres.push({
      id: 'm-r1',
      cabinet_id: CAB,
      user_id: 'u-r1',
      email: 'r1@exemple.invalid',
      role: 'remplacant',
    });
    db.rpcUser.cabinet_definir_acces = () => ({
      data: null,
      error: { message: 'quota_remplacant_atteint' },
    });
    const r = await appeler(h, {
      action: 'acces',
      membre_id: '00000000-0000-0000-0000-0000000000b1',
      ouvert: true,
    });
    expect(r.statut).toBe(409);
    expect(r.corps.error).toBe('quota_remplacant_atteint');
    expect(db.invitations).toHaveLength(0);
    expect(db.upserts).toHaveLength(0);
  });

  it('réouverture d\u2019un membre déjà rattaché : pas de nouveau lien, droits recopiés', async () => {
    db.tables.cabinet_membres.push({
      id: '00000000-0000-0000-0000-0000000000b2',
      cabinet_id: CAB,
      user_id: 'u-t1',
      email: 't1@exemple.invalid',
      role: 'titulaire',
    });
    db.users['u-t1'] = { app_metadata: {} };
    const r = await appeler(h, {
      action: 'acces',
      membre_id: '00000000-0000-0000-0000-0000000000b2',
      ouvert: true,
    });
    expect(r.statut).toBe(200);
    expect(db.invitations).toHaveLength(0);
    expect(db.upserts[0].ligne).toMatchObject({ user_id: 'u-t1', formule: 'formule_3' });
  });

  it('fermeture : aucune invitation, aucune copie de droits', async () => {
    db.tables.cabinet_membres.push({
      id: '00000000-0000-0000-0000-0000000000b3',
      cabinet_id: CAB,
      user_id: 'u-t2',
      email: 't2@exemple.invalid',
      role: 'titulaire',
    });
    const r = await appeler(h, {
      action: 'acces',
      membre_id: '00000000-0000-0000-0000-0000000000b3',
      ouvert: false,
    });
    expect(r.statut).toBe(200);
    expect(r.corps.acces_ouvert).toBe(false);
    expect(db.invitations).toHaveLength(0);
    expect(db.upserts).toHaveLength(0);
  });

  it("propriétaire sans abonnement actif : l'accès s'ouvre mais aucun droit n'est inventé, et il en est averti", async () => {
    db.tables.user_data[0].licence_payee = false;
    const r = await appeler(h, {
      action: 'inviter',
      email: 'c5@exemple.invalid',
      role: 'collaborateur',
      ouvrir: true,
    });
    expect(r.statut).toBe(200);
    expect(r.corps.droits_herites).toBe(false);
    expect(db.upserts).toHaveLength(0);
    expect(db.majMeta).toHaveLength(0);
  });
});
