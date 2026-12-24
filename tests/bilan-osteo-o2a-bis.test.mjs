// ═══════════════════════════════════════════════════════════
// Bilan ostéopathie, lot O2a-bis : sensibilité / spécificité affichées pour chaque test,
// rapports de vraisemblance, test témoin par pathologie (meilleur rapport de cotes diagnostique)
// et suite proposée (positif : spécificité décroissante ; négatif : sensibilité décroissante).
// Données FICTIVES uniquement ; chiffres de la littérature (fichier documents/O2a-bis_chiffres…).
// ═══════════════════════════════════════════════════════════
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { RACINE } from './helpers/mirror-diff.mjs';

// OSTEO_EXAMEN_SRC : outillage de sabotage (copie mutée hors dépôt). Jamais défini dans la suite normale.
const SRC_O1 = readFileSync(join(RACINE, 'js/bilan-osteo.js'), 'utf8');
const SRC = readFileSync(
  process.env.OSTEO_EXAMEN_SRC || join(RACINE, 'js/bilan-osteo-examen.js'),
  'utf8'
);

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
const J = (code) => JSON.parse(run(`JSON.stringify(${code})`));
const REG = J('OSTEO_REGIONS');
const SESP = J('OSTEO_SESP');
const PATHO = J('OSTEO_PATHOLOGIES');
const temoin = (pid) => J(`_osteoTemoin('${pid}')`);
const etat = (d, pid) => J(`_osteoTemoinEtat(${fx(d)}, '${pid}')`);
const ids = (l) => l.map((x) => x.id);

describe('Rapports de vraisemblance et rapport de cotes (DOR)', () => {
  const r = (se, sp) => J(`_osteoRatios(${se}, ${sp})`);
  it('LR+ = Se / (100 − Sp), LR− = (100 − Se) / Sp, DOR = LR+ / LR−', () => {
    const x = r(80, 90);
    expect(x.lrp).toBeCloseTo(8, 5);
    expect(x.lrm).toBeCloseTo(20 / 90, 5);
    expect(x.dor).toBeCloseTo(8 / (20 / 90), 5);
  });
  it('Spurling 53 / 92 : LR+ 6,6, LR− 0,51, DOR 13', () => {
    const x = r(53, 92);
    expect(x.lrp).toBeCloseTo(6.625, 3);
    expect(x.lrm).toBeCloseTo(0.5109, 3);
    expect(x.dor).toBeCloseTo(12.97, 1);
  });
  it('un test sans pouvoir (Se + Sp = 100) a un DOR de 1', () => {
    expect(r(60, 40).dor).toBeCloseTo(1, 5);
  });
  it('bornes : Sp 100 donne un LR+ infini, Se 100 un LR− nul, sans NaN', () => {
    const a = J(
      `(() => { const x = _osteoRatios(50, 100); return [String(x.lrp), String(x.dor)]; })()`
    );
    expect(a).toEqual(['Infinity', 'Infinity']);
    const b = J(
      `(() => { const x = _osteoRatios(100, 50); return [String(x.lrm), String(x.dor)]; })()`
    );
    expect(b).toEqual(['0', 'Infinity']);
  });
  it('affichage : virgule décimale, 1 décimale pour LR+, 2 pour LR−', () => {
    expect(run('_osteoFmt(6.625, 1)')).toBe('6,6');
    expect(run('_osteoFmt(0.5109, 2)')).toBe('0,51');
    expect(run('_osteoFmt(Infinity, 1)')).toBe('∞');
  });
});

