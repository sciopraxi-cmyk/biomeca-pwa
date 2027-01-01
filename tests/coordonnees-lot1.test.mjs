// Lot 1 « coordonnées obligatoires » — logique pure, Edge Functions (base simulée), webhook (rattachement), écran (js/coordonnees.js).
// Aucune donnée réelle : comptes et coordonnées fictifs. Les attaques sur la vraie base sont dans
// supabase/tests/coordonnees-clients-verticy.test.sql.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import * as C from '../supabase/functions/_shared/coordonnees-v1.ts';

const lire = (f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const VALIDE = {
  statut: 'liberal',
  prenom: 'Marie',
  nom_famille: 'Dupont',
  adresse: '1 rue Fictive',
  code_postal: '75001',
  ville: 'Paris',
  pays: 'FR',
  telephone: '01 02 03 04 05',
  siret: '73282932000074',
};

describe('validerCoordonnees', () => {
  it('libéral complet : valeurs nettoyées, pas de raison sociale', () => {
    const r = C.validerCoordonnees({
      ...VALIDE,
      raison_sociale: 'ignorée',
      siret: '732 829 320 00074',
    });
    expect(r.ok).toBe(true);
    expect(r.valeurs.siret).toBe('73282932000074');
    expect(r.valeurs.raison_sociale).toBeNull();
    expect(r.valeurs.tva_intracom).toBeNull();
  });
  it('société : raison sociale obligatoire, TVA facultative et normalisée', () => {
    const sans = C.validerCoordonnees({ ...VALIDE, statut: 'societe' });
    expect(sans.ok).toBe(false);
    expect(Object.keys(sans.champs)).toEqual(['raison_sociale']);
    const ok = C.validerCoordonnees({
      ...VALIDE,
      statut: 'societe',
      raison_sociale: 'Cabinet Fictif SAS',
      tva_intracom: 'fr 12 345678901',
    });
    expect(ok.ok).toBe(true);
    expect(ok.valeurs.tva_intracom).toBe('FR12345678901');
  });
  it('particulier / statut absent refusé', () => {
    expect(C.validerCoordonnees({ ...VALIDE, statut: 'particulier' }).champs.statut).toBeTruthy();
    expect(C.validerCoordonnees({ ...VALIDE, statut: undefined }).champs.statut).toBeTruthy();
  });
  it('chaque champ obligatoire vide est signalé', () => {
    for (const k of [
      'prenom',
      'nom_famille',
      'adresse',
      'code_postal',
      'ville',
      'telephone',
      'siret',
    ]) {
      const r = C.validerCoordonnees({ ...VALIDE, [k]: '   ' });
      expect(r.ok, k).toBe(false);
      expect(r.champs[k], k).toBeTruthy();
    }
  });
  it('SIRET : 14 chiffres et clé de Luhn', () => {
    expect(C.siretValide('73282932000074')).toBe(true);
    expect(C.siretValide('73282932000075')).toBe(false);
    expect(C.siretValide('1234')).toBe(false);
    expect(C.siretValide('7328293200007A')).toBe(false);
    expect(C.siretValide('35600000000048')).toBe(true); // La Poste : exception connue
  });
  it('code postal français 5 chiffres ; étranger libre ; téléphone 8 à 15 chiffres', () => {
    expect(
      C.validerCoordonnees({ ...VALIDE, code_postal: '7500' }).champs.code_postal
    ).toBeTruthy();
    expect(C.validerCoordonnees({ ...VALIDE, pays: 'BE', code_postal: '1000' }).ok).toBe(true);
    expect(C.validerCoordonnees({ ...VALIDE, telephone: '12' }).champs.telephone).toBeTruthy();
    expect(
      C.validerCoordonnees({ ...VALIDE, telephone: 'abc0102030405' }).champs.telephone
    ).toBeTruthy();
    expect(C.validerCoordonnees({ ...VALIDE, telephone: '+33 1 02 03 04 05' }).ok).toBe(true);
  });
  it('entrée absurde : aucun plantage', () => {
    for (const x of [null, undefined, 42, 'x', [], { statut: {} }])
      expect(C.validerCoordonnees(x).ok).toBe(false);
  });
  it('TVA mal formée refusée', () => {
    expect(
      C.validerCoordonnees({ ...VALIDE, tva_intracom: '12-34' }).champs.tva_intracom
    ).toBeTruthy();
  });
});

describe('interrupteur et garde serveur', () => {
  it('coordonneesRequises : éteint par défaut, allumé seulement par « oui », admin jamais', () => {
    expect(C.coordonneesRequises(undefined, 'a@exemple.invalid')).toBe(false);
    expect(C.coordonneesRequises('non', 'a@exemple.invalid')).toBe(false);
    expect(C.coordonneesRequises('', 'a@exemple.invalid')).toBe(false);
    expect(C.coordonneesRequises('oui', 'a@exemple.invalid')).toBe(true);
    expect(C.coordonneesRequises(' OUI ', 'a@exemple.invalid')).toBe(true);
    expect(C.coordonneesRequises('oui', 'Contact@Verticy.fr')).toBe(false);
  });
  it('coordonneesManquantes : refus si incomplet ou si la lecture échoue (jamais ouvert par erreur)', async () => {
    const sb = (data, error = null) => ({ rpc: vi.fn(async () => ({ data, error })) });
    const u = { id: 'u1', email: 'a@exemple.invalid' };
    expect(await C.coordonneesManquantes(sb(false), u, 'oui')).toBe(true);
    expect(await C.coordonneesManquantes(sb(null, { message: 'x' }), u, 'oui')).toBeTruthy();
    expect(await C.coordonneesManquantes(sb(true), u, 'oui')).toBe(false);
    const eteint = sb(false);
    expect(await C.coordonneesManquantes(eteint, u, undefined)).toBe(false);
    expect(eteint.rpc).not.toHaveBeenCalled();
    const admin = sb(false);
    expect(
      await C.coordonneesManquantes(admin, { id: 'a', email: 'contact@verticy.fr' }, 'oui')
    ).toBe(false);
    expect(admin.rpc).not.toHaveBeenCalled();
  });
});

// ─── Edge Functions sur base simulée ───
function creerBase() {
  return {
    users: {},
    complets: {},
    fiches: {},
    appels: [],
    rpcErreur: false,
    metaEcrites: [],
    userData: {},
  };
}
function faux(db) {
  class Q {
    constructor(t) {
      this.t = t;
      this.f = {};
    }
    select() {
      return this;
    }
    eq(k, v) {
      this.f[k] = v;
      return this;
    }
    limit() {
      return this;
    }
    async maybeSingle() {
      if (this.t === 'clients_verticy')
        return { data: db.fiches[this.f.user_id] ?? null, error: null };
      return { data: null, error: null };
    }
    then(res, rej) {
      const lignes =
        this.t === 'user_data'
          ? db.userData[this.f.user_id]
            ? [db.userData[this.f.user_id]]
            : []
          : [];
      return Promise.resolve({ data: lignes, error: null }).then(res, rej);
    }
    upsert() {
      return Promise.resolve({ error: null });
    }
  }
  return {
    from: (t) => new Q(t),
    rpc: async (nom, args) => {
      db.appels.push({ nom, args });
      if (db.rpcErreur) return { data: null, error: { message: 'boom', code: 'XX' } };
      if (nom === 'coordonnees_completes')
        return { data: db.complets[args.p_user_id] === true, error: null };
      if (nom === 'coordonnees_enregistrer') {
        db.complets[args.p_user_id] = true;
        db.fiches[args.p_user_id] = { ...args.p_d };
        return { data: 'fiche-1', error: null };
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
let interrupteur;
async function charger(chemin, db) {
  vi.resetModules();
  let h = null;
  globalThis.Deno = {
    env: {
      get: (k) =>
        ({
          SUPABASE_URL: 'https://x.supabase.co',
          SUPABASE_SERVICE_ROLE_KEY: 'service-fictive',
          COORDONNEES_OBLIGATOIRES: interrupteur,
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
const appel = async (h, token, corps) => {
  const r = await h(
    new Request('http://local/fn', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(token ? { authorization: 'Bearer ' + token } : {}),
      },
      body: JSON.stringify(corps),
    })
  );
  return { statut: r.status, corps: await r.json() };
};

describe('coordonnees-client (Edge Function)', () => {
  let db, h;
  beforeEach(async () => {
    interrupteur = 'oui';
    db = creerBase();
    db.users.tok1 = { email: 'marie@exemple.invalid' };
    db.users.tokp = { email: 'p@exemple.invalid', app_metadata: { role: 'patient' } };
    db.users.tokadm = { email: 'contact@verticy.fr' };
    h = await charger('../supabase/functions/coordonnees-client/index.ts', db);
  });
  it('sans jeton 401, jeton faux 401, compte patient 403', async () => {
    expect((await appel(h, null, { action: 'lire' })).statut).toBe(401);
    expect((await appel(h, 'faux', { action: 'lire' })).statut).toBe(401);
    expect((await appel(h, 'tokp', { action: 'lire' })).statut).toBe(403);
    expect(db.appels).toHaveLength(0);
  });
  it('lire : incomplet + obligatoire quand l’interrupteur est allumé', async () => {
    const r = await appel(h, 'tok1', { action: 'lire' });
    expect(r.corps).toMatchObject({ ok: true, obligatoire: true, completes: false, donnees: null });
  });
  it('lire : interrupteur éteint => obligatoire faux ; admin => obligatoire faux', async () => {
    interrupteur = 'non';
    h = await charger('../supabase/functions/coordonnees-client/index.ts', db);
    expect((await appel(h, 'tok1', { action: 'lire' })).corps.obligatoire).toBe(false);
    interrupteur = 'oui';
    h = await charger('../supabase/functions/coordonnees-client/index.ts', db);
    expect((await appel(h, 'tokadm', { action: 'lire' })).corps.obligatoire).toBe(false);
  });
  it('enregistrer invalide : 422 avec les champs, AUCUNE écriture', async () => {
    const r = await appel(h, 'tok1', { action: 'enregistrer', donnees: { ...VALIDE, siret: '1' } });
    expect(r.statut).toBe(422);
    expect(r.corps.error).toBe('coordonnees_invalides');
    expect(Object.keys(r.corps.champs)).toEqual(['siret']);
    expect(db.appels.some((a) => a.nom === 'coordonnees_enregistrer')).toBe(false);
  });
  it('enregistrer valide : écrit pour SON compte avec son e-mail comme acteur, puis complet', async () => {
    const r = await appel(h, 'tok1', {
      action: 'enregistrer',
      donnees: { ...VALIDE, user_id: 'pirate', email: 'x@x' },
    });
    expect(r.statut).toBe(200);
    const w = db.appels.find((a) => a.nom === 'coordonnees_enregistrer');
    expect(w.args.p_user_id).toBe('tok1');
    expect(w.args.p_email).toBe('marie@exemple.invalid');
    expect(w.args.p_acteur).toBe('marie@exemple.invalid');
    expect(w.args.p_d.user_id).toBeUndefined();
    expect(w.args.p_d.siret).toBe('73282932000074');
    expect((await appel(h, 'tok1', { action: 'lire' })).corps.completes).toBe(true);
  });
  it('échec base à l’enregistrement : 500 sans détail interne', async () => {
    db.rpcErreur = true;
    const r = await appel(h, 'tok1', { action: 'enregistrer', donnees: VALIDE });
    expect(r.statut).toBe(500);
    expect(JSON.stringify(r.corps)).not.toMatch(/boom|XX/);
  });
  it('action inconnue 400', async () => {
    expect((await appel(h, 'tok1', { action: 'x' })).statut).toBe(400);
  });
});

describe('start-trial : refus sans coordonnées', () => {
  let db;
  beforeEach(() => {
    interrupteur = 'oui';
    db = creerBase();
    db.users.tok1 = { email: 'marie@exemple.invalid' };
    db.users.tokadm = { email: 'contact@verticy.fr' };
  });
  it('interrupteur allumé + incomplet : 403, aucun essai écrit', async () => {
    const h = await charger('../supabase/functions/start-trial/index.ts', db);
    const r = await appel(h, 'tok1', {});
    expect(r.statut).toBe(403);
    expect(r.corps.error).toBe('coordonnees_manquantes');
    expect(db.metaEcrites).toHaveLength(0);
  });
  it('interrupteur allumé + complet : l’essai démarre', async () => {
    db.complets.tok1 = true;
    const h = await charger('../supabase/functions/start-trial/index.ts', db);
    const r = await appel(h, 'tok1', {});
    expect(r.statut).toBe(200);
    expect(db.metaEcrites).toHaveLength(1);
  });
  it('interrupteur éteint : comportement historique (essai démarre sans coordonnées)', async () => {
    interrupteur = undefined;
    const h = await charger('../supabase/functions/start-trial/index.ts', db);
    expect((await appel(h, 'tok1', {})).statut).toBe(200);
    expect(db.appels).toHaveLength(0);
  });
  it('erreur de lecture de la base = refus (jamais ouvert par erreur)', async () => {
    db.rpcErreur = true;
    const h = await charger('../supabase/functions/start-trial/index.ts', db);
    expect((await appel(h, 'tok1', {})).statut).toBe(403);
    expect(db.metaEcrites).toHaveLength(0);
  });
});

describe('prepare-module-change : refus sans coordonnées avant tout paiement', () => {
  const CORPS = { planIdx: 0, modules: ['postural'], isAnnuel: false };
  it('interrupteur allumé + incomplet : 403 coordonnees_manquantes', async () => {
    interrupteur = 'oui';
    const db = creerBase();
    db.users.tok1 = { email: 'marie@exemple.invalid' };
    const h = await charger('../supabase/functions/prepare-module-change/index.ts', db);
    const r = await appel(h, 'tok1', CORPS);
    expect(r.statut).toBe(403);
    expect(r.corps.error).toBe('coordonnees_manquantes');
  });
  it('complet ou éteint : la garde ne bloque pas (la suite relève des autres règles)', async () => {
    interrupteur = 'oui';
    const db = creerBase();
    db.users.tok1 = { email: 'marie@exemple.invalid' };
    db.complets.tok1 = true;
    let h = await charger('../supabase/functions/prepare-module-change/index.ts', db);
    expect((await appel(h, 'tok1', CORPS)).corps.error).not.toBe('coordonnees_manquantes');
    interrupteur = undefined;
    const db2 = creerBase();
    db2.users.tok1 = { email: 'marie@exemple.invalid' };
    h = await charger('../supabase/functions/prepare-module-change/index.ts', db2);
    expect((await appel(h, 'tok1', CORPS)).corps.error).not.toBe('coordonnees_manquantes');
  });
});

// ─── Webhook : rattachement à une fiche déjà saisie ───
function chargerClientVerticyId(etat) {
  const src = lire('supabase/functions/stripe-webhook/index.ts');
  const debut = src.indexOf('async function clientVerticyId(');
  const fin = src.indexOf('async function enregistrerPaiement(');
  expect(debut).toBeGreaterThan(0);
  expect(fin).toBeGreaterThan(debut);
  const js = ts.transpileModule(src.slice(debut, fin), {
    compilerOptions: { target: 'ES2022' },
  }).outputText;
  class Q {
    constructor() {
      this.f = [];
      this.op = 'select';
    }
    select() {
      return this;
    }
    eq(k, v) {
      this.f.push([k, (r) => r[k] === v]);
      return this;
    }
    is(k, v) {
      this.f.push([k, (r) => (r[k] ?? null) === v]);
      return this;
    }
    limit() {
      return this;
    }
    insert(v) {
      this.op = 'insert';
      this.v = v;
      return this;
    }
    update(v) {
      this.op = 'update';
      this.v = v;
      return this;
    }
    filtrer() {
      return etat.fiches.filter((r) => this.f.every(([, fn]) => fn(r)));
    }
    async maybeSingle() {
      return { data: this.filtrer()[0] ?? null, error: null };
    }
    async single() {
      if (this.op === 'insert') {
        if (this.v.user_id && etat.fiches.some((r) => r.user_id === this.v.user_id))
          return { data: null, error: { code: '23505' } };
        const n = { id: 'nouvelle-' + (etat.fiches.length + 1), ...this.v };
        etat.fiches.push(n);
        return { data: n, error: null };
      }
      return { data: null, error: null };
    }
    then(res, rej) {
      if (this.op === 'update') this.filtrer().forEach((r) => Object.assign(r, this.v));
      return Promise.resolve({ error: null }).then(res, rej);
    }
  }
  const fabrique = new Function(
    'supabaseAdmin',
    'resolveUserIdByEmail',
    js + '\nreturn clientVerticyId;'
  );
  return fabrique({ from: () => new Q() }, async (mail) => etat.users[mail] ?? null);
}

describe('stripe-webhook : clientVerticyId avec coordonnées déjà saisies', () => {
  const adr = { line1: '9 rue Stripe', postal_code: '99999', city: 'Ailleurs', country: 'FR' };
  it('fiche saisie (user_id, sans cus_) : rattachée, coordonnées INTACTES, pas de doublon', async () => {
    const etat = {
      users: { 'marie@exemple.invalid': 'u1' },
      fiches: [
        {
          id: 'f1',
          user_id: 'u1',
          email: 'marie@exemple.invalid',
          adresse: '1 rue Fictive',
          stripe_customer_id: null,
        },
      ],
    };
    const id = await chargerClientVerticyId(etat)('cus_NEW1', 'Marie@Exemple.invalid', {
      nom: 'Nom Stripe',
      adresse: adr,
      telephone: '0600000000',
    });
    expect(id).toBe('f1');
    expect(etat.fiches).toHaveLength(1);
    expect(etat.fiches[0].stripe_customer_id).toBe('cus_NEW1');
    expect(etat.fiches[0].adresse).toBe('1 rue Fictive');
    expect(etat.fiches[0].nom).toBeUndefined();
  });
  it('fiche sans compte rattaché, même e-mail : rattachée au compte et au client Stripe', async () => {
    const etat = {
      users: { 'soc@exemple.invalid': 'u2' },
      fiches: [{ id: 'f2', user_id: null, email: 'soc@exemple.invalid', stripe_customer_id: null }],
    };
    expect(await chargerClientVerticyId(etat)('cus_NEW2', 'soc@exemple.invalid', {})).toBe('f2');
    expect(etat.fiches[0]).toMatchObject({ user_id: 'u2', stripe_customer_id: 'cus_NEW2' });
  });
  it('fiche déjà liée à un autre cus_ : réutilisée, jamais écrasée', async () => {
    const etat = {
      users: { 'a@exemple.invalid': 'u3' },
      fiches: [
        { id: 'f3', user_id: 'u3', email: 'a@exemple.invalid', stripe_customer_id: 'cus_OLD' },
      ],
    };
    expect(await chargerClientVerticyId(etat)('cus_NEW3', 'a@exemple.invalid', {})).toBe('f3');
    expect(etat.fiches[0].stripe_customer_id).toBe('cus_OLD');
  });
  it('client Stripe connu : fiche retrouvée par cus_ (historique)', async () => {
    const etat = {
      users: {},
      fiches: [
        { id: 'f4', user_id: null, email: 'b@exemple.invalid', stripe_customer_id: 'cus_X' },
      ],
    };
    expect(await chargerClientVerticyId(etat)('cus_X', 'b@exemple.invalid', {})).toBe('f4');
  });
  it('aucune fiche : créée avec l’adresse Stripe (comportement historique)', async () => {
    const etat = { users: { 'c@exemple.invalid': 'u5' }, fiches: [] };
    const id = await chargerClientVerticyId(etat)('cus_NEW5', 'c@exemple.invalid', {
      nom: 'C',
      adresse: adr,
    });
    expect(id).toBe('nouvelle-1');
    expect(etat.fiches[0]).toMatchObject({
      user_id: 'u5',
      code_postal: '99999',
      stripe_customer_id: 'cus_NEW5',
    });
  });
});

// ─── Écran : js/coordonnees.js + branchements ───
describe('écran « Vos coordonnées »', () => {
  const SRC = lire('js/coordonnees.js');
  function monter({ reponse, enLigne = true, lance = false }) {
    const appels = [];
    const ctx = {
      SUPA_URL: 'https://x.supabase.co',
      authFetch: async (url, opts) => {
        appels.push(JSON.parse(opts.body));
        if (lance) throw new Error('réseau');
        return reponse;
      },
      navigator: { onLine: enLigne },
      document: {
        getElementById: () => null,
        createElement: () => {
          throw new Error('aucune fenêtre ne devait s’ouvrir');
        },
      },
      console,
    };
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(SRC, ctx);
    return { C: ctx.Coordonnees, appels };
  }
  const rep = (corps, ok = true) => ({ ok, status: ok ? 200 : 500, json: async () => corps });
  it('interrupteur éteint : passe sans fenêtre', async () => {
    const { C: Co } = monter({ reponse: rep({ ok: true, obligatoire: false, completes: false }) });
    expect(await Co.verifier()).toBe(true);
  });
  it('coordonnées complètes : passe sans fenêtre', async () => {
    const { C: Co } = monter({ reponse: rep({ ok: true, obligatoire: true, completes: true }) });
    expect(await Co.verifier()).toBe(true);
  });
  it('panne réseau, réponse 500 ou hors connexion : on laisse passer (le serveur garde l’essai et le paiement)', async () => {
    expect(await monter({ reponse: null, lance: true }).C.verifier()).toBe(true);
    expect(await monter({ reponse: rep({}, false) }).C.verifier()).toBe(true);
    const hors = monter({ reponse: rep({}), enLigne: false });
    expect(await hors.C.verifier()).toBe(true);
    expect(hors.appels).toHaveLength(0);
  });
  it('incomplet + obligatoire : ouvre la fenêtre (ici DOM refusé => preuve qu’elle s’ouvre)', async () => {
    const { C: Co } = monter({
      reponse: rep({ ok: true, obligatoire: true, completes: false, donnees: null }),
    });
    await expect(Co.verifier()).rejects.toThrow(/fenêtre/);
  });
  it('branchements : script avant biomeca.js, préchargé hors ligne, contrôle avant le démarrage de l’essai', () => {
    const idx = lire('index.html');
    expect(idx.indexOf('js/coordonnees.js')).toBeGreaterThan(0);
    expect(idx.indexOf('js/coordonnees.js')).toBeLessThan(
      idx.indexOf('<script src="js/biomeca.js">')
    );
    expect(lire('service-worker.js')).toMatch(/'\.\/js\/coordonnees\.js'/);
    expect(lire('eslint.config.js')).toMatch(/'js\/coordonnees\.js'/);
    const bm = lire('js/biomeca.js');
    const hook = bm.indexOf('Coordonnees.verifier()');
    expect(hook).toBeGreaterThan(0);
    expect(bm).toMatch(
      /if \(!window\._coordonneesVerifiees && typeof Coordonnees !== 'undefined'\) \{/
    );
    expect(hook).toBeLessThan(bm.indexOf('tryStartTrial().then', hook));
    expect(bm).toMatch(/Coordonnees\.installerBloc\(\)/);
    expect(bm).toMatch(/_coordonneesVerifiees = false/); // remis à zéro à la déconnexion
  });
});
