import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { RACINE } from './helpers/mirror-diff.mjs';

// #272 lot 3 — suivi image par image des pastilles (noyau pur).
// Séquences SYNTHÉTIQUES animées (fond de peau claire 180, flou, bruit) : ce
// fichier ne prouve PAS la performance sur de vraies vidéos (non conservées).
function extraire(src, m) {
  const i = src.indexOf(m);
  const j = src.indexOf('\n}', i);
  if (i < 0 || j < 0) throw new Error('extraction impossible : ' + m);
  return src.slice(i, j + 2);
}
const SRC = readFileSync(join(RACINE, 'js/biomeca.js'), 'utf8');
const { suivre, fenetre, detecter, verrouille } = new Function(
  'let markerSizeFactor = 1;\n' +
    extraire(SRC, 'function _pointVerrouille') +
    '\n' +
    extraire(SRC, 'function _rayonVerrou') +
    '\n' +
    extraire(SRC, 'function _fenetreSuivi') +
    '\n' +
    extraire(SRC, 'function _suivreImage') +
    '\n' +
    extraire(SRC, 'function _detectPastillesCompactes') +
    '\nreturn { suivre: _suivreImage, fenetre: _fenetreSuivi, detecter: _detectPastillesCompactes, verrouille: _pointVerrouille };'
)();

const W = 640,
  H = 360;
function fabrique(g) {
  let s = g >>> 0;
  const rnd = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
  return { rnd, gauss: () => (rnd() + rnd() + rnd() - 1.5) * 2 };
}
function image(pastilles, R, o = {}) {
  const d = new Uint8ClampedArray(W * H * 4);
  const fond = o.fond ?? 180;
  for (let i = 0; i < W * H; i++) {
    d[i * 4] = fond + 15;
    d[i * 4 + 1] = fond + 5;
    d[i * 4 + 2] = fond;
    d[i * 4 + 3] = 255;
  }
  const disque = (cx, cy, diam, pic, flou) => {
    const r = diam / 2,
      rr = Math.ceil(r + flou * 2 + 2);
    for (let y = Math.floor(cy) - rr; y <= Math.ceil(cy) + rr; y++)
      for (let x = Math.floor(cx) - rr; x <= Math.ceil(cx) + rr; x++) {
        if (x < 0 || y < 0 || x >= W || y >= H) continue;
        const a =
          1 /
          (1 + Math.exp((Math.hypot(x + 0.5 - cx, y + 0.5 - cy) - r) / Math.max(0.25, flou * 0.5)));
        const k = (y * W + x) * 4;
        d[k] += (pic - 3 - d[k]) * a;
        d[k + 1] += (pic - d[k + 1]) * a;
        d[k + 2] += (pic + 2 - d[k + 2]) * a;
      }
  };
  pastilles.forEach((p) => disque(p.x, p.y, 8, 252, o.flou ?? 1.2));
  (o.parasites || []).forEach((p) => disque(p.x, p.y, 12, 250, 1));
  for (let i = 0; i < W * H * 4; i++) if (i % 4 !== 3) d[i] += R.gauss() * 5;
  return d;
}

// Points d'un côté (face : cheville en bas) + gabarit à la 1re image.
const mk = (name, side, x, y) => ({
  name,
  side,
  x,
  y,
  vx: 0,
  vy: 0,
  perdu: 0,
  origine: 'pastille',
});
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

// Vérité terrain : 6 pastilles (D à gauche, G à droite), 3 par côté, mouvement
// sinusoïdal lent + dérive ; vitesse en px/s, échantillonnée à `hz`.
function verite(hz, vitesse = 90) {
  const parImage = vitesse / hz;
  return (n) => {
    const dx = n * parImage * 0.6;
    const dy = Math.sin((n * parImage) / 40) * 6;
    return [
      { x: 160 + dx, y: 80 + dy },
      { x: 165 + dx, y: 170 + dy },
      { x: 160 + dx, y: 270 + dy },
      { x: 460 - dx, y: 80 - dy },
      { x: 455 - dx, y: 170 - dy },
      { x: 460 - dx, y: 270 - dy },
    ];
  };
}
const NOMS = [
  ['EIAS', 'D'],
  ['Rotule', 'D'],
  ['Tarse', 'D'],
  ['EIAS', 'G'],
  ['Rotule', 'G'],
  ['Tarse', 'G'],
];
function depart(v0) {
  return NOMS.map(([n, s], i) => mk(n, s, v0[i].x, v0[i].y));
}
// Détection par FENÊTRES (une par point), puis suivi : chaîne réelle du lot 4.
function pasImage(pts, data) {
  const blobs = [];
  pts.forEach((p) => {
    const f = fenetre(p, W, null);
    detecter(data, W, H, { fenetre: { x0: f.x0, y0: f.y0, x1: f.x1, y1: f.y1 } }).forEach((b) => {
      if (!blobs.some((c) => Math.hypot(c.x - b.x, c.y - b.y) < 3)) blobs.push(b);
    });
  });
  return suivre(pts, blobs, W);
}

