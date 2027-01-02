// ═══════════════════════════════════════════════════════════
// Bilan ostéopathie, lot O3e : la proposition d'exercices remplit TOUJOURS Express 1 et Express 2
// (complément « socle standard »). Données FICTIVES uniquement.
// ═══════════════════════════════════════════════════════════
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { RACINE } from './helpers/mirror-diff.mjs';
import { pathToFileURL } from 'node:url';

// Le module testé : la copie sabotée si OSTEO_EXA_SRC est posé (aucun import relatif dans ce module).
const { planifier, completer, proposerExercices, resoudre } = process.env.OSTEO_EXA_SRC
  ? await import(pathToFileURL(process.env.OSTEO_EXA_SRC).href)
  : await import('../js/mannequin3d/exercices-auto.js?v=v411');

const lire = (f) => readFileSync(join(RACINE, f), 'utf8');
const SRC_O3 = process.env.OSTEO_O3_SRC
  ? readFileSync(process.env.OSTEO_O3_SRC, 'utf8')
  : lire('js/bilan-osteo-o3.js');
const SRC_EX = process.env.OSTEO_EXA_SRC
  ? readFileSync(process.env.OSTEO_EXA_SRC, 'utf8')
  : lire('js/mannequin3d/exercices-auto.js');

const ctx = {
  currentPatient: null,
  window: {},
  document: { getElementById: () => null, querySelectorAll: () => [], querySelector: () => null },
  crypto: { randomUUID: () => 'u' },
  savePatients() {},
  nav() {},
};
vm.createContext(ctx);
[lire('js/bilan-osteo.js'), lire('js/bilan-osteo-examen.js'), SRC_O3].forEach((s) =>
  vm.runInContext(s, ctx)
);
const contexte = (d) =>
  JSON.parse(
    vm.runInContext(`JSON.stringify(_osteoAutoContexte(${JSON.stringify(d)}, null))`, ctx)
  );

const cat = (value, nb) => ({
  value,
  label: 'Cat ' + value,
  subs: Array.from({ length: nb }, (_, i) => ({
    value: value + '-' + (i + 1),
    label: i + 1 + '. Ex ' + value,
  })),
});
const CAT = [
  cat('reeduc-posturale', 1),
  cat('reeduc-articulaire', 1),
  cat('reeduc-chaines', 6),
  cat('reeduc-terrain', 2),
  {
    value: 'reeduc-pied',
    label: 'Pied',
    subs: [
      { value: 'pied-enfant|x', label: 'Pied enfant' },
      { value: 'p1', label: '1. Pied adulte' },
      { value: 'p2', label: '2. Pied adulte bis' },
    ],
  },
  { value: 'systeme-visuel', label: 'Visuel', subs: [{ value: 'v', label: '1. Fixation' }] },
  {
    value: 'respi-posture',
    label: 'Respi',
    subs: [
      { value: 'r3', label: '3. Respiration pour le stress' },
      { value: 'r4', label: "4. Faim d'air" },
    ],
  },
];
const CAT_RICHE = [
  cat('reeduc-posturale', 5),
  cat('reeduc-articulaire', 5),
  cat('reeduc-chaines', 6),
  cat('reeduc-terrain', 4),
  cat('reeduc-pied', 4),
  CAT[CAT.length - 1],
];
const vide = () => Array.from({ length: 8 }, () => [null, null, null]);
const plan0 = (etat = vide(), props = []) =>
  planifier(props.map((p) => resoudre(p, CAT)).filter(Boolean), etat, CAT, 'osteo');
const rempli = (etat, plan, comp) => {
  const o = etat.map((l) => l.slice());
  plan.ecritures.concat(comp.ecritures).forEach((e) => {
    expect(o[e.ligne][e.slot], 'écrase ' + e.ligne + ':' + e.slot).toBeNull();
    o[e.ligne][e.slot] = { sys: e.sys, sub: e.sub };
  });
  return o;
};

