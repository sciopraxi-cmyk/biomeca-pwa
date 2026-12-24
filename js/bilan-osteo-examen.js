/* global currentPatient, _oEsc, _oChk, _oTxt, _oBloc, _oNote */
// ============================================================================
// Bilan ostéopathique — lot O2a : onglet 4 (observation et fonction) et
// onglet 5 (examen par région : cervical, lombaire, bassin / sacro-iliaque,
// épaule). Script classique chargé APRÈS js/bilan-osteo.js (il utilise ses
// aides _oChk, _oTxt, _oBloc, _oNote et sa lecture / écriture des champs
// `.osteo-field[data-field]`). Données FICTIVES uniquement dans les tests.
//
// Règles cliniques (validées par le praticien le 23/12/2026, liste modifiable) :
//  - un test « non fait » ne compte JAMAIS dans un cluster : l'écran affiche
//    « N positif(s) sur M testé(s) » ;
//  - un test d'étiquette [C] (faible preuve) est saisissable mais n'entre
//    jamais dans un cluster ni dans une règle d'orientation ;
//  - aucun rapport de vraisemblance n'est affiché pour le cluster cervical ;
//  - sécurité vasculaire cervicale : liste de questions (cadre IFOMPT 2020),
//    jamais un test « vrai / faux » ;
//  - aucun toucher pelvien interne, aucun acte gynéco-obstétrical.
// ============================================================================

/* ---------- 1. Données cliniques ---------- */

// p = étiquette de preuve ; prov = étiquette provisoire (à contrôler dans la littérature) ;
// cote = saisie du côté ; fr = nom français, en = nom anglais entre parenthèses.
const OSTEO_REGIONS = [
  {
    id: 'cerv',
    nom: 'Cervical et cranio-cervical',
    mvts: [
      ['flex', 'Flexion'],
      ['ext', 'Extension'],
      ['incl_d', 'Inclinaison droite'],
      ['incl_g', 'Inclinaison gauche'],
      ['rot_d', 'Rotation droite'],
      ['rot_g', 'Rotation gauche'],
    ],
    tests: [
      { id: 'spurling', fr: 'Test de Spurling A', en: 'Spurling A test', p: 'B', cote: true },
      {
        id: 'distraction',
        fr: 'Test de distraction cervicale',
        en: 'neck distraction test',
        p: 'B',
      },
      {
        id: 'ulnt_a',
        fr: 'Test de tension du membre supérieur A, nerf médian',
        en: 'ULNT A',
        p: 'B',
        cote: true,
      },
      {
        id: 'rot60',
        fr: 'Rotation cervicale inférieure à 60° du côté atteint',
        en: 'rotation < 60°',
        p: 'B',
        cote: true,
      },
      {
        id: 'flexcc',
        fr: 'Test de flexion cranio-cervicale',
        en: 'craniocervical flexion test',
        p: 'B',
        prov: true,
      },
      {
        id: 'endur',
        fr: 'Endurance des fléchisseurs profonds du cou',
        en: 'deep neck flexor endurance',
        p: 'B',
        prov: true,
      },
      {
        id: 'frt',
        fr: 'Test de flexion-rotation (céphalées cervicogéniques)',
        en: 'flexion-rotation test',
        p: 'B',
        cote: true,
      },
    ],
    cluster: {
      titre: 'Cluster de tests de radiculopathie cervicale',
      source: 'Wainner 2003',
      tests: ['spurling', 'distraction', 'ulnt_a', 'rot60'],
      seuil: null,
      note: 'Plus il y a de critères positifs, plus la probabilité d’une radiculopathie augmente. Aucun chiffre n’est affiché : l’étude demande encore une validation. Le test de tension A est surtout utile pour exclure.',
    },
  },
  {
    id: 'lomb',
    nom: 'Lombaire',
    mvts: [
      ['flex', 'Flexion'],
      ['ext', 'Extension'],
      ['incl_d', 'Inclinaison droite'],
      ['incl_g', 'Inclinaison gauche'],
      ['rot_d', 'Rotation droite'],
      ['rot_g', 'Rotation gauche'],
    ],
    tests: [
      { id: 'slr', fr: 'Élévation de la jambe tendue', en: 'SLR', p: 'B', cote: true },
      {
        id: 'slrx',
        fr: 'Élévation croisée de la jambe tendue',
        en: 'crossed SLR',
        p: 'B',
        cote: true,
      },
      { id: 'slump', fr: 'Test de slump', en: 'slump test', p: 'B', cote: true },
      {
        id: 'pit',
        fr: 'Test d’instabilité en procubitus',
        en: 'prone instability test',
        p: 'C',
      },
    ],
    cluster: null,
  },
  {
    id: 'bass',
    nom: 'Bassin et sacro-iliaque',
    mvts: [],
    tests: [
      { id: 'dist', fr: 'Distraction sacro-iliaque', en: 'SI distraction', p: 'B' },
      { id: 'comp', fr: 'Compression sacro-iliaque', en: 'SI compression', p: 'B' },
      { id: 'thigh', fr: 'Cisaillement de cuisse', en: 'thigh thrust', p: 'B', cote: true },
      { id: 'gaen', fr: 'Test de Gaenslen', en: 'Gaenslen test', p: 'B', cote: true },
      { id: 'sacr', fr: 'Poussée sacrée', en: 'sacral thrust', p: 'B' },
      {
        id: 'asl',
        fr: 'Élévation active de la jambe tendue',
        en: 'ASLR',
        p: 'B',
        cote: true,
        prov: true,
      },
      { id: 'faber', fr: 'FABER (Patrick)', en: 'FABER', p: 'B', cote: true, prov: true },
      { id: 'trend', fr: 'Trendelenburg', en: 'Trendelenburg', p: 'B', cote: true, prov: true },
    ],
    cluster: {
      titre: 'Cluster de tests sacro-iliaque',
      source: 'Laslett 2005',
      tests: ['dist', 'comp', 'thigh', 'gaen', 'sacr'],
      seuil: 3,
      note: 'Trois tests positifs ou plus sur les cinq : sensibilité 91 %, spécificité 78 % pour une douleur sacro-iliaque (la spécificité monte à 87 % si les symptômes ne se centralisent pas). Cela concerne la douleur de l’articulation, pas une « dysfonction ». Une méta-analyse poolée (Szadek 2009) donne plutôt 85 % et 76 %. Une méta-analyse récente (Saueressig 2021, preuve très faible) conclut que ce cluster permet d’exclure la sacro-iliaque plus sûrement que de la confirmer.',
    },
    centralisation: true,
  },
  {
    id: 'epau',
    nom: 'Épaule',
    mvts: [
      ['flex', 'Flexion'],
      ['abd', 'Abduction'],
      ['re', 'Rotation externe'],
      ['ri', 'Rotation interne'],
    ],
    tests: [
      { id: 'arc', fr: 'Arc douloureux', en: 'painful arc', p: 'B' },
      { id: 'hawk', fr: 'Hawkins-Kennedy', en: 'Hawkins-Kennedy', p: 'B', cote: true },
      {
        id: 'infra',
        fr: 'Rotation externe contre résistance (infra-épineux)',
        en: 'infraspinatus muscle test',
        p: 'B',
        cote: true,
      },
      { id: 'neer', fr: 'Test de Neer', en: 'Neer', p: 'B', cote: true, prov: true },
      { id: 'jobe', fr: 'Test de Jobe', en: 'empty can', p: 'B', cote: true, prov: true },
      { id: 'drop', fr: 'Signe du bras tombant', en: 'drop arm', p: 'B', cote: true, prov: true },
      {
        id: 'lag',
        fr: 'Signes de lag en rotation externe',
        en: 'external rotation lag sign',
        p: 'B',
        cote: true,
        prov: true,
      },
      { id: 'belly', fr: 'Belly-press', en: 'belly-press', p: 'B', cote: true, prov: true },
      { id: 'lift', fr: 'Lift-off', en: 'lift-off', p: 'B', cote: true, prov: true },
      { id: 'speed', fr: 'Test de Speed', en: 'Speed', p: 'B', cote: true, prov: true },
      { id: 'obri', fr: 'Test d’O’Brien', en: 'O’Brien', p: 'B', cote: true, prov: true },
      {
        id: 'cross',
        fr: 'Adduction horizontale (acromio-claviculaire)',
        en: 'cross-body adduction',
        p: 'B',
        cote: true,
        prov: true,
      },
      { id: 'appr', fr: 'Appréhension', en: 'apprehension', p: 'B', cote: true, prov: true },
      { id: 'reloc', fr: 'Relocation', en: 'relocation', p: 'B', cote: true, prov: true },
    ],
    cluster: {
      titre: 'Cluster de tests de la coiffe (conflit sous-acromial)',
      source: 'Park 2005',
      tests: ['arc', 'hawk', 'infra'],
      seuil: null,
      note: 'Arc douloureux + Hawkins-Kennedy + test de l’infra-épineux : meilleure combinaison de l’étude pour tout degré de conflit sous-acromial. Dans l’étude, trois tests positifs donnent une probabilité de 95 % après test ; la série est chirurgicale (biais de spectre). Un compteur n’est pas un diagnostic.',
    },
    scapula: true,
    arc: true,
  },
];

