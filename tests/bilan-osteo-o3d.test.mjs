// ═══════════════════════════════════════════════════════════
// Bilan ostéopathie, lot O3d : proposition automatique des exercices des circuits
// (unipodal complété, test de Romberg, règles ostéo). Données FICTIVES uniquement.
// ═══════════════════════════════════════════════════════════
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { RACINE } from './helpers/mirror-diff.mjs';
import { SRC_BIOMECA } from './helpers/extraire-biomeca.mjs';
import { proposerExercices, resoudre } from '../js/mannequin3d/exercices-auto.js?v=v379';

const lire = (f) => readFileSync(join(RACINE, f), 'utf8');
const SRC_O1 = lire('js/bilan-osteo.js');
const SRC_EX = lire('js/bilan-osteo-examen.js');
const SRC_O3 = process.env.OSTEO_O3_SRC
  ? readFileSync(process.env.OSTEO_O3_SRC, 'utf8')
  : lire('js/bilan-osteo-o3.js');

const ctx = {
  currentPatient: null,
  window: {},
  document: { getElementById: () => null, querySelectorAll: () => [], querySelector: () => null },
  crypto: { randomUUID: () => 'u' },
  savePatients() {},
  nav() {},
};
vm.createContext(ctx);
[SRC_O1, SRC_EX, SRC_O3].forEach((s) => vm.runInContext(s, ctx));
const J = (o) => JSON.stringify(o);
const contexte = (d, p) =>
  JSON.parse(vm.runInContext(`JSON.stringify(_osteoAutoContexte(${J(d)}, ${J(p || null)}))`, ctx));

describe('Observation : unipodal yeux fermés et Romberg', () => {
  const h = vm.runInContext('_osteoHtmlObservation()', ctx);
  it('cases yeux fermés par côté et radios Romberg', () => {
    for (const k of [
      'os_obs_unipodal_d_yf',
      'os_obs_unipodal_g_yf',
      'os_obs_romberg',
      'os_obs_romberg_cote',
    ])
      expect(h).toContain('data-field="' + k + '"');
    for (const v of ['normal', 'anterieur', 'lateralise', 'gauche', 'droite'])
      expect(h).toContain('value="' + v + '"');
  });
  it('le côté n’apparaît que si Romberg latéralisé', () => {
    expect(h).toContain('data-si-val="os_obs_romberg=lateralise"');
  });
});

describe('Contexte ostéo : équilibre (unipodal)', () => {
  it('30 s des deux côtés : aucun motif', () => {
    expect(contexte({ os_obs_unipodal_d: '30', os_obs_unipodal_g: '30' }).equilibre).toEqual([]);
  });
  it('moins de 30 s d’un côté', () => {
    const e = contexte({ os_obs_unipodal_d: '12', os_obs_unipodal_g: '30' }).equilibre;
    expect(e).toHaveLength(2); // < 30 s ET écart 18 s
    expect(e[0]).toContain('droit 12 s');
  });
  it('écart > 5 s seul n’existe pas sous 30 s ; écart de exactement 5 s ne déclenche pas', () => {
    expect(contexte({ os_obs_unipodal_d: '30', os_obs_unipodal_g: '30' }).equilibre).toEqual([]);
    const e = contexte({ os_obs_unipodal_d: '25', os_obs_unipodal_g: '30' }).equilibre;
    expect(e).toHaveLength(1); // 25 < 30 ; écart = 5 → pas d'écart
    expect(e.some((x) => x.includes('écart'))).toBe(false);
    expect(
      contexte({ os_obs_unipodal_d: '24', os_obs_unipodal_g: '30' }).equilibre.some((x) =>
        x.includes('écart')
      )
    ).toBe(true);
  });
  it('champ vide ou texte : ignoré, 0 s compte comme 0', () => {
    expect(contexte({ os_obs_unipodal_d: '', os_obs_unipodal_g: 'abc' }).equilibre).toEqual([]);
    expect(contexte({ os_obs_unipodal_d: '0' }).equilibre).toHaveLength(1);
  });
  it('virgule décimale acceptée', () => {
    expect(contexte({ os_obs_unipodal_g: '29,5' }).equilibre).toHaveLength(1);
  });
});

describe('Contexte ostéo : Romberg, hypothèses, ATM, posture', () => {
  it('Romberg antériorisé → visuel ; latéralisé → vestibulaire avec côté ; normal → rien', () => {
    expect(contexte({ os_obs_romberg: 'anterieur' }).visuel).toEqual(['Romberg antériorisé']);
    const l = contexte({ os_obs_romberg: 'lateralise', os_obs_romberg_cote: 'droite' });
    expect(l.vestibulaireRenseigne).toBe(true);
    expect(l.vestibulaireMotif).toBe('Romberg latéralisé à droite');
    expect(l.visuel).toEqual([]);
    const n = contexte({ os_obs_romberg: 'normal' });
    expect(n.visuel).toEqual([]);
    expect(n.vestibulaireRenseigne).toBe(false);
  });
  it('hypothèse vertige ou céphalée cervicogène (principale ou différentielle) → vestibulaire', () => {
    expect(contexte({ os_hyp_p_cat: 'vertige_cervical' }).vestibulaireMotif).toContain('vertige');
    expect(contexte({ os_hyp_d2_cat: 'cephalee_cervicogene' }).vestibulaireRenseigne).toBe(true);
    expect(contexte({ os_hyp_p_cat: 'arthrose' }).vestibulaireRenseigne).toBe(false);
  });
  it('test ATM positif → atm ; négatif → rien', () => {
    expect(contexte({ os_ex_atm_atm_ddr_res: 'plus' }).atm).toHaveLength(1);
    expect(contexte({ os_ex_atm_atm_ddr_res: 'moins' }).atm).toEqual([]);
    expect(contexte({ os_ex_cerv_spurling_res: 'plus' }).atm).toEqual([]);
  });
  it('bilan postural du patient : valeurs et analyse reprises ; sinon null', () => {
    const p = {
      bilanDataPosturo: { mannequin3d: { valeurs: { a: 1 } }, _postureAnalysis: { b: 2 } },
    };
    const c = contexte({}, p);
    expect(c.valeurs).toEqual({ a: 1 });
    expect(c.analyseVues).toEqual({ b: 2 });
    expect(contexte({}, {}).valeurs).toBeNull();
    expect(contexte({}).bilan).toBe('osteo');
  });
});

