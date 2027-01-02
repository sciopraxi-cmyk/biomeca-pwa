// Lot 2b « conventions signées » — logique pure, Edge Function conventions-client, gardes start-trial / prepare-module-change.
// Base simulée ; aucun texte réel, aucune donnée réelle (comptes, tracés et textes fictifs). Le SQL est testé par
// supabase/tests/conventions-2a-base.test.sql.
import { describe, it, expect, beforeEach } from 'vitest';
import { vi } from 'vitest';
import { createHash } from 'node:crypto';
import * as C from '../supabase/functions/_shared/conventions-v1.ts';

const sha = (t) => createHash('sha256').update(t, 'utf8').digest('hex');
const TRACE = 'data:image/png;base64,' + 'iVBORw0KGgoAAAANSUhEUgAA'.repeat(4);
const FN = '../supabase/functions/conventions-client/index.ts';

// ─── Logique pure ───
describe('conventionsRequises / textesTestAutorises', () => {
  it('éteint par défaut, allumé seulement par « oui », admin jamais', () => {
    expect(C.conventionsRequises(undefined, 'a@exemple.invalid')).toBe(false);
    expect(C.conventionsRequises('non', 'a@exemple.invalid')).toBe(false);
    expect(C.conventionsRequises('', 'a@exemple.invalid')).toBe(false);
    expect(C.conventionsRequises('oui', 'a@exemple.invalid')).toBe(true);
    expect(C.conventionsRequises(' OUI ', 'a@exemple.invalid')).toBe(true);
    expect(C.conventionsRequises('oui', 'Contact@Verticy.fr')).toBe(false);
  });
  it('textes de test : refusés par défaut, autorisés seulement par « oui »', () => {
    expect(C.textesTestAutorises(undefined)).toBe(false);
    expect(C.textesTestAutorises('non')).toBe(false);
    expect(C.textesTestAutorises('oui')).toBe(true);
  });
});

describe('conventionsManquantes (garde commune)', () => {
  const u = { id: 'u1', email: 'a@exemple.invalid' };
  const sb = ({ pret = true, manq = [], errPret = null, errManq = null } = {}) => ({
    rpc: vi.fn(async (nom) =>
      nom === 'conventions_pret'
        ? { data: errPret ? null : pret, error: errPret }
        : { data: errManq ? null : manq, error: errManq }
    ),
  });
  it('documents à signer => refus ; plus rien à signer => ouvert', async () => {
    expect(await C.conventionsManquantes(sb({ manq: [{}] }), u, 'oui', 'essai')).toBe(true);
    expect(await C.conventionsManquantes(sb({ manq: [] }), u, 'oui', 'essai')).toBe(false);
  });
  it('erreur de lecture (pret ou manquantes) = refus, jamais ouvert par erreur', async () => {
    expect(
      await C.conventionsManquantes(sb({ errPret: { message: 'x' } }), u, 'oui', 'essai')
    ).toBe(true);
    expect(
      await C.conventionsManquantes(sb({ errManq: { message: 'x' } }), u, 'oui', 'essai')
    ).toBe(true);
  });
  it('textes non publiés (pret faux) ou réponse inattendue = refus', async () => {
    expect(await C.conventionsManquantes(sb({ pret: false }), u, 'oui', 'essai')).toBe(true);
    const bizarre = {
      rpc: async (n) =>
        n === 'conventions_pret' ? { data: true, error: null } : { data: null, error: null },
    };
    expect(await C.conventionsManquantes(bizarre, u, 'oui', 'essai')).toBe(true);
  });
  it('parcours inconnu = refus sans interroger la base', async () => {
    const b = sb({ manq: [] });
    expect(await C.conventionsManquantes(b, u, 'oui', 'autre')).toBe(true);
    expect(b.rpc).not.toHaveBeenCalled();
  });
  it('interrupteur éteint ou administrateur : aucune lecture, jamais de refus', async () => {
    const b = sb({ manq: [{}] });
    expect(await C.conventionsManquantes(b, u, undefined, 'essai')).toBe(false);
    expect(
      await C.conventionsManquantes(b, { id: 'a', email: 'contact@verticy.fr' }, 'oui', 'essai')
    ).toBe(false);
    expect(b.rpc).not.toHaveBeenCalled();
  });
  it('le parcours et le compte sont transmis à la base', async () => {
    const b = sb({ manq: [] });
    await C.conventionsManquantes(b, u, 'oui', 'abonnement');
    expect(b.rpc).toHaveBeenCalledWith('conventions_manquantes', {
      p_user_id: 'u1',
      p_parcours: 'abonnement',
    });
  });
});