const OSTEO_FIN_COURSE = [
  ['', '—'],
  ['ferme', 'Ferme'],
  ['elastique', 'Élastique'],
  ['dure', 'Dure'],
  ['vide', 'Vide'],
  ['spasme', 'Spasme'],
];

// Aide-mémoire du cadre IFOMPT 2020 : des QUESTIONS, pas un test vrai / faux.
const OSTEO_VASC_QUESTIONS = {
  histoire: [
    ['trauma', 'Traumatisme cervical récent ou manipulation récente'],
    ['cephalee', 'Céphalée ou douleur cervicale nouvelle, inhabituelle ou brutale'],
    ['infection', 'Infection récente'],
  ],
  risque: [
    ['hta', 'Hypertension'],
    ['chol', 'Cholestérol élevé'],
    ['diab', 'Diabète'],
    ['tabac', 'Tabagisme'],
    ['hormone', 'Contraception hormonale ou traitement hormonal'],
    ['migraine', 'Antécédent de migraine'],
    ['famille', 'Antécédent familial vasculaire'],
    ['anticoag', 'Anticoagulants'],
  ],
  signes: [
    ['vertige', 'Vertiges'],
    ['diplopie', 'Vision double'],
    ['dysarthrie', 'Trouble de la parole'],
    ['dysphagie', 'Trouble de la déglutition'],
    ['chute', 'Chute brutale sans perte de connaissance (« drop attack »)'],
    ['nausee', 'Nausées'],
    ['engourd', 'Engourdissement de la face ou d’un membre'],
    ['nystagmus', 'Mouvements anormaux des yeux (nystagmus)'],
  ],
};

const OSTEO_TART = [
  ['t', 'Tension'],
  ['a', 'Asymétrie'],
  ['r', 'Restriction de mobilité'],
  ['x', 'Texture des tissus'],
];

