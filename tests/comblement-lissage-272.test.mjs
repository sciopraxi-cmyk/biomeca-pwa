import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { RACINE } from './helpers/mirror-diff.mjs';

// #272 v353 — comblement des trous courts (affichage) + vitesse lissée.
// Fonctions extraites de js/biomeca.js ; comportement réel de l'écran non prouvé ici.
function extraire(src, m) {
  const i = src.indexOf(m);
  const j = src.indexOf('\n}', i);
  if (i < 0 || j < 0) throw new Error('extraction impossible : ' + m);
  return src.slice(i, j + 2);
}
const SRC = readFileSync(join(RACINE, 'js/biomeca.js'), 'utf8');
const { combler, appliquer, suivre } = new Function(
  'let markerSizeFactor = 1;\n' +
    ['function _pointVerrouille', 'function _rayonVerrou', 'function _fenetreSuivi', 'function _suivreImage', 'function _rayonPlausible', 'function _comblerTrou', 'function _appliquerTrace']
      .map((n) => extraire(SRC, n))
      .join('\n') +
    '\nreturn { combler: _comblerTrou, appliquer: _appliquerTrace, suivre: _suivreImage };'
)();

// frame d'un point : [x, y, perdu, origine]
const S = (x, y) => [x, y, 0, 'pastille']; // suivi
const P = (x, y, n) => [x, y, n, 'defaut']; // perdu depuis n images (position gelée)
const traj = (...pts) => pts.map((p) => [p]);

describe('_comblerTrou', () => {
  it('trou de 3 images entre deux positions suivies : interpolation linéaire', () => {
    const f = traj(S(100, 10), P(100, 10, 1), P(100, 10, 2), P(100, 10, 3), S(140, 50));
    expect(combler(f, 1, 0, 3)).toEqual({ x: 110, y: 20 });
    expect(combler(f, 2, 0, 3)).toEqual({ x: 120, y: 30 });
    expect(combler(f, 3, 0, 3)).toEqual({ x: 130, y: 40 });
  });
  it('trou de 4 images : pas de comblement', () => {
    const f = traj(S(0, 0), P(0, 0, 1), P(0, 0, 2), P(0, 0, 3), P(0, 0, 4), S(50, 0));
    for (let i = 1; i <= 4; i++) expect(combler(f, i, 0, 3)).toBeNull();
  });
  it('trou d\'une image', () => {
    const f = traj(S(10, 0), P(10, 0, 1), S(30, 0));
    expect(combler(f, 1, 0, 3)).toEqual({ x: 20, y: 0 });
  });
  it('image suivie : rien', () => {
    expect(combler(traj(S(1, 1), S(2, 2), S(3, 3)), 1, 0, 3)).toBeNull();
  });
  it('trou en fin de clip (pas de retrouvaille) : rien', () => {
    expect(combler(traj(S(1, 1), P(1, 1, 1), P(1, 1, 2)), 1, 0, 3)).toBeNull();
  });
  it('trou en début de clip : rien', () => {
    expect(combler(traj(P(1, 1, 1), P(1, 1, 2), S(5, 5)), 0, 0, 3)).toBeNull();
  });
  it('image non suivie (null) dans le trou : rien', () => {
    const f = [[S(0, 0)], [P(0, 0, 1)], null, [S(30, 0)]];
    expect(combler(f, 1, 0, 3)).toBeNull();
  });
  it('point jamais trouvé (x null) : rien', () => {
    const f = traj(S(0, 0), [null, null, 2, null], S(9, 9));
    expect(combler(f, 1, 0, 3)).toBeNull();
  });
  it('chaque point a son propre trou (indice k)', () => {
    const f = [
      [S(0, 0), S(500, 0)],
      [P(0, 0, 1), S(510, 0)],
      [S(20, 0), S(520, 0)],
    ];
    expect(combler(f, 1, 0, 3)).toEqual({ x: 10, y: 0 });
    expect(combler(f, 1, 1, 3)).toBeNull();
  });
});

describe('_appliquerTrace avec comblement', () => {
  const trace = { hz: 30, frames: traj(S(100, 10), P(100, 10, 1), P(100, 10, 2), S(130, 40)) };
  it('position interpolée, mais perdu et origine « defaut » conservés (valeur exclue)', () => {
    const m = [{ name: 'a', side: 'D', x: 0, y: 0 }];
    appliquer(trace, 1 / 30, m);
    expect(m[0].x).toBeCloseTo(110, 6);
    expect(m[0].y).toBeCloseTo(20, 6);
    expect(m[0].perdu).toBe(1);
    expect(m[0].origine).toBe('defaut');
  });
  it('point verrouillé (main) : jamais déplacé', () => {
    const m = [{ name: 'a', side: 'D', x: 7, y: 7, origine: 'main' }];
    appliquer(trace, 1 / 30, m);
    expect([m[0].x, m[0].y]).toEqual([7, 7]);
  });
  it('la trace elle-même n\'est pas modifiée', () => {
    const avant = JSON.stringify(trace.frames);
    appliquer(trace, 2 / 30, [{ name: 'a', side: 'D', x: 0, y: 0 }]);
    expect(JSON.stringify(trace.frames)).toBe(avant);
  });
});

