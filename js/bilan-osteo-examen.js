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
  {
    id: 'hanc',
    nom: 'Hanche',
    mvts: [
      ['flex', 'Flexion'],
      ['ext', 'Extension'],
      ['abd', 'Abduction'],
      ['add', 'Adduction'],
      ['ri', 'Rotation interne'],
      ['re', 'Rotation externe'],
    ],
    tests: [
      {
        id: 'hanche_fadir',
        fr: 'Flexion-adduction-rotation interne (FADIR)',
        en: 'Flexion-Adduction-Internal Rotation (FADIR) / impingement test',
        p: 'B',
        cote: true,
      },
      {
        id: 'hanche_flex_rotint',
        fr: 'Flexion-rotation interne',
        en: 'Flexion-Internal Rotation test',
        p: 'C',
        cote: true,
      },
      { id: 'hanche_faber', fr: 'FABER (Patrick)', en: 'FABER / Patrick test', p: 'C', cote: true },
      {
        id: 'hanche_irop',
        fr: 'Rotation interne en piston/surpression (IROP)',
        en: 'Internal Rotation Over Pressure (IROP)',
        p: 'C',
        cote: true,
      },
      {
        id: 'hanche_squat_post',
        fr: 'Squat avec douleur postérieure',
        en: 'Squat causing posterior pain',
        p: 'B',
        cote: true,
      },
      {
        id: 'hanche_abd_add_pass',
        fr: 'Douleur inguinale à l’abduction/adduction passive',
        en: 'Groin pain on passive abduction/adduction',
        p: 'B',
        cote: true,
      },
      {
        id: 'hanche_faiblesse_abd',
        fr: 'Faiblesse des abducteurs',
        en: 'Abductor weakness',
        p: 'B',
        cote: true,
      },
      {
        id: 'hanche_adduction_pass',
        fr: 'Limitation de l’adduction passive',
        en: 'Decreased passive hip adduction',
        p: 'B',
        cote: true,
      },
      {
        id: 'hanche_rotint_limit',
        fr: 'Limitation de la rotation interne passive',
        en: 'Decreased passive internal rotation',
        p: 'B',
        cote: true,
      },
      {
        id: 'hanche_cpr_sutlive',
        fr: 'Règle de prédiction clinique de Sutlive (4/5 critères)',
        en: 'Sutlive clinical prediction rule (≥4/5)',
        p: 'C',
        cote: true,
      },
      {
        id: 'hanche_palp_gluteal',
        fr: 'Palpation du tendon glutéal (grand trochanter)',
        en: 'Gluteal tendon palpation',
        p: 'B',
        cote: true,
      },
      {
        id: 'hanche_abd_resistee',
        fr: 'Abduction résistée de hanche',
        en: 'Resisted hip abduction test',
        p: 'B',
        cote: true,
      },
      {
        id: 'hanche_lag_sign',
        fr: 'Signe du retard (Hip Lag Sign)',
        en: 'Hip Lag Sign',
        p: 'C',
        cote: true,
      },
      {
        id: 'hanche_trendelenburg',
        fr: 'Test de Trendelenburg / appui monopodal',
        en: 'Trendelenburg / single-leg stance test',
        p: 'C',
        cote: true,
      },
      {
        id: 'hanche_instab_prone',
        fr: 'Test d’instabilité en procubitus',
        en: 'Prone instability test',
        p: 'C',
        cote: true,
      },
      {
        id: 'hanche_abheer',
        fr: 'Abduction-hyperextension-rotation externe (AB-HEER)',
        en: 'AB-HEER test',
        p: 'C',
        cote: true,
      },
    ],
  },
  {
    id: 'gen',
    nom: 'Genou',
    mvts: [
      ['flex', 'Flexion'],
      ['ext', 'Extension'],
    ],
    tests: [
      { id: 'genou_lachman', fr: 'Test de Lachman', en: 'Lachman test', p: 'A', cote: true },
      { id: 'genou_pivot_shift', fr: 'Pivot shift', en: 'Pivot shift test', p: 'A', cote: true },
      {
        id: 'genou_tiroir_ant',
        fr: 'Tiroir antérieur',
        en: 'Anterior drawer test',
        p: 'B',
        cote: true,
      },
      {
        id: 'genou_ex_composite_lca',
        fr: 'Examen clinique composite LCA',
        en: 'Composite clinical examination ACL',
        p: 'B',
        cote: true,
      },
      { id: 'genou_mcmurray', fr: 'Test de McMurray', en: 'McMurray test', p: 'B', cote: true },
      {
        id: 'genou_interligne',
        fr: 'Palpation de l’interligne articulaire',
        en: 'Joint line tenderness',
        p: 'B',
        cote: true,
      },
      {
        id: 'genou_thessaly',
        fr: 'Test de Thessaly (20°)',
        en: 'Thessaly test (20°)',
        p: 'B',
        cote: true,
      },
      {
        id: 'genou_apley',
        fr: 'Test d’Apley (compression)',
        en: 'Apley grind test',
        p: 'C',
        cote: true,
      },
      {
        id: 'genou_cluster_decary',
        fr: 'Cluster anamnèse + examen (Décary 2018)',
        en: 'Décary history + exam cluster',
        p: 'B',
        cote: true,
      },
      {
        id: 'genou_tiroir_post',
        fr: 'Tiroir postérieur',
        en: 'Posterior drawer test',
        p: 'C',
        cote: true,
      },
      {
        id: 'genou_sag',
        fr: 'Signe du affaissement tibial (sag sign / Godfrey)',
        en: 'Posterior sag sign',
        p: 'C',
        cote: true,
      },
      {
        id: 'genou_quad_actif',
        fr: 'Test d’activation du quadriceps',
        en: 'Quadriceps active test',
        p: 'C',
        cote: true,
      },
      {
        id: 'genou_ex_composite_lcp',
        fr: 'Examen clinique composite LCP',
        en: 'Composite clinical examination PCL',
        p: 'B',
        cote: true,
      },
      {
        id: 'genou_valgus',
        fr: 'Stress en valgus (LLI)',
        en: 'Valgus stress test',
        p: 'C',
        cote: true,
      },
      {
        id: 'genou_varus',
        fr: 'Stress en varus (LLE)',
        en: 'Varus stress test',
        p: 'C',
        cote: true,
      },
      {
        id: 'genou_patellar_tilt',
        fr: 'Test d’inclinaison patellaire',
        en: 'Patellar tilt test',
        p: 'C',
        cote: true,
      },
      {
        id: 'genou_squat_pfps',
        fr: 'Squat (reproduction de la douleur)',
        en: 'Squatting test',
        p: 'C',
        cote: true,
      },
      {
        id: 'genou_cook_pfps',
        fr: 'Tests cliniques SFP (global)',
        en: 'PFPS clinical tests (22 tests)',
        p: 'C',
        cote: true,
      },
      {
        id: 'genou_epanchement',
        fr: 'Examen clinique de l’épanchement (choc rotulien/sweep)',
        en: 'Clinical examination for knee effusion',
        p: 'C',
        cote: true,
      },
    ],
  },
  {
    id: 'chev',
    nom: 'Cheville',
    mvts: [
      ['df', 'Dorsiflexion'],
      ['pf', 'Flexion plantaire'],
      ['inv', 'Inversion'],
      ['ev', 'Éversion'],
    ],
    tests: [
      {
        id: 'ch_ent_01',
        fr: 'Examen physique différé à J4-5 (tiroir antérieur + palpation)',
        en: 'Delayed physical examination (day 5)',
        p: 'A',
        cote: true,
      },
      {
        id: 'ch_ent_02',
        fr: 'Tiroir antérieur de cheville',
        en: 'Anterior drawer test',
        p: 'B',
        cote: true,
      },
      {
        id: 'ch_ent_03',
        fr: 'Inclinaison talienne (stress en inversion)',
        en: 'Talar tilt / inversion stress test',
        p: 'C',
        cote: true,
      },
      {
        id: 'ch_ent_04',
        fr: 'Tiroir postérieur / test de Hertel (cheville)',
        en: 'Posterior drawer test / Hertel ankle tests',
        p: 'C',
        cote: true,
      },
      {
        id: 'ch_ott_01',
        fr: 'Règles d’Ottawa de la cheville et du médio-pied',
        en: 'Ottawa ankle rules',
        p: 'A',
        cote: true,
      },
      {
        id: 'ch_ott_02',
        fr: 'Règles d’Ottawa – méta-analyse récente (fractures de cheville, adultes)',
        en: 'Ottawa ankle rules (updated meta-analysis)',
        p: 'A',
        cote: true,
      },
      {
        id: 'ch_syn_01',
        fr: 'Test de compression du mollet/tibio-fibulaire (squeeze test)',
        en: 'Squeeze test',
        p: 'B',
        cote: true,
      },
      {
        id: 'ch_syn_02',
        fr: 'Test de rotation externe (stress dorsiflexion-RE)',
        en: 'External rotation / dorsiflexion-external rotation stress test',
        p: 'B',
        cote: true,
      },
      {
        id: 'ch_syn_03',
        fr: 'Palpation de la syndesmose',
        en: 'Syndesmosis ligament palpation',
        p: 'B',
        cote: true,
      },
      {
        id: 'ch_syn_04',
        fr: 'Fente en dorsiflexion (dorsiflexion lunge)',
        en: 'Dorsiflexion lunge test',
        p: 'B',
        cote: true,
      },
      {
        id: 'ch_ach_01',
        fr: 'Test de Thompson (compression du mollet)',
        en: 'Thompson (calf squeeze) test',
        p: 'A',
        cote: true,
      },
      { id: 'ch_ach_02', fr: 'Test de Matles', en: 'Matles test', p: 'B', cote: true },
      {
        id: 'ch_ach_03',
        fr: 'Test de Copeland (brassard)',
        en: 'Copeland test',
        p: 'C',
        cote: true,
      },
      {
        id: 'ch_ach_04',
        fr: 'Palpation du défect (gap)',
        en: 'Palpation for gap',
        p: 'C',
        cote: true,
      },
      {
        id: 'ch_ach_05',
        fr: 'Test de Silfverskiöld (gastrocnémien vs soléaire)',
        en: 'Silfverskiöld test',
        p: 'C',
        cote: true,
      },
      {
        id: 'ch_tt_01',
        fr: 'Test de triple compression (TCST)',
        en: 'Triple compression stress test',
        p: 'C',
        cote: true,
      },
      {
        id: 'ch_tt_02',
        fr: 'Signe de Tinel du tarsien',
        en: 'Tinel sign (tarsal tunnel)',
        p: 'C',
        cote: true,
      },
      {
        id: 'ch_tt_03',
        fr: 'Test dorsiflexion-éversion',
        en: 'Dorsiflexion-eversion test',
        p: 'C',
        cote: true,
      },
    ],
  },
  {
    id: 'pied',
    nom: 'Pied',
    mvts: [['hallux', 'Extension du gros orteil (1re métatarsophalangienne)']],
    tests: [
      { id: 'pi_fp_01', fr: 'Test du Windlass', en: 'Windlass test', p: 'B', cote: true },
      {
        id: 'pi_fp_02',
        fr: 'Palpation du calcanéum (douleur insertionnelle)',
        en: 'Heel palpation / medial calcaneal tubercle tenderness',
        p: 'C',
        cote: true,
      },
      {
        id: 'pi_mo_01',
        fr: 'Clic rapporté par le patient',
        en: 'Patient-reported clicking',
        p: 'B',
        cote: true,
      },
      {
        id: 'pi_mo_02',
        fr: 'Test de sensibilité de l’espace interdigital modifié (pincement pouce-index)',
        en: 'Modified webspace tenderness (thumb-index finger squeeze) test',
        p: 'B',
        cote: true,
      },
      { id: 'pi_mo_03', fr: 'Signe de Mulder', en: 'Mulder sign / click test', p: 'C', cote: true },
      {
        id: 'pi_mo_04',
        fr: 'Sensation de ’marcher sur un caillou’',
        en: '’Walking on a pebble’ symptom',
        p: 'C',
        cote: true,
      },
    ],
  },
  {
    id: 'coud',
    nom: 'Coude',
    mvts: [
      ['flex', 'Flexion'],
      ['ext', 'Extension'],
      ['pro', 'Pronation'],
      ['sup', 'Supination'],
    ],
    tests: [
      { id: 'co_el_01', fr: 'Test de Cozen', en: 'Cozen test', p: 'B', cote: true },
      {
        id: 'co_el_02',
        fr: 'Différence de force de préhension coude fléchi/étendu',
        en: 'Grip strength difference elbow flexion vs extension',
        p: 'B',
        cote: true,
      },
      { id: 'co_el_03', fr: 'Test de Mill', en: 'Mill test', p: 'C', cote: true },
      {
        id: 'co_el_04',
        fr: 'Test de Maudsley (extension du 3e doigt contre résistance)',
        en: 'Maudsley test',
        p: 'C',
        cote: true,
      },
      {
        id: 'co_el_05',
        fr: 'Tests Cook/Cleland, Hegedus, Huisstede',
        en: 'Cook / Cleland, Hegedus, Huisstede tests',
        p: 'C',
        cote: true,
      },
      {
        id: 'co_em_01',
        fr: 'Douleur à la palpation de l’épitrochlée + flexion/pronation contre résistance',
        en: 'Medial epicondyle palpation / resisted wrist flexion-pronation',
        p: 'C',
        cote: true,
      },
      {
        id: 'co_nu_01',
        fr: 'Signe de Tinel au coude',
        en: 'Tinel sign (cubital tunnel)',
        p: 'B',
        cote: true,
      },
      {
        id: 'co_nu_02',
        fr: 'Test de flexion du coude (30 s)',
        en: 'Elbow flexion test',
        p: 'C',
        cote: true,
      },
      {
        id: 'co_nu_03',
        fr: 'Test de pression-flexion',
        en: 'Pressure-flexion test',
        p: 'B',
        cote: true,
      },
      {
        id: 'co_nu_04',
        fr: 'Scratch collapse test (coude)',
        en: 'Scratch collapse test – cubital tunnel',
        p: 'C',
        cote: true,
      },
    ],
  },
  {
    id: 'main',
    nom: 'Poignet et main',
    mvts: [
      ['flex', 'Flexion'],
      ['ext', 'Extension'],
      ['rad', 'Inclinaison radiale'],
      ['uln', 'Inclinaison ulnaire'],
    ],
    tests: [
      { id: 'pm_cc_01', fr: 'Test de Phalen', en: 'Phalen test', p: 'A', cote: true },
      {
        id: 'pm_cc_02',
        fr: 'Signe de Tinel (poignet)',
        en: 'Tinel sign (wrist)',
        p: 'A',
        cote: true,
      },
      {
        id: 'pm_cc_03',
        fr: 'Compression carpienne (test de Durkan)',
        en: 'Carpal compression test / Durkan',
        p: 'A',
        cote: true,
      },
      {
        id: 'pm_cc_04',
        fr: 'Diagramme de la main de Katz (classique/probable)',
        en: 'Katz hand diagram',
        p: 'B',
        cote: true,
      },
      {
        id: 'pm_cc_05',
        fr: 'Test de Mondelli / Ashworth 2011 (examen clinique)',
        en: 'Mondelli / Ashworth review',
        p: 'C',
        cote: true,
      },
      {
        id: 'pm_cc_06',
        fr: 'Provocation (Phalen/Durkan) vs électrodiagnostic – étude récente',
        en: 'Provocative tests vs electrodiagnosis (single study)',
        p: 'C',
        cote: true,
      },
      { id: 'pm_dq_01', fr: 'Test de Finkelstein', en: 'Finkelstein test', p: 'C', cote: true },
      {
        id: 'pm_dq_02',
        fr: 'Test WHAT (hyperflexion du poignet et abduction du pouce)',
        en: 'WHAT test',
        p: 'C',
        cote: true,
      },
      {
        id: 'pm_sl_01',
        fr: 'Test de Watson (scaphoid shift)',
        en: 'Watson scaphoid shift test',
        p: 'B',
        cote: true,
      },
      {
        id: 'pm_tf_01',
        fr: 'Signe de la fovea ulnaire',
        en: 'Ulnar fovea sign',
        p: 'B',
        cote: true,
      },
      {
        id: 'pm_tf_02',
        fr: 'Test de stress ulnocarpien / grinding',
        en: 'Ulnocarpal stress / ulna grinding test',
        p: 'C',
        cote: true,
      },
      { id: 'pm_al_01', fr: 'Test d’Allen', en: 'Allen test', p: 'C', cote: true },
    ],
  },
  {
    id: 'thor',
    nom: 'Thorax et côtes',
    mvts: [
      ['flex', 'Flexion'],
      ['ext', 'Extension'],
      ['incl_d', 'Inclinaison droite'],
      ['incl_g', 'Inclinaison gauche'],
      ['rot_d', 'Rotation droite'],
      ['rot_g', 'Rotation gauche'],
    ],
    tests: [
      {
        id: 'thx_cv_palp_mob',
        fr: 'Palpation de mobilité costo-vertébrale (springing côte, mobilité en inspiration/expiration)',
        en: 'Costovertebral joint mobility palpation',
        p: 'C',
        cote: true,
      },
      {
        id: 'thx_cv_pain_prov',
        fr: 'Test de provocation douleur (pression postéro-antérieure sur côte / angle costal)',
        en: 'Rib/costovertebral pain provocation',
        p: 'C',
        cote: true,
      },
      {
        id: 'thx_cv_resp',
        fr: 'Évaluation du mouvement costal à la respiration (pompe/anse de seau)',
        en: 'Rib motion palpation during respiration',
        p: 'C',
      },
      {
        id: 'thx_fx_tender',
        fr: 'Douleur à la palpation focale de la côte',
        en: 'Focal rib tenderness / point tenderness',
        p: 'B',
        cote: true,
      },
      {
        id: 'thx_fx_deform',
        fr: 'Déformation thoracique palpable / crépitation',
        en: 'Chest deformity / crepitus',
        p: 'C',
        cote: true,
      },
      {
        id: 'thx_fx_redflags',
        fr: 'Signes d’alerte thoraciques (traumatisme, dyspnée, fièvre, douleur non mécanique, ATCD cancer, âge)',
        en: 'Red flags for serious thoracic pathology',
        p: 'C',
      },
      {
        id: 'thx_mech_repro',
        fr: 'Reproduction de la douleur par mouvement/palpation du rachis thoracique et de la paroi',
        en: 'Reproduction of chest wall pain by movement/palpation',
        p: 'C',
        cote: true,
      },
      {
        id: 'thx_mech_motion_palp',
        fr: 'Palpation de mouvement intervertébral thoracique',
        en: 'Thoracic intervertebral motion palpation',
        p: 'C',
        cote: true,
      },
    ],
  },
  {
    id: 'atm',
    nom: 'ATM (articulation temporo-mandibulaire)',
    mvts: [
      ['lat_d', 'Latéralité droite'],
      ['lat_g', 'Latéralité gauche'],
      ['prot', 'Protrusion'],
    ],
    tests: [
      {
        id: 'atm_dctmd_myalgie',
        fr: 'Critères DC/TMD Axe I : myalgie / douleur myofasciale (palpation temporal/masséter + douleur familière)',
        en: 'DC/TMD Axis I myalgia/myofascial pain criteria',
        p: 'A',
        cote: true,
      },
      {
        id: 'atm_dctmd_arthralgie',
        fr: 'Critères DC/TMD : arthralgie (douleur ATM à la palpation/mouvement)',
        en: 'DC/TMD arthralgia criteria',
        p: 'A',
        cote: true,
      },
      {
        id: 'atm_ddr',
        fr: 'Critères DC/TMD : déplacement discal avec réduction (clic reproductible)',
        en: 'DC/TMD disc displacement with reduction',
        p: 'B',
        cote: true,
      },
      {
        id: 'atm_ddsr_limit',
        fr: 'Critères DC/TMD : déplacement discal sans réduction avec limitation d’ouverture',
        en: 'DC/TMD disc displacement without reduction with limited opening',
        p: 'A',
        cote: true,
      },
      {
        id: 'atm_ddsr_nolimit',
        fr: 'DC/TMD : déplacement discal sans réduction sans limitation d’ouverture',
        en: 'DC/TMD disc displacement without reduction without limited opening',
        p: 'C',
        cote: true,
      },
      {
        id: 'atm_arthrose',
        fr: 'DC/TMD : arthrose / maladie dégénérative de l’ATM (crépitation)',
        en: 'DC/TMD degenerative joint disease',
        p: 'C',
        cote: true,
      },
      {
        id: 'atm_bruits',
        fr: 'Bruit articulaire (clic/crépitation) à l’auscultation/palpation',
        en: 'TMJ joint sounds on palpation',
        p: 'C',
        cote: true,
      },
      {
        id: 'atm_ouverture',
        fr: 'Mesure de l’ouverture buccale maximale (active/passive, sans/avec douleur)',
        en: 'Maximum mouth opening measurement',
        p: 'C',
      },
    ],
  },
  {
    id: 'neur',
    nom: 'Neurologie',
    mvts: [],
    tests: [
      {
        id: 'neu_reflexes',
        fr: 'Réflexes ostéo-tendineux (bicipital, tricipital, stylo-radial)',
        en: 'Deep tendon reflexes (cervical)',
        p: 'C',
        cote: true,
      },
      {
        id: 'neu_myotomes',
        fr: 'Myotomes (force segmentaire)',
        en: 'Myotome testing',
        p: 'C',
        cote: true,
      },
      {
        id: 'neu_dermatomes',
        fr: 'Dermatomes (sensibilité)',
        en: 'Dermatome sensory testing',
        p: 'C',
        cote: true,
      },
      {
        id: 'neu_cluster_wainner',
        fr: 'Cluster de Wainner (Spurling A, ULTT A, distraction, rotation cervicale <60°) – 4/4 positifs',
        en: 'Wainner cervical radiculopathy cluster (4/4)',
        p: 'B',
        cote: true,
      },
      { id: 'neu_hoffmann', fr: 'Signe de Hoffmann', en: 'Hoffmann’s sign', p: 'B', cote: true },
      { id: 'neu_babinski', fr: 'Signe de Babinski', en: 'Babinski sign', p: 'B', cote: true },
      {
        id: 'neu_inv_supinator',
        fr: 'Signe du supinateur inversé',
        en: 'Inverted supinator sign',
        p: 'B',
        cote: true,
      },
      { id: 'neu_gait', fr: 'Anomalie de la marche', en: 'Gait deviation', p: 'B' },
      {
        id: 'neu_cluster_cook3',
        fr: 'Cluster de Cook ≥3/5 positifs (marche, Hoffmann, supinateur inversé, Babinski, âge >45)',
        en: 'Cook CSM cluster ≥3/5',
        p: 'B',
      },
      {
        id: 'neu_cluster_cook1',
        fr: 'Cluster de Cook ≥1/5 positif (0/5 positif = exclusion)',
        en: 'Cook CSM cluster ≥1/5 positive (0/5 rules out)',
        p: 'B',
      },
      {
        id: 'neu_slr',
        fr: 'Lasègue / Straight Leg Raise (SLR)',
        en: 'Straight leg raise (Lasègue)',
        p: 'B',
        cote: true,
      },
      {
        id: 'neu_slr_cross',
        fr: 'Lasègue croisé / SLR croisé',
        en: 'Crossed straight leg raise',
        p: 'B',
        cote: true,
      },
      {
        id: 'neu_slump_dis',
        fr: 'Slump test (hernie discale lombaire)',
        en: 'Slump test',
        p: 'B',
        cote: true,
      },
      {
        id: 'neu_cauda',
        fr: 'Signes d’alerte syndrome de la queue de cheval (anesthésie en selle, troubles sphinctériens, déficit moteur bilatéral)',
        en: 'Cauda equina syndrome red flags',
        p: 'C',
      },
    ],
  },
  {
    id: 'nd',
    nom: 'Neurodynamique',
    mvts: [],
    tests: [
      {
        id: 'nd_ulnt1',
        fr: 'ULNT1 / ULTT-A (nerf médian)',
        en: 'Upper limb neurodynamic test 1 (median)',
        p: 'B',
        cote: true,
      },
      {
        id: 'nd_ulnt2',
        fr: 'ULNT2 (radial) – ULNT2b',
        en: 'Upper limb neurodynamic test (radial nerve)',
        p: 'C',
        cote: true,
      },
      {
        id: 'nd_ulnt3',
        fr: 'ULNT3 (nerf ulnaire)',
        en: 'Upper limb neurodynamic test 3 (ulnar)',
        p: 'C',
        cote: true,
      },
      {
        id: 'nd_slr_nd',
        fr: 'SLR neurodynamique (variantes sensibilisantes)',
        en: 'Neurodynamic SLR',
        p: 'B',
        cote: true,
      },
      { id: 'nd_slump', fr: 'Slump neurodynamique', en: 'Slump test', p: 'B', cote: true },
      {
        id: 'nd_pkb',
        fr: 'PKB (Prone Knee Bend) / test de tension fémorale',
        en: 'Prone knee bend / femoral nerve slump',
        p: 'C',
        cote: true,
      },
    ],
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
  // ---- O2b (24/12/2026) : chiffres lus dans la littérature en ligne, tests témoins recoupés avec les articles ----
  hanche_fadir: {
    se: null,
    seTxt: '94-99',
    sp: null,
    q: 'ma',
    p: 'fai',
    src: 'Reiman MP et al., Br J Sports Med 2015;49(12):811 (PMID 25515771)',
    rem: 'Se poolée 0,94 (IC95 0,90-0,97) à 0,99 (0,98-1,00) selon l’analyse ; DOR 5,71-7,82 ; Valeur de dépistage seulement ; 1 seule étude de haute qualité sur 21. Patients adressés en chirurgie (biais de spectre). Recoupe Dhillon 2025 (Se max 100% labrum, Sp FADIR max 47% FAI, valeurs extrêmes d’études isolées).',
  },
  hanche_flex_rotint: {
    se: 96,
    sp: null,
    q: 'ma',
    p: 'fai',
    src: 'Reiman MP et al., Br J Sports Med 2015;49(12):811 (PMID 25515771)',
    rem: 'Se poolée 0,96 (IC95 0,81-0,99), DOR 8,36 (0,41-171,3) ; Dépistage seulement, preuve faible.',
  },
  hanche_squat_post: {
    se: 24,
    sp: 96,
    q: 'rs',
    p: 'arthrose_hanche',
    src: 'Metcalfe D et al., JAMA 2019;322(23):2323-33 (PMID 31846019)',
    rem: 'LR+ 6,1 (1,3-29) ; patients douleur hanche/aine en soins primaires, réf. radiographie ; discriminant pour confirmer.',
  },
  hanche_abd_add_pass: {
    se: 33,
    sp: 94,
    q: 'rs',
    p: 'arthrose_hanche',
    src: 'Metcalfe D et al., JAMA 2019;322(23):2323-33 (PMID 31846019)',
    rem: 'LR+ 5,7 (1,6-20) ; réf. radiographie.',
  },
  hanche_faiblesse_abd: {
    se: 44,
    sp: 90,
    q: 'rs',
    p: 'arthrose_hanche',
    src: 'Metcalfe D et al., JAMA 2019;322(23):2323-33 (PMID 31846019)',
    rem: 'LR+ 4,5 (2,4-8,4).',
  },
  hanche_adduction_pass: {
    se: 80,
    sp: 81,
    q: 'rs',
    p: 'arthrose_hanche',
    src: 'Metcalfe D et al., JAMA 2019;322(23):2323-33 (PMID 31846019)',
    rem: 'LR+ 4,2 ; LR- 0,25 si adduction normale (aide à exclure) ; goniomètre ou comparaison côté sain.',
  },
  hanche_rotint_limit: {
    se: 66,
    sp: 79,
    q: 'rs',
    p: 'arthrose_hanche',
    src: 'Metcalfe D et al., JAMA 2019;322(23):2323-33 (PMID 31846019)',
    rem: 'LR+ 3,2 (1,7-6,0).',
  },
  hanche_lag_sign: {
    se: 89,
    sp: 97,
    q: 'e',
    p: 'gtps',
    src: 'Kaltenborn A et al., PLoS One 2014;9(3):e91560 (PMID 24622208)',
    rem: 'Prédiction de lésion des abducteurs à l’IRM ; n=26 seulement, étude monocentrique, pas de réplication.',
  },
  genou_lachman: {
    se: 85,
    sp: 94,
    q: 'ma',
    p: 'lca',
    src: 'Benjaminse A et al., J Orthop Sports Phys Ther 2006;36(5):267-88 (PMID 16715828)',
    rem: 'IC95 Se 83-87, Sp 92-95. Aussi Jackson 2003 (Lachman plus sensible/spécifique que le tiroir) ; Solomon 2001 LR+ 25,0 (2,7-651) LR- 0,1. Décary 2017 : seul test individuel valide (LR+ 10,2 ; LR- 0,2).',
  },
  genou_pivot_shift: {
    se: 24,
    sp: 98,
    q: 'ma',
    p: 'lca',
    src: 'Benjaminse A et al., J Orthop Sports Phys Ther 2006;36(5):267-88 (PMID 16715828)',
    rem: 'IC95 Se 21-27, Sp 96-99 ; confirmation seulement (Se faible), difficile à réaliser en aigu/patient contracté.',
  },
  genou_tiroir_ant: {
    se: 92,
    sp: 91,
    q: 'ma',
    p: 'lca',
    src: 'Benjaminse A et al., J Orthop Sports Phys Ther 2006;36(5):267-88 (PMID 16715828)',
    rem: 'Valeurs en pathologie chronique (IC95 Se 88-95, Sp 87-94) ; non satisfaisant en phase aiguë.',
  },
  genou_ex_composite_lca: {
    se: 74,
    sp: 95,
    q: 'rs',
    p: 'lca',
    src: 'Jackson JL et al., Ann Intern Med 2003;139(7):575-88 (PMID 14530229)',
    rem: 'Après histoire évocatrice ; Solomon 2001 : LR+ 25,0 (2,1-306), LR- 0,04.',
  },
  genou_mcmurray: {
    se: 61,
    sp: 84,
    q: 'ma',
    p: 'menisque',
    src: 'Smith BE et al., Evid Based Med 2015;20(3):88-97 (PMID 25724195)',
    rem: 'Se IC95 45-74, Sp 69-92 ; qualité des études faible. Autres : Hegedus 2007 Se 0,70/Sp 0,71 (JOSPT, PMID 17939613) ; Jackson 2003 Se 0,52/Sp 0,97 ; Solomon 2001 LR+ 1,3 (0,9-1,7).',
  },
  genou_interligne: {
    se: 83,
    sp: 83,
    q: 'ma',
    p: 'menisque',
    src: 'Smith BE et al., Evid Based Med 2015;20(3):88-97 (PMID 25724195)',
    rem: 'Se IC95 73-90, Sp 61-94. Hegedus 2007 : Se 0,63/Sp 0,77 ; Jackson 2003 Se 0,75/Sp 0,27 -> très hétérogène.',
  },
  genou_thessaly: {
    se: 75,
    sp: 87,
    q: 'ma',
    p: 'menisque',
    src: 'Smith BE et al., Evid Based Med 2015;20(3):88-97 (PMID 25724195)',
    rem: 'Se IC95 53-89, Sp 65-96 ; 2 ou 3 études seulement, preuve faible.',
  },
  genou_apley: {
    se: 60,
    sp: 70,
    q: 'ma',
    p: 'menisque',
    src: 'Hegedus EJ et al., J Orthop Sports Phys Ther 2007;37(9):541-50 (PMID 17939613)',
    rem: 'Hétérogène, aucun test unique suffisant.',
  },
  genou_ex_composite_lcp: {
    se: 81,
    sp: 95,
    q: 'rs',
    p: 'lcp',
    src: 'Jackson JL et al., Ann Intern Med 2003;139(7):575-88 (PMID 14530229)',
    rem: 'Solomon 2001 : LR+ 21,0 (2,1-205), LR- 0,05 ; aucun test individuel évaluable.',
  },
  genou_epanchement: {
    se: 32,
    sp: 96,
    q: 'e',
    p: 'epanch',
    src: 'Chakyr N et al., Cureus 2026;18(9):e116265 (PMID 42889892)',
    rem: 'Réf. échographie, 400 genoux/200 patients ; LR+ 7,04 LR- 0,71 ; Se plus basse si surpoids/obésité. Technique exacte (ballottement/sweep) non précisée dans l’abstract, et les tests individuels ne sont pas distingués.',
  },
  ch_ent_01: {
    se: 96,
    sp: 84,
    q: 'e',
    p: 'entorse_chev',
    src: 'van Dijk CN et al., Acta Orthop Scand 1996;67(6):566-70 (160 entorses ; réf. arthrographie)',
    rem: 'Meilleure performance globale à J5 (Se 96 %, Sp 84 %) ; l’examen précoce (<48 h) est moins précis.',
  },
  ch_ent_02: {
    se: 58,
    sp: 100,
    q: 'rs',
    p: 'entorse_chev',
    src: 'Schwieterman B et al., Int J Sports Phys Ther 2013;8(6):871-9 (PMC3812842) – données recalculées par les auteurs de la revue',
    rem: 'Se/Sp très variables selon le délai et la technique',
  },
  ch_ent_03: {
    se: 50,
    sp: 88,
    q: 'rs',
    p: 'entorse_chev',
    src: 'Schwieterman B et al., Int J Sports Phys Ther 2013;8(6):871-9',
    rem: 'Une seule étude sous-jacente ; Se faible. Test de stress du ligament calcanéo-fibulaire.',
  },
  ch_ott_01: {
    se: 98,
    sp: 32,
    q: 'ma',
    p: 'ottawa',
    src: 'Bachmann LM et al., BMJ 2003;326:417 (PMID 12595378 ; 27 études, 15 581 patients)',
    rem: 'Se poolée 97,6 % (96,4-98,9) ; Sp = MÉDIANE des études 31,5 % (écart interquartile 23,8-44,4), non poolée par les auteurs. Règle d’exclusion : Sp faible, ne sert pas à confirmer.',
  },
  ch_ott_02: {
    se: 92,
    sp: 35,
    q: 'ma',
    p: 'ottawa',
    src: 'Revisiting the Diagnostic Accuracy of Ottawa Ankle Rules for Ankle Fractures, revue systématique et méta-analyse, PMC13412104 (2026)',
    rem: 'Se 0,92 [0,91-0,93] ; Sp 0,35 [0,34-0,36] ; texte lu.',
  },
  ch_syn_01: {
    se: null,
    sp: 85,
    q: 'ma',
    p: 'syndesmose',
    src: 'Diagnostic accuracy of clinical tests assessing ligamentous injury of the ankle syndesmosis: SR with MA, PubMed 33774464 (2021) – Sp 85 % (IC 81-89) ; Se non relevée',
    rem: 'Sp la plus élevée des tests (confirmation). Sman 2015 BJSM (étude unique, vs IRM) : Sp 88 %, LR+ 2,15 (IC 0,86-5,39)',
  },
  ch_syn_02: {
    se: null,
    sp: 78,
    q: 'ma',
    p: 'syndesmose',
    src: 'Même MA 2021 (PubMed 33774464) – Sp 78 % (IC 73-82)',
    rem: '',
  },
  ch_syn_03: {
    se: 92,
    sp: null,
    q: 'ma',
    p: 'syndesmose',
    src: 'MA 2021 (PubMed 33774464) – Se poolée 92 % (IC 79-98) ; Sman 2015 : Se 92 %',
    rem: 'Test de dépistage (Se élevée).',
  },
  ch_syn_04: {
    se: 75,
    sp: null,
    q: 'ma',
    p: 'syndesmose',
    src: 'MA 2021 (PubMed 33774464) – Se 75 % (IC 64-84), 2 études',
    rem: '',
  },
  ch_ach_01: {
    se: 96,
    sp: 93,
    q: 'rs',
    p: 'achille',
    src: 'Reiman MP et al., J Athl Train 2014 (PMC4264655) – Se 0,96 [0,93-0,99], Sp 0,93 [0,75-0,99] ; données primaires : Maffulli N, Am J Sports Med 1998;26:266-70',
    rem: 'Une seule étude primaire (Maffulli 1998, 174 ruptures) ; Sp mesurée sur 28 patients sans rupture seulement.',
  },
  ch_ach_02: {
    se: 88,
    sp: 85,
    q: 'rs',
    p: 'achille',
    src: 'Reiman MP et al., J Athl Train 2014 (PMC4264655) ; Maffulli 1998',
    rem: 'Se 0,88 (0,78-0,94), Sp 0,85 (0,66-0,95) ; même étude unique (Maffulli 1998).',
  },
  ch_ach_03: {
    se: 78,
    sp: null,
    q: 'rs',
    p: 'achille',
    src: 'Reiman MP et al., J Athl Train 2014 (PMC4264655)',
    rem: 'Se 0,78 (0,49-0,94) dans la revue ; Maffulli 1998 : environ 0,80.',
  },
  ch_ach_04: {
    se: 73,
    sp: null,
    q: 'e',
    p: 'achille',
    src: 'Maffulli N, Am J Sports Med 1998;26:266-70 (Se 0,73 patient éveillé)',
    rem: '',
  },
  ch_tt_01: {
    se: 86,
    sp: 100,
    q: 'e',
    p: 'tarsien',
    src: 'PubMed 22405941 (2012) – Se 85,9 %, Sp 100 % (vs critères électrophysiologiques)',
    rem: 'test à valider indépendamment.',
  },
  pi_fp_01: {
    se: 32,
    sp: 100,
    q: 'e',
    p: 'fascia',
    src: 'De Garceau D et al., Foot Ankle Int 2003;24(3):251-5 (Se 32 %, Sp 100 %, en charge/hors charge)',
    rem: 'Étude unique, petit échantillon ; confirme (Sp) mais n’exclut pas.',
  },
  pi_mo_01: {
    se: null,
    sp: 96,
    q: 'rs',
    p: 'morton',
    src: 'Revue systématique du diagnostic du névrome de Morton, Foot Ankle Orthop 2024 (PMC11574893), 9 études – Sp 0,96, LR+ 13,14',
    rem: 'un seul article à faible risque de biais.',
  },
  pi_mo_02: {
    se: 96,
    sp: null,
    q: 'rs',
    p: 'morton',
    src: 'Même revue (PMC11574893) – Se 0,96, LR- 0,04',
    rem: 'exclut si négatif.',
  },
  pi_mo_04: {
    se: null,
    sp: 52,
    q: 'rs',
    p: 'morton',
    src: 'PMC11574893 – Se 43-53 %, Sp 52 %',
    rem: 'Se 43-53 % (fourchette, non retenue comme valeur unique), Sp 52 %. Peu discriminant. Métatarsalgie non spécifique : aucun test chiffré trouvé.',
  },
  co_el_01: {
    se: 91,
    sp: null,
    q: 'rs',
    p: 'epicond_lat',
    src: 'Diagnostic accuracy of examination tests for LET: SR, J Hand Ther 2021 (PubMed 33814224) – Se 91 %',
    rem: 'études à risque de biais élevé/hétérogènes.',
  },
  co_el_03: {
    se: 53,
    sp: null,
    q: 'e',
    p: 'epicond_lat',
    src: 'Étude Ijpr 2014 (ijmhr.org IJPR.2014.699) vs échographie – Se 53 %',
    rem: 'Étude unique, petit effectif ; Cozen 84 %, Maudsley 88 % dans la même étude.',
  },
  co_el_04: {
    se: 88,
    sp: null,
    q: 'e',
    p: 'epicond_lat',
    src: 'Même étude (IJPR 2014) vs échographie',
    rem: '',
  },
  co_nu_01: {
    se: 70,
    sp: null,
    q: 'e',
    p: 'cubital',
    src: 'Novak CB et al., J Hand Surg Am 1994;19:817-20 (PubMed 7806810)',
    rem: '',
  },
  co_nu_02: {
    se: 32,
    sp: null,
    q: 'e',
    p: 'cubital',
    src: 'Novak CB et al., J Hand Surg Am 1994',
    rem: 'Se faible isolé.',
  },
  co_nu_03: {
    se: 91,
    sp: null,
    q: 'e',
    p: 'cubital',
    src: 'Novak CB et al., J Hand Surg Am 1994',
    rem: 'Meilleure Se de la série',
  },
  co_nu_04: {
    se: 64,
    sp: 94,
    q: 'rs',
    p: 'cubital',
    src: 'Revue systématique 2024 (PMC11259385 / PubMed 39036590) – moyennes de 3 études, 121 patients',
    rem: 'Moyennes ± grande dispersion (Se ±0,367) ; biais probable.',
  },
  pm_cc_01: {
    se: 68,
    sp: 73,
    q: 'rs',
    p: 'canal_carpien',
    src: 'MacDermid JC, Wessel J. J Hand Ther 2004;17:309-19 (PubMed 15162113)',
    rem: 'Estimations poolées de la revue systématique.',
  },
  pm_cc_02: {
    se: 50,
    sp: 77,
    q: 'rs',
    p: 'canal_carpien',
    src: 'MacDermid JC, Wessel J. J Hand Ther 2004',
    rem: 'Idem.',
  },
  pm_cc_03: {
    se: 64,
    sp: 83,
    q: 'rs',
    p: 'canal_carpien',
    src: 'MacDermid JC, Wessel J. J Hand Ther 2004 (compression carpienne : Se 64 %, Sp 83 %)',
    rem: '',
  },
  pm_cc_04: {
    se: 80,
    sp: 90,
    q: 'e',
    p: 'canal_carpien',
    src: 'Katz JN et al., J Hand Surg Am 1990;15:360-3 (vs critères cliniques objectifs)',
    rem: 'Étude unique : 63 patients (85 mains), référence = critères cliniques objectifs. Une autre étude (110 patients, référence = conduction nerveuse) donne Se 64 / Sp 73 : le chiffre dépend de la référence.',
  },
  pm_cc_06: {
    se: 50,
    sp: 33,
    q: 'e',
    p: 'canal_carpien',
    src: 'Accuracy of Provocative Tests for CTS, PMC8991863 – Phalen Se 0,50, Sp 0,33 (Durkan Se 0,71, Sp 0,22)',
    rem: 'Contraste avec MacDermid 2004 ; illustre l’hétérogénéité',
  },
  pm_dq_01: {
    se: null,
    sp: 100,
    q: 'e',
    p: 'dequervain',
    src: 'Wu F, Rajpura A, Sandher D. J Wrist Surg 2018 (PMC6103758, doi 10.1055/s-0038-1626690) – Sp 100 % (Eichhoff 89 %)',
    rem: 'Autre étude (Trends Intern Med, doi 10.15761/tim.1000183) conclut que Finkelstein seul ne valide pas le diagnostic.',
  },
  pm_sl_01: {
    se: 50,
    sp: null,
    q: 'e',
    p: 'scapholunaire',
    src: 'Relevance of the Scaphoid Shift Test…, J Clin Med 2022;11(21):6322 (vs arthroscopie)',
    rem: 'Cohorte entière Se 0,50 ; sous-groupe suspicion SL : Se 0,61, Sp 0,62 ; Se 0,66 pour Geissler 3-4. Valeur limitée isolée.',
  },
  pm_tf_01: {
    se: 95,
    sp: 86,
    q: 'e',
    p: 'tfcc',
    src: 'Tay SC et al., J Hand Surg Am 2007;32:438-44 (vs arthroscopie)',
    rem: 'Autre étude (Ou Yang, ANZ J Surg 2021) : Se 89 %, Sp 48 % pour TFCC.',
  },
  pm_al_01: {
    se: 55,
    sp: 92,
    q: 'e',
    p: 'allen',
    src: 'Ann Thorac Surg 2000 (PII S0003-4975(00)01551-4), seuil 6 s, 93 mains',
    rem: 'Référence Doppler ; Se faible, test peu fiable seul.',
  },
  thx_fx_tender: {
    se: 100,
    sp: 0,
    q: 'e',
    p: 'fx_cote',
    src: 'Diagnostic Accuracy of Physical Examination and History Taking in Traumatic Rib Fracture, étude transversale Jahrom (Iran), 2020, PMC7211385 (99 traumatisés, seulement 8 fractures isolées)',
    rem: 'Se 100 % / Sp 0 % (non spécifique). Très petit effectif (8 cas), IC larges, traumatisés : non généralisable à la consultation ostéo. Sensibilité d’un examen clinique ’global’ pour fracture de côte 26,0 % dans Rainer et al., J Trauma 2004;56:1211-3 (PMID 15211127) : un examen clinique normal n’exclut pas.',
  },
  thx_fx_deform: {
    se: 100,
    sp: 0,
    q: 'e',
    p: 'fx_cote',
    src: 'PMC7211385 (même étude)',
    rem: 'Se 100 % / Sp 0 % sur 8 cas ; même réserve. Crépitation en tant que test distinct non chiffrée de façon fiable ici.',
  },
  atm_dctmd_myalgie: {
    se: 86,
    sp: 98,
    q: 'e',
    p: 'atm_myalgie',
    src: 'Schiffman E et al., J Oral Facial Pain Headache 2014;28(1):6-27 (DOI 10.11607/jop.1151)',
    rem: 'Valeurs PLANCHERS du résumé pour les principaux troubles douloureux (Se ≥ 0,86 ; Sp ≥ 0,98), pas une valeur par sous-diagnostic.',
  },
  atm_dctmd_arthralgie: {
    se: 86,
    sp: 98,
    q: 'e',
    p: 'atm_myalgie',
    src: 'Schiffman 2014, JOFPH 28:6-27',
    rem: 'Valeurs PLANCHERS du résumé pour les principaux troubles douloureux (Se ≥ 0,86 ; Sp ≥ 0,98).',
  },
  atm_ddr: {
    se: 46,
    sp: 90,
    q: 's',
    p: 'atm_discal',
    src: 'Tableau 2 de Look/Schiffman dans JOSPT 2014;44(3):182-197 (DOI 10.2519/jospt.2014.4847), ’IIa’',
    rem: 'Chiffre de l’algorithme-expert lu dans le commentaire JOSPT, pas dans l’étude originale ; Schiffman 2014 conclut que les critères DDR et autres lésions intra-articulaires ’manquent de validité pour le diagnostic clinique’ (dépistage seulement, imagerie nécessaire).',
  },
  atm_ddsr_limit: {
    se: 80,
    sp: 97,
    q: 'e',
    p: 'atm_discal',
    src: 'Schiffman 2014, JOFPH 28:6-27 (résumé : ’un trouble intra-articulaire’ Se 0,80/Sp 0,97) ; concordance avec JOSPT 2014 table 2 ’IIb’ 0,80/0,97',
    rem: 'L’association du chiffre 0,80/0,97 au sous-diagnostic ’IIb’ repose sur le tableau JOSPT 2014.',
  },
  atm_ddsr_nolimit: {
    se: 53,
    sp: 80,
    q: 's',
    p: 'atm_discal',
    src: 'JOSPT 2014;44:182, table 2 ’IIc’',
    rem: 'Faible validité ; imagerie nécessaire pour confirmer.',
  },
  atm_arthrose: {
    se: 52,
    sp: 86,
    q: 's',
    p: 'atm_discal',
    src: 'JOSPT 2014;44:182, table 2 (’any arthrosis’)',
    rem: 'Validité clinique insuffisante selon Schiffman 2014 ; imagerie requise.',
  },
  neu_cluster_wainner: {
    se: 24,
    sp: 99,
    q: 's',
    p: 'rad_cerv_neuro',
    src: 'Wainner RS et al., Spine 2003;28(1):52-62 (PMID 12544957) ; chiffres lus dans JOSPT 2012 (Nee RJ et al.), table 2',
    rem: '',
  },
  neu_hoffmann: {
    se: 31,
    sp: 73,
    q: 'e',
    p: 'myelopathie',
    src: 'Cook C et al., J Man Manip Ther 2010;18(4):175-180 (PMID 22131790, PMC3113267), table du texte intégral',
    rem: 'Étude unique (n=249), clinique+IRM. (Le cluster est publié dans JMMT et non JOSPT.)',
  },
  neu_babinski: {
    se: 7,
    sp: 100,
    q: 'e',
    p: 'myelopathie',
    src: 'Cook 2010, JMMT 18:175-180',
    rem: 'Se 0,07 ; l’IC publié dans le tableau est incohérent (0,42-0,68) : à vérifier. Très spécifique mais quasi insensible.',
  },
  neu_inv_supinator: {
    se: 18,
    sp: 99,
    q: 'e',
    p: 'myelopathie',
    src: 'Cook 2010, JMMT 18:175-180',
    rem: 'Spécifique, peu sensible.',
  },
  neu_gait: {
    se: 19,
    sp: 94,
    q: 'e',
    p: 'myelopathie',
    src: 'Cook 2010, JMMT 18:175-180',
    rem: '',
  },
  neu_cluster_cook3: {
    se: 19,
    sp: 99,
    q: 'e',
    p: 'myelopathie',
    src: 'Cook C et al., J Man Manip Ther 2010;18(4):175-180 (PMID 22131790), tableau 3 lu dans le texte intégral',
    rem: 'Au moins 3 tests positifs sur 5 : LR+ 30,9 (5,5-181,8). Étude unique (n=249).',
  },
  neu_cluster_cook1: {
    se: 94,
    sp: 31,
    q: 'e',
    p: 'myelopathie',
    src: 'Cook C et al., J Man Manip Ther 2010;18(4):175-180 (PMID 22131790), tableau 3 lu dans le texte intégral',
    rem: 'Se 94 / Sp 31 correspondent à « au moins 1 test positif sur 5 » ; l’exclusion est l’absence de tout signe (0/5 : LR− 0,18, IC 0,12-0,42). Étude unique (n=249).',
  },
  neu_slr: {
    se: 91,
    sp: 26,
    q: 'ma',
    p: 'hernie_lomb',
    src: 'Devillé WL et al., Spine 2000;25(9):1140-1147 (PMID 10788860) ; résultat lu sur CRD/DARE',
    rem: 'Méta-analyse de 11 études, toutes en séries chirurgicales : Se 0,91 (IC 0,82-0,94), Sp 0,26 (IC 0,16-0,38), hétérogénéité significative. Majlesi 2008 (J Clin Rheumatol 14:87-91, n=75, IRM) : Se 0,52, Sp 0,89.',
  },
  neu_slr_cross: {
    se: 29,
    sp: 88,
    q: 'ma',
    p: 'hernie_lomb',
    src: 'Devillé 2000, Spine 25:1140-1147',
    rem: '6 études : Se 0,29 (0,24-0,34), Sp 0,88 (0,86-0,90). Test spécifique, peu sensible.',
  },
  neu_slump_dis: {
    se: 84,
    sp: 83,
    q: 'e',
    p: 'hernie_lomb',
    src: 'Majlesi J et al., J Clin Rheumatol 2008;14(2):87-91 (PMID 18391677)',
    rem: 'Étude cas-témoins (n=75, 38 hernies IRM), un seul examinateur ; sensibilité supérieure au SLR (0,52) mais faible effectif.',
  },
  nd_ulnt1: {
    se: 97,
    sp: 22,
    q: 's',
    p: 'tension_neurale',
    src: 'Wainner RS et al., Spine 2003;28:52-62 ; chiffres lus dans JOSPT 2012 (table 2, Nee RJ et al.) et myhep.io',
    rem: 'Ne pas l’utiliser seul : LR+ 1,30, LR- 0,12 (utile pour exclure, pas pour confirmer). Critères de positivité hétérogènes entre études (Braz J Phys Ther 2023, DiTA).',
  },
  nd_ulnt2: {
    se: 72,
    sp: 33,
    q: 's',
    p: 'tension_neurale',
    src: 'Wainner 2003 ; JOSPT 2012, table 2',
    rem: 'LR+ 1,10, LR- 0,85 : n’aide pas au diagnostic (LR entre 0,5 et 2). Cette ligne = ULNT radial. L’ULNT2a (médian) n’a pas de chiffres.',
  },
  nd_slr_nd: {
    se: 91,
    sp: 26,
    q: 'ma',
    p: 'tension_neurale',
    src: 'Devillé 2000, Spine 25:1140',
    rem: 'Voir SLR ci-dessus (même test, pour hernie discale).',
  },
  nd_slump: {
    se: 84,
    sp: 83,
    q: 'e',
    p: 'tension_neurale',
    src: 'Majlesi 2008, J Clin Rheumatol 14:87-91',
    rem: 'Voir ci-dessus.',
  },
};
const OSTEO_QUALITE = {
  ma: 'méta-analyse',
  rs: 'revue systématique',
  e: 'étude unique',
  s: 'source secondaire',
};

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
  {
    id: 'fai',
    reg: 'hanc',
    nom: 'conflit fémoro-acétabulaire / lésion labrale',
    tests: ['hanche_fadir', 'hanche_flex_rotint', 'hanche_faber', 'hanche_irop'],
  },
  {
    id: 'arthrose_hanche',
    reg: 'hanc',
    nom: 'arthrose de hanche',
    tests: [
      'hanche_squat_post',
      'hanche_abd_add_pass',
      'hanche_faiblesse_abd',
      'hanche_adduction_pass',
      'hanche_rotint_limit',
      'hanche_cpr_sutlive',
    ],
  },
  {
    id: 'gtps',
    reg: 'hanc',
    nom: 'tendinopathie du moyen fessier / syndrome douloureux du grand trochanter',
    tests: [
      'hanche_palp_gluteal',
      'hanche_abd_resistee',
      'hanche_lag_sign',
      'hanche_trendelenburg',
    ],
  },
  {
    id: 'intra_hanche',
    reg: 'hanc',
    nom: 'pathologie intra-articulaire de la hanche (labrum, FAI, micro-instabilité)',
    tests: ['hanche_instab_prone', 'hanche_abheer'],
  },
  {
    id: 'lca',
    reg: 'gen',
    nom: 'lésion du LCA',
    tests: ['genou_lachman', 'genou_pivot_shift', 'genou_tiroir_ant', 'genou_ex_composite_lca'],
  },
  {
    id: 'menisque',
    reg: 'gen',
    nom: 'lésion méniscale',
    tests: [
      'genou_mcmurray',
      'genou_interligne',
      'genou_thessaly',
      'genou_apley',
      'genou_cluster_decary',
    ],
  },
  {
    id: 'lcp',
    reg: 'gen',
    nom: 'lésion du LCP',
    tests: ['genou_tiroir_post', 'genou_sag', 'genou_quad_actif', 'genou_ex_composite_lcp'],
  },
  {
    id: 'collat',
    reg: 'gen',
    nom: 'ligaments collatéraux (LLI / LLE)',
    tests: ['genou_valgus', 'genou_varus'],
  },
  {
    id: 'sfp',
    reg: 'gen',
    nom: 'douleur fémoro-patellaire',
    tests: ['genou_patellar_tilt', 'genou_squat_pfps', 'genou_cook_pfps'],
  },
  {
    id: 'epanch',
    reg: 'gen',
    nom: 'épanchement articulaire du genou',
    tests: ['genou_epanchement'],
  },
  {
    id: 'entorse_chev',
    reg: 'chev',
    nom: 'entorse latérale / instabilité de la cheville',
    tests: ['ch_ent_01', 'ch_ent_02', 'ch_ent_03', 'ch_ent_04'],
  },
  {
    id: 'ottawa',
    reg: 'chev',
    nom: 'fracture de la cheville ou du médio-pied (règles d’Ottawa)',
    tests: ['ch_ott_01', 'ch_ott_02'],
  },
  {
    id: 'syndesmose',
    reg: 'chev',
    nom: 'atteinte de la syndesmose (entorse haute)',
    tests: ['ch_syn_01', 'ch_syn_02', 'ch_syn_03', 'ch_syn_04'],
  },
  {
    id: 'achille',
    reg: 'chev',
    nom: 'rupture du tendon d’Achille',
    tests: ['ch_ach_01', 'ch_ach_02', 'ch_ach_03', 'ch_ach_04', 'ch_ach_05'],
  },
  {
    id: 'tarsien',
    reg: 'chev',
    nom: 'syndrome du tunnel tarsien',
    tests: ['ch_tt_01', 'ch_tt_02', 'ch_tt_03'],
  },
  { id: 'fascia', reg: 'pied', nom: 'fasciopathie plantaire', tests: ['pi_fp_01', 'pi_fp_02'] },
  {
    id: 'morton',
    reg: 'pied',
    nom: 'métatarsalgie / névrome de Morton',
    tests: ['pi_mo_01', 'pi_mo_02', 'pi_mo_03', 'pi_mo_04'],
  },
  {
    id: 'epicond_lat',
    reg: 'coud',
    nom: 'épicondylalgie latérale',
    tests: ['co_el_01', 'co_el_02', 'co_el_03', 'co_el_04', 'co_el_05'],
  },
  { id: 'epitroch', reg: 'coud', nom: 'épitrochléalgie (golfer’s elbow)', tests: ['co_em_01'] },
  {
    id: 'cubital',
    reg: 'coud',
    nom: 'neuropathie ulnaire (syndrome du canal cubital)',
    tests: ['co_nu_01', 'co_nu_02', 'co_nu_03', 'co_nu_04'],
  },
  {
    id: 'canal_carpien',
    reg: 'main',
    nom: 'syndrome du canal carpien',
    tests: ['pm_cc_01', 'pm_cc_02', 'pm_cc_03', 'pm_cc_04', 'pm_cc_05', 'pm_cc_06'],
  },
  {
    id: 'dequervain',
    reg: 'main',
    nom: 'ténosynovite de De Quervain',
    tests: ['pm_dq_01', 'pm_dq_02'],
  },
  { id: 'scapholunaire', reg: 'main', nom: 'instabilité scapho-lunaire', tests: ['pm_sl_01'] },
  {
    id: 'tfcc',
    reg: 'main',
    nom: 'lésion du TFCC / douleur ulnaire',
    tests: ['pm_tf_01', 'pm_tf_02'],
  },
  {
    id: 'allen',
    reg: 'main',
    nom: 'perméabilité artérielle de la main (dépistage)',
    tests: ['pm_al_01'],
  },
  {
    id: 'costo',
    reg: 'thor',
    nom: 'dysfonction costo-vertébrale / costo-transversaire',
    tests: ['thx_cv_palp_mob', 'thx_cv_pain_prov', 'thx_cv_resp'],
  },
  {
    id: 'fx_cote',
    reg: 'thor',
    nom: 'fracture de côte / signes d’alerte thoraciques',
    tests: ['thx_fx_tender', 'thx_fx_deform', 'thx_fx_redflags'],
  },
  {
    id: 'thor_meca',
    reg: 'thor',
    nom: 'douleur thoracique mécanique (rachidienne / pariétale)',
    tests: ['thx_mech_repro', 'thx_mech_motion_palp'],
  },
  {
    id: 'atm_myalgie',
    reg: 'atm',
    nom: 'douleur myofasciale / myalgie temporo-mandibulaire (DC/TMD)',
    tests: ['atm_dctmd_myalgie', 'atm_dctmd_arthralgie'],
  },
  {
    id: 'atm_discal',
    reg: 'atm',
    nom: 'déplacement discal (avec / sans réduction) et arthrose de l’ATM',
    tests: ['atm_ddr', 'atm_ddsr_limit', 'atm_ddsr_nolimit', 'atm_arthrose'],
  },
  {
    id: 'atm_bruits_ouv',
    reg: 'atm',
    nom: 'bruits articulaires et ouverture buccale',
    tests: ['atm_bruits', 'atm_ouverture'],
  },
  {
    id: 'rad_cerv_neuro',
    reg: 'neur',
    nom: 'radiculopathie cervicale (examen neurologique)',
    tests: ['neu_reflexes', 'neu_myotomes', 'neu_dermatomes', 'neu_cluster_wainner'],
  },
  {
    id: 'myelopathie',
    reg: 'neur',
    nom: 'myélopathie cervicale (atteinte du motoneurone supérieur)',
    tests: [
      'neu_hoffmann',
      'neu_babinski',
      'neu_inv_supinator',
      'neu_gait',
      'neu_cluster_cook3',
      'neu_cluster_cook1',
    ],
  },
  {
    id: 'hernie_lomb',
    reg: 'neur',
    nom: 'hernie discale lombaire / radiculopathie lombaire',
    tests: ['neu_slr', 'neu_slr_cross', 'neu_slump_dis', 'neu_cauda'],
  },
  {
    id: 'tension_neurale',
    reg: 'nd',
    nom: 'tension neurale du membre supérieur et inférieur',
    tests: ['nd_ulnt1', 'nd_ulnt2', 'nd_ulnt3', 'nd_slr_nd', 'nd_slump', 'nd_pkb'],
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
// Une valeur manquante (se ou sp absent) ou une plage (seTxt) donne lrp / lrm / dor = null : jamais candidat témoin.
function _osteoDonnees(id) {
  const s = OSTEO_SESP[id];
  if (!s) return null;
  const complet = typeof s.se === 'number' && typeof s.sp === 'number';
  const r = complet ? _osteoRatios(s.se, s.sp) : { lrp: null, lrm: null, dor: null };
  return {
    id,
    se: s.se,
    sp: s.sp,
    seTxt: s.seTxt || null,
    q: s.q,
    p: s.p,
    src: s.src,
    rem: s.rem || '',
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
  const seT = x.seTxt
    ? 'Se ' + x.seTxt + ' %'
    : x.se === null
      ? 'Se non établie'
      : 'Se ' + x.se + ' %';
  const spT = x.sp === null ? 'Sp non établie' : 'Sp ' + x.sp + ' %';
  const lr =
    x.dor === null ? '' : ' · LR+ ' + _osteoFmt(x.lrp, 1) + ' · LR− ' + _osteoFmt(x.lrm, 2);
  return (
    '(' +
    seT +
    ' · ' +
    spT +
    lr +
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
      // Seuls les tests aux deux valeurs chiffrées et au rapport de cotes FINI sont candidats : une Se ou une Sp
      // de 100 % (petit effectif) donne un rapport infini, donc non comparable ; une plage ou une valeur seule non plus.
      return def && def.p !== 'C' && x && x.dor !== null && Number.isFinite(x.dor)
        ? Object.assign({ fr: def.fr, en: def.en }, x)
        : null;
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
  const tip = sesp ? ' title="' + _oEsc(sesp.src + (sesp.rem ? ' — ' + sesp.rem : '')) + '"' : '';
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
        'Ouvrez une région pour la renseigner : cervical, lombaire, bassin, épaule, hanche, genou, cheville, pied, coude, poignet et main, thorax et côtes, ATM, neurologie, neurodynamique. Les chiffres de sensibilité et de spécificité viennent de la littérature en ligne ; survolez-les pour voir la source.'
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
