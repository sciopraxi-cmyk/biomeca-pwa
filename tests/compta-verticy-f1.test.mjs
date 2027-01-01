// Lot F1 — envoi automatique des factures Stripe vers Pennylane. FAUX Pennylane local : aucun appel réel, données fictives.
import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import {
  traiterFacture,
  traiterLot,
  apresEchec,
  erreurBornee,
  euros,
  ventilerTtc,
  corpsClient,
  corpsImport,
  pdfStripeAutorise,
  paysAlpha2,
  configDepuisEnv,
  MAX_TENTATIVES,
  DELAIS_MIN,
} from '../supabase/functions/pennylane-envoi/pennylane.ts';
import { ventiler } from '../supabase/functions/stripe-webhook/compta.ts';

const racine = new URL('../', import.meta.url);
const lire = (f) => readFileSync(new URL(f, racine), 'utf8');
const sansCommentaires = (t) =>
  t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
const fonction = sansCommentaires(lire('supabase/functions/pennylane-envoi/index.ts'));
const webhook = sansCommentaires(lire('supabase/functions/stripe-webhook/index.ts'));
const crm = lire('js/crm.js');
const sql = lire('supabase/migrations/compta-verticy-f1-envoi-pennylane.sql');

const JETON = 'pl_jeton_secret_fictif_123456';
const T0 = new Date('2027-01-02T10:00:00Z');
const PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34]);

function facture(o = {}) {
  return {
    id: 'f1111111-1111-1111-1111-111111111111',
    stripe_invoice_id: 'in_TEST1',
    numero: 'VRV-0001',
    montant_ttc_cents: 22000,
    emise_le: '2026-12-30',
    pdf_url: 'https://pay.stripe.com/invoice/x/pdf',
    mode_test: true,
    client_id: 'c1',
    paiement_id: 'p1',
    pennylane_statut: 'a_envoyer',
    pennylane_invoice_id: null,
    pennylane_tentatives: 0,
    ...o,
  };
}
function client(o = {}) {
  return {
    id: 'c1',
    email: 'praticien@exemple.invalid',
    nom: 'Cabinet Fictif',
    adresse: '1 rue Fictive',
    code_postal: '00000',
    ville: 'Villefictive',
    pays: 'FR',
    telephone: null,
    siret: null,
    tva_intracom: null,
    pennylane_customer_id: null,
    ...o,
  };
}

// Base en mémoire (même contrat que la vraie)
function faussebase(
  f,
  c,
  p = { montant_ht_cents: 18333, tva_cents: 3667, montant_ttc_cents: 22000 }
) {
  const e = { f, c, p, journal: [], liberes: 0, liens: [] };
  e.db = {
    charger: async () => ({ facture: { ...e.f }, client: e.c ? { ...e.c } : null, paiement: e.p }),
    lierClient: async (id, pl) => {
      e.c.pennylane_customer_id = pl;
      e.liens.push(pl);
    },
    marquerEnvoyee: async (id, pl) => {
      e.f.pennylane_statut = 'envoyee';
      e.f.pennylane_invoice_id = pl;
      e.f.erreur = null;
    },
    marquerEchec: async (id, patch) => {
      e.f.pennylane_statut = patch.statut;
      e.f.erreur = patch.erreur;
      e.f.pennylane_tentatives = patch.tentatives;
      e.f.prochaine = patch.prochaine;
    },
    liberer: async () => {
      e.liberes++;
    },
    journal: async (x) => {
      e.journal.push(x);
    },
  };
  return e;
}

// Faux réseau : Pennylane + Stripe (PDF). Chaque étape peut être réglée.
function fauxReseau(reglage = {}) {
  const appels = [];
  const r = {
    appels,
    fetch: async (url, init = {}) => {
      const chemin = url.replace('https://app.pennylane.com/api/external/v2', '');
      const methode = init.method || 'GET';
      const entete = init.headers || {};
      appels.push({ url, methode, entete, corps: init.body });
      const regle =
        reglage[methode + ' ' + (url.startsWith('https://app.pennylane.com') ? chemin : 'PDF')];
      const repondre = (status, corps, brut) =>
        new Response(brut ?? JSON.stringify(corps), {
          status,
          headers: { 'Content-Type': 'application/json' },
        });
      if (typeof regle === 'function') {
        const x = await regle(url, init, appels.filter((a) => a.url === url).length);
        if (x) return x;
      }
      if (methode === 'GET')
        return new Response(PDF, { status: 200, headers: { 'Content-Type': 'application/pdf' } });
      if (chemin === '/company_customers') return repondre(201, { id: 1001 });
      if (chemin === '/file_attachments') return repondre(201, { id: 4321, status: 'uploaded' });
      if (chemin === '/customer_invoices/import')
        return repondre(201, { id: 5678, status: 'imported' });
      return repondre(404, { error: 'inconnu' });
    },
  };
  return r;
}

