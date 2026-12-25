/* global currentPatient, _oEsc, _oBloc, _oNote, _oTxt, _oRadios -- js/bilan-osteo.js (chargé avant) */
/* global OSTEO_REGIONS, _osteoResumeAutresBilans -- js/bilan-osteo-examen.js (chargé avant) */
/* exported _osteoHtmlSynthese, _osteoMajSynthese, _osteoDoseSuggest */
// ============================================================================
// Bilan ostéopathique — lot O3a : onglet 7 « Synthèse » (hypothèses,
// classification, dysfonctions somatiques, sévérité-irritabilité-nature
// Maitland, pronostic, décision). Script classique chargé APRÈS
// js/bilan-osteo.js et js/bilan-osteo-examen.js. Données FICTIVES en test.
// ============================================================================

// Drapeaux jaunes (ids identiques à ceux de l'onglet 3 « Drapeaux » dans
// bilan-osteo.js — à garder synchronisés). Utilisés pour la reprise en lecture seule.
const OSTEO_DRAPEAUX_JAUNES = [
  ['peur', 'Peur du mouvement ou de la douleur, évitement d’activités'],
  ['catastrophisme', 'Catastrophisme (« ça ne s’arrangera jamais »)'],
  ['croyances', 'Croyances négatives sur la cause ou le pronostic'],
  ['attentes', 'Faible attente de récupération'],
  ['detresse', 'Détresse émotionnelle (anxiété, humeur basse, sommeil)'],
  ['passivite', 'Stratégies passives (repos prolongé, attente d’une solution extérieure)'],
];

// Catégories d'hypothèse (validées par Joël le 25/12/2026).
const OSTEO_SYNTHESE_CATEGORIES = [
  ['dysf_somatique', 'Dysfonction somatique'],
  ['radiculopathie', 'Radiculopathie'],
  ['discogene', 'Douleur discogène'],
  ['sacro_iliaque', 'Sacro-iliaque'],
  ['arthrose', 'Arthropathie dégénérative (arthrose)'],
  ['tendinopathie', 'Tendinopathie'],
  ['ligamentaire', 'Lésion ligamentaire'],
  ['myofascial', 'Syndrome myofascial'],
  ['cephalee_cervicogene', 'Céphalée cervicogène'],
  ['vertige_cervical', "Vertige d'origine cervicale"],
  ['atm', 'Trouble temporo-mandibulaire (ATM)'],
  ['nevralgie', 'Névralgie'],
  ['non_specifique', 'Non spécifique'],
  ['autre', 'Autre'],
];

// Types de dysfonction somatique (CIM-10 M99) — vocabulaire validé par Joël.
const OSTEO_SYNTHESE_DYSF_TYPES = [
  ['flexion', 'Flexion'],
  ['extension', 'Extension'],
  ['rotation', 'Rotation'],
  ['inclinaison', 'Inclinaison (side-bending)'],
  ['mixte', 'Mixte'],
  ['autre', 'Autre'],
];

// Select avec options arbitraires + option vide « — ».
function _oSel(key, label, opts, max) {
  return (
    '<label class="osteo-lbl"><span>' +
    label +
    '</span><select class="osteo-inp osteo-field" data-field="' +
    key +
    '"' +
    (max ? ' style="max-width:' + max + ';"' : '') +
    '><option value="">—</option>' +
    opts.map((o) => '<option value="' + o[0] + '">' + _oEsc(o[1]) + '</option>').join('') +
    '</select></label>'
  );
}

// Dose suggérée (méthode Maitland) : douce si « très irritable » / « irritable » ou
// sévérité forte, sinon modérée dès qu'une information est renseignée ; null si aucune.
function _osteoDoseSuggest(sev, irrit) {
  if (irrit === 'tres' || irrit === 'irritable' || sev === 'forte') return 'douce';
  if (sev || irrit) return 'moderee';
  return null;
}

