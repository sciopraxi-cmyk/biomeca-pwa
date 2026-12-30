// Lot D — Comptabilité Verticy (administrateur seul) : périodes, remboursements, ventilation, test/réel, branchement.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const racine = new URL('../', import.meta.url);
const lire = (f) => readFileSync(new URL(f, racine), 'utf8');
const src = lire('js/compta-verticy.js');
const ctx = vm.createContext({ _escHtml: (s) => String(s), Intl, Date, Math, Number, Array });
vm.runInContext(
  src +
    '\n;globalThis.A={cvCle,cvLibelleCle,cvVentilerPaiement,cvAgreger,cvCamemberts,cvHtml,cvChoisir,_cvEuros,cvEstMiseEnService}',
  ctx
);
const A = ctx.A;
// Les objets créés dans le contexte vm ont un autre prototype : on compare par JSON.
const J = (x) => JSON.parse(JSON.stringify(x));

const pay = (o) => ({
  type: 'abonnement',
  formule: 'formule_5',
  engagement: 'sans',
  montant_ttc_cents: 22000,
  montant_ht_cents: 18333,
  tva_cents: 3667,
  mode_test: false,
  paye_le: '2026-03-10T10:00:00Z',
  lignes: [],
  ...o,
});
// 220 € = Intégral 70 € + mise en service 150 € (le cas réel du test du 30/12)
const LIGNES_220 = [
  { description: 'Intégral (mensuel)', ttc_cents: 7000, price_id: 'price_A' },
  { description: 'Mise en service', ttc_cents: 15000, price_id: 'price_B' },
];

describe('périodes', () => {
  it('clés mois / trimestre / semestre / année', () => {
    expect(A.cvCle('2026-03-10T10:00:00Z', 'mois')).toBe('2026-03');
    expect(A.cvCle('2026-03-10T10:00:00Z', 'trimestre')).toBe('2026-T1');
    expect(A.cvCle('2026-04-01T10:00:00Z', 'trimestre')).toBe('2026-T2');
    expect(A.cvCle('2026-06-30T10:00:00Z', 'semestre')).toBe('2026-S1');
    expect(A.cvCle('2026-07-01T10:00:00Z', 'semestre')).toBe('2026-S2');
    expect(A.cvCle('2026-12-31T10:00:00Z', 'annee')).toBe('2026');
  });
  it('un paiement du 31/12 à 23 h 30 à Paris reste en décembre (pas janvier UTC)', () => {
    expect(A.cvCle('2026-12-31T22:30:00Z', 'mois')).toBe('2026-12'); // 23 h 30 heure de Paris
    expect(A.cvCle('2026-12-31T23:30:00Z', 'mois')).toBe('2027-01'); // 00 h 30 le 1er janvier à Paris
  });
  it('libellés lisibles', () => {
    expect(A.cvLibelleCle('2026-03')).toBe('mars 2026');
    expect(A.cvLibelleCle('2026-T1')).toBe('1er trimestre 2026');
    expect(A.cvLibelleCle('2026-S2')).toBe('2e semestre 2026');
  });
  it('une année affiche tous ses mois, même vides (12 / 4 / 2 lignes)', () => {
    const o = { test: false, annee: 2026 };
    expect(A.cvAgreger([], { ...o, granularite: 'mois' }).lignes.length).toBe(12);
    expect(A.cvAgreger([], { ...o, granularite: 'trimestre' }).lignes.length).toBe(4);
    expect(A.cvAgreger([], { ...o, granularite: 'semestre' }).lignes.length).toBe(2);
  });
});

describe('CA net = paiements − remboursements, à la date du remboursement', () => {
  const lot = [
    pay({ paye_le: '2026-03-10T10:00:00Z' }),
    pay({
      type: 'remboursement',
      montant_ttc_cents: 22000,
      montant_ht_cents: 18333,
      tva_cents: 3667,
      paye_le: '2026-05-02T10:00:00Z',
    }),
    pay({
      paye_le: '2026-05-20T10:00:00Z',
      montant_ttc_cents: 6000,
      montant_ht_cents: 5000,
      tva_cents: 1000,
    }),
  ];
  it('mars +183,33 ; mai −183,33 + 50 ; total 50,00 HT', () => {
    const r = A.cvAgreger(lot, { test: false, annee: 2026, granularite: 'mois' });
    const l = (c) => r.lignes.find((x) => x.cle === c);
    expect(l('2026-03').net.ht).toBe(18333);
    expect(l('2026-05').net.ht).toBe(-18333 + 5000);
    expect(l('2026-05').remboursements.ht).toBe(18333);
    expect(r.total.net.ht).toBe(5000);
    expect(r.total.net.ttc).toBe(6000);
    expect(r.total.net.tva).toBe(1000);
    expect(r.total.nb).toBe(2);
  });
  it('trimestre : T1 = 183,33 ; T2 = −133,33', () => {
    const r = A.cvAgreger(lot, { test: false, annee: 2026, granularite: 'trimestre' });
    expect(r.lignes[0].net.ht).toBe(18333);
    expect(r.lignes[1].net.ht).toBe(-13333);
  });
  it('« Année » regroupe toutes les années', () => {
    const r = A.cvAgreger([...lot, pay({ paye_le: '2027-01-15T10:00:00Z' })], {
      test: false,
      annee: 2026,
      granularite: 'annee',
    });
    expect(J(r.lignes.map((x) => x.cle))).toEqual(['2026', '2027']);
    expect(J(r.annees)).toEqual([2026, 2027]);
  });
  it("une autre année n'entre pas dans le tableau mensuel", () => {
    const r = A.cvAgreger([pay({ paye_le: '2025-03-10T10:00:00Z' })], {
      test: false,
      annee: 2026,
      granularite: 'mois',
    });
    expect(r.total.net.ht).toBe(0);
  });
});

