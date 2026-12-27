// ═══════════════════════════════════════════════════════════════════
// O3g — couleur du bandeau des rapports, une par type de bilan
// ═══════════════════════════════════════════════════════════════════
// Réglage du praticien (pr.couleursBandeau). Sans choix : CSS inchangé ('' ajouté).
// Avec choix : fond du bandeau + texte blanc ou noir selon le contraste. Bandeau seul.

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { RACINE } from './helpers/mirror-diff.mjs';
import { fonction } from './helpers/extraire-biomeca.mjs';

const SRC = readFileSync(join(RACINE, 'js/biomeca.js'), 'utf8');
const OSTEO = readFileSync(join(RACINE, 'js/bilan-osteo-rapport.js'), 'utf8');
const HTML = readFileSync(join(RACINE, 'index.html'), 'utf8');

const defauts = /const BANDEAU_DEFAUTS = (\{[^}]*\});/.exec(SRC)[1];
const noyau = new Function(
  `const BANDEAU_DEFAUTS = ${defauts};
   ${fonction('_bandeauHexValide')}; ${fonction('_bandeauCouleurChoisie')};
   ${fonction('_bandeauLuminance')}; ${fonction('_bandeauTexteSur')}; ${fonction('_bandeauCss')};
   return { BANDEAU_DEFAUTS, _bandeauHexValide, _bandeauCouleurChoisie, _bandeauTexteSur, _bandeauCss };`
)();
const prat = (c) => ({ couleursBandeau: c });

