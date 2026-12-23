// ═══════════════════════════════════════════════════════════
// Bilan ostéopathie, lot O1 : logique pure (STarT Back, drapeaux rouges, âge,
// rappels légaux), cycle de vie (création, archive, abandon, suppression) et
// câblage dans index.html / biomeca.js / service-worker. Données FICTIVES.
// ═══════════════════════════════════════════════════════════
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { RACINE } from './helpers/mirror-diff.mjs';
import { SRC_BIOMECA, fonction } from './helpers/extraire-biomeca.mjs';

// OSTEO_SRC : outillage de sabotage (copie mutée hors dépôt). Jamais défini dans la suite normale.
const SRC = readFileSync(process.env.OSTEO_SRC || join(RACINE, 'js/bilan-osteo.js'), 'utf8');
const lire = (f) => readFileSync(join(RACINE, f), 'utf8');

function monter(globales = {}) {
  const journal = { nav: [], save: [], reduc: [], confirm: [], alert: [], acces: [], render: 0 };
  const ctx = {
    patients: [],
    currentPatient: null,
    window: { _accessLevel: 'full' },
    document: { getElementById: () => null, querySelectorAll: () => [] },
    crypto: { randomUUID: () => 'uuid-fictif' },
    _intentionalReduction: false,
    reponseConfirm: true,
    savePatients() {
      journal.save.push(ctx._intentionalReduction);
    },
    nav(id) {
      journal.nav.push(id);
    },
    selectPatient(p) {
      ctx.currentPatient = p;
      ctx.currentOpenedBilanOsteoIdx = null;
    },
    confirm(m) {
      journal.confirm.push(m);
      return ctx.reponseConfirm;
    },
    alert(m) {
      journal.alert.push(m);
    },
    showAccessRestrictedModal(x) {
      journal.acces.push(x);
    },
    renderPatientList() {
      journal.render++;
    },
    ...globales,
  };
  vm.createContext(ctx);
  vm.runInContext(SRC, ctx);
  return { ctx, journal };
}
const { ctx: C } = monter();
const run = (code, ctx = C) => vm.runInContext(code, ctx);
const fx = (o) => JSON.stringify(o);
const sb = (d) => run(`_osteoStartBack(${fx(d)})`);

describe('STarT Back : score et risque (réponses saisies d’après la feuille officielle)', () => {
  const tous = (v1_8, v9) => {
    const d = {};
    for (let k = 1; k <= 8; k++) d['os_sbt_' + k] = v1_8[k - 1];
    d.os_sbt_9 = v9;
    return d;
  };
  it('tout à zéro : total 0, risque faible', () => {
    const r = sb(tous(['0', '0', '0', '0', '0', '0', '0', '0'], '0'));
    expect(r).toMatchObject({ total: 0, sous: 0, complet: true, risque: 'faible' });
  });
  it('total 3 = faible, même si les 3 points sont psychosociaux', () => {
    const r = sb(tous(['0', '0', '0', '0', '1', '1', '1', '0'], '0'));
    expect(r).toMatchObject({ total: 3, sous: 3, risque: 'faible' });
  });
  it('total ≥ 4 et sous-score ≤ 3 : moyen', () => {
    const r = sb(tous(['1', '1', '1', '0', '1', '0', '0', '0'], '0'));
    expect(r).toMatchObject({ total: 4, sous: 1, risque: 'moyen' });
  });
  it('sous-score ≥ 4 (items 5 à 9) : élevé', () => {
    const r = sb(tous(['0', '0', '0', '0', '1', '1', '1', '1'], '0'));
    expect(r).toMatchObject({ total: 4, sous: 4, risque: 'eleve' });
  });
  it('item 9 : « beaucoup » et « extrêmement » comptent 1, « modérément » non', () => {
    const base = ['0', '0', '0', '0', '0', '0', '0', '0'];
    expect(sb(tous(base, '2')).total).toBe(0);
    expect(sb(tous(base, '3')).total).toBe(1);
    expect(sb(tous(base, '4')).total).toBe(1);
    expect(sb(tous(base, '3')).sous).toBe(1);
  });
  it('items 1 à 4 ne comptent pas dans le sous-score', () => {
    const r = sb(tous(['1', '1', '1', '1', '0', '0', '0', '0'], '0'));
    expect(r).toMatchObject({ total: 4, sous: 0, risque: 'moyen' });
  });
  it('incomplet : aucun risque affiché, nombre de réponses exact', () => {
    const r = sb({ os_sbt_1: '1', os_sbt_5: '1', os_sbt_9: '4' });
    expect(r).toMatchObject({ repondus: 3, complet: false, risque: null });
    expect(sb({})).toMatchObject({ repondus: 0, risque: null });
  });
  it('8 réponses sur 9 : toujours incomplet, aucun risque', () => {
    const d = {};
    for (let k = 1; k <= 8; k++) d['os_sbt_' + k] = '1';
    expect(sb(d)).toMatchObject({ repondus: 8, complet: false, risque: null });
  });
  it('valeurs hors échelle ignorées', () => {
    expect(sb({ os_sbt_1: '2', os_sbt_9: '7' }).repondus).toBe(0);
  });
});

