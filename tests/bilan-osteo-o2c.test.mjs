// ═══════════════════════════════════════════════════════════
// Bilan ostéopathie, lot O2c : onglet 6 « Mesures » (NPRS + PSFS,
// score et variation vs bilan Initial). Logique pure + gabarit + câblage.
// Données FICTIVES uniquement. Validé par Joël le 25/12/2026.
// ═══════════════════════════════════════════════════════════
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { RACINE } from './helpers/mirror-diff.mjs';

const SRC_O1 = readFileSync(join(RACINE, 'js/bilan-osteo.js'), 'utf8');
const SRC = readFileSync(
  process.env.OSTEO_EXAMEN_SRC || join(RACINE, 'js/bilan-osteo-examen.js'),
  'utf8'
);
const lire = (f) => readFileSync(join(RACINE, f), 'utf8');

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
  vm.runInContext(SRC, ctx);
  return ctx;
}
const C = monter();
const run = (code, ctx = C) => vm.runInContext(code, ctx);
const fx = (o) => JSON.stringify(o);
// clé → valeur, pratique pour des objets de bilan sans échapper les noms courts.
const dos = (...paires) => Object.fromEntries(paires);
const variation = (d, ini) => run(`_osteoMesuresVariation(${fx(d)}, ${fx(ini)})`);

describe('Lecture des scores (onglet Mesures)', () => {
  it('_osteoNum : absent, vide, non numérique → null ; numérique → nombre', () => {
    expect(run('_osteoNum({}, "x")')).toBeNull();
    expect(run('_osteoNum(null, "x")')).toBeNull();
    expect(run(`_osteoNum({x:''}, 'x')`)).toBeNull();
    expect(run(`_osteoNum({x:'abc'}, 'x')`)).toBeNull();
    expect(run(`_osteoNum({x:'7'}, 'x')`)).toBe(7);
  });
  it('_osteoDelta : null si une valeur manque, sinon arrondi au dixième', () => {
    expect(run('_osteoDelta(null, 5)')).toBeNull();
    expect(run('_osteoDelta(3, null)')).toBeNull();
    expect(run('_osteoDelta(3, 7)')).toBe(-4);
    expect(run('_osteoDelta(7, 4.222)')).toBe(2.8); // 7 - 4.222 = 2.778 → 2.8
  });
  it('_osteoPsfsMoyenne est déjà fourni par bilan-osteo.js (aucune note → null)', () => {
    expect(run('_osteoPsfsMoyenne({})')).toBeNull();
    expect(run(`_osteoPsfsMoyenne({os_psfs_1_score:'6'})`)).toBe(6);
    expect(
      run(`_osteoPsfsMoyenne({os_psfs_1_score:'3', os_psfs_2_score:'5', os_psfs_3_score:'6'})`)
    ).toBeCloseTo(4.7, 1);
  });
});

describe('Variation vs bilan Initial', () => {
  it('premier bilan (initial null) : premier=true, deltas à null', () => {
    const v = variation({ os_nprs_actuelle: '5' }, null);
    expect(v.premier).toBe(true);
    expect(v.nprs).toEqual({ actuel: 5, initial: null, delta: null });
    expect(v.psfs.delta).toBeNull();
    v.activites.forEach((a) => expect(a.delta).toBeNull());
  });
  it('NPRS « Actuelle » : delta correct et indépendant des 3 autres intensités', () => {
    const v = variation(
      dos(['os_nprs_actuelle', '3'], ['os_nprs_pire', '9'], ['os_nprs_meilleure', '1']),
      dos(['os_nprs_actuelle', '7'], ['os_nprs_moyenne', '6'])
    );
    expect(v.nprs).toEqual({ actuel: 3, initial: 7, delta: -4 });
  });
  it('PSFS moyen : delta sur les moyennes, activités : delta par position (1↔1, 2↔2, 3↔3)', () => {
    const v = variation(
      dos(
        ['os_psfs_1_act', 'marcher'],
        ['os_psfs_1_score', '6'],
        ['os_psfs_2_score', '8'],
        ['os_psfs_3_score', '7']
      ),
      dos(
        ['os_psfs_1_act', 'marcher'],
        ['os_psfs_1_score', '3'],
        ['os_psfs_2_score', '5'],
        ['os_psfs_3_score', '6']
      )
    );
    expect(v.psfs.initial).toBeCloseTo(4.7, 1);
    expect(v.psfs.actuel).toBe(7);
    expect(v.psfs.delta).toBeCloseTo(2.3, 1);
    expect(v.activites.map((a) => a.delta)).toEqual([3, 3, 1]);
  });
  it('activité absente dans un des deux bilans : delta null pour cette activité seulement', () => {
    const v = variation(
      dos(['os_psfs_1_score', '5'], ['os_psfs_2_score', '7']),
      dos(['os_psfs_1_score', '5'], ['os_psfs_3_score', '2'])
    );
    expect(v.activites[0].delta).toBe(0);
    expect(v.activites[1].delta).toBeNull(); // actuel sans initial
    expect(v.activites[2].delta).toBeNull(); // initial sans actuel
  });
  it('ne modifie ni le bilan courant ni l’archive', () => {
    const d = dos(['os_nprs_actuelle', '5'], ['os_psfs_1_score', '6']);
    const ini = dos(['os_nprs_actuelle', '7'], ['os_psfs_1_score', '4']);
    const a = fx(d),
      b = fx(ini);
    variation(d, ini);
    expect(fx(d)).toBe(a);
    expect(fx(ini)).toBe(b);
  });
});

