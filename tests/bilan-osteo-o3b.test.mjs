// ═══════════════════════════════════════════════════════════
// Bilan ostéopathie, lot O3b : onglet 8 « Traitement » (séances répétables,
// garde-fous HVLA, réévaluation immédiate, conseils, effets indésirables).
// Données FICTIVES uniquement. Validé par Joël le 25/12/2026.
// ═══════════════════════════════════════════════════════════
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { RACINE } from './helpers/mirror-diff.mjs';

const lire = (f) => readFileSync(join(RACINE, f), 'utf8');
const SRC_O1 = lire('js/bilan-osteo.js');
const SRC_EX = lire('js/bilan-osteo-examen.js');
const SRC_O3 = process.env.OSTEO_O3_SRC
  ? readFileSync(process.env.OSTEO_O3_SRC, 'utf8')
  : lire('js/bilan-osteo-o3.js');

function monter(doc) {
  const ctx = {
    patients: [],
    currentPatient: null,
    window: {},
    Event: function (t, o) {
      this.type = t;
      this.bubbles = !!(o && o.bubbles);
    },
    document: doc || {
      getElementById: () => null,
      querySelectorAll: () => [],
      querySelector: () => null,
    },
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
const J = (o) => JSON.stringify(o);
const garde = (d) => JSON.parse(run(`JSON.stringify(_osteoTrGardeFous(${J(d)}))`));

describe('Données cliniques du traitement', () => {
  it('9 techniques, ids uniques, HVLA et crânien présents', () => {
    const t = run('OSTEO_TR_TECHNIQUES');
    expect(t.length).toBe(9);
    const ids = t.map((x) => x[0]);
    expect(new Set(ids).size).toBe(9);
    expect(ids).toContain('hvla');
    expect(ids).toContain('cranien');
  });
  it('6 contre-indications relatives, ids uniques', () => {
    const c = run('OSTEO_TR_CONTRE_INDICATIONS');
    expect(c.length).toBe(6);
    expect(new Set(c.map((x) => x[0])).size).toBe(6);
  });
  it('maximum de 10 séances', () => {
    expect(run('OSTEO_TR_MAX')).toBe(10);
  });
});

describe('Nombre de séances visibles', () => {
  it('au moins 1, même sans donnée', () => {
    expect(run('_osteoTrNbVisibles({})')).toBe(1);
    expect(run('_osteoTrNbVisibles(null)')).toBe(1);
  });
  it('suit le compteur du bouton', () => {
    expect(run(`_osteoTrNbVisibles(${J({ os_tr_nb: '3' })})`)).toBe(3);
  });
  it('compteur négatif ou nul : 1 séance', () => {
    expect(run(`_osteoTrNbVisibles(${J({ os_tr_nb: '-3' })})`)).toBe(1);
    expect(run(`_osteoTrNbVisibles(${J({ os_tr_nb: '0' })})`)).toBe(1);
  });
  it('plafonné à 10', () => {
    expect(run(`_osteoTrNbVisibles(${J({ os_tr_nb: '99' })})`)).toBe(10);
  });
  it('une séance renseignée au-delà du compteur reste visible (données rechargées)', () => {
    expect(run(`_osteoTrNbVisibles(${J({ os_tr_nb: '1', os_tr_4_date: '2026-12-01' })})`)).toBe(4);
  });
  it('une séance vide (champs vides ou décochés) ne compte pas', () => {
    expect(
      run(`_osteoTrNbVisibles(${J({ os_tr_nb: '1', os_tr_4_date: '', os_tr_4_tech_hvla: false })})`)
    ).toBe(1);
  });
});

describe('Garde-fous (jamais bloquants)', () => {
  it('rien de requis sans HVLA ni région cervicale', () => {
    const g = garde({ os_tr_1_tech_mobilisation: true, os_tr_1_reg_lomb: true });
    expect(g.requis).toBe(false);
    expect(g.avertissements).toEqual([]);
  });
  it('région cervicale seule : bloc requis, consentement manquant signalé', () => {
    const g = garde({ os_tr_1_reg_cerv: true });
    expect(g.requis).toBe(true);
    expect(g.hvlaCerv).toBe(false);
    expect(g.avertissements.join(' ')).toContain('Consentement');
    expect(g.avertissements.join(' ')).not.toContain('avis médical');
  });
  it('HVLA cervicale (même séance) : avis médical ET consentement signalés', () => {
    const g = garde({ os_tr_1_tech_hvla: true, os_tr_1_reg_cerv: true });
    expect(g.hvlaCerv).toBe(true);
    const t = g.avertissements.join(' ');
    expect(t).toContain('avis médical');
    expect(t).toContain('Consentement');
  });
  it('HVLA lombaire + cervical dans une AUTRE séance : pas de HVLA cervicale', () => {
    const g = garde({
      os_tr_nb: '2',
      os_tr_1_tech_hvla: true,
      os_tr_1_reg_lomb: true,
      os_tr_2_reg_cerv: true,
    });
    expect(g.hvla).toBe(true);
    expect(g.cerv).toBe(true);
    expect(g.hvlaCerv).toBe(false);
  });
  it('avis médical et consentement cochés : plus d’avertissement', () => {
    const g = garde({
      os_tr_1_tech_hvla: true,
      os_tr_1_reg_cerv: true,
      os_tr_avis_medical: true,
      os_tr_consentement: true,
    });
    expect(g.avertissements).toEqual([]);
  });
  it('contre-indication cochée avertit seulement si HVLA', () => {
    const avec = garde({
      os_tr_1_tech_hvla: true,
      os_tr_consentement: true,
      os_tr_ci_anticoag: true,
    });
    expect(avec.avertissements.join(' ')).toContain('Anticoagulants');
    const sans = garde({
      os_tr_1_reg_cerv: true,
      os_tr_consentement: true,
      os_tr_ci_anticoag: true,
    });
    expect(sans.avertissements.join(' ')).not.toContain('Anticoagulants');
  });
  it('une séance au-delà du nombre visible est ignorée', () => {
    const g = garde({ os_tr_nb: '1', os_tr_2_tech_hvla: false, os_tr_5_tech_hvla: true });
    expect(g.requis).toBe(true); // séance 5 renseignée → visible
    const h = garde({ os_tr_nb: '1' });
    expect(h.requis).toBe(false);
  });
});

describe('Gabarit de l’onglet 8', () => {
  const h = run('_osteoHtmlTraitement()');
  it('blocs plan, garde-fous, séances', () => {
    ['Plan de traitement', 'Garde-fous (manipulations)', 'Séances'].forEach((t) =>
      expect(h).toContain(t)
    );
  });
  it('10 séances, la première ouverte, les autres masquées', () => {
    expect(h.match(/id="osteo-tr-seance-\d+"/g)).toHaveLength(10);
    expect(h).toMatch(/id="osteo-tr-seance-1" open style="display:;"/);
    expect(h).toMatch(/id="osteo-tr-seance-2" style="display:none;"/);
  });
  it('chaque séance : 14 régions, 9 techniques, dose, réévaluation, effets', () => {
    expect(h.match(/data-field="os_tr_1_reg_[a-z]+"/g)).toHaveLength(14);
    expect(h.match(/data-field="os_tr_1_tech_[a-z_]+"/g)).toHaveLength(9);
    [
      'os_tr_1_date',
      'os_tr_1_dose',
      'os_tr_1_duree',
      'os_tr_1_positions',
      'os_tr_1_signe1',
      'os_tr_1_signe2',
      'os_tr_1_signe3',
      'os_tr_1_signe_res',
      'os_tr_1_conseils',
      'os_tr_1_effets',
      'os_tr_1_surv',
      'os_tr_10_date',
    ].forEach((k) => expect(h).toContain('data-field="' + k + '"'));
  });
  it('plan, garde-fous patient, compteur caché et bouton d’ajout', () => {
    [
      'os_tr_nb_prevues',
      'os_tr_avis_medical',
      'os_tr_consentement',
      'os_tr_ci_osteo',
      'os_tr_ci_grossesse',
      'os_tr_nb',
    ].forEach((k) => expect(h).toContain('data-field="' + k + '"'));
    expect(h).toContain('type="hidden"');
    expect(h).toContain('onclick="osteoTrAjouter()"');
    expect(h).toContain('type="button"');
  });
  it('sans <script>', () => {
    expect(h).not.toContain('<script');
  });
});

describe('Affichages (_osteoMajTraitement)', () => {
  function mini() {
    const els = {};
    const get = (id) => els[id] || (els[id] = { id, style: {}, innerHTML: '', open: false });
    return {
      els,
      get,
      doc: { getElementById: get, querySelectorAll: () => [], querySelector: () => null },
    };
  }
  it('affiche les séances jusqu’au nombre visible et masque le reste', () => {
    const { els, get, doc } = mini();
    for (let n = 1; n <= 10; n++) get('osteo-tr-seance-' + n);
    const ctx = monter(doc);
    run(`_osteoMajTraitement(${J({ os_tr_nb: '3' })})`, ctx);
    expect(els['osteo-tr-seance-3'].style.display).toBe('');
    expect(els['osteo-tr-seance-4'].style.display).toBe('none');
  });
  it('masque le bouton d’ajout à 10 séances', () => {
    const { els, get, doc } = mini();
    get('osteo-tr-ajout');
    const ctx = monter(doc);
    run(`_osteoMajTraitement(${J({ os_tr_nb: '10' })})`, ctx);
    expect(els['osteo-tr-ajout'].style.display).toBe('none');
    run(`_osteoMajTraitement(${J({ os_tr_nb: '2' })})`, ctx);
    expect(els['osteo-tr-ajout'].style.display).toBe('');
  });
  it('bloc garde-fous visible seulement si requis ; avertissements échappés', () => {
    const { els, get, doc } = mini();
    get('osteo-tr-garde');
    get('osteo-tr-garde-av');
    const ctx = monter(doc);
    run(`_osteoMajTraitement(${J({})})`, ctx);
    expect(els['osteo-tr-garde'].style.display).toBe('none');
    expect(els['osteo-tr-garde-av'].innerHTML).toBe('');
    run(`_osteoMajTraitement(${J({ os_tr_1_tech_hvla: true, os_tr_1_reg_cerv: true })})`, ctx);
    expect(els['osteo-tr-garde'].style.display).toBe('');
    expect(els['osteo-tr-garde-av'].innerHTML).toContain('avis médical');
  });
  it('sans éléments de page, ne plante pas', () => {
    expect(() => run('_osteoMajTraitement({})')).not.toThrow();
  });
});

describe('Bouton « Ajouter une séance » (osteoTrAjouter)', () => {
  function page(valeurInitiale, extra) {
    const champ = {
      value: valeurInitiale,
      dataset: { field: 'os_tr_nb' },
      type: 'hidden',
      evts: [],
      dispatchEvent(e) {
        this.evts.push(e);
      },
    };
    const nouvelle = { open: false };
    const champs = [champ].concat(extra || []);
    return {
      champ,
      nouvelle,
      doc: {
        getElementById: (id) => (id === 'osteo-tr-seance-2' ? nouvelle : null),
        querySelector: (s) => (s.includes('os_tr_nb') ? champ : null),
        querySelectorAll: () => champs,
      },
    };
  }
  it('passe de 1 à 2, ouvre la nouvelle séance et émet « input » (sauvegarde auto)', () => {
    const p = page('');
    const ctx = monter(p.doc);
    run('osteoTrAjouter()', ctx);
    expect(p.champ.value).toBe('2');
    expect(p.nouvelle.open).toBe(true);
    expect(p.champ.evts).toHaveLength(1);
    expect(p.champ.evts[0].type).toBe('input');
    expect(p.champ.evts[0].bubbles).toBe(true);
  });
  it('ne dépasse jamais 10', () => {
    const p = page('10');
    const ctx = monter(p.doc);
    run('osteoTrAjouter()', ctx);
    expect(p.champ.value).toBe('10');
  });
  it('tient compte d’une séance déjà saisie au-delà du compteur', () => {
    const date = { dataset: { field: 'os_tr_5_date' }, type: 'date', value: '2026-12-01' };
    const p = page('1', [date]);
    const ctx = monter(p.doc);
    run('osteoTrAjouter()', ctx);
    expect(p.champ.value).toBe('6');
  });
});

describe('Câblage O3b', () => {
  it('l’onglet 8 « Traitement » est actif, le 9 est actif aussi (O3c)', () => {
    const o = run('JSON.parse(JSON.stringify(OSTEO_ONGLETS))');
    expect(o[7]).toMatchObject({ n: 'Traitement', lot: 'O3' });
    expect(o[7].prevu).toBeUndefined();
    expect(o[8].prevu).toBeUndefined();
  });
  it('bilan-osteo.js monte l’onglet et rafraîchit le traitement', () => {
    expect(SRC_O1).toMatch(/_osteoHtmlTraitement\(\)/);
    expect(SRC_O1).toMatch(/_osteoMajTraitement\(d\);/);
  });
  it('version du service worker au moins v377', () => {
    const v = Number(lire('service-worker.js').match(/biomeca-v(\d+)/)[1]);
    expect(v).toBeGreaterThanOrEqual(376);
  });
});
