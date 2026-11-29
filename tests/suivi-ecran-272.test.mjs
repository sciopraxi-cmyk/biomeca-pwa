import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { RACINE } from './helpers/mirror-diff.mjs';

// #272 lot 4 — suivi à l'écran : noyau de l'étape, trajectoire, voyants.
// Séquences SYNTHÉTIQUES (fond de peau claire, flou, bruit) : ce fichier ne
// prouve PAS la performance sur de vraies vidéos (non conservées).
function extraire(src, m) {
  const i = src.indexOf(m);
  const j = src.indexOf('\n}', i);
  if (i < 0 || j < 0) throw new Error('extraction impossible : ' + m);
  return src.slice(i, j + 2);
}
const SRC = readFileSync(join(RACINE, 'js/biomeca.js'), 'utf8');
const F = new Function(
  'let markerSizeFactor = 1;\n' +
    [
      'function _pointVerrouille',
      'function _rayonVerrou',
      'function _fenetreSuivi',
      'function _suivreImage',
      'function _rayonPlausible',
      'function _detectPastillesCompactes',
      'function _detectPastillesContraste',
      'function _statutPoint',
      'function _signatureSuivi',
      'function _boitesSuivi',
      'function _entreeSuivi',
      'function _sortieSuivi',
      'function _suivreRegions',
      'function _etapeSuivi',
      'function _reporterSuivi',
      'function _imageTrace',
      'function _comblerTrou',
      'function _appliquerTrace',
      'function _trajectoireDepuisEchantillons',
      'function _instantImage',
      'function _pointsDepuisImage',
      'function _rattraperImage',
      'function _pctSuiviClip',
      'function _imagesNonSuivies',
      'function _bilanRattrapage',
      'function _premierPointAPlacer',
      'async function _suiviSequence',
      'function _libelleSuivi',
    ]
      .map((n) => extraire(SRC, n))
      .join('\n') +
    '\nreturn { fenetre:_fenetreSuivi, statut:_statutPoint, signature:_signatureSuivi, boites:_boitesSuivi, etape:_etapeSuivi, reporter:_reporterSuivi, imageTrace:_imageTrace, appliquer:_appliquerTrace, depuisEch:_trajectoireDepuisEchantillons, instant:_instantImage, rattraper:_rattraperImage, nonSuivies:_imagesNonSuivies, pct:_pctSuiviClip, bilan:_bilanRattrapage, depuisImage:_pointsDepuisImage, premier:_premierPointAPlacer, sequence:_suiviSequence, libelle:_libelleSuivi };'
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

function verite(n, hz = 60) {
  const pi = 90 / hz;
  const dx = n * pi * 0.6;
  const dy = Math.sin((n * pi) / 40) * 6;
  return [
    { x: 160 + dx, y: 80 + dy },
    { x: 165 + dx, y: 170 + dy },
    { x: 160 + dx, y: 270 + dy },
    { x: 460 - dx, y: 80 - dy },
    { x: 455 - dx, y: 170 - dy },
    { x: 460 - dx, y: 270 - dy },
  ];
}
const NOMS = [
  ['EIAS', 'D'],
  ['Rotule', 'D'],
  ['Tarse', 'D'],
  ['EIAS', 'G'],
  ['Rotule', 'G'],
  ['Tarse', 'G'],
];
// Gabarit : points au repos, comme _getMarkerPriorPositions (D à gauche).
const prior = (m, k) => ({ x: m.side === 'D' ? 160 : 460, y: [80, 170, 270][k] });
const defaut = () =>
  NOMS.map(([n, s], i) => ({
    name: n,
    side: s,
    x: prior({ side: s }, i % 3).x,
    y: prior({ side: s }, i % 3).y,
    origine: 'defaut',
  }));
// Lecteur de région sur une image W×H, avec compteur de pixels lus.
const lecteur = (data, compte) => (b) => {
  const w = b.x1 - b.x0,
    h = b.y1 - b.y0;
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    out.set(data.subarray(((b.y0 + y) * W + b.x0) * 4, ((b.y0 + y) * W + b.x0 + w) * 4), y * w * 4);
  if (compte) compte.px += w * h;
  return { data: out, w, h };
};
const ecart = (pts, v) => Math.max(...pts.map((p, i) => Math.hypot(p.x - v[i].x, p.y - v[i].y)));

describe('#272 mouvement — le suivi n’accroche que des taches CLAIRES (pic ≥ 190)', () => {
  const imageDisque = (pic) => {
    const d = new Uint8ClampedArray(W * H * 4);
    for (let i = 0; i < W * H; i++) { d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = 125; d[i * 4 + 3] = 255; }
    for (let y = 90; y <= 110; y++)
      for (let x = 90; x <= 110; x++)
        if (Math.hypot(x - 100, y - 100) <= 4.2) { const k = (y * W + x) * 4; d[k] = d[k + 1] = d[k + 2] = pic; }
    return d;
  };
  const pt = () => [{ name: 'A', side: 'D', x: 103, y: 101, vx: 0, vy: 0, perdu: 0, origine: 'pastille' }];
  it('un reflet gris (pic 175 sur 125, excès 50) n’est pas suivi ; une pastille claire (pic 250) l’est', () => {
    const gris = F.etape(lecteur(imageDisque(175), null), pt(), W, H, { prior });
    expect(gris.pts[0].origine).not.toBe('pastille');
    const clair = F.etape(lecteur(imageDisque(250), null), pt(), W, H, { prior });
    expect(clair.pts[0].origine).toBe('pastille');
    expect(Math.hypot(clair.pts[0].x - 100, clair.pts[0].y - 100)).toBeLessThan(1.5);
  });
});

describe('#272 lot 4 — voyants', () => {
  it("statut d'un point : suivi / perdu depuis N images / par défaut / pas trouvé / main", () => {
    expect(F.statut({ x: 1, y: 1, origine: 'pastille', perdu: 0 }).etat).toBe('suivi');
    const p = F.statut({ x: 1, y: 1, origine: 'defaut', perdu: 3 });
    expect(p.etat).toBe('perdu');
    expect(p.texte).toBe('perdu depuis 3 images');
    expect(F.statut({ x: 1, y: 1, origine: 'defaut', perdu: 1 }).texte).toBe(
      'perdu depuis 1 image'
    );
    expect(F.statut({ x: 1, y: 1, origine: 'defaut', perdu: 0 }).etat).toBe('defaut');
    expect(F.statut({ x: null, y: null, perdu: 5 }).etat).toBe('absent');
    expect(F.statut({ x: 1, y: 1, origine: 'main', perdu: 4 }).etat).toBe('main');
    expect(F.statut(null).etat).toBe('absent');
    expect(F.statut({ x: 1, y: 1, origine: 'pastille', perdu: 0 }).couleur).not.toBe(
      F.statut({ x: 1, y: 1, origine: 'defaut', perdu: 2 }).couleur
    );
  });
  it('la signature change quand un voyant change, pas sinon', () => {
    const a = [{ x: 1, y: 1, origine: 'pastille', perdu: 0 }];
    const s0 = F.signature(a);
    a[0].x = 50;
    expect(F.signature(a)).toBe(s0);
    a[0].perdu = 2;
    a[0].origine = 'defaut';
    expect(F.signature(a)).not.toBe(s0);
    a[0].perdu = 3;
    expect(F.signature(a)).not.toBe(F.signature([{ x: 1, y: 1, origine: 'defaut', perdu: 2 }]));
  });
  it('libellé du bouton : direct ON/OFF, parcours en %, fait, Suivre', () => {
    expect(F.libelle({ direct: true, auto: true }).texte).toBe('Suivi : ON');
    expect(F.libelle({ direct: true, auto: false }).texte).toBe('Suivi : OFF');
    expect(F.libelle({ seq: { i: 50, n: 200 } }).texte).toBe('Suivi 25 % — Annuler');
    expect(F.libelle({ trace: true }).texte).toBe('✓ Suivi fait — Refaire');
    expect(F.libelle({}).texte).toBe('Suivre');
    expect(F.libelle({ direct: true, auto: true, seq: { i: 1, n: 2 } }).texte).toBe('Suivi : ON');
  });
});

describe('#272 lot 4 — prédiction bornée', () => {
  it('un point perdu longtemps ne voit pas sa fenêtre dériver au-delà de W/8, direction conservée', () => {
    const f = F.fenetre({ x: 100, y: 100, vx: 8, vy: 6, perdu: 100 }, W, null);
    expect(Math.hypot(f.cx - 100, f.cy - 100)).toBeCloseTo(W / 8, 6);
    expect((f.cy - 100) / (f.cx - 100)).toBeCloseTo(6 / 8, 6);
    const court = F.fenetre({ x: 100, y: 100, vx: 3, vy: 0, perdu: 1 }, W, null);
    expect(court.cx).toBeCloseTo(106, 6);
  });
});

describe('#272 lot 4 — zones de lecture', () => {
  const suivi = (x, y, side = 'D') => ({
    name: 'A',
    side,
    x,
    y,
    vx: 0,
    vy: 0,
    perdu: 0,
    origine: 'pastille',
  });
  const dans = (b, p) => p.x >= b.x0 && p.x <= b.x1 && p.y >= b.y0 && p.y <= b.y1;
  it("une zone par point éloigné, chacune contient son point, dans l'image, très loin d'une image entière", () => {
    const pts = defaut().map((p) => ({ ...p, origine: 'pastille', vx: 0, vy: 0, perdu: 0 }));
    const bs = F.boites(pts, W, H, prior);
    expect(bs).toHaveLength(6);
    bs.forEach((b) => {
      expect(b.x0).toBeGreaterThanOrEqual(0);
      expect(b.y0).toBeGreaterThanOrEqual(0);
      expect(b.x1).toBeLessThanOrEqual(W);
      expect(b.y1).toBeLessThanOrEqual(H);
    });
    pts.forEach((p) => expect(bs.some((b) => dans(b, p))).toBe(true));
    const aire = bs.reduce((a, b) => a + (b.x1 - b.x0) * (b.y1 - b.y0), 0);
    expect(aire).toBeLessThan(W * H * 0.12);
  });
  it('deux points voisins fusionnent en une seule zone ; deux points éloignés non', () => {
    expect(F.boites([suivi(100, 100), suivi(110, 120)], W, H, prior)).toHaveLength(1);
    expect(F.boites([suivi(100, 100), suivi(400, 300)], W, H, prior)).toHaveLength(2);
    const trois = F.boites([suivi(100, 100), suivi(130, 100), suivi(160, 100)], W, H, prior);
    expect(trois).toHaveLength(1);
    expect(trois[0].x0).toBeLessThan(100);
    expect(trois[0].x1).toBeGreaterThan(160);
  });
  it('#272 zone — avec une zone posée, aucune fenêtre de recherche ne sort de la zone ; un point dont la fenêtre est hors zone n’est pas cherché', () => {
    const zone = { x: 80, y: 60, w: 100, h: 90 };
    const bs = F.boites([suivi(100, 100), suivi(400, 300)], W, H, prior, zone);
    expect(bs).toHaveLength(1);
    expect(bs[0].x0).toBeGreaterThanOrEqual(80);
    expect(bs[0].y0).toBeGreaterThanOrEqual(60);
    expect(bs[0].x1).toBeLessThanOrEqual(180);
    expect(bs[0].y1).toBeLessThanOrEqual(150);
    // sans zone : les deux points sont cherchés, fenêtres plus grandes (comportement inchangé)
    expect(F.boites([suivi(100, 100), suivi(400, 300)], W, H, prior)).toHaveLength(2);
  });
  it("les zones restent dans l'image près des bords ; rien à lire si le point est hors image", () => {
    const coin = F.boites([suivi(5, 5)], W, H, prior)[0];
    expect(coin.x0).toBe(0);
    expect(coin.y0).toBe(0);
    const bas = F.boites([suivi(W - 3, H - 3)], W, H, prior)[0];
    expect(bas.x1).toBe(W);
    expect(bas.y1).toBe(H);
    expect(F.boites([suivi(-300, 100)], W, H, prior)).toEqual([]);
  });
  it("la zone fusionnée couvre les deux points, quel que soit l'ordre des points", () => {
    const a = suivi(200, 200);
    const c = suivi(150, 170);
    for (const pts of [
      [a, c],
      [c, a],
    ]) {
      const bs = F.boites(pts, W, H, prior);
      expect(bs).toHaveLength(1);
      pts.forEach((p) => expect(dans(bs[0], p)).toBe(true));
      expect(bs[0].x0).toBeLessThan(150);
      expect(bs[0].y0).toBeLessThan(170);
      expect(bs[0].x1).toBeGreaterThan(200);
      expect(bs[0].y1).toBeGreaterThan(200);
    }
    const bas = F.boites([suivi(200, 300), suivi(210, 250)], W, H, prior);
    expect(bas).toHaveLength(1);
    expect(bas[0].y0).toBeLessThan(250);
  });
  it('points verrouillés (main) ignorés ; tous verrouillés : rien à lire', () => {
    const pts = defaut().map((p) => ({ ...p, origine: 'main' }));
    expect(F.boites(pts, W, H, prior)).toEqual([]);
    const mix = defaut().map((p, i) => ({
      ...p,
      origine: i === 0 ? 'pastille' : 'main',
      vx: 0,
      vy: 0,
      perdu: 0,
    }));
    const bs = F.boites(mix, W, H, prior);
    expect(bs).toHaveLength(1);
    expect(bs[0].x1 - bs[0].x0).toBeLessThan(W / 8);
  });
  it("un point sans position et sans gabarit n'ajoute aucune zone", () => {
    expect(F.boites([{ name: 'X', side: '', x: null, y: null }], W, H, () => null)).toEqual([]);
  });
  it("la zone d'un point jamais suivi est la grande fenêtre d'acquisition", () => {
    const bs = F.boites([{ name: 'A', side: 'D', x: 160, y: 80, origine: 'defaut' }], W, H, prior);
    expect(bs[0].x1 - bs[0].x0).toBeGreaterThan(W / 5);
    const suiviBs = F.boites([suivi(160, 80)], W, H, prior);
    expect(suiviBs[0].x1 - suiviBs[0].x0).toBeLessThan(W / 8);
  });
});

describe('#272 lot 4 — étape de suivi (images synthétiques)', () => {
  it("l'étape ne lit qu'une partie de l'image", () => {
    const R = fabrique(3);
    const v = verite(0);
    const data = image(v, R);
    const compte = { px: 0 };
    const pts = v.map((p, i) => ({
      name: NOMS[i][0],
      side: NOMS[i][1],
      x: p.x,
      y: p.y,
      vx: 0,
      vy: 0,
      perdu: 0,
      origine: 'pastille',
    }));
    F.etape(lecteur(data, compte), pts, W, H, { prior });
    expect(compte.px).toBeGreaterThan(0);
    expect(compte.px).toBeLessThan(W * H * 0.2);
  });
  for (const hz of [30, 60, 120]) {
    it(`suit 6 pastilles sur 40 images à ${hz} Hz depuis le gabarit : toutes calées, écart < 2 px`, () => {
      const R = fabrique(7 + hz);
      let pts = defaut();
      let calees = 0;
      for (let n = 0; n < 40; n++) {
        const v = verite(n, hz);
        const r = F.etape(lecteur(image(v, R), null), pts, W, H, { prior });
        pts = r.pts;
        if (n >= 3) {
          expect(ecart(pts, v)).toBeLessThan(2);
          calees += pts.filter((p) => p.origine === 'pastille' && p.perdu === 0).length;
        }
      }
      expect(calees).toBe(6 * 37);
    });
  }
  it('acquisition : un point par défaut décalé de 25 px trouve sa pastille ; un point déjà suivi, non', () => {
    const R = fabrique(21);
    const data = image([{ x: 185, y: 80 }], R);
    const dej = { name: 'EIAS', side: 'D', x: 160, y: 80, origine: 'defaut' };
    const r1 = F.etape(lecteur(data, null), [dej], W, H, { prior });
    expect(r1.pts[0].origine).toBe('pastille');
    expect(Math.hypot(r1.pts[0].x - 185, r1.pts[0].y - 80)).toBeLessThan(1.5);
    expect(r1.pts[0].vx).toBe(0);
    const suivi = {
      name: 'EIAS',
      side: 'D',
      x: 160,
      y: 80,
      vx: 0,
      vy: 0,
      perdu: 0,
      origine: 'pastille',
    };
    const r2 = F.etape(lecteur(data, null), [suivi], W, H, { prior });
    expect(r2.pts[0].perdu).toBe(1);
    expect(r2.pts[0].x).toBe(160);
  });
  it("un point perdu mais déjà suivi garde sa petite fenêtre (pas d'acquisition large)", () => {
    const R = fabrique(26);
    const data = image([{ x: 205, y: 80 }], R);
    const perdu = {
      name: 'EIAS',
      side: 'D',
      x: 160,
      y: 80,
      vx: 0,
      vy: 0,
      perdu: 1,
      origine: 'defaut',
    };
    const r = F.etape(lecteur(data, null), [perdu], W, H, { prior });
    expect(r.pts[0].perdu).toBe(2);
    expect(r.pts[0].x).toBe(160);
  });
  it('acquisition lointaine : la boîte lue couvre la grande fenêtre (pastille à 60 px du gabarit)', () => {
    const R = fabrique(27);
    const data = image([{ x: 220, y: 80 }], R);
    const dej = { name: 'EIAS', side: 'D', x: 160, y: 80, origine: 'defaut' };
    const r = F.etape(lecteur(data, null), [dej], W, H, { prior });
    expect(r.pts[0].origine).toBe('pastille');
    expect(Math.hypot(r.pts[0].x - 220, r.pts[0].y - 80)).toBeLessThan(1.5);
    expect(r.boites.some((b) => b.x1 > 220)).toBe(true);
  });
  it('pastille au bord de la fenêtre de recherche : trouvée grâce à la marge de la boîte', () => {
    const R = fabrique(28);
    const data = image([{ x: 180, y: 80 }], R);
    const suivi = {
      name: 'EIAS',
      side: 'D',
      x: 160,
      y: 80,
      vx: 0,
      vy: 0,
      perdu: 0,
      origine: 'pastille',
    };
    const r = F.etape(lecteur(data, null), [suivi], W, H, { prior });
    expect(r.pts[0].perdu).toBe(0);
    expect(Math.hypot(r.pts[0].x - 180, r.pts[0].y - 80)).toBeLessThan(1);
  });
  it('acquisition ratée : « perdu » = ancien + 1, jamais le 8 artificiel ; position conservée', () => {
    const R = fabrique(22);
    const data = image([], R);
    const dej = { name: 'EIAS', side: 'D', x: 160, y: 80, origine: 'defaut', perdu: 0 };
    const r = F.etape(lecteur(data, null), [dej], W, H, { prior });
    expect(r.pts[0].perdu).toBe(1);
    expect(r.pts[0].x).toBe(160);
    expect(r.pts[0].origine).toBe('defaut');
    const r2 = F.etape(lecteur(data, null), r.pts, W, H, { prior });
    expect(r2.pts[0].perdu).toBe(2);
  });
  it('pastille masquée 3 images puis retrouvée à la suivante : voyant orange puis vert', () => {
    const R = fabrique(23);
    let pts = [
      { name: 'EIAS', side: 'D', x: 160, y: 80, vx: 0, vy: 0, perdu: 0, origine: 'pastille' },
    ];
    const pos = { x: 163, y: 82 };
    for (let n = 0; n < 3; n++)
      pts = F.etape(lecteur(image([], R), null), pts, W, H, { prior }).pts;
    expect(F.statut(pts[0])).toMatchObject({ etat: 'perdu', texte: 'perdu depuis 3 images' });
    expect(pts[0].x).toBe(160);
    pts = F.etape(lecteur(image([pos], R), null), pts, W, H, { prior }).pts;
    expect(F.statut(pts[0]).etat).toBe('suivi');
    expect(Math.hypot(pts[0].x - pos.x, pts[0].y - pos.y)).toBeLessThan(1.5);
  });
  it("un point main n'est jamais déplacé et les autres continuent d'être suivis", () => {
    const R = fabrique(24);
    const v = verite(10);
    let pts = defaut();
    pts[0] = { ...pts[0], x: 100, y: 100, origine: 'main' };
    for (let n = 0; n < 10; n++)
      pts = F.etape(lecteur(image(verite(n), R), null), pts, W, H, { prior }).pts;
    expect(pts[0]).toMatchObject({ x: 100, y: 100, origine: 'main' });
    expect(Math.hypot(pts[1].x - verite(9)[1].x, pts[1].y - verite(9)[1].y)).toBeLessThan(2);
    expect(v.length).toBe(6);
  });
  it('entrées jamais modifiées', () => {
    const R = fabrique(25);
    const pts = defaut();
    const avant = JSON.stringify(pts);
    F.etape(lecteur(image(verite(0), R), null), pts, W, H, { prior });
    expect(JSON.stringify(pts)).toBe(avant);
  });
  it('tous verrouillés : aucune lecture, points rendus tels quels', () => {
    const pts = defaut().map((p) => ({ ...p, origine: 'main' }));
    let lu = 0;
    const r = F.etape(
      () => {
        lu++;
        return null;
      },
      pts,
      W,
      H,
      { prior }
    );
    expect(lu).toBe(0);
    expect(r.pts).toEqual(pts);
    expect(r.boites).toEqual([]);
  });
  it('tous verrouillés : le bilan les compte comme verrouillés, aucune zone', () => {
    const pts = defaut().map((p) => ({ ...p, origine: 'main' }));
    const r = F.etape(() => null, pts, W, H, { prior });
    expect(r.bilan.verrouilles).toBe(6);
    expect(r.bilan.suivis).toBe(0);
    expect(r.boites).toEqual([]);
  });
  it('reporter : recopie DANS les objets existants (références conservées)', () => {
    const m = [{ name: 'A', side: 'D', x: null, y: null }];
    const ref = m[0];
    F.reporter(m, [
      { name: 'A', side: 'D', x: 5, y: 6, vx: 1, vy: 2, perdu: 0, origine: 'pastille' },
    ]);
    expect(m[0]).toBe(ref);
    expect(ref).toMatchObject({ x: 5, y: 6, vx: 1, vy: 2, perdu: 0, origine: 'pastille' });
    F.reporter(m, [{ name: 'A', side: 'D', x: 5, y: 6, perdu: 2 }]);
    expect('origine' in ref).toBe(false);
    expect(ref.perdu).toBe(2);
  });
});

describe('#272 lot 4 — trajectoire et relecture', () => {
  const trace = {
    hz: 60,
    frames: [0, 1, 2, 3].map((k) => [
      [10 * k, 20 * k, k === 2 ? 1 : 0, k === 2 ? 'defaut' : 'pastille'],
    ]),
  };
  it("relecture : l'image la plus proche de l'instant", () => {
    const m = [{ x: null, y: null }];
    expect(F.appliquer(trace, 0, m)).toBe(0);
    expect(m[0].x).toBe(0);
    expect(F.appliquer(trace, 1 / 60, m)).toBe(1);
    expect(m[0]).toMatchObject({ x: 10, y: 20, perdu: 0, origine: 'pastille' });
    F.appliquer(trace, 2.2 / 60, m);
    expect(m[0]).toMatchObject({ x: 20, perdu: 1, origine: 'defaut' });
    expect(F.appliquer(trace, 99, m)).toBe(3);
    expect(F.appliquer(trace, -5, m)).toBe(0);
  });
  it("la cadence de la trace règle l'index (120 Hz : deux fois plus fin)", () => {
    const m = [{ x: null, y: null }];
    expect(F.appliquer({ ...trace, hz: 120 }, 1 / 120, m)).toBe(1);
    expect(F.appliquer({ ...trace, hz: 30 }, 1 / 60, m)).toBe(1);
  });
  it("une image de trace sans origine efface l'origine du point", () => {
    const m = [{ x: 1, y: 1, origine: 'pastille' }];
    F.appliquer({ hz: 60, frames: [[[3, 4, 2, null]]] }, 0, m);
    expect('origine' in m[0]).toBe(false);
    expect(m[0]).toMatchObject({ x: 3, y: 4, perdu: 2 });
  });
  it('trace vide ou absente : aucun effet', () => {
    const m = [{ x: 1, y: 2 }];
    expect(F.appliquer(null, 1, m)).toBe(-1);
    expect(F.appliquer({ hz: 60, frames: [] }, 1, m)).toBe(-1);
    expect(F.appliquer({ hz: 0, frames: [[[1, 1, 0, null]]] }, 1, m)).toBe(-1);
    expect(m[0]).toEqual({ x: 1, y: 2 });
  });
  it("un point main n'est pas déplacé par la relecture", () => {
    const m = [{ x: 7, y: 7, origine: 'main' }];
    F.appliquer(trace, 3 / 60, m);
    expect(m[0]).toEqual({ x: 7, y: 7, origine: 'main' });
  });
  it('une image de trace garde x, y, perdu, origine de chaque point', () => {
    expect(
      F.imageTrace([
        { x: 1, y: 2, perdu: 0, origine: 'pastille' },
        { x: null, y: null },
      ])
    ).toEqual([
      [1, 2, 0, 'pastille'],
      [null, null, 0, null],
    ]);
  });
});

describe('#272 lot 4 — trajectoire enregistrée pendant le REC', () => {
  const pt = (k) => [[k, k * 2, 0, 'pastille']];
  const ech = (hz, n, dec = 0, saute = () => false) =>
    Array.from({ length: n }, (_, k) => k)
      .filter((k) => !saute(k))
      .map((k) => ({ t: 1000 + dec + k / hz, pts: pt(k) }));
  for (const hz of [30, 60, 120]) {
    it(`${hz} Hz : chaque image du clip reçoit l'échantillon de son instant`, () => {
      const r = F.depuisEch(ech(hz, 40), hz, 40);
      expect(r.frames).toHaveLength(40);
      expect(r.manquantes).toBe(0);
      r.frames.forEach((f, i) => expect(f).toEqual(pt(i)));
    });
  }
  it("le t = 0 du clip est la première image enregistrée, pas l'horloge de la page", () => {
    const r = F.depuisEch(ech(60, 20, 123456), 60, 20);
    expect(r.frames[0]).toEqual(pt(0));
    expect(r.frames[19]).toEqual(pt(19));
  });
  it('images sautées en direct : « non suivies » (null), jamais une position inventée', () => {
    const r = F.depuisEch(
      ech(60, 30, 0, (k) => k >= 10 && k <= 14),
      60,
      30
    );
    expect(r.manquantes).toBe(5);
    expect(r.frames[9]).toEqual(pt(9));
    for (let i = 10; i <= 14; i++) expect(r.frames[i]).toBeNull();
    expect(r.frames[15]).toEqual(pt(15));
  });
  it('un seul échantillon manquant : image non suivie, jamais copiée de sa voisine', () => {
    const un = F.depuisEch(
      ech(60, 30, 0, (k) => k === 12),
      60,
      30
    );
    expect(un.manquantes).toBe(1);
    expect(un.frames[12]).toBeNull();
    expect(un.frames[11]).toEqual(pt(11));
    expect(un.frames[13]).toEqual(pt(13));
  });
  it("un écart d'un quart de période est absorbé ; un clip plus long que le suivi finit par des images non suivies", () => {
    const e = ech(30, 10).map((x, k) => ({ ...x, t: x.t + (k % 2 ? 0.25 : -0.25) / 30 }));
    expect(F.depuisEch(e, 30, 10).manquantes).toBe(0);
    const long = F.depuisEch(ech(30, 10), 30, 20);
    expect(long.manquantes).toBeGreaterThanOrEqual(9);
    expect(long.frames[19]).toBeNull();
  });
  it('cadence du clip différente de celle du direct : choisit le plus proche', () => {
    const r = F.depuisEch(ech(60, 60), 30, 30);
    expect(r.manquantes).toBe(0);
    expect(r.frames[1]).toEqual(pt(2));
    expect(r.frames[10]).toEqual(pt(20));
  });
  it('trop peu de données : pas de trajectoire (repli sur le suivi du clip)', () => {
    expect(F.depuisEch([], 60, 10)).toBeNull();
    expect(F.depuisEch(ech(60, 1), 60, 10)).toBeNull();
    expect(F.depuisEch(ech(60, 10), 0, 10)).toBeNull();
    expect(F.depuisEch(ech(60, 10), 60, 0)).toBeNull();
    expect(F.depuisEch(null, 60, 10)).toBeNull();
  });
  it("l'instant d'une image : heure de capture, sinon de présentation, sinon de l'appel", () => {
    expect(F.instant(500, { captureTime: 100, presentationTime: 200 })).toBe(100);
    expect(F.instant(500, { presentationTime: 200 })).toBe(200);
    expect(F.instant(500, {})).toBe(500);
    expect(F.instant(500, null)).toBe(500);
    expect(F.instant(500, { captureTime: NaN, presentationTime: 200 })).toBe(200);
    expect(F.instant(500, { captureTime: 'x' })).toBe(500);
    expect(F.instant(500, { captureTime: 0 })).toBe(0);
    expect(F.instant(500, { presentationTime: NaN })).toBe(500);
    expect(F.instant(500, { presentationTime: 0 })).toBe(0);
  });
  it('la relecture saute une image non suivie sans casser les points', () => {
    const m = [{ x: 5, y: 5, origine: 'pastille', perdu: 0 }];
    const trace = { hz: 60, frames: [pt(1), null, pt(3)] };
    expect(F.appliquer(trace, 1 / 60, m)).toBe(1);
    expect(m[0]).toMatchObject({ x: 5, y: 5 });
    F.appliquer(trace, 2 / 60, m);
    expect(m[0]).toMatchObject({ x: 3, y: 6 });
  });
  it('câblage : le direct enregistre pendant le REC ; au stop le clip prend cette trajectoire, le suivi du clip est le repli', () => {
    expect(extraire(SRC, 'function _demarrerDirectVid')).toContain(
      'if (isRecording) _recEchantillons.push({ t: _instantImage(_now, meta) / 1000'
    );
    const t = extraire(SRC, 'function toggleRec');
    // remise à zéro AVANT mediaRec.start() (nouveau REC) et après usage (stop)
    expect(t.split('_recEchantillons=[]').length - 1).toBe(2);
    expect(t.indexOf('_recEchantillons=[]; // #272')).toBeLessThan(t.indexOf('mediaRec.start()'));
    expect(t).toContain('traj.frames.length>traj.manquantes');
    expect(t).toContain('_appliquerTrace(vidTrace,0,vidMarkers)');
    expect(t).toContain('_trajectoireDepuisEchantillons(_recEchantillons,hzClip,nClip)');
    expect(t).toContain("source:'direct'");
    expect(t).toContain('else _lancerSuiviClip(_recMarkers0||vidMarkers)');
  });
});

describe('#272 lot 4 — rattrapage des images non suivies', () => {
  // Trajectoire du direct avec trous, rattrapée sur les images synthétiques.
  async function essai(hz, n, trous) {
    const R = fabrique(900 + hz);
    const images = Array.from({ length: n }, (_, i) => image(verite(i, hz), R));
    const complete = await F.sequence({
      n,
      W,
      H,
      prior,
      pts0: defaut(),
      lire: async (i, b) => lecteur(images[i], null)(b),
    });
    const trace = { hz, n, frames: complete.frames.map((f, i) => (trous(i) ? null : f)) };
    const etat = { pts: defaut(), idx: -1 };
    const rempli = [];
    for (let i = 0; i < n; i++) {
      const r = F.rattraper(etat, trace, i, lecteur(images[i], null), W, H, prior);
      if (r.rempli) rempli.push(i);
    }
    return { trace, complete, rempli, etat };
  }
  for (const hz of [30, 60, 120]) {
    it(`${hz} Hz : les images non suivies sont complétées sur la vérité (écart < 2 px), les autres ne bougent pas`, async () => {
      const trous = (i) => i >= 10 && i <= 17;
      const { trace, complete, rempli } = await essai(hz, 30, trous);
      expect(rempli).toEqual([10, 11, 12, 13, 14, 15, 16, 17]);
      expect(F.nonSuivies(trace)).toBe(0);
      for (let i = 0; i < 30; i++) {
        const v = verite(i, hz);
        trace.frames[i].forEach((c, k) =>
          expect(Math.hypot(c[0] - v[k].x, c[1] - v[k].y)).toBeLessThan(2)
        );
        if (!trous(i)) expect(trace.frames[i]).toEqual(complete.frames[i]);
      }
    });
  }
  it("l'état suit image après image : départ suivi (petites fenêtres), long trou, mouvement qui s'éloigne", async () => {
    const hz = 30;
    const n = 50;
    const R = fabrique(321);
    const images = Array.from({ length: n }, (_, i) => image(verite(i, hz), R));
    const depart = verite(0, hz).map((p, k) => ({
      name: NOMS[k][0],
      side: NOMS[k][1],
      x: p.x,
      y: p.y,
      vx: 0,
      vy: 0,
      perdu: 0,
      origine: 'pastille',
    }));
    const trace = { hz, n, frames: Array.from({ length: n }, () => null) };
    trace.frames[0] = F.imageTrace(depart);
    trace.frames[5] = F.imageTrace(
      verite(5, hz).map((p, k) => ({ x: p.x, y: p.y, perdu: 0, origine: 'pastille' }))
    );
    const etat = { pts: depart.map((p) => ({ ...p })), idx: -1 };
    for (let i = 0; i < n; i++) {
      F.rattraper(etat, trace, i, lecteur(images[i], null), W, H, prior);
      expect(etat.idx).toBe(i);
    }
    expect(F.nonSuivies(trace)).toBe(0);
    for (const i of [6, 20, 35, 49]) {
      const v = verite(i, hz);
      trace.frames[i].forEach((c, k) => {
        expect(c[3]).toBe('pastille');
        expect(Math.hypot(c[0] - v[k].x, c[1] - v[k].y)).toBeLessThan(2);
      });
    }
    expect(
      etat.pts.every((p, k) => Math.hypot(p.x - verite(49, hz)[k].x, p.y - verite(49, hz)[k].y) < 2)
    ).toBe(true);
    expect(etat.pts[0].vx).not.toBe(0);
  });
  it("après une image déjà suivie, l'état est cette image (position, perdu, origine) et son indice", () => {
    const trace = { hz: 60, frames: [null, null, [[10, 20, 2, 'defaut']]] };
    const etat = {
      pts: [{ name: 'A', side: 'D', x: 0, y: 0, vx: 0, vy: 0, perdu: 0, origine: 'pastille' }],
      idx: -1,
    };
    F.rattraper(etat, trace, 2, () => null, W, H, prior);
    expect(etat.idx).toBe(2);
    expect(etat.pts[0]).toMatchObject({ x: 10, y: 20, perdu: 2, origine: 'defaut' });
    expect(etat.pts[0].vx).toBe(10 / 3);
    expect(etat.pts[0].vy).toBe(20 / 3);
  });
  it('trou au tout début : le suivi repart des points du départ du REC', async () => {
    const { trace } = await essai(60, 20, (i) => i < 4);
    expect(F.nonSuivies(trace)).toBe(0);
    expect(trace.frames[0].every((c) => c[3] === 'pastille')).toBe(true);
  });
  it("une image déjà suivie n'est pas relue (aucune lecture de pixels)", () => {
    const f = [[10, 20, 0, 'pastille']];
    const trace = { hz: 60, frames: [f] };
    let lu = 0;
    const r = F.rattraper(
      { pts: [{ name: 'A', side: 'D', x: 0, y: 0 }], idx: -1 },
      trace,
      0,
      () => {
        lu++;
        return null;
      },
      W,
      H,
      prior
    );
    expect(r.rempli).toBe(false);
    expect(lu).toBe(0);
  });
  it('indice hors trace : ignoré, la trace est intacte', () => {
    const trace = { hz: 60, frames: [null, null] };
    const etat = { pts: defaut(), idx: -1 };
    expect(F.rattraper(etat, trace, 5, () => null, W, H, prior).ignore).toBe(true);
    expect(F.rattraper(etat, trace, -1, () => null, W, H, prior).ignore).toBe(true);
    expect(F.rattraper(etat, null, 0, () => null, W, H, prior).ignore).toBe(true);
    expect(trace.frames).toEqual([null, null]);
  });
  it("pastille réellement absente dans l'image rattrapée : le point est « perdu », position conservée, pas inventée", async () => {
    const R = fabrique(5);
    const trace = { hz: 60, frames: [[[160, 80, 0, 'pastille']], null] };
    const etat = {
      pts: [{ name: 'A', side: 'D', x: 160, y: 80, vx: 0, vy: 0, perdu: 0, origine: 'pastille' }],
      idx: -1,
    };
    F.rattraper(etat, trace, 0, () => null, W, H, prior);
    const r = F.rattraper(etat, trace, 1, lecteur(image([], R), null), W, H, prior);
    expect(r.rempli).toBe(true);
    expect(trace.frames[1][0]).toEqual([160, 80, 1, 'defaut']);
  });
  it("l'état reprend la vitesse mesurée entre deux images suivies", () => {
    const modele = [{ name: 'A', side: 'D', x: 0, y: 0 }];
    const p = F.depuisImage(modele, [[110, 50, 0, 'pastille']], [{ x: 100, y: 50 }], 2);
    expect(p[0]).toMatchObject({ x: 110, y: 50, vx: 5, vy: 0, perdu: 0, origine: 'pastille' });
    const q2 = F.depuisImage(modele, [[110, 60, 0, 'pastille']], [{ x: 100, y: 50 }], 2);
    expect(q2[0]).toMatchObject({ vx: 5, vy: 5 });
    const q = F.depuisImage(modele, [[110, 50, 3, null]], null, 1);
    expect(q[0].vx).toBe(0);
    expect('origine' in q[0]).toBe(false);
    expect(F.depuisImage(modele, [null], null, 1)[0]).toEqual(modele[0]);
    expect(modele[0]).toEqual({ name: 'A', side: 'D', x: 0, y: 0 });
  });
  it('compte des images non suivies', () => {
    expect(F.nonSuivies({ frames: [null, [[1]], null] })).toBe(2);
    expect(F.nonSuivies(null)).toBe(0);
    expect(F.nonSuivies({ frames: [] })).toBe(0);
  });
  it('libellé du bouton pendant le rattrapage ; le suivi du clip garde la priorité', () => {
    expect(F.libelle({ rat: { restantes: 12 } }).texte).toBe('Rattrapage du suivi…');
    expect(F.libelle({ rat: { restantes: 3 }, seq: { i: 1, n: 2 } }).texte).toContain('Annuler');
    expect(F.libelle({ rat: { restantes: 3 }, trace: true }).texte).toContain('Rattrapage');
    expect(F.libelle({ direct: true, auto: true, rat: { restantes: 3 } }).texte).toBe('Suivi : ON');
  });
  it("bilan : un emplacement vide où le clip n'a aucune image n'est pas une image non suivie", () => {
    const f = [[1]];
    const trace = { frames: [f, null, f, null, null, f, null] };
    const vus = new Set([0, 2, 3, 5]);
    expect(F.bilan(trace, vus)).toEqual({ manquantes: 1, sansImage: 3 });
    expect(F.bilan(trace, new Set([0, 2, 5]))).toEqual({ manquantes: 0, sansImage: 4 });
    expect(F.bilan({ frames: [f, f] }, new Set([0, 1]))).toEqual({ manquantes: 0, sansImage: 0 });
    expect(F.bilan(trace, new Set([1, 3, 4, 6]))).toEqual({ manquantes: 4, sansImage: 0 });
    expect(F.bilan(trace, null)).toEqual({ manquantes: 0, sansImage: 4 });
    expect(F.bilan(null, new Set([0]))).toEqual({ manquantes: 0, sansImage: 0 });
  });
  it('câblage : lancé au stop quand des images manquent ; seconde vidéo cachée ; abandonné par un nouveau clip ou « Refaire »', () => {
    const rec = extraire(SRC, 'function toggleRec');
    expect(rec).toContain('if(traj.manquantes) _rattraperClip(_recMarkers0||vidMarkers)');
    expect(rec).toContain('_ratEnCours=null; vidTrace=null');
    const rel = extraire(SRC, 'function _relireClipPourRattrapage');
    expect(rel).toContain("document.createElement('video')");
    expect(rel).toContain('v.muted = true');
    expect(rel).toContain('_ratEnCours !== jeton || vidTrace !== trace');
    expect(rel).toContain('Math.round(meta.mediaTime * trace.hz)');
    expect(rel).toContain('requestVideoFrameCallback');
    expect(extraire(SRC, 'function toggleVAutoDetect')).toContain('_ratEnCours=null');
    const clip = extraire(SRC, 'async function _rattraperClip');
    expect(clip).toContain('passe < 3');
    expect(clip).toContain('if (!_imagesNonSuivies(trace)) return;');
    expect(clip).toContain('_bilanRattrapage(trace, vus)');
    expect(clip).toContain("' · complet'");
    expect(clip).toContain('images du clip non suivies');
    expect(clip).toContain('trace.manquantes = bilan.manquantes');
    expect(extraire(SRC, 'function _relireClipPourRattrapage')).toContain('vus.add(i)');
    expect(clip).toContain('if (!n) break;');
  });
});

describe("#272 — « Suivre » rapide d'un clip importé (lecture continue)", () => {
  it('pourcentage = emplacements déjà suivis / total', () => {
    const f = [[1]];
    expect(F.pct({ frames: [f, f, null, null] })).toBe(50);
    expect(F.pct({ frames: [null, null, null] })).toBe(0);
    expect(F.pct({ frames: [f, f] })).toBe(100);
    expect(F.pct({ frames: [f, null, null] })).toBe(33);
    expect(F.pct(null)).toBe(0);
    expect(F.pct({ frames: [] })).toBe(0);
  });
  it('libellé : suivi du clip = pourcentage + Annuler ; rattrapage du direct inchangé', () => {
    expect(F.libelle({ rat: { clip: true, pct: 42 } }).texte).toBe('Suivi 42 % — Annuler');
    expect(F.libelle({ rat: { clip: true, pct: 42 } }).classe).toBe('btn btn-red');
    expect(F.libelle({ rat: { clip: false, restantes: 3 } }).texte).toBe('Rattrapage du suivi…');
    expect(F.libelle({ rat: { clip: true, pct: 5 }, trace: true }).texte).toContain('Annuler');
  });
  it('câblage : lecture continue si requestVideoFrameCallback, sinon ancien parcours ; trace vide du clip ; bouton annule', () => {
    const l = extraire(SRC, 'async function _lancerSuiviClip');
    expect(l).toContain("typeof player.requestVideoFrameCallback === 'function' && player.src");
    expect(l).toContain("new Array(n).fill(null), source: 'clip'");
    expect(l).toContain('return _rattraperClip(');
    expect(l.indexOf('return _rattraperClip(')).toBeLessThan(l.indexOf('_suiviSequence({'));
    const t = extraire(SRC, 'function toggleVAutoDetect');
    expect(t).toContain("vidTrace.source==='clip'");
    expect(t.indexOf("vidTrace.source==='clip'")).toBeLessThan(
      t.indexOf('_lancerSuiviClip(vidMarkers)')
    );
    const c = extraire(SRC, 'async function _rattraperClip');
    expect(c).toContain("trace.source === 'clip'");
    expect(c).toContain('_appliquerTrace(trace, player.currentTime, vidMarkers)');
    expect(c).toContain('passe === 0 ? 1 : 0.75');
    expect(c).toContain('Math.max(2, Math.ceil(0.02 * trace.frames.length))');
    const r = extraire(SRC, 'function _relireClipPourRattrapage');
    expect(r).toContain('v.playbackRate = vitesse || 1');
    expect(r).toContain('/ (vitesse || 1) + 8');
  });
  it('suivre un clip sans suivi préalable : la trajectoire se remplit image par image, sans position inventée', () => {
    const R = fabrique(7);
    const n = 20;
    const trace = { hz: 30, n, frames: new Array(n).fill(null), source: 'clip' };
    const images = Array.from({ length: n }, (_, i) => image(verite(i, 30), R));
    const etat = { pts: defaut(), idx: -1 };
    // images 5 et 6 jamais présentées par l'écran : elles restent vides
    for (let i = 0; i < n; i++) {
      if (i === 5 || i === 6) continue;
      F.rattraper(etat, trace, i, lecteur(images[i], null), W, H, prior);
    }
    expect(F.nonSuivies(trace)).toBe(2);
    expect(trace.frames[5]).toBeNull();
    expect(trace.frames[6]).toBeNull();
    expect(F.pct(trace)).toBe(90);
    const vus = new Set(Array.from({ length: n }, (_, i) => i).filter((i) => i !== 5 && i !== 6));
    expect(F.bilan(trace, vus).manquantes).toBe(0);
  });
});

describe("#272 lot 4 — parcours d'une séquence", () => {
  async function parcours(hz, n, extra = {}) {
    const R = fabrique(40 + hz);
    const lus = [];
    const cache = {};
    const r = await F.sequence({
      n,
      W,
      H,
      prior,
      pts0: defaut(),
      // lire est appelé une fois PAR ZONE : l'image d'une position se fabrique une seule fois
      lire: async (i, b) => {
        if (!(i in cache)) {
          lus.push(i);
          cache[i] = image(verite(i, hz), R);
        }
        await Promise.resolve();
        return lecteur(cache[i], null)(b);
      },
      ...extra,
    });
    return { r, lus };
  }
  for (const hz of [30, 60, 120]) {
    it(`${hz} Hz : une ligne de trajectoire par image, points calés sur la vérité`, async () => {
      const n = 30;
      const { r, lus } = await parcours(hz, n);
      expect(r.annule).toBe(false);
      expect(r.frames).toHaveLength(n);
      expect(lus).toEqual(Array.from({ length: n }, (_, i) => i));
      for (let i = 3; i < n; i++) {
        const v = verite(i, hz);
        r.frames[i].forEach((f, k) => {
          expect(f[3]).toBe('pastille');
          expect(Math.hypot(f[0] - v[k].x, f[1] - v[k].y)).toBeLessThan(2);
        });
      }
    });
  }
  it('la séquence donne les mêmes positions que le pas à pas', async () => {
    const { r } = await parcours(60, 12);
    const R = fabrique(40 + 60);
    let pts = defaut();
    for (let i = 0; i < 12; i++)
      pts = F.etape(lecteur(image(verite(i, 60), R), null), pts, W, H, { prior }).pts;
    r.pts.forEach((p, k) => {
      expect(p.x).toBeCloseTo(pts[k].x, 6);
      expect(p.y).toBeCloseTo(pts[k].y, 6);
    });
  });
  it("annulation : s'arrête sans lire les images suivantes, rend ce qui est fait", async () => {
    let lu = 0;
    const { r, lus } = await parcours(60, 30, { annule: () => lu++ >= 5 });
    expect(r.annule).toBe(true);
    expect(r.frames).toHaveLength(5);
    expect(lus).toHaveLength(5);
  });
  it('progression : onImage appelé à chaque image avec ses points', async () => {
    const vus = [];
    await parcours(60, 6, { onImage: (i, pts) => vus.push([i, pts.length]) });
    expect(vus).toEqual([0, 1, 2, 3, 4, 5].map((i) => [i, 6]));
  });
  it('tous les points verrouillés : la trajectoire se remplit sans aucune lecture', async () => {
    let lu = 0;
    const r = await F.sequence({
      n: 4,
      W,
      H,
      prior,
      pts0: defaut().map((p) => ({ ...p, origine: 'main' })),
      lire: async () => {
        lu++;
      },
    });
    expect(lu).toBe(0);
    expect(r.frames).toHaveLength(4);
  });
  it('point masqué au milieu de la séquence : « perdu » dans la trajectoire puis retrouvé', async () => {
    const R = fabrique(77);
    const r = await F.sequence({
      n: 14,
      W,
      H,
      prior,
      pts0: defaut(),
      lire: async (i, b) => {
        const v = verite(i, 60);
        const visibles = i >= 6 && i <= 8 ? v.filter((_, k) => k !== 1) : v;
        return lecteur(image(visibles, R), null)(b);
      },
    });
    expect(r.frames[7][1][2]).toBeGreaterThan(0);
    expect(r.frames[8][1][2]).toBe(3 - 0);
    expect(r.frames[9][1][2]).toBe(0);
    expect(r.frames[9][1][3]).toBe('pastille');
    expect(
      Math.hypot(r.frames[9][1][0] - verite(9, 60)[1].x, r.frames[9][1][1] - verite(9, 60)[1].y)
    ).toBeLessThan(2);
  });
});

describe("#272 lot 4 — ajout d'un point sur une capture", () => {
  it("premier point à placer : d'abord un point jamais trouvé, sinon le premier perdu, jamais un point main", () => {
    expect(
      F.premier([
        { x: 1, y: 1 },
        { x: null, y: null },
      ])
    ).toBe(1);
    expect(
      F.premier([
        { x: 1, y: 1, perdu: 0 },
        { x: 2, y: 2, perdu: 2, origine: 'defaut' },
      ])
    ).toBe(1);
    expect(
      F.premier([
        { x: 1, y: 1, perdu: 3, origine: 'main' },
        { x: 2, y: 2, perdu: 0 },
      ])
    ).toBe(-1);
    expect(
      F.premier([
        { x: 1, y: 1, perdu: 1 },
        { x: null, y: null },
      ])
    ).toBe(1);
    expect(F.premier([])).toBe(-1);
  });
});

describe("#272 lot 4 — câblage de l'écran", () => {
  const HTML = readFileSync(join(RACINE, 'index.html'), 'utf8');
  it('plus de bouton « Caler les capteurs » ni « Auto : » ; « Suivre » et « Reprendre » présents', () => {
    expect(HTML).not.toContain('btn-vsnap');
    expect(HTML).not.toContain('Caler les capteurs');
    expect(HTML).not.toMatch(/Auto : (ON|OFF)/);
    expect(HTML).toMatch(/id="btn-vauto"[^>]*>Suivre</);
    expect(HTML).toContain('id="btn-vreprendre"');
  });
  it('la caméra vidéo démarre le suivi direct toute seule', () => {
    const t = extraire(SRC, 'async function toggleVCam');
    expect(t).toContain('vAutoDetect=true');
    expect(t).toContain('_demarrerDirectVid(player,vcanvas)');
    expect(extraire(SRC, 'function stopVCam')).toContain('_boucleVidId++');
  });
  it("le clip enregistré est suivi tout de suite, depuis les points du début de l'enregistrement", () => {
    const t = extraire(SRC, 'function toggleRec');
    expect(t).toContain('_recMarkers0=JSON.parse(JSON.stringify(vidMarkers))');
    expect(t).toContain('_lancerSuiviClip(_recMarkers0||vidMarkers)');
  });
  it('la capture garde une image SANS points, jamais persistée', () => {
    const t = extraire(SRC, 'function captureFrame');
    expect(t.indexOf('const brut=')).toBeGreaterThan(0);
    expect(t.indexOf('const brut=')).toBeLessThan(t.indexOf('drawOverlay(ctx,tmp'));
    expect(t).toContain('dataUrl, brut,');
    const brouillon = SRC.slice(
      SRC.indexOf('frames: capturedFrames.map((f) => _entreeBrouillon('),
      SRC.indexOf('frames: capturedFrames.map((f) => _entreeBrouillon(') + 260
    );
    expect(brouillon).not.toContain('brut');
  });
  it("choisir une capture l'affiche figée ; lecture, pas image et barre la libèrent", () => {
    expect(extraire(SRC, 'function selectFrame')).toContain('vidFigee=im');
    for (const f of ['function togglePlay', 'function stepFrame', 'function seekVid']) {
      const i = SRC.indexOf(f);
      expect(SRC.slice(i, SRC.indexOf('\n', i))).toContain('_liberFigee()');
    }
  });
  it('un glissé ne coupe plus le suivi ; un clic sans sélection pose le 1er point manquant ou perdu', () => {
    const t = extraire(SRC, 'function setupVidCanvas');
    expect(t).not.toContain('vAutoDetect=false');
    expect(t).toContain('_premierPointAPlacer(vidMarkers)');
    expect(extraire(SRC, 'function setupPhotoCanvas')).toContain(
      '_premierPointAPlacer(liveMarkers)'
    );
  });
  it('la liste des points affiche le voyant', () => {
    expect(extraire(SRC, 'function renderMkrList')).toContain('_statutPoint(m)');
  });
});
