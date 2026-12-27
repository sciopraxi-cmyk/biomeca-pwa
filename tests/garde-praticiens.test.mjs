// ═══════════════════════════════════════════════════════════════════
// Garde anti-perte des praticiens
// ═══════════════════════════════════════════════════════════════════
// Une liste de praticiens vide, envoyée une seule fois au cloud, efface le profil de tous les appareils.
// saveToSupabase refuse donc d'envoyer une liste vide si le compte en avait ; une copie de secours de la
// dernière liste non vide reste sur l'appareil ; « Restaurer mon profil » la remet en place.

import { describe, it, expect } from 'vitest';
import { fonction, SRC_BIOMECA as SRC } from './helpers/extraire-biomeca.mjs';

const FONCTIONS = [
  '_envoiPraticiensAutorise',
  '_praticiensSecoursEcrire',
  '_praticiensSecoursLire',
  'restaurerPraticiensSecours',
  'savePraticiens',
  'deletePraticien',
];

// Mini-navigateur : localStorage, alert, confirm, rendu ; saveToSupabase espionné.
function monde({ uid = 'u1', liste = [], dernierNb = null } = {}) {
  const stock = new Map();
  const env = {
    envois: [],
    alertes: [],
    stock,
  };
  const noyau = new Function(
    'env',
    'uid',
    'liste',
    'dernierNb',
    `
    const PRAT_SECOURS_BASE = 'bm4-praticiens-secours';
    let praticiens = liste;
    let _praticiensDernierNb = dernierNb === null ? liste.length : dernierNb;
    let _suppressionPraticienVoulue = false;
    const pwaUser = uid ? { id: uid } : null;
    const _scopedKey = (b) => (pwaUser ? b + ':' + pwaUser.id : null);
    const localStorage = {
      getItem: (k) => (env.stock.has(k) ? env.stock.get(k) : null),
      setItem: (k, v) => { env.stock.set(k, v); },
    };
    const alert = (m) => env.alertes.push(m);
    const confirm = () => true;
    const renderPratList = () => {}; const populatePratSelect = () => {}; const _hideSyncErrorBanner = () => {};
    // Espion : applique la même garde que saveToSupabase, et note ce qui part au cloud.
    function saveToSupabase() {
      if (!_envoiPraticiensAutorise(praticiens.length, _praticiensDernierNb, _suppressionPraticienVoulue)) { env.envois.push('REFUSE'); return; }
      env.envois.push(praticiens.map((p) => p.nom));
    }
    ${FONCTIONS.map((f) => fonction(f)).join(';\n')};
    return {
      save: savePraticiens, suppr: deletePraticien, restaurer: restaurerPraticiensSecours,
      lireSecours: _praticiensSecoursLire, ecrireSecours: _praticiensSecoursEcrire,
      liste: () => praticiens, vider: () => { praticiens = []; }, ajouter: (p) => praticiens.push(p),
      nbConnu: () => _praticiensDernierNb,
    };`
  )(env, uid, liste, dernierNb);
  return { env, ...noyau };
}
const P = (nom) => ({ id: nom, nom });

describe('Garde — décision d’envoi', () => {
  it('G1. Liste vide + compte qui en avait : refusé', () => {
    const { _envoiPraticiensAutorise: f } = new Function(
      `${fonction('_envoiPraticiensAutorise')}; return { _envoiPraticiensAutorise };`
    )();
    expect(f(0, 1, false)).toBe(false);
    expect(f(0, 12, false)).toBe(false);
  });
  it('G2. Autres cas autorisés : liste non vide, compte déjà vide, suppression voulue', () => {
    const { _envoiPraticiensAutorise: f } = new Function(
      `${fonction('_envoiPraticiensAutorise')}; return { _envoiPraticiensAutorise };`
    )();
    expect(f(1, 1, false)).toBe(true);
    expect(f(3, 0, false)).toBe(true);
    expect(f(0, 0, false)).toBe(true);
    expect(f(0, 1, true)).toBe(true);
  });
});

