// ═══════════════════════════════════════════════════════════
// Bilan ostéopathie, lot O2a : onglet 4 (observation) et onglet 5 (examen :
// cervical, lombaire, bassin / sacro-iliaque, épaule). Logique pure des clusters,
// règles cliniques (non fait ≠ négatif, [C] hors cluster), gabarit, câblage.
// Données FICTIVES uniquement.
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
const regions = () => run('JSON.parse(JSON.stringify(OSTEO_REGIONS))');
const res = (reg, id, v) => ['os_ex_' + reg + '_' + id + '_res', v];
const dos = (...paires) => Object.fromEntries(paires);
const cluster = (d, reg) => run(`_osteoCluster(${fx(d)}, '${reg}')`);

describe('Cluster : un test « non fait » ne compte jamais comme négatif', () => {
  it('sacro-iliaque : 3 positifs sur 5 testés = seuil atteint', () => {
    const d = dos(
      res('bass', 'dist', 'plus'),
      res('bass', 'comp', 'plus'),
      res('bass', 'thigh', 'plus'),
      res('bass', 'gaen', 'moins'),
      res('bass', 'sacr', 'moins')
    );
    expect(cluster(d, 'bass')).toMatchObject({
      positifs: 3,
      testes: 5,
      total: 5,
      nonFaits: 0,
      seuilAtteint: true,
    });
  });
  it('2 positifs, 3 testés, 2 non faits : seuil non atteint, mais cluster incomplet', () => {
    const d = dos(
      res('bass', 'dist', 'plus'),
      res('bass', 'comp', 'plus'),
      res('bass', 'thigh', 'moins'),
      res('bass', 'gaen', 'nf')
    );
    const g = cluster(d, 'bass');
    expect(g).toMatchObject({ positifs: 2, testes: 3, nonFaits: 2, seuilAtteint: false });
    const t = run(`_osteoClusterTexte(${fx(g)})`);
    expect(t).toContain('2 positif(s) sur 3 testé(s)');
    expect(t).toContain('2 non fait(s) sur 5');
    expect(t).toContain('incomplet');
  });
  it('« non fait » et champ vide sont identiques : jamais comptés', () => {
    const a = cluster(dos(res('bass', 'dist', 'nf'), res('bass', 'comp', 'plus')), 'bass');
    const b = cluster(dos(res('bass', 'comp', 'plus')), 'bass');
    expect(a).toEqual(b);
    expect(a.testes).toBe(1);
  });
  it('aucun test renseigné : message neutre, pas de « 0 positif »', () => {
    expect(run(`_osteoClusterTexte(${fx(cluster({}, 'bass'))})`)).toBe(
      'Aucun test du cluster renseigné.'
    );
  });
  it('cervical (4 critères) : compteur sans seuil ni probabilité', () => {
    const d = dos(
      res('cerv', 'spurling', 'plus'),
      res('cerv', 'distraction', 'plus'),
      res('cerv', 'ulnt_a', 'plus'),
      res('cerv', 'rot60', 'plus')
    );
    const g = cluster(d, 'cerv');
    expect(g).toMatchObject({ positifs: 4, testes: 4, seuil: null, seuilAtteint: null });
    expect(run(`_osteoClusterTexte(${fx(g)})`)).toBe('4 positif(s) sur 4 testé(s).');
  });
  it('épaule (3 éléments) : compteur', () => {
    const d = dos(
      res('epau', 'arc', 'plus'),
      res('epau', 'hawk', 'plus'),
      res('epau', 'infra', 'moins')
    );
    expect(cluster(d, 'epau')).toMatchObject({ positifs: 2, testes: 3, total: 3 });
  });
  it('lombaire : pas de cluster', () => {
    expect(cluster({}, 'lomb')).toBeNull();
    expect(cluster({}, 'inconnue')).toBeNull();
  });
  it('les tests d’une autre région ne comptent pas', () => {
    expect(cluster(dos(res('cerv', 'spurling', 'plus')), 'bass').positifs).toBe(0);
  });
  it('décompte des positifs d’une région (tous tests, [C] compris : simple saisie)', () => {
    const d = dos(
      res('lomb', 'slr', 'plus'),
      res('lomb', 'pit', 'plus'),
      res('lomb', 'slump', 'moins')
    );
    expect(run(`_osteoPositifsRegion(${fx(d)}, 'lomb')`)).toBe(2);
  });
});