describe('STarT Back : texte français officiel affiché', () => {
  const textes = run('OSTEO_SBT_TEXTES');
  it('9 questions, chacune non vide, la 9e avec cinq réponses dont « Un peu »', () => {
    expect(textes.length).toBe(9);
    expect(textes.every((x) => x.length > 20)).toBe(true);
    expect(textes[0]).toMatch(/mal de dos s’est propagé/);
    expect(textes[8]).toMatch(/à quel point votre mal de dos/);
    expect(SRC).toMatch(/\['1', 'Un peu'\]/);
    expect(SRC).not.toMatch(/Légèrement/);
  });
  it('les 9 lignes de la page utilisent ces textes', () => {
    expect(SRC).toMatch(/OSTEO_SBT_TEXTES\[k - 1\]/);
    expect(SRC).toMatch(/OSTEO_SBT_TEXTES\[8\]/);
  });
});

describe('Drapeaux rouges : bandeau, urgences, combinaisons', () => {
  const rf = (d) => run(`_osteoDrapeauxRouges(${fx(d)})`);
  it('13 drapeaux, identifiants uniques, 5 à évaluer en priorité', () => {
    const defs = run('OSTEO_DRAPEAUX_ROUGES');
    expect(defs.length).toBe(13);
    expect(new Set(defs.map((f) => f.id)).size).toBe(13);
    expect(
      defs
        .filter((f) => f.urgent)
        .map((f) => f.id)
        .sort()
    ).toEqual(['cauda', 'cephalee', 'neuro', 'thorax', 'vasc']);
  });
  it('aucun coché : « non passée en revue » tant que la case n’est pas cochée', () => {
    expect(rf({})).toMatchObject({ n: 0, niveau: 'info' });
    expect(rf({}).message).toMatch(/non passée en revue/);
    const r = rf({ os_rf_revu: true });
    expect(r).toMatchObject({ n: 0, niveau: 'ok' });
    expect(r.message).toMatch(/Aucun drapeau rouge relevé/);
  });
  it('un seul drapeau : orientation à envisager + valeur diagnostique faible', () => {
    const r = rf({ os_rf_cancer: true });
    expect(r).toMatchObject({ n: 1, urgents: 0, niveau: 'rouge' });
    expect(r.message).toMatch(/1 drapeau rouge relevé/);
    expect(r.message).toMatch(/valeur diagnostique faible/);
  });
  it('plusieurs drapeaux dont un prioritaire : combinaisons + priorité', () => {
    const r = rf({ os_rf_cancer: true, os_rf_cauda: true });
    expect(r).toMatchObject({ n: 2, urgents: 1, niveau: 'rouge' });
    expect(r.message).toMatch(/2 drapeaux rouges/);
    expect(r.message).toMatch(/1 est à évaluer en priorité/);
    expect(r.message).toMatch(/combinaisons/);
  });
  it('seul `true` compte (chaîne ou 1 ignorés)', () => {
    expect(rf({ os_rf_cancer: 'true', os_rf_poids: 1, os_rf_cortico: false }).n).toBe(0);
  });
});

