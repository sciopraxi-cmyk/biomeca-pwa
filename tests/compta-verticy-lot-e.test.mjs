// Lot E — export CSV « ventes » pour Pennylane (administrateur seul) : colonnes, signes, réel/test, période, neutralisation, total = CA du lot D.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const racine = new URL('../', import.meta.url);
const lire = (f) => readFileSync(new URL(f, racine), 'utf8');
const ctx = vm.createContext({ _escHtml: (s) => String(s), Intl, Date, Math, Number, Array });
vm.runInContext(lire('js/crm.js'), ctx);
vm.runInContext(
  lire('js/compta-verticy.js') +
    '\n;globalThis.A={cvCsvVentes,cvNomFichierVentes,cvPaiementsAExporter,cvAgreger,cvHtml,CV_CSV_ENTETE}',
  ctx
);
const A = ctx.A;
const J = (x) => JSON.parse(JSON.stringify(x));

const pay = (o) => ({
  type: 'abonnement',
  stripe_objet_id: 'in_1',
  formule: 'formule_5',
  engagement: 'sans',
  email: 'fictif@exemple.invalid',
  client_id: null,
  montant_ttc_cents: 22000,
  montant_ht_cents: 18333,
  tva_cents: 3667,
  mode_test: false,
  paye_le: '2026-03-10T10:00:00Z',
  lignes: [],
  ...o,
});
const ETAT = { test: false, granularite: 'mois', annee: 2026 };
// Découpe le CSV rendu : enlève le BOM, sépare les lignes et les cellules (cas simples sans guillemets).
const lignesCsv = (t) =>
  t
    .replace(/^\ufeff/, '')
    .split('\r\n')
    .filter(Boolean)
    .map((l) => l.split(';'));

describe('contenu du fichier', () => {
  it('BOM, séparateur « ; », en-tête exact de 11 colonnes', () => {
    const r = A.cvCsvVentes([pay({})], {}, ETAT);
    expect(r.texte.charCodeAt(0)).toBe(0xfeff);
    const l = lignesCsv(r.texte);
    expect(l[0]).toEqual(J(A.CV_CSV_ENTETE));
    expect(l[0].length).toBe(11);
    expect(l[1].length).toBe(11);
  });
  it('une vente : date Paris, libellés clairs, montants à virgule, mode réel, réf. Stripe', () => {
    const l = lignesCsv(A.cvCsvVentes([pay({})], {}, ETAT).texte)[1];
    expect(l).toEqual([
      '10/03/2026',
      'Abonnement',
      'fictif@exemple.invalid',
      'fictif@exemple.invalid',
      'Intégral',
      'Sans engagement',
      '183,33',
      '36,67',
      '220,00',
      'réel',
      'in_1',
    ]);
  });
  it('le nom du client (fiche) remplace l\u2019e-mail dans la colonne Client', () => {
    const r = A.cvCsvVentes([pay({ client_id: 'c1' })], { c1: { nom: 'Cabinet Fictif' } }, ETAT);
    expect(lignesCsv(r.texte)[1][2]).toBe('Cabinet Fictif');
  });
  it('un remboursement est NÉGATIF et porte son propre type', () => {
    const l = lignesCsv(
      A.cvCsvVentes(
        [pay({ type: 'remboursement', stripe_objet_id: 'ch_1', paye_le: '2026-03-12T10:00:00Z' })],
        {},
        ETAT
      ).texte
    )[1];
    expect(l.slice(6, 9)).toEqual(['-183,33', '-36,67', '-220,00']);
    expect(l[1]).toBe('Remboursement');
  });
  it('date civile à Paris : 31/12 23 h 30 UTC = 01/01 à Paris', () => {
    const r = A.cvCsvVentes(
      [pay({ paye_le: '2026-12-31T23:30:00Z' })],
      {},
      { ...ETAT, granularite: 'annee' }
    );
    expect(lignesCsv(r.texte)[1][0]).toBe('01/01/2027');
  });
  it('trié par date croissante', () => {
    const r = A.cvCsvVentes(
      [
        pay({ stripe_objet_id: 'in_b', paye_le: '2026-05-01T10:00:00Z' }),
        pay({ stripe_objet_id: 'in_a', paye_le: '2026-02-01T10:00:00Z' }),
      ],
      {},
      ETAT
    );
    expect(
      lignesCsv(r.texte)
        .map((l) => l[10])
        .slice(1)
    ).toEqual(['in_a', 'in_b']);
  });
});

