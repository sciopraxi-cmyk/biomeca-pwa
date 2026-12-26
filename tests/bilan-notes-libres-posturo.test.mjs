// ═══════════════════════════════════════════════════════════════════
// Notes libres — bilan posturo (onglet final)
// ═══════════════════════════════════════════════════════════════════
// Dernier onglet « 10. Notes libres » : grand champ (14 lignes) + micro + case
// « Inclure dans le rapport » décochée par défaut. Section « Notes du praticien »
// en DERNIER dans le rapport, jamais publiée sur le portail. « po-notes »
// (notes complémentaires de l'anamnèse) reste inchangé.

import { describe, it, expect } from 'vitest';
import { SRC_BIOMECA, fonction } from './helpers/extraire-biomeca.mjs';

const section = new Function(`${fonction('_posturoSectionNotes')}; return _posturoSectionNotes;`)();
const HTML = fonction('getBilanPosturoHTML');
const BALAYER = fonction('_balayerBilanPosturo');
const CHARGER = fonction('loadPosturoBilan');
const RAPPORT = fonction('buildRapportPosturo');
const PORTAIL = fonction('_progPortailConstruire');

describe('Notes libres posturo — section du rapport', () => {
  it('N1. Case cochée + texte : section « Notes du praticien » avec le texte', () => {
    const s = section({ notesRapport: true, notesLibres: '  ligne 1\nligne 2  ' });
    expect(s.titre).toBe('Notes du praticien');
    expect(s.type).toBe('notes');
    expect(s.texte).toBe('ligne 1\nligne 2');
  });
  it('N2. Case décochée : aucune section, même avec du texte', () => {
    expect(section({ notesRapport: false, notesLibres: 'secret' })).toBeNull();
    expect(section({ notesLibres: 'secret' })).toBeNull();
    expect(section({ notesRapport: 'true', notesLibres: 'secret' })).toBeNull();
  });
  it('N3. Case cochée mais texte vide ou blanc : aucune section', () => {
    expect(section({ notesRapport: true, notesLibres: '   \n ' })).toBeNull();
    expect(section({ notesRapport: true })).toBeNull();
    expect(section(undefined)).toBeNull();
  });
  it('N4. La section est ajoutée APRÈS le plan de semelles 3D, juste avant _buildRapportBody', () => {
    const iSem = RAPPORT.indexOf("type:'semelle3d'");
    const iNotes = RAPPORT.indexOf('_posturoSectionNotes(d)');
    const iCorps = RAPPORT.indexOf('_buildRapportBody(p, d, prat, logo, sections)');
    expect(iSem).toBeGreaterThan(-1);
    expect(iNotes).toBeGreaterThan(iSem);
    expect(RAPPORT).toContain('if (_secNotes) sections.push(_secNotes);'); // push = fin de liste
    expect(iCorps).toBeGreaterThan(iNotes);
    // aucun push de section entre les notes et le corps du rapport
    expect(RAPPORT.slice(iNotes, iCorps)).not.toMatch(/sections\.(push|splice)\((?!_secNotes)/);
  });
  it('N5. Rendu : texte échappé, retours à la ligne conservés', () => {
    const i = SRC_BIOMECA.indexOf("s.type === 'notes'");
    const bloc = SRC_BIOMECA.slice(i, i + 220);
    expect(bloc).toContain('white-space:pre-wrap');
    expect(bloc).toContain('_escHtml(s.texte)');
  });
});

describe('Notes libres posturo — onglet et enregistrement', () => {
  it('O1. Onglet « 10. Notes libres » en dernier, section psec-9 de 14 lignes avec case décochée', () => {
    expect(HTML).toContain('id="ptab-9"');
    expect(HTML).toContain('showPosturoSection(9)');
    expect(HTML).toContain('10. Notes libres');
    expect(HTML.indexOf('id="ptab-9"')).toBeGreaterThan(HTML.indexOf('id="ptab-8"'));
    expect(HTML.indexOf('id="psec-9"')).toBeGreaterThan(HTML.indexOf('id="psec-8"'));
    expect(HTML).toMatch(/<textarea[^>]*id="po-notes-libres"[^>]*rows="14"/);
    const caseHtml = HTML.match(/<input[^>]*id="po-notes-rapport"[^>]*>/)[0];
    expect(caseHtml).toContain('type="checkbox"');
    expect(caseHtml).not.toContain('checked');
  });
  it('O2. « po-notes » (anamnèse) est conservé tel quel, une seule fois', () => {
    expect(HTML.match(/id="po-notes"/g)).toHaveLength(1);
    expect(BALAYER).toContain("d.notes=getPoVal('po-notes');");
    expect(CHARGER).toContain("setPoVal('po-notes',d.notes);");
  });
  it('O3. Enregistrement et rechargement des deux champs', () => {
    expect(BALAYER).toContain("d.notesLibres=getPoVal('po-notes-libres')");
    expect(BALAYER).toMatch(
      /d\.notesRapport=!!document\.getElementById\('po-notes-rapport'\)\?\.checked/
    );
    expect(CHARGER).toContain("setPoVal('po-notes-libres',d.notesLibres)");
    expect(CHARGER).toMatch(/_cn\.checked = d\.notesRapport === true/);
  });
  it('O4. Micro de dictée sur le champ', () => {
    const inj = fonction('_injectMicButtons');
    expect(inj).toContain("'po-notes-libres'");
  });
  it('O5. showPosturoSection(9) est couvert : dix sections et dix onglets', () => {
    expect(HTML.match(/class="posturo-section"/g)).toHaveLength(10);
    expect(HTML.match(/onclick="showPosturoSection\(\d\)"/g)).toHaveLength(10);
  });
});

describe('Notes libres posturo — jamais au portail ni dans la comparaison', () => {
  it('P1. Le programme publié au portail ne lit pas les notes', () => {
    expect(PORTAIL).not.toMatch(/notesLibres|notesRapport|po-notes/);
  });
  it('P2. _extractPosturoSections (comparaison) ne lit pas les notes libres', () => {
    expect(fonction('_extractPosturoSections')).not.toMatch(/notesLibres|notesRapport/);
  });
});