describe('Âge, rappels légaux, PSFS', () => {
  const ref = '2026-12-22T12:00:00';
  const age = (ddn) => run(`_osteoAgeInfo(${fx(ddn)}, new Date('${ref}'))`);
  it('âge en mois et en ans, mineur, nourrisson', () => {
    expect(age('1985-06-15')).toMatchObject({ ans: 41, mineur: false, nourrisson6: false });
    expect(age('2026-10-01')).toMatchObject({ mois: 2, mineur: true, nourrisson6: true });
    expect(age('2026-06-22')).toMatchObject({ mois: 6, nourrisson6: false }); // 6 mois pile : plus nourrisson < 6 mois
    expect(age('2026-06-23')).toMatchObject({ mois: 5, nourrisson6: true });
  });
  it('majorité : 17 ans la veille des 18 ans, majeur le jour même', () => {
    expect(age('2008-12-23')).toMatchObject({ ans: 17, mineur: true });
    expect(age('2008-12-22')).toMatchObject({ ans: 18, mineur: false });
  });
  it('date absente, invalide ou future : null', () => {
    expect(age('')).toBeNull();
    expect(age('15/06/1985')).toBeNull();
    expect(age('2027-01-01')).toBeNull();
    expect(age(undefined)).toBeNull();
  });
  it('rappels : proposés d’après la fiche, jamais cochés à la place du praticien', () => {
    const r = (d, a) => run(`_osteoRappelsLegaux(${fx(d)}, ${fx(a)})`);
    const nourr = { mois: 3, ans: 0, mineur: true, nourrisson6: true };
    // Un nourrisson est aussi mineur : les deux rappels, chacun levé par SA case.
    expect(r({}, nourr).map((x) => x.id)).toEqual(['nourrisson', 'mineur']);
    expect(r({ os_nourrisson6: true }, nourr).map((x) => x.id)).toEqual(['mineur']);
    expect(r({ os_mineur: true }, nourr).map((x) => x.id)).toEqual(['nourrisson']);
    expect(r({ os_nourrisson6: true, os_mineur: true }, nourr)).toEqual([]);
    const mineur = { mois: 120, ans: 10, mineur: true, nourrisson6: false };
    expect(r({}, mineur).map((x) => x.id)).toEqual(['mineur']);
    expect(r({ os_mineur: true }, mineur)).toEqual([]);
    expect(r({}, { mois: 480, ans: 40, mineur: false, nourrisson6: false })).toEqual([]);
    expect(r({}, null)).toEqual([]);
  });
  it('PSFS : moyenne des notes saisies, arrondie à 0,1, null sans note', () => {
    const m = (d) => run(`_osteoPsfsMoyenne(${fx(d)})`);
    expect(m({})).toBeNull();
    expect(m({ os_psfs_1_score: '4', os_psfs_2_score: '7' })).toBe(5.5);
    expect(m({ os_psfs_1_score: '0', os_psfs_2_score: '', os_psfs_3_score: '10' })).toBe(5);
    expect(m({ os_psfs_1_score: '1', os_psfs_2_score: '1', os_psfs_3_score: '2' })).toBe(1.3);
  });
});

