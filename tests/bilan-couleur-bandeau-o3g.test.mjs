// ═══════════════════════════════════════════════════════════════════
// O3g — couleurs des rapports : en-tête blanc partout, bande de titre et titres de parties
// réglables par le praticien, une paire de couleurs par type de bilan
// ═══════════════════════════════════════════════════════════════════
// Réglage du praticien (pr.couleursRapport[bilan] = { bande, titres }). Sans choix : CSS inchangé.

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { RACINE } from './helpers/mirror-diff.mjs';
import { fonction } from './helpers/extraire-biomeca.mjs';

const SRC = readFileSync(join(RACINE, 'js/biomeca.js'), 'utf8');
const OSTEO = readFileSync(join(RACINE, 'js/bilan-osteo-rapport.js'), 'utf8');
const HTML = readFileSync(join(RACINE, 'index.html'), 'utf8');

const defauts = /const RAPPORT_COULEURS_DEFAUTS = (\{[\s\S]*?\n\});/.exec(SRC)[1];
const noyau = new Function(
  `const RAPPORT_COULEURS_DEFAUTS = ${defauts};
   ${fonction('_bandeauHexValide')}; ${fonction('_rapportCouleur')};
   ${fonction('_bandeauLuminance')}; ${fonction('_bandeauTexteSur')};
   ${fonction('_rapportTitresCss')}; ${fonction('_rapportCss')}; ${fonction('_rapportCssSport')};
   return { RAPPORT_COULEURS_DEFAUTS, _bandeauHexValide, _rapportCouleur, _bandeauTexteSur,
            _rapportCss, _rapportCssSport };`
)();
const prat = (c) => ({ couleursRapport: c });
const BILANS = ['sport', 'posturo', 'pedicurie', 'podopediatrie', 'osteo'];

describe('O3g — noyau', () => {
  it('C1. Sans réglage (ou vide, ou praticien absent) : rien n’est ajouté au CSS', () => {
    for (const k of BILANS) {
      expect(noyau._rapportCss({}, k)).toBe('');
      expect(noyau._rapportCss(prat({}), k)).toBe('');
      expect(noyau._rapportCss(prat({ [k]: {} }), k)).toBe('');
      expect(noyau._rapportCss(undefined, k)).toBe('');
      expect(noyau._rapportCss(null, k)).toBe('');
    }
    expect(noyau._rapportCssSport({}, '#rpt-body')).toBe('');
  });
  it('C2. Couleur invalide (3 chiffres, nom, injection CSS) : ignorée', () => {
    for (const c of ['#fff', 'red', '#12345', '#gggggg', 'red;}body{display:none', '', 5, null]) {
      for (const z of ['bande', 'titres']) {
        expect(noyau._rapportCss(prat({ posturo: { [z]: c } }), 'posturo')).toBe('');
      }
      expect(noyau._rapportCssSport(prat({ sport: { titres: c } }), '#rpt-body')).toBe('');
    }
  });
  it('C3. Bande : fond de .titre-rapport, texte lisible dessus, couleur en minuscules', () => {
    const css = noyau._rapportCss(prat({ pedicurie: { bande: '#AA3300' } }), 'pedicurie');
    expect(css).toContain('.titre-rapport{background:#aa3300;}');
    expect(css).toContain('.titre-rapport h1,.titre-rapport .sub{color:#ffffff !important;}');
    expect(css).not.toContain('.rp-body'); // bande seule : les titres ne bougent pas
  });
  it('C4. Titres : posturo/ostéo (pastille + libellé), podopédiatrie, pédicurie, sport', () => {
    const t = (k) => noyau._rapportCss(prat({ [k]: { titres: '#ffee00' } }), k);
    expect(t('posturo')).toContain('.section-label{color:#ffee00;}');
    expect(t('posturo')).toContain('.section-num{background:#ffee00;color:#111111;}');
    expect(t('posturo')).toContain('.section-title{border-bottom-color:#ffee00;}');
    expect(t('osteo')).toContain('.section-num{background:#ffee00;color:#111111;}');
    expect(t('podopediatrie')).toContain('.rp-synthese .rp-section-title');
    expect(t('podopediatrie')).toContain('color:#ffee00;border-bottom-color:#ffee00;');
    expect(t('pedicurie')).toContain('.rp-body div[style*="text-transform:uppercase"]');
    expect(t('pedicurie')).toContain('color:#ffee00 !important;');
    expect(t('posturo')).not.toContain('.titre-rapport'); // titres seuls : la bande ne bouge pas
  });
  it('C5. Ostéo : pas de bande dans le rapport → « bande » colore le titre du rapport', () => {
    const css = noyau._rapportCss(prat({ osteo: { bande: '#123456' } }), 'osteo');
    expect(css).toBe('.titre-rapport h1{color:#123456;}');
  });
  it('C6. Sport : pas de bande ; seul le réglage « titres » agit, avec la portée demandée', () => {
    expect(noyau._rapportCss(prat({ sport: { bande: '#123456' } }), 'sport')).toBe('');
    const c = noyau._rapportCssSport(prat({ sport: { titres: '#aa3300' } }), '#rpt-print');
    expect(c).toContain(
      '#rpt-print .rp-section-title,#rpt-print div[style*="text-transform:uppercase"]'
    );
    expect(c).toContain('color:#aa3300 !important;border-bottom-color:#aa3300 !important;');
    expect(noyau._rapportCssSport(prat({ sport: { bande: '#aa3300' } }), '#rpt-print')).toBe('');
  });
  it('C7. Une paire par bilan : le choix d’un bilan ne touche pas les autres', () => {
    const p = prat({ pedicurie: { bande: '#ffee00', titres: '#a9dfbf' } });
    expect(noyau._rapportCss(p, 'pedicurie')).not.toBe('');
    for (const k of ['sport', 'posturo', 'podopediatrie', 'osteo']) {
      expect(noyau._rapportCss(p, k)).toBe('');
    }
  });
  it('C8. Texte : noir sur fond clair, blanc sur fond foncé', () => {
    expect(noyau._bandeauTexteSur('#ffee00')).toBe('#111111');
    expect(noyau._bandeauTexteSur('#ffffff')).toBe('#111111');
    expect(noyau._bandeauTexteSur('#0e1f38')).toBe('#ffffff');
    expect(noyau._bandeauTexteSur('#000000')).toBe('#ffffff');
    expect(noyau._bandeauTexteSur('#c0392b')).toBe('#ffffff');
    expect(noyau._bandeauTexteSur('#a9dfbf')).toBe('#111111');
  });
  it('C9. Couleurs d’origine = celles des rapports actuels', () => {
    expect(noyau.RAPPORT_COULEURS_DEFAUTS).toEqual({
      sport: { titres: '#378ADD' },
      posturo: { bande: '#0F766E', titres: '#0e1f38' },
      pedicurie: { bande: '#b7740a', titres: '#b7740a' },
      podopediatrie: { bande: '#9f1239', titres: '#9f1239' },
      osteo: { bande: '#0E7C86', titres: '#0E7C86' },
    });
    expect(SRC).toContain('.titre-rapport{background:#b7740a;');
    expect(SRC).toContain('.titre-rapport{background:#9f1239;');
    expect(SRC).toContain('.titre-rapport{background:#0F766E;');
    expect(OSTEO).toContain('.titre-rapport h1{font-size:19px;color:#0E7C86;}');
  });
});

