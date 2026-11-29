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
    extraire(SRC, 'function _rayonPlausible') +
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

// ─── #272 côtés et ordre (retour réel du 28/11 : capteurs « partout ») ───
describe('#272 côtés et ordre — un capteur reste de son côté et à sa place dans l’ordre', () => {
  const cote = (view) => ({ midX: W / 2, view });
  it('S1. vue de FACE : D = moitié gauche de l’image ; une tache de la moitié droite n’est jamais prise', () => {
    const p = mk('Rotule', 'D', 318, 100); // juste à gauche de la ligne
    const tache = [{ x: 324, y: 100 }]; // juste à droite : à portée de fenêtre
    expect(suivre([p], tache, W).pts[0].origine).toBe('pastille'); // sans règle : prise (comportement inchangé)
    const r = suivre([p], tache, W, { cote: cote('face') });
    expect(r.pts[0].origine).toBe('defaut');
    expect(r.pts[0].x).toBe(318);
  });
  it('S2. vue de DOS : D = moitié DROITE ; G = moitié gauche', () => {
    const d = mk('Calca', 'D', 322, 100);
    const g = mk('Calca', 'G', 318, 200);
    const r = suivre(
      [d, g],
      [
        { x: 316, y: 100 },
        { x: 325, y: 200 },
      ],
      W,
      { cote: cote('dos') }
    );
    expect(r.pts.map((p) => p.origine)).toEqual(['defaut', 'defaut']); // chacune est de l'autre côté
    const ok = suivre(
      [d, g],
      [
        { x: 326, y: 100 },
        { x: 314, y: 200 },
      ],
      W,
      { cote: cote('dos') }
    );
    expect(ok.pts.map((p) => p.origine)).toEqual(['pastille', 'pastille']);
  });
  it('S3. points sans côté (MLA) : la règle ne s’applique pas', () => {
    const p = mk('TN', '', 318, 100);
    expect(suivre([p], [{ x: 326, y: 100 }], W, { cote: cote('face') }).pts[0].origine).toBe(
      'pastille'
    );
  });
  it('S4. un point PERDU depuis peu garde sa place dans l’ordre : le capteur du dessus ne prend pas sa pastille', () => {
    const haut = mk('Milieu mollet', 'D', 100, 120);
    const milieu = { ...mk('Jonction', 'D', 100, 170), perdu: 1 }; // perdu : pas de tache attribuée
    const bas = mk('Calca', 'D', 100, 260);
    // une seule tache, à y = 178 : plausible pour « haut » (fenêtre) mais SOUS le point « milieu » conservé à 170
    const r = suivre(
      [haut, milieu, bas],
      [
        { x: 100, y: 150 },
        { x: 100, y: 178 },
        { x: 100, y: 262 },
      ],
      W,
      { ordreVertical: true }
    );
    // « haut » (120) a deux candidates dont 150 ; « milieu » perdu garde 170 → la tache 178 ne peut aller à « haut »
    expect(r.pts[0].y).not.toBe(178);
  });
  it('S5. un point perdu depuis longtemps (> 3 images) ne bloque plus l’ordre', () => {
    const haut = mk('Mollet', 'D', 100, 120);
    const vieux = { ...mk('Jonction', 'D', 100, 110), perdu: 6 }; // position périmée au-dessus
    const r = suivre([haut, vieux], [{ x: 100, y: 124 }], W, { ordreVertical: true });
    expect(r.pts[0].origine).toBe('pastille');
  });
});