describe('ipClient / traceValide / validerDemande / sha256Hex', () => {
  const h = (o) => ({ get: (k) => o[k.toLowerCase()] ?? null });
  it('IP = 1re valeur de x-forwarded-for, nettoyée ; absente = null', () => {
    expect(C.ipClient(h({ 'x-forwarded-for': ' 203.0.113.7 , 10.0.0.1' }))).toBe('203.0.113.7');
    expect(C.ipClient(h({}))).toBeNull();
    expect(C.ipClient(h({ 'x-forwarded-for': ' ' }))).toBeNull();
  });
  it('agent borné à 400 caractères', () => {
    expect(C.agentClient(h({ 'user-agent': 'x'.repeat(900) })).length).toBe(400);
    expect(C.agentClient(h({}))).toBeNull();
  });
  it('tracé : PNG base64 borné, rien d’autre', () => {
    expect(C.traceValide(TRACE)).toBe(true);
    expect(C.traceValide('data:image/jpeg;base64,' + 'A'.repeat(50))).toBe(false);
    expect(C.traceValide('data:image/png;base64,<script>' + 'A'.repeat(50))).toBe(false);
    expect(C.traceValide('data:image/png;base64,AAAA')).toBe(false); // trop court : tracé vide
    expect(C.traceValide('data:image/png;base64,' + 'A'.repeat(C.TRACE_MAX))).toBe(false);
    expect(C.traceValide(null)).toBe(false);
    expect(C.traceValide(42)).toBe(false);
  });
  it('validerDemande : acceptation explicite, tracé, documents bien formés', () => {
    const doc = [{ document_id: 'd1', empreinte: 'e1' }];
    expect(C.validerDemande({ accepte: true, trace: TRACE, documents: doc }).ok).toBe(true);
    expect(C.validerDemande({ trace: TRACE, documents: doc }).error).toBe(
      'acceptation_explicite_requise'
    );
    expect(C.validerDemande({ accepte: 'true', trace: TRACE, documents: doc }).error).toBe(
      'acceptation_explicite_requise'
    );
    expect(C.validerDemande({ accepte: true, documents: doc }).error).toBe('trace_invalide');
    expect(C.validerDemande({ accepte: true, trace: TRACE, documents: [] }).error).toBe(
      'documents_invalides'
    );
    expect(
      C.validerDemande({ accepte: true, trace: TRACE, documents: [{ document_id: 1 }] }).error
    ).toBe('documents_invalides');
    expect(C.validerDemande({ accepte: true, trace: TRACE, documents: 'x' }).error).toBe(
      'documents_invalides'
    );
  });
  it('SHA-256 identique à Node', async () => {
    expect(await C.sha256Hex('TEXTE DE TEST é')).toBe(sha('TEXTE DE TEST é'));
  });
});

// ─── Edge Functions sur base simulée ───
const DOCS = () => [
  {
    id: 'doc-essai',
    type: 'essai',
    version: 1,
    titre: 'Convention d’essai',
    texte: 'TEXTE DE TEST essai',
    est_test: false,
    en_vigueur: true,
  },
  {
    id: 'doc-abo',
    type: 'abonnement',
    version: 1,
    titre: 'Convention d’abonnement',
    texte: 'TEXTE DE TEST abo',
    est_test: false,
    en_vigueur: true,
  },
  {
    id: 'doc-charte',
    type: 'charte',
    version: 1,
    titre: 'Charte',
    texte: 'TEXTE DE TEST charte',
    est_test: false,
    en_vigueur: true,
  },
  {
    id: 'doc-dpa',
    type: 'dpa',
    version: 1,
    titre: 'DPA',
    texte: 'TEXTE DE TEST dpa',
    est_test: false,
    en_vigueur: true,
  },
];
const TYPES = { essai: ['essai', 'charte', 'dpa'], abonnement: ['abonnement', 'charte', 'dpa'] };

