import { describe, it, expect } from 'vitest';
import { charger } from './helpers/harnais-kfppa.mjs';

// ═══════════════════════════════════════════════════════════════════
// #272 — ZONE : la zone contraint détection ET calage ; cadrage automatique
// ═══════════════════════════════════════════════════════════════════
// Retour réel du praticien (28/11) : « Zone » laisse choisir la zone mais les
// capteurs restent EN DEHORS ; le calage ne s'accroche pas aux pastilles.
// Mesuré sur ses images (hors dépôt, patient visible) : les capteurs restaient au
// gabarit fixe (25 % / 75 % de l'IMAGE), le détecteur compact (seuil haut 232)
// manquait les pastilles non saturées (genou, pic ≈ 230 sur peau ≈ 125), et un
// écart vertical ≤ 2,5 refusait un dos réel (calcanéus rapprochés : 2,55).
// Ici : scènes synthétiques à fond PEAU (125-160), jamais noir.

const canevas = (w, h) => ({
  id: 'vid-canvas',
  width: w,
  height: h,
  style: {},
  getBoundingClientRect: () => ({ left: 0, top: 0, width: w, height: h }),
  getContext: () => ({ drawImage() {}, getImageData: () => ({ data: new Uint8ClampedArray(4) }) }),
});
// Image : fond peau, disques [cx, cy, rayon, pic], reflets [cx, cy, rayon, pic].
function scene(w, h, disques, fond = 125) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) (data.fill(fond, i * 4, i * 4 + 3), (data[i * 4 + 3] = 255));
  for (const [cx, cy, r, pic] of disques) {
    for (let y = Math.floor(cy - r - 1); y <= cy + r + 1; y++)
      for (let x = Math.floor(cx - r - 1); x <= cx + r + 1; x++) {
        const d = Math.hypot(x - cx, y - cy);
        if (d > r) continue;
        const v = Math.round(fond + (pic - fond) * (1 - (d / r) ** 2 * 0.5));
        const k = (y * w + x) * 4;
        data[k] = data[k + 1] = data[k + 2] = v;
      }
  }
  return { data, w, h };
}
function caler(test, W, H, disques, zone, surcharges = {}) {
  const env = charger({ persistance: true });
  env.poser({ test, zone });
  const t = env.TESTS[test];
  const mk = env.cloneMarkers(t.markers);
  env.detectMarkersAuto(null, canevas(W, H), mk, t.view, null);
  for (const [i, o] of Object.entries(surcharges)) Object.assign(mk[i], o);
  env.poser({
    marqueurs: mk,
    image: scene(W, H, disques),
    elements: { 'vid-el': { readyState: 4 }, 'vid-canvas': canevas(W, H) },
  });
  env.snapMarkersToReflectiveBlobs();
  return { env, apres: env.vid(), bilan: env.alertes().join('\n') };
}
const dansZone = (m, z) => m.x >= z.x && m.x <= z.x + z.w && m.y >= z.y && m.y <= z.y + z.h;
const W = 1280,
  H = 720;
// KFPPA face : hanche / genou / cheville de chaque jambe. Genoux NON saturés (pic 230).
const PASTILLES = [
  [680, 40, 4, 252],
  [680, 190, 3.2, 230],
  [675, 380, 4, 252],
  [790, 40, 4, 252],
  [785, 195, 3.2, 230],
  [776, 385, 4, 252],
];
const ZONE = { x: 590, y: 0, w: 300, h: 430 };

describe('#272 zone — gabarit rangé DANS la zone', () => {
  it('Z1. KFPPA, MLA, dos : avec une zone, tous les points par défaut sont dans la zone ; sans zone, gabarit inchangé', () => {
    for (const test of ['kfppa-marche', 'mla-marche', 'verrou']) {
      const env = charger({ persistance: true });
      env.poser({ test });
      const t = env.TESTS[test];
      const a = env.cloneMarkers(t.markers);
      env.poser({ zone: null });
      env.detectMarkersAuto(null, canevas(W, H), a, t.view, null);
      env.poser({ zone: ZONE });
      const b = env.cloneMarkers(t.markers);
      env.detectMarkersAuto(null, canevas(W, H), b, t.view, null);
      expect(
        b.every((m) => dansZone(m, ZONE)),
        test + ' : tous dans la zone'
      ).toBe(true);
      expect(
        a.every((m) => dansZone(m, ZONE)),
        test + ' : sans zone, gabarit plein cadre'
      ).toBe(false);
    }
  });
  it('Z2. facteur de zoom : zone petite → zoom élevé borné à 4 ; zone qui remplit l’image → 1 ; pas de 0,25', () => {
    const env = charger({ persistance: true });
    expect(env._zoomPourZone({ x: 0, y: 0, w: 100, h: 60 }, 1280, 720, 4)).toBe(4);
    expect(env._zoomPourZone({ x: 0, y: 0, w: 1280, h: 720 }, 1280, 720, 4)).toBe(1);
    expect(env._zoomPourZone({ x: 0, y: 0, w: 600, h: 400 }, 1280, 720, 4)).toBe(1.5);
    expect(env._zoomPourZone(null, 1280, 720, 4)).toBe(1);
    expect(env._zoomPourZone({ x: 0, y: 0, w: 0, h: 0 }, 1280, 720, 4)).toBe(1);
  });
});