describe('#272 lot 3 — détecteur avec fenêtre', () => {
  it('ne voit que la pastille dans la fenêtre', () => {
    const R = fabrique(1);
    const data = image(
      [
        { x: 100, y: 100 },
        { x: 400, y: 200 },
      ],
      R
    );
    const dedans = detecter(data, W, H, { fenetre: { x0: 80, y0: 80, x1: 120, y1: 120 } });
    expect(dedans).toHaveLength(1);
    expect(Math.hypot(dedans[0].x - 100, dedans[0].y - 100)).toBeLessThan(1.5);
    expect(detecter(data, W, H, { fenetre: { x0: 250, y0: 20, x1: 300, y1: 60 } })).toHaveLength(0);
    expect(detecter(data, W, H)).toHaveLength(2);
  });
});

describe('#272 lot 3 — séquences animées (images synthétiques)', () => {
  for (const hz of [30, 60, 120]) {
    it(`suit 6 pastilles sur 40 images à ${hz} Hz : 0 échange, ≥ 95 % suivies`, () => {
      const R = fabrique(7 + hz);
      const vt = verite(hz);
      let pts = depart(vt(0));
      let ok = 0,
        total = 0,
        echanges = 0;
      for (let n = 1; n <= 40; n++) {
        const gt = vt(n);
        const r = pasImage(pts, image(gt, R, { flou: 1.2 + (n % 5 === 0 ? 1 : 0) }));
        pts = r.pts;
        pts.forEach((p, i) => {
          total++;
          if (p.origine === 'pastille') {
            if (dist(p, gt[i]) < 2.5) ok++;
            else echanges++;
          }
        });
      }
      expect(echanges).toBe(0);
      expect(ok / total).toBeGreaterThanOrEqual(0.95);
    });
  }

  it("pastille cachée 3 images : points « defaut » sans position inventée, retrouvée à l'image suivante", () => {
    const R = fabrique(11);
    const vt = verite(60);
    let pts = depart(vt(0));
    let retrouves = 0;
    for (let n = 1; n <= 20; n++) {
      let gt = vt(n);
      const cache = n >= 8 && n <= 10;
      const vue = cache ? gt.filter((_, i) => i !== 1) : gt;
      const r = pasImage(pts, image(vue, R));
      const avant = pts[1];
      pts = r.pts;
      retrouves += r.bilan.retrouves;
      if (cache) {
        expect(pts[1].origine).toBe('defaut');
        expect(pts[1].perdu).toBe(n - 7);
        expect(pts[1].x).toBe(avant.x); // position conservée, jamais devinée
        expect(pts[0].origine).toBe('pastille');
      }
      if (n === 11) {
        expect(pts[1].origine).toBe('pastille');
        expect(dist(pts[1], gt[1])).toBeLessThan(2.5);
        expect(pts[1].perdu).toBe(0);
      }
    }
    expect(retrouves).toBe(1);
  });

  it("pastille cachée 1 seule image : retrouvée à l'image suivante", () => {
    const R = fabrique(12);
    const vt = verite(30);
    let pts = depart(vt(0));
    for (let n = 1; n <= 10; n++) {
      const gt = vt(n);
      const vue = n === 5 ? gt.filter((_, i) => i !== 4) : gt;
      pts = pasImage(pts, image(vue, R)).pts;
      if (n === 5) expect(pts[4].origine).toBe('defaut');
      if (n === 6) expect(pts[4].origine).toBe('pastille');
    }
  });
});

