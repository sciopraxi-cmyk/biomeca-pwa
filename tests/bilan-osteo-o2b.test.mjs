// ═══════════════════════════════════════════════════════════
// Bilan ostéopathie, lot O2b : 10 régions (hanche, genou, cheville, pied, coude, poignet et main,
// thorax et côtes, ATM, neurologie, neurodynamique), 117 tests et 35 pathologies validés par Joël
// le 24/12/2026 (documents/O2b_liste_a_valider_2026-12-24.md). Chiffres recoupés avec les articles
// (documents/O2b_recoupe_temoins_2026-12-24.md). Données FICTIVES uniquement.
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
const R2B = ['hanc', 'gen', 'chev', 'pied', 'coud', 'main', 'thor', 'atm', 'neur', 'nd'];
const reg = (id) => REG.find((r) => r.id === id);

describe('O2b : contenu validé (117 tests, 35 pathologies, 10 régions)', () => {
  it('10 régions O2b, dans l’ordre de la liste validée, après les 4 régions O2a', () => {
    expect(REG.map((r) => r.id).slice(4)).toEqual(R2B);
  });
  it('nombre de tests par région : 16, 19, 18, 6, 10, 12, 8, 8, 14, 6 = 117', () => {
    const n = R2B.map((id) => reg(id).tests.length);
    expect(n).toEqual([16, 19, 18, 6, 10, 12, 8, 8, 14, 6]);
    expect(n.reduce((a, b) => a + b, 0)).toBe(117);
  });
  it('35 pathologies O2b : 4, 6, 5, 2, 3, 5, 3, 3, 3, 1 par région', () => {
    const O2B = PATHO.filter((p) => R2B.includes(p.reg));
    expect(O2B.length).toBe(35);
    expect(R2B.map((id) => O2B.filter((p) => p.reg === id).length)).toEqual([
      4, 6, 5, 2, 3, 5, 3, 3, 3, 1,
    ]);
  });
  it('chaque test O2b appartient à UNE pathologie de sa région, sans doublon d’identifiant', () => {
    const tous = REG.flatMap((r) => r.tests.map((t) => t.id));
    expect(new Set(tous).size).toBe(tous.length);
    R2B.forEach((id) => {
      reg(id).tests.forEach((t) => {
        const ps = PATHO.filter((p) => p.reg === id && p.tests.includes(t.id));
        expect(ps.length, t.id).toBe(1);
        expect(['A', 'B', 'C'], t.id).toContain(t.p);
        expect(t.fr.length, t.id).toBeGreaterThan(3);
      });
    });
  });
  it('niveaux de preuve : 59 tests [C] sur 117 (saisissables, jamais témoins)', () => {
    const c = R2B.flatMap((id) => reg(id).tests).filter((t) => t.p === 'C');
    expect(c.length).toBe(59);
  });
  it('vocabulaire : jamais « grappe » ; « cluster » seulement', () => {
    expect(SRC).not.toMatch(/grappe/i);
  });
});