describe('#272 zone — détection par contraste local', () => {
  it('C1. des pastilles NON saturées (pic 230 sur peau 125) sont trouvées dans la zone, 6/6 sur pastille', () => {
    const { apres } = caler('kfppa-marche', W, H, PASTILLES, ZONE);
    expect(apres.map((m) => m.origine)).toEqual(Array(6).fill('pastille'));
    PASTILLES.forEach(([x, y], k) => {
      expect(Math.hypot(apres[k].x - x, apres[k].y - y), apres[k].name).toBeLessThan(2);
    });
    expect(apres.every((m) => dansZone(m, ZONE))).toBe(true);
  }, 30000);
  it('C2. reflets gris, bouteille claire et grande tache dans la zone : ignorés, 6/6 inchangé', () => {
    const leurres = [
      [620, 90, 5, 195],
      [850, 120, 5, 190],
      [700, 300, 5, 200],
      [830, 330, 30, 240],
      [610, 420, 3, 185],
    ];
    const { apres } = caler('kfppa-marche', W, H, [...PASTILLES, ...leurres], ZONE);
    expect(apres.map((m) => m.origine)).toEqual(Array(6).fill('pastille'));
    PASTILLES.forEach(([x, y], k) =>
      expect(Math.hypot(apres[k].x - x, apres[k].y - y)).toBeLessThan(2)
    );
  }, 30000);
  it('C3. une pastille HORS zone n’est jamais prise : côté refusé, capteurs de ce côté restent dans la zone', () => {
    const horsZone = [[1100, 200, 4, 252]];
    const sansG = PASTILLES.slice(0, 3);
    const { apres, bilan } = caler('kfppa-marche', W, H, [...sansG, ...horsZone], ZONE);
    expect(apres.slice(0, 3).map((m) => m.origine)).toEqual(['pastille', 'pastille', 'pastille']);
    expect(apres.slice(3).map((m) => m.origine)).toEqual(['defaut', 'defaut', 'defaut']);
    expect(
      apres.every((m) => dansZone(m, ZONE)),
      'aucun capteur hors zone'
    ).toBe(true);
    expect(bilan).toMatch(/Côté G/);
  }, 30000);
  it('C4. sans zone, des taches en trop restent un REFUS (jamais de substitution d’identité, U0)', () => {
    const leurres = [
      [620, 90, 5, 235],
      [850, 120, 5, 235],
      [700, 300, 5, 235],
    ];
    const { apres, bilan } = caler('kfppa-marche', W, H, [...PASTILLES, ...leurres], null);
    expect(apres.filter((m) => m.origine === 'pastille').length).toBeLessThan(6);
    expect(bilan.length).toBeGreaterThan(0);
  }, 30000);
  it('C5. dos réel : calcanéus rapprochés (écarts 74/53/29, rapport 2,55) acceptés ; hanche+cheville+chaussure (454/59) toujours refusé', () => {
    const jambe = (x, ys) => ys.map((y) => [x, y, 4, 252]);
    const z = { x: 500, y: 0, w: 400, h: 700 };
    const ok = caler(
      'verrou',
      1280,
      720,
      [...jambe(751, [376, 450, 503, 532]), ...jambe(590, [338, 396, 450, 480])],
      z
    );
    expect(ok.apres.map((m) => m.origine)).toEqual(Array(8).fill('pastille'));
    const mauvais = caler(
      'verrou',
      1280,
      720,
      [...jambe(751, [100, 554, 613, 640]), ...jambe(590, [338, 396, 450, 480])],
      z
    );
    expect(mauvais.apres.slice(0, 4).map((m) => m.origine)).not.toContain('pastille');
  }, 30000);
  it('C6. MLA : 3 pastilles du pied + pastilles de l’autre jambe hors zone → FMHp/TN/CAp sur le pied', () => {
    const pied = [
      [628, 561, 4, 252],
      [717, 534, 4, 252],
      [783, 553, 4, 252],
    ];
    const autre = [
      [1219, 37, 4, 252],
      [1217, 120, 4, 252],
      [1190, 310, 4, 252],
    ];
    const z = { x: 590, y: 500, w: 290, h: 110 };
    const { apres } = caler('mla-marche', 1280, 720, [...pied, ...autre], z);
    const parNom = Object.fromEntries(apres.map((m) => [m.name, m]));
    expect([parNom.FMHp.x, parNom.FMHp.y].map(Math.round)).toEqual([628, 561]);
    expect([parNom.TN.x, parNom.TN.y].map(Math.round)).toEqual([717, 534]);
    expect([parNom.CAp.x, parNom.CAp.y].map(Math.round)).toEqual([783, 553]);
  }, 30000);
});