describe('Contenu clinique validé (23/12/2026)', () => {
  const R = regions();
  const ids = (r) => r.tests.map((t) => t.id);
  it('14 régions : cervical, lombaire, bassin, épaule (O2a) puis les 10 régions d’O2b', () => {
    expect(R.map((r) => r.id)).toEqual([
      'cerv',
      'lomb',
      'bass',
      'epau',
      'hanc',
      'gen',
      'chev',
      'pied',
      'coud',
      'main',
      'thor',
      'atm',
      'neur',
      'nd',
    ]);
  });
  it('nombre de tests par région (O2a : 7, 4, 8, 14 ; O2b : 117 tests validés par Joël le 24/12)', () => {
    expect(R.map((r) => r.tests.length)).toEqual([7, 4, 8, 14, 16, 19, 18, 6, 10, 12, 8, 8, 14, 6]);
  });
  it('clusters : composition des sources (Wainner, Laslett, Park)', () => {
    const g = (id) => R.find((r) => r.id === id).cluster;
    expect(g('cerv').tests).toEqual(['spurling', 'distraction', 'ulnt_a', 'rot60']);
    expect(g('bass').tests).toEqual(['dist', 'comp', 'thigh', 'gaen', 'sacr']);
    expect(g('bass').seuil).toBe(3);
    expect(g('epau').tests).toEqual(['arc', 'hawk', 'infra']);
    expect(g('lomb')).toBeNull();
  });
  it('un test de faible preuve [C] n’entre dans AUCUN cluster', () => {
    R.forEach((r) => {
      if (!r.cluster) return;
      r.cluster.tests.forEach((id) => {
        const t = r.tests.find((x) => x.id === id);
        expect(t, r.id + '/' + id).toBeTruthy();
        expect(t.p).not.toBe('C');
      });
    });
  });
  it('le test d’instabilité en procubitus est rétrogradé en [C]', () => {
    expect(R.find((r) => r.id === 'lomb').tests.find((t) => t.id === 'pit').p).toBe('C');
  });
  it('identifiants uniques par région, étiquettes A / B / C seulement', () => {
    R.forEach((r) => {
      expect(new Set(ids(r)).size).toBe(ids(r).length);
      r.tests.forEach((t) => expect(['A', 'B', 'C']).toContain(t.p));
    });
  });
  it('aucun toucher pelvien interne ni acte gynéco-obstétrical', () => {
    const code = SRC.split('\n')
      .filter((l) => !l.trim().startsWith('//'))
      .join('\n');
    expect(code).not.toMatch(/gyn[ée]co|vaginal|toucher pelvien|toucher rectal|endopelvien/i);
  });
  it('le cluster cervical n’affiche aucun chiffre de probabilité', () => {
    const n = R.find((r) => r.id === 'cerv').cluster.note;
    expect(n).not.toMatch(/\d/);
    expect(n).not.toContain('%');
  });
  it('le cluster sacro-iliaque cite les chiffres lus (91 % / 78 % / 87 %)', () => {
    const n = R.find((r) => r.id === 'bass').cluster.note;
    expect(n).toContain('91 %');
    expect(n).toContain('78 %');
    expect(n).toContain('87 %');
  });
});

