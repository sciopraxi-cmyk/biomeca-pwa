import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { RACINE } from './helpers/mirror-diff.mjs';

// ═════════════════════════════════════════════════════════════════
// #272 lot 1 — BANC DE MESURE du détecteur de pastilles (état actuel)
// ═════════════════════════════════════════════════════════════════
// Ce fichier MESURE _detectReflectiveBlobs tel qu'il est, sur des images
// SYNTHÉTIQUES : disques blancs réfléchissants (pic de luminosité réglable,
// bord adouci, bruit) sur fond sombre. Il ne change aucun comportement.
//
// CE QU'IL N'ÉTABLIT PAS : que ces scènes ressemblent aux pastilles réelles
// du praticien. Aucune frame brute réelle (sans points de suivi incrustés)
// n'avait été reçue au moment de l'écriture. Les chiffres valent pour le
// modèle « disque blanc, faible saturation », pas encore pour le terrain.
//
// Les assertions de type « faiblesse » (3, 5, 6) fixent l'état ACTUEL : quand
// les lots 2-3 amélioreront le détecteur, elles devront être mises à jour
// EXPRÈS, avec le chiffre avant/après.

function extraire(src, marqueur) {
  const i = src.indexOf(marqueur);
  const j = src.indexOf('\n}', i);
  if (i < 0 || j < 0) throw new Error('extraction impossible : ' + marqueur);
  return src.slice(i, j + 2);
}
const SRC = readFileSync(join(RACINE, 'js/biomeca.js'), 'utf8');
const SENS_THR = 200; // valeur initiale de `let sensThr` dans biomeca.js
const detect = new Function(
  'sensThr',
  extraire(SRC, 'function _blobSizeMaxFor') +
    '\n' +
    extraire(SRC, 'function _detectReflectiveBlobs') +
    '\nreturn _detectReflectiveBlobs;'
)(SENS_THR);

// PRNG déterministe : mêmes images à chaque exécution.
function fabrique(graine) {
  let s = graine >>> 0;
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
  const disque = (cx, cy, diam, pic) => {
    const r = diam / 2,
      rr = Math.ceil(r + o.flou * 2 + 2);
    for (let y = Math.floor(cy) - rr; y <= Math.ceil(cy) + rr; y++) {
      for (let x = Math.floor(cx) - rr; x <= Math.ceil(cx) + rr; x++) {
        if (x < 0 || y < 0 || x >= W || y >= H) continue;
        const a =
          1 /
          (1 +
            Math.exp((Math.hypot(x + 0.5 - cx, y + 0.5 - cy) - r) / Math.max(0.25, o.flou * 0.5)));
        const k = (y * W + x) * 4;
        d[k] += (pic - 10 - d[k]) * a;
        d[k + 1] += (pic - d[k + 1]) * a;
        d[k + 2] += (pic + 5 - d[k + 2]) * a;
      }
    }
  };
  o.pastilles.forEach((p) => disque(p.x, p.y, o.diam, o.pic));
  (o.parasites || []).forEach((p) => disque(p.x, p.y, p.diam, 250));
  if (o.bruit > 0) for (let i = 0; i < W * H * 4; i++) if (i % 4 !== 3) d[i] += R.gauss() * o.bruit;
  return d;
}

const BASE = { fond: 70, flou: 1.0, bruit: 6, pic: 235 };

// 4 pastilles en colonne (vue dos), calage sous-pixel aléatoire.
function mesure(W, H, o, essais, graine) {
  const R = fabrique(graine);
  let tp = 0,
    tot = 0,
    fp = 0;
  for (let e = 0; e < essais; e++) {
    const bx = W * 0.4 + R.rnd() * 3;
    const pastilles = [0.3, 0.5, 0.7, 0.8].map((fy) => ({ x: bx + R.rnd(), y: H * fy + R.rnd() }));
    const blobs = detect(scene(W, H, { ...BASE, ...o, pastilles }, R), W, H);
    const tol = Math.max(4, o.diam);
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
      if (bi >= 0 && bd <= tol) {
        tp++;
        pris.add(bi);
      }
    });
    fp += blobs.length - pris.size;
  }
  return { rappel: tp / tot, fp: fp / essais };
}