describe('vitesse lissée de _suivreImage', () => {
  const W = 640;
  const pt = (o = {}) => ({ name: 'a', side: 'D', x: 100, y: 100, vx: 10, vy: 0, perdu: 0, origine: 'pastille', ...o });
  const blob = (x, y) => ({ x, y, size: 40 });
  it('image régulière : vitesse = 0,6 × pas mesuré + 0,4 × ancienne', () => {
    const r = suivre([pt()], [blob(120, 100)], W, {});
    expect(r.pts[0].vx).toBeCloseTo(0.6 * 20 + 0.4 * 10, 6);
  });
  it('lissage = 1 : comportement antérieur (pas mesuré seul)', () => {
    expect(suivre([pt()], [blob(120, 100)], W, { lissage: 1 }).pts[0].vx).toBeCloseTo(20, 6);
  });
  it('retrouvé après un trou : vitesse sur (perdu+1) images, sans lissage', () => {
    const r = suivre([pt({ perdu: 2, origine: 'defaut', vx: 15 })], [blob(130, 100)], W, {});
    expect(r.pts[0].vx).toBeCloseTo(10, 6);
  });
  it('vitesse inconnue (1re image) : pas de lissage avec une valeur absente', () => {
    const r = suivre([pt({ vx: undefined, vy: undefined })], [blob(110, 100)], W, {});
    expect(r.pts[0].vx).toBeCloseTo(10, 6);
  });
  it('vy lissée aussi', () => {
    const r = suivre([pt({ vy: 0 })], [blob(110, 120)], W, {});
    expect(r.pts[0].vy).toBeCloseTo(0.6 * 20, 6);
  });
});

describe('garde de plausibilité après une perte (_rayonPlausible via _suivreImage)', () => {
  const W = 1280;
  // point perdu depuis 1 image, vitesse 13 px/image : prédit en x = 100 + 13×2 = 126
  const pt = (o = {}) => ({ name: 'a', side: 'D', x: 100, y: 100, vx: 13, vy: 0, perdu: 1, origine: 'defaut', ...o });
  const blob = (x, y) => ({ x, y, size: 40 });
  // rayon plausible = 20 + 0,5 × 13 × 2 = 33
  it('reflet fixe à 45 px de la position prédite : refusé (le point reste perdu)', () => {
    const r = suivre([pt()], [blob(126 - 45, 100)], W, {});
    expect(r.pts[0].perdu).toBe(2);
    expect(r.pts[0].x).toBe(100);
  });
  it('vraie pastille à 20 px de la position prédite : retrouvée', () => {
    const r = suivre([pt()], [blob(126 + 20, 100)], W, {});
    expect(r.pts[0].perdu).toBe(0);
    expect(r.pts[0].x).toBe(146);
  });
  it('limite : 32 px accepté, 36 px refusé', () => {
    expect(suivre([pt()], [blob(126 + 32, 100)], W, {}).pts[0].perdu).toBe(0);
    expect(suivre([pt()], [blob(126 + 36, 100)], W, {}).pts[0].perdu).toBe(2);
  });
  it('le rayon grandit avec les images perdues (perdu 3 : 20 + 0,5×13×4 = 46)', () => {
    const p = pt({ perdu: 3 }); // prédit 100 + 13×4 = 152
    expect(suivre([p], [blob(152 + 40, 100)], W, {}).pts[0].perdu).toBe(0);
    expect(suivre([p], [blob(152 + 52, 100)], W, {}).pts[0].perdu).toBe(4);
  });
  it('point NON perdu : fenêtre normale inchangée (taches à 36 px acceptées)', () => {
    const r = suivre([pt({ perdu: 0, origine: 'pastille' })], [blob(113 + 36, 100)], W, {});
    expect(r.pts[0].perdu).toBe(0);
  });
  it('vitesse inférieure à 1 px/image : fenêtre normale (point presque immobile qui repart)', () => {
    const r = suivre([pt({ vx: 0.5 })], [blob(100 + 38, 100)], W, {});
    expect(r.pts[0].perdu).toBe(0);
  });
  it('vitesse de 1,5 px/image (juste au-dessus du seuil) : la garde s\'applique', () => {
    const p = pt({ vx: 1.5 }); // prédit 103 ; rayon = 20 + 0,5×1,5×2 = 21,5
    expect(suivre([p], [blob(103 + 30, 100)], W, {}).pts[0].perdu).toBe(2);
    expect(suivre([p], [blob(103 + 15, 100)], W, {}).pts[0].perdu).toBe(0);
  });
  it('vitesse en y comptée (norme)', () => {
    const p = pt({ vx: 0, vy: 13 }); // prédit y = 126
    expect(suivre([p], [blob(100, 126 - 45)], W, {}).pts[0].perdu).toBe(2);
    expect(suivre([p], [blob(100, 126 + 20)], W, {}).pts[0].perdu).toBe(0);
  });
});
