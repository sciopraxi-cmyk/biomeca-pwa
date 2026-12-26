// ═══════════════════════════════════════════════════════════════════
// Notes libres — bilan sport (onglet final)
// ═══════════════════════════════════════════════════════════════════
// Dernier onglet « 10. Notes libres » : champ de 14 lignes (micro automatique via
// .bilan-field) + case « Inclure dans le rapport » décochée. Bloc « Notes du
// praticien » en DERNIER dans le rapport, jamais publié au portail.
// « notes_generales » (notes complémentaires de l'anamnèse) reste inchangé.

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { RACINE } from './helpers/mirror-diff.mjs';
import { SRC_BIOMECA, fonction } from './helpers/extraire-biomeca.mjs';

const HTML = readFileSync(join(RACINE, 'index.html'), 'utf8');
const esc = (x) =>
  String(x)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
const notes = new Function(
  '_escHtml',
  `${fonction('_sportSectionNotesHTML')}; return _sportSectionNotesHTML;`
)(esc);
const CONTENU = fonction('_buildSportRapportContentHTML');

describe('Notes libres sport — bloc du rapport', () => {
  it('N1. Case cochée + texte : bloc « Notes du praticien », texte échappé, retours conservés', () => {
    const h = notes({ notes_rapport: true, notes_libres: '  a <b>x</b>\nb  ' });
    expect(h).toContain('Notes du praticien');
    expect(h).toContain('a &lt;b&gt;x&lt;/b&gt;\nb');
    expect(h).toContain('white-space:pre-wrap');
  });
  it('N2. Case décochée ou absente ou non booléenne : rien', () => {
    expect(notes({ notes_rapport: false, notes_libres: 'secret' })).toBe('');
    expect(notes({ notes_libres: 'secret' })).toBe('');
    expect(notes({ notes_rapport: 'true', notes_libres: 'secret' })).toBe('');
  });
  it('N3. Case cochée mais texte vide ou blanc : rien', () => {
    expect(notes({ notes_rapport: true, notes_libres: ' \n ' })).toBe('');
    expect(notes({ notes_rapport: true })).toBe('');
    expect(notes(undefined)).toBe('');
  });
  it('N4. Le bloc est concaténé tout à la fin du corps du rapport', () => {
    expect(CONTENU).toContain('_sportSectionNotesHTML(p && p.bilanData)');
    expect(CONTENU).toMatch(/concluHTML \+ bilanSection \+ notesSection;/);
  });
  it('N5. Un seul constructeur sert l’aperçu et l’impression', () => {
    expect(SRC_BIOMECA.split('= _buildSportRapportContentHTML(p, prat').length - 1).toBe(2);
  });
});

describe('Notes libres sport — onglet et enregistrement', () => {
  it('O1. Onglet « 10. Notes libres » en dernier, section ssec-11 en dernier', () => {
    expect(HTML).toContain('id="stab-9"');
    expect(HTML).toContain('showSportBilanSection(9)');
    expect(HTML.indexOf('id="stab-9"')).toBeGreaterThan(HTML.indexOf('id="stab-8"'));
    const secs = [...HTML.matchAll(/class="sport-section" id="(ssec-\d+)"/g)].map((m) => m[1]);
    expect(secs).toHaveLength(10);
    expect(secs[secs.length - 1]).toBe('ssec-11');
    expect(HTML.match(/class="btn sport-tab/g)).toHaveLength(10);
  });
  it('O2. Champ de 14 lignes lié à notes_libres (donc enregistré + micro automatique)', () => {
    expect(HTML).toMatch(/<textarea class="inp bilan-field" rows="14" data-field="notes_libres"/);
    expect(fonction('_injectSportMicButtons')).toContain('textarea.bilan-field');
  });
  it('O3. Case décochée par défaut, enregistrée par setBilanField (restaurée par loadBilan)', () => {
    const c = HTML.match(/<input[^>]*id="sp-notes-rapport"[^>]*>/)[0];
    expect(c).not.toMatch(/\schecked(\s|=|\/|>)/);
    expect(c).toContain("setBilanField('notes_rapport', this.checked)");
    expect(fonction('loadBilan')).toContain('setBilanField');
  });
  it('O4. notes_generales est conservé, une seule fois', () => {
    expect(HTML.match(/data-field="notes_generales"/g)).toHaveLength(1);
  });
});

describe('Notes libres sport — jamais au portail ni en comparaison', () => {
  it('P1. Programme portail : pas de lecture des notes', () => {
    expect(fonction('_progPortailConstruire')).not.toMatch(/notes_libres|notes_rapport/);
  });
  it('P2. _extractSportSections (comparaison) ne lit pas les notes libres', () => {
    expect(fonction('_extractSportSections')).not.toMatch(/notes_libres|notes_rapport/);
  });
});

describe('Notes libres — retirées de la publication au portail (« Publier au patient »)', () => {
  it('Q1. Toute publication et toute empreinte passent par le filtre', () => {
    const src = fonction('_portailHtmlRapport');
    expect(src).toContain('_portailRetirerNotes(await _portailHtmlRapportBrut(module))');
    expect(SRC_BIOMECA).toContain('data-notes-praticien="bloc"');
    expect(SRC_BIOMECA).toContain('data-notes-praticien="item"');
  });
});