// Sensibilité (se) et spécificité (sp), en %, lues dans la littérature en ligne le 23/12/2026
// (fichier documents/O2a-bis_chiffres_Se_Sp_2026-12-23.json). q : 'ma' méta-analyse, 'e' étude
// unique, 's' source secondaire (texte original non lu). p : pathologie ciblée (OSTEO_PATHOLOGIES).
// Un test absent de ce tableau n'a PAS de chiffre retrouvé : l'écran écrit « non établies »,
// jamais de valeur inventée. Les chiffres varient selon l'étude et la référence : tooltip = source.
const OSTEO_SESP = {
  spurling: {
    se: 53,
    sp: 92,
    q: 'ma',
    p: 'rad_cerv',
    src: 'Lin 2025, Am J Phys Med Rehabil (8 études)',
    rem: 'plage Se 38-98, Sp 84-100 ; certitude très faible',
  },
  distraction: {
    se: 44,
    sp: 71,
    q: 'e',
    p: 'rad_cerv',
    src: 'Sleijser-Koehorst 2020, Physiotherapy (n=134, IRM)',
    rem: 'autre étude : Se 33 / Sp 97 (n=24)',
  },
  ulnt_a: {
    se: 70,
    sp: 71,
    q: 'ma',
    p: 'rad_cerv',
    src: 'Thoomes 2026, BMC Musculoskelet Disord',
    rem: 'certitude faible ; Wainner 2003 : Se 97 / Sp 22 (définition large)',
  },
  rot60: {
    se: 89,
    sp: 49,
    q: 's',
    p: 'rad_cerv',
    src: 'Wainner 2003 via Physiopedia (texte original non lu)',
    rem: 'à vérifier sur l’article',
  },
  frt: {
    se: 91,
    sp: 90,
    q: 'e',
    p: 'cgh',
    src: 'Ogince 2007, Man Ther (n=58, cas-témoins)',
    rem: 'Hall 2008 : 90/88 ; Hall 2010 : 70/70 (n=60)',
  },
  slr: {
    se: 92,
    sp: 28,
    q: 'ma',
    p: 'rad_lomb',
    src: 'van der Windt 2010, Cochrane (9 études chirurgicales)',
    rem: 'avec imagerie comme référence : Se 64 / Sp 57',
  },
  slrx: {
    se: 28,
    sp: 90,
    q: 'ma',
    p: 'rad_lomb',
    src: 'van der Windt 2010, Cochrane (5 études)',
    rem: '',
  },
  slump: {
    se: 84,
    sp: 83,
    q: 'e',
    p: 'rad_lomb',
    src: 'Majlesi 2008 (n=75, cas-témoins, IRM)',
    rem: 'probablement optimiste ; Cochrane : non poolé, Se 44-87, Sp 23-63',
  },
  dist: {
    se: 60,
    sp: 81,
    q: 'e',
    p: 'sij',
    src: 'Laslett 2005 via Szadek 2009 (n=48, bloc anesthésique)',
    rem: 'van der Wurff 2006 : Se 26 / Sp 73',
  },
  comp: {
    se: 63,
    sp: 69,
    q: 'ma',
    p: 'sij',
    src: 'Szadek 2009, J Pain (poolé)',
    rem: 'Se 62,8 / Sp 69,2',
  },
  thigh: {
    se: 91,
    sp: 66,
    q: 'ma',
    p: 'sij',
    src: 'Szadek 2009, J Pain (poolé)',
    rem: 'Se 90,7 / Sp 66,2',
  },
  gaen: {
    se: 63,
    sp: 79,
    q: 'e',
    p: 'sij',
    src: 'van der Wurff 2006 via Szadek 2009 (n=60, double bloc)',
    rem: 'Laslett 2005 : Se 50-53 / Sp 71-77',
  },
  sacr: {
    se: 63,
    sp: 75,
    q: 'e',
    p: 'sij',
    src: 'Laslett 2005 (n=48, bloc simple)',
    rem: 'une seule étude',
  },
  faber: {
    se: 63,
    sp: 76,
    q: 'e',
    p: 'sij',
    src: 'van der Wurff 2006 via Szadek 2009 (n=60)',
    rem: 'pour la hanche : Se 82, Sp non lue (Maslowski 2010)',
  },
  trend: {
    se: 73,
    sp: 77,
    q: 'e',
    p: 'moyen_fessier',
    src: 'Bird 2001, Arthritis Rheum (n=24, IRM)',
    rem: 'très petit effectif ; pas de donnée pour la sacro-iliaque',
  },
  asl: {
    se: 54,
    sp: 88,
    q: 'e',
    p: 'pgp',
    src: 'Mens 2012, Man Ther (n=182, sans bloc)',
    rem: 'pas de donnée contre bloc sacro-iliaque',
  },
  arc: {
    se: 53,
    sp: 76,
    q: 'ma',
    p: 'sis',
    src: 'Hegedus 2012, BJSM (4 études)',
    rem: 'très hétérogène',
  },
  hawk: {
    se: 80,
    sp: 56,
    q: 'ma',
    p: 'sis',
    src: 'Hegedus 2012, BJSM (7 études)',
    rem: 'résumé de l’article : 79/59',
  },
  infra: {
    se: 56,
    sp: 87,
    q: 'e',
    p: 'sis',
    src: 'Michener (n=55) via Hegedus 2012',
    rem: 'Park 2005 : Sp 90 (Se non lue)',
  },
  neer: { se: 72, sp: 60, q: 'ma', p: 'sis', src: 'Hegedus 2012, BJSM (7 études)', rem: '' },
  jobe: {
    se: 72,
    sp: 57,
    q: 'ma',
    p: 'rupt_coiffe',
    src: 'Zhao 2024, BMC Musculoskelet Disord',
    rem: 'Jain 2017 : Se 88 / Sp 62',
  },
  drop: {
    se: 26,
    sp: 85,
    q: 'ma',
    p: 'rupt_coiffe',
    src: 'Zhao 2024, BMC Musculoskelet Disord (5 études)',
    rem: 'IC très larges ; Jain 2017 : Se 24 / Sp 96',
  },
  lag: {
    se: 38,
    sp: 89,
    q: 'ma',
    p: 'rupt_coiffe',
    src: 'Zhao 2024 (3 études, n=972)',
    rem: 'à 90° : Se 17 / Sp 99',
  },
  belly: {
    se: 28,
    sp: 87,
    q: 'e',
    p: 'subscap',
    src: 'Jain 2017 (n=208)',
    rem: 'méta-analyse Lädermann 2021 : Sp 94, Se < 60',
  },
  lift: {
    se: 22,
    sp: 94,
    q: 'e',
    p: 'subscap',
    src: 'Jain 2017 (n=208)',
    rem: 'Lädermann 2021 : Sp 94, Se < 60',
  },
  speed: {
    se: 20,
    sp: 78,
    q: 'ma',
    p: 'slap',
    src: 'Hegedus 2012 (4 études)',
    rem: 'non discriminant (LR+ 0,90)',
  },
  obri: {
    se: 67,
    sp: 37,
    q: 'ma',
    p: 'slap',
    src: 'Hegedus 2012 (6 études)',
    rem: 'non discriminant ; Davis 2018 : 72/52',
  },
  cross: {
    se: 64,
    sp: 26,
    q: 'e',
    p: 'ac',
    src: 'Cadogan 2013 (n=188, bloc AC)',
    rem: 'non discriminant (LR+ 0,86)',
  },
  appr: {
    se: 66,
    sp: 95,
    q: 'ma',
    p: 'instab_ant',
    src: 'Hegedus 2012 (2 études, n=409)',
    rem: '',
  },
  reloc: {
    se: 81,
    sp: 92,
    q: 'e',
    p: 'instab_ant',
    src: 'Farber 2006, JBJS (n=363, arthroscopie)',
    rem: 'appréhension + relocation : Se 81 / Sp 98',
  },
  pit: {
    se: 71,
    sp: 57,
    q: 'e',
    p: 'instab_lomb',
    src: 'Une seule étude (49 patients), citée dans la revue de 2015 sur les tests d’instabilité lombaire',
    rem: 'Fiabilité entre examinateurs faible (Ravenna 2011, kappa 0,10)',
  },
};
const OSTEO_QUALITE = { ma: 'méta-analyse', e: 'étude unique', s: 'source secondaire' };