describe('#272 MLA — ordre anatomique FMHp / TN / CAp le long du pied (pied D ou G)', () => {
  // TN proche de FMHp (écart 12 px < fenêtre de 20 px) : une tache prise « avant » FMHp reste à portée.
  const pts = (sens, tnDx = 100, tnY = 100) => {
    const x0 = sens > 0 ? 100 : 300;
    return [
      mk('FMHp', '', x0, 160),
      mk('TN', '', x0 + sens * tnDx, tnY),
      mk('CAp', '', x0 + sens * 200, 150),
    ];
  };
  const org = (r) => r.pts.map((p) => p.origine);
  it('M1. pied D (CAp à droite) : trois taches dans l’ordre → trois « pastille »', () => {
    const r = suivre(
      pts(1),
      [
        { x: 104, y: 162 },
        { x: 203, y: 98 },
        { x: 301, y: 151 },
      ],
      640
    );
    expect(org(r)).toEqual(['pastille', 'pastille', 'pastille']);
  });
  it('M2. pied D : TN (à 12 px de FMHp) qui prendrait une tache AVANT FMHp (côté orteils) est refusé', () => {
    const r = suivre(
      pts(1, 12),
      [
        { x: 104, y: 162 },
        { x: 96, y: 100 },
        { x: 301, y: 151 },
      ],
      640
    );
    expect(r.pts[1].origine).not.toBe('pastille');
    expect(r.pts[0].origine).toBe('pastille');
    const bon = suivre(
      pts(1, 12),
      [
        { x: 104, y: 162 },
        { x: 115, y: 100 },
        { x: 301, y: 151 },
      ],
      640
    );
    expect(bon.pts[1].origine).toBe('pastille');
  });
  it('M3. pied G (sens inversé : orteils à droite) : même règle, symétrique', () => {
    const r = suivre(
      pts(-1, 12),
      [
        { x: 296, y: 162 },
        { x: 304, y: 100 },
        { x: 99, y: 151 },
      ],
      640
    );
    expect(r.pts[1].origine).not.toBe('pastille');
    const bon = suivre(
      pts(-1, 12),
      [
        { x: 296, y: 162 },
        { x: 285, y: 100 },
        { x: 99, y: 151 },
      ],
      640
    );
    expect(bon.pts[1].origine).toBe('pastille');
  });
  it('M4. TN sous la corde FMHp-CAp (au lieu de dessus) : refusé ; au-dessus : accepté', () => {
    const p = pts(1, 100, 150);
    const r = suivre(
      p,
      [
        { x: 104, y: 162 },
        { x: 203, y: 168 },
        { x: 301, y: 151 },
      ],
      640
    );
    expect(r.pts[1].origine).not.toBe('pastille');
    const bon = suivre(
      p,
      [
        { x: 104, y: 162 },
        { x: 203, y: 140 },
        { x: 301, y: 151 },
      ],
      640
    );
    expect(bon.pts[1].origine).toBe('pastille');
  });
  it('M5. extrémités croisées (CAp avant FMHp) : les deux refusées', () => {
    const p = [mk('FMHp', '', 100, 160), mk('TN', '', 200, 100), mk('CAp', '', 112, 150)];
    const r = suivre(
      p,
      [
        { x: 118, y: 160 },
        { x: 200, y: 100 },
        { x: 98, y: 151 },
      ],
      640
    );
    expect(r.pts[0].origine).not.toBe('pastille');
    expect(r.pts[2].origine).not.toBe('pastille');
  });
});

describe('#272 KFPPA — D/G dynamiques et ordre EIAS → Rotule → Tarse', () => {
  const face = { midX: W / 2, view: 'face' };
  const six = (dx = 0) => [
    mk('EIAS D', 'D', 100 + dx, 40),
    mk('Rotule D', 'D', 100 + dx, 160),
    mk('Tarse D', 'D', 100 + dx, 280),
    mk('EIAS G', 'G', 220 + dx, 40),
    mk('Rotule G', 'G', 220 + dx, 160),
    mk('Tarse G', 'G', 220 + dx, 280),
  ];
  const taches = (dx = 0, jit = 3) =>
    [
      [100, 40],
      [100, 160],
      [100, 280],
      [220, 40],
      [220, 160],
      [220, 280],
    ].map(([x, y]) => ({ x: x + dx + jit, y: y + jit }));
  const org = (r) => r.pts.map((p) => p.origine);
  it('K1. patient DÉCALÉ à droite (les deux jambes à droite de la médiane) : les 6 points suivis', () => {
    const r = suivre(six(400), taches(400), W, { cote: face });
    expect(org(r)).toEqual(Array(6).fill('pastille'));
  });
  it('K2. une tache de la jambe G au-delà du capteur G de même hauteur n’est pas prise par un capteur D', () => {
    const p = six();
    p[1] = { ...p[1], x: 214 }; // Rotule D proche de la jambe G (genoux serrés, 6 px d’écart)
    const r = suivre(p, [{ x: 224, y: 160 }], W, { cote: face });
    expect(r.pts[1].origine).not.toBe('pastille'); // 224 > Rotule G (220) : côté G
  });
  it('K3. ordre EIAS → Rotule → Tarse : la tache du genou ne peut pas aller à l’EIAS si le point Rotule est conservé dessous', () => {
    const p = six();
    p[1] = { ...p[1], perdu: 1 };
    const r = suivre(
      p,
      [
        { x: 100, y: 52 },
        { x: 100, y: 168 },
        { x: 100, y: 281 },
      ],
      W,
      { cote: face }
    );
    expect(r.pts[0].origine).toBe('pastille');
    expect(r.pts[0].y).toBe(52);
    // points rapprochés (calcanéus du dos) : haut à 100, milieu PERDU conservé à 118 ; une tache à 119 est à portée du haut
    // mais SOUS le milieu conservé : elle ne peut pas lui être attribuée (sinon l'ordre est inversé)
    const q = [
      mk('Haut', 'D', 100, 100),
      { ...mk('Milieu', 'D', 100, 118), perdu: 1 },
      mk('Bas', 'D', 100, 200),
    ];
    const echange = suivre(
      q,
      [
        { x: 100, y: 119 },
        { x: 100, y: 201 },
      ],
      W,
      { cote: face }
    );
    expect(echange.pts[0].y).not.toBe(119);
  });
  it('K4. vue de DOS : D à droite de l’image, G à gauche, même règle dynamique', () => {
    const dos = { midX: W / 2, view: 'dos' };
    const p = [mk('Calca D', 'D', 420, 100), mk('Calca G', 'G', 300, 100)];
    const bon = suivre(
      p,
      [
        { x: 424, y: 102 },
        { x: 304, y: 102 },
      ],
      W,
      { cote: dos }
    );
    expect(org(bon)).toEqual(['pastille', 'pastille']);
    const mauvais = suivre(p, [{ x: 296, y: 100 }], W, { cote: dos }); // tache à gauche de G : appartient à G
    expect(mauvais.pts[0].origine).not.toBe('pastille');
  });
});