describe('O2b : chiffres recoupés avec les articles (24/12/2026)', () => {
  const v = (id, se, sp) => {
    expect(SESP[id].se, id).toBe(se);
    expect(SESP[id].sp, id).toBe(sp);
  };
  it('arthrose de hanche : Metcalfe JAMA 2019', () => {
    v('hanche_squat_post', 24, 96);
    v('hanche_abd_add_pass', 33, 94);
    v('hanche_faiblesse_abd', 44, 90);
    v('hanche_adduction_pass', 80, 81);
    v('hanche_rotint_limit', 66, 79);
  });
  it('LCA : Benjaminse 2006 (tiroir : valeurs chroniques) ; ménisque : Smith 2015', () => {
    v('genou_lachman', 85, 94);
    v('genou_pivot_shift', 24, 98);
    v('genou_tiroir_ant', 92, 91);
    expect(SESP.genou_tiroir_ant.rem).toMatch(/chronique/);
    expect(SESP.genou_tiroir_ant.rem).toMatch(/aiguë/);
    v('genou_mcmurray', 61, 84);
    v('genou_interligne', 83, 83);
    v('genou_thessaly', 75, 87);
  });
  it('Ottawa : Bachmann BMJ 2003, bon PMID, Sp = médiane ; méta-analyse 2026 relue', () => {
    v('ch_ott_01', 98, 32);
    expect(SESP.ch_ott_01.src).toContain('12595378');
    expect(SESP.ch_ott_01.src).not.toContain('12586749');
    expect(SESP.ch_ott_01.rem).toMatch(/MÉDIANE/);
    v('ch_ott_02', 92, 35);
    expect(SESP.ch_ott_02.q).toBe('ma');
    expect(SESP.ch_ott_02.src).toContain('PMC13412104');
  });
  it('Achille : Maffulli 1998 / Reiman 2014, étude unique signalée', () => {
    v('ch_ach_01', 96, 93);
    v('ch_ach_02', 88, 85);
    expect(SESP.ch_ach_01.rem).toMatch(/28 patients/);
    expect(SESP.ch_ach_01.rem).toMatch(/étude primaire/);
  });
  it('canal carpien : Katz 1990, une seule étude, autre référence = 64 / 73', () => {
    v('pm_cc_04', 80, 90);
    expect(SESP.pm_cc_04.rem).toMatch(/63 patients/);
    expect(SESP.pm_cc_04.rem).toMatch(/Se 64 \/ Sp 73/);
  });
  it('ATM : Schiffman 2014, valeurs planchers affichées comme telles', () => {
    v('atm_dctmd_myalgie', 86, 98);
    expect(SESP.atm_dctmd_myalgie.rem).toMatch(/PLANCHERS/);
    v('atm_ddsr_limit', 80, 97);
  });
  it('myélopathie : Cook 2010 tableaux 2 et 3 relus ; ≥1/5 (et non ≤1/5) pour Se 94 / Sp 31', () => {
    v('neu_hoffmann', 31, 73);
    v('neu_babinski', 7, 100);
    v('neu_inv_supinator', 18, 99);
    v('neu_gait', 19, 94);
    v('neu_cluster_cook3', 19, 99);
    v('neu_cluster_cook1', 94, 31);
    const c1 = reg('neur').tests.find((t) => t.id === 'neu_cluster_cook1');
    expect(c1.fr).toContain('≥1/5');
    expect(c1.fr).not.toContain('≤1/5');
    expect(c1.fr).toContain('0/5 positif = exclusion');
    expect(SESP.neu_cluster_cook3.q).toBe('e'); // relu dans le texte intégral : plus « source secondaire »
    expect(SESP.neu_cluster_cook1.q).toBe('e');
  });
  it('hernie discale : Devillé 2000 (SLR 91/26, croisé 29/88) ; slump : Majlesi 2008 (84/83)', () => {
    v('neu_slr', 91, 26);
    v('neu_slr_cross', 29, 88);
    v('neu_slump_dis', 84, 83);
    v('nd_slump', 84, 83);
  });
  it('restent « source secondaire, à vérifier » : ce qui n’a pas été relu', () => {
    [
      'atm_ddr',
      'atm_ddsr_nolimit',
      'atm_arthrose',
      'neu_cluster_wainner',
      'nd_ulnt1',
      'nd_ulnt2',
    ].forEach((id) => expect(SESP[id].q, id).toBe('s'));
  });
  it('plage et valeur seule : jamais inventées (FADIR 94-99 ; Finkelstein Sp seule)', () => {
    expect(SESP.hanche_fadir.se).toBeNull();
    expect(SESP.hanche_fadir.seTxt).toBe('94-99');
    expect(SESP.hanche_fadir.sp).toBeNull();
    expect(SESP.pm_dq_01.se).toBeNull();
    expect(SESP.pm_dq_01.sp).toBe(100);
  });
  it('aucune tournure interne (« null », « non lue ») dans les infobulles', () => {
    const idsO2b = R2B.flatMap((r) => reg(r).tests.map((t) => t.id));
    Object.entries(SESP).forEach(([id, s]) => {
      if (!idsO2b.includes(id)) return; // les entrées O2a (23/12) gardent leur rédaction d'origine
      expect(s.rem, id).not.toMatch(/null|non lue|non relevée|à compléter|extrait de recherche/);
      expect(s.src, id).not.toMatch(/null|à compléter/);
    });
  });
});