describe('#272 lot 3 — règles du noyau (taches fournies)', () => {
  it("la position prédite départage une tache parasite plus proche de l'ancienne position", () => {
    const p = { ...mk('Rotule', 'D', 100, 100), vy: 10 };
    const r = suivre(
      [p],
      [
        { x: 100, y: 110.5 },
        { x: 100, y: 102 },
      ],
      W
    );
    expect(r.pts[0].origine).toBe('pastille');
    expect(r.pts[0].y).toBe(110.5);
  });

  it('deux taches plausibles à distances voisines : refus (ambigu), aucune devinette', () => {
    const p = mk('Rotule', 'D', 100, 100);
    const r = suivre(
      [p],
      [
        { x: 100, y: 110 },
        { x: 100, y: 86 },
      ],
      W
    );
    expect(r.pts[0].origine).toBe('defaut');
    expect(r.pts[0].y).toBe(100);
    expect(r.bilan.refus).toEqual([{ name: 'Rotule', motif: 'ambigu' }]);
  });

  it("une seule tache entre deux points : les deux refusés, pas d'échange d'identité (U0)", () => {
    const a = mk('EIAS', 'D', 100, 100);
    const b = mk('Rotule', 'D', 100, 128);
    const r = suivre([a, b], [{ x: 100, y: 114 }], W);
    expect(r.pts.map((p) => p.origine)).toEqual(['defaut', 'defaut']);
    expect(r.pts[0].y).toBe(100);
    expect(r.pts[1].y).toBe(128);
    expect(r.bilan.perdus).toBe(2);
  });

  it('une tache réclamée par deux points va à celui qui en est nettement plus proche', () => {
    const a = mk('EIAS', 'D', 100, 100);
    const b = mk('Rotule', 'D', 100, 118);
    const r = suivre([a, b], [{ x: 100, y: 104 }], W);
    expect(r.pts[0].origine).toBe('pastille');
    expect(r.pts[0].y).toBe(104);
    expect(r.pts[1].origine).toBe('defaut');
    expect(r.bilan.refus).toEqual([{ name: 'Rotule', motif: 'conflit' }]);
  });

  it('ordre vertical inversé : les deux points en cause sont refusés', () => {
    const a = { ...mk('EIAS', 'D', 100, 100), vy: 16 };
    const b = { ...mk('Rotule', 'D', 100, 112), vy: -8 };
    const r = suivre(
      [a, b],
      [
        { x: 100, y: 104 },
        { x: 100, y: 116 },
      ],
      W
    );
    expect(r.pts.map((p) => p.origine)).toEqual(['defaut', 'defaut']);
    expect(r.bilan.refus.map((e) => e.motif)).toEqual(['ordre', 'ordre']);
  });

  it('point posé à la main : jamais déplacé, sa tache ne va à aucun voisin', () => {
    const main = { ...mk('Rotule', 'D', 100, 130), origine: 'main' };
    const libre = mk('EIAS', 'D', 100, 100);
    const r = suivre(
      [libre, main],
      [
        { x: 101, y: 131 },
        { x: 100, y: 112 },
      ],
      W
    );
    expect(r.pts[1]).toMatchObject({ x: 100, y: 130, origine: 'main' });
    expect(verrouille(r.pts[1])).toBe(true);
    // la tache à (101,131) est sous le point « main » : le point libre ne la prend pas
    expect(r.pts[0].y).toBe(112);
    expect(r.bilan.verrouilles).toBe(1);
    // seule la tache sous le point « main » existe : le libre ne la reçoit pas
    const r2 = suivre([libre, main], [{ x: 101, y: 131 }], W);
    expect(r2.pts[0].origine).toBe('defaut');
    expect(r2.pts[1]).toMatchObject({ x: 100, y: 130, origine: 'main' });
  });

  it('la fenêtre grandit à chaque image perdue (retrouvaille après 3 images) mais reste bornée', () => {
    const perdu = { ...mk('Tarse', 'D', 100, 100), perdu: 2, origine: 'defaut' };
    expect(suivre([perdu], [{ x: 100, y: 138 }], W).pts[0].origine).toBe('pastille');
    const frais = { ...mk('Tarse', 'D', 100, 100) };
    expect(suivre([frais], [{ x: 100, y: 138 }], W).pts[0].origine).toBe('defaut');
    const loin = { ...mk('Tarse', 'D', 100, 100), perdu: 20, origine: 'defaut' };
    expect(suivre([loin], [{ x: 100, y: 300 }], W).pts[0].origine).toBe('defaut');
  });

  it("fenêtre normale étroite : une tache à 50 px n'est pas prise", () => {
    const r = suivre([mk('Tarse', 'D', 100, 100)], [{ x: 150, y: 100 }], W);
    expect(r.pts[0].origine).toBe('defaut');
  });

  it('1re image : un point sans position part du gabarit (fenêtre large) ; sans gabarit, rien', () => {
    const sans = { name: 'TN', side: '', x: null, y: null };
    const prior = () => ({ x: 320, y: 100 });
    const r = suivre([sans], [{ x: 340, y: 110 }], W, { prior });
    expect(r.pts[0]).toMatchObject({ x: 340, y: 110, origine: 'pastille' });
    const r2 = suivre([sans], [{ x: 340, y: 110 }], W);
    expect(r2.pts[0].x).toBeNull();
    expect(r2.pts[0].origine).not.toBe('pastille');
  });

  it('retrouvé après 2 images perdues : vitesse = déplacement / 3, suite du suivi correcte', () => {
    let p = { ...mk('Tarse', 'D', 100, 100), perdu: 2, origine: 'defaut' };
    p = suivre([p], [{ x: 130, y: 100 }], W).pts[0];
    expect(p.vx).toBeCloseTo(10, 5);
    p = suivre(
      [p],
      [
        { x: 140, y: 100 },
        { x: 160, y: 100 },
      ],
      W
    ).pts[0];
    expect(p.x).toBe(140);
  });

  it('vitesse élevée constante (20 px/image) suivie grâce à la prédiction', () => {
    let pts = [mk('EIAS', 'D', 50, 100), mk('Rotule', 'D', 50, 150)];
    pts[0].vx = pts[1].vx = 20;
    for (let n = 1; n <= 15; n++) {
      const blobs = [
        { x: 50 + 20 * n, y: 100 },
        { x: 50 + 20 * n, y: 150 },
      ];
      pts = suivre(pts, blobs, W).pts;
      expect(pts.map((p) => p.origine)).toEqual(['pastille', 'pastille']);
    }
  });

  it('ne modifie ni les points ni les taches reçus', () => {
    const pts = [mk('EIAS', 'D', 100, 100)];
    const blobs = [{ x: 105, y: 100 }];
    const a = JSON.stringify([pts, blobs]);
    suivre(pts, blobs, W);
    expect(JSON.stringify([pts, blobs])).toBe(a);
  });
});