function deps(e, reseau, cfg = {}) {
  return {
    fetch: reseau.fetch,
    now: () => T0,
    dormir: async () => {},
    cfg: {
      actif: true,
      token: JETON,
      mode: 'sandbox',
      base: 'https://app.pennylane.com/api/external/v2',
      compteId: null,
      ...cfg,
    },
    db: e.db,
  };
}

describe('fonctions pures', () => {
  it('ventilation identique à celle du webhook (compta.ts)', () => {
    for (const ttc of [0, 1, 6000, 22000, 12345, 99999])
      expect(ventilerTtc(ttc)).toEqual(ventiler(ttc));
  });
  it('euros : format décimal à point, centimes sur 2 chiffres', () => {
    expect(euros(22000)).toBe('220.00');
    expect(euros(18333)).toBe('183.33');
    expect(euros(5)).toBe('0.05');
    expect(euros(-305)).toBe('-3.05');
  });
  it('erreur bornée : pas de jeton, pas d’e-mail, 300 caractères, une ligne', () => {
    const m = erreurBornee(
      'Bearer ' + JETON + ' refusé pour jean@exemple.invalid ' + JETON + '\n' + 'x'.repeat(500),
      [JETON]
    );
    expect(m).not.toContain(JETON);
    expect(m).not.toContain('jean@exemple.invalid');
    expect(m).not.toContain('\n');
    expect(m.length).toBeLessThanOrEqual(300);
    expect(erreurBornee('')).toBe('erreur inconnue');
  });
  it('délais croissants puis abandon au 8e échec', () => {
    const v = [];
    for (let n = 1; n < MAX_TENTATIVES; n++) {
      const a = apresEchec(n, T0);
      expect(a.statut).toBe('en_erreur');
      v.push((a.prochaine.getTime() - T0.getTime()) / 60000);
    }
    expect(v).toEqual(DELAIS_MIN);
    expect(v.reduce((x, y) => x + y, 0)).toBeLessThan(24 * 60);
    expect(apresEchec(MAX_TENTATIVES, T0)).toEqual({ statut: 'abandonnee', prochaine: null });
  });
  it('pays : code à 2 lettres ou « France », sinon refus', () => {
    expect(paysAlpha2('fr')).toBe('FR');
    expect(paysAlpha2('France')).toBe('FR');
    expect(paysAlpha2('République de nulle part')).toBeNull();
    expect(paysAlpha2(null)).toBeNull();
  });
  it('PDF : https + stripe.com seulement', () => {
    expect(pdfStripeAutorise('https://pay.stripe.com/invoice/x/pdf')).toBe(true);
    expect(pdfStripeAutorise('https://files.stripe.com/x')).toBe(true);
    for (const u of [
      'http://pay.stripe.com/x',
      'https://evil.example/x',
      'https://stripe.com.evil.example/x',
      'https://u:p@pay.stripe.com/x',
      'file:///etc/passwd',
      'https://169.254.169.254/x',
      null,
      '',
    ])
      expect(pdfStripeAutorise(u)).toBe(false);
  });
  it('configuration : interrupteur = « oui » exact ; mode inconnu = null', () => {
    const g = (o) => (k) => o[k];
    expect(
      configDepuisEnv(
        g({ PENNYLANE_ENVOI_ACTIF: 'oui', PENNYLANE_TOKEN: 'x', PENNYLANE_MODE: 'sandbox' })
      )
    ).toMatchObject({ actif: true, mode: 'sandbox', token: 'x' });
    for (const v of ['Oui', 'true', '1', '', undefined])
      expect(configDepuisEnv(g({ PENNYLANE_ENVOI_ACTIF: v })).actif).toBe(false);
    expect(configDepuisEnv(g({ PENNYLANE_MODE: 'prod' })).mode).toBeNull();
    expect(configDepuisEnv(g({})).token).toBeNull();
  });
  it('corps client : coordonnées complètes ou refus explicite', () => {
    const b = corpsClient(
      client({ tva_intracom: 'FR12345678901', siret: '12345678901234', telephone: '0102030405' })
    );
    expect(b).toEqual({
      name: 'Cabinet Fictif',
      emails: ['praticien@exemple.invalid'],
      billing_address: {
        address: '1 rue Fictive',
        postal_code: '00000',
        city: 'Villefictive',
        country_alpha2: 'FR',
      },
      vat_number: 'FR12345678901',
      reg_no: '12345678901234',
      phone: '0102030405',
    });
    expect(() => corpsClient(client({ adresse: null }))).toThrow(/Adresse du client incomplète/);
    expect(() => corpsClient(client({ pays: 'Atlantide' }))).toThrow(/incomplète/);
    expect(corpsClient(client({ nom: null })).name).toBe('praticien@exemple.invalid');
  });
  it('corps d’import : montants de la base, jamais recalculés ; n° Stripe ; TVA FR_200', () => {
    const p = { montant_ht_cents: 18333, tva_cents: 3667, montant_ttc_cents: 22000 };
    const b = corpsImport(facture(), 1001, 4321, p, null);
    expect(b).toEqual({
      file_attachment_id: 4321,
      customer_id: 1001,
      date: '2026-12-30',
      deadline: '2026-12-30',
      currency_amount_before_tax: '183.33',
      currency_tax: '36.67',
      currency_amount: '220.00',
      external_reference: 'in_TEST1',
      invoice_number: 'VRV-0001',
      invoice_lines: [
        {
          currency_amount: '220.00',
          currency_tax: '36.67',
          quantity: 1,
          raw_currency_unit_price: '183.33',
          unit: 'piece',
          vat_rate: 'FR_200',
        },
      ],
    });
    // le paiement de la base fait foi (même s'il diffère de la ventilation théorique)
    const autre = corpsImport(
      facture(),
      1,
      2,
      { montant_ht_cents: 18000, tva_cents: 4000, montant_ttc_cents: 22000 },
      null
    );
    expect(autre.currency_amount_before_tax).toBe('180.00');
    expect(autre.currency_tax).toBe('40.00');
    // somme des lignes = total
    const l = b.invoice_lines[0];
    expect(Number(l.currency_amount)).toBe(Number(b.currency_amount));
    // paiement de montant différent de la facture : ventilation 20 %
    expect(
      corpsImport(facture({ montant_ttc_cents: 6000 }), 1, 2, p, null).currency_amount_before_tax
    ).toBe('50.00');
    // compte comptable facultatif
    expect(corpsImport(facture(), 1, 2, p, 706002).invoice_lines[0].ledger_account_id).toBe(706002);
    expect(b.invoice_lines[0].ledger_account_id).toBeUndefined();
    // numéro incompatible : omis (Pennylane en génère un)
    expect(
      corpsImport(facture({ numero: 'n° bizarre é' }), 1, 2, p, null).invoice_number
    ).toBeUndefined();
  });
});