describe('Données Se / Sp : intégrité', () => {
  it('chaque entrée a se et sp entre 0 et 100 (ou absents), une qualité connue et une source', () => {
    Object.entries(SESP).forEach(([id, s]) => {
      // O2b : une valeur peut manquer (null) ou être une plage (seTxt), jamais les deux valeurs absentes.
      [s.se, s.sp].forEach((v) => {
        if (v !== null) {
          expect(v, id).toBeGreaterThanOrEqual(0);
          expect(v, id).toBeLessThanOrEqual(100);
        }
      });
      expect(s.se !== null || s.sp !== null || !!s.seTxt, id).toBe(true);
      expect(['ma', 'rs', 'e', 's'], id).toContain(s.q);
      expect(s.src.length, id).toBeGreaterThan(8);
    });
  });
  it('chaque entrée correspond à un test de l’écran et à une pathologie connue', () => {
    Object.entries(SESP).forEach(([id, s]) => {
      const dans = REG.some((r) => r.tests.some((t) => t.id === id));
      expect(dans, id).toBe(true);
      expect(
        PATHO.some((p) => p.id === s.p),
        id
      ).toBe(true);
    });
  });
  it('chaque test d’une pathologie existe et pointe vers elle', () => {
    PATHO.forEach((p) => {
      const reg = REG.find((r) => r.id === p.reg);
      expect(reg, p.id).toBeTruthy();
      p.tests.forEach((id) => {
        expect(
          reg.tests.some((t) => t.id === id),
          p.id + '/' + id
        ).toBe(true);
        // O2b : un test sans aucun chiffre lu n'a pas d'entrée (« Se / Sp non établies »).
        if (SESP[id]) expect(SESP[id].p, id).toBe(p.id);
      });
    });
  });
  it('un test ne figure que dans une seule pathologie', () => {
    const tous = PATHO.flatMap((p) => p.tests);
    expect(new Set(tous).size).toBe(tous.length);
  });
  it('seuls les tests sans chiffre trouvé n’ont pas d’entrée : flexion cranio-cervicale et endurance', () => {
    const sans = REG.filter((r) => ['cerv', 'lomb', 'bass', 'epau'].includes(r.id))
      .flatMap((r) => r.tests.map((t) => t.id))
      .filter((id) => !SESP[id]);
    expect(sans.sort()).toEqual(['endur', 'flexcc']);
    expect(run(`_osteoSeSpTexte('flexcc')`)).toBe('(Se / Sp non établies)');
    expect(run(`_osteoSeSpTexte('endur')`)).toBe('(Se / Sp non établies)');
  });
  it('chiffres de la littérature (spot-checks lus en ligne le 23/12/2026)', () => {
    expect([SESP.spurling.se, SESP.spurling.sp]).toEqual([53, 92]);
    expect([SESP.thigh.se, SESP.thigh.sp]).toEqual([91, 66]);
    expect([SESP.hawk.se, SESP.hawk.sp]).toEqual([80, 56]);
    expect([SESP.appr.se, SESP.appr.sp]).toEqual([66, 95]);
    expect([SESP.reloc.se, SESP.reloc.sp]).toEqual([81, 92]);
    expect([SESP.slump.se, SESP.slump.sp]).toEqual([84, 83]);
    expect([SESP.frt.se, SESP.frt.sp]).toEqual([91, 90]);
  });
  it('le chiffre issu d’une source secondaire est marqué comme tel (rotation < 60°)', () => {
    expect(SESP.rot60.q).toBe('s');
    expect(run(`_osteoSeSpTexte('rot60')`)).toContain('source secondaire');
  });
});

describe('Affichage « (Se … · Sp …) » après chaque test', () => {
  it('texte complet d’un test : Se, Sp, LR+, LR−, pathologie, qualité', () => {
    expect(run(`_osteoSeSpTexte('spurling')`)).toBe(
      '(Se 53 % · Sp 92 % · LR+ 6,6 · LR− 0,51 · radiculopathie cervicale · méta-analyse)'
    );
    expect(run(`_osteoSeSpTexte('thigh')`)).toBe(
      '(Se 91 % · Sp 66 % · LR+ 2,7 · LR− 0,14 · douleur sacro-iliaque · méta-analyse)'
    );
  });
  it('un test étudié pour une autre pathologie le dit (Trendelenburg : moyen fessier)', () => {
    expect(run(`_osteoSeSpTexte('trend')`)).toContain('tendinopathie du moyen fessier');
    expect(run(`_osteoSeSpTexte('asl')`)).toContain('grossesse');
  });
  it('chaque test de l’écran affiche une parenthèse Se / Sp dans le gabarit', () => {
    const ex = run('_osteoHtmlExamen()');
    REG.forEach((r) =>
      r.tests.forEach((t) => {
        const i = ex.indexOf('name="os_ex_' + r.id + '_' + t.id + '_res"');
        const avant = ex.slice(ex.lastIndexOf('<div class="osteo-test-n">', i), i);
        expect(avant, t.id).toMatch(/\(Se [^)]*\)|\(Se \/ Sp non établies\)/);
      })
    );
  });
  it('le tooltip porte la source et la remarque, échappées', () => {
    const ex = run('_osteoHtmlExamen()');
    expect(ex).toContain('title="Lin 2025, Am J Phys Med Rehabil (8 études) — ');
    expect(ex).not.toMatch(/title="[^"]*<[^"]*"/);
  });
  it('le mot « grappe » n’apparaît plus nulle part (on dit « cluster de tests »)', () => {
    expect(SRC).not.toMatch(/grappe/i);
    expect(run('_osteoHtmlExamen()')).not.toMatch(/grappe/i);
    expect(run('_osteoHtmlExamen()')).toContain('Cluster de tests');
  });
});