// Pathologies à tester, avec les tests de l'écran qui s'y rapportent (identifiants de OSTEO_REGIONS).
const OSTEO_PATHOLOGIES = [
  {
    id: 'rad_cerv',
    reg: 'cerv',
    nom: 'radiculopathie cervicale',
    tests: ['spurling', 'distraction', 'ulnt_a', 'rot60'],
  },
  { id: 'cgh', reg: 'cerv', nom: 'céphalée cervicogénique C1/C2', tests: ['frt'] },
  {
    id: 'rad_lomb',
    reg: 'lomb',
    nom: 'radiculopathie lombaire (hernie discale)',
    tests: ['slr', 'slrx', 'slump'],
  },
  { id: 'instab_lomb', reg: 'lomb', nom: 'instabilité lombaire', tests: ['pit'] },
  {
    id: 'sij',
    reg: 'bass',
    nom: 'douleur sacro-iliaque',
    tests: ['dist', 'comp', 'thigh', 'gaen', 'sacr', 'faber'],
  },
  { id: 'moyen_fessier', reg: 'bass', nom: 'tendinopathie du moyen fessier', tests: ['trend'] },
  { id: 'pgp', reg: 'bass', nom: 'douleur pelvienne de la grossesse', tests: ['asl'] },
  { id: 'sis', reg: 'epau', nom: 'conflit sous-acromial', tests: ['arc', 'hawk', 'infra', 'neer'] },
  { id: 'rupt_coiffe', reg: 'epau', nom: 'rupture de la coiffe', tests: ['jobe', 'drop', 'lag'] },
  { id: 'subscap', reg: 'epau', nom: 'rupture du sous-scapulaire', tests: ['belly', 'lift'] },
  { id: 'slap', reg: 'epau', nom: 'lésion du labrum / SLAP', tests: ['speed', 'obri'] },
  { id: 'ac', reg: 'epau', nom: 'pathologie acromio-claviculaire', tests: ['cross'] },
  {
    id: 'instab_ant',
    reg: 'epau',
    nom: 'instabilité antérieure de l’épaule',
    tests: ['appr', 'reloc'],
  },
];

/* ---------- 2. Logique pure (testée sans navigateur) ---------- */

function _osteoRegion(id) {
  return OSTEO_REGIONS.find((r) => r.id === id) || null;
}

// Compteur d'un cluster : un test « non fait » (ou vide) n'est PAS compté comme négatif.
function _osteoCluster(d, regId) {
  const reg = _osteoRegion(regId);
  if (!reg || !reg.cluster) return null;
  let positifs = 0;
  let testes = 0;
  reg.cluster.tests.forEach((t) => {
    const v = d['os_ex_' + regId + '_' + t + '_res'];
    if (v === 'plus') {
      positifs++;
      testes++;
    } else if (v === 'moins') testes++;
  });
  const total = reg.cluster.tests.length;
  const seuil = reg.cluster.seuil;
  return {
    positifs,
    testes,
    total,
    nonFaits: total - testes,
    seuil,
    seuilAtteint: seuil ? positifs >= seuil : null,
  };
}

function _osteoClusterTexte(g) {
  if (!g || g.testes === 0) return 'Aucun test du cluster renseigné.';
  let t = g.positifs + ' positif(s) sur ' + g.testes + ' testé(s)';
  if (g.nonFaits > 0) t += ' (' + g.nonFaits + ' non fait(s) sur ' + g.total + ')';
  t += '.';
  if (g.seuil) {
    if (g.seuilAtteint) t += ' Seuil de ' + g.seuil + ' atteint.';
    else if (g.nonFaits > 0 && g.positifs + g.nonFaits >= g.seuil)
      t += ' Seuil de ' + g.seuil + ' non atteint sur les tests faits ; le cluster est incomplet.';
    else t += ' Seuil de ' + g.seuil + ' non atteint.';
  }
  return t;
}

// Rapports de vraisemblance et rapport de cotes diagnostique (DOR) à partir de se / sp en %.
// LR+ = se / (100 − sp) : confirme ; LR− = (100 − se) / sp : exclut ; DOR = LR+ / LR− : les deux à la fois.
function _osteoRatios(se, sp) {
  const lrp = sp >= 100 ? Infinity : se / (100 - sp);
  const lrm = sp <= 0 ? Infinity : (100 - se) / sp;
  let dor;
  if (lrm === 0 && lrp === Infinity) dor = Infinity;
  else if (lrm === 0) dor = Infinity;
  else if (lrp === Infinity) dor = Infinity;
  else dor = lrp / lrm;
  return { lrp, lrm, dor };
}

function _osteoTestDef(id) {
  for (const r of OSTEO_REGIONS) {
    const t = r.tests.find((x) => x.id === id);
    if (t) return t;
  }
  return null;
}

// Données chiffrées d'un test (null si aucune valeur retrouvée).
function _osteoDonnees(id) {
  const s = OSTEO_SESP[id];
  if (!s) return null;
  const r = _osteoRatios(s.se, s.sp);
  return {
    id,
    se: s.se,
    sp: s.sp,
    q: s.q,
    p: s.p,
    src: s.src,
    rem: s.rem,
    lrp: r.lrp,
    lrm: r.lrm,
    dor: r.dor,
  };
}

function _osteoFmt(n, dec) {
  if (n === Infinity) return '∞';
  return n.toFixed(dec).replace('.', ',');
}

// Texte « (Se 53 % · Sp 92 % · LR+ 6,6 · LR− 0,51 · pathologie · qualité) » d'un test.
function _osteoSeSpTexte(id) {
  const x = _osteoDonnees(id);
  if (!x) return '(Se / Sp non établies)';
  const patho = OSTEO_PATHOLOGIES.find((p) => p.id === x.p);
  return (
    '(Se ' +
    x.se +
    ' % · Sp ' +
    x.sp +
    ' % · LR+ ' +
    _osteoFmt(x.lrp, 1) +
    ' · LR− ' +
    _osteoFmt(x.lrm, 2) +
    (patho ? ' · ' + patho.nom : '') +
    ' · ' +
    OSTEO_QUALITE[x.q] +
    ')'
  );
}