describe('O2b : affichage « (Se … · Sp …) » complet, partiel ou non établi', () => {
  it('plage : « Se 94-99 % · Sp non établie », sans LR', () => {
    const t = run(`_osteoSeSpTexte('hanche_fadir')`);
    expect(t).toContain('Se 94-99 %');
    expect(t).toContain('Sp non établie');
    expect(t).not.toContain('LR+');
  });
  it('valeur seule : « Se non établie · Sp 100 % »', () => {
    const t = run(`_osteoSeSpTexte('pm_dq_01')`);
    expect(t).toContain('Se non établie');
    expect(t).toContain('Sp 100 %');
    expect(t).not.toContain('LR+');
  });
  it('aucun chiffre lu : « (Se / Sp non établies) »', () => {
    expect(run(`_osteoSeSpTexte('hanche_faber')`)).toBe('(Se / Sp non établies)');
    expect(run(`_osteoSeSpTexte('genou_valgus')`)).toBe('(Se / Sp non établies)');
    expect(run(`_osteoSeSpTexte('thx_cv_palp_mob')`)).toBe('(Se / Sp non établies)');
  });
  it('valeurs complètes : LR+, LR− et pathologie, comme en O2a-bis', () => {
    const t = run(`_osteoSeSpTexte('hanche_adduction_pass')`);
    expect(t).toContain('Se 80 % · Sp 81 % · LR+ 4,2 · LR− 0,25');
    expect(t).toContain('arthrose de hanche');
  });
  it('Sp 100 % : LR+ infini affiché « ∞ »', () => {
    expect(run(`_osteoSeSpTexte('neu_babinski')`)).toContain('LR+ ∞');
  });
  it('qualité « revue systématique » libellée', () => {
    expect(run(`_osteoSeSpTexte('hanche_squat_post')`)).toContain('revue systématique');
  });
});

describe('O2b : test témoin = les 11 de la liste validée, aucun autre', () => {
  const ATTENDUS = {
    arthrose_hanche: 'hanche_adduction_pass',
    lca: 'genou_tiroir_ant',
    menisque: 'genou_interligne',
    ottawa: 'ch_ott_01',
    achille: 'ch_ach_01',
    canal_carpien: 'pm_cc_04',
    atm_myalgie: 'atm_dctmd_myalgie',
    atm_discal: 'atm_ddsr_limit',
    myelopathie: 'neu_cluster_cook3',
    hernie_lomb: 'neu_slump_dis',
    tension_neurale: 'nd_slump',
  };
  it('les 11 témoins attendus', () => {
    Object.entries(ATTENDUS).forEach(([pid, id]) => {
      const t = temoin(pid);
      expect(t.temoin && t.temoin.id, pid).toBe(id);
    });
  });
  it('toutes les autres pathologies O2b : pas de témoin', () => {
    PATHO.filter((p) => R2B.includes(p.reg) && !ATTENDUS[p.id]).forEach((p) => {
      expect(temoin(p.id).temoin, p.id).toBeNull();
    });
  });
  it('Se ou Sp de 100 % = rapport de cotes infini : jamais témoin (Babinski, Windlass, tiroir de cheville)', () => {
    const t = temoin('myelopathie');
    expect(t.candidats.map((c) => c.id)).not.toContain('neu_babinski');
    expect(temoin('entorse_chev').raison).toBe('un_seul'); // tiroir 58/100 écarté, il reste 1 test
    expect(temoin('entorse_chev').candidats.map((c) => c.id)).toEqual(['ch_ent_01']);
    expect(temoin('fascia').raison).toBe('aucun');
  });
  it('plage et valeur seule : jamais candidates (syndesmose, FADIR)', () => {
    expect(temoin('syndesmose').candidats).toEqual([]);
    expect(temoin('fai').candidats).toEqual([]);
  });
  it('un test [C] chiffré n’est jamais témoin ni proposé (signe du retard de hanche 89 / 97)', () => {
    expect(SESP.hanche_lag_sign.se).toBe(89);
    expect(temoin('gtps').candidats).toEqual([]);
  });
  it('le rapport de cotes décide (Thompson > 300, devant Matles)', () => {
    const t = temoin('achille');
    expect(t.candidats.map((c) => c.id).sort()).toEqual(['ch_ach_01', 'ch_ach_02']);
    expect(t.temoin.dor).toBeGreaterThan(300);
  });
  it('témoin imparfait si Se ou Sp < 70 % : Ottawa (Sp 32 %) l’est, Thompson non', () => {
    expect(temoin('ottawa').imparfait).toBe(true);
    expect(temoin('achille').imparfait).toBe(false);
  });
  it('ex æquo (DC/TMD myalgie et arthralgie 86 / 98) : le premier de la liste reste témoin', () => {
    expect(temoin('atm_myalgie').temoin.id).toBe('atm_dctmd_myalgie');
  });
});

