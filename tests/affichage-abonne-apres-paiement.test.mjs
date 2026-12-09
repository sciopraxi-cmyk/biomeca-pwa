// Après paiement d'une formule : plus de bandeau d'essai, nom de formule en clair, plus de « temporaire ».
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../js/biomeca.js', import.meta.url), 'utf8');

function extraire(nom) {
  const d = src.indexOf('function ' + nom + '(');
  let i = src.indexOf('{', d),
    n = 0;
  for (let k = i; k < src.length; k++) {
    if (src[k] === '{') n++;
    if (src[k] === '}' && --n === 0) return src.slice(d, k + 1);
  }
}
const libelle = new Function(
  'MS_PLAN_NAMES',
  extraire('_libelleFormuleAbonne') + '; return _libelleFormuleAbonne;'
)(['Essentiel', 'Sport', 'Duo', 'Duo Sport', 'Intégral']);

describe('libellé de la formule payée', () => {
  it('nom en clair avec engagement', () => {
    expect(libelle('formule_1', 'sans')).toBe('Essentiel (sans engagement)');
    expect(libelle('formule_4', '1_an')).toBe('Duo Sport (engagement 12 mois)');
    expect(libelle('formule_5', null)).toBe('Intégral');
  });
  it('valeur inconnue : renvoyée telle quelle, jamais de nom inventé', () => {
    expect(libelle('formule_9', 'sans')).toBe('formule_9');
    expect(libelle('', 'sans')).toBe('');
  });
});

describe("bandeau et texte d'essai", () => {
  it("le compte à rebours n'est affiché que sans formule payée", () => {
    expect(src).toMatch(/if \(meta\.trial_start && !\(userData && userData\.formule\)\)/);
  });
  it('« Mon compte » vide le texte « Accès complet temporaire » quand une formule existe', () => {
    const d = src.indexOf('_libelleFormuleAbonne(userRecord.formule');
    expect(src.slice(d, d + 300)).toMatch(/descEl\.textContent = ''/);
  });
});
