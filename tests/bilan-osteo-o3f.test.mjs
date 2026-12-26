// ═══════════════════════════════════════════════════════════
// Bilan ostéopathie, lot O3f : micros de dictée sur les champs texte + onglet final « Notes libres ».
// Données FICTIVES uniquement.
// ═══════════════════════════════════════════════════════════
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { RACINE } from './helpers/mirror-diff.mjs';

const lire = (f) => readFileSync(join(RACINE, f), 'utf8');
const env = (k, f) => (process.env[k] ? readFileSync(process.env[k], 'utf8') : lire(f));
const SRC_O1 = env('OSTEO_O1_SRC', 'js/bilan-osteo.js');
const SRC_EX = lire('js/bilan-osteo-examen.js');
const SRC_O3 = env('OSTEO_O3_SRC', 'js/bilan-osteo-o3.js');
const SRC_RAP = env('OSTEO_RAP_SRC', 'js/bilan-osteo-rapport.js');
const SRC_BIO = env('OSTEO_BIO_SRC', 'js/biomeca.js');

function monter() {
  const ctx = {
    currentPatient: null,
    window: {},
    document: { getElementById: () => null, querySelectorAll: () => [], querySelector: () => null },
    crypto: { randomUUID: () => 'u' },
    savePatients() {},
    nav() {},
    alert() {},
  };
  vm.createContext(ctx);
  [SRC_O1, SRC_EX, SRC_O3, SRC_RAP].forEach((s) => vm.runInContext(s, ctx));
  return ctx;
}
const C = monter();
const run = (code, ctx = C) => vm.runInContext(code, ctx);
const rapport = (d) => {
  C.__d = d;
  return run('_osteoRapportHTML(__d, {}, {nom:"Martin", prenom:"Léa"}, {})');
};

describe('Onglet 10 « Notes libres »', () => {
  it('dernier onglet, actif', () => {
    const o = run('JSON.parse(JSON.stringify(OSTEO_ONGLETS))');
    expect(o).toHaveLength(10);
    expect(o[9]).toMatchObject({ n: 'Notes libres', lot: 'O3f' });
    expect(o[9].prevu).toBeUndefined();
  });
  it('un grand champ texte et une case « inclure dans le rapport » décochée par défaut', () => {
    const h = run('_osteoHtmlNotes()');
    expect(h).toMatch(/<textarea[^>]*data-field="os_notes_libres"[^>]*rows="14"/);
    const m = h.match(/<input type="checkbox"[^>]*data-field="os_notes_rapport"[^>]*>/);
    expect(m).not.toBeNull();
    expect(m[0]).not.toContain('checked');
    expect(h).toContain('jamais publiées sur le portail');
  });
  it('le montage de la page place ce contenu dans la dernière section', () => {
    const i = SRC_O1.indexOf('const contenus = [');
    expect(SRC_O1.slice(i, i + 400)).toContain(
      '_osteoHtmlProgramme(),\n    _osteoHtmlNotes(),\n  ];'
    );
  });
});

describe('Rapport : notes du praticien', () => {
  const BASE = {
    os_motif: 'Lombalgie',
    os_notes_libres: 'Revoir dans 3 semaines.\nPenser à la <semelle> & au sommeil',
  };
  it('absentes par défaut, même si du texte existe', () => {
    expect(rapport(BASE)).not.toContain('Notes du praticien');
    expect(rapport(BASE)).not.toContain('Revoir dans 3 semaines');
    expect(rapport({ ...BASE, os_notes_rapport: false })).not.toContain('Revoir dans 3 semaines');
  });
  it('imprimées, échappées, sauts de ligne conservés, quand la case est cochée', () => {
    const h = rapport({ ...BASE, os_notes_rapport: true });
    expect(h).toContain('Notes du praticien');
    expect(h).toContain('Revoir dans 3 semaines.\nPenser à la &lt;semelle&gt; &amp; au sommeil');
    expect(h).toContain('white-space:pre-wrap');
  });
  it('case cochée mais champ vide ou blanc : pas de section vide', () => {
    expect(rapport({ ...BASE, os_notes_libres: '   ', os_notes_rapport: true })).not.toContain(
      'Notes du praticien'
    );
    expect(rapport({ os_motif: 'x', os_notes_rapport: true })).not.toContain('Notes du praticien');
  });
  it('seules des notes cochées : le rapport n’est pas « vide »', () => {
    const h = rapport({ os_notes_libres: 'Note seule', os_notes_rapport: true });
    expect(h).toContain('Note seule');
    expect(h).not.toContain('Aucune donnée saisie');
  });
  it('les notes sont la dernière section', () => {
    const h = rapport({ ...BASE, os_notes_rapport: true });
    expect(h.lastIndexOf('Notes du praticien')).toBeGreaterThan(h.lastIndexOf('Examen clinique'));
  });
});