function creerBase() {
  const docs = DOCS().map((d) => ({ ...d, empreinte: sha(d.texte) }));
  return {
    users: {},
    docs,
    acceptations: [],
    complets: {},
    appels: [],
    rpcErreur: null,
    lectureTexteErreur: false,
    metaEcrites: [],
    userData: {},
    corrompreTexte: null,
  };
}
function faux(db) {
  const manquantes = (uid, parcours) =>
    db.docs
      .filter((d) => d.en_vigueur && (TYPES[parcours] || []).includes(d.type))
      .filter((d) => !db.acceptations.some((a) => a.user_id === uid && a.document_id === d.id))
      .map((d) => ({
        document_id: d.id,
        type: d.type,
        version: d.version,
        titre: d.titre,
        empreinte: d.empreinte,
        est_test: d.est_test,
      }));
  class Q {
    constructor(t) {
      this.t = t;
      this.f = {};
      this.ids = null;
    }
    select() {
      return this;
    }
    eq(k, v) {
      this.f[k] = v;
      return this;
    }
    in(_k, v) {
      this.ids = v;
      return this;
    }
    limit() {
      return this;
    }
    async maybeSingle() {
      return { data: null, error: null };
    }
    then(res, rej) {
      let r;
      if (this.t === 'conventions_documents') {
        r = db.lectureTexteErreur
          ? { data: null, error: { message: 'boom' } }
          : {
              data: db.docs
                .filter((d) => this.ids.includes(d.id))
                .map((d) => ({ id: d.id, texte: db.corrompreTexte ?? d.texte })),
              error: null,
            };
      } else if (this.t === 'user_data') {
        r = { data: db.userData[this.f.user_id] ? [db.userData[this.f.user_id]] : [], error: null };
      } else r = { data: [], error: null };
      return Promise.resolve(r).then(res, rej);
    }
    upsert() {
      return Promise.resolve({ error: null });
    }
  }
  return {
    from: (t) => new Q(t),
    rpc: async (nom, args) => {
      db.appels.push({ nom, args });
      if (db.rpcErreur === nom || db.rpcErreur === '*')
        return { data: null, error: { message: 'boom', code: 'XX' } };
      if (nom === 'coordonnees_completes')
        return { data: db.complets[args.p_user_id] === true, error: null };
      if (nom === 'conventions_pret') {
        const req = TYPES[args.p_parcours];
        return {
          data: !!req && req.every((t) => db.docs.some((d) => d.en_vigueur && d.type === t)),
          error: null,
        };
      }
      if (nom === 'conventions_manquantes')
        return { data: manquantes(args.p_user_id, args.p_parcours), error: null };
      if (nom === 'convention_accepter') {
        const d = db.docs.find((x) => x.id === args.p_document_id);
        if (!d || !d.en_vigueur || d.empreinte !== args.p_empreinte_vue)
          return { data: null, error: { message: 'convention_obsolete', code: 'P0001' } };
        db.acceptations.push({
          user_id: args.p_user_id,
          document_id: d.id,
          ip: args.p_ip,
          user_agent: args.p_user_agent,
          trace: args.p_trace,
          empreinte: d.empreinte,
        });
        return { data: db.acceptations.length, error: null };
      }
      return { data: null, error: { message: 'rpc inconnue' } };
    },
    auth: {
      getUser: async (token) => {
        const u = db.users[token];
        return u
          ? {
              data: { user: { id: token, email: u.email, app_metadata: u.app_metadata ?? {} } },
              error: null,
            }
          : { data: { user: null }, error: { message: 'bad' } };
      },
      admin: {
        getUserById: async (id) => ({
          data: {
            user: { id, email: db.users[id].email, app_metadata: db.users[id].app_metadata ?? {} },
          },
          error: null,
        }),
        updateUserById: async (id, a) => {
          db.metaEcrites.push({ id, ...a });
          return { data: {}, error: null };
        },
      },
    },
  };
}
let env;
async function charger(chemin, db) {
  vi.resetModules();
  let h = null;
  globalThis.Deno = {
    env: {
      get: (k) =>
        ({
          SUPABASE_URL: 'https://x.supabase.co',
          SUPABASE_SERVICE_ROLE_KEY: 'service-fictive',
          ...env,
        })[k],
    },
    serve: (fn) => {
      h = fn;
    },
  };
  vi.doMock('https://esm.sh/@supabase/supabase-js@2', () => ({ createClient: () => faux(db) }));
  await import(/* @vite-ignore */ chemin);
  return h;
}
const appel = async (h, token, corps, entetes = {}) => {
  const r = await h(
    new Request('http://local/fn', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(token ? { authorization: 'Bearer ' + token } : {}),
        ...entetes,
      },
      body: JSON.stringify(corps),
    })
  );
  return { statut: r.status, corps: await r.json() };
};
const demandeComplete = (db, parcours, extra = {}) => ({
  action: 'accepter',
  parcours,
  accepte: true,
  trace: TRACE,
  documents: db.docs
    .filter((d) => TYPES[parcours].includes(d.type))
    .map((d) => ({ document_id: d.id, empreinte: d.empreinte })),
  ...extra,
});