describe('réel et test ne se mélangent jamais', () => {
  const lot = [
    pay({}),
    pay({ mode_test: true, montant_ht_cents: 8333, montant_ttc_cents: 10000, tva_cents: 1667 }),
  ];
  it('réel = 183,33 ; test = 83,33', () => {
    const o = { annee: 2026, granularite: 'annee' };
    expect(A.cvAgreger(lot, { ...o, test: false }).total.net.ht).toBe(18333);
    expect(A.cvAgreger(lot, { ...o, test: true }).total.net.ht).toBe(8333);
  });
  it('camemberts séparés aussi', () => {
    const c = A.cvCamemberts(lot, { test: false, annee: 2026 });
    expect(c.formules.reduce((s, p) => s + p.ht, 0)).toBe(18333);
  });
  it('le bandeau « MODE TEST » apparaît seulement en test', () => {
    const e = { test: true, granularite: 'mois', annee: 2026 };
    expect(A.cvHtml(lot, e)).toContain('MODE TEST');
    expect(A.cvHtml(lot, { ...e, test: false })).not.toContain('MODE TEST');
  });
});

describe("mise en service séparée de l'abonnement", () => {
  it("220 € : 150 € de mise en service (125 HT) + 70 € d'abonnement (58,33 HT), somme exacte", () => {
    const v = J(A.cvVentilerPaiement(pay({ lignes: LIGNES_220 })));
    expect(v.mise_en_service).toEqual({ ttc: 15000, ht: 12500, tva: 2500 });
    expect(v.abonnement).toEqual({ ttc: 7000, ht: 5833, tva: 1167 });
    expect(v.abonnement.ht + v.mise_en_service.ht).toBe(18333);
    expect(v.abonnement.tva + v.mise_en_service.tva).toBe(3667);
  });
  it('un achat unique « mise_en_service » est tout en mise en service', () => {
    const v = J(
      A.cvVentilerPaiement(
        pay({
          type: 'mise_en_service',
          montant_ttc_cents: 15000,
          montant_ht_cents: 12500,
          tva_cents: 2500,
        })
      )
    );
    expect(v.abonnement.ht).toBe(0);
    expect(v.mise_en_service.ht).toBe(12500);
  });
  it('abonnement seul (annuel, mise en service offerte) : rien en mise en service', () => {
    const v = J(
      A.cvVentilerPaiement(
        pay({ lignes: [{ description: 'Intégral annuel', ttc_cents: 22000, price_id: 'price_C' }] })
      )
    );
    expect(v.mise_en_service.ttc).toBe(0);
    expect(v.abonnement.ht).toBe(18333);
  });
  it("lignes vides ou absentes : tout en abonnement, jamais d'erreur", () => {
    expect(A.cvVentilerPaiement(pay({ lignes: null })).abonnement.ht).toBe(18333);
    expect(A.cvVentilerPaiement(pay({ lignes: [] })).abonnement.ht).toBe(18333);
  });
  it('une remise : la mise en service ne dépasse jamais le total payé', () => {
    const v = A.cvVentilerPaiement(
      pay({ montant_ttc_cents: 6000, montant_ht_cents: 5000, tva_cents: 1000, lignes: LIGNES_220 })
    );
    expect(v.mise_en_service.ttc).toBe(6000);
    expect(v.abonnement.ttc).toBe(0);
  });
  it('libellé reconnu sans tenir compte de la casse ni des espaces', () => {
    expect(A.cvEstMiseEnService({ description: '1 × MISE  EN SERVICE (à 150 €)' })).toBe(true);
    expect(A.cvEstMiseEnService({ description: 'Intégral' })).toBe(false);
  });
  it('camembert abonnement / mise en service : 58,33 et 125,00', () => {
    const c = A.cvCamemberts([pay({ lignes: LIGNES_220 })], { test: false, annee: 2026 });
    const t = Object.fromEntries(c.types.map((p) => [p.label, p.ht]));
    expect(t).toEqual({ Abonnement: 5833, 'Mise en service': 12500 });
  });
});