describe('Contenu réel du bilan et pré-remplissage', () => {
  const du = (d) => run(`_osteoADuContenu(${fx(d)})`);
  it('la date du jour, le type et l’identifiant ne sont pas une saisie', () => {
    expect(du({})).toBe(false);
    expect(du({ id: 'x', os_date_consult: '2026-12-22', os_type_consult: 'initiale' })).toBe(false);
    expect(du({ os_motif: '   ', os_consent_ok: false })).toBe(false);
  });
  it('une vraie saisie est détectée (texte, case cochée, radio)', () => {
    expect(du({ os_motif: 'Lombalgie' })).toBe(true);
    expect(du({ os_consent_ok: true })).toBe(true);
    expect(du({ os_cervical: 'absent' })).toBe(true);
  });
  it('pré-remplissage : seulement les champs jamais saisis ; « effacé » est respecté', () => {
    const pre = (d, p, t) => run(`_osteoPrefill(${fx(d)}, ${fx(p)}, ${fx(t)}, '2026-12-22')`);
    const p = {
      medecinTraitant: 'Dr Fictif',
      antecedents: 'Entorse',
      metier: 'Menuisier',
      sport: 'Tennis',
    };
    expect(pre({}, p, 'initial')).toEqual({
      os_date_consult: '2026-12-22',
      os_type_consult: 'initiale',
      os_medecin: 'Dr Fictif',
      os_atcd_medicaux: 'Entorse',
      os_travail: 'Menuisier',
      os_activite: 'Tennis',
    });
    expect(pre({}, p, 'controle').os_type_consult).toBe('suivi');
    expect(pre({ os_medecin: '', os_travail: 'Autre' }, p, 'initial')).not.toHaveProperty(
      'os_medecin'
    );
    expect(pre({ os_medecin: '', os_travail: 'Autre' }, p, 'initial')).not.toHaveProperty(
      'os_travail'
    );
    expect(pre({ os_date_consult: '2026-01-02' }, null, 'initial')).not.toHaveProperty(
      'os_date_consult'
    );
  });
});

