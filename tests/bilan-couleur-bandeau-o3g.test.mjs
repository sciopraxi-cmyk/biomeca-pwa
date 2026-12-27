// ═══════════════════════════════════════════════════════════════════
// O3g — gabarit commun des rapports (style du rapport ostéo) + couleurs réglables
// ═══════════════════════════════════════════════════════════════════
// Les 5 rapports : en-tête blanc (logo + praticien), grand titre coloré « Généré le… », carte
// patient (« bandeau ») teintée, parties numérotées. Le praticien règle, par bilan, deux couleurs :
// pr.couleursRapport[bilan] = { bandeau, titres }.

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { RACINE } from './helpers/mirror-diff.mjs';
import { fonction } from './helpers/extraire-biomeca.mjs';

const SRC = readFileSync(join(RACINE, 'js/biomeca.js'), 'utf8');
const OSTEO = readFileSync(join(RACINE, 'js/bilan-osteo-rapport.js'), 'utf8');
const HTML = readFileSync(join(RACINE, 'index.html'), 'utf8');

const defauts = /const RAPPORT_COULEURS_DEFAUTS = (\{[\s\S]*?\n\});/.exec(SRC)[1];
const FONCTIONS = [
  '_bandeauHexValide',
  '_rapportCouleur',
  '_rapportCouleurs',
  '_bandeauLuminance',
  '_bandeauTexteSur',
  '_rapportTeinte',
  '_rapportCouleursCss',
  '_rapportCss',
  '_rapportGabaritCss',
];
const noyau = new Function(
  `const RAPPORT_COULEURS_DEFAUTS = ${defauts};
   ${FONCTIONS.map((f) => fonction(f)).join(';\n')};
   return { RAPPORT_COULEURS_DEFAUTS, ${FONCTIONS.join(', ')} };`
)();
const prat = (c) => ({ couleursRapport: c });
const BILANS = ['sport', 'posturo', 'pedicurie', 'podopediatrie', 'osteo'];

describe('O3g — couleurs effectives', () => {
  it('C1. Couleurs d’origine de chaque bilan (deux zones chacun)', () => {
    expect(noyau.RAPPORT_COULEURS_DEFAUTS).toEqual({
      sport: { bandeau: '#378ADD', titres: '#378ADD' },
      posturo: { bandeau: '#0e1f38', titres: '#0e1f38' },
      pedicurie: { bandeau: '#b7740a', titres: '#b7740a' },
      podopediatrie: { bandeau: '#9f1239', titres: '#9f1239' },
      osteo: { bandeau: '#0E7C86', titres: '#0E7C86' },
    });
  });
  it('C2. Sans réglage, praticien absent ou vide : couleurs d’origine', () => {
    for (const k of BILANS) {
      const d = noyau.RAPPORT_COULEURS_DEFAUTS[k];
      for (const p of [undefined, null, {}, prat({}), prat({ [k]: {} })]) {
        expect(noyau._rapportCouleurs(p, k)).toEqual({
          bandeau: d.bandeau.toLowerCase(),
          titres: d.titres.toLowerCase(),
        });
      }
    }
  });
  it('C3. Couleur invalide (3 chiffres, nom, injection CSS) : ignorée', () => {
    for (const c of ['#fff', 'red', '#12345', '#gggggg', 'red;}body{display:none', '', 5, null]) {
      expect(noyau._rapportCouleur(prat({ posturo: { titres: c } }), 'posturo', 'titres')).toBe('');
      expect(noyau._rapportCss(prat({ osteo: { bandeau: c } }), 'osteo')).toBe('');
      // une couleur invalide ne change rien : même CSS que sans réglage
      expect(noyau._rapportGabaritCss(prat({ sport: { titres: c } }), 'sport', '#rpt-body')).toBe(
        noyau._rapportGabaritCss({}, 'sport', '#rpt-body')
      );
    }
  });
  it('C4. Une paire par bilan : le choix d’un bilan ne touche pas les autres', () => {
    const p = prat({ pedicurie: { bandeau: '#ffee00', titres: '#a9dfbf' } });
    expect(noyau._rapportCouleurs(p, 'pedicurie')).toEqual({
      bandeau: '#ffee00',
      titres: '#a9dfbf',
    });
    for (const k of ['sport', 'posturo', 'podopediatrie', 'osteo']) {
      expect(noyau._rapportCss(p, k)).toBe('');
    }
  });
  it('C5. Un seul réglage choisi : l’autre garde sa couleur d’origine, normalisée en minuscules', () => {
    const c = noyau._rapportCouleurs(prat({ posturo: { titres: '#AA3300' } }), 'posturo');
    expect(c).toEqual({ bandeau: '#0e1f38', titres: '#aa3300' });
  });
  it('C6. Texte sur la pastille : noir sur fond clair, blanc sur fond foncé', () => {
    expect(noyau._bandeauTexteSur('#ffee00')).toBe('#111111');
    expect(noyau._bandeauTexteSur('#ffffff')).toBe('#111111');
    expect(noyau._bandeauTexteSur('#0e1f38')).toBe('#ffffff');
    expect(noyau._bandeauTexteSur('#000000')).toBe('#ffffff');
    expect(noyau._bandeauTexteSur('#c0392b')).toBe('#ffffff');
    expect(noyau._bandeauTexteSur('#a9dfbf')).toBe('#111111');
  });
  it('C7. Teinte : part=1 rend la couleur, part=0 le blanc ; reproduit le turquoise ostéo', () => {
    expect(noyau._rapportTeinte('#aa3300', 1)).toBe('#aa3300');
    expect(noyau._rapportTeinte('#aa3300', 0)).toBe('#ffffff');
    // valeurs d'origine du rapport ostéo : fond #f1fafa, bordure #d1e7e9, trait #cfe6e8
    const t = (p) => noyau._rapportTeinte('#0e7c86', p);
    const proche = (a, b) =>
      [1, 3, 5].every(
        (i) => Math.abs(parseInt(a.substr(i, 2), 16) - parseInt(b.substr(i, 2), 16)) <= 3
      );
    expect(proche(t(0.06), '#f1fafa')).toBe(true);
    expect(proche(t(0.18), '#d1e7e9')).toBe(true);
    expect(proche(t(0.2), '#cfe6e8')).toBe(true);
  });
});

