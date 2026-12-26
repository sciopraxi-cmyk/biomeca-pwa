// ═══════════════════════════════════════════════════════════
// Bilan ostéopathie : silhouette 3D du mannequin (onglet 4, lecture seule).
// Données FICTIVES uniquement. Le rendu 3D est simulé (stubs) : on teste le choix de la
// source, l'absence d'écriture, les messages et l'anti-doublon.
// ═══════════════════════════════════════════════════════════
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { RACINE } from './helpers/mirror-diff.mjs';

const lire = (f) => readFileSync(join(RACINE, f), 'utf8');
const SRC_O1 = lire('js/bilan-osteo.js');
const SRC_EX = process.env.OSTEO_EX_SRC
  ? readFileSync(process.env.OSTEO_EX_SRC, 'utf8')
  : lire('js/bilan-osteo-examen.js');

function monter({ patient, rendu, visible = true, mode = '' } = {}) {
  const box = { innerHTML: '', style: {}, offsetParent: visible ? {} : null };
  const edit = {
    innerHTML: '',
    style: {},
    offsetParent: visible ? {} : null,
    evenements: [],
    dispatchEvent(e) {
      this.evenements.push(e.type);
    },
  };
  const appels = [];
  const ctx = {
    currentPatient: patient || null,
    window: {},
    document: {
      getElementById: (id) =>
        id === 'osteo-silhouette3d' ? box : id === 'osteo-silhouette3d-edit' ? edit : null,
      querySelectorAll: () => [],
      querySelector: (sel) => (mode && /os_obs_morpho_mode/.test(sel) ? { value: mode } : null),
    },
    crypto: { randomUUID: () => 'u' },
    savePatients() {},
    nav() {},
    Event: class {
      constructor(type) {
        this.type = type;
      }
    },
    _m3dVuesRapport: async (bd, profil) => {
      appels.push([bd, profil]);
      return rendu === undefined
        ? {
            imgs: { profilD: 'a', dos: 'b', face: 'c', profilG: 'd' },
            lignes: ['Épaule D haute'],
            meca: 'MECA',
            profil: 'PROFIL',
          }
        : rendu;
    },
    _m3dRapportHTML: (mq) =>
      'RAPPORT[' + (mq.lignes || []).join(',') + '|' + mq.meca + '|' + mq.profil + ']',
  };
  vm.createContext(ctx);
  [SRC_O1, SRC_EX].forEach((s) => vm.runInContext(s, ctx));
  return { ctx, box, edit, appels };
}
const M = (v) => ({ valeurs: v || { epaules: 3 }, sexe: 'femme', peau: true });
const src = (ctx) => vm.runInContext('_osteoSilhouetteSource(currentPatient)', ctx);

describe('Gabarit onglet 4', () => {
  it('contient le bloc silhouette et le choix des 3 modes', () => {
    const { ctx } = monter();
    const h = vm.runInContext('_osteoHtmlObservation()', ctx);
    expect(h).toContain('id="osteo-silhouette3d"');
    expect(h).toContain('Silhouette 3D (morphostatique)');
    expect(h).toContain('id="osteo-silhouette3d-edit"');
    for (const v of ['postural', 'refaire', 'aucun'])
      expect(h).toContain('data-field="os_obs_morpho_mode" value="' + v + '"');
  });
});

describe('Choix de la source', () => {
  it('posturo en priorité', () => {
    const { ctx } = monter({
      patient: { bilanDataPosturo: { mannequin3d: M() }, bilanData: { mannequin3d: M() } },
    });
    expect(src(ctx).nom).toBe('postural');
  });
  it('repli sur le bilan sport', () => {
    const { ctx } = monter({
      patient: {
        bilanDataPosturo: {},
        bilanData: { mannequin3d: M(), date_consult: '2026-03-05' },
      },
    });
    const s = src(ctx);
    expect(s.nom).toBe('sport');
    expect(s.date).toBe('2026-03-05');
  });
  it('mannequin sans valeurs = pas de source', () => {
    const { ctx } = monter({ patient: { bilanDataPosturo: { mannequin3d: { valeurs: {} } } } });
    expect(src(ctx)).toBeNull();
  });
  it('aucun patient = pas de source', () => {
    const { ctx } = monter();
    expect(src(ctx)).toBeNull();
  });
});

