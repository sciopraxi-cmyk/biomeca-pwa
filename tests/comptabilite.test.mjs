// ═══════════════════════════════════════════════════════════════════
// Comptabilité — chiffre d'affaires des factures émises
// ═══════════════════════════════════════════════════════════════════
// Fonctions EXTRAITES de js/biomeca.js ; données FICTIVES, aucun réseau.

import { describe, it, expect } from 'vitest';
import { fonction, SRC_BIOMECA } from './helpers/extraire-biomeca.mjs';

const constLigne = (nom) => {
  const m = new RegExp(`\\nconst ${nom} = [^\\n]*;\\n`).exec(SRC_BIOMECA);
  if (!m) throw new Error(nom + ' introuvable');
  return m[0].trim();
};
const constBloc = (nom) => {
  const tete = `\nconst ${nom} = `;
  const i = SRC_BIOMECA.indexOf(tete);
  const fin = SRC_BIOMECA.indexOf('\n};\n', i);
  if (i < 0 || fin < 0) throw new Error(nom + ' introuvable');
  return SRC_BIOMECA.slice(i + 1, fin + 3);
};
const NOMS = [
  '_comptaCleActe',
  '_comptaCategorieLigne',
  '_comptaPartager',
  '_comptaVentiler',
  '_comptaCategorieFacture',
  '_comptaFacturesValides',
  '_comptaCle',
  '_comptaVide',
  '_comptaAjouter',
  '_comptaTotaux',
  '_comptaSerie',
  '_comptaEvolution',
  '_comptaLibellePeriode',
  '_comptaLibelleCourt',
  '_comptaClesAffichees',
  '_comptaMoisForts',
  '_comptaCsvCellule',
  '_comptaCsv',
  '_comptaCsvFactures',
  '_comptaCsvLignes',
  '_comptaDocsPeriode',
  '_comptaSvgBarres',
  '_comptaHtmlPage',
  '_htmlPageImpressionLot',
  '_dateFr',
  '_escHtml',
  '_centimesVersEuros',
];
const SRC = [
  constBloc('COMPTA_CATEGORIES'),
  constLigne('COMPTA_COULEURS'),
  constLigne('COMPTA_MOIS'),
  constLigne('_comptaNorm'),
  constLigne('_comptaAcquittee'),
  constLigne('_comptaMontantCsv'),
  constLigne('MODES_PAIEMENT'),
  constLigne('_eur'),
  ...NOMS.map(fonction),
].join('\n');
const M = new Function(
  'praticiens',
  '_actesCache',
  '_comptaDocs',
  '_comptaEtat',
  '_CSS_BTN',
  '_comptaHtmlClassement',
  '_comptaHtmlEvolution',
  '_comptaLegende',
  '_htmlCorpsDocument',
  `${SRC}
   return { ${[
     '_comptaCleActe',
     '_comptaCategorieLigne',
     '_comptaPartager',
     '_comptaVentiler',
     '_comptaCategorieFacture',
     '_comptaFacturesValides',
     '_comptaCle',
     '_comptaTotaux',
     '_comptaSerie',
     '_comptaEvolution',
     '_comptaClesAffichees',
     '_comptaMoisForts',
     '_comptaCsvCellule',
     '_comptaCsvFactures',
     '_comptaCsvLignes',
     '_comptaDocsPeriode',
     '_comptaSvgBarres',
     '_htmlPageImpressionLot',
   ].join(', ')} };`
);
const m = M([], [], [], null, '', null, null, null, (d) => `<div class="card">${d.numero}`);

const L = (code, libelle, prix, qte = 1) => ({ code, libelle, qte, prix_cents: prix });
const F = (numero, date, lignes, total, extra = {}) => ({
  type: 'facture',
  statut: 'emis',
  numero,
  date_document: date,
  lignes,
  total_cents: total,
  part_secu_cents: 0,
  paiement_mode: 'carte',
  paiement_date: date,
  patient: { nom: 'Fictif', prenom: 'Paul' },
  ...extra,
});
const BILAN = L('BIL-1', 'Bilan podologique', 6000);
const SEM = L('LPP-2122121', 'Semelles orthopédiques sur mesure, pointure 28 à 37', 2804);
const PEDI = L('PED-1', 'Soin de pédicurie', 3500);
const FRAIS = L('FRAIS-IFD', 'Indemnité forfaitaire', 250);