// Test témoin d'une pathologie : le plus fort rapport de cotes diagnostique (sensibilité ET spécificité),
// parmi les tests chiffrés et NON [C]. Imparfait si Se ou Sp < 70 %. Aucun témoin si DOR < 2.
function _osteoTemoin(pid) {
  const pa = OSTEO_PATHOLOGIES.find((p) => p.id === pid);
  if (!pa) return null;
  const cand = pa.tests
    .map((id) => {
      const def = _osteoTestDef(id);
      const x = _osteoDonnees(id);
      return def && def.p !== 'C' && x ? Object.assign({ fr: def.fr, en: def.en }, x) : null;
    })
    .filter(Boolean);
  if (cand.length === 0) return { temoin: null, raison: 'aucun', candidats: cand, pathologie: pa };
  if (cand.length === 1)
    return { temoin: null, raison: 'un_seul', candidats: cand, pathologie: pa };
  const ordre = cand.slice().sort((a, b) => b.dor - a.dor || b.se + b.sp - (a.se + a.sp));
  const t = ordre[0];
  if (t.dor < 2)
    return { temoin: null, raison: 'non_discriminant', candidats: cand, pathologie: pa };
  return {
    temoin: t,
    raison: null,
    imparfait: t.se < 70 || t.sp < 70,
    candidats: cand,
    pathologie: pa,
  };
}

// Suite proposée selon le résultat du test témoin : positif -> spécificité décroissante (confirmer) ;
// négatif -> sensibilité décroissante (ne rien manquer). Jamais de test [C]. Ex æquo : meilleur DOR.
function _osteoSuite(pid, resultat) {
  const info = _osteoTemoin(pid);
  if (!info || !info.temoin || (resultat !== 'plus' && resultat !== 'moins')) return [];
  const cle = resultat === 'plus' ? 'sp' : 'se';
  return info.candidats
    .filter((c) => c.id !== info.temoin.id)
    .sort((a, b) => b[cle] - a[cle] || b.dor - a.dor);
}

// État complet pour l'affichage d'une pathologie, d'après les saisies d.
function _osteoTemoinEtat(d, pid) {
  const info = _osteoTemoin(pid);
  if (!info) return null;
  if (!info.temoin) return { etat: 'sans', raison: info.raison, pathologie: info.pathologie };
  const res = d['os_ex_' + info.pathologie.reg + '_' + info.temoin.id + '_res'];
  const etat = res === 'plus' ? 'plus' : res === 'moins' ? 'moins' : 'afaire';
  const suite = _osteoSuite(pid, etat).map((c) => ({
    id: c.id,
    fr: c.fr,
    se: c.se,
    sp: c.sp,
    fait: d['os_ex_' + info.pathologie.reg + '_' + c.id + '_res'] || '',
  }));
  return {
    etat,
    temoin: info.temoin,
    imparfait: info.imparfait,
    suite,
    pathologie: info.pathologie,
  };
}

// Ordre d'affichage des tests d'une région : d'abord le test témoin de chaque pathologie, puis (une fois le témoin
// coché + ou −) la suite proposée dans son ordre, puis les autres tests dans l'ordre d'origine.
// Rend { ordre: [ids], rang: { id: 'temoin' | n } }. Les tests [C] ne sont jamais promus.
function _osteoOrdreTests(d, regId) {
  const reg = _osteoRegion(regId);
  if (!reg) return { ordre: [], rang: {} };
  const ordre = [];
  const rang = {};
  const pas = OSTEO_PATHOLOGIES.filter((p) => p.reg === regId);
  const etats = pas.map((pa) => _osteoTemoinEtat(d, pa.id)).filter((e) => e && e.temoin);
  const ajoute = (id, r) => {
    if (!ordre.includes(id) && reg.tests.some((t) => t.id === id)) {
      ordre.push(id);
      rang[id] = r;
    }
  };
  etats.forEach((e) => ajoute(e.temoin.id, 'temoin'));
  etats.forEach((e) => {
    if (e.etat === 'plus' || e.etat === 'moins') e.suite.forEach((c, i) => ajoute(c.id, i + 1));
  });
  reg.tests.forEach((t) => {
    if (!ordre.includes(t.id)) ordre.push(t.id);
  });
  return { ordre, rang };
}

function _osteoTemoinHtml(e) {
  if (!e) return '';
  if (e.etat === 'sans') {
    const m = {
      aucun: 'Aucun test chiffré et de preuve suffisante : pas de test témoin.',
      un_seul: 'Un seul test chiffré pour cette pathologie : pas de suite à proposer.',
      non_discriminant:
        'Aucun test de cette pathologie n’est discriminant (rapport de cotes diagnostique inférieur à 2) : pas de test témoin.',
    };
    return _oEsc(m[e.raison] || '');
  }
  const t = e.temoin;
  let h =
    '<strong>Test témoin : ' +
    _oEsc(t.fr) +
    '</strong> (Se ' +
    t.se +
    ' % · Sp ' +
    t.sp +
    ' % · LR+ ' +
    _osteoFmt(t.lrp, 1) +
    ' · LR− ' +
    _osteoFmt(t.lrm, 2) +
    ' · ' +
    _oEsc(OSTEO_QUALITE[t.q]) +
    ').';
  if (e.imparfait) h += ' <em>Test témoin imparfait : sensibilité ou spécificité sous 70 %.</em>';
  if (e.etat === 'afaire') {
    h += ' À faire en premier : la suite proposée dépend de son résultat.';
    return h;
  }
  h +=
    e.etat === 'plus'
      ? ' <br/>Test témoin <strong>positif</strong>. Pour confirmer, tests suivants par spécificité décroissante :'
      : ' <br/>Test témoin <strong>négatif</strong>. Pour ne rien manquer, tests suivants par sensibilité décroissante :';
  h +=
    '<ol class="osteo-suite">' +
    e.suite
      .map(
        (c) =>
          '<li>' +
          _oEsc(c.fr) +
          ' (' +
          (e.etat === 'plus'
            ? 'Sp ' + c.sp + ' % · Se ' + c.se + ' %'
            : 'Se ' + c.se + ' % · Sp ' + c.sp + ' %') +
          ')' +
          (c.fait === 'plus' ? ' — fait : +' : c.fait === 'moins' ? ' — fait : −' : '') +
          '</li>'
      )
      .join('') +
    '</ol>';
  h += '<small>Suggestion modifiable, pas un diagnostic.</small>';
  return h;
}