describe('conventions-client (Edge Function)', () => {
  let db, h;
  beforeEach(async () => {
    env = { CONVENTIONS_OBLIGATOIRES: 'oui' };
    db = creerBase();
    db.users.tok1 = { email: 'marie@exemple.invalid' };
    db.users.tok2 = { email: 'paul@exemple.invalid' };
    db.users.tokp = { email: 'p@exemple.invalid', app_metadata: { role: 'patient' } };
    db.users.tokadm = { email: 'contact@verticy.fr' };
    h = await charger(FN, db);
  });
  it('sans jeton 401, jeton faux 401, compte patient 403 : la base n’est pas touchée', async () => {
    expect((await appel(h, null, { action: 'lire', parcours: 'essai' })).statut).toBe(401);
    expect((await appel(h, 'faux', { action: 'lire', parcours: 'essai' })).statut).toBe(401);
    expect((await appel(h, 'tokp', { action: 'lire', parcours: 'essai' })).statut).toBe(403);
    expect(db.appels).toHaveLength(0);
  });
  it('action ou parcours inconnus : 400', async () => {
    expect((await appel(h, 'tok1', { action: 'x', parcours: 'essai' })).statut).toBe(400);
    expect((await appel(h, 'tok1', { action: 'lire', parcours: 'pirate' })).statut).toBe(400);
    expect((await appel(h, 'tok1', { action: 'lire' })).statut).toBe(400);
  });
  it('lire (essai) : 3 documents à signer avec leur texte, empreinte vérifiée', async () => {
    const r = await appel(h, 'tok1', { action: 'lire', parcours: 'essai' });
    expect(r.statut).toBe(200);
    expect(r.corps).toMatchObject({ ok: true, obligatoire: true, completes: false });
    expect(r.corps.a_signer.map((d) => d.type)).toEqual(['essai', 'charte', 'dpa']);
    for (const d of r.corps.a_signer) {
      expect(d.texte).toMatch(/^TEXTE DE TEST/);
      expect(d.empreinte).toBe(sha(d.texte));
    }
  });
  it('lire (abonnement) : abonnement + charte + DPA, pas la convention d’essai', async () => {
    const r = await appel(h, 'tok1', { action: 'lire', parcours: 'abonnement' });
    expect(r.corps.a_signer.map((d) => d.type).sort()).toEqual(['abonnement', 'charte', 'dpa']);
  });
  it('lire : interrupteur éteint ou administrateur => rien servi, rien lu', async () => {
    env = {};
    h = await charger(FN, db);
    let r = await appel(h, 'tok1', { action: 'lire', parcours: 'essai' });
    expect(r.corps).toEqual({ ok: true, obligatoire: false, completes: true, a_signer: [] });
    env = { CONVENTIONS_OBLIGATOIRES: 'oui' };
    h = await charger(FN, db);
    r = await appel(h, 'tokadm', { action: 'lire', parcours: 'essai' });
    expect(r.corps.obligatoire).toBe(false);
    expect(r.corps.a_signer).toEqual([]);
    expect(db.appels).toHaveLength(0);
  });
  it('TEXTE DE TEST : jamais servi ni accepté sans l’autorisation explicite', async () => {
    db.docs[0].est_test = true;
    let r = await appel(h, 'tok1', { action: 'lire', parcours: 'essai' });
    expect(r.statut).toBe(403);
    expect(r.corps.error).toBe('textes_de_test_interdits');
    expect(JSON.stringify(r.corps)).not.toMatch(/TEXTE DE TEST/);
    r = await appel(h, 'tok1', demandeComplete(db, 'essai'));
    expect(r.statut).toBe(403);
    expect(db.acceptations).toHaveLength(0);
    env = { CONVENTIONS_OBLIGATOIRES: 'oui', CONVENTIONS_AUTORISER_TEXTES_TEST: 'oui' };
    h = await charger(FN, db);
    expect((await appel(h, 'tok1', { action: 'lire', parcours: 'essai' })).statut).toBe(200);
  });
  it('textes non publiés ou lecture en panne : pas de réponse ouverte', async () => {
    db.docs = db.docs.filter((d) => d.type !== 'dpa');
    expect((await appel(h, 'tok1', { action: 'lire', parcours: 'essai' })).statut).toBe(503);
    db = creerBase();
    db.users.tok1 = { email: 'marie@exemple.invalid' };
    h = await charger(FN, db);
    db.rpcErreur = 'conventions_manquantes';
    expect((await appel(h, 'tok1', { action: 'lire', parcours: 'essai' })).statut).toBe(500);
    db.rpcErreur = null;
    db.lectureTexteErreur = true;
    expect((await appel(h, 'tok1', { action: 'lire', parcours: 'essai' })).statut).toBe(500);
  });
  it('texte en base qui ne correspond plus à l’empreinte : rien n’est servi', async () => {
    db.corrompreTexte = 'TEXTE ALTÉRÉ';
    const r = await appel(h, 'tok1', { action: 'lire', parcours: 'essai' });
    expect(r.statut).toBe(500);
    expect(r.corps.error).toBe('texte_incoherent');
    expect(JSON.stringify(r.corps)).not.toMatch(/ALTÉRÉ/);
  });
  it('accepter complet : écrit pour SON compte, IP = 1re valeur x-forwarded-for, agent du serveur, puis plus rien à signer', async () => {
    const r = await appel(
      h,
      'tok1',
      demandeComplete(db, 'essai', { ip: '6.6.6.6', user_id: 'pirate', p_ip: '6.6.6.6' }),
      {
        'x-forwarded-for': '203.0.113.7, 10.0.0.1',
        'user-agent': 'NavigateurFictif/1.0',
      }
    );
    expect(r.statut).toBe(200);
    expect(db.acceptations).toHaveLength(3);
    for (const a of db.acceptations) {
      expect(a.user_id).toBe('tok1');
      expect(a.ip).toBe('203.0.113.7');
      expect(a.user_agent).toBe('NavigateurFictif/1.0');
      expect(a.trace).toBe(TRACE);
    }
    const lire = await appel(h, 'tok1', { action: 'lire', parcours: 'essai' });
    expect(lire.corps).toMatchObject({ completes: true, a_signer: [] });
    // un autre praticien n'est pas concerné par cette signature
    expect(
      (await appel(h, 'tok2', { action: 'lire', parcours: 'essai' })).corps.a_signer
    ).toHaveLength(3);
  });
  it('accepter : sans case explicite, sans tracé ou tracé non PNG => 422, aucune écriture', async () => {
    for (const extra of [
      { accepte: false },
      { accepte: undefined },
      { trace: undefined },
      { trace: 'data:text/html;base64,AAAA' + 'A'.repeat(40) },
    ]) {
      const r = await appel(h, 'tok1', demandeComplete(db, 'essai', extra));
      expect(r.statut).toBe(422);
    }
    expect(db.acceptations).toHaveLength(0);
  });
  it('accepter : un document manquant dans la demande => 422 acceptation_incomplete, rien d’écrit (tout ou rien)', async () => {
    const d = demandeComplete(db, 'essai');
    d.documents = d.documents.slice(0, 2);
    const r = await appel(h, 'tok1', d);
    expect(r.statut).toBe(422);
    expect(r.corps.error).toBe('acceptation_incomplete');
    expect(db.acceptations).toHaveLength(0);
  });
  it('accepter : empreinte périmée (texte republié entre-temps) => 409, rien d’écrit', async () => {
    const d = demandeComplete(db, 'essai');
    d.documents[0].empreinte = sha('ancien texte');
    const r = await appel(h, 'tok1', d);
    expect(r.statut).toBe(409);
    expect(r.corps.error).toBe('convention_obsolete');
    expect(db.acceptations).toHaveLength(0);
  });
  it('accepter : un document hors parcours ou inventé dans la demande n’est jamais enregistré', async () => {
    const d = demandeComplete(db, 'essai');
    d.documents.push(
      { document_id: 'doc-abo', empreinte: sha('TEXTE DE TEST abo') },
      { document_id: 'inventé', empreinte: 'x' }
    );
    const r = await appel(h, 'tok1', d);
    expect(r.statut).toBe(200);
    expect(db.acceptations.map((a) => a.document_id).sort()).toEqual([
      'doc-charte',
      'doc-dpa',
      'doc-essai',
    ]);
  });
  it('accepter : interrupteur éteint => 409, rien d’écrit', async () => {
    env = {};
    h = await charger(FN, db);
    const r = await appel(h, 'tok1', demandeComplete(db, 'essai'));
    expect(r.statut).toBe(409);
    expect(db.acceptations).toHaveLength(0);
  });
  it('échec base à l’écriture : 500 sans détail interne', async () => {
    db.rpcErreur = 'convention_accepter';
    const r = await appel(h, 'tok1', demandeComplete(db, 'essai'));
    expect(r.statut).toBe(500);
    expect(JSON.stringify(r.corps)).not.toMatch(/boom|XX/);
  });
  it('accepter deux fois : idempotent côté serveur (plus rien à signer => ok sans nouvelle écriture)', async () => {
    await appel(h, 'tok1', demandeComplete(db, 'essai'));
    const n = db.acceptations.length;
    const r = await appel(h, 'tok1', demandeComplete(db, 'essai'));
    expect(r.statut).toBe(200);
    expect(db.acceptations).toHaveLength(n);
  });
});