describe('Test témoin : meilleur rapport de cotes diagnostique (DOR)', () => {
  it('radiculopathie cervicale : Spurling (DOR 13), imparfait car Se 53 %', () => {
    const t = temoin('rad_cerv');
    expect(t.temoin?.id).toBe('spurling');
    expect(t.imparfait).toBe(true);
  });
  it('radiculopathie lombaire : slump (DOR 25,6), Se et Sp ≥ 70 : non imparfait', () => {
    const t = temoin('rad_lomb');
    expect(t.temoin?.id).toBe('slump');
    expect(t.imparfait).toBe(false);
  });
  it('sacro-iliaque : cisaillement de cuisse (DOR 19,6), imparfait car Sp 66 %', () => {
    const t = temoin('sij');
    expect(t.temoin?.id).toBe('thigh');
    expect(t.imparfait).toBe(true);
  });
  it('conflit sous-acromial : infra-épineux (DOR 8,5)', () => {
    expect(temoin('sis').temoin?.id).toBe('infra');
  });
  it('rupture de la coiffe : lag (DOR 5,0) ; sous-scapulaire : lift-off (DOR 4,4)', () => {
    expect(temoin('rupt_coiffe').temoin?.id).toBe('lag');
    expect(temoin('subscap').temoin?.id).toBe('lift');
  });
  it('instabilité antérieure : relocation (DOR 49), Se et Sp ≥ 70 : non imparfait', () => {
    const t = temoin('instab_ant');
    expect(t.temoin?.id).toBe('reloc');
    expect(t.imparfait).toBe(false);
  });
  it('SLAP : aucun test discriminant (DOR < 2), pas de témoin', () => {
    expect(temoin('slap')).toMatchObject({ temoin: null, raison: 'non_discriminant' });
  });
  it('pathologies à un seul test chiffré : pas de témoin ni de suite', () => {
    ['cgh', 'moyen_fessier', 'pgp', 'ac'].forEach((p) =>
      expect(temoin(p), p).toMatchObject({ temoin: null, raison: 'un_seul' })
    );
  });
  it('instabilité lombaire (test [C] seul) : jamais témoin', () => {
    expect(temoin('instab_lomb')).toMatchObject({ temoin: null, raison: 'aucun' });
  });
  it('un test [C] n’est jamais témoin ni proposé, quelle que soit la pathologie', () => {
    PATHO.forEach((p) => {
      const info = temoin(p.id);
      info.candidats.forEach((c) => {
        const def = REG.flatMap((r) => r.tests).find((t) => t.id === c.id);
        expect(def.p, p.id + '/' + c.id).not.toBe('C');
      });
    });
  });
  it('le témoin a le DOR maximal de sa pathologie', () => {
    PATHO.forEach((p) => {
      const info = temoin(p.id);
      if (!info.temoin) return;
      const max = Math.max(...info.candidats.map((c) => (c.dor === null ? 0 : c.dor)));
      expect(info.temoin.dor, p.id).toBe(max);
    });
  });
  it('un test à forte spécificité mais sensibilité basse n’est pas préféré (lift-off 22/94 vs 28/87)', () => {
    // lift-off reste témoin du sous-scapulaire parce que son DOR est supérieur : on vérifie la valeur, pas l’intuition.
    const li = SESP.lift;
    const be = SESP.belly;
    const dor = (x) => x.se / (100 - x.sp) / ((100 - x.se) / x.sp);
    expect(dor(li)).toBeGreaterThan(dor(be));
  });
});