describe('O3g — en-tête blanc dans les 5 rapports, plus de mot « BILAN »', () => {
  it('H1. Plus aucun .header à fond foncé dans biomeca.js ; texte praticien sombre', () => {
    const fonds = SRC.match(/\.header\{background:#[0-9a-fA-F]{3,6}/g) || [];
    expect(fonds).toHaveLength(4);
    for (const f of fonds) expect(f).toBe('.header{background:#fff');
    expect(SRC).not.toMatch(/\.prat-info\{[^}]*color:rgba\(255,255,255/);
    expect(SRC).not.toMatch(/\.prat-name\{[^}]*color:#fff/);
    expect(
      (SRC.match(/\.prat-name\{font-size:12px;font-weight:600;color:#111827;/g) || []).length
    ).toBe(4);
  });
  it('H2. Ostéo : en-tête blanc, texte sombre', () => {
    expect(OSTEO).toMatch(/\.header\{[^}]*background:#fff;color:#111827;/);
    expect(OSTEO).not.toMatch(/\.header\{[^}]*background:#0E7C86/);
  });
  it('H3. Le mot « BILAN » du header sport est retiré (aperçu et impression)', () => {
    // l'en-tête = du conteneur .rp-logo-wrap jusqu'au bloc praticien : aucun texte « BILAN » dedans
    const entete = (src, debut, fin) => {
      const a = src.indexOf(debut);
      expect(a).toBeGreaterThan(-1);
      return src.slice(a, src.indexOf(fin, a));
    };
    const apercu = entete(SRC, '<div class="rp-logo-wrap"', '<div class="rp-prat">');
    const impression = entete(HTML, '<div class="rp-logo-wrap"', 'id="rp-prat-logo"');
    expect(apercu).not.toMatch(/BILAN/i);
    expect(impression).not.toMatch(/BILAN/i);
    expect(HTML).toContain('<div class="rp-hdr">'); // l'en-tête d'impression existe toujours
  });
});

describe('O3g — branchement dans les 5 rapports', () => {
  it('B1. Chaque rapport ajoute le CSS de couleurs, APRÈS son CSS de base', () => {
    expect(SRC).toContain("${_rapportCss(prat, 'posturo')}</style>`;");
    expect(SRC).toContain("' + _rapportCss(prat, 'posturo') + '</style>';");
    expect(SRC).toContain("+ _rapportCss(prat, 'pedicurie')\n    + '</style>';");
    expect(SRC).toContain("+ _rapportCss(prat, 'podopediatrie')\n    + '</style>';");
    expect(OSTEO).toContain("_rapportCss(prat, 'osteo')");
    expect(OSTEO).toContain("'<style>' + OSTEO_RAPPORT_CSS + cssCouleurs + '</style>");
    expect(SRC.indexOf("_rapportCss(prat, 'pedicurie')")).toBeGreaterThan(
      SRC.indexOf("'.footer-brand{font-size:8px;font-weight:700;color:#b7740a;")
    );
  });
  it('B2. Sport : branché dans l’aperçu (#rpt-body) ET dans l’impression (#rpt-print)', () => {
    expect(SRC).toContain("_rapportCssSport(prat, '#rpt-body')");
    expect(SRC).toContain("_stCouleurs.textContent = _rapportCssSport(prat, '#rpt-print');");
  });
});

describe('O3g — fiche praticien', () => {
  const ZONES = {
    sport: ['titres'],
    posturo: ['bande', 'titres'],
    pedicurie: ['bande', 'titres'],
    podopediatrie: ['bande', 'titres'],
    osteo: ['bande', 'titres'],
  };
  it('F1. Un sélecteur + un ↺ par zone ; le sport n’a pas de sélecteur de bande', () => {
    for (const [k, zs] of Object.entries(ZONES)) {
      for (const z of zs) {
        expect(HTML).toContain(`id="pr-bd-${k}-${z}"`);
        expect(HTML).toContain(`id="pr-bd-rz-${k}-${z}"`);
        expect(HTML).toContain(`setRapportCouleur('${k}', '${z}', this.value)`);
        expect(HTML).toContain(`resetRapportCouleur('${k}', '${z}')`);
      }
    }
    expect(HTML).not.toContain('id="pr-bd-sport-bande"');
  });
  it('F2. Création et modification enregistrent couleursRapport ; l’édition la recharge', () => {
    expect(SRC).toContain('couleursRapport:_rapportCouleursPourSauvegarde()');
    expect(SRC).toContain('pr.couleursRapport = _rapportCouleursPourSauvegarde();');
    expect(SRC).toContain('_rapportChargerFormulaire(pr.couleursRapport);');
    expect((SRC.match(/_rapportChargerFormulaire\(null\);/g) || []).length).toBe(2);
  });
  const bac = () =>
    new Function(
      `const RAPPORT_COULEURS_DEFAUTS = ${defauts};
       let _pratCouleursRapport = {};
       const document = { getElementById: () => null };
       ${fonction('_bandeauHexValide')}; ${fonction('_rapportZones')}; ${fonction('_rapportMajChamps')};
       ${fonction('_rapportChargerFormulaire')}; ${fonction('setRapportCouleur')};
       ${fonction('resetRapportCouleur')}; ${fonction('_rapportCouleursPourSauvegarde')};
       return { set: setRapportCouleur, reset: resetRapportCouleur, charger: _rapportChargerFormulaire,
                sauve: _rapportCouleursPourSauvegarde };`
    )();
  it('F3. Choisir valide et normalise ; zone ou bilan inconnu, couleur invalide : ignorés', () => {
    const f = bac();
    f.set('posturo', 'bande', '#AABBCC');
    f.set('posturo', 'titres', 'pas-une-couleur');
    f.set('sport', 'bande', '#112233'); // le sport n'a pas de bande
    f.set('inconnu', 'titres', '#112233');
    expect(f.sauve()).toEqual({ posturo: { bande: '#aabbcc' } });
  });
  it('F4. Rétablir supprime la zone, puis le bilan quand il est vide', () => {
    const f = bac();
    f.set('osteo', 'bande', '#aabbcc');
    f.set('osteo', 'titres', '#001122');
    f.reset('osteo', 'bande');
    expect(f.sauve()).toEqual({ osteo: { titres: '#001122' } });
    f.reset('osteo', 'titres');
    expect(f.sauve()).toEqual({});
  });
  it('F5. Charger un praticien : ne garde que les couleurs valides ; null = tout vide', () => {
    const f = bac();
    f.charger({
      posturo: { bande: '#AA0000', titres: 'rouge' },
      sport: { bande: '#112233', titres: '#00ff00' },
    });
    expect(f.sauve()).toEqual({ posturo: { bande: '#aa0000' }, sport: { titres: '#00ff00' } });
    f.charger(null);
    expect(f.sauve()).toEqual({});
  });
});