// Nombre de tests positifs d'une région (tous tests, [C] compris : simple décompte de saisie).
function _osteoPositifsRegion(d, regId) {
  const reg = _osteoRegion(regId);
  if (!reg) return 0;
  return reg.tests.filter((t) => d['os_ex_' + regId + '_' + t.id + '_res'] === 'plus').length;
}

// Éléments cochés de l'aide-mémoire vasculaire cervical.
function _osteoVasculaire(d) {
  const compte = (liste) =>
    OSTEO_VASC_QUESTIONS[liste].filter((q) => d['os_ex_cerv_vasc_' + q[0]] === true).length;
  const histoire = compte('histoire');
  const risque = compte('risque');
  const signes = compte('signes');
  return {
    histoire,
    risque,
    signes,
    niveau: signes > 0 || histoire > 0 ? 'attention' : 'info',
  };
}

function _osteoVasculaireTexte(v) {
  if (v.signes + v.histoire + v.risque === 0)
    return 'Aucun élément coché. Cela ne prouve pas l’absence de risque : raisonnez sur l’ensemble du tableau.';
  let t =
    v.histoire +
    ' élément(s) d’histoire, ' +
    v.risque +
    ' facteur(s) de risque, ' +
    v.signes +
    ' signe(s) relevé(s). ';
  t +=
    v.signes > 0 || v.histoire > 0
      ? 'Raisonnez sur l’ensemble du tableau ; un avis médical est à envisager avant tout geste cervical.'
      : 'Raisonnez sur l’ensemble du tableau.';
  return t;
}

// Aide-mémoire : liste des autres bilans du patient (lecture seule).
function _osteoResumeAutresBilans(p) {
  if (!p) return [];
  const defs = [
    ['Sport', p.bilansSport],
    ['Posturo', p.bilansPosturo],
    ['Pédicurie', p.bilansPedicurie],
    ['Podopédiatrie', p.bilansPodopediatrie],
  ];
  return defs.map((x) => {
    const arr = Array.isArray(x[1]) ? x[1] : [];
    const dernier = arr.length ? arr[arr.length - 1] : null;
    return { nom: x[0], n: arr.length, derniere: dernier && dernier.date ? dernier.date : '' };
  });
}

/* ---------- 3. Gabarit ---------- */

function _oxPills(key, opts, label) {
  return (
    '<div class="osteo-pills" role="radiogroup" aria-label="' +
    _oEsc(label) +
    '">' +
    opts
      .map(
        (o) =>
          '<label class="osteo-pill"><input type="radio" class="osteo-field" name="' +
          key +
          '" data-field="' +
          key +
          '" value="' +
          o[0] +
          '"/><span>' +
          o[1] +
          '</span></label>'
      )
      .join('') +
    '</div>'
  );
}

function _oxEtiq(t) {
  return (
    '<span class="osteo-pr" title="' +
    (t.p === 'C'
      ? 'Faible preuve : saisissable, mais ne compte dans aucun cluster ni règle d’orientation'
      : 'Niveau de preuve ' + t.p + (t.prov ? ' (étiquette provisoire)' : '')) +
    '">[' +
    t.p +
    ']' +
    (t.prov ? '*' : '') +
    '</span>'
  );
}

function _oxTest(reg, t) {
  const k = 'os_ex_' + reg.id + '_' + t.id;
  const nom = _oEsc(t.fr) + (t.en ? ' <small>(' + _oEsc(t.en) + ')</small>' : '');
  const sesp = _osteoDonnees(t.id);
  const tip = sesp ? ' title="' + _oEsc(sesp.src + ' — ' + sesp.rem) + '"' : '';
  return (
    '<div class="osteo-test" data-test="' +
    _oEsc(t.id) +
    '"><div class="osteo-test-n"><span class="osteo-rang"></span>' +
    nom +
    ' ' +
    _oxEtiq(t) +
    ' <span class="osteo-se"' +
    tip +
    '>' +
    _oEsc(_osteoSeSpTexte(t.id)) +
    '</span></div><div class="osteo-test-c">' +
    _oxPills(
      k + '_res',
      [
        ['plus', '+'],
        ['moins', '−'],
        ['nf', 'Non fait'],
      ],
      'Résultat : ' + t.fr
    ) +
    (t.cote
      ? _oxPills(
          k + '_cote',
          [
            ['d', 'D'],
            ['g', 'G'],
            ['b', 'Bilatéral'],
          ],
          'Côté : ' + t.fr
        )
      : '') +
    _oChk(k + '_dl', 'Douleur reproduite') +
    '<input type="text" class="osteo-inp osteo-field" data-field="' +
    k +
    '_com" placeholder="Commentaire" aria-label="Commentaire : ' +
    _oEsc(t.fr) +
    '"/></div></div>'
  );
}

function _oxMobilite(reg) {
  if (!reg.mvts.length) return '';
  const lignes = reg.mvts
    .map((m) => {
      const k = 'os_ex_' + reg.id + '_m_' + m[0];
      return (
        '<div class="osteo-test"><div class="osteo-test-n">' +
        m[1] +
        '</div><div class="osteo-test-c">' +
        '<span class="osteo-mini">Actif</span>' +
        _oxPills(
          k + '_act',
          [
            ['libre', 'Libre'],
            ['limite', 'Limité'],
            ['douloureux', 'Douloureux'],
          ],
          'Mobilité active : ' + m[1]
        ) +
        '<input type="number" class="osteo-inp osteo-field osteo-angle" data-field="' +
        k +
        '_angle" placeholder="Angle °" aria-label="Angle en degrés : ' +
        m[1] +
        '" min="0" max="360"/>' +
        '<span class="osteo-mini">Passif</span>' +
        _oxPills(
          k + '_pas',
          [
            ['libre', 'Libre'],
            ['limite', 'Limité'],
            ['douloureux', 'Douloureux'],
          ],
          'Mobilité passive : ' + m[1]
        ) +
        '<select class="osteo-inp osteo-field osteo-fin" data-field="' +
        k +
        '_fin" aria-label="Sensation de fin de course : ' +
        m[1] +
        '">' +
        OSTEO_FIN_COURSE.map((o) => '<option value="' + o[0] + '">' + o[1] + '</option>').join('') +
        '</select></div></div>'
      );
    })
    .join('');
  return (
    '<div class="osteo-sstitre osteo-titre">Mobilité (fin de course : sensation en fin de mouvement passif)</div>' +
    lignes
  );
}

