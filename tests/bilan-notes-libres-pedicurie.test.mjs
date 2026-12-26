// ═══════════════════════════════════════════════════════════════════
// Notes libres — bilan pédicurie (onglet avant Synthèse)
// ═══════════════════════════════════════════════════════════════════
// Onglet « Notes libres » (champ 14 lignes + micro automatique + case « Inclure
// dans le rapport » décochée). Bloc « Notes du praticien » en DERNIER dans le
// corps du rapport, jamais publié au portail. « ped_notes_generales » inchangé.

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
  '_pedEscapeHtml',
  `${fonction('_pedSectionNotesHTML')}; return _pedSectionNotesHTML;`
)(esc);

describe('Notes libres pédicurie — bloc du rapport', () => {
  it('N1. Case cochée + texte : bloc « Notes du praticien », échappé, retours conservés, marqueur', () => {
    const h = notes({ ped_notes_rapport: true, ped_notes_libres: '  a <b>x</b>\nb  ' });
    expect(h).toContain('Notes du praticien');
    expect(h).toContain('a &lt;b&gt;x&lt;/b&gt;\nb');
    expect(h).toContain('white-space:pre-wrap');
    expect(h).toContain('data-notes-praticien="bloc"');
  });
  it('N2. Case décochée, absente ou non booléenne : rien', () => {
    expect(notes({ ped_notes_rapport: false, ped_notes_libres: 'secret' })).toBe('');
    expect(notes({ ped_notes_libres: 'secret' })).toBe('');
    expect(notes({ ped_notes_rapport: 'true', ped_notes_libres: 'secret' })).toBe('');
  });
  it('N3. Case cochée mais texte vide ou blanc : rien', () => {
    expect(notes({ ped_notes_rapport: true, ped_notes_libres: ' \n ' })).toBe('');
    expect(notes({ ped_notes_rapport: true })).toBe('');
    expect(notes(undefined)).toBe('');
  });
  it('N4. Le bloc est concaténé tout à la fin du corps, après la synthèse', () => {
    expect(fonction('buildPedicurieRapportHTML')).toContain(
      "+ '<div class=\"rp-body\">' + synth + _pedSectionNotesHTML(_pedLireNotes()) + '</div>'"
    );
  });
  it('N5. _pedLireNotes lit le DOM s’il existe, sinon le bilan enregistré', () => {
    const lire = new Function(
      'document',
      'currentPatient',
      `${fonction('_pedLireNotes')}; return _pedLireNotes();`
    );
    const doc = {
      querySelector: (s) => (s.includes('ped_notes_libres') ? { value: 'dom' } : { checked: true }),
    };
    expect(lire(doc, { bilanDataPedicurie: { ped_notes_libres: 'sauvé' } })).toEqual({
      ped_notes_libres: 'dom',
      ped_notes_rapport: true,
    });
    expect(
      lire(
        { querySelector: () => null },
        { bilanDataPedicurie: { ped_notes_libres: 'sauvé', ped_notes_rapport: true } }
      )
    ).toEqual({ ped_notes_libres: 'sauvé', ped_notes_rapport: true });
  });
});

describe('Notes libres pédicurie — onglet et enregistrement', () => {
  it('O1. Onglet « Notes libres » juste avant Synthèse ; Synthèse et Rapport décalés', () => {
    const ordre = [
      ...HTML.matchAll(/onclick="showPedicurieSection\((\d+)\)" id="pdtab-(\d+)"[^>]*>([^<]*)</g),
    ];
    expect(ordre).toHaveLength(11);
    ordre.forEach((m, i) => {
      expect(+m[1]).toBe(i);
      expect(+m[2]).toBe(i);
    });
    expect(ordre[7][3]).toContain('Soins');
    expect(ordre[8][3]).toContain('Notes libres');
    expect(ordre[9][3]).toContain('Synthèse');
    expect(ordre[10][3]).toContain('Rapport');
  });
  it('O2. Onze sections dans l’ordre des onglets (Notes = pdsec-9 avant Synthèse pdsec-10, Rapport pdsec-11)', () => {
    const secs = [
      ...HTML.matchAll(/class="sport-section pedicurie-section" id="(pdsec-\d+)"/g),
    ].map((m) => m[1]);
    expect(secs).toEqual(Array.from({ length: 11 }, (_, i) => 'pdsec-' + (i + 1)));
    const pos = (id) => HTML.indexOf('id="' + id + '"');
    expect(pos('pedicurie-synthese-result')).toBeGreaterThan(pos('pdsec-10'));
    expect(pos('pedicurie-rapport-body')).toBeGreaterThan(pos('pdsec-11'));
    expect(HTML.indexOf('data-field="ped_notes_libres"')).toBeGreaterThan(pos('pdsec-9'));
    expect(HTML.indexOf('data-field="ped_notes_libres"')).toBeLessThan(pos('pdsec-10'));
  });
  it('O3. Le rapport s’affiche à l’onglet 10 (le dernier)', () => {
    expect(fonction('showPedicurieSection')).toContain('if (idx === 10) {');
    expect(fonction('showPedicurieSection')).not.toContain('if (idx === 9) {');
  });
  it('O4. Champ de 14 lignes + case décochée, tous deux balayés par la sauvegarde', () => {
    expect(HTML).toMatch(
      /<textarea class="inp pedicurie-field" rows="14" data-field="ped_notes_libres"/
    );
    const c = HTML.match(/<input[^>]*data-field="ped_notes_rapport"[^>]*>/)[0];
    expect(c).toContain('type="checkbox"');
    expect(c).toContain('class="pedicurie-field"');
    expect(c).not.toMatch(/\schecked(\s|=|\/|>)/);
    expect(fonction('savePedicurieBilan')).toContain('.pedicurie-field');
    expect(fonction('loadPedicurieBilan')).toContain('.pedicurie-field');
    expect(fonction('_injectPedicurieMicButtons')).toContain('textarea.pedicurie-field');
  });
  it('O5. ped_notes_generales est conservé, une seule fois', () => {
    expect(HTML.match(/data-field="ped_notes_generales"/g)).toHaveLength(1);
  });
});

describe('Notes libres pédicurie — jamais au portail', () => {
  it('P1. La synthèse écran et la collecte ne lisent pas les notes', () => {
    expect(fonction('_collectPedicurieSections')).not.toContain('ped_notes_libres');
    expect(fonction('genererSynthesePedicurie')).not.toContain('ped_notes_libres');
  });
  it('P2. Le HTML publié passe par le filtre, qui retire le bloc marqué', () => {
    expect(fonction('_portailHtmlRapport')).toContain('_portailRetirerNotes(');
    expect(SRC_BIOMECA).toContain("module === 'pedicurie'");
  });
});
