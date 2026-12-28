// « ✉️ Envoyer un mail » : objet neutre (jamais « bilan », hors HDS), message jamais prérempli,
// avertissement permanent, bouton dans les 5 rapports.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fonction } from './helpers/extraire-biomeca.mjs';

const html = readFileSync('index.html', 'utf8');
const src = fonction('envoyerRapportMail');
const mk = (extra = {}) =>
  new Function(
    'currentPatient',
    'praticiens',
    `${fonction('_mailSignaturePraticien')}\n${fonction('_mailObjetParDefaut')}\n${fonction('_mailUrl')}\nreturn { _mailObjetParDefaut, _mailUrl };`
  )({ pratId: 1, ...extra }, [
    { id: 1, prenom: 'Ana', nom: 'Test', cabinet: 'Cabinet Fictif', tel: '0100000000' },
  ]);

describe('Envoyer un mail', () => {
  it('M1. objet par défaut neutre, sans « bilan » ni « rapport »', () => {
    const o = mk()._mailObjetParDefaut();
    expect(o).toBe('Message de Cabinet Fictif');
    expect(o).not.toMatch(/bilan|rapport/i);
  });
  it('M2. le message n’est jamais prérempli (champ vide + aide)', () => {
    expect(src).toContain('<textarea id="mail-message"');
    expect(src).not.toMatch(/Veuillez trouver ci-joint/);
    expect(src).not.toMatch(/mail-message[^>]*>[^<]+<\/textarea>/);
  });
  it('M3. avertissement HDS toujours présent dans la fenêtre', () => {
    expect(src).toMatch(/n’est pas couvert par l’hébergement de santé \(HDS\)/);
  });
  it('M4. pièce jointe : décochée par défaut, signature cochée', () => {
    expect(src).toContain('<input type="checkbox" id="mail-pj">');
    expect(src).toMatch(/id="mail-sig" checked/);
  });
  it('M5. l’URL mailto reprend destinataire, objet, message, signature', () => {
    const u = mk()._mailUrl('a@b.invalid', 'Sujet', 'Bonjour', true, false);
    expect(u.startsWith('mailto:a%40b.invalid?subject=Sujet&body=')).toBe(true);
    const corps = decodeURIComponent(u.split('&body=')[1]);
    expect(corps).toBe('Bonjour\n\nAna Test\nCabinet Fictif\nTél : 0100000000');
    expect(
      decodeURIComponent(mk()._mailUrl('a@b.invalid', 's', '', false, true).split('&body=')[1])
    ).toBe('(Pièce jointe à ajouter depuis votre ordinateur.)');
  });
  it('M6. un bouton « Envoyer un mail » dans chacun des 5 rapports, plus aucun « par mail »', () => {
    expect((html.match(/envoyerRapportMail\(\)/g) || []).length).toBe(6); // pédicurie en a deux (haut + bas)
    expect(html).not.toContain('Envoyer par mail');
    const osteo = html.slice(html.indexOf('id="pg-rapport-osteo"'));
    expect(osteo.slice(0, 3000)).toContain('envoyerRapportMail()');
  });
});