describe('Sécurité vasculaire cervicale : questions, pas un test vrai / faux', () => {
  const v = (d) => run(`_osteoVasculaire(${fx(d)})`);
  const t = (d) => run(`_osteoVasculaireTexte(_osteoVasculaire(${fx(d)}))`);
  it('rien de coché : info, et le texte ne conclut pas à l’absence de risque', () => {
    expect(v({}).niveau).toBe('info');
    expect(t({})).toContain('ne prouve pas l’absence de risque');
  });
  it('un signe coché : niveau attention + avis médical à envisager', () => {
    const d = { os_ex_cerv_vasc_diplopie: true };
    expect(v(d)).toMatchObject({ signes: 1, niveau: 'attention' });
    expect(t(d)).toContain('avis médical est à envisager');
    expect(t(d)).toContain('ensemble du tableau');
  });
  it('un élément d’histoire coché : attention', () => {
    expect(v({ os_ex_cerv_vasc_trauma: true }).niveau).toBe('attention');
  });
  it('facteurs de risque seuls : info (un facteur isolé n’alarme pas)', () => {
    const d = { os_ex_cerv_vasc_hta: true, os_ex_cerv_vasc_tabac: true };
    expect(v(d)).toMatchObject({ risque: 2, niveau: 'info' });
  });
  it('une valeur non booléenne n’est pas comptée', () => {
    expect(v({ os_ex_cerv_vasc_vertige: 'true' }).signes).toBe(0);
  });
});

describe('Aide-mémoire : autres bilans en lecture seule', () => {
  const r = (p) => run(`_osteoResumeAutresBilans(${fx(p)})`);
  it('aucun patient : liste vide', () => {
    expect(r(null)).toEqual([]);
  });
  it('patient sans bilan : 4 lignes à zéro', () => {
    expect(r({}).map((x) => x.n)).toEqual([0, 0, 0, 0]);
  });
  it('dernier bilan = dernier élément du tableau', () => {
    const p = { bilansPosturo: [{ date: '01/02/2026' }, { date: '03/04/2026' }] };
    expect(r(p).find((x) => x.nom === 'Posturo')).toEqual({
      nom: 'Posturo',
      n: 2,
      derniere: '03/04/2026',
    });
  });
  it('ne modifie pas le patient', () => {
    const p = { bilansSport: [{ date: '01/01/2026' }] };
    const avant = fx(p);
    r(p);
    expect(fx(p)).toBe(avant);
  });
});