describe('start-trial : refus sans conventions (après les coordonnées)', () => {
  let db;
  beforeEach(() => {
    env = { CONVENTIONS_OBLIGATOIRES: 'oui' };
    db = creerBase();
    db.users.tok1 = { email: 'marie@exemple.invalid' };
    db.users.tokadm = { email: 'contact@verticy.fr' };
  });
  const signer = (uid, parcours) => {
    for (const d of db.docs.filter((x) => TYPES[parcours].includes(x.type)))
      db.acceptations.push({ user_id: uid, document_id: d.id });
  };
  it('interrupteur allumé + conventions non signées : 403, aucun essai écrit', async () => {
    const h = await charger('../supabase/functions/start-trial/index.ts', db);
    const r = await appel(h, 'tok1', {});
    expect(r.statut).toBe(403);
    expect(r.corps.error).toBe('conventions_manquantes');
    expect(db.metaEcrites).toHaveLength(0);
  });
  it('signées : l’essai démarre', async () => {
    signer('tok1', 'essai');
    const h = await charger('../supabase/functions/start-trial/index.ts', db);
    expect((await appel(h, 'tok1', {})).statut).toBe(200);
    expect(db.metaEcrites).toHaveLength(1);
  });
  it('les documents de l’abonnement ne suffisent pas pour l’essai (convention d’essai manquante)', async () => {
    signer('tok1', 'abonnement');
    db.acceptations.push({ user_id: 'tok1', document_id: 'doc-charte' });
    const h = await charger('../supabase/functions/start-trial/index.ts', db);
    expect((await appel(h, 'tok1', {})).statut).toBe(403);
  });
  it('la signature d’un autre compte ne compte pas', async () => {
    signer('tok2', 'essai');
    const h = await charger('../supabase/functions/start-trial/index.ts', db);
    expect((await appel(h, 'tok1', {})).statut).toBe(403);
  });
  it('interrupteur éteint : comportement historique, aucune lecture des conventions', async () => {
    env = {};
    const h = await charger('../supabase/functions/start-trial/index.ts', db);
    expect((await appel(h, 'tok1', {})).statut).toBe(200);
    expect(db.appels).toHaveLength(0);
  });
  it('administrateur exempté même interrupteur allumé', async () => {
    const h = await charger('../supabase/functions/start-trial/index.ts', db);
    expect((await appel(h, 'tokadm', {})).statut).toBe(200);
  });
  it('erreur de lecture = refus (jamais ouvert par erreur)', async () => {
    db.rpcErreur = 'conventions_manquantes';
    const h = await charger('../supabase/functions/start-trial/index.ts', db);
    expect((await appel(h, 'tok1', {})).statut).toBe(403);
    expect(db.metaEcrites).toHaveLength(0);
  });
  it('ordre : coordonnées d’abord, conventions ensuite', async () => {
    env = { CONVENTIONS_OBLIGATOIRES: 'oui', COORDONNEES_OBLIGATOIRES: 'oui' };
    let h = await charger('../supabase/functions/start-trial/index.ts', db);
    expect((await appel(h, 'tok1', {})).corps.error).toBe('coordonnees_manquantes');
    db.complets.tok1 = true;
    h = await charger('../supabase/functions/start-trial/index.ts', db);
    expect((await appel(h, 'tok1', {})).corps.error).toBe('conventions_manquantes');
    signer('tok1', 'essai');
    h = await charger('../supabase/functions/start-trial/index.ts', db);
    expect((await appel(h, 'tok1', {})).statut).toBe(200);
  });
});