describe('#272 lot 1 — banc du détecteur actuel (images synthétiques)', () => {
  it('0. Extraction — le détecteur se charge', () => {
    expect(typeof detect).toBe('function');
  });

  it('1. Disque de 7 px, 1280×720 : toutes les pastilles trouvées, aucun faux positif', () => {
    const r = mesure(1280, 720, { diam: 7 }, 6, 11);
    expect(r.rappel).toBe(1);
    expect(r.fp).toBe(0);
  });

  it('2. Disque de 6 px : trouvé en 720p ET en 1080p (la définition ne change rien, seul le diamètre compte)', () => {
    expect(mesure(1280, 720, { diam: 6 }, 6, 12).rappel).toBeGreaterThanOrEqual(0.95);
    expect(mesure(1920, 1080, { diam: 6 }, 4, 13).rappel).toBeGreaterThanOrEqual(0.95);
  });

  it('3. FAIBLESSE — 4 px jamais trouvé, 5 px seulement en partie (état actuel)', () => {
    expect(mesure(1280, 720, { diam: 4 }, 6, 14).rappel).toBe(0);
    const r5 = mesure(1280, 720, { diam: 5 }, 10, 15).rappel;
    expect(r5).toBeGreaterThan(0.2);
    expect(r5).toBeLessThan(0.9);
  });

  it('4. Luminosité : pic 215 trouvé, falaise franche sous le seuil fixe de 200', () => {
    expect(mesure(1280, 720, { diam: 7, pic: 235 }, 4, 16).rappel).toBe(1);
    expect(mesure(1280, 720, { diam: 7, pic: 215 }, 4, 17).rappel).toBeGreaterThanOrEqual(0.9);
  });

  it('5. FAIBLESSE — pastille peu éclairée (pic 190) : jamais trouvée, sans repli (état actuel)', () => {
    expect(mesure(1280, 720, { diam: 7, pic: 190 }, 4, 18).rappel).toBe(0);
  });

  it('6. FAIBLESSE — aucun filtre de forme ni de taille relative : 3 parasites clairs => 3 faux positifs', () => {
    const R = fabrique(19);
    const pastilles = [0.3, 0.5, 0.7, 0.8].map((fy) => ({
      x: 640 + R.rnd(),
      y: 720 * fy + R.rnd(),
    }));
    const parasites = [
      { x: 300, y: 560, diam: 25 },
      { x: 900, y: 400, diam: 12 },
      { x: 1000, y: 200, diam: 9 },
    ];
    const blobs = detect(
      scene(1280, 720, { ...BASE, diam: 7, pastilles, parasites }, R),
      1280,
      720
    );
    const faux = blobs.filter((b) => !pastilles.some((p) => Math.hypot(b.x - p.x, b.y - p.y) <= 7));
    expect(blobs.length - faux.length).toBe(4);
    expect(faux.length).toBe(3);
  });

  it('7. Bruit : 91 % ou plus à bruit 20, nettement dégradé à bruit 30 (7 px)', () => {
    expect(mesure(1280, 720, { diam: 7, bruit: 12 }, 4, 20).rappel).toBe(1);
    expect(mesure(1280, 720, { diam: 7, bruit: 30 }, 4, 21).rappel).toBeLessThan(0.9);
  });
  it('8. FAIBLESSE MESURÉE SUR LE TERRAIN — pastille blanche sur peau claire (fond 180) : 0 % (état actuel)', () => {
    // Le remplissage descend jusqu'à lumMin - 35 (165) : sur une peau de
    // luminosité 175-190 la tache déborde sur la jambe, dépasse la borne de
    // taille et est rejetée. Constat sur 6 captures réelles (dos pointe D :
    // 0/8 ; dos pointe G : 1/8) puis reproduit ici. Un fond sombre (test 1)
    // ne montrait pas ce défaut.
    expect(mesure(1280, 720, { diam: 7, pic: 252, fond: 180, flou: 1.2 }, 8, 31).rappel).toBe(0);
    expect(mesure(1280, 720, { diam: 8, pic: 252, fond: 180, flou: 1.2 }, 8, 32).rappel).toBe(0);
  });

  it('9. Même pastille sur fond moyen (120) : 100 % — c’est bien le fond clair qui fait échouer', () => {
    expect(mesure(1280, 720, { diam: 7, pic: 252, fond: 120, flou: 1.2 }, 8, 33).rappel).toBe(1);
  });
});