const CAT = [
  {
    value: 'systeme-vestibulaire',
    label: 'Vestibulaire',
    subs: [{ value: 'u', label: '5. Rééducation pour les utricules' }],
  },
  { value: 'systeme-visuel', label: 'Visuel', subs: [{ value: 'v', label: '1. Fixation' }] },
  {
    value: 'systeme-mandibulaire',
    label: 'Mandibulaire',
    subs: [{ value: 'm', label: '1. Mâchoire' }],
  },
  {
    value: 'reeduc-pied',
    label: 'Rééducation du pied',
    subs: [
      { value: 'p', label: '1. Pied' },
      { value: 'q', label: '2. Pied 2' },
    ],
  },
  {
    value: 'reeduc-posturale',
    label: 'Rééducation posturale',
    subs: [{ value: 'r', label: '1. Postérieur' }],
  },
];
const cles = (d, p) => proposerExercices(contexte(d, p)).propositions.map((x) => x.cle);

describe('Moteur : propositions pour un bilan ostéo', () => {
  it('bilan vide : aucune proposition', () => {
    expect(cles({})).toEqual([]);
  });
  it('unipodal faible → pied + posturale, sous-exercice laissé au praticien', () => {
    const r = proposerExercices(contexte({ os_obs_unipodal_d: '10', os_obs_unipodal_g: '30' }));
    expect(r.propositions.map((x) => x.cle).sort()).toEqual([
      'equilibre-pied',
      'equilibre-postural',
    ]);
    const res = r.propositions.map((p) => resoudre(p, CAT));
    expect(res.every((x) => x && x.defaut === '')).toBe(true);
    expect(res.map((x) => x.sys).sort()).toEqual(['reeduc-pied', 'reeduc-posturale']);
    expect(r.propositions[0].raison).toContain('unipodal droit 10 s');
  });
  it('Romberg latéralisé → utricules avec motif', () => {
    const r = proposerExercices(
      contexte({ os_obs_romberg: 'lateralise', os_obs_romberg_cote: 'gauche' })
    );
    expect(r.propositions.map((x) => x.cle)).toEqual(['vest-utricules']);
    expect(r.propositions[0].raison).toContain('Romberg latéralisé à gauche');
    expect(resoudre(r.propositions[0], CAT).defaut).toBe('u');
  });
  it('Romberg antériorisé → visuel ; ATM positif → mandibulaire', () => {
    expect(cles({ os_obs_romberg: 'anterieur' })).toEqual(['visuel']);
    expect(cles({ os_ex_atm_atm_bruits_res: 'plus' })).toEqual(['mandibule']);
  });
  it('vertige cervical → utricules', () => {
    expect(cles({ os_hyp_p_cat: 'vertige_cervical' })).toEqual(['vest-utricules']);
  });
  it('les autres bilans ne reçoivent jamais « équilibre » (contexte sans ce champ)', () => {
    expect(proposerExercices({ bilan: 'posturo', neuro: {}, valeurs: null }).propositions).toEqual(
      []
    );
    expect(proposerExercices({ bilan: 'sport', neuro: {}, valeurs: null }).propositions).toEqual(
      []
    );
  });
  it('vestibulaire posturo inchangé : motif absent du texte', () => {
    const r = proposerExercices({ bilan: 'posturo', neuro: { 'vest-ant-g': true }, valeurs: null });
    expect(r.propositions[0].raison).not.toContain('(');
  });
});

describe('Câblage biomeca.js', () => {
  it('préfixe os, bouton dans le bloc ostéo, contexte, textes', () => {
    expect(SRC_BIOMECA).toContain("bilan === 'osteo' ? 'os' : 'po'");
    expect(SRC_BIOMECA).toContain("if (pref === 'os') _exoAutoBouton('osteo');");
    expect(SRC_BIOMECA).toContain("if (bilan === 'osteo') return _osteoAutoContexte(");
    expect(SRC_BIOMECA).toContain("(bilan === 'osteo' ? 'pg-osteo' : 'pg-bilan-posturo')");
    expect(SRC_BIOMECA).toContain('currentPatient.bilanDataOsteo');
    expect(SRC_BIOMECA).toContain("if (bilan === 'podo' || bilan === 'osteo') {");
  });
  it('version au moins v379', () => {
    expect(Number(lire('service-worker.js').match(/biomeca-v(\d+)/)[1])).toBeGreaterThanOrEqual(
      378
    );
  });
});