describe('catégories d’actes', () => {
  it('déduit bilan / semelles / pédicurie / autres du catalogue', () => {
    expect(m._comptaCategorieLigne(BILAN, {})).toBe('bilan');
    expect(m._comptaCategorieLigne(SEM, {})).toBe('semelles');
    expect(m._comptaCategorieLigne(L('POD-1', 'Semelles pointure < 28', 3000), {})).toBe(
      'semelles'
    );
    expect(m._comptaCategorieLigne(L('POD-0,67', 'Bilan de gradation du risque', 2010), {})).toBe(
      'bilan'
    );
    expect(m._comptaCategorieLigne(PEDI, {})).toBe('pedicurie');
    expect(m._comptaCategorieLigne(L('AMP-PANS-S', 'Pansement', 47), {})).toBe('pedicurie');
    expect(m._comptaCategorieLigne(L('TEL-POT', 'Télésoin', 3000), {})).toBe('autres');
    expect(m._comptaCategorieLigne(FRAIS, {})).toBe('autres');
    expect(m._comptaCategorieLigne(L(null, 'Bilan + semelles', 16000), {})).toBe('bilan_semelles');
  });
  it('le réglage du praticien l’emporte, une valeur inconnue est ignorée', () => {
    expect(m._comptaCategorieLigne(BILAN, { 'BIL-1': 'pedicurie' })).toBe('pedicurie');
    expect(m._comptaCategorieLigne(BILAN, { 'BIL-1': 'nimporte-quoi' })).toBe('bilan');
    expect(
      m._comptaCategorieLigne(L(null, 'Acte maison', 100), { 'lib:acte maison': 'semelles' })
    ).toBe('semelles');
  });
  it('catégorie de la facture : bilan + semelles, semelles seules, etc.', () => {
    const cat = (lignes, total) =>
      m._comptaCategorieFacture(m._comptaVentiler(F('F', '2026-01-01', lignes, total), {}));
    expect(cat([BILAN, SEM], 8804)).toBe('bilan_semelles');
    expect(cat([SEM], 2804)).toBe('semelles');
    expect(cat([BILAN], 6000)).toBe('bilan');
    expect(cat([PEDI, FRAIS], 3750)).toBe('pedicurie');
    expect(cat([FRAIS], 250)).toBe('autres');
  });
});

describe('ventilation d’une facture sur ses lignes', () => {
  const somme = (items, k) => items.reduce((s, i) => s + i[k], 0);
  it('exemple de Joël : bilan 35,10 + semelles 28,86 vendus 160 € → somme = 160 €, complément sur les semelles', () => {
    const d = F(
      'F-1',
      '2026-03-05',
      [L('POD-1,17', 'Bilan', 3510), L('LPP-2140455', 'Semelles pointure > 37', 2886)],
      16000,
      { part_secu_cents: 3688 }
    );
    const items = m._comptaVentiler(d, {});
    expect(somme(items, 'ca')).toBe(16000);
    expect(somme(items, 'secu')).toBe(3688);
    expect(items[0].ca).toBe(3510);
    expect(items[1].ca).toBe(16000 - 3510);
  });
  it('remise : répartie au prorata, la somme reste exacte', () => {
    const d = F('F-2', '2026-03-05', [BILAN, PEDI], 9000);
    const items = m._comptaVentiler(d, {});
    expect(somme(items, 'ca')).toBe(9000);
    expect(items.every((i) => i.ca > 0)).toBe(true);
  });
  it('quantités et facture sans ligne', () => {
    const d = F('F-3', '2026-03-05', [L('PED-1', 'Soin', 1000, 3)], 3000);
    expect(m._comptaVentiler(d, {})[0]).toMatchObject({ ca: 3000, qte: 3 });
    expect(m._comptaVentiler(F('F-4', '2026-03-05', [], 1234), {})).toEqual([
      {
        cat: 'autres',
        cle: 'sans-detail',
        libelle: 'Sans détail',
        code: null,
        qte: 1,
        ca: 1234,
        secu: 0,
      },
    ]);
  });
  it('le partage ne perd jamais un centime', () => {
    for (const [t, p] of [
      [100, [1, 1, 1]],
      [1, [5, 5]],
      [7, [0, 0]],
      [10001, [333, 667, 1]],
    ]) {
      expect(m._comptaPartager(t, p).reduce((s, v) => s + v, 0)).toBe(t);
    }
  });
});