describe('envoi complet contre un faux Pennylane', () => {
  let e, res;
  beforeEach(() => {
    e = faussebase(facture(), client());
    res = fauxReseau();
  });

  it('succès : client créé, PDF envoyé, facture importée, état « envoyée », journal « ok »', async () => {
    const r = await traiterFacture(deps(e, res), e.f.id, 'webhook');
    expect(r).toEqual({ resultat: 'ok', detail: '5678' });
    expect(e.f.pennylane_statut).toBe('envoyee');
    expect(e.f.pennylane_invoice_id).toBe('5678');
    expect(e.c.pennylane_customer_id).toBe('1001');
    expect(
      res.appels.map(
        (a) => a.methode + ' ' + a.url.replace('https://app.pennylane.com/api/external/v2', '')
      )
    ).toEqual([
      'POST /company_customers',
      'GET https://pay.stripe.com/invoice/x/pdf',
      'POST /file_attachments',
      'POST /customer_invoices/import',
    ]);
    expect(e.journal).toEqual([
      { facture_id: e.f.id, resultat: 'ok', declencheur: 'webhook', detail: 'Pennylane n° 5678' },
    ]);
    // le jeton n'est envoyé qu'à Pennylane, jamais à Stripe
    for (const a of res.appels) {
      if (a.url.startsWith('https://app.pennylane.com'))
        expect(a.entete.Authorization).toBe('Bearer ' + JETON);
      else expect(a.entete.Authorization).toBeUndefined();
    }
    const imp = JSON.parse(res.appels[3].corps);
    expect(imp.customer_id).toBe(1001);
    expect(imp.file_attachment_id).toBe(4321);
  });

  it('client déjà connu de Pennylane : pas de nouvelle création', async () => {
    e = faussebase(facture(), client({ pennylane_customer_id: '777' }));
    await traiterFacture(deps(e, res), e.f.id, 'reprise');
    expect(res.appels.some((a) => a.url.endsWith('/company_customers'))).toBe(false);
    expect(JSON.parse(res.appels.find((a) => a.url.endsWith('/import')).corps).customer_id).toBe(
      777
    );
  });

  it('idempotence : une facture déjà envoyée ne repart JAMAIS (2 exécutions = 1 seul envoi)', async () => {
    await traiterFacture(deps(e, res), e.f.id, 'webhook');
    const avant = res.appels.length;
    const r = await traiterFacture(deps(e, res), e.f.id, 'reprise');
    expect(r.resultat).toBe('ignore');
    expect(res.appels.length).toBe(avant);
    expect(e.f.pennylane_invoice_id).toBe('5678');
  });

  it('identifiant Pennylane déjà présent (état incohérent) : jamais renvoyée', async () => {
    e = faussebase(
      facture({ pennylane_statut: 'a_envoyer', pennylane_invoice_id: '999' }),
      client()
    );
    expect((await traiterFacture(deps(e, res), e.f.id, 'reprise')).resultat).toBe('ignore');
    expect(res.appels.length).toBe(0);
  });

  it('interrupteur coupé ou jeton absent ou mode absent : rien ne part, aucune tentative comptée', async () => {
    for (const cfg of [{ actif: false }, { token: null }, { mode: null }]) {
      e = faussebase(facture(), client());
      res = fauxReseau();
      const r = await traiterFacture(deps(e, res, cfg), e.f.id, 'reprise');
      expect(r.resultat).toBe('ignore');
      expect(res.appels.length).toBe(0);
      expect(e.f.pennylane_statut).toBe('a_envoyer');
      expect(e.f.pennylane_tentatives).toBe(0);
      expect(e.liberes).toBe(1);
    }
  });

  it('mode : une facture de test ne va pas en production, une réelle ne va pas au bac à sable', async () => {
    let r = await traiterFacture(deps(e, res, { mode: 'production' }), e.f.id, 'reprise');
    expect(r.resultat).toBe('ignore');
    expect(res.appels.length).toBe(0);
    e = faussebase(facture({ mode_test: false }), client());
    r = await traiterFacture(deps(e, res, { mode: 'sandbox' }), e.f.id, 'reprise');
    expect(r.resultat).toBe('ignore');
    expect(res.appels.length).toBe(0);
    r = await traiterFacture(deps(e, res, { mode: 'production' }), e.f.id, 'reprise');
    expect(r.resultat).toBe('ok');
  });

  it('statuts « abandonnee » et « ignoree » ne partent pas tout seuls', async () => {
    for (const s of ['abandonnee', 'ignoree']) {
      e = faussebase(facture({ pennylane_statut: s }), client());
      res = fauxReseau();
      expect((await traiterFacture(deps(e, res), e.f.id, 'reprise')).resultat).toBe('ignore');
      expect(res.appels.length).toBe(0);
    }
  });

  it('401 et 403 : erreur « jeton », tentative NON comptée, nouvel essai dans 1 h, aucune fuite du jeton', async () => {
    for (const code of [401, 403]) {
      e = faussebase(facture({ pennylane_tentatives: 3 }), client());
      res = fauxReseau({
        'POST /company_customers': () =>
          new Response('Bearer ' + JETON + ' refusé', { status: code }),
      });
      const r = await traiterFacture(deps(e, res), e.f.id, 'webhook');
      expect(r.resultat).toBe('erreur');
      expect(e.f.pennylane_statut).toBe('en_erreur');
      expect(e.f.pennylane_tentatives).toBe(3);
      expect(e.f.erreur).toMatch(new RegExp('jeton \\(' + code));
      expect(e.f.erreur).not.toContain(JETON);
      expect(e.f.prochaine.getTime() - T0.getTime()).toBe(60 * 60000);
    }
  });

  it('422 : refus de donnée, tentative comptée, message borné sans e-mail', async () => {
    res = fauxReseau({
      'POST /customer_invoices/import': () =>
        new Response('Entry lines are not balanced pour jean@exemple.invalid ' + 'y'.repeat(800), {
          status: 422,
        }),
    });
    const r = await traiterFacture(deps(e, res), e.f.id, 'webhook');
    expect(r.resultat).toBe('erreur');
    expect(e.f.pennylane_statut).toBe('en_erreur');
    expect(e.f.pennylane_tentatives).toBe(1);
    expect(e.f.erreur).toContain('422');
    expect(e.f.erreur).not.toContain('jean@exemple.invalid');
    expect(e.f.erreur.length).toBeLessThanOrEqual(300);
    expect(e.journal.at(-1).resultat).toBe('erreur');
  });

  it('429 : erreur comptée, reprise plus tard', async () => {
    res = fauxReseau({ 'POST /file_attachments': () => new Response('{}', { status: 429 }) });
    await traiterFacture(deps(e, res), e.f.id, 'reprise');
    expect(e.f.pennylane_statut).toBe('en_erreur');
    expect(e.f.pennylane_tentatives).toBe(1);
    expect(e.f.prochaine.getTime() - T0.getTime()).toBe(15 * 60000);
    // le client créé avant l'échec est mémorisé : pas de doublon au prochain essai
    expect(e.c.pennylane_customer_id).toBe('1001');
  });

  it('coupure réseau : erreur propre, pas d’exception', async () => {
    res = fauxReseau({
      'POST /company_customers': () => Promise.reject(new TypeError('connexion refusée')),
    });
    const r = await traiterFacture(deps(e, res), e.f.id, 'webhook');
    expect(r.resultat).toBe('erreur');
    expect(e.f.erreur).toMatch(/injoignable/);
    expect(e.f.pennylane_tentatives).toBe(1);
  });

  it('Pennylane trop lent : coupé par le délai (20 s), puis erreur', async () => {
    const lent = {
      'POST /company_customers': (u, init) =>
        new Promise((_, rej) =>
          init.signal.addEventListener('abort', () =>
            rej(Object.assign(new Error('x'), { name: 'AbortError' }))
          )
        ),
    };
    res = fauxReseau(lent);
    const vrai = globalThis.setTimeout;
    globalThis.setTimeout = (fn, ms, ...a) => vrai(fn, ms === 20000 ? 5 : ms, ...a);
    try {
      const r = await traiterFacture(deps(e, res), e.f.id, 'webhook');
      expect(r.resultat).toBe('erreur');
      expect(e.f.erreur).toMatch(/injoignable ou trop lent/);
    } finally {
      globalThis.setTimeout = vrai;
    }
  });

  it('409 sur l’import (fichier pas prêt) : 2 nouvelles tentatives courtes, puis succès', async () => {
    res = fauxReseau({
      'POST /customer_invoices/import': (u, i, n) =>
        n < 3 ? new Response('{}', { status: 409 }) : null,
    });
    const r = await traiterFacture(deps(e, res), e.f.id, 'webhook');
    expect(r.resultat).toBe('ok');
    expect(res.appels.filter((a) => a.url.endsWith('/import')).length).toBe(3);
  });

  it('409 persistant : erreur (pas de boucle infinie)', async () => {
    res = fauxReseau({
      'POST /customer_invoices/import': () => new Response('{}', { status: 409 }),
    });
    const r = await traiterFacture(deps(e, res), e.f.id, 'webhook');
    expect(r.resultat).toBe('erreur');
    expect(res.appels.filter((a) => a.url.endsWith('/import')).length).toBe(3);
  });

  it('doublon côté Pennylane (external_reference déjà prise) : erreur claire, jamais « envoyée » sans preuve', async () => {
    res = fauxReseau({
      'POST /customer_invoices/import': () =>
        new Response('external_reference has already been taken', { status: 422 }),
    });
    await traiterFacture(deps(e, res), e.f.id, 'webhook');
    expect(e.f.pennylane_statut).toBe('en_erreur');
    expect(e.f.pennylane_invoice_id).toBeNull();
  });

  it('facture sans PDF : en erreur, rien n’est envoyé (choix F1-b = 1)', async () => {
    e = faussebase(facture({ pdf_url: null }), client());
    const r = await traiterFacture(deps(e, res), e.f.id, 'webhook');
    expect(r.resultat).toBe('erreur');
    expect(e.f.erreur).toMatch(/PDF Stripe absent/);
    expect(res.appels.length).toBe(0);
  });

  it('PDF hébergé hors stripe.com : refusé sans aucun appel', async () => {
    e = faussebase(facture({ pdf_url: 'https://evil.example/x.pdf' }), client());
    const r = await traiterFacture(deps(e, res), e.f.id, 'webhook');
    expect(r.resultat).toBe('erreur');
    expect(res.appels.length).toBe(0);
  });

  it('fichier Stripe qui n’est pas un PDF : erreur, rien envoyé à Pennylane', async () => {
    res = fauxReseau({ 'GET PDF': () => new Response('<html>pas un pdf</html>', { status: 200 }) });
    const r = await traiterFacture(deps(e, res), e.f.id, 'webhook');
    expect(r.resultat).toBe('erreur');
    expect(res.appels.some((a) => a.url.endsWith('/file_attachments'))).toBe(false);
  });

  it('client sans adresse : erreur explicite, aucun appel Pennylane', async () => {
    e = faussebase(facture(), client({ ville: null }));
    const r = await traiterFacture(deps(e, res), e.f.id, 'webhook');
    expect(r.resultat).toBe('erreur');
    expect(e.f.erreur).toMatch(/Adresse du client incomplète/);
    expect(res.appels.length).toBe(0);
  });

  it('facture sans client ou sans identifiant Stripe : erreur', async () => {
    e = faussebase(facture(), null);
    expect((await traiterFacture(deps(e, res), e.f.id, 'webhook')).resultat).toBe('erreur');
    e = faussebase(facture({ stripe_invoice_id: null }), client());
    expect((await traiterFacture(deps(e, res), e.f.id, 'webhook')).resultat).toBe('erreur');
  });

  it('8 échecs de suite : abandon (plus aucune reprise automatique), puis un « Renvoyer » repart de zéro', async () => {
    res = fauxReseau({ 'POST /company_customers': () => new Response('{}', { status: 500 }) });
    e = faussebase(facture({ pennylane_tentatives: MAX_TENTATIVES - 1 }), client());
    await traiterFacture(deps(e, res), e.f.id, 'reprise');
    expect(e.f.pennylane_statut).toBe('abandonnee');
    expect(e.f.pennylane_tentatives).toBe(MAX_TENTATIVES);
    expect(e.f.prochaine).toBeNull();
    const avant = res.appels.length;
    expect((await traiterFacture(deps(e, res), e.f.id, 'reprise')).resultat).toBe('ignore');
    expect(res.appels.length).toBe(avant);
  });

  it('introuvable : ignoré ; une exception imprévue ne sort jamais du lot', async () => {
    e.db.charger = async () => null;
    expect((await traiterFacture(deps(e, res), 'x', 'webhook')).resultat).toBe('ignore');
    e.db.charger = async () => {
      throw new Error('base en panne');
    };
    expect(await traiterLot(deps(e, res), ['a', 'b'], 'reprise')).toEqual({
      ok: 0,
      erreur: 2,
      ignore: 0,
    });
  });

  it('lot : une facture en erreur n’empêche pas les suivantes', async () => {
    const e1 = faussebase(facture({ id: 'a' }), client({ adresse: null }));
    const e2 = faussebase(facture({ id: 'b' }), client());
    const bases = { a: e1, b: e2 };
    const db = {
      ...e1.db,
      charger: async (id) => bases[id].db.charger(id),
      marquerEnvoyee: async (id, pl, n) => bases[id].db.marquerEnvoyee(id, pl, n),
      marquerEchec: async (id, p, n) => bases[id].db.marquerEchec(id, p, n),
    };
    const bilan = await traiterLot({ ...deps(e1, res), db }, ['a', 'b'], 'reprise');
    expect(bilan).toEqual({ ok: 1, erreur: 1, ignore: 0 });
  });
});

