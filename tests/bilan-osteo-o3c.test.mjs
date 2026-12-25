// ═══════════════════════════════════════════════════════════
// Bilan ostéopathie, lot O3c : onglet 9 « Programme » (bloc « Programme du patient »
// réutilisé avec le préfixe « os »). Données FICTIVES uniquement.
// ═══════════════════════════════════════════════════════════
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { RACINE } from './helpers/mirror-diff.mjs';
import { fonction, SRC_BIOMECA } from './helpers/extraire-biomeca.mjs';

const lire = (f) => readFileSync(join(RACINE, f), 'utf8');
const SRC_O1 = lire('js/bilan-osteo.js');
const SRC_EX = lire('js/bilan-osteo-examen.js');
const SRC_O3 = process.env.OSTEO_O3_SRC
  ? readFileSync(process.env.OSTEO_O3_SRC, 'utf8')
  : lire('js/bilan-osteo-o3.js');

// ── Fonctions de biomeca.js (extraction contrôlée) ──
function biomeca(doc, exoBib) {
  const fs = SRC_BIOMECA.indexOf('const FICHES_SYSTEMES');
  const fiches = SRC_BIOMECA.slice(fs, SRC_BIOMECA.indexOf('// #88 Génère le bloc'));
  const ligne = (nom) => {
    const i = SRC_BIOMECA.indexOf('const ' + nom + ' = ');
    return SRC_BIOMECA.slice(i, SRC_BIOMECA.indexOf('\n', i) + 1);
  };
  const corps = [
    'var _exoBib = __exoBib;',
    fiches,
    ligne('_EXO_PODO_EXCLUES'),
    ligne('_EXO_PATHO_SLUGS'),
    'const _escHtml = (s) => String(s);',
    'const _exoSubsSecours = (slug, cfg) => cfg.subs;',
    'function _genSysOptionsHTML(b) { return _exoBibCats(b).map((c) => c.value).join(","); }',
    fonction('_exoBibCats'),
    'const _PROG_PATHO = [["bit","Syndrome de la bandelette"]];',
    'const JOURS_CIRCUITS_NOMS = ["lundi","mardi","mercredi","jeudi","vendredi","samedi","dimanche"];',
    fonction('_progHTML'),
    fonction('_joursBlocHTML'),
    fonction('_circChauffeBlocHTML'),
    fonction('_podoCircuitsHTML'),
    fonction('_progJour'),
    fonction('_progISO'),
    fonction('_progDateBilan'),
    'return { _exoBibCats, _progHTML, _joursBlocHTML, _podoCircuitsHTML, _progDateBilan };',
  ].join('\n');
  // eslint-disable-next-line no-new-func -- extraction contrôlée de code du dépôt
  return new Function('__exoBib', 'document', corps)(exoBib === undefined ? null : exoBib, doc);
}

describe('Bibliothèque : catégories ostéo', () => {
  const B = biomeca({}, null);
  it('9 catégories étiquetées osteo, aucune pathologie sport', () => {
    const v = B._exoBibCats('osteo').map((c) => c.value);
    expect(v).toHaveLength(9);
    expect(v).toContain('respi-posture');
    expect(v).toContain('reeduc-articulaire');
    expect(v.some((x) => x.startsWith('pathologies-'))).toBe(false);
  });
  it('les autres bilans sont inchangés (sport garde les pathologies, podo ne reçoit pas respi-posture)', () => {
    expect(B._exoBibCats('sport').some((c) => c.value === 'respi-sport')).toBe(true);
    expect(B._exoBibCats('posturo').some((c) => c.value === 'reeduc-articulaire')).toBe(true);
    expect(B._exoBibCats('sport').some((c) => c.value === 'reeduc-articulaire')).toBe(false);
  });
  it('base chargée sans étiquette osteo : liste de secours ; avec étiquette : la base', () => {
    const sansTag = [{ value: 'reeduc-pied', label: 'Pied', bilans: ['sport'], subs: [] }];
    expect(biomeca({}, sansTag)._exoBibCats('osteo')).toHaveLength(9);
    const avecTag = [{ value: 'reeduc-pied', label: 'Pied', bilans: ['osteo'], subs: [] }];
    expect(
      biomeca({}, avecTag)
        ._exoBibCats('osteo')
        .map((c) => c.value)
    ).toEqual(['reeduc-pied']);
  });
});

