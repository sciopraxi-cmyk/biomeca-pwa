// ═══════════════════════════════════════════════════════════
// Bilan ostéopathie O4a : rapport professionnel (HTML pur, silhouette selon le mode, aucune écriture).
// Données FICTIVES uniquement. Le rendu 3D est simulé (stubs).
// ═══════════════════════════════════════════════════════════
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { RACINE } from './helpers/mirror-diff.mjs';

const lire = (f) => readFileSync(join(RACINE, f), 'utf8');
const SRC = ['js/bilan-osteo.js', 'js/bilan-osteo-examen.js', 'js/bilan-osteo-o3.js'].map(lire);
const SRC_RAP = process.env.OSTEO_RAP_SRC
  ? readFileSync(process.env.OSTEO_RAP_SRC, 'utf8')
  : lire('js/bilan-osteo-rapport.js');

function monter({ patient, rendu } = {}) {
  const appels = [];
  const ecritures = { save: 0, nav: [] };
  const ctx = {
    currentPatient: patient || null,
    window: {},
    document: {
      getElementById: () => null,
      querySelectorAll: () => [],
      querySelector: () => null,
    },
    crypto: { randomUUID: () => 'u' },
    savePatients() {
      ecritures.save++;
    },
    nav(id) {
      ecritures.nav.push(id);
    },
    alert() {},
    _m3dVuesRapport: async (bd, profil) => {
      appels.push([bd, profil]);
      return rendu === undefined
        ? {
            imgs: { profilD: 'a', dos: 'b', face: 'c', profilG: 'd' },
            lignes: ['L1'],
            meca: 'MECA',
            profil: 'PROFIL',
          }
        : rendu;
    },
    _m3dRapportHTML: (mq) =>
      'RAPPORT[' + (mq.lignes || []).join(',') + '|' + mq.meca + '|' + mq.profil + ']',
  };
  vm.createContext(ctx);
  [...SRC, SRC_RAP].forEach((s) => vm.runInContext(s, ctx));
  return { ctx, appels, ecritures };
}
const html = (ctx, d, p, o) => {
  ctx.__d = d;
  ctx.__p = p || {};
  ctx.__o = o || {};
  return vm.runInContext(
    '_osteoRapportHTML(__d, __p, {nom:"Martin", prenom:"Léa", titre:"Ostéopathe"}, __o)',
    ctx
  );
};
const M = (v) => ({ valeurs: v || { epaules: 3 }, sexe: 'femme', peau: true });

const BILAN = {
  os_date_consult: '2026-12-20',
  os_type_consult: 'initial',
  os_motif: 'Lombalgie depuis 3 semaines',
  os_nprs_actuelle: '6',
  os_psfs_1_act: 'Marcher',
  os_psfs_1_score: '4',
  os_rf_trauma: true,
  os_rf_cauda: true,
  os_rf_revu: true,
  os_obs_unipodal_d: '12',
  os_obs_unipodal_d_yf: true,
  os_obs_unipodal_g: '30',
  os_obs_romberg: 'lateralise',
  os_obs_romberg_cote: 'gauche',
  os_ex_lomb_slr_res: 'plus',
  os_ex_lomb_slr_cote: 'd',
  os_ex_lomb_slr_dl: true,
  os_ex_lomb_slr_com: 'à 40°',
  os_ex_cerv_spurling_res: 'moins',
  os_ex_cerv_distraction_res: 'nf',
  os_hyp_p_cat: 'discogene',
  os_hyp_p_proba: 'haute',
  os_dysf_1_region: 'lomb',
  os_dysf_1_type: 'rotation',
  os_dysf_1_cote: 'D',
  os_tr_nb: '1',
  os_tr_1_date: '2026-12-20',
  os_tr_1_tech_mobilisation: true,
  os_tr_1_reg_lomb: true,
  os_tr_1_dose: 'douce',
};