describe('Garde — comportement complet', () => {
  it('C1. Enregistrer un praticien : part au cloud, copie de secours écrite', () => {
    const m = monde({ liste: [] });
    m.ajouter(P('Dr A'));
    m.save();
    expect(m.env.envois).toEqual([['Dr A']]);
    expect(m.lireSecours()?.liste?.map((p) => p.nom)).toEqual(['Dr A']);
    expect(m.nbConnu()).toBe(1);
  });
  it('C2. Liste vidée par accident : l’envoi est REFUSÉ et la copie de secours reste', () => {
    const m = monde({ liste: [P('Dr A'), P('Dr B')] });
    m.save();
    m.vider();
    m.save();
    expect(m.env.envois).toEqual([['Dr A', 'Dr B'], 'REFUSE']);
    expect(m.lireSecours()?.liste?.map((p) => p.nom)).toEqual(['Dr A', 'Dr B']);
    expect(m.nbConnu()).toBe(2);
  });
  it('C3. « Restaurer mon profil » reconstitue la liste et l’envoie au cloud', () => {
    const m = monde({ liste: [P('Dr A')] });
    m.save();
    m.vider();
    m.save();
    m.restaurer();
    expect(m.liste().map((p) => p.nom)).toEqual(['Dr A']);
    expect(m.env.envois.at(-1)).toEqual(['Dr A']);
    expect(m.env.alertes.at(-1)).toContain('Profil restauré');
  });
  it('C4. Restaurer sans copie de secours : message, rien ne change', () => {
    const m = monde({ liste: [] });
    m.restaurer();
    expect(m.env.alertes).toEqual(['Aucune copie de secours sur cet appareil.']);
    expect(m.liste()).toEqual([]);
    expect(m.env.envois).toEqual([]);
  });
  it('C5. Supprimer le DERNIER praticien (confirmé) : la liste vide part, plus de blocage ensuite', () => {
    const m = monde({ liste: [P('Dr A')] });
    m.save();
    m.suppr(0);
    expect(m.env.envois.at(-1)).toEqual([]);
    expect(m.nbConnu()).toBe(0);
    m.save(); // plus rien à protéger
    expect(m.env.envois.at(-1)).toEqual([]);
  });
  it('C6. Supprimer un praticien parmi deux : l’autre reste, copie de secours à jour', () => {
    const m = monde({ liste: [P('Dr A'), P('Dr B')] });
    m.save();
    m.suppr(0);
    expect(m.env.envois.at(-1)).toEqual(['Dr B']);
    expect(m.lireSecours()?.liste?.map((p) => p.nom)).toEqual(['Dr B']);
  });
  it('C7. Copie de secours propre à chaque compte (clé scopée) ; sans compte, rien n’est écrit', () => {
    const a = monde({ uid: 'u1', liste: [P('Dr A')] });
    a.ecrireSecours();
    expect([...a.env.stock.keys()]).toEqual(['bm4-praticiens-secours:u1']);
    const b = monde({ uid: null, liste: [P('Dr A')] });
    b.ecrireSecours();
    expect(b.env.stock.size).toBe(0);
    expect(b.lireSecours()).toBe(null);
  });
  it('C8. Copie de secours illisible ou vide : ignorée', () => {
    const m = monde({ liste: [] });
    m.env.stock.set('bm4-praticiens-secours:u1', '{pas du json');
    expect(m.lireSecours()).toBe(null);
    m.env.stock.set('bm4-praticiens-secours:u1', JSON.stringify({ date: 'x', liste: [] }));
    expect(m.lireSecours()).toBe(null);
  });
  it('C9. Une liste vide n’écrase jamais la copie de secours', () => {
    const m = monde({ liste: [P('Dr A')] });
    m.ecrireSecours();
    m.vider();
    m.ecrireSecours();
    expect(m.lireSecours()?.liste).toHaveLength(1);
  });
});

describe('Garde — branchements dans le code', () => {
  it('B1. saveToSupabase : la garde est AVANT tout await (le drapeau de suppression reste valable)', () => {
    const corps = fonction('saveToSupabase');
    const garde = corps.indexOf('_envoiPraticiensAutorise(praticiens.length');
    expect(garde).toBeGreaterThan(0);
    expect(corps.slice(0, garde)).not.toContain('await');
    expect(corps).toContain('MSG_PRATICIENS_VIDES');
    // la garde STOPPE la sauvegarde : bannière puis return, avant le reste de la fonction
    expect(corps).toContain('_showSyncErrorBanner(MSG_PRATICIENS_VIDES);\n    return;\n  }');
  });
  it('B2. Le chargement fixe le nombre connu et écrit la copie de secours', () => {
    expect(SRC).toContain(
      '_praticiensDernierNb = praticiens.length;\n  if (praticiens.length) _praticiensSecoursEcrire();'
    );
    expect(SRC).toContain('else if (_praticiensSecoursLire()) {\n    _showSyncErrorBanner(');
    expect(SRC).toContain('une copie de secours existe sur cet appareil');
  });
  it('B3. L’écran Praticiens propose le bouton quand la liste est vide et qu’une copie existe', () => {
    expect(SRC).toContain('const sec = _praticiensSecoursLire();\n    el.innerHTML');
    expect(SRC).toContain('id="prat-secours-btn" onclick="restaurerPraticiensSecours()"');
  });
  it('B4. Seule deletePraticien lève le drapeau de suppression voulue (et le baisse après)', () => {
    expect((SRC.match(/_suppressionPraticienVoulue = true/g) || []).length).toBe(1);
    expect(fonction('deletePraticien')).toContain(
      'finally { _suppressionPraticienVoulue = false; }'
    );
  });
});