describe('Suite proposée selon le résultat du test témoin', () => {
  it('sacro-iliaque, témoin POSITIF : spécificité décroissante', () => {
    const s = J(`_osteoSuite('sij', 'plus')`);
    expect(ids(s)).toEqual(['dist', 'gaen', 'faber', 'sacr', 'comp']);
    const sp = s.map((x) => x.sp);
    expect(sp).toEqual([...sp].sort((a, b) => b - a));
  });
  it('sacro-iliaque, témoin NÉGATIF : sensibilité décroissante (ex æquo : meilleur DOR)', () => {
    const s = J(`_osteoSuite('sij', 'moins')`);
    const se = s.map((x) => x.se);
    expect(se).toEqual([...se].sort((a, b) => b - a));
    expect(ids(s)[ids(s).length - 1]).toBe('dist');
    expect(ids(s)).toEqual(['gaen', 'faber', 'sacr', 'comp', 'dist']);
  });
  it('radiculopathie cervicale, témoin positif : distraction et ULNT A (Sp 71) avant la rotation (49)', () => {
    expect(ids(J(`_osteoSuite('rad_cerv', 'plus')`))).toEqual(['ulnt_a', 'distraction', 'rot60']);
  });
  it('radiculopathie cervicale, témoin négatif : rotation (89), ULNT A (70), distraction (44)', () => {
    expect(ids(J(`_osteoSuite('rad_cerv', 'moins')`))).toEqual(['rot60', 'ulnt_a', 'distraction']);
  });
  it('lombaire : positif -> SLR croisé (Sp 90) puis SLR ; négatif -> SLR (Se 92) puis SLR croisé', () => {
    expect(ids(J(`_osteoSuite('rad_lomb', 'plus')`))).toEqual(['slrx', 'slr']);
    expect(ids(J(`_osteoSuite('rad_lomb', 'moins')`))).toEqual(['slr', 'slrx']);
  });
  it('conflit sous-acromial : positif -> arc (76), Neer (60), Hawkins (56) ; négatif -> Hawkins (80), Neer (72), arc (53)', () => {
    expect(ids(J(`_osteoSuite('sis', 'plus')`))).toEqual(['arc', 'neer', 'hawk']);
    expect(ids(J(`_osteoSuite('sis', 'moins')`))).toEqual(['hawk', 'neer', 'arc']);
  });
  it('la suite ne contient jamais le test témoin lui-même', () => {
    PATHO.forEach((p) => {
      const t = temoin(p.id).temoin;
      if (!t) return;
      ['plus', 'moins'].forEach((r) =>
        expect(ids(J(`_osteoSuite('${p.id}', '${r}')`)), p.id).not.toContain(t.id)
      );
    });
  });
  it('résultat « non fait » ou vide : aucune suite (le témoin passe d’abord)', () => {
    ['nf', '', undefined, 'autre'].forEach((r) =>
      expect(J(`_osteoSuite('sij', ${fx(r)})`)).toEqual([])
    );
  });
  it('pathologie sans témoin : suite vide', () => {
    expect(J(`_osteoSuite('slap', 'plus')`)).toEqual([]);
    expect(J(`_osteoSuite('inconnue', 'plus')`)).toEqual([]);
  });
});