describe('Seuil de changement cliniquement important (MCID)', () => {
  it('NPRS : atteint seulement pour une baisse ≥ 2 points', () => {
    expect(run('_osteoMcidNprs(-3)')).toBe(true);
    expect(run('_osteoMcidNprs(-2)')).toBe(true);
    expect(run('_osteoMcidNprs(-1)')).toBe(false);
    expect(run('_osteoMcidNprs(0)')).toBe(false);
    expect(run('_osteoMcidNprs(null)')).toBe(false);
  });
  it('PSFS : atteint seulement pour une hausse ≥ 2 points', () => {
    expect(run('_osteoMcidPsfs(3)')).toBe(true);
    expect(run('_osteoMcidPsfs(2)')).toBe(true);
    expect(run('_osteoMcidPsfs(1)')).toBe(false);
    expect(run('_osteoMcidPsfs(null)')).toBe(false);
  });
});

describe('Sens clinique et formatage', () => {
  it('une baisse de douleur (NPRS) = mieux ; une hausse de fonction (PSFS) = mieux', () => {
    expect(run("_osteoSens(-2, 'nprs')")).toBe('mieux');
    expect(run("_osteoSens(2, 'nprs')")).toBe('pire');
    expect(run("_osteoSens(2, 'psfs')")).toBe('mieux');
    expect(run("_osteoSens(-2, 'psfs')")).toBe('pire');
    expect(run("_osteoSens(0, 'nprs')")).toBe('stable');
    expect(run("_osteoSens(null, 'psfs')")).toBe('stable');
  });
  it('_osteoMesureFmt : « — » si null, virgule décimale, « + » explicite en delta', () => {
    expect(run('_osteoMesureFmt(null)')).toBe('—');
    expect(run('_osteoMesureFmt(4.7)')).toBe('4,7');
    expect(run('_osteoMesureFmt(2, true)')).toBe('+2');
    expect(run('_osteoMesureFmt(-3, true)')).toBe('-3');
    expect(run('_osteoMesureFmt(0, true)')).toBe('0');
  });
  it('_osteoVariationLigne : signe, flèche et libellé français', () => {
    expect(run("_osteoVariationLigne('psfs', 4.7, 7, 2.3)")).toBe(
      'variation +2,3 points ↑ · amélioration'
    );
    expect(run("_osteoVariationLigne('nprs', 7, 3, -4)")).toBe(
      'variation -4 points ↓ · amélioration'
    );
    expect(run("_osteoVariationLigne('nprs', 3, 7, 4)")).toBe(
      'variation +4 points ↑ · aggravation'
    );
    expect(run("_osteoVariationLigne('nprs', 5, 5, 0)")).toBe('variation 0 points = · inchangé');
    expect(run("_osteoVariationLigne('nprs', 1, 2, 1)")).toBe('variation +1 point ↑ · aggravation');
    expect(run("_osteoVariationLigne('psfs', null, 4, null)")).toBe(
      'variation non calculable (—/10 → 4/10, valeur manquante)'
    );
  });
});

describe('Gabarit de l’onglet 6', () => {
  it('trois blocs (NPRS, PSFS, variation), sans <script> ni champ de saisie', () => {
    const h = run('_osteoHtmlMesures()');
    expect(h).toContain('Intensité de la douleur (NPRS, 0 à 10)');
    expect(h).toContain('Activités importantes (PSFS, 0 à 10)');
    expect(h).toContain('Variation depuis le bilan Initial');
    expect(h).toContain('id="osteo-mesures-nprs"');
    expect(h).toContain('id="osteo-mesures-psfs"');
    expect(h).toContain('id="osteo-mesures-variation"');
    expect(h).toContain('se remplissent dans l’onglet Anamnèse');
    expect(h).toContain('aucun champ à remplir');
    expect(h).not.toContain('<script');
    expect(h).not.toContain('data-field='); // lecture seule, aucune saisie
    expect(h).not.toContain('osteo-field');
  });
});