describe('Affichage', () => {
  it('message vide quand aucun mannequin', async () => {
    const { ctx, box, appels } = monter({ patient: { bilanDataPosturo: {} } });
    await vm.runInContext('_osteoMajSilhouette()', ctx);
    expect(box.innerHTML).toContain('Aucun mannequin 3D renseigné dans un autre bilan');
    expect(appels).toHaveLength(0);
  });
  it('rend les vues, la date du bilan source, avec mécanismes et chaîne musculaire retenus', async () => {
    const p = { bilanData: { mannequin3d: M(), date_consult: '2026-03-05' } };
    const { ctx, box, appels } = monter({ patient: p });
    await vm.runInContext('_osteoMajSilhouette()', ctx);
    expect(appels).toHaveLength(1);
    expect(appels[0][1]).toBe('adulte');
    expect(box.innerHTML).toContain('bilan sport du 05/03/2026');
    expect(box.innerHTML).toContain('RAPPORT[Épaule D haute|MECA|PROFIL]');
  });
  it('bilan en cours sans date : le dit', async () => {
    const { ctx, box } = monter({ patient: { bilanDataPosturo: { mannequin3d: M() } } });
    await vm.runInContext('_osteoMajSilhouette()', ctx);
    expect(box.innerHTML).toContain('bilan postural en cours (non daté)');
  });
  it('n’écrit rien dans le patient', async () => {
    const p = { bilanDataPosturo: { mannequin3d: M() }, bilanData: { date_consult: '2026-01-01' } };
    const avant = JSON.stringify(p);
    const { ctx } = monter({ patient: p });
    await vm.runInContext('_osteoMajSilhouette()', ctx);
    expect(JSON.stringify(ctx.currentPatient)).toBe(avant);
  });
  it('onglet masqué : pas de rendu', async () => {
    const { ctx, appels } = monter({
      patient: { bilanDataPosturo: { mannequin3d: M() } },
      visible: false,
    });
    await vm.runInContext('_osteoMajSilhouette()', ctx);
    expect(appels).toHaveLength(0);
  });
  it('pas de nouveau rendu tant que le mannequin ne change pas, nouveau rendu s’il change', async () => {
    const { ctx, appels } = monter({ patient: { bilanDataPosturo: { mannequin3d: M() } } });
    await vm.runInContext('_osteoMajSilhouette()', ctx);
    await vm.runInContext('_osteoMajSilhouette()', ctx);
    expect(appels).toHaveLength(1);
    ctx.currentPatient.bilanDataPosturo.mannequin3d = M({ epaules: 9 });
    await vm.runInContext('_osteoMajSilhouette()', ctx);
    expect(appels).toHaveLength(2);
  });
  it('échec du rendu : message discret, nouvelle tentative possible', async () => {
    const { ctx, box, appels } = monter({
      patient: { bilanDataPosturo: { mannequin3d: M() } },
      rendu: { imgs: null, lignes: [], erreur: true },
    });
    await vm.runInContext('_osteoMajSilhouette()', ctx);
    expect(box.innerHTML).toContain('Silhouette 3D indisponible');
    await vm.runInContext('_osteoMajSilhouette()', ctx);
    expect(appels).toHaveLength(2);
  });
});