describe('État affiché pour une pathologie (_osteoTemoinEtat / HTML)', () => {
  const k = (reg, id, v) => ({ ['os_ex_' + reg + '_' + id + '_res']: v });
  it('témoin pas encore fait : « à faire en premier », pas de suite', () => {
    const e = etat({}, 'sij');
    expect(e).toMatchObject({ etat: 'afaire', suite: [] });
    const h = run(`_osteoTemoinHtml(_osteoTemoinEtat({}, 'sij'))`);
    expect(h).toContain('À faire en premier');
    expect(h).toContain('Cisaillement de cuisse');
    expect(h).not.toContain('<ol');
  });
  it('témoin « non fait » : même état qu’un champ vide', () => {
    expect(etat(k('bass', 'thigh', 'nf'), 'sij').etat).toBe('afaire');
  });
  it('témoin positif : liste ordonnée par spécificité, avec « Sp » en premier', () => {
    const h = run(`_osteoTemoinHtml(_osteoTemoinEtat(${fx(k('bass', 'thigh', 'plus'))}, 'sij'))`);
    expect(h).toContain('<strong>positif</strong>');
    expect(h).toContain('spécificité décroissante');
    expect(h).toContain('Distraction sacro-iliaque (Sp 81 % · Se 60 %)');
    expect(h.indexOf('Distraction sacro-iliaque')).toBeLessThan(
      h.indexOf('Compression sacro-iliaque')
    );
    expect(h).toContain('Suggestion modifiable, pas un diagnostic');
  });
  it('témoin négatif : liste par sensibilité, avec « Se » en premier', () => {
    const h = run(`_osteoTemoinHtml(_osteoTemoinEtat(${fx(k('bass', 'thigh', 'moins'))}, 'sij'))`);
    expect(h).toContain('<strong>négatif</strong>');
    expect(h).toContain('sensibilité décroissante');
    expect(h).toContain('Gaenslen (Se 63 % · Sp 79 %)');
  });
  it('un test de la suite déjà fait est signalé (+ ou −)', () => {
    const d = {
      ...k('bass', 'thigh', 'plus'),
      ...k('bass', 'dist', 'plus'),
      ...k('bass', 'comp', 'moins'),
    };
    const h = run(`_osteoTemoinHtml(_osteoTemoinEtat(${fx(d)}, 'sij'))`);
    expect(h).toContain('Distraction sacro-iliaque (Sp 81 % · Se 60 %) — fait : +');
    expect(h).toContain('Compression sacro-iliaque (Sp 69 % · Se 63 %) — fait : −');
  });
  it('témoin imparfait : avertissement visible', () => {
    expect(run(`_osteoTemoinHtml(_osteoTemoinEtat({}, 'sij'))`)).toContain('Test témoin imparfait');
    expect(run(`_osteoTemoinHtml(_osteoTemoinEtat({}, 'instab_ant'))`)).not.toContain('imparfait');
  });
  it('pas de témoin : message explicite', () => {
    expect(run(`_osteoTemoinHtml(_osteoTemoinEtat({}, 'slap'))`)).toContain('n’est discriminant');
    expect(run(`_osteoTemoinHtml(_osteoTemoinEtat({}, 'ac'))`)).toContain('Un seul test chiffré');
    expect(run(`_osteoTemoinHtml(_osteoTemoinEtat({}, 'instab_lomb'))`)).toContain(
      'pas de test témoin'
    );
  });
  it('le HTML du témoin échappe les noms (pas de balise injectée)', () => {
    const h = run(
      `_osteoTemoinHtml({ etat: 'plus', temoin: { fr: '<b>x</b>', se: 1, sp: 2, lrp: 1, lrm: 1, q: 'e' }, imparfait: false, suite: [{ fr: '<i>y</i>', se: 1, sp: 2, fait: '' }] })`
    );
    expect(h).not.toContain('<b>x');
    expect(h).not.toContain('<i>y');
  });
});

