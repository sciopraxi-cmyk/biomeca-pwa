// ═══════════════════════════════════════════════════════════
// Courrier à un confrère — bilans non ostéo (lot O4d, sport). Parties pures : cases par défaut,
// assemblage de la lettre, aucune exclusion par construction. Le découpage du rapport (DOM)
// est vérifié en navigateur : tests/e2e/courrier-confrere-sport.spec.ts. Données FICTIVES.
// ═══════════════════════════════════════════════════════════
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { RACINE } from './helpers/mirror-diff.mjs';

const lire = (f) => readFileSync(join(RACINE, f), 'utf8');
const SRC_CC = lire('js/courrier-confrere.js');

function monter() {
  const ecritures = { save: 0 };
  const ctx = {
    window: {},
    document: {
      getElementById: () => null,
      querySelectorAll: () => [],
      querySelector: () => null,
      addEventListener() {},
    },
    savePatients() {
      ecritures.save++;
    },
    // fournis par js/bilan-osteo-courrier.js en production
    OSTEO_COURRIER_URGENCES: [
      ['', 'Pas de délai particulier'],
      ['rapide', 'Avis souhaité dans les prochains jours'],
      ['urgent', 'Avis souhaité sans délai'],
    ],
    _ocDest(o) {
      const id = (o && o.dest) || 'medecin';
      if (id === 'medecin') return { medecin: true, prof: '' };
      return { medecin: false, prof: id === 'kine' ? 'Masseur-kinésithérapeute' : '' };
    },
  };
  vm.createContext(ctx);
  vm.runInContext(SRC_CC, ctx);
  return { ctx, ecritures };
}

const SRC = {
  styles: ['#rpt-body .rp-section-title{color:red}'],
  entete: '<div class="rp-hdr">ENTETE-CABINET</div>',
  blocs: [
    { id: 's0', titre: 'Anamnèse', html: '<div>ANAMNESEVISIBLE</div>', defaut: true },
    { id: 's1', titre: 'Photos', html: '<img src="x.png">PHOTOSECRETE', defaut: false },
    { id: 's2', titre: 'Notes du praticien', html: '<div>NOTEPRIVEE</div>', defaut: false },
  ],
};
const CFG = {
  libelle: 'Bilan podologique du sportif',
  consult: 'en consultation de podologie du sport',
  cssId: 'rpt-body',
};
const lettre = (ctx, o, src) => {
  ctx.__s = src || SRC;
  ctx.__o = o || {};
  ctx.__c = CFG;
  return vm.runInContext(
    '_ccLettreHTML(__c, {prenom:"Jean",nom:"Fictif",date:"20/12/2026"}, {nom:"Martin",prenom:"Léa",titre:"Podologue"}, __s, __o)',
    ctx
  );
};

describe('O4d courrier à un confrère (sport, posturo, pédicurie, podopédiatrie)', () => {
  it('cases par défaut : photos, images et notes décochées, le reste coché', () => {
    const { ctx } = monter();
    const def = (t, h) =>
      vm.runInContext('_ccCaseParDefaut(' + JSON.stringify(t) + ',' + JSON.stringify(h) + ')', ctx);
    expect(def('Anamnèse', '<div>texte</div>')).toBe(true);
    expect(def('Bilan dynamique', '<table></table>')).toBe(true);
    expect(def('Notes du praticien', '<div>x</div>')).toBe(false);
    expect(def('Notes libres', '<div>x</div>')).toBe(false);
    expect(def('Mesures', '<div data-notes-praticien="bloc">x</div>')).toBe(false);
    expect(def('Silhouettes morphostatiques', '<div>x</div>')).toBe(false);
    expect(def('Plan', '<div><img src="a.png"></div>')).toBe(false);
    // test chiffré avec ses photos : reste coché
    const texte = 'Angle mesuré 12° à droite, 10° à gauche, dans la norme du test. '.repeat(2);
    expect(def('Verrouillage', '<div>' + texte + '<img src="a.png"></div>')).toBe(true);
  });

  it('par défaut seules les sections cochées par défaut figurent ; tout est cochable', () => {
    const { ctx } = monter();
    const h = lettre(ctx);
    expect(h).toContain('ANAMNESEVISIBLE');
    expect(h).not.toContain('PHOTOSECRETE');
    expect(h).not.toContain('NOTEPRIVEE');
    const tout = lettre(ctx, { ids: ['s0', 's1', 's2'] });
    expect(tout).toContain('PHOTOSECRETE');
    expect(tout).toContain('NOTEPRIVEE');
    const aucune = lettre(ctx, { ids: [] });
    expect(aucune).not.toContain('ANAMNESEVISIBLE');
  });

  it('reprend en-tête, style du rapport, patient, praticien, destinataire et formules', () => {
    const { ctx } = monter();
    const h = lettre(ctx, { medecin: 'Dupont <b>', motifLibre: 'MOTIFLIBRE', urgence: 'rapide' });
    expect(h).toContain('id="rpt-body"');
    expect(h).toContain('ENTETE-CABINET');
    expect(h).toContain('#rpt-body .rp-section-title');
    expect(h).toContain('Courrier au médecin');
    expect(h).toContain('À l’attention du Dr Dupont &lt;b&gt;');
    expect(h).toContain('bilan podologique du sportif de Jean Fictif');
    expect(h).toContain('en consultation de podologie du sport le 20/12/2026');
    expect(h).toContain('MOTIFLIBRE');
    expect(h).toContain('Avis souhaité dans les prochains jours');
    expect(h).toContain('ne constitue pas un diagnostic médical');
    expect(h).toContain('Léa Martin');
    const k = lettre(ctx, { dest: 'kine', medecin: 'Durand' });
    expect(k).toContain('Courrier à un confrère');
    expect(k).toContain('À l’attention Durand, masseur-kinésithérapeute');
    expect(k).not.toContain('du Dr');
  });

  it('en-tête de repli sans rapport : coordonnées du praticien échappées', () => {
    const { ctx } = monter();
    const h = lettre(ctx, {}, { styles: [], entete: '', blocs: [] });
    expect(h).toContain('Martin Léa');
  });

  it('lecture seule : aucune écriture et aucun appel réseau dans le module', () => {
    const { ctx, ecritures } = monter();
    lettre(ctx);
    expect(ecritures.save).toBe(0);
    expect(SRC_CC).not.toMatch(/savePatients\s*\(/);
    expect(SRC_CC).not.toMatch(/fetch\(|_portailRpc|_portailDeposerFichier|localStorage/);
  });

  it('câblage : script chargé, mis en cache hors ligne et connu du lint', () => {
    expect(lire('index.html')).toContain('<script src="js/courrier-confrere.js"></script>');
    expect(lire('service-worker.js')).toContain("'./js/courrier-confrere.js'");
    expect(lire('eslint.config.js')).toContain("'js/courrier-confrere.js'");
    // un bouton par bilan, posé à côté de « Envoyer un mail » (index.html reste inchangé)
    for (const m of ['sport', 'posturo', 'pedicurie', 'podopediatrie']) {
      expect(SRC_CC).toContain(m + ': {');
    }
    expect(SRC_CC).toContain('data-cc-bouton');
    expect(SRC_CC).toContain('"_ccOuvrir(\'" + m + "\')"');
  });
});