describe('camemberts', () => {
  it('formules triées par CA, remboursements exclus', () => {
    const c = A.cvCamemberts(
      [
        pay({
          formule: 'formule_1',
          montant_ht_cents: 1000,
          montant_ttc_cents: 1200,
          tva_cents: 200,
        }),
        pay({ formule: 'formule_5' }),
        pay({ formule: 'formule_5' }),
        pay({ type: 'remboursement', formule: 'formule_5' }),
      ],
      { test: false, annee: 2026 }
    );
    expect(J(c.formules)).toEqual([
      { label: 'Intégral', ht: 36666 },
      { label: 'Essentiel', ht: 1000 },
    ]);
  });
  it('engagement : sans / 12 mois', () => {
    const c = A.cvCamemberts([pay({}), pay({ engagement: '1_an' })], { test: false, annee: 2026 });
    expect(J(c.engagements.map((p) => p.label).sort())).toEqual([
      'Engagement 12 mois',
      'Sans engagement',
    ]);
  });
  it('formule absente = « Non renseignée », pas de plantage', () => {
    const c = A.cvCamemberts([pay({ formule: null })], { test: false, annee: 2026 });
    expect(c.formules[0].label).toBe('Non renseignée');
  });
  it('couleurs fixes : abonnement bleu, mise en service orange, même si le tri change', () => {
    const e = { test: false, granularite: 'mois', annee: 2026 };
    const h1 = A.cvHtml([pay({ lignes: LIGNES_220 })], e); // mise en service > abonnement
    const h2 = A.cvHtml(
      [
        pay({
          montant_ttc_cents: 24000,
          montant_ht_cents: 20000,
          tva_cents: 4000,
          lignes: LIGNES_220,
        }),
      ],
      e
    ); // abonnement > mise en service
    for (const h of [h1, h2]) {
      expect(h).toMatch(/background:#2a6f97[^>]*><\/span><span[^>]*>Abonnement/);
      expect(h).toMatch(/background:#e07a1f[^>]*><\/span><span[^>]*>Mise en service/);
    }
  });
  it('année sans vente : message, pas de division par zéro', () => {
    const h = A.cvHtml([], { test: false, granularite: 'mois', annee: 2026 });
    expect(h).toContain('Aucune vente sur cette année');
    expect(h).not.toContain('NaN');
  });
});

describe('affichage', () => {
  it('euros au format français', () => {
    expect(A._cvEuros(18333)).toBe('183,33 €');
    expect(A._cvEuros(-5)).toBe('-0,05 €');
    expect(A._cvEuros(123456789)).toContain('1\u202f234\u202f567,89');
  });
  it('un libellé de base est échappé (pas de HTML injecté)', () => {
    const ctx2 = vm.createContext({
      _escHtml: (s) => String(s).replace(/</g, '&lt;'),
      Intl,
      Date,
      Math,
      Number,
      Array,
    });
    vm.runInContext(
      src +
        '\n;globalThis.H=cvHtml([{type:"abonnement",formule:"<img>",engagement:"sans",montant_ttc_cents:120,montant_ht_cents:100,tva_cents:20,mode_test:false,paye_le:"2026-03-10T10:00:00Z",lignes:[]}],{test:false,granularite:"mois",annee:2026})',
      ctx2
    );
    expect(ctx2.H).not.toContain('<img>');
  });
});

describe('branchement et garde administrateur', () => {
  const html = lire('index.html');
  const bio = lire('js/biomeca.js');
  it('bouton masqué par défaut, affiché seulement si administrateur', () => {
    expect(html).toMatch(/id="tn-compta-verticy" style="display:none;"/);
    expect(bio).toContain("comptaVerticyBtn.style.display = pwaUser?.isAdmin ? '' : 'none'");
  });
  it('page, script, précache, lint, rendu à la navigation', () => {
    expect(html).toContain('id="pg-compta-verticy"');
    expect(html).toContain('<script src="js/compta-verticy.js"></script>');
    expect(lire('service-worker.js')).toContain("'./js/compta-verticy.js'");
    expect(lire('eslint.config.js')).toContain("'js/compta-verticy.js'");
    expect(bio).toContain("if(id === 'pg-compta-verticy'");
    expect(bio).toContain("'pg-compta-verticy':'tn-compta-verticy'");
  });
  it("le rendu et les boutons vérifient l'administrateur", () => {
    expect(src).toMatch(/function cvChoisir\(changement\) \{\s*if \(!pwaUser\?\.isAdmin\) return;/);
    expect(src).toMatch(/renderComptaVerticyPage\(\) \{[\s\S]*?if \(!pwaUser\?\.isAdmin\) \{/);
  });
  it('lecture seule : aucune écriture, aucune donnée patient', () => {
    expect(src).not.toMatch(/method:\s*'(POST|PATCH|PUT|DELETE)'/);
    expect(src).not.toMatch(/\/rest\/v1\/(patients|bilans|user_data)/);
    expect(src).toContain("_crmLireTable('paiements_verticy'");
  });
  it("l'onglet du praticien n'est pas touché", () => {
    expect(src.replace(/\/\/.*$/gm, '')).not.toContain('pg-comptabilite');
    expect(src).not.toContain('renderComptabilitePage');
  });
});