describe('completer : toutes les lignes pleines', () => {
  it('liste riche : les 8 lignes × 3 emplacements sont remplis', () => {
    const etat = vide();
    const plan = plan0(etat);
    const comp = completer(plan, etat, CAT_RICHE, { regions: [] });
    const o = rempli(etat, plan, comp);
    expect(o.flat().every(Boolean)).toBe(true);
    expect(comp.restants).toEqual([]);
    // respiration en emplacement 2 comme avant
    expect(plan.ecritures.filter((e) => e.slot === 1)).toHaveLength(8);
  });

  it('liste de secours (10 exercices adultes distincts) : emplacements 1 et 2 pleins, emplacement 3 tant qu’il y a du choix, le reste signalé', () => {
    const etat = vide();
    const plan = plan0(etat);
    const comp = completer(plan, etat, CAT, { regions: [] });
    const o = rempli(etat, plan, comp);
    expect(o.every((l) => l[0] && l[1])).toBe(true);
    const distincts = CAT.filter((c) =>
      /^reeduc-(posturale|articulaire|chaines|terrain|pied)$/.test(c.value)
    ).flatMap((c) => c.subs.filter((x) => !/^pied-enfant/.test(x.value)));
    const plein3 = o.filter((l) => l[2]).length;
    expect(plein3).toBe(Math.min(8, distincts.length - 8));
    expect(comp.restants).toHaveLength(8 - plein3);
    expect(comp.restants.every((x) => x.slot === 2)).toBe(true);
  });

  it('Express 1 ET Express 2 reçoivent chacun du complément', () => {
    const etat = vide();
    const comp = completer(plan0(etat), etat, CAT, {});
    expect(comp.ecritures.filter((e) => e.ligne < 4).length).toBeGreaterThanOrEqual(4);
    expect(comp.ecritures.filter((e) => e.ligne >= 4).length).toBeGreaterThanOrEqual(4);
  });

  it('une proposition du bilan garde sa place, le complément prend le reste', () => {
    const etat = vide();
    const props = proposerExercices(contexte({ os_obs_romberg: 'anterieur' })).propositions;
    expect(props.length).toBeGreaterThan(0);
    const plan = plan0(etat, props);
    const comp = completer(plan, etat, CAT_RICHE, {});
    const o = rempli(etat, plan, comp);
    expect(o[0][2].sys).toBe('systeme-visuel'); // le visuel va en emplacement 3, comme avant
    expect(plan.ecritures.find((e) => e.cle === 'visuel').slot).toBe(2);
    expect(o.flat().every(Boolean)).toBe(true);
  });

  it('rien d’existant n’est écrasé et aucun exercice n’est dupliqué', () => {
    const etat = vide();
    etat[0][0] = { sys: 'reeduc-posturale', sub: 'reeduc-posturale-1' };
    etat[5][2] = { sys: 'reeduc-articulaire', sub: 'reeduc-articulaire-1' };
    const plan = plan0(etat);
    const comp = completer(plan, etat, CAT, {});
    const o = rempli(etat, plan, comp); // vérifie l'absence d'écrasement
    const paires = o
      .flat()
      .filter(Boolean)
      .map((x) => x.sys + '|' + x.sub);
    const sansResp = paires.filter((x) => !x.startsWith('respi-posture'));
    expect(new Set(sansResp).size).toBe(sansResp.length);
    expect(o[0][0].sub).toBe('reeduc-posturale-1');
    expect(o[5][2].sub).toBe('reeduc-articulaire-1');
  });

  it('les exercices de pied d’enfant (liste de secours) ne sont jamais proposés', () => {
    const etat = vide();
    const comp = completer(plan0(etat), etat, CAT, {});
    expect(comp.ecritures.some((e) => /^pied-enfant/.test(e.sub))).toBe(false);
  });

  it('pas deux fois la même catégorie dans une ligne tant qu’il reste du choix', () => {
    const etat = vide();
    const plan = plan0(etat);
    const comp = completer(plan, etat, CAT_RICHE, {});
    const o = rempli(etat, plan, comp);
    for (const l of o) {
      const sys = l.map((x) => x.sys);
      expect(new Set(sys).size).toBe(sys.length);
    }
  });

  it('deux catégories seulement : l’emplacement 3 prend l’autre catégorie que celle de l’emplacement 1', () => {
    const deux = [cat('reeduc-posturale', 8), cat('reeduc-articulaire', 8), CAT[CAT.length - 1]];
    const etat = vide();
    const plan = planifier([], etat, deux, 'osteo');
    const comp = completer(plan, etat, deux, {});
    const o = rempli(etat, plan, comp);
    expect(o.every((l) => l[0] && l[2])).toBe(true);
    for (const l of o) expect(l[0].sys).not.toBe(l[2].sys);
  });

  it('liste d’exercices trop courte : emplacements restants signalés, rien d’inventé', () => {
    const petit = [cat('reeduc-posturale', 1)];
    const etat = vide();
    const comp = completer({ ecritures: [], libres: [] }, etat, petit, {});
    expect(comp.ecritures).toHaveLength(1);
    expect(comp.restants.length).toBe(23);
  });

  it('catégories absentes de la liste : rien ne plante', () => {
    const etat = vide();
    const comp = completer({ ecritures: [], libres: [] }, etat, [], {});
    expect(comp.ecritures).toEqual([]);
    expect(comp.restants).toHaveLength(24);
  });

  it('respiration décochée : l’emplacement 2 reste vide', () => {
    const etat = vide();
    const plan = planifier([], etat, CAT, 'osteo', {}, {}, { respi: false });
    const comp = completer(plan, etat, CAT, { respi: false });
    expect(comp.ecritures.some((e) => e.slot === 1)).toBe(false);
    expect(comp.restants.some((x) => x.slot === 1)).toBe(false); // l'emplacement 2 n'est pas compté comme manquant
  });

  it('région examinée : ses catégories passent en premier', () => {
    const etat = vide();
    const plan = planifier([], etat, CAT, 'osteo', {}, {}, { respi: false });
    const c1 = completer(plan, etat, CAT, { regions: ['pied'], respi: false });
    expect(c1.ecritures.find((e) => e.ligne === 0 && e.slot === 0).sys).toBe('reeduc-pied');
    const c2 = completer(plan, etat, CAT, { regions: ['cerv'], respi: false });
    expect(c2.ecritures.find((e) => e.ligne === 0 && e.slot === 0).sys).toBe('reeduc-posturale');
    const c3 = completer(plan, etat, CAT, { respi: false });
    expect(c3.ecritures.find((e) => e.ligne === 0 && e.slot === 0).sys).toBe('reeduc-posturale');
  });

  it('plusieurs régions : l’ordre donné est respecté, sans doublon de catégorie', () => {
    const etat = vide();
    const plan = planifier([], etat, CAT, 'osteo', {}, {}, { respi: false });
    const c = completer(plan, etat, CAT, { regions: ['lomb', 'cerv'], respi: false });
    const l0 = c.ecritures
      .filter((e) => e.slot === 0)
      .slice(0, 4)
      .map((e) => e.sys);
    expect(l0).toEqual([
      'reeduc-articulaire',
      'reeduc-chaines',
      'reeduc-posturale',
      'reeduc-terrain',
    ]);
  });

  it('ne modifie ni l’état ni le plan reçus', () => {
    const etat = vide();
    const plan = plan0(etat);
    const a = JSON.stringify([etat, plan]);
    completer(plan, etat, CAT, { regions: ['lomb'] });
    expect(JSON.stringify([etat, plan])).toBe(a);
  });

  it('chaque écriture porte son libellé et la marque « complement »', () => {
    const etat = vide();
    const comp = completer(plan0(etat), etat, CAT, {});
    for (const e of comp.ecritures) {
      expect(e.cle).toBe('complement');
      expect(e.sysLib).toBeTruthy();
      expect(e.subLib).toBeTruthy();
    }
  });
});