describe('périodes et agrégats', () => {
  it('clés jour / semaine ISO / mois / année', () => {
    expect(m._comptaCle('2026-12-09', 'jour')).toBe('2026-12-09');
    expect(m._comptaCle('2026-12-09', 'mois')).toBe('2026-12');
    expect(m._comptaCle('2026-12-09', 'annee')).toBe('2026');
    expect(m._comptaCle('2026-12-09', 'semaine')).toBe('2026-S50');
    expect(m._comptaCle('2027-01-01', 'semaine')).toBe('2026-S53'); // vendredi : semaine ISO de 2026
    expect(m._comptaCle('2024-12-30', 'semaine')).toBe('2025-S01');
    expect(m._comptaCle('n’importe quoi', 'mois')).toBe(null);
  });
  const DOCS = [
    F('F-1', '2026-01-10', [BILAN, SEM], 12000, { part_secu_cents: 1000 }),
    F('F-2', '2026-01-20', [PEDI], 3500, { paiement_mode: null, paiement_date: null }),
    F('F-3', '2026-02-02', [SEM], 9000),
    F('F-4', '2025-12-31', [BILAN], 6000),
    { ...F('D-1', '2026-01-11', [BILAN], 6000), type: 'devis' },
    { ...F('F-5', '2026-01-12', [BILAN], 6000), statut: 'brouillon' },
  ];
  it('ne compte que les factures émises (ni devis ni brouillons)', () => {
    expect(m._comptaFacturesValides(DOCS).map((d) => d.numero)).toEqual([
      'F-1',
      'F-2',
      'F-3',
      'F-4',
    ]);
  });
  it('CA par mois, Sécu / patient, acquittées', () => {
    const s = m._comptaSerie(DOCS, {}, 'mois');
    expect(s['2026-01']).toMatchObject({
      ca: 15500,
      secu: 1000,
      patient: 14500,
      nb: 2,
      nbAcq: 1,
      caAcq: 12000,
    });
    expect(s['2026-02'].ca).toBe(9000);
    expect(s['2025-12'].ca).toBe(6000);
    expect(m._comptaTotaux(DOCS, {}).ca).toBe(30500);
  });
  it('par type de facture et par acte (la somme égale le CA)', () => {
    const t = m._comptaTotaux(DOCS, {});
    expect(Object.values(t.parCat).reduce((s, c) => s + c.ca, 0)).toBe(t.ca);
    expect(Object.values(t.parActe).reduce((s, a) => s + a.ca, 0)).toBe(t.ca);
    expect(t.parCat.bilan_semelles).toEqual({ ca: 12000, nb: 1 });
    expect(t.parCat.semelles.nb).toBe(1);
    expect(t.parCat.pedicurie.nb).toBe(1);
  });
  it('mois forts en semelles et en bilans', () => {
    const sem = m._comptaMoisForts(DOCS, {}, 'semelles', 5);
    expect(sem.map((x) => x.cle)).toEqual(['2026-02', '2026-01']);
    expect(sem[0]).toMatchObject({ ca: 9000, nb: 1 });
    const bil = m._comptaMoisForts(DOCS, {}, 'bilans', 5);
    expect(bil.map((x) => x.cle)).toEqual(['2026-01', '2025-12']); // égalité à 60 € : le plus récent d'abord
  });
  it('évolution en % et mois affichés', () => {
    expect(m._comptaEvolution(150, 100)).toBe(50);
    expect(m._comptaEvolution(50, 100)).toBe(-50);
    expect(m._comptaEvolution(50, 0)).toBe(null);
    expect(m._comptaClesAffichees({}, 'mois', '2026')).toHaveLength(12);
    expect(m._comptaClesAffichees({ '2026-02-01': {}, '2026-01-05': {} }, 'jour', '2026')).toEqual([
      '2026-01-05',
      '2026-02-01',
    ]);
  });
  it('période : année ou mois, par date de facture', () => {
    expect(m._comptaDocsPeriode(DOCS, '2026').map((d) => d.numero)).toEqual(['F-1', 'F-2', 'F-3']);
    expect(m._comptaDocsPeriode(DOCS, '2026-01').map((d) => d.numero)).toEqual(['F-1', 'F-2']);
  });
  it('graphique SVG : une barre par période non vide, titre échappé', () => {
    const s = m._comptaSerie(DOCS, {}, 'mois');
    const svg = m._comptaSvgBarres(m._comptaClesAffichees(s, 'mois', '2026'), 'mois', s);
    expect(svg.startsWith('<svg')).toBe(true);
    expect(svg).toContain('janvier 2026');
    expect((svg.match(/<rect/g) || []).length).toBeGreaterThanOrEqual(3);
  });
});