describe('fonction serveur, webhook, migration (lecture du code)', () => {
  it('l’entrée par secret compare à temps constant et exige 24 caractères minimum', () => {
    expect(fonction).toMatch(/secret\.length >= 24 && egalConstant\(recu, secret\)/);
    expect(fonction).toMatch(/charCodeAt\(i\) \^ b\.charCodeAt\(i\)/);
  });
  it('l’entrée administrateur vérifie l’e-mail contact@verticy.fr ; action inconnue refusée', () => {
    expect(fonction).toMatch(/const ADMIN_EMAIL = 'contact@verticy\.fr'/);
    expect(fonction).toMatch(
      /!== ADMIN_EMAIL\)\s*return json\(\{ error: .Réservé à l.administrateur. \}, 403\)/
    );
    expect(fonction).toMatch(/Action inconnue/);
  });
  it('« Renvoyer » ne touche jamais une facture déjà envoyée', () => {
    expect(fonction).toMatch(/\.neq\('pennylane_statut', 'envoyee'\)/);
  });
  it('aucune réponse ni journal ne contient le jeton Pennylane', () => {
    expect(fonction).not.toMatch(/PENNYLANE_TOKEN/);
    expect(fonction).not.toMatch(/console\.(log|error)\([^)]*token/i);
  });
  it('webhook : déclenche l’envoi SANS jamais le bloquer (try/catch, 4 s, secret absent = rien)', () => {
    const bloc = webhook.slice(
      webhook.indexOf('async function declencherEnvoiPennylane'),
      webhook.indexOf('// Achat unique sans facture Stripe')
    );
    expect(bloc).toMatch(/try \{[\s\S]*\} catch/);
    expect(bloc).toMatch(/AbortSignal\.timeout\(4000\)/);
    expect(bloc).toMatch(/if \(!secret\) return/);
    expect(bloc).not.toMatch(/\bthrow\b/);
    expect(bloc).toMatch(/x-cron-secret/);
    expect(webhook).toMatch(
      /await enregistrerFacture\(invoice, clientId, live\);\s*await declencherEnvoiPennylane\(\);/
    );
  });
  it('migration : colonnes, contraintes, réservation réservée au service_role, anciennes factures ignorées', () => {
    expect(sql).toMatch(
      /UPDATE public\.factures_verticy SET pennylane_statut = 'ignoree' WHERE pennylane_statut IS NULL/
    );
    expect(sql).toMatch(
      /CHECK \(pennylane_statut <> 'envoyee' OR pennylane_invoice_id IS NOT NULL\)/
    );
    expect(sql).toMatch(/FOR UPDATE SKIP LOCKED/);
    expect(sql).toMatch(
      /REVOKE ALL ON FUNCTION public\.pennylane_reserver\(integer, uuid\) FROM PUBLIC, anon, authenticated/
    );
    expect(sql).toMatch(
      /GRANT EXECUTE ON FUNCTION public\.pennylane_reserver\(integer, uuid\) TO service_role/
    );
    expect(sql).toMatch(/ENABLE ROW LEVEL SECURITY/);
    expect(sql).not.toMatch(/DROP TABLE|DELETE FROM|TRUNCATE/i);
  });
  it('modèle de tâche planifiée : secret en marque-place, jamais de vrai secret dans le dépôt', () => {
    const m = lire('supabase/migrations/compta-verticy-f1-reprise-MODELE.sql');
    expect(m).toMatch(/__SECRET_A_REMPLACER__/);
    expect(m).toMatch(/\*\/15 \* \* \* \*/);
    expect(m).not.toMatch(/[A-Za-z0-9]{40,}/);
  });
});

