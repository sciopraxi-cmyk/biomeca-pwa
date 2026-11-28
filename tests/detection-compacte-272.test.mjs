import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { RACINE } from './helpers/mirror-diff.mjs';

// #272 lot 2 — détecteur compact : fond de peau CLAIRE, parasites, taille, forme.
// Images SYNTHÉTIQUES (disques blancs, bord adouci, bruit). Les mesures sur les
// captures réelles du praticien (31/36) restent hors dépôt (patient visible) :
// ce fichier n'établit PAS la performance sur le terrain.
function extraire(src, m) {
  const i = src.indexOf(m);
  const j = src.indexOf('\n}', i);
  if (i < 0 || j < 0) throw new Error('extraction impossible : ' + m);
  return src.slice(i, j + 2);
}
const SRC = readFileSync(join(RACINE, 'js/biomeca.js'), 'utf8');
const compact = new Function(
  extraire(SRC, 'function _detectPastillesCompactes') + '\nreturn _detectPastillesCompactes;'
)();
const ancien = new Function(
  'sensThr',
  extraire(SRC, 'function _blobSizeMaxFor') +
    '\n' +
    extraire(SRC, 'function _detectReflectiveBlobs') +
    '\nreturn _detectReflectiveBlobs;'
)(200);

function fabrique(g) {
  let s = g >>> 0;
  const rnd = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
  return { rnd, gauss: () => (rnd() + rnd() + rnd() - 1.5) * 2 };
}
function scene(W, H, o, R) {
  const d = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < W * H; i++) {
    d[i * 4] = o.fond + 20;
    d[i * 4 + 1] = o.fond + 8;
    d[i * 4 + 2] = o.fond;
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
  o.pastilles.forEach((p) => disque(p.x, p.y, o.diam, o.pic, o.flou));
  (o.parasites || []).forEach((p) => disque(p.x, p.y, p.diam, p.pic || 250, 1));
  (o.bandes || []).forEach((b) => {
    for (let y = b.y; y < b.y + b.h; y++)
      for (let x = b.x; x < b.x + b.w; x++) {
        const k = (y * W + x) * 4;
        d[k] = d[k + 1] = d[k + 2] = 250;
      }
  });
  for (let i = 0; i < W * H * 4; i++) if (i % 4 !== 3) d[i] += R.gauss() * o.bruit;
  return d;
}
const BASE = { fond: 70, flou: 1.2, bruit: 6, pic: 252, diam: 7 };
function mesure(det, W, H, o, essais, graine) {
  const R = fabrique(graine);
  let tp = 0,
    tot = 0,
    fp = 0;
  for (let e = 0; e < essais; e++) {
    const bx = W * 0.4 + R.rnd() * 3;
    const pastilles = [0.3, 0.5, 0.7, 0.8].map((fy) => ({ x: bx + R.rnd(), y: H * fy + R.rnd() }));
    const blobs = det(scene(W, H, { ...BASE, ...o, pastilles }, R), W, H);
    const pris = new Set();
    pastilles.forEach((p) => {
      tot++;
      let bi = -1,
        bd = 1e9;
      blobs.forEach((b, i) => {
        const dd = Math.hypot(b.x - p.x, b.y - p.y);
        if (!pris.has(i) && dd < bd) {
          bd = dd;
          bi = i;
        }
      });
      if (bi >= 0 && bd <= 6) {
        tp++;
        pris.add(bi);
      }
    });
    fp += blobs.length - pris.size;
  }
  return { rappel: tp / tot, fp: fp / essais };
}

