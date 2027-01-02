// Lot 2c — branchements de l'écran des conventions (le comportement de l'écran est testé par tests/e2e/conventions-ecran.spec.ts).
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
const lire = (f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');

describe('lot 2c : branchements', () => {
  const html = lire('index.html');
  it('conventions.js chargé après coordonnees.js et avant biomeca.js', () => {
    const a = html.indexOf('src="js/coordonnees.js"');
    const b = html.indexOf('src="js/conventions.js"');
    const c = html.indexOf('src="js/biomeca.js"');
    expect(a).toBeGreaterThan(0);
    expect(b).toBeGreaterThan(a);
    expect(c).toBeGreaterThan(b);
  });
  it('préchargé hors ligne et cache versionné v411', () => {
    const sw = lire('service-worker.js');
    expect(sw).toContain("'./js/conventions.js'");
    expect(sw).toMatch(/CACHE_VERSION = 'biomeca-v411'/);
  });
  const bio = lire('js/biomeca.js');
  it('l’essai ne démarre qu’après la vérification des conventions (parcours essai)', () => {
    expect(bio).toMatch(/const demarrerEssai = \(\) => tryStartTrial\(\)\.then/);
    expect(bio).toMatch(/Conventions\.verifier\('essai'\)[\s\S]{0,120}if \(ok\) demarrerEssai\(\)/);
  });
  it('paiement : 403 conventions_manquantes => écran abonnement puis UNE seule nouvelle tentative', () => {
    expect(bio).toContain("data.error === 'conventions_manquantes' && !_apresConventions");
    expect(bio).toContain("Conventions.verifier('abonnement')");
    expect(bio).toContain('return subscribePaymentLink(true);');
  });
  it('la déconnexion retire la fenêtre des conventions', () => {
    expect(bio).toContain("document.getElementById('modal-conventions')");
  });
  it('l’écran n’utilise jamais innerHTML (textes affichés en brut)', () => {
    expect(lire('js/conventions.js')).not.toMatch(/innerHTML|insertAdjacentHTML|document\.write/);
  });
  it('aucun texte de convention ni donnée réelle dans le script', () => {
    expect(lire('js/conventions.js')).not.toMatch(/@[a-z0-9-]+\.(fr|com)|\bSIRET\b\s*:/i);
  });
});