// ── Interface : alerte et bouton « Renvoyer » (fonctions de js/crm.js chargées dans un bac à sable) ──
function chargerCrm() {
  const appels = [];
  const ctx = {
    console,
    Date,
    _escHtml: (s) =>
      String(s)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;'),
    pwaUser: { isAdmin: true },
    SUPA_URL: 'https://x.supabase.co',
    alert: (m) => appels.push(['alert', m]),
    document: { getElementById: () => null },
    authFetch: async (u, i) => {
      appels.push(['fetch', u, i]);
      return { ok: true, json: async () => ({ ok: true, resultat: 'ok' }) };
    },
  };
  vm.createContext(ctx);
  vm.runInContext(crm.replace(/^const /gm, 'var ').replace(/^let /gm, 'var '), ctx);
  return { ctx, appels };
}

describe('interface CRM : alerte et bouton', () => {
  const maintenant = Date.parse('2027-01-02T12:00:00Z');
  const fs = [
    {
      id: 'f1111111-1111-1111-1111-111111111111',
      pennylane_statut: 'envoyee',
      created_at: '2027-01-02T09:00:00Z',
    },
    {
      id: 'f2111111-1111-1111-1111-111111111111',
      pennylane_statut: 'en_erreur',
      erreur: 'Pennylane 422',
      pennylane_tentatives: 2,
      created_at: '2027-01-02T09:00:00Z',
    },
    {
      id: 'f3111111-1111-1111-1111-111111111111',
      pennylane_statut: 'abandonnee',
      erreur: 'x',
      created_at: '2027-01-01T09:00:00Z',
    },
    {
      id: 'f4111111-1111-1111-1111-111111111111',
      pennylane_statut: 'a_envoyer',
      created_at: '2027-01-02T09:00:00Z',
    },
    {
      id: 'f5111111-1111-1111-1111-111111111111',
      pennylane_statut: 'a_envoyer',
      created_at: '2027-01-02T11:50:00Z',
    },
    {
      id: 'f6111111-1111-1111-1111-111111111111',
      pennylane_statut: 'ignoree',
      created_at: '2026-12-30T09:00:00Z',
    },
  ];
  it('résumé : erreurs, abandons, attente > 1 h ; envoyées, récentes et anciennes ignorées non comptées', () => {
    const { ctx } = chargerCrm();
    expect(JSON.parse(JSON.stringify(ctx.crmResumePennylane(fs, maintenant)))).toEqual({
      erreurs: 1,
      abandonnees: 1,
      attente: 1,
      total: 3,
    });
  });
  it('bandeau : vide sans problème ; sinon texte rouge avec le total', () => {
    const { ctx } = chargerCrm();
    expect(ctx.crmHtmlBandeauPennylane([fs[0], fs[5]], maintenant)).toBe('');
    expect(ctx.crmHtmlBandeauPennylane([], maintenant)).toBe('');
    const h = ctx.crmHtmlBandeauPennylane(fs, maintenant);
    expect(h).toContain('id="crm-bandeau-pennylane"');
    expect(h).toContain('Factures non envoyées à Pennylane : 3');
  });
  it('pastille : bouton Renvoyer sauf pour une facture envoyée ; erreur affichée échappée', () => {
    const { ctx } = chargerCrm();
    expect(ctx._crmHtmlPennylane(fs[0])).not.toContain('Renvoyer');
    expect(ctx._crmHtmlPennylane(fs[0])).toContain('Envoyée à Pennylane');
    const h = ctx._crmHtmlPennylane({ ...fs[1], erreur: '<img src=x onerror=alert(1)>' });
    expect(h).toContain('Renvoyer');
    expect(h).toContain('Tentative 2 sur 8');
    expect(h).not.toContain('<img');
    expect(ctx._crmHtmlPennylane({ ...fs[1], id: 'pas-un-uuid" onclick="x' })).not.toContain(
      'Renvoyer'
    );
  });
  it('bouton : appelle la fonction avec l’action « renvoyer » et refuse un identifiant douteux', async () => {
    const { ctx, appels } = chargerCrm();
    ctx._crmRendre = () => {};
    ctx._crmLireTable = async () => [];
    await ctx.crmRenvoyerPennylane('f2111111-1111-1111-1111-111111111111', { dataset: {} });
    const f = appels.find((a) => a[0] === 'fetch');
    expect(f[1]).toBe('https://x.supabase.co/functions/v1/pennylane-envoi');
    expect(JSON.parse(f[2].body)).toEqual({
      action: 'renvoyer',
      id: 'f2111111-1111-1111-1111-111111111111',
    });
    const avant = appels.length;
    await ctx.crmRenvoyerPennylane('x"; drop', null);
    expect(appels.length).toBe(avant);
    ctx.pwaUser = { isAdmin: false };
    await ctx.crmRenvoyerPennylane('f2111111-1111-1111-1111-111111111111', null);
    expect(appels.length).toBe(avant);
  });
  it('bouton : un refus de Pennylane est montré à l’administrateur', async () => {
    const { ctx, appels } = chargerCrm();
    ctx._crmRendre = () => {};
    ctx._crmLireTable = async () => [];
    ctx.authFetch = async () => ({
      ok: true,
      json: async () => ({ ok: true, resultat: 'erreur', detail: 'Pennylane 422 : test' }),
    });
    await ctx.crmRenvoyerPennylane('f2111111-1111-1111-1111-111111111111', null);
    expect(appels.find((a) => a[0] === 'alert')[1]).toContain(
      'Pennylane a refusé : Pennylane 422 : test'
    );
  });
});