describe('#272 lot 2 — détecteur compact (images synthétiques)', () => {
  it('0. Extraction', () => {
    expect(typeof compact).toBe('function');
  }, 30000);
  it('1. Peau claire (fond 180), 7 et 8 px : 100 % — l’ancien détecteur : 0 %', () => {
    expect(mesure(compact, 1280, 720, { fond: 180, diam: 7 }, 6, 41).rappel).toBe(1);
    expect(mesure(compact, 1280, 720, { fond: 180, diam: 8 }, 6, 42).rappel).toBe(1);
    expect(mesure(ancien, 1280, 720, { fond: 180, diam: 7 }, 6, 41).rappel).toBe(0);
  }, 30000);
  it('2. Fond sombre et fond moyen : pas de régression (100 %, aucune fausse tache)', () => {
    for (const fond of [70, 120]) {
      const r = mesure(compact, 1280, 720, { fond }, 6, 43);
      expect(r.rappel).toBe(1);
      expect(r.fp).toBe(0);
    }
  }, 30000);
  it('3. 1080p : 100 % à 8 px sur peau claire (la borne de taille suit la définition)', () => {
    expect(mesure(compact, 1920, 1080, { fond: 180, diam: 8 }, 3, 44).rappel).toBe(1);
  }, 30000);
  it('4. Parasites : un grand disque (25 px) et une bande claire de 24×5 (rejetée par la forme seule) sont rejetés, les 4 pastilles gardées', () => {
    const R = fabrique(45);
    const pastilles = [0.3, 0.5, 0.7, 0.8].map((fy) => ({
      x: 640 + R.rnd(),
      y: 720 * fy + R.rnd(),
    }));
    const d = scene(
      1280,
      720,
      {
        ...BASE,
        fond: 150,
        pastilles,
        parasites: [{ x: 300, y: 560, diam: 25 }],
        bandes: [{ x: 900, y: 100, w: 24, h: 5 }],
      },
      R
    );
    const b = compact(d, 1280, 720);
    expect(b.length).toBe(4);
  }, 30000);
  it('5. Une pastille SANS contraste local (blanc sur blanc) est refusée', () => {
    const R = fabrique(46);
    const d = scene(
      1280,
      720,
      { ...BASE, fond: 247, pic: 252, pastilles: [{ x: 600, y: 300 }] },
      R
    );
    expect(compact(d, 1280, 720).length).toBe(0);
  }, 30000);
  it('4b. Peau très claire (fond 215) : toujours 100 % — le seuil haut ne se laisse pas envahir', () => {
    expect(mesure(compact, 1280, 720, { fond: 215, diam: 8 }, 6, 48).rappel).toBe(1);
  }, 30000);
  it('5b. Contraste local : tache à 245 sur fond de luminosité ≈ 224 (contraste ≈ 21 < 25, bien sous le seuil haut) refusée ; sur fond ≈ 159 acceptée', () => {
    const R = fabrique(49);
    const faible = scene(
      1280,
      720,
      { ...BASE, fond: 215, pic: 245, bruit: 1, pastilles: [{ x: 600, y: 300 }] },
      R
    );
    expect(compact(faible, 1280, 720).length).toBe(0);
    const net = scene(
      1280,
      720,
      { ...BASE, fond: 150, pic: 252, bruit: 1, pastilles: [{ x: 600, y: 300 }] },
      R
    );
    expect(compact(net, 1280, 720).length).toBe(1);
  }, 30000);
  it('5c. Forme : une barre claire de 24×5 seule est refusée, un disque de même surface est accepté', () => {
    const R = fabrique(50);
    const barre = scene(
      1280,
      720,
      { ...BASE, fond: 150, pastilles: [], bandes: [{ x: 500, y: 300, w: 24, h: 5 }] },
      R
    );
    expect(compact(barre, 1280, 720).length).toBe(0);
    const rond = scene(
      1280,
      720,
      { ...BASE, fond: 150, diam: 12, pastilles: [{ x: 500, y: 300 }] },
      R
    );
    expect(compact(rond, 1280, 720).length).toBe(1);
  }, 30000);
  it('6b. Petit canevas (640×360) : un disque de 11 px (81 px²) est trouvé — la borne de taille a un plancher', () => {
    const R = fabrique(51);
    const d = scene(
      640,
      360,
      { ...BASE, fond: 20, diam: 11, bruit: 0, pastilles: [{ x: 320, y: 180 }] },
      R
    );
    expect(compact(d, 640, 360).length).toBe(1);
  }, 30000);
  it('6. Trop petit (3 px) : jamais trouvé', () => {
    expect(mesure(compact, 1280, 720, { fond: 150, diam: 3 }, 4, 47).rappel).toBe(0);
  }, 30000);
  it('7. Branchement — le calage appelle le détecteur compact en première passe, l’ancien reste en repli', () => {
    expect(SRC).toContain("for (const lm of [null, 'contraste', ...lumSteps])");
    expect(SRC).toContain('_detectPastillesCompactes(data, dW, dH');
    expect(SRC).toContain('_detectReflectiveBlobs(data, dW, dH, zone ?');
  }, 30000);
});
