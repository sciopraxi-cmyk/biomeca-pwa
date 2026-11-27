import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { RACINE } from './helpers/mirror-diff.mjs';

// #272 lot 0bis — cadence réelle de la caméra : demandée (jusqu'à 120 Hz),
// lue sur la piste, affichée, et qui cale le pas image par image.
const SRC = readFileSync(join(RACINE, 'js/biomeca.js'), 'utf8');
const HTML = readFileSync(join(RACINE, 'index.html'), 'utf8');
function extraire(src, m) {
  const i = src.indexOf(m);
  const j = src.indexOf('\n}', i);
  if (i < 0 || j < 0) throw new Error('extraction impossible : ' + m);
  return src.slice(i, j + 2);
}
const NOMS = [
  'function _arrondirCadence',
  'function _contraintesCamera',
  'function _infoCamera',
  'function _libelleCamera',
  'function _avisCameraLente',
  'function _pasImage',
  'function _debitEnregistrement',
  'function _cadenceDepuisTemps',
  'function _afficherCadence',
  'function _sonderCadenceVideo',
  'function _optionsEnregistrement',
  'function stepFrame',
];
function monter() {
  const els = {};
  const doc = {
    getElementById(id) {
      return (els[id] = els[id] || { textContent: '', style: {} });
    },
  };
  // stepFrame est écrit sur une ligne : extraction jusqu'à la fin de ligne
  const corps = NOMS.map((n) => {
    if (n === 'function stepFrame') {
      const i = SRC.indexOf(n);
      return SRC.slice(i, SRC.indexOf('\n', i));
    }
    return extraire(SRC, n);
  }).join('\n');
  const f = new Function(
    'document',
    'let vidHzInfo=null, vidStream=null, libere=0;\nfunction _liberFigee(){ libere++; }\n' +
      corps +
      '\nreturn { arrondir:_arrondirCadence, contraintes:_contraintesCamera, info:_infoCamera, libelle:_libelleCamera, avis:_avisCameraLente, pas:_pasImage, debit:_debitEnregistrement, depuisTemps:_cadenceDepuisTemps, afficher:_afficherCadence, sonder:_sonderCadenceVideo, options:_optionsEnregistrement, step:stepFrame, set:(h,s)=>{vidHzInfo=h;vidStream=s;}, get:()=>vidHzInfo, libere:()=>libere };'
  );
  return { ...f(doc), els };
}
const piste = (s) => ({ getSettings: () => s });