describe('Bloc Programme du patient : préfixe os', () => {
  const B = biomeca({});
  it('contient le programme du pied et les circuits, sans réathlétisation sport', () => {
    const h = B._progHTML('os');
    expect(h).toContain('id="os-prog-pied-on"');
    expect(h).toContain('id="os-prog-circ-on"');
    expect(h).toContain('id="os-prog-express-on"');
    expect(h).toContain('id="os-prog-chauffe-on"');
    expect(h).toContain('id="os-prog-resume"');
    expect(h).not.toContain('réathlétisation');
    expect(h).not.toContain('os-prog-pat-');
  });
  it('les autres préfixes gardent la réathlétisation', () => {
    for (const p of ['sp', 'po', 'pd']) expect(B._progHTML(p)).toContain(p + '-prog-pat-bit');
  });
  it('jours des circuits et tableaux Express/Échauffement avec ids os-', () => {
    expect(B._joursBlocHTML('os')).toContain('name="os-jours-express"');
    expect(B._joursBlocHTML('os')).toContain('name="os-jours-chauffe"');
    const t = B._podoCircuitsHTML('os', 'osteo');
    for (const id of [
      'os-circuits-tables',
      'os-circ-c1',
      'os-circ-c2',
      'os-circ-ch',
      'os-ch-ratio',
      'os-c1-ex1-libre',
      'os-c2-ex4-libre',
      'os-ch-ex8-libre',
    ])
      expect(t).toContain('id="' + id + '"');
    expect(t).not.toContain('"pd-');
    expect(t).toContain('respi-posture'); // options ostéo
  });
  it('podopédiatrie inchangée : ids pd-', () => {
    const t = B._podoCircuitsHTML();
    expect(t).toContain('id="pd-circuits-tables"');
    expect(t).toContain('id="pd-c1-ex1-libre"');
    expect(t).not.toContain('id="os-');
  });
  it('date de départ : date de consultation ostéo, sinon aujourd’hui', () => {
    const doc = {
      querySelector: (q) => (q.includes('os_date_consult') ? { value: '2026-12-20' } : null),
    };
    expect(biomeca(doc)._progDateBilan('os')).toBe('2026-12-20');
    const vide = { querySelector: () => ({ value: '' }) };
    expect(biomeca(vide)._progDateBilan('os')).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

describe('Câblage onglet 9', () => {
  it('« Programme » n’est plus « à venir »', () => {
    expect(SRC_O1).toMatch(/\{ n: 'Programme', lot: 'O3c' \}/);
    expect(SRC_O1).not.toMatch(/n: 'Programme'[^}]*prevu/);
  });
  it('page montée avec le contenu et le bloc os', () => {
    expect(SRC_O1).toContain('_osteoHtmlProgramme(),');
    expect(SRC_O1).toContain("_progMonter('os')");
  });
  it('sauvegarde et chargement appellent la lecture/écriture du programme', () => {
    expect(SRC_O1).toMatch(/_osteoLireProgramme\(d\);\s+syncOpenedBilanOsteoToHistory/);
    expect(SRC_O1).toMatch(/_osteoEcrireProgramme\(d\);\s+corps\.dataset\.charge/);
  });
  it('biomeca : le repeuplement des listes et le routage ostéo existent', () => {
    expect(SRC_BIOMECA).toContain("['#osec-8 select.exo-sys', 'osteo']");
    expect(SRC_BIOMECA).toContain("pref === 'os' ? 'osteo'");
  });
});

describe('Câblage biomeca.js et version', () => {
  it('les jours des circuits ostéo déclenchent la mise à jour du résumé', () => {
    expect(SRC_BIOMECA).toContain('/^(sp|po|pd|os)-jours-/');
  });
  it('les tableaux Express/Échauffement ostéo s’affichent selon les cases', () => {
    expect(SRC_BIOMECA).toContain("if (pref === 'pd' || pref === 'os') {\n    [pref + '-circ-c1'");
  });
  it('version du service worker au moins v377', () => {
    const v = Number(lire('service-worker.js').match(/biomeca-v(\d+)/)[1]);
    expect(v).toBeGreaterThanOrEqual(377);
  });
});

describe('Lecture / écriture du programme', () => {
  const appels = [];
  const ctx = {
    document: { getElementById: (id) => (id === 'os-programmes-wrap' ? {} : null) },
    _progLire: (p) => (
      appels.push(['progLire', p]),
      { pied: { actif: true, debut: '2026-12-26', fin: '2027-01-22' } }
    ),
    _lireJoursCircuits: (p) => (appels.push(['jours', p]), { express: [1, 3], chauffe: [] }),
    _podoCircuitsLire: (p) => (appels.push(['circ', p]), { c1: [] }),
    _progEcrire: (p, v) => appels.push(['progEcrire', p, v]),
    _ecrireJoursCircuits: (p, v) => appels.push(['joursEcrire', p, v]),
    _podoCircuitsEcrire: (v, p) => appels.push(['circEcrire', p, v]),
    _progMaj: (p) => appels.push(['maj', p]),
    _oNote: (t) => '<p>' + t + '</p>',
  };
  vm.createContext(ctx);
  vm.runInContext(SRC_O3, ctx);
  it('lit les trois blocs avec le préfixe os', () => {
    const d = {};
    vm.runInContext('_osteoLireProgramme', ctx)(d);
    expect(d.programmes.pied.actif).toBe(true);
    expect(d.joursCircuits).toEqual({ express: [1, 3], chauffe: [] });
    expect(d.circuitsOs).toEqual({ c1: [] });
    expect(appels).toEqual([
      ['progLire', 'os'],
      ['jours', 'os'],
      ['circ', 'os'],
    ]);
  });
  it('restaure les trois blocs avec le préfixe os', () => {
    appels.length = 0;
    const d = { programmes: { a: 1 }, joursCircuits: { b: 2 }, circuitsOs: { c: 3 } };
    vm.runInContext('_osteoEcrireProgramme', ctx)(d);
    expect(appels).toEqual([
      ['progEcrire', 'os', d.programmes],
      ['joursEcrire', 'os', d.joursCircuits],
      ['circEcrire', 'os', d.circuitsOs],
      ['maj', 'os'], // résumé recalculé en dernier, après les jours
    ]);
  });
  it('sans bloc monté : aucune lecture, aucune écriture (jamais écraser)', () => {
    appels.length = 0;
    ctx.document.getElementById = () => null;
    const d = { programmes: 'garde' };
    vm.runInContext('_osteoLireProgramme', ctx)(d);
    vm.runInContext('_osteoEcrireProgramme', ctx)(d);
    expect(appels).toEqual([]);
    expect(d.programmes).toBe('garde');
  });
  it('le HTML de l’onglet contient le conteneur os-programmes-wrap', () => {
    expect(vm.runInContext('_osteoHtmlProgramme()', ctx)).toContain('id="os-programmes-wrap"');
  });
});