describe('#272 zone — cas qui isolent chaque règle (sabotages survivants)', () => {
  it('R1. capteurs laissés hors zone (état précédent) : le calage les RAMÈNE dans la zone même si le côté est refusé', () => {
    const horsZone = {
      0: { x: 100, y: 100, origine: 'pastille' },
      3: { x: 1200, y: 600, origine: 'defaut' },
    };
    const { apres } = caler('kfppa-marche', W, H, PASTILLES.slice(0, 3), ZONE, horsZone);
    expect(
      apres.slice(3).every((m) => dansZone(m, ZONE)),
      'côté G refusé : capteurs dans la zone'
    ).toBe(true);
    expect(apres.slice(3).map((m) => m.origine)).toEqual(['defaut', 'defaut', 'defaut']);
  }, 30000);
  it('R2. un point posé à la main (verrou) hors zone n’est PAS déplacé', () => {
    const { apres } = caler('kfppa-marche', W, H, PASTILLES, ZONE, {
      3: { x: 1200, y: 600, origine: 'main' },
    });
    expect([apres[3].x, apres[3].y]).toEqual([1200, 600]);
  }, 30000);
  it('R3. deux jeux également alignés : REFUS plutôt que choix au hasard', () => {
    // côté D : 3 pastilles vraies + 3 autres en colonne parallèle de même pic, mêmes écarts
    const jumelles = [
      [640, 40, 4, 252],
      [640, 190, 4, 252],
      [640, 380, 4, 252],
      [700, 40, 4, 252],
      [700, 190, 4, 252],
      [700, 380, 4, 252],
    ];
    const z = { x: 590, y: 0, w: 300, h: 430 };
    const { apres, bilan } = caler(
      'kfppa-marche',
      W,
      H,
      [
        ...jumelles.slice(0, 3),
        ...jumelles.slice(3),
        [790, 40, 4, 252],
        [785, 195, 4, 252],
        [776, 385, 4, 252],
      ],
      { x: 560, y: 0, w: 400, h: 430 }
    );
    expect(apres.slice(0, 3).map((m) => m.origine)).not.toContain('pastille');
    expect(bilan).toMatch(/Côté D/);
  }, 30000);
  it('R4. deux jeux alignés : la pastille réfléchissante (pic 252) l’emporte sur un reflet gris (pic 200)', () => {
    const vrais = [
      [660, 40, 4, 252],
      [660, 190, 4, 252],
      [660, 380, 4, 252],
    ];
    const reflets = [
      [700, 55, 4, 205],
      [700, 205, 4, 205],
      [700, 395, 4, 205],
    ];
    const z = { x: 590, y: 0, w: 150, h: 430 };
    const { apres } = caler('kfppa-marche', W, H, [...vrais, ...reflets, [790, 40, 4, 252]], z);
    vrais.forEach(([x, y], k) =>
      expect(Math.hypot(apres[k].x - x, apres[k].y - y)).toBeLessThan(2)
    );
  }, 30000);
  it('R5. une tache FAIBLE (pic 150 sur fond 125) et un point de 1-2 px ne sont pas des pastilles', () => {
    const faibles = [
      [760, 120, 4, 150],
      [820, 300, 1, 255],
      [850, 60, 1.2, 255],
    ];
    const { apres } = caler('kfppa-marche', W, H, [...PASTILLES.slice(0, 5), ...faibles], ZONE);
    expect(apres.slice(3, 5).map((m) => m.origine)).not.toContain('pastille'); // côté G : 2 vraies + leurres ignorés = 2 taches pour 3 points : refus
    expect(apres.slice(0, 3).map((m) => m.origine)).toEqual(['pastille', 'pastille', 'pastille']);
  }, 30000);
  it('R6. une grande tache claire (r = 30) n’est pas une pastille : elle ne complète pas un côté auquel il manque un point', () => {
    const { apres } = caler(
      'kfppa-marche',
      W,
      H,
      [...PASTILLES.slice(0, 5), [830, 300, 30, 240]],
      ZONE
    );
    expect(apres.slice(3).map((m) => m.origine)).not.toContain('pastille');
  }, 30000);
});