describe('périmètre', () => {
  const jeu = [
    pay({ stripe_objet_id: 'in_reel', mode_test: false }),
    pay({ stripe_objet_id: 'in_test', mode_test: true }),
    pay({ stripe_objet_id: 'in_2025', paye_le: '2025-06-01T10:00:00Z' }),
  ];
  it('réel par défaut : aucune ligne test', () => {
    const ids = lignesCsv(A.cvCsvVentes(jeu, {}, ETAT).texte).map((l) => l[10]);
    expect(ids).toContain('in_reel');
    expect(ids).not.toContain('in_test');
  });
  it('test en option : seulement les lignes test, marquées TEST', () => {
    const l = lignesCsv(A.cvCsvVentes(jeu, {}, { ...ETAT, test: true }).texte).slice(1);
    expect(l.map((x) => x[10])).toEqual(['in_test']);
    expect(l[0][9]).toBe('TEST');
  });
  it('année affichée seulement, toutes les années si « Année »', () => {
    expect(A.cvCsvVentes(jeu, {}, ETAT).nb).toBe(1);
    expect(A.cvCsvVentes(jeu, {}, { ...ETAT, granularite: 'annee' }).nb).toBe(2);
  });
  it('aucune ligne = nb 0 (le bouton n\u2019enregistre rien)', () => {
    expect(A.cvCsvVentes([], {}, ETAT).nb).toBe(0);
  });
  it('nom de fichier : année ou toutes-annees, reel ou test', () => {
    expect(A.cvNomFichierVentes(ETAT)).toBe('Verticy-ventes-2026-reel.csv');
    expect(A.cvNomFichierVentes({ test: true, granularite: 'annee', annee: 2026 })).toBe(
      'Verticy-ventes-toutes-annees-test.csv'
    );
  });
});

describe('sécurité et cohérence', () => {
  it('une cellule commençant par « = » est neutralisée', () => {
    const r = A.cvCsvVentes([pay({ email: '=1+1@x.invalid' })], {}, ETAT);
    expect(r.texte).toContain("'=1+1@x.invalid");
    expect(r.texte).not.toMatch(/;=1\+1/);
  });
  it('le total HT/TVA/TTC du fichier = CA net du lot D (ventes − remboursements)', () => {
    const jeu = [
      pay({ stripe_objet_id: 'in_1', paye_le: '2026-01-05T10:00:00Z' }),
      pay({
        stripe_objet_id: 'in_2',
        paye_le: '2026-02-05T10:00:00Z',
        montant_ttc_cents: 7000,
        montant_ht_cents: 5833,
        tva_cents: 1167,
      }),
      pay({
        type: 'remboursement',
        stripe_objet_id: 'ch_1',
        paye_le: '2026-02-20T10:00:00Z',
        montant_ttc_cents: 7000,
        montant_ht_cents: 5833,
        tva_cents: 1167,
      }),
    ];
    const l = lignesCsv(A.cvCsvVentes(jeu, {}, ETAT).texte).slice(1);
    const somme = (i) =>
      Math.round(l.reduce((t, x) => t + parseFloat(x[i].replace(',', '.')), 0) * 100);
    const net = A.cvAgreger(jeu, { test: false, granularite: 'annee', annee: 2026 }).total.net;
    expect([somme(6), somme(7), somme(8)]).toEqual([net.ht, net.tva, net.ttc]);
  });
  it('un e-mail ou un nom commençant par « - » reste neutralisé (seul un montant négatif passe)', () => {
    const r = A.cvCsvVentes([pay({ email: '-2+3@x.invalid' })], {}, ETAT);
    expect(r.texte).toContain("'-2+3@x.invalid");
  });
  it('HT + TVA = TTC sur chaque ligne exportée', () => {
    const l = lignesCsv(A.cvCsvVentes([pay({})], {}, ETAT).texte)[1];
    const n = (i) => Math.round(parseFloat(l[i].replace(',', '.')) * 100);
    expect(n(6) + n(7)).toBe(n(8));
  });
});

describe('branchement', () => {
  const src = lire('js/compta-verticy.js');
  it('le bouton appelle cvExporterVentes et le message vide existe', () => {
    expect(A.cvHtml([], { test: false, granularite: 'mois', annee: 2026 })).toMatch(
      /onclick="cvExporterVentes\(\)"[\s\S]*id="cv-export-msg"/
    );
  });
  it('cvExporterVentes : garde administrateur, message si vide, téléchargement sinon', () => {
    const f = /function cvExporterVentes\(\) \{([\s\S]*?)\n\}/.exec(src)[1];
    expect(f).toMatch(/if \(!pwaUser\?\.isAdmin\) return;/);
    expect(f).toMatch(/if \(!r\.nb\)[\s\S]*return;[\s\S]*_crmTelecharger\(/);
  });
  it('les fiches clients sont chargées sans bloquer la page si elles échouent', () => {
    expect(src).toMatch(/_crmLireTable\('clients_verticy'[\s\S]*catch/);
  });
});