// Gabarit de l'onglet 7 (rempli par _osteoMajSynthese).
function _osteoHtmlSynthese() {
  const hypotheses =
    _oSel('os_hyp_p_cat', 'Hypothèse principale — catégorie', OSTEO_SYNTHESE_CATEGORIES) +
    _oTxt('os_hyp_p_txt', 'Hypothèse principale — précision', { rows: 2 }) +
    _oRadios('os_hyp_p_proba', 'Probabilité', [
      ['haute', 'Haute'],
      ['moyenne', 'Moyenne'],
      ['faible', 'Faible'],
    ]) +
    '<div class="osteo-sstitre">Hypothèses différentielles (facultatif)</div>' +
    [1, 2, 3]
      .map(
        (k) =>
          _oSel(
            'os_hyp_d' + k + '_cat',
            'Différentielle ' + k + ' — catégorie',
            OSTEO_SYNTHESE_CATEGORIES
          ) + _oTxt('os_hyp_d' + k + '_txt', 'Différentielle ' + k + ' — précision')
      )
      .join('');

  const classification =
    _oRadios('os_clas_type', 'Type', [
      ['specifique', 'Spécifique'],
      ['non_specifique', 'Non spécifique'],
    ]) +
    _oRadios('os_clas_nature', 'Nature', [
      ['mecanique', 'Mécanique'],
      ['radiculaire', 'Radiculaire'],
      ['inflammatoire', 'Inflammatoire'],
      ['centrale', 'Centrale'],
    ]) +
    _oRadios('os_clas_stade', 'Stade', [
      ['aigu', 'Aigu'],
      ['subaigu', 'Subaigu'],
      ['chronique', 'Chronique'],
    ]);

  const dysfonctions =
    '<div class="osteo-ligne">' +
    [1, 2, 3, 4, 5]
      .map(
        (k) =>
          _oSel(
            'os_dysf_' + k + '_region',
            'Région ' + k,
            OSTEO_REGIONS.map((r) => [r.id, r.nom]),
            '220px'
          ) +
          _oSel('os_dysf_' + k + '_type', 'Type ' + k, OSTEO_SYNTHESE_DYSF_TYPES) +
          _oSel('os_dysf_' + k + '_cote', 'Côté ' + k, [
            ['D', 'Droite'],
            ['G', 'Gauche'],
            ['B', 'Bilatéral'],
          ])
      )
      .join('') +
    '</div>';

  const maitland =
    _oRadios('os_sin_sev', 'Sévérité', [
      ['faible', 'Faible'],
      ['moderee', 'Modérée'],
      ['forte', 'Forte'],
    ]) +
    _oRadios('os_sin_irrit', 'Irritabilité', [
      ['peu', 'Peu irritable'],
      ['irritable', 'Irritable'],
      ['tres', 'Très irritable'],
    ]) +
    _oRadios('os_sin_nature', 'Nature', [
      ['mecanique', 'Mécanique'],
      ['inflammatoire', 'Inflammatoire'],
      ['mixte', 'Mixte'],
    ]) +
    _oRadios('os_sin_dose', 'Dose proposée', [
      ['douce', 'Douce'],
      ['moderee', 'Modérée'],
      ['forte', 'Forte'],
    ]);

  const pronostic =
    _oTxt('os_pro_fav', 'Facteurs favorables', { rows: 2 }) +
    _oTxt('os_pro_defav', 'Facteurs défavorables', { rows: 2 }) +
    '<div class="osteo-sstitre">Drapeaux jaunes (repris de l’anamnèse)</div>' +
    '<div id="osteo-synthese-drapeaux" role="status"></div>';

  const decision =
    _oRadios('os_decision', 'Décision', [
      ['traiter', 'Traiter'],
      ['traiter_surveiller', 'Traiter + surveiller'],
      ['orienter', 'Orienter vers un médecin'],
      ['urgence', 'Urgence'],
    ]) + '<div id="osteo-synthese-decision-rappel" role="status"></div>';

  return (
    _oBloc('Hypothèses', hypotheses) +
    _oBloc('Classification', classification) +
    _oBloc(
      'Dysfonctions somatiques retenues (CIM-10 M99)',
      _oNote(
        'Palpation segmentaire [C] : fiabilité modérée (Degenhardt 2005). Mention reprise au rapport.'
      ) + dysfonctions
    ) +
    _oBloc(
      'Sévérité · Irritabilité · Nature (Maitland) → dose',
      maitland + _oNote('Dose proposée pré-cochée d’après les réponses, modifiable.')
    ) +
    _oBloc('Pronostic', pronostic) +
    _oBloc('Décision', decision) +
    _oBloc(
      'Synthèses des autres bilans (lecture seule)',
      '<div id="osteo-synthese-autres" role="status"></div>'
    )
  );
}

// Remplit l'onglet 7 à partir du bilan en cours (d = _osteoLireDOM()).
function _osteoMajSynthese(d) {
  const el = (id) => document.getElementById(id);

  const jaunes = el('osteo-synthese-drapeaux');
  if (jaunes) {
    const coches = OSTEO_DRAPEAUX_JAUNES.filter((j) => d['os_yf_' + j[0]] === true);
    jaunes.innerHTML = coches.length
      ? coches.map((j) => '<div class="osteo-ligne">• ' + _oEsc(j[1]) + '</div>').join('') +
        '<div class="osteo-bandeau attention">' +
        coches.length +
        ' drapeau(x) jaune(s) relevé(s).</div>'
      : '<div class="osteo-bandeau info">Aucun drapeau jaune relevé.</div>';
  }

  const rappel = el('osteo-synthese-decision-rappel');
  if (rappel) {
    if (d['os_decision'] === 'orienter') {
      rappel.innerHTML =
        '<div class="osteo-bandeau attention">Orientation médicale : un courrier au médecin sera généré (lot O4).</div>';
    } else if (d['os_decision'] === 'urgence') {
      rappel.innerHTML =
        '<div class="osteo-bandeau rouge">Urgence : orienter immédiatement vers les soins appropriés.</div>';
    } else {
      rappel.innerHTML = '';
    }
  }

  // Dose pré-cochée seulement si encore vide (jamais écrasée par la suggestion).
  if (!d['os_sin_dose']) {
    const s = _osteoDoseSuggest(d['os_sin_sev'], d['os_sin_irrit']);
    if (s) {
      document.querySelectorAll('input[data-field="os_sin_dose"]').forEach((r) => {
        if (r.value === s) r.checked = true;
      });
    }
  }

  const autres = el('osteo-synthese-autres');
  if (autres) {
    autres.innerHTML = _osteoResumeAutresBilans(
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