describe('Notes jamais publiées sur le portail', () => {
  it('le programme publié ne lit pas les notes', () => {
    const o3 = SRC_O3.slice(SRC_O3.indexOf('function _osteoLireProgramme'));
    expect(o3).not.toContain('os_notes');
    expect(lire('js/bilan-osteo-examen.js')).not.toContain('os_notes');
  });
  it('les clés ne sont citées que dans l’onglet et le rapport', () => {
    expect(SRC_O1).toContain('os_notes_libres');
    expect(SRC_RAP).toContain('os_notes_rapport');
    expect(SRC_BIO).not.toContain('os_notes');
  });
});

// ── micros de dictée ─────────────────────────────────────────────────────────
function extraireFonction() {
  const i = SRC_BIO.indexOf('function _injectOsteoMicButtons()');
  expect(i).toBeGreaterThan(0);
  const j = SRC_BIO.indexOf('function startDictation(', i);
  return SRC_BIO.slice(i, j);
}
function faux(champs) {
  const selecteurs = [];
  const els = champs.map((c) => {
    const e = {
      id: c.id || '',
      dataset: { field: c.field },
      freres: [],
      parentNode: {
        insertBefore(btn) {
          e.freres.push(btn);
        },
      },
    };
    return e;
  });
  const doc = {
    createElement: () => ({ setAttribute() {}, style: {} }),
    querySelectorAll: (s) => {
      selecteurs.push(s);
      return { forEach: (f) => els.forEach(f) };
    },
  };
  const ctx = { document: doc, startDictation: (id) => (ctx.dicte = id) };
  vm.createContext(ctx);
  vm.runInContext(extraireFonction(), ctx);
  return { ctx, els, selecteurs };
}

describe('Micros de dictée ostéo', () => {
  it('un micro par champ, relié au champ, dictée lancée sur le bon id', () => {
    const { ctx, els } = faux([{ field: 'os_motif' }, { field: 'os_hyp_p_txt' }]);
    vm.runInContext('_injectOsteoMicButtons()', ctx);
    expect(els.map((e) => e.freres.length)).toEqual([1, 1]);
    expect(els[0].id).toBe('osf-os_motif');
    els[1].freres[0].onclick();
    expect(ctx.dicte).toBe('osf-os_hyp_p_txt');
    expect(els[0].freres[0].className).toBe('osteo-mic');
    expect(els[0].freres[0].type).toBe('button');
  });
  it('idempotent : un deuxième passage n’ajoute rien', () => {
    const { ctx, els } = faux([{ field: 'a' }]);
    vm.runInContext('_injectOsteoMicButtons()', ctx);
    vm.runInContext('_injectOsteoMicButtons()', ctx);
    expect(els[0].freres).toHaveLength(1);
  });
  it('champ déjà identifié : son id est conservé ; champ sans data-field ni id : ignoré', () => {
    const { ctx, els } = faux([{ field: 'x', id: 'deja' }, { field: undefined }]);
    vm.runInContext('_injectOsteoMicButtons()', ctx);
    expect(els[0].id).toBe('deja');
    expect(els[0].freres).toHaveLength(1);
    expect(els[1].freres).toHaveLength(0);
  });
  it('sélecteur : textarea et input texte de la page ostéo seulement', () => {
    const { ctx, selecteurs } = faux([]);
    vm.runInContext('_injectOsteoMicButtons()', ctx);
    expect(selecteurs[0]).toBe(
      '#pg-osteo textarea.osteo-field, #pg-osteo input.osteo-field[type="text"]'
    );
  });
  it('les pages ouvertes et les séances ajoutées plus tard reçoivent leurs micros', () => {
    const appel = "if (typeof _injectOsteoMicButtons === 'function') _injectOsteoMicButtons();";
    expect(SRC_O3).toContain(appel);
    expect(SRC_O1).toContain(appel);
  });
});