describe('Gabarit et mise à jour de l’écran pour le test témoin', () => {
  const ex = run('_osteoHtmlExamen()');
  it('un bandeau « test témoin » par pathologie, dans la bonne région', () => {
    PATHO.forEach((p) => expect(ex, p.id).toContain('id="osteo-temoin-' + p.id + '"'));
    const iSij = ex.indexOf('id="osteo-temoin-sij"');
    const iBass = ex.indexOf('id="osteo-region-bass"');
    const iEpau = ex.indexOf('id="osteo-region-epau"');
    expect(iSij).toBeGreaterThan(iBass);
    expect(iSij).toBeLessThan(iEpau);
  });
  it('le bandeau témoin est EN TÊTE de la région, avant la mobilité et avant le premier test', () => {
    REG.forEach((r) => {
      const pa = PATHO.filter((p) => p.reg === r.id);
      if (!pa.length) return;
      const debut = ex.indexOf('id="osteo-region-' + r.id + '"');
      const iTemoin = ex.indexOf('id="osteo-temoin-' + pa[0].id + '"', debut);
      const iPremier = ex.indexOf('name="os_ex_' + r.id + '_' + r.tests[0].id + '_res"', debut);
      expect(iTemoin, r.id).toBeGreaterThan(debut);
      expect(iTemoin, r.id).toBeLessThan(iPremier);
      expect(iTemoin, r.id).toBeLessThan(ex.indexOf('>Tests</div>', debut));
    });
  });
  it('_osteoMajExamen remplit le bandeau selon le résultat du témoin', () => {
    const els = {};
    const get = (id) =>
      els[id] || (els[id] = { id, className: '', textContent: '', style: {}, innerHTML: '' });
    const doc = { getElementById: get, querySelectorAll: () => [] };
    ['osteo-temoin-sij', 'osteo-temoin-slap', 'osteo-vasc-res'].forEach((i) => get(i));
    const ctx = monter(doc);
    run(`_osteoMajExamen(${fx({ os_ex_bass_thigh_res: 'plus' })})`, ctx);
    expect(els['osteo-temoin-sij'].innerHTML).toContain('positif');
    expect(els['osteo-temoin-sij'].className).toBe('osteo-bandeau attention');
    expect(els['osteo-temoin-slap'].innerHTML).toContain('discriminant');
    expect(els['osteo-temoin-slap'].className).toBe('osteo-bandeau info');
    run(`_osteoMajExamen(${fx({ os_ex_bass_thigh_res: 'moins' })})`, ctx);
    expect(els['osteo-temoin-sij'].innerHTML).toContain('négatif');
    expect(els['osteo-temoin-sij'].className).toBe('osteo-bandeau info');
  });
  it('les notes de cluster citent les nuances lues (Szadek 85 / 76, Saueressig, Park 95 %)', () => {
    const R = REG;
    const n = (id) => R.find((r) => r.id === id).cluster.note;
    expect(n('bass')).toContain('85 %');
    expect(n('bass')).toContain('76 %');
    expect(n('bass')).toContain('Saueressig 2021');
    expect(n('bass')).toContain('exclure');
    expect(n('epau')).toContain('95 %');
  });
  it('les titres de cluster disent « Cluster de tests »', () => {
    REG.forEach((r) => {
      if (r.cluster) expect(r.cluster.titre).toMatch(/^Cluster de tests/);
    });
  });
});

describe('Ordre d’affichage des tests : témoin d’abord, puis la suite dans son ordre', () => {
  const ordre = (d, reg) => J(`_osteoOrdreTests(${fx(d)}, '${reg}')`);
  const k = (id, v) => ({ ['os_ex_bass_' + id + '_res']: v });
  const originale = REG.find((r) => r.id === 'bass').tests.map((t) => t.id);
  it('témoin pas encore coché : le témoin est premier, le reste garde l’ordre d’origine', () => {
    const o = ordre({}, 'bass');
    expect(o.ordre[0]).toBe('thigh');
    expect(o.rang.thigh).toBe('temoin');
    expect(o.ordre.slice(1)).toEqual(originale.filter((x) => x !== 'thigh'));
    expect([...o.ordre].sort()).toEqual([...originale].sort());
  });
  it('témoin positif : suite par spécificité décroissante, juste après le témoin', () => {
    const o = ordre(k('thigh', 'plus'), 'bass');
    expect(o.ordre.slice(0, 6)).toEqual(['thigh', 'dist', 'gaen', 'faber', 'sacr', 'comp']);
    expect(o.rang.dist).toBe(1);
    expect(o.rang.comp).toBe(5);
  });
  it('témoin négatif : suite par sensibilité décroissante', () => {
    const o = ordre(k('thigh', 'moins'), 'bass');
    const attendu = ids(etat(k('thigh', 'moins'), 'sij').suite);
    expect(o.ordre.slice(1, 1 + attendu.length)).toEqual(attendu);
  });
  it('témoin « non fait » : aucune suite promue ; aucun test [C] promu ; aucun test perdu ni doublé', () => {
    const o = ordre(k('thigh', 'nf'), 'bass');
    expect(Object.values(o.rang)).toEqual(['temoin']);
    for (const r of REG) {
      const x = ordre(k('thigh', 'plus'), r.id);
      expect(x.ordre.length).toBe(r.tests.length);
      expect(new Set(x.ordre).size).toBe(r.tests.length);
      Object.keys(x.rang).forEach((id) => expect(r.tests.find((t) => t.id === id).p).not.toBe('C'));
    }
  });
  it('région inconnue : liste vide', () => {
    expect(ordre({}, 'zzz').ordre).toEqual([]);
  });
});