describe('O2b : suite proposée (arthrose de hanche et canal carpien)', () => {
  const suite = (pid, r) => J(`_osteoSuite('${pid}', '${r}')`).map((x) => x.id);
  it('hanche, témoin positif : spécificité décroissante', () => {
    expect(suite('arthrose_hanche', 'plus')).toEqual([
      'hanche_squat_post',
      'hanche_abd_add_pass',
      'hanche_faiblesse_abd',
      'hanche_rotint_limit',
    ]);
  });
  it('hanche, témoin négatif : sensibilité décroissante', () => {
    expect(suite('arthrose_hanche', 'moins')).toEqual([
      'hanche_rotint_limit',
      'hanche_faiblesse_abd',
      'hanche_abd_add_pass',
      'hanche_squat_post',
    ]);
  });
  it('canal carpien, témoin positif : Durkan (83) en premier, sans test [C]', () => {
    const s = suite('canal_carpien', 'plus');
    expect(s[0]).toBe('pm_cc_03');
    expect(s).not.toContain('pm_cc_05');
    expect(s).not.toContain('pm_cc_06');
  });
  it('témoin non fait : aucune suite', () => {
    expect(suite('arthrose_hanche', 'afaire')).toEqual([]);
  });
});

describe('O2b : gabarit HTML des 10 régions', () => {
  const ex = run('_osteoHtmlExamen()');
  const bloc = (id) => {
    const debut = ex.indexOf('id="osteo-region-' + id + '"');
    const suivants = REG.map((x) => ex.indexOf('id="osteo-region-' + x.id + '"')).filter(
      (i) => i > debut
    );
    return ex.slice(debut, suivants.length ? Math.min(...suivants) : undefined);
  };
  it('chaque région O2b est rendue avec TOUS ses tests (data-test) dans #osteo-tests-<id>', () => {
    R2B.forEach((id) => {
      const b = bloc(id);
      expect(b.length, id).toBeGreaterThan(500);
      expect(b, id).toContain('id="osteo-tests-' + id + '"');
      reg(id).tests.forEach((t) => {
        expect(b, id + '/' + t.id).toContain('data-test="' + t.id + '"');
        expect(b, id + '/' + t.id).toContain('data-field="os_ex_' + id + '_' + t.id + '_res"');
      });
    });
  });
  it('un bandeau témoin par pathologie, dans sa région', () => {
    PATHO.filter((p) => R2B.includes(p.reg)).forEach((p) => {
      expect(bloc(p.reg), p.id).toContain('id="osteo-temoin-' + p.id + '"');
    });
  });
  it('côté D / G / bilatéral : proposé pour un test de membre, pas pour les signes d’alerte', () => {
    expect(bloc('hanc')).toContain('data-field="os_ex_hanc_hanche_fadir_cote"');
    expect(bloc('thor')).not.toContain('os_ex_thor_thx_fx_redflags_cote');
    expect(bloc('neur')).not.toContain('os_ex_neur_neu_cauda_cote');
    expect(bloc('neur')).not.toContain('os_ex_neur_neu_gait_cote');
    expect(bloc('atm')).not.toContain('os_ex_atm_atm_ouverture_cote');
  });
  it('mobilité : mouvements standard pour les régions articulaires, aucune pour neurologie et neurodynamique', () => {
    expect(bloc('hanc')).toContain('data-field="os_ex_hanc_m_ri_angle"');
    expect(bloc('chev')).toContain('data-field="os_ex_chev_m_df_angle"');
    expect(bloc('neur')).not.toContain('Mobilité (fin de course');
    expect(bloc('nd')).not.toContain('Mobilité (fin de course');
  });
  it('encadrés témoins < Tests < dernier test < mobilité < palpation < commentaire, pour les 10 régions', () => {
    R2B.forEach((id) => {
      const b = bloc(id);
      const dernier = reg(id).tests[reg(id).tests.length - 1].id;
      const iTem = b.indexOf('id="osteo-temoin-');
      const iTests = b.indexOf('>Tests</div>');
      const iDer = b.indexOf('name="os_ex_' + id + '_' + dernier + '_res"');
      const iMob = b.indexOf('Mobilité (fin de course');
      const iPalp = b.indexOf('Palpation ostéopathique');
      const iCom = b.indexOf('data-field="os_ex_' + id + '_com"');
      expect(iTem, id).toBeGreaterThan(-1);
      expect(iTem, id).toBeLessThan(iTests);
      expect(iTests, id).toBeLessThan(iDer);
      if (iMob !== -1) expect(iDer, id).toBeLessThan(iMob);
      expect(Math.max(iDer, iMob), id).toBeLessThan(iPalp);
      expect(iPalp, id).toBeLessThan(iCom);
    });
  });
  it('l’infobulle porte la source, sans « — » orphelin quand il n’y a pas de remarque', () => {
    expect(ex).toContain('title="Metcalfe D et al., JAMA 2019');
    expect(ex).not.toMatch(/title="[^"]* — "/);
  });
});