describe('Gabarit : HTML des onglets 4 et 5', () => {
  const ex = run('_osteoHtmlExamen()');
  const ob = run('_osteoHtmlObservation()');
  const champs = (h) => [...h.matchAll(/data-field="([^"]+)"/g)].map((m) => m[1]);
  it('chaque test a 3 pastilles de résultat (+, −, non fait) et un commentaire', () => {
    regions().forEach((r) =>
      r.tests.forEach((t) => {
        const k = 'os_ex_' + r.id + '_' + t.id;
        expect(ex.match(new RegExp('name="' + k + '_res"', 'g')).length, k).toBe(3);
        expect(ex).toContain('data-field="' + k + '_com"');
        expect(ex).toContain('data-field="' + k + '_dl"');
      })
    );
  });
  it('le côté n’est proposé que pour les tests qui le demandent', () => {
    regions().forEach((r) =>
      r.tests.forEach((t) => {
        const k = 'os_ex_' + r.id + '_' + t.id + '_cote';
        expect(ex.includes('name="' + k + '"'), k).toBe(!!t.cote);
      })
    );
  });
  it('aucun champ en double (hors pastilles d’un même groupe)', () => {
    const tous = [...champs(ex), ...champs(ob)];
    const hors = tous.filter(
      (c) => !/_(res|cote|act|pas|rep_flex|rep_ext|dysk|romberg|morpho_mode)$/.test(c)
    );
    expect(new Set(hors).size).toBe(hors.length);
  });
  it('tous les champs portent le préfixe os_ (même blob que O1)', () => {
    [...champs(ex), ...champs(ob)].forEach((c) => expect(c).toMatch(/^os_(ex|obs)_/));
  });
  it('mobilité : actif, passif, angle et fin de course pour chaque mouvement', () => {
    regions().forEach((r) =>
      r.mvts.forEach((m) => {
        const k = 'os_ex_' + r.id + '_m_' + m[0];
        ['_act', '_pas', '_angle', '_fin'].forEach((s) =>
          expect(ex).toContain('data-field="' + k + s + '"')
        );
      })
    );
  });
  it('le bassin n’a pas de mobilité segmentaire saisissable', () => {
    expect(ex).not.toContain('os_ex_bass_m_');
  });
  it('les noms de tests portent l’anglais entre parenthèses', () => {
    expect(ex).toContain('Cisaillement de cuisse <small>(thigh thrust)</small>');
    expect(ex).toContain('Test de Spurling A <small>(Spurling A test)</small>');
  });
  it('l’étiquette provisoire est marquée d’une étoile, le [C] est expliqué', () => {
    expect(ex).toMatch(/\[B\]\*/);
    expect(ex).toContain('ne compte dans aucun cluster ni règle d’orientation');
  });
  it('l’étoile « provisoire » suit exactement les tests marqués prov', () => {
    regions().forEach((r) =>
      r.tests.forEach((t) => {
        const i = ex.indexOf('name="os_ex_' + r.id + '_' + t.id + '_res"');
        const avant = ex.slice(ex.lastIndexOf('<div class="osteo-test-n">', i), i);
        expect(/\[[ABC]\]\*/.test(avant), r.id + '/' + t.id).toBe(!!t.prov);
        expect(avant).toContain('[' + t.p + ']');
      })
    );
  });
  it('le titre « Palpation ostéopathique [C] » figure dans chacune des 14 régions', () => {
    expect(ex.split('Palpation ostéopathique <span class="osteo-pr">[C]</span>').length - 1).toBe(
      14
    );
  });
  it('palpation [C] avec les 4 cases TART dans chaque région', () => {
    regions().forEach((r) =>
      ['t', 'a', 'r', 'x'].forEach((x) =>
        expect(ex).toContain('data-field="os_ex_' + r.id + '_tart_' + x + '"')
      )
    );
  });
  it('aide-mémoire vasculaire : 3 sous-listes, pas de bouton « test »', () => {
    expect(ex).toContain('Sécurité vasculaire cervicale (cadre IFOMPT 2020)');
    expect(ex).toContain('os_ex_cerv_vasc_vertige');
    expect(ex).toContain('os_ex_cerv_vasc_hta');
    expect(ex).toContain('os_ex_cerv_vasc_trauma');
    expect(ex).toContain('Aide-mémoire de questions à poser, pas un test');
  });
  it('bandeaux de cluster pour cervical, bassin, épaule seulement', () => {
    expect(ex).toContain('id="osteo-cluster-cerv"');
    expect(ex).toContain('id="osteo-cluster-bass"');
    expect(ex).toContain('id="osteo-cluster-epau"');
    expect(ex).not.toContain('id="osteo-cluster-lomb"');
  });
  it('plus de « régions à venir » : les 14 régions sont annoncées, O2b est livré', () => {
    expect(ex).not.toContain('Régions à venir');
    expect(ex).not.toContain('lot O2b');
    expect(ex).toContain('neurologie, neurodynamique');
  });
  it('observation : signes vitaux facultatifs, marche, lever de chaise, unipodal, autres bilans', () => {
    ['os_obs_ta_sys', 'os_obs_ta_dia', 'os_obs_fc', 'os_obs_temp', 'os_obs_spo2'].forEach((k) =>
      expect(ob).toContain('data-field="' + k + '"')
    );
    [
      'os_obs_boiterie',
      'os_obs_esquive',
      'os_obs_asym',
      'os_obs_chaise',
      'os_obs_unipodal_d',
      'os_obs_unipodal_g',
    ].forEach((k) => expect(ob).toContain('data-field="' + k + '"'));
    expect(ob).toContain('id="osteo-autres-bilans"');
    expect(ob).toContain('facultatifs');
  });
  it('le bilan reconnaît une saisie d’examen comme du contenu', () => {
    expect(run(`_osteoADuContenu(${fx({ os_ex_cerv_spurling_res: 'plus' })})`)).toBe(true);
    expect(run(`_osteoADuContenu(${fx({ os_ex_cerv_spurling_dl: false })})`)).toBe(false);
  });
});