describe('prepare-module-change : refus sans conventions avant tout paiement', () => {
  const CORPS = { planIdx: 0, modules: ['postural'], isAnnuel: false };
  let db;
  beforeEach(() => {
    env = { CONVENTIONS_OBLIGATOIRES: 'oui' };
    db = creerBase();
    db.users.tok1 = { email: 'marie@exemple.invalid' };
  });
  it('non signées : 403 conventions_manquantes', async () => {
    const h = await charger('../supabase/functions/prepare-module-change/index.ts', db);
    const r = await appel(h, 'tok1', CORPS);
    expect(r.statut).toBe(403);
    expect(r.corps.error).toBe('conventions_manquantes');
  });
  it('le parcours est « abonnement » : la convention d’essai signée ne suffit pas', async () => {
    for (const id of ['doc-essai', 'doc-charte', 'doc-dpa'])
      db.acceptations.push({ user_id: 'tok1', document_id: id });
    const h = await charger('../supabase/functions/prepare-module-change/index.ts', db);
    expect((await appel(h, 'tok1', CORPS)).corps.error).toBe('conventions_manquantes');
    const m = db.appels.find((a) => a.nom === 'conventions_manquantes');
    expect(m.args.p_parcours).toBe('abonnement');
  });
  it('signées ou éteint : la garde ne bloque pas', async () => {
    for (const id of ['doc-abo', 'doc-charte', 'doc-dpa'])
      db.acceptations.push({ user_id: 'tok1', document_id: id });
    let h = await charger('../supabase/functions/prepare-module-change/index.ts', db);
    expect((await appel(h, 'tok1', CORPS)).corps.error).not.toBe('conventions_manquantes');
    env = {};
    const db2 = creerBase();
    db2.users.tok1 = { email: 'marie@exemple.invalid' };
    h = await charger('../supabase/functions/prepare-module-change/index.ts', db2);
    expect((await appel(h, 'tok1', CORPS)).corps.error).not.toBe('conventions_manquantes');
    expect(db2.appels).toHaveLength(0);
  });
  it('erreur de lecture = refus', async () => {
    db.rpcErreur = '*';
    const h = await charger('../supabase/functions/prepare-module-change/index.ts', db);
    expect((await appel(h, 'tok1', CORPS)).statut).toBe(403);
  });
});
