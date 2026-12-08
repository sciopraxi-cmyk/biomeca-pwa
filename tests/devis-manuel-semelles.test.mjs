// Devis MANUEL de semelles (bouton « Générer le devis (semelles) » des 3 bilans) + fin du devis automatique.
// Fonctions réelles de js/biomeca.js. Données FICTIVES.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fonction } from './helpers/extraire-biomeca.mjs';

const SRC = readFileSync(new URL('../js/biomeca.js', import.meta.url), 'utf8');
const HTML = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

function monter(o = {}) {
  const j = { navs: [], renders: 0, alertes: [], restreint: 0, bascules: [], cases: [] };
  const corps = [
    'let _actesCache = []; let _docEdition = null;',
    'const currentPatient = __pat;',
    `const _accessPermetCreationDocument = () => ${o.accesLimite ? 'false' : 'true'};`,
    'const showAccessRestrictedModal = () => { __j.restreint++; };',
    'const chargerActes = async () => { _actesCache = __actes; };',
    'const nav = (id) => { __j.navs.push(id); };',
    'const nouveauDocument = (t) => { _docEdition = { type: t, lignes: [] }; };',
    'const renderDocumentsPage = async () => { __j.renders++; };',
    'const basculerActeDocument = (id, c) => { __j.bascules.push([id, c]); _docEdition.lignes.push({ acte_id: id }); };',
    'const _ligneDepuisActe = (a) => ({ acte_id: a.id });',
    'const alert = (m) => { __j.alertes.push(m); };',
    'const document = { querySelectorAll: () => __j.cases };',
    fonction('_acteEstSemelle'),
    fonction('genererDevisSemelles'),
    'return { _acteEstSemelle, genererDevisSemelles, get ed() { return _docEdition; } };',
  ].join('\n');
  const f = new Function('__pat', '__actes', '__j', corps)(
    Object.prototype.hasOwnProperty.call(o, 'patient') ? o.patient : { id: 1, nom: 'Fictif' },
    o.actes || [],
    j
  );
  return { f, j };
}
const LPP = { id: 'a1', code: 'LPP-2180450', libelle: 'Orthèses plantaires', actif: true };
const PERSO = {
  id: 'a2',
  code: null,
  perso: true,
  libelle: 'Semelles sport sur mesure',
  actif: true,
};
const BILAN = { id: 'a3', code: 'POD-1', libelle: 'Bilan podologique', actif: true };

describe('actes de semelles', () => {
  const { f } = monter();
  it('LPP par code ou par référence, ou titre « semelle » ; jamais un autre acte ni un acte désactivé', () => {
    expect(f._acteEstSemelle(LPP)).toBe(true);
    expect(
      f._acteEstSemelle({ id: 'x', perso: true, acte_reference: 'LPP-2122121', libelle: 'Paire X' })
    ).toBe(true);
    expect(f._acteEstSemelle(PERSO)).toBe(true);
    expect(f._acteEstSemelle(BILAN)).toBe(false);
    expect(f._acteEstSemelle({ ...LPP, actif: false })).toBe(false);
    expect(f._acteEstSemelle(null)).toBe(false);
  });
});

describe('genererDevisSemelles', () => {
  it('un seul acte de semelles : brouillon de devis ouvert dans Documents, acte coché, rien d\u2019émis', async () => {
    const { f, j } = monter({ actes: [BILAN, LPP] });
    await f.genererDevisSemelles();
    expect(j.navs).toEqual(['pg-documents']);
    expect(f.ed.type).toBe('devis');
    expect(j.bascules).toEqual([['a1', true]]);
    expect(f.ed.infoSemelles).toMatch(/Orthèses plantaires/);
    expect(f.ed.infoSemelles).toMatch(/Émettre/);
  });
  it('un seul acte : la case du catalogue correspondante est cochée', async () => {
    const { f, j } = monter({ actes: [BILAN, LPP] });
    const c1 = { checked: false, getAttribute: () => "basculerActeDocument('a3', this.checked)" };
    const c2 = { checked: false, getAttribute: () => "basculerActeDocument('a1', this.checked)" };
    j.cases.push(c1, c2);
    await f.genererDevisSemelles();
    expect([c1.checked, c2.checked]).toEqual([false, true]);
  });
  it('plusieurs actes de semelles : brouillon vide, le praticien choisit', async () => {
    const { f, j } = monter({ actes: [LPP, PERSO, BILAN] });
    await f.genererDevisSemelles();
    expect(f.ed.type).toBe('devis');
    expect(j.bascules).toEqual([]);
    expect(f.ed.infoSemelles).toMatch(/cochez/);
  });
  it('aucun acte de semelles : brouillon vide + message', async () => {
    const { f, j } = monter({ actes: [BILAN] });
    await f.genererDevisSemelles();
    expect(j.bascules).toEqual([]);
    expect(f.ed.infoSemelles).toMatch(/aucun acte de semelles/);
  });
  it('sans patient : message, rien ne s\u2019ouvre', async () => {
    const { f, j } = monter({ patient: null, actes: [LPP] });
    await f.genererDevisSemelles();
    expect(j.navs).toEqual([]);
    expect(j.alertes.length).toBe(1);
  });
  it('abonnement terminé : fenêtre d\u2019accès limité, rien ne s\u2019ouvre', async () => {
    const { f, j } = monter({ accesLimite: true, actes: [LPP] });
    await f.genererDevisSemelles();
    expect(j.restreint).toBe(1);
    expect(j.navs).toEqual([]);
  });
});

describe('pas de devis automatique', () => {
  it('le code du devis automatique a disparu', () => {
    for (const n of [
      '_devisAutoApresImport',
      '_devisAutoPlanifier',
      '_devisAutoCreerUn',
      '_rdvDevis',
      'acte-sync-doctolib',
    ])
      expect(SRC.includes(n) || HTML.includes(n), n).toBe(false);
  });
  it('le bouton est dans les 3 bilans, vers genererDevisSemelles', () => {
    const n = (s) => s.split('onclick="genererDevisSemelles()"').length - 1;
    expect(n(HTML)).toBe(2); // sport + podopédiatrie
    expect(n(SRC)).toBe(1); // posturo (page injectée par JS)
    expect(HTML).toMatch(/id="sp-devis-semelles"/);
    expect(HTML).toMatch(/id="podo-devis-semelles"/);
    expect(SRC).toMatch(/id="po-devis-semelles"/);
  });
  it('« un devis vous attend » ne part qu\u2019à l\u2019émission manuelle d\u2019un devis', () => {
    const em = fonction('emettreDocumentCourant');
    expect(em).toMatch(
      /emis\.type === 'devis' && currentPatient\) notifierEvenement\('email_essai'/
    );
    expect(fonction('_rdvOrganiser')).not.toMatch(/devis/i);
  });
});
