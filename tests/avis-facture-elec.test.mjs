// Avis « facturation électronique » : bandeau toujours affiché + « i » avec dates officielles et lien.
import { describe, it, expect } from 'vitest';
import { fonction, SRC_BIOMECA } from './helpers/extraire-biomeca.mjs';

const h = new Function(
  `const _URL_PLATEFORMES_AGREEES = 'https://www.impots.gouv.fr/je-consulte-la-liste-des-plateformes-agreees';\n${fonction('_htmlAvisFactureElec')}\nreturn _htmlAvisFactureElec();`
)();

describe('Avis facturation électronique', () => {
  it('A1. texte adouci (« selon votre situation »), logiciel agréé ou expert-comptable', () => {
    expect(h).toContain('n’est pas un logiciel de facturation agréé');
    expect(h).toContain('(selon votre situation)');
    expect(h).toContain('logiciel comptable agréé');
    expect(h).toContain('expert-comptable');
    expect(h).not.toMatch(/vous devez souscrire/);
  });
  it('A2. « i » : dates officielles, PDF ≠ facture électronique, base légale', () => {
    expect(h).toContain('ⓘ');
    expect(h).toContain('1er septembre 2026');
    expect(h).toContain('1er septembre 2027');
    expect(h).toContain('PDF envoyé par mail');
    expect(h).toContain('289 bis');
  });
  it('A3. lien impots.gouv.fr dans un nouvel onglet, sans fuite du référent', () => {
    expect(h).toMatch(
      /href="https:\/\/www\.impots\.gouv\.fr\/[^"]+" target="_blank" rel="noopener noreferrer"/
    );
  });
  it('A4. branché sur la page Comptabilité, la liste des documents et l’éditeur de facture', () => {
    expect(fonction('renderComptabilitePage')).toMatch(
      /_htmlAvisFactureElec\(\) \+ _comptaHtmlPage\(\)/
    );
    const doc = fonction('renderDocumentsPage');
    expect(doc).toMatch(/_docEdition\.type === 'facture' \? _htmlAvisFactureElec\(\)/);
    expect(doc).toMatch(/el\.innerHTML = _htmlAvisFactureElec\(\) \+ \(creation/);
    expect(SRC_BIOMECA.match(/_htmlAvisFactureElec\(\)/g).length).toBeGreaterThanOrEqual(5);
  });
});