describe('Chaîne musculaire non retenue (mode postural, écran seulement)', () => {
  const stub = (ctx, retour) => {
    const appels = [];
    ctx._osteoChargerMannequin = async () => ({
      definirSeuils() {},
      htmlProfilRapport: (valeurs, retenu, c) => {
        appels.push([valeurs, retenu, c]);
        return retour;
      },
    });
    return appels;
  };
  it('non retenue dans le bilan postural : calculée et montrée, étiquetée', async () => {
    const p = { bilanDataPosturo: { mannequin3d: M({ bassin: 2 }) } };
    const { ctx, box } = monter({
      patient: p,
      rendu: { imgs: { profilD: 'a', angles: { yeux: 1.5 } }, lignes: ['L'], meca: '', profil: '' },
    });
    const appels = stub(ctx, '<div>CHAINE</div>');
    await vm.runInContext('_osteoMajSilhouette()', ctx);
    expect(box.innerHTML).toContain('Chaîne musculaire non retenue dans le bilan postural');
    expect(box.innerHTML).toContain('absente du rapport');
    expect(box.innerHTML).toContain('<div>CHAINE</div>');
    expect(appels[0][0].bassin).toBe(2);
    expect(appels[0][1]).toBe(true);
    expect(appels[0][2].yeux).toBe(1.5);
  });
  it('retenue dans le bilan postural : affichée une seule fois, sans étiquette « non retenue »', async () => {
    const m = { ...M(), profilRetenu: true };
    const { ctx, box } = monter({ patient: { bilanDataPosturo: { mannequin3d: m } } });
    const appels = stub(ctx, '<div>CHAINE</div>');
    await vm.runInContext('_osteoMajSilhouette()', ctx);
    expect(box.innerHTML).toContain('PROFIL');
    expect(box.innerHTML).not.toContain('non retenue');
    expect(appels).toHaveLength(0);
  });
  it('mise à jour plus récente pendant le calcul : l’ancien résultat n’écrase pas le nouveau', async () => {
    const p = { bilanDataPosturo: { mannequin3d: M({ bassin: 2 }) } };
    const { ctx, box } = monter({
      patient: p,
      rendu: { imgs: { profilD: 'a' }, lignes: ['L'], meca: '', profil: '' },
    });
    let liberer;
    const attente = new Promise((r) => (liberer = r));
    let n = 0;
    ctx._osteoChargerMannequin = async () => {
      const moi = ++n;
      if (moi === 1) await attente;
      return { definirSeuils() {}, htmlProfilRapport: () => '<div>CHAINE' + moi + '</div>' };
    };
    const premier = vm.runInContext('_osteoMajSilhouette()', ctx);
    await new Promise((r) => setTimeout(r, 0));
    p.bilanDataPosturo.mannequin3d = M({ bassin: 4 });
    await vm.runInContext('_osteoMajSilhouette()', ctx);
    liberer();
    await premier;
    expect(box.innerHTML).toContain('CHAINE2');
    expect(box.innerHTML).not.toContain('CHAINE1');
  });
  it('aucune chaîne calculable : rien d’ajouté', async () => {
    const { ctx, box } = monter({
      patient: { bilanDataPosturo: { mannequin3d: M() } },
      rendu: { imgs: { profilD: 'a' }, lignes: [], meca: '', profil: '' },
    });
    stub(ctx, '');
    await vm.runInContext('_osteoMajSilhouette()', ctx);
    expect(box.innerHTML).not.toContain('non retenue');
  });
  it('module indisponible : la silhouette reste affichée', async () => {
    const { ctx, box } = monter({
      patient: { bilanDataPosturo: { mannequin3d: M() } },
      rendu: { imgs: { profilD: 'a' }, lignes: ['L'], meca: '', profil: '' },
    });
    ctx._osteoChargerMannequin = async () => {
      throw new Error('x');
    };
    await vm.runInContext('_osteoMajSilhouette()', ctx);
    expect(box.innerHTML).toContain('RAPPORT[L||]');
    expect(box.innerHTML).not.toContain('non retenue');
  });
});