function _oxPalpation(reg) {
  return (
    '<div class="osteo-sstitre osteo-titre">Palpation ostéopathique <span class="osteo-pr">[C]</span></div>' +
    _oNote(
      'Faible reproductibilité entre examinateurs : saisie possible, jamais utilisée dans un cluster ni dans une règle d’orientation.'
    ) +
    '<div class="osteo-grille">' +
    OSTEO_TART.map((x) => _oChk('os_ex_' + reg.id + '_tart_' + x[0], x[1])).join('') +
    '</div>' +
    _oTxt('os_ex_' + reg.id + '_tart_txt', 'Niveaux ou structures concernés', {
      rows: 2,
      ph: 'Ex. : niveau, côté, texture',
    })
  );
}

function _oxVasculaire() {
  const bloc = (titre, liste) =>
    '<div class="osteo-sstitre osteo-titre">' +
    titre +
    '</div><div class="osteo-grille">' +
    OSTEO_VASC_QUESTIONS[liste].map((q) => _oChk('os_ex_cerv_vasc_' + q[0], _oEsc(q[1]))).join('') +
    '</div>';
  return (
    '<div class="osteo-sstitre osteo-titre">Sécurité vasculaire cervicale (cadre IFOMPT 2020)</div>' +
    _oNote(
      'Aide-mémoire de questions à poser, pas un test. Les tests de provocation de position isolés sont peu fiables : le cadre recommande un raisonnement sur l’ensemble du tableau. À relire par le praticien.'
    ) +
    bloc('Histoire', 'histoire') +
    bloc('Facteurs de risque', 'risque') +
    bloc('Signes cliniques', 'signes') +
    '<div id="osteo-vasc-res" class="osteo-bandeau info" role="status"></div>'
  );
}

function _oxRegion(reg) {
  // Test témoin en tête de région : il indique par quel test commencer (pas de défilement jusqu'en bas).
  let deb = '';
  OSTEO_PATHOLOGIES.filter((p) => p.reg === reg.id).forEach((pa) => {
    deb +=
      '<div class="osteo-sstitre osteo-titre">Test témoin : ' +
      _oEsc(pa.nom) +
      '</div><div id="osteo-temoin-' +
      pa.id +
      '" class="osteo-bandeau info" role="status"></div>';
  });
  let h = deb;
  h += '<div class="osteo-sstitre osteo-titre">Tests</div>';
  h += _oNote(
    'Résultat + / − / non fait ; un test « non fait » ne compte jamais comme négatif. [A] [B] [C] : niveau de preuve ; * = étiquette provisoire, à contrôler.'
  );
  h +=
    '<div id="osteo-tests-' +
    reg.id +
    '">' +
    reg.tests.map((t) => _oxTest(reg, t)).join('') +
    '</div>';
  if (reg.id === 'lomb') {
    h +=
      '<div class="osteo-sstitre osteo-titre">Mouvements répétés (préférence directionnelle) <span class="osteo-pr">[B]*</span></div>' +
      '<div class="osteo-test"><div class="osteo-test-n">Flexion répétée</div><div class="osteo-test-c">' +
      _oxPills(
        'os_ex_lomb_rep_flex',
        [
          ['centr', 'Centralise'],
          ['periph', 'Périphérise'],
          ['sans', 'Sans effet'],
        ],
        'Effet de la flexion répétée'
      ) +
      '</div></div><div class="osteo-test"><div class="osteo-test-n">Extension répétée</div><div class="osteo-test-c">' +
      _oxPills(
        'os_ex_lomb_rep_ext',
        [
          ['centr', 'Centralise'],
          ['periph', 'Périphérise'],
          ['sans', 'Sans effet'],
        ],
        'Effet de l’extension répétée'
      ) +
      '</div></div>' +
      _oTxt('os_ex_lomb_ctrl', 'Contrôle moteur (observation libre)', {
        rows: 2,
        ph: 'Observation, sans score',
      });
  }
  if (reg.arc) {
    h +=
      '<div class="osteo-ligne">' +
      _oTxt('os_ex_epau_arc_debut', 'Arc douloureux : début (°)', {
        type: 'number',
        max: '120px',
      }) +
      _oTxt('os_ex_epau_arc_fin', 'Arc douloureux : fin (°)', { type: 'number', max: '120px' }) +
      '</div>';
  }
  if (reg.scapula) {
    h +=
      '<div class="osteo-sstitre osteo-titre">Scapula</div>' +
      '<div class="osteo-test"><div class="osteo-test-n">Dyskinésie scapulaire (observation)</div><div class="osteo-test-c">' +
      _oxPills(
        'os_ex_epau_dysk',
        [
          ['oui', 'Oui'],
          ['non', 'Non'],
          ['nev', 'Non évaluable'],
        ],
        'Dyskinésie scapulaire'
      ) +
      '</div></div>' +
      _oChk(
        'os_ex_epau_cerv',
        'Douleur reproduite par les mouvements du cou : voir la région cervicale'
      );
  }
  if (reg.centralisation) {
    h += _oChk(
      'os_ex_bass_central',
      'Symptômes centralisés pendant l’examen lombaire (mouvements répétés)'
    );
  }
  if (reg.cluster) {
    h +=
      '<div class="osteo-sstitre osteo-titre">' +
      _oEsc(reg.cluster.titre) +
      ' (' +
      _oEsc(reg.cluster.source) +
      ')</div>' +
      '<div id="osteo-cluster-' +
      reg.id +
      '" class="osteo-bandeau info" role="status"></div>' +
      _oNote(_oEsc(reg.cluster.note));
  }
  // Ordre : encadrés des tests témoins, tests, puis mobilité, (vasculaire), palpation, commentaire.
  h += _oxMobilite(reg);
  if (reg.id === 'cerv') h += _oxVasculaire();
  h += _oxPalpation(reg);
  h += _oTxt('os_ex_' + reg.id + '_com', 'Commentaire sur la région', { rows: 2 });
  return h;
}

