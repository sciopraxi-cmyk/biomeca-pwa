/* global currentPatient, _oEsc, _oChk, _oTxt, _oBloc, _oNote */
// ============================================================================
// Bilan ostéopathique — lot O2a : onglet 4 (observation et fonction) et
// onglet 5 (examen par région : cervical, lombaire, bassin / sacro-iliaque,
// épaule). Script classique chargé APRÈS js/bilan-osteo.js (il utilise ses
// aides _oChk, _oTxt, _oBloc, _oNote et sa lecture / écriture des champs
// `.osteo-field[data-field]`). Données FICTIVES uniquement dans les tests.
//
// Règles cliniques (validées par le praticien le 23/12/2026, liste modifiable) :
//  - un test « non fait » ne compte JAMAIS dans une grappe : l'écran affiche
//    « N positif(s) sur M testé(s) » ;
//  - un test d'étiquette [C] (faible preuve) est saisissable mais n'entre
//    jamais dans une grappe ni dans une règle d'orientation ;
//  - aucun rapport de vraisemblance n'est affiché pour la grappe cervicale ;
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
    grappe: {
      titre: 'Grappe de radiculopathie cervicale',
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
    grappe: null,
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
    grappe: {
      titre: 'Grappe sacro-iliaque',
      source: 'Laslett 2005',
      tests: ['dist', 'comp', 'thigh', 'gaen', 'sacr'],
      seuil: 3,
      note: 'Trois tests positifs ou plus sur les cinq : sensibilité 91 %, spécificité 78 % pour une douleur sacro-iliaque (la spécificité monte à 87 % si les symptômes ne se centralisent pas). Cela concerne la douleur de l’articulation, pas une « dysfonction ».',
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
    grappe: {
      titre: 'Grappe de la coiffe (conflit sous-acromial)',
      source: 'Park 2005',
      tests: ['arc', 'hawk', 'infra'],
      seuil: null,
      note: 'Arc douloureux + Hawkins-Kennedy + test de l’infra-épineux : meilleure combinaison de l’étude pour tout degré de conflit sous-acromial. Un compteur n’est pas un diagnostic.',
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

/* ---------- 2. Logique pure (testée sans navigateur) ---------- */

function _osteoRegion(id) {
  return OSTEO_REGIONS.find((r) => r.id === id) || null;
}

// Compteur d'une grappe : un test « non fait » (ou vide) n'est PAS compté comme négatif.
function _osteoGrappe(d, regId) {
  const reg = _osteoRegion(regId);
  if (!reg || !reg.grappe) return null;
  let positifs = 0;
  let testes = 0;
  reg.grappe.tests.forEach((t) => {
    const v = d['os_ex_' + regId + '_' + t + '_res'];
    if (v === 'plus') {
      positifs++;
      testes++;
    } else if (v === 'moins') testes++;
  });
  const total = reg.grappe.tests.length;
  const seuil = reg.grappe.seuil;
  return {
    positifs,
    testes,
    total,
    nonFaits: total - testes,
    seuil,
    seuilAtteint: seuil ? positifs >= seuil : null,
  };
}

function _osteoGrappeTexte(g) {
  if (!g || g.testes === 0) return 'Aucun test de la grappe renseigné.';
  let t = g.positifs + ' positif(s) sur ' + g.testes + ' testé(s)';
  if (g.nonFaits > 0) t += ' (' + g.nonFaits + ' non fait(s) sur ' + g.total + ')';
  t += '.';
  if (g.seuil) {
    if (g.seuilAtteint) t += ' Seuil de ' + g.seuil + ' atteint.';
    else if (g.nonFaits > 0 && g.positifs + g.nonFaits >= g.seuil)
      t += ' Seuil de ' + g.seuil + ' non atteint sur les tests faits ; la grappe est incomplète.';
    else t += ' Seuil de ' + g.seuil + ' non atteint.';
  }
  return t;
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
      ? 'Faible preuve : saisissable, mais ne compte dans aucune grappe ni règle d’orientation'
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
  return (
    '<div class="osteo-test"><div class="osteo-test-n">' +
    nom +
    ' ' +
    _oxEtiq(t) +
    '</div><div class="osteo-test-c">' +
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
      'Faible reproductibilité entre examinateurs : saisie possible, jamais utilisée dans une grappe ni dans une règle d’orientation.'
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
  let h = '';
  h += _oxMobilite(reg);
  h += '<div class="osteo-sstitre osteo-titre">Tests</div>';
  h += _oNote(
    'Résultat + / − / non fait ; un test « non fait » ne compte jamais comme négatif. [A] [B] [C] : niveau de preuve ; * = étiquette provisoire, à contrôler.'
  );
  h += reg.tests.map((t) => _oxTest(reg, t)).join('');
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
  if (reg.grappe) {
    h +=
      '<div class="osteo-sstitre osteo-titre">' +
      _oEsc(reg.grappe.titre) +
      ' (' +
      _oEsc(reg.grappe.source) +
      ')</div>' +
      '<div id="osteo-grappe-' +
      reg.id +
      '" class="osteo-bandeau info" role="status"></div>' +
      _oNote(_oEsc(reg.grappe.note));
  }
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
        'Un test positif alimentera la synthèse (lot O3) sans jamais être imposé. Les tests de faible preuve [C] ne comptent dans aucune grappe.'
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
    const g = _osteoGrappe(d, reg.id);
    if (g) {
      set('osteo-grappe-' + reg.id, g.seuilAtteint ? 'attention' : 'info', _osteoGrappeTexte(g));
    }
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