describe('Cycle de vie du bilan (création, archive, abandon, suppression)', () => {
  const patient = (extra = {}) => ({
    id: 'p1',
    nom: 'Fictif',
    prenom: 'Lea',
    ddn: '1985-06-15',
    ...extra,
  });

  it('création : bilan vide « en cours », sauvegarde volontaire, ouverture de la page', () => {
    const { ctx, journal } = monter();
    ctx.patients = [patient()];
    run("creerBilanOsteo(0, 'initial')", ctx);
    const p = ctx.patients[0];
    expect(p.currentBilanOsteoSousType).toBe('initial');
    expect(p.bilanDataOsteo).toEqual({});
    expect(journal.nav).toEqual(['pg-osteo']);
    expect(journal.save).toEqual([true]); // _intentionalReduction levé PENDANT l’écriture
    expect(ctx._intentionalReduction).toBe(false);
    expect(journal.confirm).toEqual([]);
  });
  it('type inconnu : ramené à « initial »', () => {
    const { ctx } = monter();
    ctx.patients = [patient()];
    run("creerBilanOsteo(0, 'n-importe-quoi')", ctx);
    expect(ctx.patients[0].currentBilanOsteoSousType).toBe('initial');
    run("creerBilanOsteo(0, 'controle')", ctx);
    expect(ctx.patients[0].currentBilanOsteoSousType).toBe('controle');
  });
  it('abonnement non complet : rien n’est créé, fenêtre d’accès affichée', () => {
    const { ctx, journal } = monter();
    ctx.patients = [patient()];
    ctx.window._accessLevel = 'readonly';
    run("creerBilanOsteo(0, 'initial')", ctx);
    expect(ctx.patients[0].currentBilanOsteoSousType).toBeUndefined();
    expect(journal.acces).toEqual(['create_bilan']);
    expect(journal.nav).toEqual([]);
    expect(journal.save).toEqual([]);
  });
  it('nouveau bilan avec un bilan en cours rempli : confirmation, puis archive « Ostéo Initial »', () => {
    const { ctx, journal } = monter();
    ctx.patients = [
      patient({ currentBilanOsteoSousType: 'initial', bilanDataOsteo: { os_motif: 'Lombalgie' } }),
    ];
    ctx.reponseConfirm = false;
    run("creerBilanOsteo(0, 'controle')", ctx);
    expect(ctx.patients[0].bilansOsteo).toBeUndefined();
    expect(ctx.patients[0].bilanDataOsteo.os_motif).toBe('Lombalgie');
    expect(journal.nav).toEqual([]);
    ctx.reponseConfirm = true;
    run("creerBilanOsteo(0, 'controle')", ctx);
    const p = ctx.patients[0];
    expect(p.bilansOsteo.map((b) => [b.label, b.type])).toEqual([['Ostéo Initial', 'initial']]);
    expect(p.bilansOsteo[0].bilanDataOsteo.os_motif).toBe('Lombalgie');
    expect(p.bilanDataOsteo).toEqual({});
    expect(p.currentBilanOsteoSousType).toBe('controle');
  });
  it('bilan en cours sans saisie réelle : remplacé sans question ni archive vide', () => {
    const { ctx, journal } = monter();
    ctx.patients = [
      patient({
        currentBilanOsteoSousType: 'initial',
        bilanDataOsteo: { id: 'x', os_date_consult: '2026-12-22', os_type_consult: 'initiale' },
      }),
    ];
    run("creerBilanOsteo(0, 'initial')", ctx);
    expect(journal.confirm).toEqual([]);
    expect(ctx.patients[0].bilansOsteo).toBeUndefined();
  });
  it('finaliser : refusé sans saisie réelle ; sinon archive, numérotation Initial puis Contrôle N', () => {
    const { ctx, journal } = monter();
    ctx.patients = [
      patient({
        currentBilanOsteoSousType: 'initial',
        bilanDataOsteo: { os_date_consult: '2026-12-22' },
      }),
    ];
    run('finalizeBilanOsteo(0)', ctx);
    expect(journal.alert.length).toBe(1);
    expect(ctx.patients[0].bilansOsteo).toBeUndefined();
    const p = ctx.patients[0];
    p.bilanDataOsteo = { os_motif: 'A' };
    run('finalizeBilanOsteo(0)', ctx);
    p.currentBilanOsteoSousType = 'controle';
    p.bilanDataOsteo = { os_motif: 'B' };
    run('finalizeBilanOsteo(0)', ctx);
    p.currentBilanOsteoSousType = 'controle';
    p.bilanDataOsteo = { os_motif: 'C' };
    run('finalizeBilanOsteo(0)', ctx);
    expect(p.bilansOsteo.map((b) => b.label)).toEqual([
      'Ostéo Initial',
      'Ostéo Contrôle 1',
      'Ostéo Contrôle 2',
    ]);
    expect(p.bilansOsteo.map((b) => b.bilanDataOsteo.os_motif)).toEqual(['A', 'B', 'C']);
    expect(p.currentBilanOsteoSousType).toBeUndefined();
    expect(p.bilanDataOsteo).toEqual({});
  });
  it('l’archive est une copie : modifier le bilan courant ne la touche pas', () => {
    const { ctx } = monter();
    const donnees = { os_motif: 'A', os_psfs_1_act: 'Marcher' };
    ctx.patients = [patient({ currentBilanOsteoSousType: 'initial', bilanDataOsteo: donnees })];
    run('finalizeBilanOsteo(0)', ctx);
    donnees.os_motif = 'MODIFIÉ';
    expect(ctx.patients[0].bilansOsteo[0].bilanDataOsteo.os_motif).toBe('A');
  });
  it('abandonner : annulé = intact ; confirmé = vidé, sans archive', () => {
    const { ctx } = monter();
    ctx.patients = [
      patient({ currentBilanOsteoSousType: 'initial', bilanDataOsteo: { os_motif: 'A' } }),
    ];
    ctx.reponseConfirm = false;
    run('abandonnerBilanOsteo(0)', ctx);
    expect(ctx.patients[0].bilanDataOsteo.os_motif).toBe('A');
    ctx.reponseConfirm = true;
    run('abandonnerBilanOsteo(0)', ctx);
    expect(ctx.patients[0].bilanDataOsteo).toEqual({});
    expect(ctx.patients[0].currentBilanOsteoSousType).toBeUndefined();
    expect(ctx.patients[0].bilansOsteo).toBeUndefined();
  });
  it('supprimer une archive : confirmation obligatoire, écriture volontaire', () => {
    const { ctx, journal } = monter();
    ctx.patients = [
      patient({
        bilansOsteo: [
          { label: 'Ostéo Initial', date: '22/12/2026', bilanDataOsteo: { os_motif: 'A' } },
        ],
      }),
    ];
    ctx.reponseConfirm = false;
    run('supprimerBilanOsteo(0, 0)', ctx);
    expect(ctx.patients[0].bilansOsteo.length).toBe(1);
    ctx.reponseConfirm = true;
    run('supprimerBilanOsteo(0, 0)', ctx);
    expect(ctx.patients[0].bilansOsteo.length).toBe(0);
    expect(journal.save).toEqual([true]);
  });
  it('ouvrir une archive : copie profonde, plus de « en cours », garde si un bilan en cours est rempli', () => {
    const { ctx, journal } = monter();
    const arch = {
      label: 'Ostéo Initial',
      date: '22/12/2026',
      bilanDataOsteo: { os_motif: 'Archive' },
    };
    ctx.patients = [
      patient({
        bilansOsteo: [arch],
        currentBilanOsteoSousType: 'controle',
        bilanDataOsteo: { os_motif: 'En cours' },
      }),
    ];
    ctx.reponseConfirm = false;
    run('ouvrirBilanOsteo(0, 0)', ctx);
    expect(ctx.patients[0].bilanDataOsteo.os_motif).toBe('En cours');
    expect(journal.nav).toEqual([]);
    ctx.reponseConfirm = true;
    run('ouvrirBilanOsteo(0, 0)', ctx);
    expect(ctx.patients[0].bilanDataOsteo.os_motif).toBe('Archive');
    expect(ctx.patients[0].bilanDataOsteo).not.toBe(arch.bilanDataOsteo);
    expect(ctx.patients[0].currentBilanOsteoSousType).toBeUndefined();
    expect(run('currentOpenedBilanOsteoIdx', ctx)).toBe(0);
    expect(journal.nav).toEqual(['pg-osteo']);
  });
  it('ouvrir le bilan en cours (indice null) : aucune confirmation, aucune perte', () => {
    const { ctx, journal } = monter();
    ctx.patients = [
      patient({ currentBilanOsteoSousType: 'initial', bilanDataOsteo: { os_motif: 'A' } }),
    ];
    run('ouvrirBilanOsteo(0, null)', ctx);
    expect(journal.confirm).toEqual([]);
    expect(ctx.patients[0].bilanDataOsteo.os_motif).toBe('A');
    expect(journal.nav).toEqual(['pg-osteo']);
  });
  it('sauvegarde : refusée avant chargement de la page (ne jamais écraser par un DOM vide) et en mode consultation', () => {
    const el = (charge) => ({ dataset: { monte: '1', charge } });
    for (const [charge, consult] of [
      ['0', false],
      ['1', true],
    ]) {
      const { ctx, journal } = monter({
        document: { getElementById: () => el(charge), querySelectorAll: () => [] },
      });
      ctx.currentPatient = patient({ bilanDataOsteo: { os_motif: 'A' } });
      if (consult) ctx._modeConsultation = true;
      run('saveOsteoBilan(true)', ctx);
      expect(journal.save).toEqual([]);
      expect(ctx.currentPatient.bilanDataOsteo).toEqual({ os_motif: 'A' });
    }
  });
});

