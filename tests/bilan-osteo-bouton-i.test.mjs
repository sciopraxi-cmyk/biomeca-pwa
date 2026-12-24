// ═══════════════════════════════════════════════════════════
// Bilan ostéopathie, bouton « i » (v373) : infobulle des descriptions
// cliniques (position, manœuvre, positif si…). 150 tests — 150 descriptions.
// Validé par Joël le 24/12/2026. Données FICTIVES uniquement.
// ═══════════════════════════════════════════════════════════
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { RACINE } from './helpers/mirror-diff.mjs';

const SRC_O1 = readFileSync(join(RACINE, 'js/bilan-osteo.js'), 'utf8');
const SRC = readFileSync(
  process.env.OSTEO_EXAMEN_SRC || join(RACINE, 'js/bilan-osteo-examen.js'),
  'utf8'
);

function monter() {
  const ctx = {
    patients: [],
    currentPatient: null,
    window: {},
    document: {
      getElementById: () => null,
      querySelectorAll: () => [],
      querySelector: () => null,
      createElement: (t) => ({ tagName: t, className: '', style: {}, appendChild() {} }),
    },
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
const run = (code) => vm.runInContext(code, C);
const J = (code) => JSON.parse(run(`JSON.stringify(${code})`));
const DESCRIPTIONS = J('OSTEO_DESCRIPTIONS');
const REGIONS = J('OSTEO_REGIONS');
const tousTests = REGIONS.flatMap((r) => r.tests.map((t) => ({ reg: r.id, ...t })));

describe('Bouton « i » : données de descriptions', () => {
  it('150 tests ont une description dans OSTEO_DESCRIPTIONS', () => {
    expect(Object.keys(DESCRIPTIONS).length).toBe(150);
    tousTests.forEach((t) => {
      const d = DESCRIPTIONS[t.id];
      expect(d, t.id + ' manquant dans OSTEO_DESCRIPTIONS').toBeTruthy();
      expect(d.p, t.id + ' : p absent').toBeTruthy();
      expect(d.m, t.id + ' : m absent').toBeTruthy();
      expect(d.s, t.id + ' : s absent').toBeTruthy();
    });
  });

  it('aucune clé orpheline', () => {
    const ids = new Set(tousTests.map((t) => t.id));
    Object.keys(DESCRIPTIONS).forEach((k) => {
      expect(ids.has(k), k + " n'est pas un id de test").toBe(true);
    });
  });

  it('chaque description : chaîne non vide, sans caractère nul, sans balise <script>', () => {
    Object.values(DESCRIPTIONS).forEach((d) => {
      ['p', 'm', 's'].forEach((f) => {
        expect(typeof d[f]).toBe('string');
        expect(d[f].trim().length).toBeGreaterThan(0);
        expect(d[f]).not.toContain('\x00');
        expect(d[f]).not.toContain('<script');
      });
    });
  });

  it('chaque bouton « i » a data-osteo-tid et aria-label dans le gabarit', () => {
    const html = run("OSTEO_REGIONS.map(r => r.tests.map(t => _oxTest(r,t)).join('')).join('')");
    const btns = html.match(/<button class="osteo-i-btn"[^>]*>/g) || [];
    expect(btns.length).toBe(150);
    btns.forEach((b) => {
      expect(b).toMatch(/type="button"/);
      expect(b).toMatch(/data-osteo-tid="/);
      expect(b).toMatch(/aria-label="/);
    });
    tousTests.forEach((t) => {
      if (DESCRIPTIONS[t.id]) {
        expect(html).toContain('data-osteo-tid="' + t.id + '"');
      }
    });
  });

  it('chaque bouton « i » est de type="button"', () => {
    const html = run("OSTEO_REGIONS.map(r => r.tests.map(t => _oxTest(r,t)).join('')).join('')");
    expect((html.match(/<button class="osteo-i-btn" type="button"/g) || []).length).toBe(150);
    expect(html.match(/<button class="osteo-i-btn"(?!\s+type)/g)).toBeNull();
  });

  it('_osteoInfobulle(id) : HTML sans script, avec les 3 champs', () => {
    tousTests.forEach((t) => {
      if (!DESCRIPTIONS[t.id]) return;
      const html = run('_osteoInfobulle("' + t.id + '")');
      expect(html).not.toContain('<script');
      expect(html).not.toContain('<div class="osteo-info-tip">');
      expect(html).toContain('Manœuvre');
      expect(html).toContain('Positif si');
      expect(html).toContain('Description indicative');
    });
  });

  it('_osteoInfobulle échappe les caractères HTML (injection < > & neutralisée)', () => {
    // Injecter un texte hostile dans le contexte VM pour prouver que _oEsc est appliqué.
    const html = run(
      "(function(){ OSTEO_DESCRIPTIONS.__test = { p: '<img onerror=x>', m: 'a<b>&\"c', s: 'd' }; return _osteoInfobulle('__test'); })()"
    );
    expect(html).not.toContain('<img');
    expect(html).not.toContain('<b>');
    expect(html).toContain('&lt;img onerror=x&gt;');
    expect(html).toContain('a&lt;b&gt;&amp;&quot;c');
  });

  it("_osteoInfobulle retourne '' pour un id inexistant", () => {
    expect(run("_osteoInfobulle('invente_xyz')")).toBe('');
  });
});

describe('Bouton « i » : cohérence gabarit / DOM', () => {
  it('chaque test avec description a exactement 1 bouton « i » dans son gabarit', () => {
    tousTests.forEach((t) => {
      if (!DESCRIPTIONS[t.id]) return;
      const html = run(
        "(()=>{const r=OSTEO_REGIONS.find(r=>r.id==='" +
          t.reg +
          "');return _oxTest(r,r.tests.find(t=>t.id==='" +
          t.id +
          "'))})()"
      );
      expect(html).toContain('osteo-i-btn');
      expect(html).toContain('data-osteo-tid="' + t.id + '"');
      // Exactement 1 bouton
      const nb = (html.match(/osteo-i-btn/g) || []).length;
      expect(nb, t.id + ' : ' + nb + ' boutons « i » (attendu 1)').toBe(1);
    });
  });

  it("le gabarit d'une région a autant de boutons « i » que de tests avec description", () => {
    REGIONS.forEach((r) => {
      const html = run("_oxRegion(OSTEO_REGIONS.find(r=>r.id==='" + r.id + "'))");
      const attendus = r.tests.filter((t) => DESCRIPTIONS[t.id]).length;
      const nb = (html.match(/osteo-i-btn/g) || []).length;
      expect(nb, r.id + ': ' + nb + ' boutons « i » (attendu ' + attendus + ')').toBe(attendus);
    });
  });

  it('le bouton « i » ne contient pas de texte visible long, seulement le symbole ℹ', () => {
    const html = run("OSTEO_REGIONS.map(r => r.tests.map(t => _oxTest(r,t)).join('')).join('')");
    const btns = html.match(/<button class="osteo-i-btn"[^>]*>([^<]*)<\/button>/g) || [];
    btns.forEach((b) => {
      expect(b).toContain('&#9432;');
    });
  });
});