describe('Contenu du rapport', () => {
  it('un bilan vide ne produit aucune section', () => {
    const { ctx } = monter();
    const h = html(ctx, {});
    expect(h).toContain('Bilan ostéopathique');
    expect(h).toContain('Aucune donnée saisie dans ce bilan.');
    expect(h).not.toContain('class="section-num"');
  });

  it('reprend les parties renseignées, dans l’ordre', () => {
    const { ctx } = monter();
    const h = html(ctx, BILAN, { nom: 'Durand', prenom: 'Zoé', ddn: '1980-05-02' });
    [
      'Motif et anamnèse',
      'Drapeaux',
      'Observation',
      'Examen clinique',
      'Synthèse clinique',
      'Traitement réalisé',
    ].forEach((t) => expect(h).toContain(t));
    expect(h.indexOf('Motif et anamnèse')).toBeLessThan(h.indexOf('Examen clinique'));
    expect(h).toContain('Lombalgie depuis 3 semaines');
    expect(h).toContain('Zoé Durand');
    expect(h).toContain('02/05/1980');
    expect(h).toContain('douleur reproduite');
    expect(h).toContain('à 40°');
    expect(h).toContain('Séance 1 — 20/12/2026');
    expect(h).toContain('Mobilisation articulaire');
  });

  it('drapeaux rouges : liste avec priorité pour les urgents', () => {
    const { ctx } = monter();
    const h = html(ctx, BILAN);
    expect(h).toContain('Drapeaux rouges relevés (2)');
    expect(h).toContain('à évaluer en priorité');
  });

  it('unipodal (avec yeux fermés) et Romberg sont repris', () => {
    const { ctx } = monter();
    const h = html(ctx, BILAN);
    expect(h).toContain('droit 12 s (yeux fermés)');
    expect(h).toContain('gauche 30 s');
    expect(h).toContain('Romberg');
    expect(h).toContain('lateralise'); // valeur brute : pas de formulaire monté dans ce banc
    expect(h).toContain('côté gauche');
  });

  it('examen : positifs détaillés, négatifs listés, « non fait » absent', () => {
    const { ctx } = monter();
    const h = html(ctx, BILAN);
    expect(h).toContain('Tests positifs');
    expect(h).toContain('Tests négatifs :</b> Test de Spurling A');
    expect(h).not.toContain('distraction cervicale');
  });

  it('une région sans saisie n’apparaît pas', () => {
    const { ctx } = monter();
    const h = html(ctx, BILAN);
    expect(h).not.toContain('Genou');
  });

  it('échappe tout texte saisi', () => {
    const { ctx } = monter();
    const h = html(ctx, { os_motif: '<img src=x onerror=alert(1)>' }, { nom: '<b>X</b>' });
    expect(h).not.toContain('<img src=x');
    expect(h).toContain('&lt;img src=x');
    expect(h).not.toContain('<b>X</b>');
  });

  it('décision d’orientation : encadré d’alerte', () => {
    const { ctx } = monter();
    const h = html(ctx, { os_decision: 'orienter' });
    expect(h).toContain('class="alerte"><b>Décision');
  });

  it('inclut la silhouette fournie, avec sa légende', () => {
    const { ctx } = monter();
    const h = html(
      ctx,
      BILAN,
      {},
      { silhouette: { mq: { lignes: ['X'], meca: '', profil: '' }, legende: 'Légende test.' } }
    );
    expect(h).toContain('Silhouette 3D');
    expect(h).toContain('Légende test.');
    expect(h).toContain('RAPPORT[X||]');
  });

  it('la silhouette du rapport affiche mécanismes et chaîne musculaire quand le rendu les fournit', () => {
    const { ctx } = monter();
    const h = html(
      ctx,
      BILAN,
      {},
      { silhouette: { mq: { lignes: ['X'], meca: 'MECA', profil: 'PROFIL' }, legende: 'L' } }
    );
    expect(h).toContain('RAPPORT[X|MECA|PROFIL]');
  });
});

const sil = async (ctx, d, p) => {
  ctx.__d = d;
  ctx.__p = p;
  const r = await vm.runInContext('_osteoRapportSilhouette(__d, __p)', ctx);
  return r;
};