describe('O3g — noyau couleur du bandeau', () => {
  it('C1. Sans réglage (ou vide, ou praticien absent) : rien n’est ajouté au CSS', () => {
    expect(noyau._bandeauCss({}, 'sport')).toBe('');
    expect(noyau._bandeauCss(prat({}), 'sport')).toBe('');
    expect(noyau._bandeauCss(undefined, 'osteo')).toBe('');
    expect(noyau._bandeauCss(null, 'osteo')).toBe('');
  });
  it('C2. Couleur invalide (3 chiffres, nom, injection CSS) : ignorée', () => {
    for (const c of ['#fff', 'red', '#12345', '#gggggg', 'red;}body{display:none', '', 5, null]) {
      expect(noyau._bandeauCss(prat({ sport: c }), 'sport')).toBe('');
    }
  });
  it('C3. Couleur valide : fond du bandeau, normalisée en minuscules', () => {
    const css = noyau._bandeauCss(prat({ sport: '#AA3300' }), 'sport');
    expect(css).toContain('.header{background:#aa3300;');
    expect(css).toContain('.header .prat-info,.header .prat-name{color:');
  });
  it('C4. Une couleur par bilan : le choix d’un bilan ne touche pas les autres', () => {
    const p = prat({ pedicurie: '#ffee00' });
    expect(noyau._bandeauCss(p, 'pedicurie')).not.toBe('');
    for (const k of ['sport', 'posturo', 'podopediatrie', 'osteo']) {
      expect(noyau._bandeauCss(p, k)).toBe('');
    }
  });
  it('C5. Texte : noir sur fond clair, blanc sur fond foncé (contraste ≥ 4,5)', () => {
    expect(noyau._bandeauTexteSur('#ffee00')).toBe('#111111');
    expect(noyau._bandeauTexteSur('#ffffff')).toBe('#111111');
    expect(noyau._bandeauTexteSur('#0e1f38')).toBe('#ffffff');
    expect(noyau._bandeauTexteSur('#000000')).toBe('#ffffff');
    expect(noyau._bandeauTexteSur('#c0392b')).toBe('#ffffff');
    expect(noyau._bandeauTexteSur('#a9dfbf')).toBe('#111111');
  });
  it('C6. Les 5 couleurs d’origine sont celles des rapports actuels', () => {
    expect(noyau.BANDEAU_DEFAUTS).toEqual({
      sport: '#c8a96e',
      posturo: '#0e1f38',
      pedicurie: '#3a2606',
      podopediatrie: '#4c0519',
      osteo: '#0E7C86',
    });
    expect(SRC).toContain('.header{background:#3a2606;');
    expect(SRC).toContain('.header{background:#4c0519;');
    expect(OSTEO).toContain('background:#0E7C86;color:#fff;');
    expect((SRC.match(/\.header\{background:#0e1f38;/g) || []).length).toBe(2);
  });
});

describe('O3g — branchement dans les 5 rapports', () => {
  it('B1. Chaque rapport ajoute _bandeauCss(prat, <bilan>) à son CSS', () => {
    expect(SRC).toContain("${_bandeauCss(prat, 'posturo')}</style>`;");
    expect(SRC).toContain("' + _bandeauCss(prat, 'posturo') + '</style>';");
    expect((SRC.match(/_bandeauCss\(prat, 'posturo'\)/g) || []).length).toBe(2);
    expect(SRC).toContain("+ _bandeauCss(prat, 'pedicurie')\n    + '</style>';");
    expect(SRC).toContain("+ _bandeauCss(prat, 'podopediatrie')\n    + '</style>';");
    expect(OSTEO).toContain("_bandeauCss(prat, 'osteo')");
    expect(OSTEO).toContain("'<style>' + OSTEO_RAPPORT_CSS + cssBandeau + '</style>");
  });
  it('B2. La règle de bandeau vient APRÈS le CSS du rapport (la dernière gagne)', () => {
    const o = OSTEO.indexOf("'<style>' + OSTEO_RAPPORT_CSS + cssBandeau");
    expect(o).toBeGreaterThan(0);
    expect(SRC.indexOf("_bandeauCss(prat, 'pedicurie')")).toBeGreaterThan(
      SRC.indexOf("'.footer-brand{font-size:8px;font-weight:700;color:#b7740a;")
    );
  });
});

describe('O3g — rapport sport (en-tête blanc + filet doré d’origine)', () => {
  const sportCss = new Function(
    `const BANDEAU_DEFAUTS = ${defauts};
     ${fonction('_bandeauHexValide')}; ${fonction('_bandeauCouleurChoisie')};
     ${fonction('_bandeauLuminance')}; ${fonction('_bandeauTexteSur')}; ${fonction('_bandeauCssSport')};
     return _bandeauCssSport;`
  )();
  it('S1. Sans couleur choisie : aucune règle (le rapport sport reste identique)', () => {
    expect(sportCss({}, '#rpt-body')).toBe('');
    expect(sportCss(prat({ posturo: '#aa3300' }), '#rpt-body')).toBe('');
    expect(sportCss(prat({ sport: 'rouge' }), '#rpt-body')).toBe('');
  });
  it('S2. Couleur choisie : l’en-tête .rp-hdr devient un bandeau, texte adapté, portée respectée', () => {
    const c = sportCss(prat({ sport: '#ffee00' }), '#rpt-print');
    expect(c).toContain('#rpt-print .rp-hdr{background:#ffee00;color:#111111;');
    expect(c).toContain('print-color-adjust:exact');
    expect(c).toContain('#rpt-print .rp-hdr .rp-prat strong');
    expect(c).toContain('{color:#111111 !important;}');
    expect(sportCss(prat({ sport: '#0e1f38' }), '#rpt-body')).toContain('color:#ffffff');
  });
  it('S3. Branché dans l’aperçu (#rpt-body) ET dans l’impression (#rpt-print)', () => {
    expect(SRC).toContain("_bandeauCssSport(prat, '#rpt-body')");
    expect(SRC).toContain("_stBandeau.textContent = _bandeauCssSport(prat, '#rpt-print');");
  });
});

describe('O3g — fiche praticien', () => {
  it('F1. 5 sélecteurs de couleur + 5 boutons ↺ dans le formulaire', () => {
    for (const k of ['sport', 'posturo', 'pedicurie', 'podopediatrie', 'osteo']) {
      expect(HTML).toContain(`id="pr-bd-${k}"`);
      expect(HTML).toContain(`id="pr-bd-rz-${k}"`);
      expect(HTML).toContain(`setBandeauCouleur('${k}', this.value)`);
      expect(HTML).toContain(`resetBandeauCouleur('${k}')`);
    }
  });
  it('F2. Création et modification enregistrent couleursBandeau ; l’édition la recharge', () => {
    expect(SRC).toContain('couleursBandeau:_bandeauCouleursPourSauvegarde()');
    expect(SRC).toContain('pr.couleursBandeau = _bandeauCouleursPourSauvegarde();');
    expect(SRC).toContain('_bandeauChargerFormulaire(pr.couleursBandeau);');
    expect((SRC.match(/_bandeauChargerFormulaire\(null\);/g) || []).length).toBe(2);
  });
  it('F3. Seules les couleurs choisies et valides sont enregistrées', () => {
    const etat = { sport: '#aa3300', posturo: 'rouge', osteo: '#00ff00' };
    const f = new Function(
      '_pratCouleursBandeau',
      `const BANDEAU_DEFAUTS = ${defauts};
       ${fonction('_bandeauHexValide')}; ${fonction('_bandeauCouleursPourSauvegarde')};
       return _bandeauCouleursPourSauvegarde();`
    );
    expect(f(etat)).toEqual({ sport: '#aa3300', osteo: '#00ff00' });
    expect(f({})).toEqual({});
  });
  it('F4. Rétablir supprime le choix ; choisir valide et normalise', () => {
    const f = new Function(
      `const BANDEAU_DEFAUTS = ${defauts};
       let _pratCouleursBandeau = {};
       const document = { getElementById: () => null };
       ${fonction('_bandeauHexValide')}; ${fonction('_bandeauMajChamps')};
       ${fonction('setBandeauCouleur')}; ${fonction('resetBandeauCouleur')};
       return { set: setBandeauCouleur, reset: resetBandeauCouleur, get: () => _pratCouleursBandeau };`
    )();
    f.set('sport', '#AABBCC');
    f.set('posturo', 'pas-une-couleur');
    f.set('inconnu', '#112233');
    expect(f.get()).toEqual({ sport: '#aabbcc' });
    f.reset('sport');
    expect(f.get()).toEqual({});
  });
});