describe('Mode « refaire sur ce bilan ostéo »', () => {
  const stubModule = (ctx, { vide = true } = {}) => {
    const montages = [];
    ctx.__montages = montages;
    ctx._osteoChargerMannequin = async () => ({
      definirSeuils() {},
      etatMannequinVide: () => vide,
      monter(hote, opts) {
        const api = {
          detruit: false,
          detruire() {
            this.detruit = true;
          },
        };
        montages.push({ hote, opts, api });
        return api;
      },
    });
    return montages;
  };
  const patient = () => ({
    civilite: 'Mme',
    bilanDataPosturo: { mannequin3d: M() },
    bilanDataOsteo: {},
  });

  it('monte le mannequin modifiable, neutre au départ, affiche l’éditeur et masque la reprise', async () => {
    const { ctx, box, edit } = monter({ patient: patient(), mode: 'refaire' });
    const montages = stubModule(ctx);
    await vm.runInContext('_osteoMajSilhouette()', ctx);
    expect(montages).toHaveLength(1);
    expect(montages[0].opts.etat).toBeNull();
    expect(montages[0].opts.sexeParDefaut).toBe('femme');
    expect(edit.style.display).toBe('');
    expect(box.style.display).toBe('none');
  });
  it('un état neutre n’est pas enregistré à l’ouverture', async () => {
    const p = patient();
    const { ctx, edit } = monter({ patient: p, mode: 'refaire' });
    const montages = stubModule(ctx);
    await vm.runInContext('_osteoMajSilhouette()', ctx);
    montages[0].opts.onChange({ valeurs: {}, sexe: 'femme', peau: true });
    expect(p.bilanDataOsteo.mannequin3d).toBeUndefined();
    expect(edit.evenements).toEqual([]);
  });
  it('une modification déclenche l’enregistrement automatique (événement input) et écrit dans le bilan ostéo', async () => {
    const p = patient();
    const avantPosturo = JSON.stringify(p.bilanDataPosturo);
    const { ctx, edit } = monter({ patient: p, mode: 'refaire' });
    const montages = [];
    ctx._osteoChargerMannequin = async () => ({
      definirSeuils() {},
      etatMannequinVide: () => false,
      monter(hote, opts) {
        const api = { detruire() {} };
        montages.push({ opts, api });
        return api;
      },
    });
    await vm.runInContext('_osteoMajSilhouette()', ctx);
    const e = { valeurs: { tete_incl: 5 }, sexe: 'femme', peau: true };
    montages[0].opts.onChange(e);
    expect(p.bilanDataOsteo.mannequin3d).toEqual(e);
    expect(edit.evenements).toEqual(['input']);
    montages[0].opts.onChange(e); // identique : pas de nouvelle sauvegarde
    expect(edit.evenements).toEqual(['input']);
    expect(JSON.stringify(p.bilanDataPosturo)).toBe(avantPosturo);
  });
  it('un changement émis pendant le montage ne déclenche aucune sauvegarde', async () => {
    const p = patient();
    const { ctx, edit } = monter({ patient: p, mode: 'refaire' });
    ctx._osteoChargerMannequin = async () => ({
      definirSeuils() {},
      etatMannequinVide: () => false,
      monter(hote, opts) {
        opts.onChange({ valeurs: { tete_incl: 1 }, sexe: 'homme', peau: true });
        return { detruire() {} };
      },
    });
    await vm.runInContext('_osteoMajSilhouette()', ctx);
    expect(edit.evenements).toEqual([]);
  });
  it('mode consultation : aucune écriture', async () => {
    const p = patient();
    const { ctx, edit } = monter({ patient: p, mode: 'refaire' });
    const montages = stubModule(ctx, { vide: false });
    await vm.runInContext('_osteoMajSilhouette()', ctx);
    ctx.globalThis = ctx;
    vm.runInContext('globalThis._modeConsultation = true', ctx);
    montages[0].opts.onChange({ valeurs: { tete_incl: 5 }, sexe: 'homme', peau: true });
    expect(p.bilanDataOsteo.mannequin3d).toBeUndefined();
    expect(edit.evenements).toEqual([]);
  });
  it('reprend les valeurs déjà enregistrées dans le bilan ostéo', async () => {
    const p = patient();
    p.bilanDataOsteo.mannequin3d = M({ tete_incl: 7 });
    const { ctx } = monter({ patient: p, mode: 'refaire' });
    const montages = stubModule(ctx);
    await vm.runInContext('_osteoMajSilhouette()', ctx);
    expect(montages[0].opts.etat.valeurs).toEqual({ tete_incl: 7 });
  });
  it('pas de remontage tant que rien ne change ; démonté quand on change de mode, sans effacer', async () => {
    const p = patient();
    p.bilanDataOsteo.mannequin3d = M({ tete_incl: 7 });
    const { ctx, box } = monter({ patient: p, mode: 'refaire' });
    const montages = stubModule(ctx);
    await vm.runInContext('_osteoMajSilhouette()', ctx);
    await vm.runInContext('_osteoMajSilhouette()', ctx);
    expect(montages).toHaveLength(1);
    // le praticien passe à « Reprendre le postural »
    ctx.document.querySelector = () => ({ value: 'postural' });
    await vm.runInContext('_osteoMajSilhouette()', ctx);
    expect(montages[0].api.detruit).toBe(true);
    expect(box.style.display).toBe('');
    expect(p.bilanDataOsteo.mannequin3d.valeurs).toEqual({ tete_incl: 7 });
  });
  it('mode « aucun » : rien n’est affiché ni monté, rien n’est effacé', async () => {
    const p = patient();
    p.bilanDataOsteo.mannequin3d = M();
    const { ctx, box, edit, appels } = monter({ patient: p, mode: 'aucun' });
    const montages = stubModule(ctx);
    await vm.runInContext('_osteoMajSilhouette()', ctx);
    expect(montages).toHaveLength(0);
    expect(appels).toHaveLength(0);
    expect(box.style.display).toBe('none');
    expect(edit.style.display).toBe('none');
    expect(p.bilanDataOsteo.mannequin3d).toBeDefined();
  });
  it('module indisponible : message discret, nouvelle tentative possible', async () => {
    const { ctx, edit } = monter({ patient: patient(), mode: 'refaire' });
    ctx._osteoChargerMannequin = async () => {
      throw new Error('hors ligne');
    };
    await vm.runInContext('_osteoMajSilhouette()', ctx);
    expect(edit.innerHTML).toContain('Mannequin 3D indisponible');
    const montages = stubModule(ctx);
    await vm.runInContext('_osteoMajSilhouette()', ctx);
    expect(montages).toHaveLength(1);
  });
  it('onglet masqué : pas de montage', async () => {
    const { ctx } = monter({ patient: patient(), mode: 'refaire', visible: false });
    const montages = stubModule(ctx);
    await vm.runInContext('_osteoMajSilhouette()', ctx);
    expect(montages).toHaveLength(0);
  });
});

describe('Câblage', () => {
  it('appelée depuis les affichages de l’onglet 4 et à l’ouverture d’un onglet', () => {
    expect(SRC_EX).toMatch(
      /_osteoMajSilhouette\(\);\s*\n\s*const box = document\.getElementById\('osteo-autres-bilans'\)/
    );
    expect(SRC_O1).toMatch(/typeof _osteoMajSilhouette === 'function'\) _osteoMajSilhouette\(\)/);
  });
});