describe('O3g — surcharge du rapport ostéo', () => {
  it('O1. Rien choisi : aucune règle ajoutée (rapport ostéo inchangé)', () => {
    expect(noyau._rapportCss({}, 'osteo')).toBe('');
    expect(noyau._rapportCss(prat({ osteo: {} }), 'osteo')).toBe('');
  });
  it('O2. Choix : mêmes sélecteurs que le CSS ostéo, titre / carte / pastille / libellé / trait', () => {
    const css = noyau._rapportCss(
      prat({ osteo: { bandeau: '#c0392b', titres: '#ffee00' } }),
      'osteo'
    );
    expect(css).toContain('.titre-rapport h1{color:#ffee00;}');
    expect(css).toMatch(/\.patient-card\{background:#[0-9a-f]{6};border-color:#[0-9a-f]{6};\}/);
    expect(css).toContain('.section-num{background:#ffee00;color:#111111;}');
    expect(css).toContain('.section-label{color:#ffee00;}');
    expect(css).toMatch(/\.section-line\{background:#[0-9a-f]{6};\}/);
    // la teinte du fond et de la bordure suit le bandeau choisi ; celle du trait suit les titres
    expect(css).toContain(
      `.patient-card{background:${noyau._rapportTeinte('#c0392b', 0.06)};border-color:${noyau._rapportTeinte('#c0392b', 0.18)};}`
    );
    expect(css).toContain(`.section-line{background:${noyau._rapportTeinte('#ffee00', 0.2)};}`);
    for (const sel of [
      '.titre-rapport h1',
      '.patient-card',
      '.section-num',
      '.section-label',
      '.section-line',
    ]) {
      expect(OSTEO).toContain(sel);
    }
  });
  it('O4. Rapport ostéo : cabinet unique → ses coordonnées même sans praticien rattaché', () => {
    expect(OSTEO).toContain('praticiens.length === 1 ? praticiens[0] : null');
  });
});

describe('O3g — gabarit des 4 autres rapports', () => {
  const g = (k, p = {}, portee) => noyau._rapportGabaritCss(p, k, portee);
  it('G1. En-tête blanc, grand titre 19 px coloré, plus de bande pleine', () => {
    for (const k of ['posturo', 'pedicurie', 'podopediatrie']) {
      const css = g(k);
      expect(css).toContain('.header{background:#fff;');
      expect(css).toContain('.titre-rapport{display:block;background:none;');
      expect(css).toContain('.titre-rapport h1{font-size:19px;font-weight:700;');
      expect(css).toContain(
        'text-transform:none;color:' + noyau.RAPPORT_COULEURS_DEFAUTS[k].titres.toLowerCase()
      );
    }
    expect(g('sport', {}, '#rpt-body')).toContain('#rpt-body .rp-hdr{background:#fff;');
  });
  it('G2. Carte patient : fond et bordure teintés de la couleur du bandeau', () => {
    const css = g('pedicurie', prat({ pedicurie: { bandeau: '#f5a623' } }));
    const fond = noyau._rapportTeinte('#f5a623', 0.06);
    const bord = noyau._rapportTeinte('#f5a623', 0.18);
    expect(css).toContain(
      `.patient-card{margin:6px 20px 8px;padding:10px 14px;border:1px solid ${bord};background:${fond};border-radius:8px;}`
    );
    expect(css).toContain('.patient-avatar{display:none;}');
  });
  it('G3. Sport : la carte est .rp-pt-info, sans marge latérale (l’aperçu a déjà la sienne)', () => {
    const css = g('sport', prat({ sport: { bandeau: '#ffee00' } }), '#rpt-print');
    expect(css).toContain('#rpt-print .rp-pt-info{margin:6px 0 8px;');
    expect(css).not.toContain('.patient-card');
    expect(css).toContain('#rpt-print{counter-reset:rps;}');
  });
  it('G4. Titres : posturo par classes .section-*, les autres par compteur CSS', () => {
    const p = prat({ posturo: { titres: '#ffee00' } });
    expect(g('posturo', p)).toContain('.section-num{background:#ffee00;color:#111111;');
    expect(g('posturo', p)).toContain('.section-label{font-size:12px;');
    const css = g('podopediatrie', prat({ podopediatrie: { titres: '#2e7d32' } }));
    expect(css).toContain('.rp-body{counter-reset:rps;}');
    expect(css).toContain('.rp-section-title{counter-increment:rps;display:flex !important;');
    expect(css).toContain('color:#2e7d32 !important;');
    expect(css).toContain(
      '.rp-section-title::before{content:counter(rps,decimal-leading-zero);background:#2e7d32;color:#ffffff;'
    );
    expect(css).toContain(".rp-section-title::after{content:'';flex:1;height:1px;");
  });
  it('G5. Sport : titres en ligne (style inline) couverts par sélecteur d’attributs', () => {
    expect(g('sport', {}, '#rpt-body')).toContain(
      '#rpt-body div[style*="text-transform:uppercase"][style*="border-bottom"]'
    );
  });
  it('G6. Plus aucun fond coloré sur le corps ni le pied de page', () => {
    for (const k of ['pedicurie', 'podopediatrie']) {
      const css = g(k);
      expect(css).toContain(
        '.rp-section,.rp-synthese,.rp-synthese-fond{background:none !important;border:0 !important;'
      );
      expect(css).toContain('.footer{background:#fff;border-top:1px solid #d1d5db;}');
    }
  });
  it('G7. Les 4 rapports ajoutent le gabarit EN DERNIER dans leur <style>', () => {
    expect(SRC).toContain("${_rapportGabaritCss(prat, 'posturo')}</style>`;");
    expect(SRC).toContain("' + _rapportGabaritCss(prat, 'posturo') + '</style>';");
    expect(SRC).toContain("+ _rapportGabaritCss(prat, 'pedicurie')\n    + '</style>';");
    expect(SRC).toContain("+ _rapportGabaritCss(prat, 'podopediatrie')\n    + '</style>';");
    expect(SRC).toContain("<style>${_rapportGabaritCss(prat, 'sport', '#rpt-body')}</style>");
    expect(SRC).toContain("_rapportGabaritCss(prat, 'sport', '#rpt-print')");
    expect(OSTEO).toContain("_rapportCss(prat, 'osteo')");
  });
});

describe('O3g — mêmes valeurs que le rapport ostéo (une seule référence de style)', () => {
  // Le style de référence est celui du rapport ostéo : si on le retouche, le gabarit des autres doit suivre.
  const sans = (s) => s.replace(/\s+/g, '');
  const css = sans(noyau._rapportGabaritCss({}, 'posturo'));
  const ref = sans(
    OSTEO.slice(OSTEO.indexOf('const OSTEO_RAPPORT_CSS'), OSTEO.indexOf('function _orDate'))
  );
  it('R1. Titre du rapport : taille 19 px, sous-titre 10 px gris', () => {
    expect(ref).toContain('.titre-rapporth1{font-size:19px;');
    expect(css).toContain('.titre-rapporth1{font-size:19px;');
    expect(ref).toContain('.titre-rapport.sub{font-size:10px;color:#6b7280;margin-top:2px;}');
    expect(css).toContain(
      '.titre-rapport.sub{font-size:10px;font-weight:400;letter-spacing:0;color:#6b7280;margin-top:2px;}'
    );
  });
  it('R2. Carte patient : marge 6/20/8, remplissage 10/14, bord arrondi 8 px', () => {
    expect(ref).toContain('.patient-card{margin:6px20px8px;padding:10px14px;');
    expect(ref).toContain('border-radius:8px;');
    expect(css).toContain('.patient-card{margin:6px20px8px;padding:10px14px;');
    expect(css).toContain('border-radius:8px;');
    expect(ref).toContain('.patient-name{font-size:14px;font-weight:700;}');
    expect(css).toContain('.patient-name{font-size:14px;font-weight:700;');
  });
  it('R3. Parties : pastille ronde 20 px, libellé 12 px gras, trait 1 px', () => {
    expect(ref).toContain('border-radius:50%;width:20px;height:20px;');
    expect(css).toContain('border-radius:50%;width:20px;height:20px;');
    expect(ref).toContain('.section-label{font-weight:700;font-size:12px;');
    expect(css).toContain('.section-label{font-size:12px;font-weight:700;');
    expect(ref).toContain('.section-line{flex:1;height:1px;');
    expect(css).toContain('.section-line{flex:1;height:1px;');
  });
  it('R4. En-tête : bordure fine #e5e7eb dans les deux', () => {
    expect(ref).toContain('border-bottom:1pxsolid#e5e7eb;');
    expect(css).toContain('border-bottom:1pxsolid#e5e7eb;');
  });
});

describe('O3g — en-tête blanc dans les 5 rapports, plus de mot « BILAN »', () => {
  it('H1. Plus aucun .header à fond foncé dans biomeca.js ; texte praticien sombre', () => {
    const fonds = SRC.match(/\.header\{background:#[0-9a-fA-F]{3,6}/g) || [];
    expect(fonds).toHaveLength(4);
    for (const f of fonds) expect(f).toBe('.header{background:#fff');
    expect(SRC).not.toMatch(/\.prat-info\{[^}]*color:rgba\(255,255,255/);
    expect(SRC).not.toMatch(/\.prat-name\{[^}]*color:#fff/);
  });
  it('H2. Ostéo : en-tête blanc, texte sombre', () => {
    expect(OSTEO).toMatch(/\.header\{[^}]*background:#fff;color:#111827;/);
  });
  it('H3. Le mot « BILAN » du header sport est retiré (aperçu et impression)', () => {
    const entete = (src, debut, fin) => {
      const a = src.indexOf(debut);
      expect(a).toBeGreaterThan(-1);
      return src.slice(a, src.indexOf(fin, a));
    };
    expect(entete(SRC, '<div class="rp-logo-wrap"', '<div class="rp-prat">')).not.toMatch(/BILAN/i);
    expect(entete(HTML, '<div class="rp-logo-wrap"', 'id="rp-prat-logo"')).not.toMatch(/BILAN/i);
  });
});

describe('O3g — titre du rapport sport', () => {
  it('T1. « Bilan podologique du sportif » + « Généré le » dans l’aperçu et l’impression', () => {
    expect(SRC).toContain(
      '<h1>Bilan podologique du sportif</h1><div class="sub">Généré le ${new Date().toLocaleDateString(\'fr-FR\')}</div>'
    );
    expect(HTML).toContain(
      '<h1>Bilan podologique du sportif</h1><div class="sub" id="rp-gen-date">'
    );
    expect(SRC).toContain("document.getElementById('rp-gen-date')");
    expect(SRC).toContain(
      "if (_gen) _gen.textContent = 'Généré le ' + new Date().toLocaleDateString('fr-FR');"
    );
  });
  it('T2. Le titre est placé avant la carte patient', () => {
    const a = SRC.indexOf('<h1>Bilan podologique du sportif</h1>');
    expect(a).toBeGreaterThan(0);
    expect(SRC.indexOf('<div class="rp-pt-info">${patientHTML}</div>')).toBeGreaterThan(a);
    const b = HTML.indexOf('<h1>Bilan podologique du sportif</h1>');
    expect(HTML.indexOf('id="rp-pt-info-block"')).toBeGreaterThan(b);
  });
});

describe('O3g — plus de fonds de couleur sur le corps (pédicurie, podopédiatrie)', () => {
  it('F0. La synthèse pédicurie reçoit une classe neutralisable dans le rapport', () => {
    expect(SRC).toContain('<div class="rp-synthese-fond" style="background:rgba(217,119,6,0.04);');
    expect(SRC).toContain(
      '<div class="rp-section-title" style="font-size:12px;font-weight:700;text-transform:uppercase'
    );
  });
  it('F1. Titres « Notes du praticien » : classe commune (suit couleur et numérotation)', () => {
    expect(
      (SRC.match(/<div class="rp-section-title">Notes du praticien<\/div>/g) || []).length
    ).toBe(3);
  });
  it('F2. Libellé des parties du rapport posturo : le « N. » du titre est retiré (la pastille numérote)', () => {
    expect(SRC).toContain("String(s.titre).replace(/^\\d+\\.\\s*/,'')");
  });
});

describe('O3g — fiche praticien', () => {
  const ZONES = ['bandeau', 'titres'];
  it('P1. Deux sélecteurs + deux ↺ par bilan, y compris le sport', () => {
    for (const k of BILANS) {
      for (const z of ZONES) {
        expect(HTML).toContain(`id="pr-bd-${k}-${z}"`);
        expect(HTML).toContain(`id="pr-bd-rz-${k}-${z}"`);
        expect(HTML).toContain(`setRapportCouleur('${k}', '${z}', this.value)`);
        expect(HTML).toContain(`resetRapportCouleur('${k}', '${z}')`);
      }
    }
    expect(HTML).not.toContain('-bande"');
  });
  it('P2. Création et modification enregistrent couleursRapport ; l’édition la recharge', () => {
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
       ${['_bandeauHexValide', '_rapportZones', '_rapportMajChamps', '_rapportChargerFormulaire', 'setRapportCouleur', 'resetRapportCouleur', '_rapportCouleursPourSauvegarde'].map((f) => fonction(f)).join(';\n')};
       return { set: setRapportCouleur, reset: resetRapportCouleur, charger: _rapportChargerFormulaire,
                sauve: _rapportCouleursPourSauvegarde };`
    )();
  it('P3. Choisir valide et normalise ; zone ou bilan inconnu, couleur invalide : ignorés', () => {
    const f = bac();
    f.set('posturo', 'bandeau', '#AABBCC');
    f.set('posturo', 'titres', 'pas-une-couleur');
    f.set('posturo', 'bande', '#112233'); // ancienne zone supprimée
    f.set('inconnu', 'titres', '#112233');
    expect(f.sauve()).toEqual({ posturo: { bandeau: '#aabbcc' } });
  });
  it('P4. Rétablir supprime la zone, puis le bilan quand il est vide', () => {
    const f = bac();
    f.set('osteo', 'bandeau', '#aabbcc');
    f.set('osteo', 'titres', '#001122');
    f.reset('osteo', 'bandeau');
    expect(f.sauve()).toEqual({ osteo: { titres: '#001122' } });
    f.reset('osteo', 'titres');
    expect(f.sauve()).toEqual({});
  });
  it('P5. Charger un praticien : ne garde que les couleurs valides ; null = tout vide', () => {
    const f = bac();
    f.charger({
      posturo: { bandeau: '#AA0000', titres: 'rouge' },
      sport: { bandeau: '#112233', titres: '#00ff00' },
      osteo: { bande: '#123456' },
    });
    expect(f.sauve()).toEqual({
      posturo: { bandeau: '#aa0000' },
      sport: { bandeau: '#112233', titres: '#00ff00' },
    });
    f.charger(null);
    expect(f.sauve()).toEqual({});
  });
});
