// ═══════════════════════════════════════════════════════════
// Bilan ostéopathie, lot O3a : onglet 7 « Synthèse » (hypothèses,
// classification, dysfonctions somatiques, Maitland, pronostic, décision).
// Données FICTIVES uniquement. Validé par Joël le 25/12/2026.
// ═══════════════════════════════════════════════════════════
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { RACINE } from './helpers/mirror-diff.mjs';

const lire = (f) => readFileSync(join(RACINE, f), 'utf8');
const SRC_O1 = lire('js/bilan-osteo.js');
const SRC_EX = process.env.OSTEO_EXAMEN_SRC
  ? readFileSync(process.env.OSTEO_EXAMEN_SRC, 'utf8')
  : lire('js/bilan-osteo-examen.js');
const SRC_O3 = process.env.OSTEO_O3_SRC
  ? readFileSync(process.env.OSTEO_O3_SRC, 'utf8')
  : lire('js/bilan-osteo-o3.js');

function monter(doc) {
  const ctx = {
    patients: [],
    currentPatient: null,
    window: {},
    document: doc || { getElementById: () => null, querySelectorAll: () => [] },
    crypto: { randomUUID: () => 'uuid-fictif' },
    savePatients() {},
    nav() {},
  };
  vm.createContext(ctx);
  vm.runInContext(SRC_O1, ctx);
  vm.runInContext(SRC_EX, ctx);
  vm.runInContext(SRC_O3, ctx);
  return ctx;
}
const C = monter();
const run = (code, ctx = C) => vm.runInContext(code, ctx);

describe('Données cliniques de la synthèse', () => {
  it('catégories d’hypothèse : non vides, ids uniques, avec « autre »', () => {
    const cats = run('OSTEO_SYNTHESE_CATEGORIES');
    expect(cats.length).toBeGreaterThanOrEqual(10);
    const ids = cats.map((c) => c[0]);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toContain('autre');
    cats.forEach((c) => expect(c[1].trim().length).toBeGreaterThan(0));
  });
  it('types de dysfonction somatique : non vides, ids uniques', () => {
    const types = run('OSTEO_SYNTHESE_DYSF_TYPES');
    const ids = types.map((t) => t[0]);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toContain('autre');
  });
  it('les 14 régions de l’examen servent aux dysfonctions somatiques', () => {
    expect(run('OSTEO_REGIONS.length')).toBe(14);
  });
});

describe('Dose suggérée (Maitland)', () => {
  it('douce si très irritable / irritable / sévérité forte', () => {
    expect(run("_osteoDoseSuggest('faible', 'tres')")).toBe('douce');
    expect(run("_osteoDoseSuggest('faible', 'irritable')")).toBe('douce');
    expect(run("_osteoDoseSuggest('forte', 'peu')")).toBe('douce');
  });
  it('modérée sinon, dès qu’une réponse est renseignée', () => {
    expect(run("_osteoDoseSuggest('moderee', 'peu')")).toBe('moderee');
    expect(run("_osteoDoseSuggest('faible', 'peu')")).toBe('moderee');
  });
  it('null sans aucune information', () => {
    expect(run('_osteoDoseSuggest(undefined, undefined)')).toBeNull();
  });
});

describe('Gabarit de l’onglet 7', () => {
  const h = run('_osteoHtmlSynthese()');
  it('contient les 7 blocs et la mention CIM-10 M99', () => {
    [
      'Hypothèses',
      'Classification',
      'Dysfonctions somatiques retenues (CIM-10 M99)',
      'Sévérité · Irritabilité · Nature (Maitland)',
      'Pronostic',
      'Décision',
      'Synthèses des autres bilans',
    ].forEach((t) => expect(h).toContain(t));
  });
  it('contient les champs attendus (data-field)', () => {
    [
      'os_hyp_p_cat',
      'os_hyp_p_proba',
      'os_clas_type',
      'os_clas_nature',
      'os_clas_stade',
      'os_dysf_1_region',
      'os_sin_sev',
      'os_sin_irrit',
      'os_sin_nature',
      'os_sin_dose',
      'os_decision',
      'os_pro_fav',
    ].forEach((k) => expect(h).toContain('data-field="' + k + '"'));
  });
  it('3 différentielles et 5 dysfonctions', () => {
    expect(h.match(/os_hyp_d\d_cat/g)).toHaveLength(3);
    expect(h.match(/os_dysf_\d_region/g)).toHaveLength(5);
  });
  it('sans <script>', () => {
    expect(h).not.toContain('<script');
  });
});