describe('#272 règles isolées (sabotages survivants)', () => {
  const face = { midX: W / 2, view: 'face' };
  it('R1. un point perdu depuis peu garde sa place dans l’ordre (milieu perdu sur le côté : seul le haut peut prendre la tache)', () => {
    const haut = mk('Haut', 'D', 100, 100);
    const milieu = { ...mk('Milieu', 'D', 60, 118), perdu: 1 }; // hors de portée de la tache (x 40 plus loin)
    const bas = mk('Bas', 'D', 100, 220);
    const r = suivre(
      [haut, milieu, bas],
      [
        { x: 100, y: 119 },
        { x: 100, y: 221 },
      ],
      W,
      { cote: face }
    );
    expect(r.pts[0].origine).not.toBe('pastille'); // 119 est sous le milieu conservé (118)
    expect(r.pts[0].y).toBe(100);
  });
  it('R2. capteur opposé PERDU depuis longtemps : ignoré, on retombe sur la ligne médiane', () => {
    const d = mk('Rotule D', 'D', 318, 100);
    const g = { ...mk('Rotule G', 'G', 300, 100), perdu: 6 }; // position périmée, à gauche de D
    const r = suivre([d, g], [{ x: 316, y: 100 }], W, { cote: face });
    expect(r.pts[0].origine).toBe('pastille');
  });
  it('R3. le capteur opposé retenu est celui de MÊME HAUTEUR, pas le plus éloigné', () => {
    const d = { ...mk('Rotule D', 'D', 100, 100), perdu: 1 };
    const g1 = { ...mk('EIAS G', 'G', 104, 100), origine: 'main' }; // verrou : ne revendique pas la tache (18 px > rayon)
    const g2 = mk('Tarse G', 'G', 300, 340);
    const r = suivre([d, g1, g2], [{ x: 122, y: 100 }], W, { cote: face });
    expect(r.pts[0].origine).not.toBe('pastille'); // 122 est au-delà de G à la même hauteur (104)
  });
  it('R4. MLA : extrémités croisées (FMHp et CAp échangés) refusées toutes les deux', () => {
    const p = [mk('FMHp', '', 100, 160), mk('TN', '', 200, 130), mk('CAp', '', 125, 100)];
    const r = suivre(
      p,
      [
        { x: 118, y: 160 },
        { x: 107, y: 100 },
      ],
      640
    );
    expect(r.pts[0].origine).not.toBe('pastille');
    expect(r.pts[2].origine).not.toBe('pastille');
  });
  it('R5. MLA : TN qui passerait au-delà du talon est refusé, en deçà accepté', () => {
    const p = [mk('FMHp', '', 100, 160), mk('TN', '', 295, 100), mk('CAp', '', 300, 150)];
    const mauvais = suivre(
      p,
      [
        { x: 104, y: 162 },
        { x: 312, y: 100 },
        { x: 301, y: 151 },
      ],
      640
    );
    expect(mauvais.pts[1].origine).not.toBe('pastille');
    const bon = suivre(
      p,
      [
        { x: 104, y: 162 },
        { x: 290, y: 100 },
        { x: 301, y: 151 },
      ],
      640
    );
    expect(bon.pts[1].origine).toBe('pastille');
  });
});