function _osteoHtmlExamen() {
  const regions = OSTEO_REGIONS.map(
    (reg) =>
      '<details class="osteo-region" id="osteo-region-' +
      reg.id +
      '"><summary>' +
      _oEsc(reg.nom) +
      ' <span class="osteo-pr" id="osteo-region-n-' +
      reg.id +
      '"></span></summary>' +
      _oxRegion(reg) +
      '</details>'
  ).join('');
  return (
    _oBloc(
      'Examen par région',
      _oNote(
        'Ouvrez une région pour la renseigner. Régions à venir (lot O2b) : thoracique et côtes, hanche, genou, cheville et pied, coude / poignet / main, ATM, neurologie et neurodynamique.'
      ) + regions
    ) +
    _oBloc(
      'Aide-mémoire',
      _oNote(
        'Un test positif alimentera la synthèse (lot O3) sans jamais être imposé. Les tests de faible preuve [C] ne comptent dans aucun cluster.'
      )
    )
  );
}

function _osteoHtmlObservation() {
  return (
    _oBloc(
      'Signes vitaux (facultatifs)',
      '<div class="osteo-ligne">' +
        _oTxt('os_obs_ta_sys', 'Tension : systolique (mmHg)', { type: 'number', max: '140px' }) +
        _oTxt('os_obs_ta_dia', 'Tension : diastolique (mmHg)', { type: 'number', max: '140px' }) +
        _oTxt('os_obs_fc', 'Fréquence cardiaque (/min)', { type: 'number', max: '140px' }) +
        _oTxt('os_obs_temp', 'Température (°C)', { type: 'number', max: '140px' }) +
        _oTxt('os_obs_spo2', 'SpO₂ (%)', { type: 'number', max: '140px' }) +
        '</div>'
    ) +
    _oBloc(
      'Attitude et marche',
      _oTxt('os_obs_attitude', 'Attitude générale', { rows: 2 }) +
        '<div class="osteo-grille">' +
        _oChk('os_obs_boiterie', 'Boiterie') +
        _oChk('os_obs_esquive', 'Marche antalgique (esquive)') +
        _oChk('os_obs_asym', 'Marche asymétrique') +
        '</div>' +
        _oTxt('os_obs_marche', 'Marche : précisions', { rows: 2 })
    ) +
    _oBloc(
      'Fonction',
      '<div class="osteo-ligne">' +
        _oTxt('os_obs_chaise', 'Lever de chaise ×5 : durée (secondes)', {
          type: 'number',
          max: '140px',
        }) +
        _oTxt('os_obs_unipodal_d', 'Équilibre unipodal droit (secondes, 30 max)', {
          type: 'number',
          max: '140px',
        }) +
        _oTxt('os_obs_unipodal_g', 'Équilibre unipodal gauche (secondes, 30 max)', {
          type: 'number',
          max: '140px',
        }) +
        '</div>' +
        _oTxt('os_obs_fonction', 'Observations (transferts, escaliers…)', { rows: 2 })
    ) +
    _oBloc(
      'Autres bilans du patient (lecture seule)',
      '<div id="osteo-autres-bilans"></div>' +
        _oNote(
          'Résumé automatique des bilans déjà faits pour ce patient. Rien n’est modifié ici ; le détail se consulte dans chaque bilan.'
        )
    )
  );
}

/* ---------- 4. Affichages déduits (appelé par _osteoMajAffichages) ---------- */

function _osteoMajExamen(d) {
  const set = (id, niveau, texte) => {
    const b = document.getElementById(id);
    if (!b) return;
    b.className = 'osteo-bandeau ' + niveau;
    b.textContent = texte;
  };
  OSTEO_REGIONS.forEach((reg) => {
    const n = _osteoPositifsRegion(d, reg.id);
    const el = document.getElementById('osteo-region-n-' + reg.id);
    if (el) {
      el.textContent = n ? n + ' test(s) positif(s)' : '';
      el.style.display = n ? '' : 'none';
    }
    const g = _osteoCluster(d, reg.id);
    if (g) {
      set('osteo-cluster-' + reg.id, g.seuilAtteint ? 'attention' : 'info', _osteoClusterTexte(g));
    }
  });
  OSTEO_PATHOLOGIES.forEach((pa) => {
    const b = document.getElementById('osteo-temoin-' + pa.id);
    if (!b) return;
    const e = _osteoTemoinEtat(d, pa.id);
    b.className = 'osteo-bandeau ' + (e && e.etat === 'plus' ? 'attention' : 'info');
    b.innerHTML = _osteoTemoinHtml(e);
  });
  OSTEO_REGIONS.forEach((reg) => {
    const cont = document.getElementById('osteo-tests-' + reg.id);
    if (!cont || !cont.children) return;
    const { ordre, rang } = _osteoOrdreTests(d, reg.id);
    const noeuds = Array.from(cont.children);
    const actuel = noeuds.map((n) => n.getAttribute('data-test'));
    if (actuel.join('|') !== ordre.join('|')) {
      // Déplacement seulement si l'ordre change (sinon on perdrait le focus d'un champ en cours de saisie).
      ordre.forEach((id) => {
        const n = noeuds.find((x) => x.getAttribute('data-test') === id);
        if (n) cont.appendChild(n);
      });
    }
    noeuds.forEach((n) => {
      const r = rang[n.getAttribute('data-test')];
      const et = n.querySelector('.osteo-rang');
      if (!et) return;
      et.textContent = r === 'temoin' ? 'TEST TÉMOIN · ' : r ? 'SUITE n°' + r + ' · ' : '';
    });
  });
  const v = _osteoVasculaire(d);
  set('osteo-vasc-res', v.niveau, _osteoVasculaireTexte(v));
  const box = document.getElementById('osteo-autres-bilans');
  if (box) {
    box.innerHTML = _osteoResumeAutresBilans(
      typeof currentPatient !== 'undefined' ? currentPatient : null
    )
      .map(
        (x) =>
          '<div class="osteo-bandeau info">' +
          _oEsc(x.nom) +
          ' : ' +
          (x.n
            ? x.n + ' bilan(s), dernier le ' + _oEsc(x.derniere || 'date inconnue')
            : 'aucun bilan') +
          '</div>'
      )
      .join('');
  }
}
