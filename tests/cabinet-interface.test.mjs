// Cabinet de groupe (lot 2) — interface (js/cabinet.js) : rendu, contrôle d'accès à la connexion, branchements.
// Compte fictif uniquement. Le script est exécuté dans un bac à sable avec des bouchons (authFetch, supa, document).
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const lire = (f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const SRC = lire('js/cabinet.js');

function monter({ reponses = {}, reseauEnPanne = false } = {}) {
  const trace = { signOut: 0, clear: 0, fetchs: [], intervals: 0 };
  const elements = {
    'pwa-login-err': { style: {}, textContent: '' },
    'pwa-login': { style: {} },
    'biomeca-app': { style: { display: '' } },
    'pwa-login-btn': { style: {}, disabled: true, textContent: 'Connexion...' },
  };
  const ctx = {
    SUPA_URL: 'https://x.supabase.co',
    document: {
      getElementById: (id) => elements[id] || null,
      createElement: () => ({ style: {} }),
      body: { appendChild() {} },
    },
    authFetch: async (url) => {
      trace.fetchs.push(url);
      if (reseauEnPanne) throw new Error('réseau');
      const nom = url.split('/rpc/')[1];
      const rep = reponses[nom];
      return {
        ok: rep !== undefined,
        status: rep !== undefined ? 200 : 500,
        json: async () => rep,
      };
    },
    loadPwaSession: () => ({ token: 'jeton', refreshToken: 'rt' }),
    clearPwaSession: () => {
      trace.clear++;
    },
    supa: {
      signOut: async () => {
        trace.signOut++;
      },
    },
    setInterval: () => {
      trace.intervals++;
      return 1;
    },
    clearInterval: () => {},
    console,
  };
  vm.createContext(ctx);
  vm.runInContext(SRC, ctx);
  return { ctx, trace, elements };
}

const DROITS_SCM = {
  cabinet_id: 'c1',
  type: 'scm',
  taille: 4,
  role: 'proprietaire',
  acces_ouvert: true,
  peut_administrer: true,
  sieges: { cliniques_max: 4, remplacants_max: 2, cliniques_utilises: 2, remplacants_utilises: 1 },
  quota: null,
};

describe('Cabinet — rendu', () => {
  const { ctx } = monter();
  const C = ctx.Cabinet;

  it('propriétaire : sièges, liste des membres, formulaire, boutons d\u2019accès', () => {
    const h = C.htmlFenetre(DROITS_SCM, [
      {
        id: 'm0',
        email: 'scm@exemple.invalid',
        role: 'proprietaire',
        acces_ouvert: true,
        user_id: 'u0',
      },
      {
        id: 'm1',
        email: 't1@exemple.invalid',
        role: 'titulaire',
        acces_ouvert: true,
        user_id: 'u1',
      },
      {
        id: 'm2',
        email: 'r1@exemple.invalid',
        role: 'remplacant',
        acces_ouvert: false,
        user_id: null,
        jours: 70,
        quota_jours: 84,
      },
    ]);
    expect(h).toContain('SCM · formule 4 personnes');
    expect(h).toContain('2 / 4');
    expect(h).toContain('1 / 2');
    expect(h).toContain('t1@exemple.invalid');
    expect(h).toContain("cabinetBasculer('m1',false)"); // titulaire ouvert -> fermer
    expect(h).toContain("cabinetBasculer('m2',true)"); // remplaçant fermé -> ouvrir
    expect(h).not.toContain("cabinetBasculer('m0'"); // le propriétaire ne se ferme pas
    expect(h).toContain('70 / 84 jours');
    expect(h).toContain('proche du maximum'); // 70 >= 63
    expect(h).toContain('id="cab-email"');
    expect(h).toContain('Ouvrir l\u2019accès et envoyer l\u2019invitation maintenant');
    expect(h).toContain('partage de la patientèle'); // limite annoncée
  });

  it('quota sous le seuil : pas d\u2019alerte', () => {
    const h = C.htmlMembres([
      {
        id: 'm2',
        email: 'r@exemple.invalid',
        role: 'remplacant',
        acces_ouvert: true,
        user_id: 'u',
        jours: 20,
        quota_jours: 84,
      },
    ]);
    expect(h).toContain('20 / 84 jours');
    expect(h).not.toContain('proche du maximum');
  });

  it('non-propriétaire : son rôle seulement, aucun formulaire ni bouton d\u2019accès', () => {
    const h = C.htmlFenetre(
      {
        ...DROITS_SCM,
        role: 'remplacant',
        peut_administrer: false,
        quota: { jours_utilises: 65, quota_jours: 84, alerte: true },
      },
      null
    );
    expect(h).toContain('Remplaçant');
    expect(h).toContain('65 / 84 jours');
    expect(h).toContain('réservée au propriétaire');
    expect(h).not.toContain('cab-email');
    expect(h).not.toContain('cabinetBasculer');
    expect(h).not.toContain('cabinetInscrire');
  });

  it('une adresse piégée est échappée (pas d\u2019injection HTML)', () => {
    const h = C.htmlMembres([
      {
        id: 'm9',
        email: '<img src=x onerror=alert(1)>@a.b',
        role: 'titulaire',
        acces_ouvert: true,
        user_id: 'u',
      },
    ]);
    expect(h).not.toContain('<img');
    expect(h).toContain('&lt;img');
  });

  it('rôles proposés : titulaire seul sans « titulaire », places pleines retirées', () => {
    expect(C.rolesProposes(DROITS_SCM)).toEqual(['titulaire', 'collaborateur', 'remplacant']);
    expect(C.rolesProposes({ ...DROITS_SCM, type: 'titulaire_seul' })).toEqual([
      'collaborateur',
      'remplacant',
    ]);
    expect(
      C.rolesProposes({ ...DROITS_SCM, sieges: { ...DROITS_SCM.sieges, cliniques_utilises: 4 } })
    ).toEqual(['remplacant']);
    expect(
      C.rolesProposes({
        ...DROITS_SCM,
        sieges: {
          cliniques_max: 4,
          remplacants_max: 2,
          cliniques_utilises: 4,
          remplacants_utilises: 2,
        },
      })
    ).toEqual([]);
    expect(
      C.htmlFenetre(
        {
          ...DROITS_SCM,
          sieges: {
            cliniques_max: 4,
            remplacants_max: 2,
            cliniques_utilises: 4,
            remplacants_utilises: 2,
          },
        },
        []
      )
    ).toContain('Tous les sièges de votre formule sont pris');
  });

  it('statut d\u2019accès : propriétaire ouvert, invitation en attente, fermé', () => {
    expect(C.statutAcces({ role: 'proprietaire' }).texte).toBe('Ouvert');
    expect(C.statutAcces({ role: 'titulaire', acces_ouvert: true, user_id: 'u' }).texte).toBe(
      'Ouvert'
    );
    expect(C.statutAcces({ role: 'titulaire', acces_ouvert: true, user_id: null }).texte).toContain(
      'invitation envoyée'
    );
    expect(C.statutAcces({ role: 'titulaire', acces_ouvert: false, user_id: 'u' })).toEqual({
      texte: 'Fermé',
      ouvert: false,
    });
    expect(
      C.statutAcces({ role: 'titulaire', acces_ouvert: false, user_id: null }).texte
    ).toContain('accès fermé');
  });

  it('messages d\u2019erreur : un texte clair par code, jamais de texte technique', () => {
    for (const c of [
      'reserve_proprietaire',
      'sieges_complets',
      'remplacants_complets',
      'quota_remplacant_atteint',
      'invitation_indisponible',
    ]) {
      expect(C.messageErreur(c).length).toBeGreaterThan(20);
    }
    expect(C.messageErreur('truc_inconnu')).toBe(C.messageErreur('indisponible'));
  });
});

describe('Cabinet — accès fermé à la connexion', () => {
  it('accès fermé : déconnexion silencieuse + message dédié (jamais « mot de passe incorrect »)', async () => {
    const { ctx, trace, elements } = monter({
      reponses: { cabinet_mes_droits: { role: 'titulaire', acces_ouvert: false } },
    });
    expect(await ctx.cabinetVerifierAcces()).toBe(false);
    await new Promise((r) => setTimeout(r, 10));
    expect(trace.signOut).toBe(1);
    expect(trace.clear).toBe(1);
    expect(elements['pwa-login-err'].textContent).toBe(
      'Votre accès est actuellement fermé, contactez le titulaire.'
    );
    expect(elements['pwa-login-err'].textContent).not.toMatch(/incorrect/i);
    expect(elements['pwa-login-err'].style.display).toBe('block');
    expect(elements['biomeca-app'].style.display).toBe('none');
    expect(elements['pwa-login'].style.display).toBe('flex');
    expect(elements['pwa-login-btn'].disabled).toBe(false);
  });

  it('accès ouvert : on laisse entrer, et une vérification périodique est armée', async () => {
    const { ctx, trace } = monter({ reponses: { cabinet_mes_droits: DROITS_SCM } });
    expect(await ctx.cabinetVerifierAcces()).toBe(true);
    expect(trace.signOut).toBe(0);
    expect(trace.intervals).toBe(1);
  });

  it('compte sans cabinet (réponse null) : aucun effet, comportement historique', async () => {
    const { ctx, trace } = monter({ reponses: { cabinet_mes_droits: null } });
    expect(await ctx.cabinetVerifierAcces()).toBe(true);
    expect(trace.signOut).toBe(0);
    expect(trace.intervals).toBe(0);
  });

  it('réponse incomplète (sans statut) : on ne ferme pas un accès sur un doute', async () => {
    const { ctx, trace } = monter({ reponses: { cabinet_mes_droits: { role: 'titulaire' } } });
    expect(await ctx.cabinetVerifierAcces()).toBe(true);
    expect(trace.signOut).toBe(0);
  });

  it('panne réseau ou erreur serveur : jamais de blocage', async () => {
    const a = monter({ reseauEnPanne: true });
    expect(await a.ctx.cabinetVerifierAcces()).toBe(true);
    expect(a.trace.signOut).toBe(0);
    const b = monter({ reponses: {} }); // 500
    expect(await b.ctx.cabinetVerifierAcces()).toBe(true);
    expect(b.trace.signOut).toBe(0);
  });
});

describe('Cabinet — branchements', () => {
  const biomeca = lire('js/biomeca.js');
  it('onPwaLoginSuccess commence par le contrôle d\u2019accès cabinet', () => {
    const i = biomeca.indexOf('async function onPwaLoginSuccess() {');
    const debut = biomeca.slice(i, i + 900);
    expect(debut).toMatch(/cabinetVerifierAcces[\s\S]*return;/);
    expect(debut.indexOf('cabinetVerifierAcces')).toBeLessThan(
      debut.indexOf('_dataLoaded = false')
    );
  });
  it('Mon compte appelle le bloc « Mon cabinet »', () => {
    const i = biomeca.indexOf('function showMonCompte()');
    const corps = biomeca.slice(i, biomeca.indexOf('function _installerModeDomicile', i));
    expect(corps).toContain('cabinetRendreBloc');
  });
  it('le lien d\u2019invitation ouvre l\u2019écran « choisissez votre mot de passe »', () => {
    expect(biomeca).toMatch(/type !== 'recovery' && type !== 'invite'/);
    expect(biomeca).toContain('Choisissez votre mot de passe');
  });
  it('script chargé AVANT biomeca.js (le démarrage de session ne doit jamais passer sans le contrôle) et précaché', () => {
    const idx = lire('index.html');
    const c = idx.indexOf('<script src="js/cabinet.js">');
    const b = idx.indexOf('<script src="js/biomeca.js">');
    expect(c).toBeGreaterThan(-1);
    expect(c).toBeLessThan(b);
    expect(lire('service-worker.js')).toMatch(/'\.\/js\/cabinet\.js'/);
  });
  it('aucun alert()/confirm() dans le module (consigne : pas de dialogue bloquant)', () => {
    expect(SRC).not.toMatch(/\balert\s*\(|\bconfirm\s*\(/);
  });
  it('la fonction du serveur et sa configuration existent', () => {
    expect(lire('supabase/config.toml')).toMatch(
      /\[functions\.cabinet-membres\][\s\S]*verify_jwt = false/
    );
    expect(lire('supabase/functions/cabinet-membres/index.ts')).toContain(
      "from '../_shared/cabinet-v1.ts'"
    );
  });
});