describe('Affichages déduits (_osteoMajSynthese)', () => {
  function mini(doseRadios) {
    const els = {};
    const get = (id) =>
      els[id] ||
      (els[id] = {
        id,
        className: '',
        textContent: '',
        style: {},
        innerHTML: '',
        checked: false,
        value: '',
      });
    return {
      els,
      doc: {
        getElementById: get,
        querySelectorAll: (sel) => (sel.includes('os_sin_dose') ? doseRadios || [] : []),
      },
    };
  }
  it('drapeaux jaunes repris : cochés listés, sinon « aucun »', () => {
    const { els, doc } = mini();
    doc.getElementById('osteo-synthese-drapeaux');
    doc.getElementById('osteo-synthese-decision-rappel');
    const ctx = monter(doc);
    run('_osteoMajSynthese({ os_yf_peur: true, os_yf_detresse: true })', ctx);
    const html = els['osteo-synthese-drapeaux'].innerHTML;
    expect(html).toContain('Peur du mouvement');
    expect(html).toContain('Détresse émotionnelle');
    expect(html).toContain('2 drapeau(x) jaune(s)');

    run('_osteoMajSynthese({})', ctx);
    expect(els['osteo-synthese-drapeaux'].innerHTML).toContain('Aucun drapeau jaune relevé');
  });
  it('décision « urgence » / « orienter » affiche un rappel, sinon vide', () => {
    const { els, doc } = mini();
    doc.getElementById('osteo-synthese-decision-rappel');
    const ctx = monter(doc);
    run('_osteoMajSynthese({ os_decision: "urgence" })', ctx);
    expect(els['osteo-synthese-decision-rappel'].innerHTML).toContain('Urgence');
    run('_osteoMajSynthese({ os_decision: "orienter" })', ctx);
    expect(els['osteo-synthese-decision-rappel'].innerHTML).toContain('Orientation médicale');
    run('_osteoMajSynthese({ os_decision: "traiter" })', ctx);
    expect(els['osteo-synthese-decision-rappel'].innerHTML).toBe('');
  });
  it('dose pré-cochée « douce » si irritable, mais pas écrasée si déjà choisie', () => {
    const radios = [
      { value: 'douce', checked: false },
      { value: 'moderee', checked: false },
      { value: 'forte', checked: false },
    ];
    const { doc } = mini(radios);
    const ctx = monter(doc);
    run('_osteoMajSynthese({ os_sin_irrit: "tres", os_sin_sev: "faible" })', ctx);
    expect(radios.find((r) => r.value === 'douce').checked).toBe(true);

    // Déjà choisi « forte » → la suggestion ne doit pas l'écraser.
    const radios2 = [
      { value: 'douce', checked: false },
      { value: 'moderee', checked: false },
      { value: 'forte', checked: true },
    ];
    const { doc: doc2 } = mini(radios2);
    const ctx2 = monter(doc2);
    run('_osteoMajSynthese({ os_sin_irrit: "tres", os_sin_dose: "forte" })', ctx2);
    expect(radios2.find((r) => r.value === 'forte').checked).toBe(true);
    expect(radios2.find((r) => r.value === 'douce').checked).toBe(false);
  });
  it('sans éléments de page, ne plante pas', () => {
    expect(() => run('_osteoMajSynthese({})')).not.toThrow();
  });
});

describe('Câblage O3a (onglet, chargement, service worker, eslint, version)', () => {
  it('l’onglet 7 « Synthèse » est actif, le 9 est actif aussi (O3c)', () => {
    const o = run('JSON.parse(JSON.stringify(OSTEO_ONGLETS))');
    expect(o[6]).toMatchObject({ n: 'Synthèse', lot: 'O3' });
    expect(o[6].prevu).toBeUndefined();
    expect(o[7]).toMatchObject({ n: 'Traitement' });
    expect(o[7].prevu).toBeUndefined();
    expect(o[8].prevu).toBeUndefined();
    expect(o.length).toBe(10);
  });
  it('index.html charge bilan-osteo-o3.js juste après bilan-osteo-examen.js, une seule fois', () => {
    const html = lire('index.html');
    expect(html).toContain(
      '<script src="js/bilan-osteo-examen.js"></script>\n<script src="js/bilan-osteo-o3.js"></script>'
    );
    expect(html.match(/js\/bilan-osteo-o3\.js/g).length).toBe(1);
  });
  it('mis en cache hors ligne et déclaré à ESLint', () => {
    expect(lire('service-worker.js')).toMatch(/\.\/js\/bilan-osteo-o3\.js/);
    expect(lire('eslint.config.js')).toMatch(/'js\/bilan-osteo-o3\.js'/);
  });
  it('bilan-osteo.js monte l’onglet et rafraîchit la synthèse', () => {
    expect(SRC_O1).toMatch(/_osteoHtmlSynthese\(\)/);
    expect(SRC_O1).toMatch(/_osteoMajSynthese\(d\);/);
  });
  it('version du service worker au moins v375', () => {
    const v = Number(lire('service-worker.js').match(/biomeca-v(\d+)/)[1]);
    expect(v).toBeGreaterThanOrEqual(375);
  });
});
