// ═══════════════════════════════════════════════════════════
// « Publier au patient » (O7) : câblage et garde-fous de js/publier-patient.js. Le comportement
// (fenêtre, cases, aperçu, document publié) est vérifié en navigateur : tests/e2e/publier-patient.spec.ts.
// Données FICTIVES.
// ═══════════════════════════════════════════════════════════
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { RACINE } from './helpers/mirror-diff.mjs';

const lire = (f) => readFileSync(join(RACINE, f), 'utf8');
const PUB = lire('js/publier-patient.js');
const BM = lire('js/biomeca.js');

const corps = (src, debut, fin) => src.slice(src.indexOf(debut), src.indexOf(fin));

describe('O7 publier au patient', () => {
  it('câblage : script chargé, mis en cache hors ligne et connu du lint', () => {
    expect(lire('index.html')).toContain('<script src="js/publier-patient.js"></script>');
    expect(lire('service-worker.js')).toContain("'./js/publier-patient.js'");
    expect(lire('eslint.config.js')).toContain("'js/publier-patient.js'");
  });

  it('le bouton « Publier au patient » du rapport ouvre la fenêtre de choix (plus de publication directe)', () => {
    const f = corps(BM, 'async function portailPublierRapport', '// ── Aperçu praticien');
    expect(f).toContain('_pubOuvrir(module, p, label)');
    expect(f).not.toContain('_portailDeposerFichier');
    expect(f).not.toContain('documents_partager_rapport');
    expect(f).not.toMatch(/confirm\(/);
  });

  it('les 5 bilans sont couverts : rapport ostéo lisible, libellé du document, un mode de découpage par bilan', () => {
    for (const m of ['sport', 'posturo', 'pedicurie', 'podopediatrie', 'osteo']) {
      expect(PUB).toMatch(new RegExp(m + ': \\{'));
    }
    expect(BM).toContain("osteo: 'Bilan ostéopathique'");
    expect(corps(BM, 'async function _portailHtmlRapportBrut', '// ── « Publié le')).toContain(
      "module === 'osteo'"
    );
  });

  it('la règle « tout est cochable » : l’aperçu et le document publié passent par la même fonction', () => {
    expect(PUB.match(/_pubConstruire\(/g).length).toBeGreaterThanOrEqual(4);
    const publier = corps(PUB, 'async function _pubPublier', '// ── Courrier à un confrère');
    expect(publier).toContain('_pubConstruire(ctx.brut, ctx.cfg, sel, ctx.notes');
    // les notes ne sont plus retirées d'office de ce qui est publié : c'est la case qui décide
    expect(publier).not.toContain('_portailRetirerNotes');
  });

  it('avertissement : le patient lira sans explication ; présent dans la fenêtre et dans la confirmation du courrier', () => {
    expect(PUB).toContain('sans explication de votre part');
    expect(PUB).toContain('data-pub-avertissement');
    expect(corps(PUB, 'async function _ccPublier', '// Rapport ostéo : bouton')).toContain(
      'PUB_AVERTISSEMENT'
    );
  });

  it('rien n’est écrit avant « Publier » : dépôt, partage et sauvegarde seulement dans les 2 fonctions de publication', () => {
    const avant = corps(PUB, 'async function _pubOuvrir', 'async function _pubPublier');
    for (const mot of [
      '_portailDeposerFichier',
      '_portailRpc',
      'savePatients',
      'documents_partager',
    ]) {
      expect(avant).not.toContain(mot);
    }
    // sauvegarde de l'état « publié » seulement après le partage réussi
    const pub = corps(PUB, 'async function _pubPublier', '// ── Courrier à un confrère');
    expect(pub.indexOf('savePatients')).toBeGreaterThan(pub.indexOf('documents_partager_rapport'));
    const cc = corps(PUB, 'async function _ccPublier', '// Rapport ostéo : bouton');
    expect(cc.indexOf('savePatients')).toBeGreaterThan(cc.indexOf('documents_partager_rapport'));
  });

  it('chaque publication ajoute une ligne (nouvelle source_ref) : l’historique de ce que le patient a pu voir est gardé', () => {
    expect(PUB.match(/p_source_ref: crypto\.randomUUID\(\)/g)).toHaveLength(2);
  });

  it('aperçu en iframe bac à sable sans script', () => {
    expect(PUB).toContain('sandbox="allow-same-origin"');
    expect(PUB).not.toMatch(/allow-scripts/);
  });
});