describe('Écran : les blocs de tests sont réellement déplacés dans le DOM, une seule fois', () => {
  function faux(regId, idsTests) {
    const noeuds = idsTests.map((id) => {
      const et = { textContent: '' };
      return {
        id,
        et,
        getAttribute: (a) => (a === 'data-test' ? id : null),
        querySelector: () => et,
      };
    });
    const cont = {
      children: noeuds.slice(),
      deplacements: 0,
      appendChild(n) {
        this.deplacements++;
        this.children = this.children.filter((x) => x !== n).concat([n]);
      },
    };
    const doc = {
      getElementById: (i) => (i === 'osteo-tests-' + regId ? cont : null),
      querySelectorAll: () => [],
    };
    return { cont, doc, noeuds };
  }
  it('après « + » sur le témoin : ordre DOM = témoin, suite, autres ; étiquettes posées ; 2e appel identique = aucun déplacement', () => {
    const reg = REG.find((r) => r.id === 'bass');
    const { cont, doc } = faux(
      'bass',
      reg.tests.map((t) => t.id)
    );
    const c = monter(doc);
    const d = { os_ex_bass_thigh_res: 'plus' };
    vm.runInContext(`_osteoMajExamen(${fx(d)})`, c);
    expect(cont.children.slice(0, 3).map((n) => n.id)).toEqual(['thigh', 'dist', 'gaen']);
    expect(cont.children[0].et.textContent).toContain('TEST TÉMOIN');
    expect(cont.children[1].et.textContent).toContain('SUITE n°1');
    const n1 = cont.deplacements;
    expect(n1).toBeGreaterThan(0);
    vm.runInContext(`_osteoMajExamen(${fx(d)})`, c);
    expect(cont.deplacements).toBe(n1);
  });
});

describe('Ordre des blocs d’une région : encadrés témoins, tests, puis mobilité, palpation', () => {
  it('pour chaque région : témoin < Tests < premier test < mobilité < palpation < commentaire', () => {
    const ex = run('_osteoHtmlExamen()');
    let avecMob = 0;
    let sansMob = 0;
    for (const r of REG) {
      const debut = ex.indexOf('id="osteo-region-' + r.id + '"');
      const suivants = REG.map((x) => ex.indexOf('id="osteo-region-' + x.id + '"')).filter(
        (i) => i > debut
      );
      const fin = suivants.length ? Math.min(...suivants) : -1;
      const bloc = fin === -1 ? ex.slice(debut) : ex.slice(debut, fin);
      const apres = (m) => bloc.indexOf(m);
      const iTemoin = apres('id="osteo-temoin-');
      const iTests = apres('>Tests</div>');
      const iMob = apres('Mobilité');
      const iCom = apres('data-field="os_ex_' + r.id + '_com"');
      if (iMob === -1) {
        sansMob++;
        continue; // région sans section Mobilité
      }
      avecMob++;
      expect(iTemoin, r.id).toBeLessThan(iTests);
      expect(iTests, r.id).toBeLessThan(
        apres('name="os_ex_' + r.id + '_' + r.tests[r.tests.length - 1].id + '_res"')
      );
      expect(
        apres('name="os_ex_' + r.id + '_' + r.tests[r.tests.length - 1].id + '_res"'),
        r.id
      ).toBeLessThan(iMob);
      expect(iMob, r.id).toBeLessThan(iCom);
    }
    expect(avecMob).toBeGreaterThanOrEqual(3); // le test ne doit pas être vide
    expect(avecMob + sansMob).toBe(REG.length);
  });
});