describe('Affichages déduits (_osteoMajExamen)', () => {
  function mini() {
    const els = {};
    const get = (id) =>
      els[id] || (els[id] = { id, className: '', textContent: '', style: {}, innerHTML: '' });
    return { els, doc: { getElementById: get, querySelectorAll: () => [] } };
  }
  it('affiche le compteur de cluster, le nombre de positifs par région et le résumé des bilans', () => {
    const { els, doc } = mini();
    [
      'osteo-cluster-bass',
      'osteo-region-n-bass',
      'osteo-region-n-cerv',
      'osteo-vasc-res',
      'osteo-autres-bilans',
    ].forEach((i) => doc.getElementById(i));
    const ctx = monter(doc);
    ctx.currentPatient = { bilansSport: [{ date: '05/05/2026' }] };
    run(
      `_osteoMajExamen(${fx(dos(res('bass', 'dist', 'plus'), res('bass', 'comp', 'plus'), res('bass', 'thigh', 'plus')))})`,
      ctx
    );
    expect(els['osteo-cluster-bass'].textContent).toContain('3 positif(s) sur 3 testé(s)');
    expect(els['osteo-cluster-bass'].className).toBe('osteo-bandeau attention');
    expect(els['osteo-region-n-bass'].textContent).toBe('3 test(s) positif(s)');
    expect(els['osteo-region-n-cerv'].textContent).toBe('');
    expect(els['osteo-region-n-cerv'].style.display).toBe('none');
    expect(els['osteo-vasc-res'].className).toBe('osteo-bandeau info');
    expect(els['osteo-autres-bilans'].innerHTML).toContain(
      'Sport : 1 bilan(s), dernier le 05/05/2026'
    );
    expect(els['osteo-autres-bilans'].innerHTML).toContain('Posturo : aucun bilan');
  });
  it('sans les éléments de page, ne plante pas', () => {
    expect(() => run('_osteoMajExamen({})')).not.toThrow();
  });
  it('le résumé des bilans échappe le HTML', () => {
    const { els, doc } = mini();
    doc.getElementById('osteo-autres-bilans');
    const ctx = monter(doc);
    ctx.currentPatient = { bilansSport: [{ date: '<img src=x onerror=alert(1)>' }] };
    run('_osteoMajExamen({})', ctx);
    expect(els['osteo-autres-bilans'].innerHTML).not.toContain('<img');
    expect(els['osteo-autres-bilans'].innerHTML).toContain('&lt;img');
  });
});

describe('Câblage O2a (onglets, index.html, service worker, eslint)', () => {
  const html = lire('index.html');
  it('les onglets 4 à 8 sont actifs, le 9 (programme) l’est aussi (O3c)', () => {
    const o = run('JSON.parse(JSON.stringify(OSTEO_ONGLETS))');
    expect(o[3].prevu).toBeUndefined();
    expect(o[4].prevu).toBeUndefined();
    expect(o[5]).toMatchObject({ n: 'Mesures', lot: 'O2c' });
    expect(o[5].prevu).toBeUndefined();
    expect(o[6]).toMatchObject({ n: 'Synthèse', lot: 'O3' });
    expect(o[6].prevu).toBeUndefined();
    expect(o[7].prevu).toBeUndefined();
    expect(o[8].prevu).toBeUndefined();
    expect(o.length).toBe(10);
  });
  it('script chargé une seule fois, juste après bilan-osteo.js', () => {
    expect(html).toContain(
      '<script src="js/bilan-osteo.js"></script>\n<script src="js/bilan-osteo-examen.js"></script>'
    );
    expect(html.match(/js\/bilan-osteo-examen\.js/g).length).toBe(1);
  });
  it('mis en cache hors ligne et déclaré à ESLint', () => {
    expect(lire('service-worker.js')).toMatch(/'\.\/js\/bilan-osteo-examen\.js'/);
    expect(lire('eslint.config.js')).toMatch(/'js\/bilan-osteo-examen\.js'/);
  });
  it('bilan-osteo.js monte les deux onglets et rafraîchit les affichages d’examen', () => {
    expect(SRC_O1).toMatch(/_osteoHtmlObservation\(\),\s*_osteoHtmlExamen\(\)/);
    expect(SRC_O1).toMatch(/_osteoMajExamen\(d\);/);
  });
  it('version du service worker au moins v370', () => {
    const v = Number(lire('service-worker.js').match(/biomeca-v(\d+)/)[1]);
    expect(v).toBeGreaterThanOrEqual(370);
  });
});