describe('export CSV comptable', () => {
  const DOCS = [
    F('F-2', '2026-02-02', [SEM], 9000, {
      part_secu_cents: 1682,
      tiers_payant: true,
      patient: { nom: '=CMD()', prenom: 'Paul' },
    }),
    F('F-1', '2026-01-10', [BILAN, SEM], 12000),
    F('F-3', '2026-01-20', [PEDI], 3500, { paiement_mode: null, paiement_date: null }),
  ];
  it('seulement les factures acquittées, triées, montants au format français, BOM', () => {
    const csv = m._comptaCsvFactures(DOCS, {});
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    const lignes = csv.trim().split('\r\n');
    expect(lignes).toHaveLength(3);
    expect(lignes[1]).toContain(
      'F-1;10/01/2026;Fictif Paul;Bilan + semelles;120,00;0,00;120,00;non;Carte bancaire;10/01/2026'
    );
    expect(lignes[2]).toContain('90,00;16,82;73,18;oui');
    expect(csv).not.toContain('F-3');
  });
  it('une cellule qui commence par = est neutralisée', () => {
    expect(m._comptaCsvCellule('=CMD()')).toBe("'=CMD()");
    expect(m._comptaCsvFactures(DOCS, {})).toContain("'=CMD() Paul");
    expect(m._comptaCsvCellule('a;b')).toBe('"a;b"');
    expect(m._comptaCsvCellule('dit "oui"')).toBe('"dit ""oui"""');
  });
  it('détail par acte : la somme des montants égale le total des factures acquittées', () => {
    const lignes = m._comptaCsvLignes(DOCS, {}).trim().split('\r\n').slice(1);
    const total = lignes.reduce((s, l) => s + Number(l.split(';')[6].replace(',', '.')), 0);
    expect(Math.round(total * 100)).toBe(21000);
  });
});

describe('impression groupée', () => {
  it('une page par facture, titre échappé', () => {
    const h = m._htmlPageImpressionLot(
      [F('F-1', '2026-01-01', [BILAN], 6000), F('F-2', '2026-01-02', [BILAN], 6000)],
      'A <b>'
    );
    expect((h.match(/page-break-after:always/g) || []).length).toBe(2);
    expect(h).toContain('A &lt;b&gt;');
    expect(h).toContain('F-1');
    expect(h).toContain('F-2');
  });
});