describe('Silhouette du rapport : refaire > postural > rien, aucun = absent', () => {
  const posturo = {
    bilanDataPosturo: { mannequin3d: M({ bassin: 2 }), date_consult: '2026-12-01' },
  };

  it('aucun : absente, aucun rendu lancé', async () => {
    const { ctx, appels } = monter();
    expect(await sil(ctx, { os_obs_morpho_mode: 'aucun', mannequin3d: M() }, posturo)).toBeNull();
    expect(appels.length).toBe(0);
  });

  it('refaire avec mannequin : celui du bilan ostéo, avec mécanismes et chaîne musculaire', async () => {
    const { ctx, appels } = monter();
    const r = await sil(
      ctx,
      {
        os_obs_morpho_mode: 'refaire',
        mannequin3d: { ...M({ dos: 5 }), retenues: ['r1'], profilRetenu: true },
      },
      posturo
    );
    expect(appels.length).toBe(1);
    expect(appels[0][0].mannequin3d.valeurs.dos).toBe(5);
    expect(appels[0][0].mannequin3d.retenues).toEqual(['r1']);
    expect(appels[0][0].mannequin3d.profilRetenu).toBe(true);
    expect(r.legende).toContain('établi pour ce bilan ostéopathique');
    expect(r.mq.meca).toBe('MECA');
    expect(r.mq.profil).toBe('PROFIL');
  });

  it('refaire sans mannequin : repli sur le postural', async () => {
    const { ctx, appels } = monter();
    const r = await sil(ctx, { os_obs_morpho_mode: 'refaire' }, posturo);
    expect(appels[0][0].mannequin3d.valeurs.bassin).toBe(2);
    expect(r.legende).toContain('bilan postural');
  });

  it('postural (défaut ou mode absent) : bilan postural, jamais le mannequin refait', async () => {
    const { ctx, appels } = monter();
    await sil(ctx, { mannequin3d: M({ dos: 5 }) }, posturo);
    expect(appels[0][0].mannequin3d.valeurs.bassin).toBe(2);
  });

  it('rien nulle part : absente', async () => {
    const { ctx } = monter();
    expect(await sil(ctx, { os_obs_morpho_mode: 'postural' }, {})).toBeNull();
    expect(await sil(ctx, { os_obs_morpho_mode: 'refaire' }, {})).toBeNull();
  });

  it('rendu indisponible (WebGL) : absente, le rapport reste généré', async () => {
    const { ctx } = monter({ rendu: { imgs: null, lignes: [] } });
    expect(await sil(ctx, { os_obs_morpho_mode: 'refaire', mannequin3d: M() }, posturo)).toBeNull();
  });
});

describe('Aucune écriture', () => {
  it('construire le rapport ne sauvegarde rien et ouvre la page rapport', async () => {
    const patient = { prenom: 'Léa', nom: 'Test', bilanDataOsteo: { os_motif: 'x' } };
    const { ctx, ecritures } = monter({ patient });
    const corps = { dataset: { monte: '0' } };
    ctx.document.getElementById = (id) => (id === 'osteo-corps' ? corps : null);
    await vm.runInContext('buildRapportOsteo()', ctx);
    expect(ecritures.save).toBe(0);
    expect(ecritures.nav).toEqual(['pg-rapport-osteo']);
  });

  it('mode consultation : la saisie affichée n’est pas reportée dans le patient', async () => {
    const patient = { bilanDataOsteo: { os_motif: 'avant' } };
    const { ctx } = monter({ patient });
    const corps = { dataset: { monte: '1', charge: '1' } };
    ctx.document.getElementById = (id) => (id === 'osteo-corps' ? corps : null);
    ctx.document.querySelectorAll = () => [
      { dataset: { field: 'os_motif' }, type: 'text', value: 'apres' },
    ];
    ctx.globalThis = ctx;
    ctx._modeConsultation = true;
    vm.runInContext('globalThis._modeConsultation = true', ctx);
    vm.runInContext('_osteoRapportCapture()', ctx);
    expect(patient.bilanDataOsteo.os_motif).toBe('avant');
  });

  it('hors consultation : la saisie affichée est reportée EN MÉMOIRE seulement', async () => {
    const patient = { bilanDataOsteo: { os_motif: 'avant' } };
    const { ctx, ecritures } = monter({ patient });
    const corps = { dataset: { monte: '1', charge: '1' } };
    ctx.document.getElementById = (id) => (id === 'osteo-corps' ? corps : null);
    ctx.document.querySelectorAll = () => [
      { dataset: { field: 'os_motif' }, type: 'text', value: 'apres' },
    ];
    vm.runInContext('_osteoRapportCapture()', ctx);
    expect(patient.bilanDataOsteo.os_motif).toBe('apres');
    expect(ecritures.save).toBe(0);
  });
});

describe('Câblage', () => {
  const idx = lire('index.html');
  it('page, script, bouton Rapport, précache et lint', () => {
    expect(idx).toContain('id="pg-rapport-osteo"');
    expect(idx).toContain('id="rapport-osteo-body"');
    expect(idx).toContain('<script src="js/bilan-osteo-rapport.js"></script>');
    expect(idx).toContain('onclick="buildRapportOsteo()"');
    expect(idx).toContain('onclick="printRapportOsteo()"');
    expect(lire('service-worker.js')).toContain("'./js/bilan-osteo-rapport.js'");
    expect(lire('eslint.config.js')).toContain("'js/bilan-osteo-rapport.js'");
  });
  it('quitter le bilan vers le rapport ne sauvegarde pas (comme sport et posturo)', () => {
    const b = lire('js/biomeca.js');
    expect(b).toContain("id === 'pg-rapport-osteo'");
    expect(b).toMatch(
      /else if \(_versRapport && _leavingId === 'pg-osteo'\) \{[^}]*\}\s*[\s\S]{0,120}else if \(_leavingId === 'pg-osteo'/
    );
  });
});