describe('Affichages déduits (_osteoMajMesures)', () => {
  function mini() {
    const els = {};
    const get = (id) =>
      els[id] || (els[id] = { id, className: '', textContent: '', style: {}, innerHTML: '' });
    return { els, doc: { getElementById: get, querySelectorAll: () => [] } };
  }
  it('premier bilan : bandeau « pas de variation », pas de delta', () => {
    const { els, doc } = mini();
    ['osteo-mesures-nprs', 'osteo-mesures-psfs', 'osteo-mesures-variation'].forEach((i) =>
      doc.getElementById(i)
    );
    const ctx = monter(doc);
    ctx.currentPatient = { bilansOsteo: [] };
    run(`_osteoMajMesures(${fx(dos(['os_nprs_actuelle', '5'], ['os_psfs_1_score', '6']))})`, ctx);
    expect(els['osteo-mesures-nprs'].innerHTML).toContain('Actuelle');
    expect(els['osteo-mesures-nprs'].innerHTML).toContain('5/10');
    expect(els['osteo-mesures-psfs'].innerHTML).toContain('Score PSFS (moyenne)');
    expect(els['osteo-mesures-variation'].innerHTML).toContain(
      'Premier bilan : pas de variation à afficher.'
    );
    expect(els['osteo-mesures-variation'].innerHTML).not.toContain('Variation');
  });
  it('contrôle vs Initial : delta NPRS et PSFS, détail par activité, bandeau MCID quand atteint', () => {
    const { els, doc } = mini();
    ['osteo-mesures-nprs', 'osteo-mesures-psfs', 'osteo-mesures-variation'].forEach((i) =>
      doc.getElementById(i)
    );
    const ctx = monter(doc);
    ctx.currentPatient = {
      bilansOsteo: [
        {
          label: 'Ostéo Initial',
          bilanDataOsteo: dos(
            ['os_nprs_actuelle', '7'],
            ['os_psfs_1_score', '4'],
            ['os_psfs_2_score', '5']
          ),
        },
      ],
    };
    run(
      `_osteoMajMesures(${fx(
        dos(['os_nprs_actuelle', '3'], ['os_psfs_1_score', '6'], ['os_psfs_2_score', '5'])
      )})`,
      ctx
    );
    const v = els['osteo-mesures-variation'].innerHTML;
    expect(v).toContain('7/10 → 3/10');
    expect(v).toContain('variation -4 points ↓ · amélioration');
    expect(v).toContain('Amélioration cliniquement importante de la douleur');
    expect(v).toContain('Détail par activité');
    expect(v).toContain('Act. 1');
  });
  it('aggravation NPRS : pas de bandeau ok, libellé « aggravation »', () => {
    const { els, doc } = mini();
    doc.getElementById('osteo-mesures-variation');
    const ctx = monter(doc);
    ctx.currentPatient = {
      bilansOsteo: [{ bilanDataOsteo: dos(['os_nprs_actuelle', '3']) }],
    };
    run(`_osteoMajMesures(${fx(dos(['os_nprs_actuelle', '7']))})`, ctx);
    const v = els['osteo-mesures-variation'].innerHTML;
    expect(v).toContain('variation +4 points ↑ · aggravation');
    expect(v).not.toContain('Amélioration cliniquement importante');
  });
  it('le libellé d’activité est échappé (pas d’injection HTML)', () => {
    const { els, doc } = mini();
    doc.getElementById('osteo-mesures-variation');
    doc.getElementById('osteo-mesures-psfs');
    const ctx = monter(doc);
    ctx.currentPatient = {
      bilansOsteo: [{ bilanDataOsteo: dos(['os_psfs_1_act', 'a<b>&', 'os_psfs_1_score', '4']) }],
    };
    run(
      `_osteoMajMesures(${fx(dos(['os_psfs_1_act', '<img src=x onerror=alert(1)>', 'os_psfs_1_score', '6']))})`,
      ctx
    );
    expect(els['osteo-mesures-psfs'].innerHTML).not.toContain('<img');
    expect(els['osteo-mesures-psfs'].innerHTML).toContain('&lt;img');
    expect(els['osteo-mesures-variation'].innerHTML).not.toContain('<img');
  });
  it('sans éléments de page, ne plante pas', () => {
    expect(() => run('_osteoMajMesures({})')).not.toThrow();
  });
});

describe('Câblage O2c (onglet actif, montage, rafraîchissement)', () => {
  it('l’onglet 6 « Mesures » est actif, le 9 est actif aussi (O3c)', () => {
    const o = run('JSON.parse(JSON.stringify(OSTEO_ONGLETS))');
    expect(o[5]).toMatchObject({ n: 'Mesures', lot: 'O2c' });
    expect(o[5].prevu).toBeUndefined();
    expect(o[6]).toMatchObject({ n: 'Synthèse', lot: 'O3' });
    expect(o[6].prevu).toBeUndefined();
    expect(o[7]).toMatchObject({ n: 'Traitement' });
    expect(o[7].prevu).toBeUndefined();
    expect(o[8].prevu).toBeUndefined();
    expect(o.length).toBe(10);
  });
  it('bilan-osteo.js monte l’onglet Mesures et rafraîchit ses affichages', () => {
    expect(SRC_O1).toMatch(/_osteoHtmlMesures\(\)/);
    expect(SRC_O1).toMatch(/_osteoMajMesures\(d\)/);
  });
  it('exposé en global et déclaré à ESLint (pas de no-undef)', () => {
    expect(lire('eslint.config.js')).toMatch(/'js\/bilan-osteo-examen\.js'/);
  });
  it('le service worker est au moins en v374 (version de ce lot)', () => {
    const v = Number(lire('service-worker.js').match(/biomeca-v(\d+)/)[1]);
    expect(v).toBeGreaterThanOrEqual(374);
  });
});
