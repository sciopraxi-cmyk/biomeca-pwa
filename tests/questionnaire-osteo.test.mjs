// Questionnaire d'anamnèse OSTÉO : modèle (patient), liste blanche SQL, choix selon le RDV, intégration au bilan ostéo.
// Données FICTIVES.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as M from '../patient/questionnaire-modele.mjs';
import { fonction } from './helpers/extraire-biomeca.mjs';

const lire = (f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const SQL = lire('supabase/migrations/portail-questionnaire-osteo.sql');
const BIO = lire('js/biomeca.js');

describe('modèle ostéo', () => {
  const cles = M.questionsDe('osteo').map((x) => x.cle);
  it('existe, clés uniques, et toutes connues de la liste blanche SQL (ostéo ou commune)', () => {
    expect(M.modeleDe('osteo')).not.toBeNull();
    expect(new Set(cles).size).toBe(cles.length);
    const a2 = lire('supabase/migrations/portail-questionnaire-a2-validation.sql');
    for (const c of cles)
      expect(SQL.includes("'" + c + "'") || a2.includes("'" + c + "'"), c).toBe(true);
  });
  it('les clés ostéo ne sont acceptées par le SQL que pour le type osteo', () => {
    for (const c of [
      'osteo_motif_txt',
      'osteo_debut',
      'osteo_evolution',
      'osteo_alertes',
      'osteo_grossesse',
    ])
      expect(cles).toContain(c);
    expect(M.questionsDe('adulte').map((x) => x.cle)).not.toContain('osteo_motif_txt');
    expect(SQL).toMatch(/p_type = 'osteo' AND k = ANY \(o_txt\)/);
    expect(SQL).toMatch(/p_type = 'osteo' AND k = 'osteo_debut'/);
    expect(SQL).toMatch(/p_type = 'osteo' AND k = 'osteo_alertes'/);
  });
  it('nettoyage : questions masquées et valeurs invalides retirées', () => {
    const r = M.nettoyerReponses('osteo', {
      osteo_motif_txt: '  Mal au dos  ',
      douleur: 'non',
      douleur_zones: ['bas_dos'],
      eva: 5,
      osteo_debut: 'brutal',
      osteo_evolution: 'nimporte',
      osteo_alertes: ['fievre_fatigue', 'inconnu'],
    });
    expect(r.osteo_motif_txt).toBe('Mal au dos');
    expect(r.douleur_zones).toBeUndefined();
    expect(r.eva).toBeUndefined();
    expect(r.osteo_debut).toBe('brutal');
    expect(r.osteo_evolution).toBeUndefined();
  });
  it('un avertissement « appelez le 15 » est affiché au patient ostéo', () => {
    expect(lire('patient/patient.js')).toMatch(/osteo[\s\S]{0,300}appelez le 15/);
  });
});

describe('SQL', () => {
  it('3e type, validation, choix du type et visibilité immédiate', () => {
    expect(SQL).toMatch(/CHECK \(type IN \('adulte', 'enfant', 'osteo'\)\)/);
    expect(SQL).toMatch(/p_type NOT IN \('adulte','enfant','osteo'\)/);
    expect(SQL).toMatch(
      /DROP FUNCTION IF EXISTS public\.questionnaire_demander\(uuid, timestamptz, text\)/
    );
    expect(SQL).toMatch(/p_type = 'osteo' AND v_type = 'adulte' THEN v_type := 'osteo'/);
    expect(SQL).toMatch(/CASE WHEN v_type = 'osteo' OR p_rdv IS NULL/);
    expect(SQL).toMatch(
      /GRANT EXECUTE ON FUNCTION public\.questionnaire_demander\(uuid, timestamptz, text, text\) TO authenticated/
    );
    expect(SQL).toMatch(/REVOKE ALL ON FUNCTION public\.questionnaire_valider/);
  });
  it('un patient mineur reste en questionnaire enfant (O5 plus tard)', () => {
    expect(SQL).toMatch(/ELSE 'enfant' END;\n  IF p_type = 'osteo' AND v_type = 'adulte'/);
  });
});

describe('agenda', () => {
  const estOsteo = new Function(fonction('_rdvEstOsteo') + '; return _rdvEstOsteo;')();
  it('motif ostéo reconnu (accents, casse, libellé Doctolib) et seulement lui', () => {
    for (const m of ['Consultation ostéopathique', 'OSTEOPATHIE adulte', 'Séance d’ostéo'])
      expect(estOsteo(m)).toBe(true);
    for (const m of ['Bilan podologique', 'Soin de pédicurie', '', null, undefined])
      expect(estOsteo(m)).toBe(false);
  });
  it('le motif « Consultation ostéopathique » est proposé dans l’agenda', () => {
    expect(BIO).toContain("'Consultation ostéopathique'");
  });
  it('p_type n’est envoyé que pour un RDV ostéo, avec repli si le SQL n’est pas posé', () => {
    const f = fonction('_rdvOrganiser');
    expect(f).toMatch(/p_type: 'osteo'/);
    expect(f.match(/p_type: 'osteo'/g)).toHaveLength(1);
    expect(f).toMatch(/PGRST202/);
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
const code = [...CONSTS.map(cst), ...NOMS.map(fonction)].join('\n');
const QST = new Function(`${code}\nreturn { ${NOMS.join(', ')} };`)();

function page(init, absents) {
  const etat = { ...(init || {}) };
  const lireP = (champ, genre) => {
    if ((absents || []).includes(champ)) return null;
    const cle = genre + ':' + champ;
    if (genre === 'coche') return !!etat[cle];
    return etat[cle] === undefined ? '' : etat[cle];
  };
  return { etat, lire: lireP };
}
const REP = {
  osteo_motif_txt: 'Mal au dos depuis une semaine',
  osteo_depuis_txt: '1 semaine',
  osteo_debut: 'brutal',
  osteo_declencheur_txt: 'Déménagement',
  osteo_evolution: 'pire',
  douleur: 'oui',
  douleur_zones: ['bas_dos', 'bassin_fesse'],
  douleur_quand: ['nuit', 'matin'],
  eva: 6,
  osteo_traitements_essayes_txt: 'Paracétamol, peu d’effet',
  atcd_traumatiques_txt: 'Entorse cheville 2020',
  atcd_chirurgicaux_txt: 'Appendicite',
  atcd_medicaux_txt: 'Asthme',
  atcd_familiaux_txt: 'Père : spondylarthrite',
  chg_traitements_txt: 'Ventoline',
  allergies_txt: 'Pollen',
  osteo_alertes: ['anticoagulants', 'fourmillements', 'cancer'],
  osteo_alertes_txt: 'Fourmillements dans la jambe droite',
  osteo_sommeil_txt: 'Mauvais',
  metier_txt: 'Infirmière',
  position: 'debout',
  notes_txt: 'Merci',
};
const Q = { type: 'osteo', rempli_at: '2026-12-28T09:00:00Z', modifie_at: null, reponses: REP };
const plan = (init, absents, fiche) => {
  const p = page(init, absents);
  return QST._qstPlan(M, 'osteo', Q, p.lire, fiche || {});
};
const par = (pl, champ) => pl.bilan.filter((o) => o.champ === champ);

describe('intégration ostéo', () => {
  it('chaque réponse va dans son champ de l’anamnèse ostéo', () => {
    const pl = plan();
    expect(par(pl, 'os_motif')[0].apres).toContain('Mal au dos depuis une semaine');
    expect(par(pl, 'os_debut')[0]).toMatchObject({ genre: 'radio', apres: 'brutal' });
    expect(par(pl, 'os_evolution')[0]).toMatchObject({ genre: 'radio', apres: 'pire' });
    expect(par(pl, 'os_debut_quand')[0].apres).toBe('1 semaine');
    expect(par(pl, 'os_mecanisme')[0].apres).toContain('Déménagement');
    expect(par(pl, 'os_localisation')[0].apres).toBe('Bas du dos, Bassin, fesse');
    expect(par(pl, 'os_nprs_actuelle')[0]).toMatchObject({ genre: 'range', apres: 6 });
    expect(par(pl, 'os_reveil_nocturne')[0].genre).toBe('coche');
    expect(par(pl, 'os_atcd_trauma')[0].apres).toContain('Entorse cheville 2020');
    expect(par(pl, 'os_atcd_chir')[0].apres).toContain('Appendicite');
    expect(par(pl, 'os_atcd_medicaux')[0].apres).toContain('Asthme');
    expect(par(pl, 'os_atcd_familiaux')[0].apres).toContain('spondylarthrite');
    expect(par(pl, 'os_medicaments')[0].apres).toContain('Ventoline');
    expect(par(pl, 'os_allergies')[0].apres).toContain('Pollen');
    expect(par(pl, 'os_med_anticoag')[0].genre).toBe('coche');
    expect(par(pl, 'os_sys_neuro')[0].genre).toBe('coche');
    expect(par(pl, 'os_sys_neuro_prec')[0].apres).toContain('Fourmillements');
    expect(par(pl, 'os_sommeil')[0].apres).toBe('Mauvais');
    expect(par(pl, 'os_travail')[0].apres).toContain('Infirmière');
  });
  it('ce qui n’a pas de case va dans « Attentes du patient », jamais dans les notes du praticien', () => {
    const pl = plan();
    const at = par(pl, 'os_attentes');
    expect(at.length).toBeGreaterThan(0);
    expect(at[at.length - 1].apres).toContain('Antécédent de cancer');
    expect(at[at.length - 1].apres).toContain('Message du patient : Merci');
    expect(JSON.stringify(pl)).not.toContain('os_notes');
  });
  it('le bilan déjà rempli par le praticien n’est jamais écrasé ; rejouer n’ajoute rien', () => {
    const pl = plan({
      'texte:os_motif': 'Lombalgie (saisie praticien)',
      'radio:os_debut': 'progressif',
      'range:os_nprs_actuelle': '4',
    });
    expect(par(pl, 'os_motif')[0].apres).toBe(
      'Lombalgie (saisie praticien)\nMal au dos depuis une semaine'
    );
    expect(par(pl, 'os_debut')).toEqual([]);
    expect(par(pl, 'os_nprs_actuelle')).toEqual([]);
    expect(par(pl, 'os_attentes').some((o) => /NPRS|Début/.test(o.apres))).toBe(true);
    // 2e passage sur le résultat du 1er
    const un = plan();
    const init = {};
    un.bilan.forEach((o) => (init[o.genre + ':' + o.champ] = o.genre === 'coche' ? true : o.apres));
    expect(plan(init).bilan).toEqual([]);
  });
  it('champ introuvable à l’écran : repli (« hors »), rien ne casse', () => {
    const pl = plan({}, ['os_allergies', 'os_attentes']);
    expect(pl.hors.some((h) => h.libelle === 'Allergies')).toBe(true);
  });
  it('fiche patient : antécédents, métier, sport mis à jour comme pour les autres bilans', () => {
    const pl = plan({}, [], { antecedents: '', examens: '', sport: '', metier: '' });
    expect(pl.fiche.some((o) => o.champ === 'antecedents')).toBe(true);
    expect(pl.fiche.some((o) => o.champ === 'metier' && o.apres === 'Infirmière')).toBe(true);
  });
  it('câblage : bouton dans l’anamnèse ostéo, bilan en cours seulement', () => {
    expect(BIO).toMatch(/osteo: function \(\) \{ return document\.getElementById\('osec-1'\); \}/);
    expect(BIO).toMatch(/_QST_RACINES = \{ osteo: '#pg-osteo'/);
    expect(lire('js/bilan-osteo.js')).toMatch(/_qstInjecterBouton\('osteo'\)/);
    expect(BIO).toMatch(/currentBilanOsteoSousType != null && currentOpenedBilanOsteoIdx == null/);
  });
});
