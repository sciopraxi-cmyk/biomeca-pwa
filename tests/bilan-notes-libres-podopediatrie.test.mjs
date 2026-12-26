// ═══════════════════════════════════════════════════════════════════
// Notes libres — bilan podopédiatrie (onglet avant Synthèse)
// ═══════════════════════════════════════════════════════════════════
// Onglet « Notes libres » (champ 14 lignes + micro automatique + case « Inclure
// dans le rapport » décochée). Bloc « Notes du praticien » en DERNIER dans le
// corps du rapport, jamais publié au portail. « podo_notes_generales » inchangé.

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
  `${fonction('_podoSectionNotesHTML')}; return _podoSectionNotesHTML;`
)(esc);

describe('Notes libres podopédiatrie — bloc du rapport', () => {
  it('N1. Case cochée + texte : bloc « Notes du praticien », échappé, retours conservés, marqueur', () => {
    const h = notes({ podo_notes_rapport: true, podo_notes_libres: '  a <b>x</b>\nb  ' });
    expect(h).toContain('Notes du praticien');
    expect(h).toContain('a &lt;b&gt;x&lt;/b&gt;\nb');
    expect(h).toContain('white-space:pre-wrap');
    expect(h).toContain('data-notes-praticien="bloc"');
  });
  it('N2. Case décochée, absente ou non booléenne : rien', () => {
    expect(notes({ podo_notes_rapport: false, podo_notes_libres: 'secret' })).toBe('');
    expect(notes({ podo_notes_libres: 'secret' })).toBe('');
    expect(notes({ podo_notes_rapport: 'true', podo_notes_libres: 'secret' })).toBe('');
  });
  it('N3. Case cochée mais texte vide ou blanc : rien', () => {
    expect(notes({ podo_notes_rapport: true, podo_notes_libres: ' \n ' })).toBe('');
    expect(notes({ podo_notes_rapport: true })).toBe('');
    expect(notes(undefined)).toBe('');
  });
  it('N4. Le bloc est ajouté au corps APRÈS le test « Aucune donnée » et avant le CSS', () => {
    const f = fonction('buildPodopediatrieRapportHTML');
    const a = f.indexOf('Aucune donnée renseignée pour le moment.');
    const b = f.indexOf('body += _podoSectionNotesHTML(_podoLireNotes());');
    const c = f.indexOf("var css = '<style>'");
    expect(a).toBeGreaterThan(0);
    expect(b).toBeGreaterThan(a);
    expect(c).toBeGreaterThan(b);
    expect(f.match(/_podoSectionNotesHTML\(/g)).toHaveLength(1);
    expect(f).toContain("'<div class=\"rp-body\">' + body + '</div>'");
  });
  it('N5. _podoLireNotes lit le DOM s’il existe, sinon le bilan enregistré', () => {
    const lire = new Function(
      'document',
      'currentPatient',
      `${fonction('_podoLireNotes')}; return _podoLireNotes();`
    );
    const doc = {
      querySelector: (s) =>
        s.includes('podo_notes_libres') ? { value: 'dom' } : { checked: true },
    };
    expect(lire(doc, { bilanDataPodopediatrie: { podo_notes_libres: 'sauvé' } })).toEqual({
      podo_notes_libres: 'dom',
      podo_notes_rapport: true,
    });
    expect(
      lire(
        { querySelector: () => null },
        { bilanDataPodopediatrie: { podo_notes_libres: 'sauvé', podo_notes_rapport: true } }
      )
    ).toEqual({ podo_notes_libres: 'sauvé', podo_notes_rapport: true });
  });
});

describe('Notes libres podopédiatrie — onglet et enregistrement', () => {
  it('O1. Onglet « Notes libres » juste avant Synthèse ; Synthèse, Conclusion et Rapport décalés', () => {
    const ordre = [
      ...HTML.matchAll(
        /onclick="showPodopediatrieSection\((\d+)\)" id="pdptab-(\d+)"[^>]*>([^<]*)</g
      ),
    ];
    expect(ordre).toHaveLength(13);
    ordre.forEach((m, i) => {
      expect(+m[1]).toBe(i);
      expect(+m[2]).toBe(i);
    });
    expect(ordre[8][3]).toContain('Traitement');
    expect(ordre[9][3]).toContain('Notes libres');
    expect(ordre[10][3]).toContain('Synthèse');
    expect(ordre[11][3]).toContain('Conclusion');
    expect(ordre[12][3]).toContain('Rapport');
  });
  it('O2. Treize sections dans l’ordre des onglets, Notes = pdpsec-9 avant Synthèse pdpsec-10', () => {
    const secs = [
      ...HTML.matchAll(/class="sport-section podopediatrie-section" id="(pdpsec-\d+)"/g),
    ].map((m) => m[1]);
    expect(secs).toEqual(Array.from({ length: 13 }, (_, i) => 'pdpsec-' + i));
    const pos = (id) => HTML.indexOf('id="' + id + '"');
    expect(pos('podopediatrie-synthese-body')).toBeGreaterThan(pos('pdpsec-10'));
    expect(HTML.indexOf('data-field="podo_conclusion_txt"')).toBeGreaterThan(pos('pdpsec-11'));
    expect(pos('podopediatrie-rapport-body')).toBeGreaterThan(pos('pdpsec-12'));
    expect(HTML.indexOf('data-field="podo_notes_libres"')).toBeGreaterThan(pos('pdpsec-9'));
    expect(HTML.indexOf('data-field="podo_notes_libres"')).toBeLessThan(pos('pdpsec-10'));
  });
  it('O3. Synthèse s’affiche à l’onglet 10, le rapport à l’onglet 12 (le dernier)', () => {
    const f = fonction('showPodopediatrieSection');
    expect(f).toContain('if (target === 10) {\n    if (typeof _renderPodopediatrieSynthese');
    expect(f).toContain(
      "if (target === 12) {\n    const bodyEl = document.getElementById('podopediatrie-rapport-body');"
    );
    expect(f).not.toContain('target === 11');
    expect(f).not.toContain('target === 9');
  });
  it('O4. Champ de 14 lignes + case décochée, tous deux balayés par la sauvegarde', () => {
    expect(HTML).toMatch(
      /<textarea class="inp podopediatrie-field" rows="14" data-field="podo_notes_libres"/
    );
    const c = HTML.match(/<input[^>]*data-field="podo_notes_rapport"[^>]*>/)[0];
    expect(c).toContain('type="checkbox"');
    expect(c).toContain('class="podopediatrie-field"');
    expect(c).not.toMatch(/\schecked(\s|=|\/|>)/);
    expect(fonction('savePodopediatrieBilan')).toContain('.podopediatrie-field');
    expect(fonction('loadPodopediatrieBilan')).toContain('.podopediatrie-field');
    expect(fonction('_injectPodopediatrieMicButtons')).toContain('textarea.podopediatrie-field');
  });
  it('O5. podo_notes_generales est conservé, une seule fois', () => {
    expect(HTML.match(/data-field="podo_notes_generales"/g)).toHaveLength(1);
  });
});

describe('Notes libres podopédiatrie — jamais au portail', () => {
  it('P1. La synthèse écran et la collecte ne lisent pas les notes', () => {
    expect(fonction('_collectPodopediatrieSyntheseSections')).not.toContain('podo_notes_libres');
    expect(fonction('_renderPodopediatrieSynthese')).not.toContain('podo_notes_libres');
  });
  it('P2. Le HTML publié passe par le filtre, qui retire le bloc marqué', () => {
    expect(fonction('_portailHtmlRapport')).toContain('_portailRetirerNotes(');
    expect(SRC_BIOMECA).toContain(
      "if (module === 'podopediatrie') return buildPodopediatrieRapportHTML();"
    );
  });
});
