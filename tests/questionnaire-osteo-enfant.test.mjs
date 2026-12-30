// Questionnaire d'anamnèse OSTÉO de l'ENFANT (O5) : modèle, liste blanche SQL, choix du type, intégration, rapport. Données FICTIVES.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as M from '../patient/questionnaire-modele.mjs';
import { fonction } from './helpers/extraire-biomeca.mjs';

const lire = (f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const SQL = lire('supabase/migrations/portail-questionnaire-osteo-enfant.sql');
const A2 = lire('supabase/migrations/portail-questionnaire-a2-validation.sql');
const BIO = lire('js/biomeca.js');

describe('modèle osteo_enfant', () => {
  const qs = M.questionsDe('osteo_enfant');
  const cles = qs.map((x) => x.cle);
  it('existe, clés uniques, pas de question propre à l’adulte', () => {
    expect(M.modeleDe('osteo_enfant')).not.toBeNull();
    expect(new Set(cles).size).toBe(cles.length);
    for (const c of ['metier_txt', 'position', 'osteo_grossesse', 'sport_pratique'])
      expect(cles).not.toContain(c);
  });
  it('toutes les clés sont connues de la liste blanche SQL (nouvelle ou commune)', () => {
    const connue = (c) => SQL.includes("'" + c + "'") || A2.includes("'" + c + "'");
    for (const c of cles) expect(connue(c), c).toBe(true);
  });
  it('contenu validé par Joël : 8 sections, naissance, développement, signes à signaler', () => {
    const titres = M.modeleDe('osteo_enfant').map((s) => s.titre);
    expect(titres).toEqual([
      'Pourquoi consultez-vous ?',
      'Grossesse et naissance',
      'Développement',
      'Sa santé',
      'Douleur',
      'Son quotidien',
      'Signes à nous signaler',
      'Pour votre praticien',
    ]);
    for (const c of [
      'terme_sa',
      'age_marche_mois',
      'enf_vaccins',
      'enf_orl_txt',
      'enf_ecrans_txt',
      'osteo_alertes',
    ])
      expect(cles).toContain(c);
    const motifs = qs.find((x) => x.cle === 'motif').options.map((o) => o.v);
    for (const v of ['pleurs_coliques', 'reflux', 'tete_plate', 'torticolis', 'enuresie', 'chute'])
      expect(motifs).toContain(v);
    expect(qs.find((x) => x.cle === 'osteo_alertes').options).toHaveLength(10);
  });
  it('rien n’est masqué selon l’âge (choix 1 : on laisse comme ça)', () => {
    for (const c of ['enf_grossesse_txt', 'terme_sa', 'enf_motricite_txt', 'age_marche_mois']) {
      expect(qs.find((x) => x.cle === c).si).toBeUndefined();
    }
  });
  it('nettoyage : bornes et valeurs inconnues', () => {
    const r = M.nettoyerReponses('osteo_enfant', {
      osteo_motif_txt: ' Torticolis ',
      motif: ['torticolis', 'inconnu'],
      terme_sa: 39,
      age_marche_mois: 99,
      enf_vaccins: 'oui',
      douleur: 'non',
      eva: 4,
      osteo_alertes: ['fievre', 'x'],
    });
    expect(r).toMatchObject({
      osteo_motif_txt: 'Torticolis',
      motif: ['torticolis'],
      terme_sa: 39,
      enf_vaccins: 'oui',
      osteo_alertes: ['fievre'],
    });
    expect(r.age_marche_mois).toBeUndefined();
    expect(r.eva).toBeUndefined();
  });
  it('message d’accueil parent avec « appelez le 15 »', () => {
    expect(lire('patient/patient.js')).toMatch(
      /osteo_enfant[\s\S]{0,400}votre enfant[\s\S]{0,300}appelez le 15/
    );
  });
});

describe('SQL', () => {
  it('4e type, mineur + RDV ostéo = osteo_enfant, visible tout de suite', () => {
    expect(SQL).toMatch(/CHECK \(type IN \('adulte', 'enfant', 'osteo', 'osteo_enfant'\)\)/);
    expect(SQL).toMatch(
      /IF p_type = 'osteo' THEN v_type := CASE WHEN v_type = 'adulte' THEN 'osteo' ELSE 'osteo_enfant' END; END IF;/
    );
    expect(SQL).toMatch(/CASE WHEN v_type IN \('osteo','osteo_enfant'\) OR p_rdv IS NULL/);
    expect(SQL).toMatch(/p_type NOT IN \('adulte','enfant','osteo','osteo_enfant'\)/);
  });
  it('les clés enfant ne sont acceptées que pour osteo_enfant', () => {
    expect(SQL).toMatch(/p_type = 'osteo_enfant' AND k = ANY \(oe_txt\)/);
    expect(SQL).toMatch(/p_type = 'osteo_enfant' AND k = 'enf_vaccins'/);
    expect(SQL).not.toMatch(/o_txt text\[\] :=[^;]*enf_/);
    expect(SQL).toMatch(/REVOKE ALL ON FUNCTION public\.questionnaire_valider/);
    expect(SQL).toMatch(
      /GRANT EXECUTE ON FUNCTION public\.questionnaire_demander\(uuid, timestamptz, text, text\) TO authenticated/
    );
  });
});

describe('agenda', () => {
  it('le client envoie toujours p_type = osteo : c’est le serveur qui choisit selon l’âge', () => {
    const f = fonction('_rdvOrganiser');
    expect(f).toMatch(/p_type: 'osteo'/);
    expect(f).not.toMatch(/osteo_enfant/);
  });
});

// ── Intégration au bilan ostéo (vraies fonctions de js/biomeca.js) ──
const NOMS = [
  '_qstNorm',
  '_qstDateFr',
  '_qstAjouter',
  '_qstRemplacer',
  '_qstOpt',
  '_qstLib',
  '_qstFaits',
  '_qstPlan',
];
const CONSTS = [
  '_QST_PODO_MOTIF',
  '_QST_PODO_ZONE',
  '_QST_PODO_QUAND',
  '_QST_PODO_EXAM',
  '_QST_PODO_CHAUSS',
  '_QST_PED_MOTIF',
  '_QST_PED_ATCD',
  '_QST_PED_CHAUSS',
  '_QST_PED_POS',
];
const cst = (n) => new RegExp('const ' + n + ' = \\{[^\\n]*\\};').exec(BIO)[0];
const QST = new Function(
  `${[...CONSTS.map(cst), ...NOMS.map(fonction)].join('\n')}\nreturn { ${NOMS.join(', ')} };`
)();

const REP = {
  osteo_motif_txt: 'Pleure beaucoup le soir',
  motif: ['pleurs_coliques', 'reflux'],
  osteo_depuis_txt: '3 semaines',
  osteo_debut: 'progressif',
  osteo_evolution: 'stable',
  enf_grossesse_txt: 'Sans problème',
  terme_sa: 38,
  enf_naissance_txt: '3,2 kg, 50 cm',
  enf_accouchement_txt: 'Voie basse, ventouse',
  enf_neonat_txt: 'Non',
  enf_allaitement_txt: 'Allaitement mixte',
  enf_motricite_txt: 'Tient sa tête, se retourne',
  age_marche_mois: 14,
  enf_langage_txt: 'Premiers mots',
  enf_dev_inquietude_txt: 'Aucune',
  enf_suivis_txt: 'Kiné respiratoire',
  atcd_medicaux_txt: 'Bronchiolite',
  enf_orl_txt: 'Otites à répétition',
  allergies_txt: 'Lait de vache',
  enf_vaccins: 'oui',
  appareillage: 'oui',
  appareillage_txt: 'Lunettes',
  douleur: 'non',
  poids: 9.5,
  taille: 75,
  osteo_sommeil_txt: 'Se réveille 3 fois',
  enf_alimentation_txt: 'Diversification en cours',
  enf_scolarite_txt: 'Crèche',
  enf_ecrans_txt: 'Aucun',
  enf_cartable_txt: 'Sans objet',
  osteo_stress_txt: 'Déménagement récent',
  osteo_alertes: ['fievre', 'cicatrice_gonflement'],
  osteo_alertes_txt: 'Hier soir',
  notes_txt: 'Merci',
};
const Q = {
  type: 'osteo_enfant',
  rempli_at: '2026-12-28T09:00:00Z',
  modifie_at: null,
  reponses: REP,
};
function page(init, absents) {
  const etat = { ...(init || {}) };
  return (champ, genre) => {
    if ((absents || []).includes(champ)) return null;
    const cle = genre + ':' + champ;
    if (genre === 'coche') return !!etat[cle];
    return etat[cle] === undefined ? '' : etat[cle];
  };
}
const plan = (init, absents, fiche) =>
  QST._qstPlan(M, 'osteo', Q, page(init, absents), fiche || {});
const par = (pl, champ) => pl.bilan.filter((o) => o.champ === champ);

describe('intégration ostéo enfant', () => {
  it('chaque réponse va dans son champ dédié', () => {
    const pl = plan();
    expect(par(pl, 'os_motif')[0].apres).toContain('Pleure beaucoup le soir');
    expect(par(pl, 'os_motif')[0].apres).toContain(
      'Motifs cochés : Pleurs, coliques, Reflux, régurgitations'
    );
    expect(par(pl, 'os_debut')[0]).toMatchObject({ genre: 'radio', apres: 'progressif' });
    const champs = {
      os_enf_grossesse: 'Sans problème',
      os_enf_terme: '38',
      os_enf_naissance: '3,2 kg, 50 cm',
      os_enf_accouchement: 'Voie basse, ventouse',
      os_enf_neonat: 'Non',
      os_enf_allaitement: 'Allaitement mixte',
      os_enf_motricite: 'Tient sa tête, se retourne',
      os_enf_marche: '14',
      os_enf_langage: 'Premiers mots',
      os_enf_dev_inquietude: 'Aucune',
      os_enf_suivis: 'Kiné respiratoire',
      os_enf_orl: 'Otites à répétition',
      os_enf_vaccins: 'Oui',
      os_enf_cartable: 'Sans objet',
      os_enf_scolarite: 'Crèche',
      os_enf_ecrans: 'Aucun',
      os_alimentation: 'Diversification en cours',
      os_sommeil: 'Se réveille 3 fois',
      os_stress: 'Déménagement récent',
      os_atcd_medicaux: 'Bronchiolite',
      os_allergies: 'Lait de vache',
    };
    for (const [c, v] of Object.entries(champs)) expect(par(pl, c)[0]?.apres, c).toContain(v);
  });
  it('signes à signaler : fièvre → revue des systèmes (général) ; cicatrice → Attentes ; appareillage → Attentes', () => {
    const pl = plan();
    expect(par(pl, 'os_sys_general')[0].genre).toBe('coche');
    expect(par(pl, 'os_sys_general_prec')[0].apres).toContain('Fièvre récente ou inexpliquée');
    const at = par(pl, 'os_attentes');
    const tout = at.map((o) => o.apres).join('\n');
    expect(tout).toContain('Cicatrice ou gonflement inexpliqué');
    expect(tout).toContain('Appareillage : Lunettes');
    expect(tout).toContain('Message du patient : Merci');
  });
  it('les rubriques enfant ne vont plus dans « Attentes » (champs dédiés)', () => {
    const tout = par(plan(), 'os_attentes')
      .map((o) => o.apres)
      .join('\n');
    for (const mot of ['Grossesse', 'Accouchement', 'Vaccinations', 'Scolarité', 'Écrans'])
      expect(tout).not.toContain(mot);
  });
  it('fiche : poids et taille de l’enfant, sans métier ni position', () => {
    const pl = plan({}, [], { poids: '', taille: '', antecedents: '', examens: '' });
    expect(pl.fiche.some((o) => o.champ === 'poids')).toBe(true);
    expect(pl.fiche.some((o) => o.champ === 'metier')).toBe(false);
  });
  it('rien n’est écrasé ; rejouer n’ajoute rien', () => {
    const pl = plan({ 'texte:os_enf_grossesse': 'Saisie praticien', 'texte:os_enf_marche': '12' });
    expect(par(pl, 'os_enf_grossesse')[0].apres).toBe('Saisie praticien\nSans problème');
    // valeur différente déjà saisie : la sienne est gardée, la déclaration du parent s'ajoute (jamais de remplacement)
    expect(par(pl, 'os_enf_marche')[0].apres).toMatch(/^12.*14/s);
    const un = plan();
    const init = {};
    un.bilan.forEach((o) => (init[o.genre + ':' + o.champ] = o.genre === 'coche' ? true : o.apres));
    expect(plan(init).bilan).toEqual([]);
  });
  it('champ introuvable à l’écran : repli « hors », rien ne casse', () => {
    const pl = plan({}, ['os_enf_ecrans', 'os_attentes']);
    expect(pl.hors.some((h) => h.libelle === 'Enfant — écrans')).toBe(true);
  });
});

describe('bilan ostéo : champs dédiés et rapport', () => {
  const ANAM = lire('js/bilan-osteo.js');
  const RAP = lire('js/bilan-osteo-rapport.js');
  const CHAMPS = [
    'os_enf_grossesse',
    'os_enf_terme',
    'os_enf_naissance',
    'os_enf_accouchement',
    'os_enf_neonat',
    'os_enf_allaitement',
    'os_enf_motricite',
    'os_enf_marche',
    'os_enf_langage',
    'os_enf_dev_inquietude',
    'os_enf_suivis',
    'os_enf_orl',
    'os_enf_vaccins',
    'os_enf_cartable',
    'os_enf_scolarite',
    'os_enf_ecrans',
  ];
  it('l’anamnèse a un champ par rubrique, affichés seulement pour un patient mineur', () => {
    for (const c of CHAMPS) expect(ANAM, c).toContain("'" + c + "'");
    expect(ANAM).toMatch(/data-si="os_mineur">' \+\s*_oBloc\(\s*'Enfant — grossesse et naissance'/);
  });
  it('le rapport reprend chaque champ, seulement pour un mineur', () => {
    for (const c of CHAMPS) expect(RAP, c).toContain("'" + c + "'");
    expect(RAP).toMatch(/d\.os_mineur === true \? _orEnfant\(d\)/);
  });
  it('les champs du plan existent tous dans l’anamnèse (aucun champ inventé)', () => {
    const utilises = [...new Set(BIO.match(/'os_enf_[a-z_]+'/g))].map((x) => x.slice(1, -1));
    for (const c of utilises) expect(CHAMPS, c).toContain(c);
    expect(utilises.length).toBe(CHAMPS.length);
  });
});