describe('#272 lot 0bis — cadence caméra', () => {
  it('demande la meilleure cadence (120) et la définition en « ideal », jamais « exact » ni « min »', () => {
    const { contraintes } = monter();
    for (const sel of ['', 'abc']) {
      const v = contraintes(sel).video;
      expect(v.frameRate).toEqual({ ideal: 120 });
      expect(v.width).toEqual({ ideal: 1920 });
      expect(v.height).toEqual({ ideal: 1080 });
    }
    expect(contraintes('abc').video.deviceId).toEqual({ exact: 'abc' });
    expect(contraintes('').video.facingMode).toBe('environment');
    expect(contraintes('').audio).toBe(false);
  });
  it("arrondit aux paliers 24/30/60/120 (à 5 %), garde les autres valeurs, refuse l'absurde", () => {
    const { arrondir } = monter();
    expect(arrondir(23.976)).toBe(24);
    expect(arrondir(29.97)).toBe(30);
    expect(arrondir(59.94)).toBe(60);
    expect(arrondir(119.88)).toBe(120);
    expect(arrondir(15)).toBe(15);
    expect(arrondir(24.9)).toBe(24);
    expect(arrondir(59)).toBe(60);
    expect(arrondir(125)).toBe(120);
    expect(arrondir(480)).toBe(480);
    expect(arrondir(600)).toBeNull();
    expect(arrondir(90)).toBe(90);
    expect(arrondir(0)).toBeNull();
    expect(arrondir(undefined)).toBeNull();
    expect(arrondir(NaN)).toBeNull();
    expect(arrondir(5000)).toBeNull();
  });
  it('lit la cadence réellement obtenue sur la piste, 30 « estimée » si elle est absente', () => {
    const { info } = monter();
    expect(info(piste({ width: 1920, height: 1080, frameRate: 60 }))).toEqual({
      w: 1920,
      h: 1080,
      hz: 60,
      estimee: false,
    });
    expect(info(piste({ width: 1280, height: 720, frameRate: 119.9 })).hz).toBe(120);
    const sans = info(piste({ width: 640, height: 480 }));
    expect(sans.hz).toBe(30);
    expect(sans.estimee).toBe(true);
    expect(info(null, 800, 600)).toEqual({ w: 800, h: 600, hz: 30, estimee: true });
    expect(info(piste({ frameRate: 60 }), 1920, 1080).w).toBe(1920);
  });
  it('affiche « Caméra : 1920×1080 à 60 Hz »', () => {
    const { libelle } = monter();
    expect(libelle({ w: 1920, h: 1080, hz: 60, estimee: false })).toBe(
      'Caméra : 1920×1080 à 60 Hz'
    );
    expect(libelle({ w: 1280, h: 720, hz: 120, estimee: false })).toBe(
      'Caméra : 1280×720 à 120 Hz'
    );
    expect(libelle({ w: 640, h: 480, hz: 30, estimee: true })).toBe(
      'Caméra : 640×480 à 30 Hz (estimée)'
    );
    expect(libelle({ w: 0, h: 0, hz: 30, estimee: true })).toBe('Caméra : 30 Hz (estimée)');
  });
  it('avis de caméra lente : sous 30 Hz mesurés seulement, jamais pour 30/60/120 ni une cadence estimée', () => {
    const { avis } = monter();
    expect(avis({ hz: 15, estimee: false })).toMatch(/Caméra lente \(15 Hz\)/);
    expect(avis({ hz: 24, estimee: false })).toMatch(/24 Hz/);
    for (const hz of [30, 60, 120]) expect(avis({ hz, estimee: false })).toBe('');
    expect(avis({ hz: 30, estimee: true })).toBe('');
    expect(avis({ hz: 10, estimee: true })).toBe('');
    expect(avis(null)).toBe('');
  });
  it("l'avis est non bloquant : un bandeau qui apparaît et disparaît, pas de alert", () => {
    const { afficher, els } = monter();
    afficher('vid', { hz: 15, estimee: false });
    expect(els['vid-cadence-avis'].style.display).toBe('');
    expect(els['vid-cadence-avis'].textContent).not.toBe('');
    afficher('vid', { hz: 60, estimee: false });
    expect(els['vid-cadence-avis'].style.display).toBe('none');
    expect(
      SRC.slice(SRC.indexOf('function _avisCameraLente'), SRC.indexOf('function _pasImage'))
    ).not.toMatch(/alert\(|confirm\(/);
    expect(HTML).toContain('id="vid-cadence-avis"');
    expect(HTML).toContain('id="ph-cadence-avis"');
  });
  it('le pas image vaut 1/cadence réelle (30, 60, 120), 1/30 si inconnue', () => {
    const { pas } = monter();
    expect(pas(30)).toBeCloseTo(1 / 30, 9);
    expect(pas(60)).toBeCloseTo(1 / 60, 9);
    expect(pas(120)).toBeCloseTo(1 / 120, 9);
    expect(pas(59.94)).toBeCloseTo(1 / 60, 9);
    expect(pas(undefined)).toBeCloseTo(1 / 30, 9);
    expect(pas(null)).toBeCloseTo(1 / 30, 9);
  });
  it("stepFrame avance d'une image de la cadence réelle et reste dans [0, durée]", () => {
    const m = monter();
    const lecteur = { currentTime: 1, duration: 10, pause() {} };
    m.els['vid-el'] = lecteur;
    for (const hz of [30, 60, 120]) {
      m.set({ hz }, null);
      lecteur.currentTime = 1;
      m.step(1);
      expect(lecteur.currentTime).toBeCloseTo(1 + 1 / hz, 9);
      m.step(-1);
      expect(lecteur.currentTime).toBeCloseTo(1, 9);
    }
    expect(m.libere()).toBeGreaterThan(0); // un pas image quitte la capture affichée
    m.set(null, null);
    lecteur.currentTime = 1;
    m.step(1);
    expect(lecteur.currentTime).toBeCloseTo(1 + 1 / 30, 9);
    lecteur.currentTime = 0;
    m.step(-1);
    expect(lecteur.currentTime).toBe(0);
    lecteur.currentTime = 10;
    m.step(1);
    expect(lecteur.currentTime).toBe(10);
  });
  it('vidéo lue : la cadence vient de la médiane des écarts entre images', () => {
    const { depuisTemps } = monter();
    const serie = (hz, n = 12) => Array.from({ length: n }, (_, k) => k / hz);
    expect(depuisTemps(serie(30))).toBe(30);
    expect(depuisTemps(serie(60))).toBe(60);
    expect(depuisTemps(serie(120))).toBe(120);
    const sautee = serie(60);
    sautee[5] += 0.002;
    expect(depuisTemps(sautee)).toBe(60);
    const doublon = [0, 0, 0, 0, 1 / 30, 1 / 30, 1 / 30, 2 / 30, 2 / 30, 3 / 30];
    expect(depuisTemps(doublon)).toBe(30);
    expect(depuisTemps([0, 0.03])).toBeNull();
    expect(depuisTemps([])).toBeNull();
  });
  it("sonde passive : relève 12 images puis fixe la cadence et l'affiche ; une seule fois", () => {
    const m = monter();
    let n = 0;
    let rappel = null;
    let inscriptions = 0;
    const lecteur = {
      videoWidth: 1920,
      videoHeight: 1080,
      requestVideoFrameCallback(cb) {
        if (n === 0) inscriptions++;
        rappel = cb;
      },
    };
    m.sonder(lecteur);
    m.sonder(lecteur);
    expect(inscriptions).toBe(1);
    for (; n < 12; n++) {
      const cb = rappel;
      rappel = null;
      cb(0, { mediaTime: n / 120 });
    }
    expect(m.get().hz).toBe(120);
    expect(m.els['vid-info'].textContent).toBe('1920×1080 · 120 Hz');
    expect(rappel).toBeNull();
    monter().sonder({}); // sans requestVideoFrameCallback : sans effet
  });
  it("débit d'enregistrement : proportionnel à partir de 60 Hz, plafonné ; défaut en dessous", () => {
    const { debit, options, set } = monter();
    expect(debit(1920, 1080, 30)).toBe(0);
    expect(debit(1920, 1080, 24)).toBe(0);
    expect(debit(1920, 1080, 60)).toBe(Math.round(1920 * 1080 * 60 * 0.07));
    expect(debit(1920, 1080, 120)).toBe(
      debit(1920, 1080, 60) * 2 > 25000000 ? 25000000 : debit(1920, 1080, 60) * 2
    );
    expect(debit(3840, 2160, 120)).toBe(25000000);
    expect(debit(0, 0, 120)).toBe(0);
    set({ w: 1920, h: 1080, hz: 120 }, null);
    expect(options().videoBitsPerSecond).toBeGreaterThan(8e6);
    set({ w: 1920, h: 1080, hz: 30 }, null);
    expect(options()).toEqual({});
    set(null, null);
    expect(options()).toEqual({});
  });
  it('les deux caméras (vidéo et photo) utilisent les contraintes de cadence et affichent le libellé', () => {
    const vc = extraire(SRC, 'async function toggleVCam');
    const ph = extraire(SRC, 'async function toggleCam');
    for (const t of [vc, ph]) {
      expect(t).toContain('_contraintesCamera(selCam)');
      expect(t).toContain('_libelleCamera(');
      expect(t).toContain('_afficherCadence(');
    }
    expect(SRC).not.toMatch(/dir\/30\)/);
  });
});