describe('#272 zone — détecteur par contraste et choix aligné, en direct (sans calage)', () => {
  const env = charger({ persistance: true });
  const detecter = (disques, fond = 125) => {
    const img = scene(200, 120, disques, fond);
    return env._detectPastillesContraste(img.data, 200, 120, {});
  };
  it('D1. pastille de 8 px détectée, centre exact', () => {
    const r = detecter([[100, 60, 4, 250]]);
    expect(r).toHaveLength(1);
    expect(Math.hypot(r[0].x - 100, r[0].y - 60)).toBeLessThan(1);
  });
  it('D2. excès de clarté < 30 (pic 150 sur 125) : ignoré ; excès ≥ 30 : détecté', () => {
    expect(detecter([[100, 60, 4, 150]])).toHaveLength(0);
    expect(detecter([[100, 60, 4, 215]])).toHaveLength(1);
    // tache LARGE et peu contrastée (pic 168 sur fond 140, r = 6) : au-dessus de lumMin (150) mais excès < 30 → ignorée
    expect(detecter([[100, 60, 6, 168]], 140)).toHaveLength(0);
    expect(detecter([[100, 60, 6, 215]], 140)).toHaveLength(1);
  });
  it('D3. tache de 1-2 px : ignorée (bruit, pixel chaud)', () => {
    expect(detecter([[100, 60, 1, 255]])).toHaveLength(0);
  });
  it('D4. grande tache claire (r = 30, > 200 px²) : ignorée', () => {
    expect(detecter([[100, 60, 30, 245]])).toHaveLength(0);
  });
  it('D6. rondeur : une ellipse allongée en diagonale (3×8, boîte carrée, remplissage correct) est ignorée, un disque est gardé', () => {
    const W2 = 200,
      H2 = 120;
    const img = scene(W2, H2, [[40, 60, 4, 250]]);
    const c = Math.SQRT1_2;
    for (let y = 0; y < H2; y++)
      for (let x = 0; x < W2; x++) {
        const dx = x - 140,
          dy = y - 60;
        const u = dx * c + dy * c,
          v = -dx * c + dy * c;
        if ((u / 8) ** 2 + (v / 3) ** 2 <= 1) {
          const k = (y * W2 + x) * 4;
          img.data[k] = img.data[k + 1] = img.data[k + 2] = 250;
        }
      }
    const r = env._detectPastillesContraste(img.data, W2, H2, {});
    expect(r.map((t) => Math.round(t.x))).toEqual([40]); // le disque seul ; l'ellipse (x = 140) est écartée
    expect(r[0].ronde).toBeGreaterThan(0.9);
  });
  it('D5. _choisirAlignes : à alignement égal, le jeu au pic le plus clair l’emporte ; jeux identiques = refus', () => {
    const b = (x, y, pic) => ({ x, y, size: 30, contraste: 80, pic });
    const vrais = [b(100, 40, 252), b(100, 200, 252), b(100, 380, 252)];
    const reflets = [b(140, 40, 200), b(140, 200, 200), b(140, 380, 200)];
    const sel = env._choisirAlignes([...reflets, ...vrais], 3, 200, false);
    expect(sel.map((t) => t.pic)).toEqual([252, 252, 252]);
    const jumeaux = [b(140, 40, 252), b(140, 200, 252), b(140, 380, 252)];
    expect(env._choisirAlignes([...jumeaux, ...vrais], 3, 200, false)).toBeNull();
  });
});

describe('#272 zone — la zone borne aussi le SUIVI', () => {
  const SRC = (async () =>
    (await import('node:fs')).readFileSync(new URL('../js/biomeca.js', import.meta.url), 'utf8'))();
  it('Z3. le suivi du direct, du rattrapage et du parcours transmet la zone (lecture du code)', async () => {
    const src = await SRC;
    expect(src).toContain('{ prior, zone: _zoneVidCourante(), cote: _coteVid(W) }');
    expect(src).toContain('prior, zone: _zoneVidCourante(),');
    expect(src).toContain('W, H, prior, _zoneVidCourante(), _coteVid(W));');
    expect(src).toContain('_boitesSuivi(pts, cfg.W, cfg.H, prior, cfg.zone || null)');
  });
  it('Z4. le gabarit du vidéo suit la zone, relue à chaque appel', async () => {
    const src = await SRC;
    expect(src).toContain('_getMarkerPriorPositions(currentTestId, W, H, _zoneVidCourante())');
    expect(src).toContain('_cadrerSurZone(vidSnapZone);');
    expect(src).toContain('_rendreCadrage();');
  });
});
