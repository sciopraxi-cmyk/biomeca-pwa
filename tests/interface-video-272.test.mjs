import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { RACINE } from './helpers/mirror-diff.mjs';

// #272 — nettoyage de l'interface vidéo : Taille/Opacité/Contraste dans un menu
// « Affichage » replié, durée « Direct » pour un flux caméra, barre de
// défilement cachée en direct.
const HTML = readFileSync(join(RACINE, 'index.html'), 'utf8');
const SRC = readFileSync(join(RACINE, 'js/biomeca.js'), 'utf8');
function extraire(src, m) {
  const i = src.indexOf(m);
  const j = src.indexOf('\n}', i);
  if (i < 0 || j < 0) throw new Error('extraction impossible : ' + m);
  return src.slice(i, j + 2);
}
const { texte, maj } = new Function(
  extraire(SRC, 'function _texteTemps') +
    '\n' +
    extraire(SRC, 'function _majTempsVideo') +
    '\nreturn { texte: _texteTemps, maj: _majTempsVideo };'
)();
const bloc = (HTML.match(/<details id="vid-affichage"[\s\S]*?<\/details>/) || [''])[0];
const modeVideo = HTML.slice(HTML.indexOf('id="mode-video"'));

describe('#272 interface vidéo', () => {
  it('Taille, Opacité et Contraste sont dans le menu Affichage, replié par défaut', () => {
    expect(bloc).not.toBe('');
    expect(bloc).not.toMatch(/<details[^>]*\sopen/);
    for (const id of [
      'marker-size-sl-vid',
      'marker-opacity-sl-vid',
      'cap-contrast-sl-vid',
      'cap-contrast-lbl-vid',
    ])
      expect(bloc).toContain(`id="${id}"`);
  });
  it('le zoom reste visible hors du menu, avec ses 4 curseurs/réglages vidéo présents une seule fois', () => {
    expect(bloc).not.toContain('cap-zoom-sl-vid');
    for (const id of [
      'cap-zoom-sl-vid',
      'marker-size-sl-vid',
      'marker-opacity-sl-vid',
      'cap-contrast-sl-vid',
    ])
      expect(modeVideo.split(`id="${id}"`).length - 1).toBe(1);
  });
  it('« Captures » remplace « Frames »', () => {
    expect(modeVideo).toContain('Captures (<span id="frame-count">');
    expect(modeVideo).not.toContain('Frames (<span id="frame-count"');
  });
  it('flux caméra : « Direct », jamais « Infinity »', () => {
    expect(texte(18.64, Infinity)).toBe('Direct');
    expect(texte(18.64, Infinity)).not.toMatch(/Infinity/);
  });
  it('vidéo enregistrée et métadonnées absentes : texte chiffré', () => {
    expect(texte(1.5, 42)).toBe('1.50/42.00s');
    expect(texte(0, NaN)).toBe('0.00/0.00s');
  });
  it('la barre de défilement est cachée en direct, visible et positionnée pour une vidéo', () => {
    const tl = { style: { display: '' }, value: 0 };
    const td = { textContent: '' };
    globalThis.document = { getElementById: (id) => (id === 'timeline' ? tl : td) };
    maj({ currentTime: 3, duration: Infinity });
    expect(tl.style.display).toBe('none');
    expect(td.textContent).toBe('Direct');
    maj({ currentTime: 5, duration: 10 });
    expect(tl.style.display).toBe('');
    expect(tl.value).toBe(500);
    delete globalThis.document;
  });
});