describe('Câblage (index.html, biomeca.js, service worker, eslint)', () => {
  const html = lire('index.html');
  const sw = lire('service-worker.js');
  it('page #pg-osteo claire, script chargé après biomeca.js, mis en cache hors ligne', () => {
    expect(html).toMatch(/<div class="page page-claire" id="pg-osteo">/);
    expect(html).toContain(
      '<script src="js/biomeca.js"></script>\n<script src="js/bilan-osteo.js"></script>'
    );
    expect(html.match(/<script src="js\/bilan-osteo\.js"><\/script>/g).length).toBe(1);
    expect(sw).toMatch(/'\.\/js\/bilan-osteo\.js'/);
    expect(lire('eslint.config.js')).toMatch(/'js\/bilan-osteo\.js'/);
  });
  it('la carte Ostéopathie a deux boutons actifs et plus de « Bientôt disponible »', () => {
    expect(SRC_BIOMECA).toMatch(/creerBilanOsteo\(\$\{i\},'initial'\)/);
    expect(SRC_BIOMECA).toMatch(/creerBilanOsteo\(\$\{i\},'controle'\)/);
    expect(SRC_BIOMECA).not.toMatch(/Bientôt disponible/);
  });
  it('création bloquée en lecture seule : le bouton est dans la liste de applyReadOnlyUI', () => {
    expect(fonction('applyReadOnlyUI')).toMatch(/\[onclick\*="creerBilanOsteo"\]/);
  });
  it('nav : capture-avant-quitter, entrée de page, onglet Patients, en-tête', () => {
    const nav = fonction('nav');
    expect(nav).toMatch(/_leavingId === 'pg-osteo'[^\n]*saveOsteoBilan\(true\)/);
    expect(nav).toMatch(/id === 'pg-osteo'[^\n]*_osteoOuvrirPage\(\)/);
    expect(nav).toMatch(/'pg-osteo':'tn-patients'/);
    expect(nav).toMatch(/id==='pg-osteo'\) \{\s*setTimeout\(_updateBilanHeaders/);
    expect(fonction('_updateBilanHeaders')).toMatch(/osteo-patient-info/);
    expect(fonction('_bilanHeaderText')).toMatch(/kind==='osteo'/);
  });
  it('autosave : routage « osteo » et saisie sous #pg-osteo', () => {
    expect(fonction('_lancerSauvegardeAutomatique')).toMatch(
      /flavor === 'osteo'[^\n]*saveOsteoBilan\(true\)/
    );
    expect(SRC_BIOMECA).toMatch(/closest\('#pg-osteo'\)/);
    expect(SRC_BIOMECA).toMatch(/inOsteo \? 'osteo'/);
  });
  it('verrouillage d’inactivité ET reconnexion sauvegardent aussi le bilan ostéo (une ligne chacun)', () => {
    expect(SRC_BIOMECA).toMatch(
      /activeId === 'pg-osteo' && typeof saveOsteoBilan === 'function'\) saveOsteoBilan\(true\)/
    );
    expect(SRC_BIOMECA).toMatch(
      /\n {4}else if \(id === 'pg-osteo' && typeof saveOsteoBilan === 'function'\) saveOsteoBilan\(true\)/
    );
  });
  it('selectPatient remet l’archive ouverte à zéro ; la garde de richesse compte les archives ostéo', () => {
    expect(fonction('selectPatient')).toMatch(/currentOpenedBilanOsteoIdx = null/);
    expect(SRC_BIOMECA).toMatch(/n \+= p\.bilansOsteo\?\.length \|\| 0/);
  });
  it('largeur commune 1100 px', () => {
    expect(lire('css/biomeca.css')).toMatch(/#pg-osteo > div:first-child \{ max-width:1100px/);
  });
  it('aucun dialogue bloquant à l’ouverture ou au chargement de la page (seuls les gestes destructeurs confirment)', () => {
    const ouvrir =
      fonction_osteo('_osteoOuvrirPage') +
      fonction_osteo('loadOsteoBilan') +
      fonction_osteo('saveOsteoBilan', true);
    expect(ouvrir).not.toMatch(/\b(confirm|alert)\(/);
    // saveOsteoBilan peut alerter UNIQUEMENT quand silent est faux et qu'aucun patient n'est choisi (ligne de garde)
  });
  it('aucune couleur en dur dans le bloc CSS du bilan ostéo (hors blanc sur aplat d’identité)', () => {
    const css = lire('css/biomeca.css');
    const debut = css.indexOf('Bilan ostéopathie — lot O1');
    const bloc = css.slice(debut, css.indexOf('Refonte « premium »', debut));
    expect(bloc.length).toBeGreaterThan(1000);
    const durs = (bloc.match(/#[0-9a-fA-F]{3,8}\b/g) || []).filter(
      (c) => c.toLowerCase() !== '#fff'
    );
    expect(durs).toEqual([]);
    expect(bloc).not.toMatch(/\brgba?\(/);
  });
});

function fonction_osteo(nom, sansGarde) {
  const i = SRC.indexOf('function ' + nom + '(');
  if (i < 0) throw new Error('fonction absente : ' + nom);
  const fin = SRC.indexOf('\n}\n', i) + 2;
  let corps = SRC.slice(i, fin);
  if (sansGarde) corps = corps.replace(/if \(!currentPatient\) \{[^}]*\}/, '');
  return corps;
}