describe('O2b : à l’écran, le témoin passe en tête puis la suite dans son ordre (genou, LCA)', () => {
  it('après « + » sur le tiroir antérieur : ordre DOM = tiroir, suite par spécificité, autres', () => {
    const r = reg('gen');
    const noeuds = r.tests.map((t) => {
      const et = { textContent: '' };
      return {
        id: t.id,
        et,
        getAttribute: (a) => (a === 'data-test' ? t.id : null),
        querySelector: () => et,
      };
    });
    const cont = {
      children: noeuds.slice(),
      appendChild(n) {
        this.children = this.children.filter((x) => x !== n).concat([n]);
      },
    };
    const els = {};
    const get = (id) =>
      els[id] || (els[id] = { id, className: '', textContent: '', style: {}, innerHTML: '' });
    const doc = {
      getElementById: (i) => (i === 'osteo-tests-gen' ? cont : get(i)),
      querySelectorAll: () => [],
    };
    const c = monter(doc);
    vm.runInContext(`_osteoMajExamen(${fx({ os_ex_gen_genou_tiroir_ant_res: 'plus' })})`, c);
    const ordre = cont.children.map((n) => n.id);
    // Les témoins de TOUTES les pathologies du genou passent d'abord (LCA puis ménisque), puis la suite du LCA.
    expect(ordre.slice(0, 5)).toEqual([
      'genou_tiroir_ant',
      'genou_interligne',
      'genou_pivot_shift',
      'genou_ex_composite_lca',
      'genou_lachman',
    ]);
    expect(cont.children[0].et.textContent).toContain('TEST TÉMOIN');
    expect(cont.children[1].et.textContent).toContain('TEST TÉMOIN'); // témoin du ménisque
    expect(cont.children[2].et.textContent).toContain('SUITE n°1');
    expect(els['osteo-temoin-lca'].innerHTML).toContain('Test témoin : Tiroir antérieur');
  });
});