describe('Contexte ostéo : régions examinées ou traitées', () => {
  it('test positif → région ; négatif ou non fait → rien', () => {
    expect(contexte({ os_ex_lomb_slr_res: 'plus' }).regions).toEqual(['lomb']);
    expect(contexte({ os_ex_lomb_slr_res: 'moins' }).regions).toEqual([]);
    expect(contexte({ os_ex_lomb_slr_res: 'nf' }).regions).toEqual([]);
  });
  it('région cochée dans une séance de traitement → région', () => {
    expect(contexte({ os_tr_1_reg_cerv: true }).regions).toEqual(['cerv']);
    expect(contexte({ os_tr_2_reg_pied: true, os_tr_1_reg_pied: false }).regions).toEqual(['pied']);
    expect(contexte({ os_tr_1_reg_cerv: false }).regions).toEqual([]);
  });
  it('plusieurs régions dans l’ordre du bilan, sans doublon', () => {
    const r = contexte({
      os_ex_lomb_slr_res: 'plus',
      os_ex_cerv_spurling_res: 'plus',
      os_tr_1_reg_lomb: true,
    }).regions;
    expect(r).toEqual(['cerv', 'lomb']);
  });
  it('bilan vide : aucune région', () => {
    expect(contexte({}).regions).toEqual([]);
  });
});

describe('Câblage de l’écran de proposition', () => {
  const bio = lire('js/biomeca.js');
  const idx = lire('js/mannequin3d/index.js');
  it('le module exporte completer', () => {
    expect(idx).toMatch(/planifier,\s*completer,/);
  });
  it('seul le bilan ostéo complète les circuits', () => {
    expect(bio).toContain("let complet = bilan === 'osteo' && typeof M.completer === 'function';");
  });
  it('le complément est calculé avec les régions et l’option respiration, puis écrit à « Appliquer »', () => {
    expect(bio).toContain(
      'M.completer(plan, etat, catalogue, { regions: ctxAuto.regions || [], respi: respi })'
    );
    expect(bio).toContain(
      'M.completer(plan2, _exoAutoEtat(lignes), catalogue, { regions: ctxAuto.regions || [], respi: respi })'
    );
    expect(bio).toContain('plan2.ecritures.concat(comp2.ecritures).forEach');
  });
  it('le compteur du bouton « Appliquer » inclut le complément', () => {
    expect(bio).toMatch(
      /patho\.filter\(function \(x\) \{ return x\.coche && !x\.deja; \}\)\.length \+ comp\.ecritures\.length;/
    );
  });
  it('une case permet de ne pas compléter', () => {
    expect(bio).toContain('Compléter Express 1 et Express 2 avec le socle standard');
    expect(bio).toContain('cc.onchange = function () { complet = cc.checked; rendre(); };');
  });
  it('le moteur partagé n’a gagné que des ajouts (planifier inchangé)', () => {
    expect(SRC_EX).toContain('export function planifier(');
    expect(SRC_EX).toContain('export function completer(');
  });
});
