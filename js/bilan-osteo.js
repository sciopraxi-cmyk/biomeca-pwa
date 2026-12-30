/* global _osteoHtmlObservation, _osteoHtmlExamen, _osteoHtmlMesures, _osteoHtmlSynthese, _osteoHtmlTraitement, _osteoHtmlProgramme, _osteoLireProgramme, _osteoEcrireProgramme, _osteoMajExamen, _osteoMajSilhouette, _osteoMajMesures, _osteoMajSynthese, _osteoMajTraitement, _osteoInfobulle, OSTEO_DESCRIPTIONS -- js/bilan-osteo-examen.js / js/bilan-osteo-o3.js (chargés après ce fichier) */
/* global _qstInjecterBouton -- js/biomeca.js */
/* global currentPatient, patients, savePatients, selectPatient, nav, renderPatientList, showAccessRestrictedModal, _etatSauvegarde, _updateBilanHeaders, _todayISO, _progMonter */
/* global _intentionalReduction:writable */
/* exported _intentionalReduction, _osteoLireDOM, creerBilanOsteo, ouvrirBilanOsteo, abandonnerBilanOsteo, finalizeBilanOsteo, supprimerBilanOsteo, saveOsteoBilan, showOsteoSection, syncOpenedBilanOsteoToHistory */
// ============================================================================
// Bilan ostéopathique — lot O1 (squelette, accueil/consentement, anamnèse,
// drapeaux, STarT Back). Script classique chargé APRÈS js/biomeca.js : il
// partage ses globales (patients, currentPatient, savePatients, nav…).
// Données FICTIVES uniquement dans les tests. Aucune donnée patient réelle.
//
// Stockage : currentPatient.bilanDataOsteo (bilan en cours), .bilansOsteo[]
// (archives), .currentBilanOsteoSousType ('initial' | 'controle'), tous dans
// le blob patient (pas de copie dans la table normalisée `bilans` : sa
// contrainte CHECK sur `module` n'accepte pas encore 'osteo').
// ============================================================================

/* ---------- 1. Logique pure (testée sans navigateur) ---------- */

// Drapeaux rouges (orientation médicale). `urgent` = à évaluer en priorité.
// Un drapeau rouge ISOLÉ a une valeur diagnostique faible (Downie 2013) : le
// bandeau le dit et insiste sur les combinaisons. Contenu clinique à relire
// par le praticien.
const OSTEO_DRAPEAUX_ROUGES = [
  {
    id: 'trauma',
    urgent: false,
    label: 'Traumatisme significatif récent (chute de hauteur, accident de la route, choc violent)',
  },
  { id: 'poids', urgent: false, label: 'Perte de poids inexpliquée' },
  { id: 'cancer', urgent: false, label: 'Antécédent de cancer' },
  { id: 'fievre', urgent: false, label: 'Fièvre ou infection récente' },
  {
    id: 'immuno',
    urgent: false,
    label: 'Immunodépression ou usage de drogue par voie intraveineuse',
  },
  {
    id: 'nocturne',
    urgent: false,
    label: 'Douleur nocturne constante, non mécanique (non soulagée par le changement de position)',
  },
  { id: 'neuro', urgent: true, label: 'Déficit neurologique progressif (force, sensibilité)' },
  {
    id: 'cauda',
    urgent: true,
    label: 'Syndrome de la queue de cheval : rétention, trouble sphinctérien, anesthésie en selle',
  },
  { id: 'age50', urgent: false, label: 'Première plainte après 50 ans' },
  { id: 'cortico', urgent: false, label: 'Corticothérapie prolongée' },
  { id: 'thorax', urgent: true, label: 'Douleur thoracique ou essoufflement inexpliqué' },
  { id: 'cephalee', urgent: true, label: 'Céphalée brutale et inhabituelle' },
  {
    id: 'vasc',
    urgent: true,
    label:
      'Signes vasculaires cervicaux (5 D / 3 N : vertiges, diplopie, dysarthrie, dysphagie, drop attacks, nausées, engourdissement facial, nystagmus)',
  },
];

// Âge d'après la date de naissance de la fiche (ISO AAAA-MM-JJ). `ref` = date de référence.
function _osteoAgeInfo(ddn, ref) {
  if (!ddn || !/^\d{4}-\d{2}-\d{2}/.test(String(ddn))) return null;
  const n = new Date(String(ddn).slice(0, 10) + 'T00:00:00');
  if (isNaN(n.getTime())) return null;
  const r = ref instanceof Date ? ref : new Date();
  let mois = (r.getFullYear() - n.getFullYear()) * 12 + (r.getMonth() - n.getMonth());
  if (r.getDate() < n.getDate()) mois -= 1;
  if (mois < 0) return null;
  const ans = Math.floor(mois / 12);
  return { mois: mois, ans: ans, mineur: ans < 18, nourrisson6: mois < 6 };
}

// Rappels de cadre légal d'après la fiche (affichés, jamais cochés à la place du praticien).
function _osteoRappelsLegaux(d, age) {
  const out = [];
  if (!age) return out;
  if (age.nourrisson6 && !d.os_nourrisson6) {
    out.push({
      id: 'nourrisson',
      texte:
        'La fiche indique un nourrisson de moins de 6 mois : cochez « Nourrisson de moins de 6 mois » (avis médical préalable exigé pour le crâne, la face et le rachis).',
    });
  }
  if (age.mineur && !d.os_mineur) {
    out.push({
      id: 'mineur',
      texte:
        'La fiche indique un patient mineur : cochez « Patient mineur » et renseignez le représentant légal.',
    });
  }
  return out;
}

// Drapeaux rouges cochés : { n, urgents, ids, revu, niveau, message }.
function _osteoDrapeauxRouges(d) {
  const ids = OSTEO_DRAPEAUX_ROUGES.filter((f) => d['os_rf_' + f.id] === true).map((f) => f.id);
  const urgents = OSTEO_DRAPEAUX_ROUGES.filter(
    (f) => f.urgent && d['os_rf_' + f.id] === true
  ).length;
  const n = ids.length;
  const revu = d.os_rf_revu === true;
  let niveau;
  let message;
  if (n === 0) {
    niveau = revu ? 'ok' : 'info';
    message = revu
      ? 'Aucun drapeau rouge relevé (liste passée en revue).'
      : 'Liste non passée en revue : cochez « Liste passée en revue » même si aucun signe n’est présent.';
  } else {
    niveau = 'rouge';
    message =
      n +
      (n > 1 ? ' drapeaux rouges relevés' : ' drapeau rouge relevé') +
      ' : orientation médicale à envisager.';
    if (urgents > 0)
      message +=
        ' ' +
        urgents +
        (urgents > 1 ? ' sont à évaluer en priorité.' : ' est à évaluer en priorité.');
    message +=
      n === 1
        ? ' Un drapeau rouge isolé a une valeur diagnostique faible : recherchez les combinaisons.'
        : ' Ce sont les combinaisons de signes, plus qu’un signe isolé, qui orientent.';
  }
  return { n: n, urgents: urgents, ids: ids, revu: revu, niveau: niveau, message: message };
}

// STarT Back (Keele, version française) — SCORE seulement : les réponses sont
// saisies d'après la feuille officielle, dont le texte n'est pas reproduit
// (outil © Keele University, licence requise pour l'inclure dans un produit
// commercial). Items 1-8 : 1 = d'accord, 0 = pas d'accord. Item 9 (gêne) :
// 0 pas du tout, 1 légèrement, 2 modérément, 3 beaucoup, 4 extrêmement ;
// « beaucoup » et « extrêmement » comptent 1 point.
// Score total ≤ 3 : risque faible. Total ≥ 4 : sous-score (items 5 à 9) ≤ 3 :
// moyen, ≥ 4 : élevé. Le risque n'est calculé que si les 9 réponses sont saisies.
function _osteoStartBack(d) {
  let total = 0;
  let sous = 0;
  let repondus = 0;
  for (let k = 1; k <= 8; k++) {
    const v = d['os_sbt_' + k];
    if (v === '1' || v === '0') {
      repondus++;
      if (v === '1') {
        total++;
        if (k >= 5) sous++;
      }
    }
  }
  const v9 = d.os_sbt_9;
  if (v9 === '0' || v9 === '1' || v9 === '2' || v9 === '3' || v9 === '4') {
    repondus++;
    if (Number(v9) >= 3) {
      total++;
      sous++;
    }
  }
  const complet = repondus === 9;
  let risque = null;
  if (complet) risque = total <= 3 ? 'faible' : sous >= 4 ? 'eleve' : 'moyen';
  return { total: total, sous: sous, repondus: repondus, complet: complet, risque: risque };
}

// Moyenne des scores d'activités importantes (méthode PSFS, 0 à 10) ; null si aucun score.
function _osteoPsfsMoyenne(d) {
  const v = [1, 2, 3]
    .map((k) => d['os_psfs_' + k + '_score'])
    .filter((x) => x !== undefined && x !== null && x !== '' && !isNaN(Number(x)))
    .map(Number);
  if (!v.length) return null;
  return Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 10) / 10;
}

// Le bilan contient-il une vraie saisie ? (la date du jour et le type pré-remplis n'en sont pas une)
const _OSTEO_CLES_AUTO = ['id', 'os_date_consult', 'os_type_consult'];
function _osteoADuContenu(d) {
  if (!d || typeof d !== 'object') return false;
  return Object.keys(d).some((k) => {
    if (_OSTEO_CLES_AUTO.indexOf(k) !== -1) return false;
    const v = d[k];
    if (v === null || v === undefined || v === '' || v === false) return false;
    if (typeof v === 'string') return v.trim().length > 0;
    return true;
  });
}

// Valeurs à proposer pour les champs jamais saisis (une saisie effacée volontairement est respectée).
function _osteoPrefill(d, p, sousType, aujourdhui) {
  const out = {};
  const vide = (k) => d[k] === undefined;
  if (vide('os_date_consult')) out.os_date_consult = aujourdhui;
  if (vide('os_type_consult')) out.os_type_consult = sousType === 'controle' ? 'suivi' : 'initiale';
  if (p) {
    if (vide('os_medecin') && p.medecinTraitant) out.os_medecin = p.medecinTraitant;
    if (vide('os_atcd_medicaux') && p.antecedents) out.os_atcd_medicaux = p.antecedents;
    if (vide('os_travail') && p.metier) out.os_travail = p.metier;
    if (vide('os_activite') && p.sport) out.os_activite = p.sport;
  }
  return out;
}

/* ---------- 2. Gabarit de la page ---------- */

const OSTEO_ONGLETS = [
  { n: 'Accueil', lot: 'O1' },
  { n: 'Anamnèse', lot: 'O1' },
  { n: 'Drapeaux', lot: 'O1' },
  { n: 'Observation', lot: 'O2' },
  { n: 'Examen', lot: 'O2' },
  { n: 'Mesures', lot: 'O2c' },
  { n: 'Synthèse', lot: 'O3' },
  { n: 'Traitement', lot: 'O3' },
  { n: 'Programme', lot: 'O3c' },
  { n: 'Notes libres', lot: 'O3f' },
];

function _oEsc(s) {
  return String(s === null || s === undefined ? '' : s).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
  );
}
function _oChk(key, label, extra) {
  return (
    '<label class="osteo-chk"><input type="checkbox" class="osteo-field" data-field="' +
    key +
    '"' +
    (extra || '') +
    '/> <span>' +
    label +
    '</span></label>'
  );
}
function _oTxt(key, label, o) {
  o = o || {};
  const champ = o.rows
    ? '<textarea class="osteo-inp osteo-field" data-field="' +
      key +
      '" rows="' +
      o.rows +
      '" placeholder="' +
      _oEsc(o.ph || '') +
      '"></textarea>'
    : '<input type="' +
      (o.type || 'text') +
      '" class="osteo-inp osteo-field" data-field="' +
      key +
      '" placeholder="' +
      _oEsc(o.ph || '') +
      '"' +
      (o.max ? ' style="max-width:' + o.max + ';"' : '') +
      '/>';
  return '<label class="osteo-lbl"><span>' + label + '</span>' + champ + '</label>';
}
function _oRadios(key, label, opts) {
  return (
    '<div class="osteo-lbl"><span>' +
    label +
    '</span><div class="osteo-pills" role="radiogroup" aria-label="' +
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
    '</div></div>'
  );
}
function _oNote(texte) {
  return '<p class="osteo-note">' + texte + '</p>';
}
function _oBloc(titre, contenu) {
  return (
    '<div class="osteo-bloc"><div class="osteo-titre">' + titre + '</div>' + contenu + '</div>'
  );
}
function _oSel010(key, label) {
  let o = '<option value="">—</option>';
  for (let i = 0; i <= 10; i++) o += '<option value="' + i + '">' + i + '</option>';
  return (
    '<label class="osteo-lbl osteo-court"><span>' +
    label +
    '</span><select class="osteo-inp osteo-field" data-field="' +
    key +
    '">' +
    o +
    '</select></label>'
  );
}

function _osteoHtmlAccueil() {
  return (
    _oBloc(
      'Accueil et cadre',
      '<div id="osteo-age-info" class="osteo-bandeau info" role="status"></div><div id="osteo-rappels" role="status"></div>' +
        '<div class="osteo-ligne">' +
        _oTxt('os_date_consult', 'Date de consultation', { type: 'date', max: '220px' }) +
        _oRadios('os_type_consult', 'Type de consultation', [
          ['initiale', 'Initiale'],
          ['suivi', 'Suivi'],
          ['urgence', 'Urgence relative'],
        ]) +
        '</div>' +
        _oTxt('os_medecin', 'Médecin traitant', { ph: 'Nom du médecin traitant' }) +
        _oNote(
          'Cadre légal (décret n° 2007-435) : le bilan porte sur des troubles fonctionnels. Orientez vers un médecin si les symptômes nécessitent un diagnostic ou un traitement médical, en cas de persistance ou d’aggravation, ou de dépassement de compétence. Aucun acte gynéco-obstétrical ni toucher pelvien.'
        )
    ) +
    _oBloc(
      'Consentement éclairé',
      '<div id="osteo-consent-etat" class="osteo-bandeau info" role="status"></div>' +
        _oChk(
          'os_consent_info',
          'Information donnée : acte, bénéfices attendus, effets indésirables possibles, alternatives'
        ) +
        _oChk('os_consent_ok', 'Consentement du patient recueilli') +
        '<div class="osteo-ligne">' +
        _oTxt('os_consent_date', 'Date du consentement', { type: 'date', max: '220px' }) +
        _oRadios('os_consent_mode', 'Mode', [
          ['oral', 'Oral'],
          ['ecrit', 'Écrit (papier)'],
        ]) +
        '</div>' +
        _oNote('Signature du patient sur son portail : prévue dans un lot ultérieur (O4).')
    ) +
    _oBloc(
      'Cases légales',
      _oChk('os_mineur', 'Patient mineur') +
        '<div class="osteo-sous" data-si="os_mineur">' +
        _oTxt('os_rep_nom', 'Représentant légal (nom)') +
        _oTxt('os_rep_lien', 'Lien avec le patient') +
        _oChk('os_rep_consent', 'Consentement du représentant légal recueilli') +
        '</div>' +
        _oChk('os_nourrisson6', 'Nourrisson de moins de 6 mois') +
        '<div class="osteo-sous" data-si="os_nourrisson6">' +
        '<div class="osteo-bandeau attention" role="note">Manipulations du crâne, de la face et du rachis d’un nourrisson de moins de 6 mois : uniquement après un diagnostic médical attestant l’absence de contre-indication.</div>' +
        _oChk('os_nourrisson_avis', 'Avis médical préalable obtenu') +
        '<div class="osteo-ligne">' +
        _oTxt('os_nourrisson_date', 'Date de l’avis', { type: 'date', max: '220px' }) +
        _oTxt('os_nourrisson_med', 'Médecin') +
        '</div></div>' +
        _oRadios('os_cervical', 'Avis médical préalable pour le rachis cervical', [
          ['sans_objet', 'Sans objet'],
          ['obtenu', 'Obtenu'],
          ['absent', 'Non obtenu'],
        ]) +
        '<div class="osteo-sous" data-si-val="os_cervical=obtenu"><div class="osteo-ligne">' +
        _oTxt('os_cervical_date', 'Date de l’avis', { type: 'date', max: '220px' }) +
        _oTxt('os_cervical_med', 'Médecin') +
        '</div></div>' +
        '<div class="osteo-sous" data-si-val="os_cervical=absent"><div class="osteo-bandeau attention" role="note">Pas de manipulation du rachis cervical sans diagnostic médical préalable attestant l’absence de contre-indication.</div></div>'
    )
  );
}

function _osteoHtmlAnamnese() {
  const qualites = [
    ['sourde', 'Sourde'],
    ['aigue', 'Aiguë, en coup de poignard'],
    ['brulure', 'Brûlure'],
    ['decharge', 'Décharge électrique'],
    ['pesanteur', 'Pesanteur'],
    ['etau', 'Étau, serrement'],
    ['picotements', 'Picotements, engourdissement'],
  ];
  const medic = [
    ['anticoag', 'Anticoagulants'],
    ['cortico', 'Corticoïdes'],
    ['antalgiques', 'Antalgiques'],
    ['psychotropes', 'Psychotropes'],
  ];
  const systemes = [
    ['general', 'Général (fatigue, fièvre, poids)'],
    ['cardio', 'Cardio-respiratoire'],
    ['digestif', 'Digestif'],
    ['uro', 'Uro-génital'],
    ['neuro', 'Neurologique'],
    ['orl', 'ORL'],
    ['endoc', 'Endocrinien'],
  ];
  return (
    _oBloc(
      'Motif et objectifs',
      _oTxt('os_motif', 'Motif de consultation', { rows: 2, ph: 'Dans les mots du patient' }) +
        _oTxt('os_attentes', 'Attentes du patient', { rows: 2 }) +
        '<div class="osteo-titre osteo-sstitre">Activités importantes (méthode PSFS)</div>' +
        _oNote(
          'Trois activités que la plainte rend difficiles. Note de 0 (incapable) à 10 (comme avant la plainte).'
        ) +
        [1, 2, 3]
          .map(
            (k) =>
              '<div class="osteo-ligne osteo-psfs">' +
              _oTxt('os_psfs_' + k + '_act', 'Activité ' + k) +
              _oSel010('os_psfs_' + k + '_score', 'Note /10') +
              '</div>'
          )
          .join('') +
        '<div id="osteo-psfs-moy" class="osteo-bandeau info" role="status"></div>'
    ) +
    _oBloc(
      'Histoire de la plainte',
      '<div class="osteo-ligne">' +
        _oRadios('os_debut', 'Début', [
          ['brutal', 'Brutal'],
          ['progressif', 'Progressif'],
        ]) +
        _oTxt('os_debut_quand', 'Depuis quand', { ph: 'Date ou durée' }) +
        '</div>' +
        _oTxt('os_mecanisme', 'Mécanisme, circonstances', { rows: 2 }) +
        _oRadios('os_evolution', 'Évolution', [
          ['mieux', 'En amélioration'],
          ['stable', 'Stable'],
          ['pire', 'En aggravation'],
        ]) +
        _oTxt('os_localisation', 'Localisation', { ph: 'Région(s) douloureuse(s)' }) +
        _oTxt('os_irradiation', 'Irradiation') +
        '<div class="osteo-lbl"><span>Qualité de la douleur</span><div class="osteo-grille">' +
        qualites.map((q) => _oChk('os_qual_' + q[0], q[1])).join('') +
        '</div></div>' +
        _oTxt('os_aggravants', 'Facteurs aggravants', { rows: 2 }) +
        _oTxt('os_soulageants', 'Facteurs soulageants', { rows: 2 }) +
        _oRadios('os_rythme', 'Rythme sur 24 h', [
          ['mecanique', 'Mécanique'],
          ['inflammatoire', 'Inflammatoire'],
          ['mixte', 'Mixte'],
          ['nonprecise', 'Non précisé'],
        ]) +
        '<div class="osteo-grille">' +
        _oChk('os_reveil_nocturne', 'Réveil nocturne par la douleur') +
        _oChk('os_derouillage30', 'Dérouillage matinal de plus de 30 minutes') +
        '</div>' +
        _oTxt('os_traitements_essayes', 'Traitements déjà essayés et leur effet', { rows: 2 })
    ) +
    _oBloc(
      'Intensité de la douleur (NPRS, 0 à 10)',
      '<div class="osteo-ligne osteo-nprs">' +
        _oSel010('os_nprs_actuelle', 'Actuelle') +
        _oSel010('os_nprs_moyenne', 'Moyenne 7 jours') +
        _oSel010('os_nprs_pire', 'La pire') +
        _oSel010('os_nprs_meilleure', 'La meilleure') +
        '</div>'
    ) +
    _oBloc(
      'Antécédents',
      _oTxt('os_atcd_trauma', 'Traumatiques', { rows: 2 }) +
        _oTxt('os_atcd_chir', 'Chirurgicaux', { rows: 2 }) +
        _oTxt('os_atcd_medicaux', 'Médicaux', { rows: 2 }) +
        _oTxt('os_atcd_familiaux', 'Familiaux (ex. spondyloarthrite)', { rows: 2 }) +
        _oTxt('os_atcd_perinat', 'Obstétricaux et périnataux', { rows: 2 }) +
        _oTxt('os_atcd_dentaire', 'Dentaires, ATM', { rows: 2 }) +
        _oTxt('os_atcd_visuels', 'Visuels', { rows: 2 }) +
        _oTxt('os_atcd_cicatrices', 'Cicatrices', { rows: 2 })
    ) +
    _oBloc(
      'Médicaments, allergies, examens connus',
      '<div class="osteo-grille">' +
        medic.map((m) => _oChk('os_med_' + m[0], m[1])).join('') +
        '</div>' +
        _oTxt('os_medicaments', 'Médicaments (précisions)', { rows: 2 }) +
        _oTxt('os_allergies', 'Allergies') +
        _oTxt('os_imagerie', 'Imagerie et biologie connues', { rows: 2 })
    ) +
    _oBloc(
      'Revue des systèmes',
      _oNote('Cochez un système pour préciser le signe relevé.') +
        systemes
          .map(
            (s) =>
              _oChk('os_sys_' + s[0], s[1]) +
              '<div class="osteo-sous" data-si="os_sys_' +
              s[0] +
              '">' +
              _oTxt('os_sys_' + s[0] + '_prec', 'Précision') +
              '</div>'
          )
          .join('')
    ) +
    _oBloc(
      'Mode de vie',
      '<div class="osteo-ligne">' +
        _oTxt('os_sommeil', 'Sommeil') +
        _oTxt('os_stress', 'Stress') +
        '</div>' +
        '<div class="osteo-ligne">' +
        _oTxt('os_activite', 'Activité physique, sport') +
        _oTxt('os_travail', 'Travail, ergonomie') +
        '</div>' +
        '<div class="osteo-ligne">' +
        _oTxt('os_tabac', 'Tabac') +
        _oTxt('os_alcool', 'Alcool') +
        '</div>' +
        '<div class="osteo-ligne">' +
        _oTxt('os_hydratation', 'Hydratation') +
        _oTxt('os_alimentation', 'Alimentation') +
        '</div>' +
        _oChk('os_grossesse', 'Grossesse ou post-partum') +
        '<div class="osteo-sous" data-si="os_grossesse">' +
        _oTxt('os_grossesse_prec', 'Précision (terme, suites)') +
        '</div>'
    ) +
    // Enfant (patient mineur) : réponses du parent au questionnaire d'anamnèse ostéo enfant (O5).
    '<div class="osteo-sous" data-si="os_mineur">' +
    _oBloc(
      'Enfant — grossesse et naissance',
      _oTxt('os_enf_grossesse', 'Grossesse (déroulement, complications)', { rows: 2 }) +
        '<div class="osteo-ligne">' +
        _oTxt('os_enf_terme', 'Terme (semaines)') +
        _oTxt('os_enf_naissance', 'Poids et taille de naissance') +
        '</div>' +
        _oTxt('os_enf_accouchement', 'Accouchement (voie, instruments, durée)', { rows: 2 }) +
        _oTxt('os_enf_neonat', 'Réanimation, couveuse, néonatalogie', { rows: 2 }) +
        _oTxt('os_enf_allaitement', 'Allaitement ou biberon, difficultés', { rows: 2 })
    ) +
    _oBloc(
      'Enfant — développement',
      _oTxt('os_enf_motricite', 'Motricité (tenue de tête, retournement, assis, quatre pattes)', {
        rows: 2,
      }) +
        '<div class="osteo-ligne">' +
        _oTxt('os_enf_marche', 'Âge de la marche (mois)') +
        _oTxt('os_enf_langage', 'Langage, propreté') +
        '</div>' +
        _oTxt('os_enf_dev_inquietude', 'Inquiétude des parents sur le développement', { rows: 2 }) +
        _oTxt('os_enf_suivis', 'Suivis (orthophonie, kiné, psychomotricité…)', { rows: 2 })
    ) +
    _oBloc(
      'Enfant — santé et quotidien',
      _oTxt('os_enf_orl', 'ORL, bronchiolites, asthme', { rows: 2 }) +
        '<div class="osteo-ligne">' +
        _oTxt('os_enf_vaccins', 'Vaccinations à jour') +
        _oTxt('os_enf_cartable', 'Cartable, chaussures') +
        '</div>' +
        '<div class="osteo-ligne">' +
        _oTxt('os_enf_scolarite', 'Scolarité ou garde') +
        _oTxt('os_enf_ecrans', 'Écrans') +
        '</div>'
    ) +
    '</div>'
  );
}

/* Texte français officiel du STarT Back (Keele University), 2 dernières semaines.
   Licence : usage commercial soumis à l'accord de Keele (demande à envoyer). Pour retirer le texte :
   vider ce tableau, les lignes retomberaient sur « Item N ». */
const OSTEO_SBT_TEXTES = [
  'À un moment donné, au cours des 2 dernières semaines, mon mal de dos s’est propagé dans mon/mes membre(s) inférieur(s).',
  'À un moment donné, au cours des 2 dernières semaines, j’ai eu mal à l’épaule ou au cou.',
  'Je n’ai parcouru à pied que de courtes distances à cause de mon mal de dos.',
  'Au cours des 2 dernières semaines, je me suis habillé(e) plus lentement que d’habitude à cause de mon mal de dos.',
  'Il n’est pas vraiment prudent pour une personne dans mon état d’être actif sur le plan physique.',
  'J’ai souvent été préoccupé(e) par mon mal de dos.',
  'Je considère que mon mal de dos est épouvantable et j’ai l’impression que cela ne s’améliorera jamais.',
  'De manière générale, je n’ai pas apprécié toutes les choses comme j’en avais l’habitude à cause de mon mal de dos.',
  'Globalement, à quel point votre mal de dos vous a-t-il gêné(e) au cours des 2 dernières semaines ?',
];

function _osteoHtmlDrapeaux() {
  const rouges = OSTEO_DRAPEAUX_ROUGES.map((f) =>
    _oChk(
      'os_rf_' + f.id,
      _oEsc(f.label) + (f.urgent ? ' <span class="osteo-etiq">à évaluer en priorité</span>' : '')
    )
  ).join('');
  const jaunes = [
    ['peur', 'Peur du mouvement ou de la douleur, évitement d’activités'],
    ['catastrophisme', 'Catastrophisme (« ça ne s’arrangera jamais »)'],
    ['croyances', 'Croyances négatives sur la cause ou le pronostic'],
    ['attentes', 'Faible attente de récupération'],
    ['detresse', 'Détresse émotionnelle (anxiété, humeur basse, sommeil)'],
    ['passivite', 'Stratégies passives (repos prolongé, attente d’une solution extérieure)'],
  ];
  const sb = [];
  for (let k = 1; k <= 8; k++) {
    sb.push(
      '<div class="osteo-sbt-ligne"><span class="osteo-sbt-n">' +
        k +
        '. ' +
        _oEsc(OSTEO_SBT_TEXTES[k - 1]) +
        (k >= 5 ? ' <small>(psychosocial)</small>' : '') +
        '</span><div class="osteo-pills">' +
        '<label class="osteo-pill"><input type="radio" class="osteo-field" name="os_sbt_' +
        k +
        '" data-field="os_sbt_' +
        k +
        '" value="1"/><span>D’accord</span></label>' +
        '<label class="osteo-pill"><input type="radio" class="osteo-field" name="os_sbt_' +
        k +
        '" data-field="os_sbt_' +
        k +
        '" value="0"/><span>Pas d’accord</span></label></div></div>'
    );
  }
  sb.push(
    '<div class="osteo-sbt-ligne"><span class="osteo-sbt-n">9. ' +
      _oEsc(OSTEO_SBT_TEXTES[8]) +
      ' <small>(psychosocial)</small></span><div class="osteo-pills">' +
      [
        ['0', 'Pas du tout'],
        ['1', 'Un peu'],
        ['2', 'Modérément'],
        ['3', 'Beaucoup'],
        ['4', 'Extrêmement'],
      ]
        .map(
          (o) =>
            '<label class="osteo-pill"><input type="radio" class="osteo-field" name="os_sbt_9" data-field="os_sbt_9" value="' +
            o[0] +
            '"/><span>' +
            o[1] +
            '</span></label>'
        )
        .join('') +
      '</div></div>'
  );
  return (
    _oBloc(
      'Drapeaux rouges (sécurité, orientation)',
      '<div id="osteo-rf-bandeau" class="osteo-bandeau info" role="status"></div>' +
        '<div class="osteo-grille osteo-grille1">' +
        rouges +
        '</div>' +
        _oChk('os_rf_revu', '<strong>Liste passée en revue</strong>') +
        _oTxt('os_rf_prec', 'Précisions sur les signes relevés', { rows: 2 }) +
        _oNote(
          'Aide à la décision : le praticien tranche. Les tests de faible preuve ne comptent jamais dans une règle d’orientation.'
        )
    ) +
    _oBloc(
      'Drapeaux jaunes (risque de chronicité)',
      '<div class="osteo-grille osteo-grille1">' +
        jaunes.map((j) => _oChk('os_yf_' + j[0], j[1])).join('') +
        '</div>' +
        _oTxt('os_yf_prec', 'Précisions', { rows: 2 }) +
        _oNote('Questionnaires FABQ, CSI et Örebro : prévus dans un lot ultérieur (O2).')
    ) +
    _oBloc(
      'STarT Back (douleur lombaire)',
      '<div id="osteo-sbt-res" class="osteo-bandeau info" role="status"></div>' +
        _oNote(
          'Référence : 2 dernières semaines. Réservé à la douleur lombaire. STarT Back © Keele University, version française adaptée de Bruyère et al., Archives of Public Health 2012, 70:12.'
        ) +
        '<div class="osteo-sbt">' +
        sb.join('') +
        '</div>'
    ) +
    _oBloc(
      'Autres drapeaux',
      _oTxt('os_orange', 'Orange : troubles psychiatriques, détresse nécessitant un avis', {
        rows: 2,
      }) +
        _oTxt('os_bleu', 'Bleus : perception du travail, contraintes professionnelles', {
          rows: 2,
        }) +
        _oTxt('os_noir', 'Noirs : obstacles administratifs, assurantiels, systémiques', { rows: 2 })
    )
  );
}

// Onglet final « Notes libres » (lot O3f) : texte libre du praticien, privé. Jamais publié sur le portail ;
// imprimé dans le rapport seulement si la case est cochée.
function _osteoHtmlNotes() {
  return (
    '<div class="osteo-bloc"><div class="osteo-titre">Notes libres</div>' +
    _oNote(
      'Écrivez ici ce que vous voulez retenir de cette consultation. Ces notes restent privées : elles ne sont jamais publiées sur le portail du patient.'
    ) +
    _oTxt('os_notes_libres', 'Notes du praticien', {
      rows: 14,
      ph: 'Texte libre, ou dictée avec le micro',
    }) +
    _oChk('os_notes_rapport', 'Inclure ces notes dans le rapport imprimé') +
    '</div>'
  );
}
function _osteoHtmlAVenir(o) {
  return (
    '<div class="osteo-bloc"><div class="osteo-titre">' +
    _oEsc(o.n) +
    '</div>' +
    '<div class="osteo-bandeau info" role="status">Cet onglet n’est pas encore disponible : il arrive au lot ' +
    o.lot +
    '.</div>' +
    _oNote('Prévu : ' + _oEsc(o.prevu) + '.') +
    '</div>'
  );
}

// Construit (une seule fois) le contenu de la page #pg-osteo.
function _osteoMonterPage() {
  const corps = document.getElementById('osteo-corps');
  if (!corps || corps.dataset.monte === '1') return;
  const contenus = [
    _osteoHtmlAccueil(),
    _osteoHtmlAnamnese(),
    _osteoHtmlDrapeaux(),
    _osteoHtmlObservation(),
    _osteoHtmlExamen(),
    _osteoHtmlMesures(),
    _osteoHtmlSynthese(),
    _osteoHtmlTraitement(),
    _osteoHtmlProgramme(),
    _osteoHtmlNotes(),
  ];
  document.getElementById('osteo-onglets').innerHTML = OSTEO_ONGLETS.map(
    (o, i) =>
      '<button type="button" class="osteo-onglet' +
      (o.prevu ? ' avenir' : '') +
      '" id="osteo-onglet-' +
      i +
      '" onclick="showOsteoSection(' +
      i +
      ')">' +
      (i + 1) +
      '. ' +
      o.n +
      '</button>'
  ).join('');
  corps.innerHTML = OSTEO_ONGLETS.map(
    (o, i) =>
      '<div class="osteo-section" id="osec-' +
      i +
      '" style="display:none;">' +
      (contenus[i] || _osteoHtmlAVenir(o)) +
      '</div>'
  ).join('');
  corps.dataset.monte = '1';
  if (typeof _progMonter === 'function') _progMonter('os'); // onglet 9 : blocs Programme du patient (biomeca.js)
  // Bouton « i » : infobulle au survol (desktop) ou au clic/appui (tablette/téléphone).
  // Robustesse : mouseover/mouseout (événements qui remontent, contrairement à
  // mouseenter/mouseleave mal gérés par Safari) et position:fixed (coordonnées
  // fenêtre, insensible au défilement de la section).
  if (typeof OSTEO_DESCRIPTIONS !== 'undefined' && typeof _osteoInfobulle === 'function') {
    const page = document.getElementById('pg-osteo');
    if (page && !page.dataset.osteoI) {
      page.dataset.osteoI = '1';
      let tipEl = null;
      const montrer = (btn) => {
        if (!tipEl) {
          tipEl = document.createElement('div');
          tipEl.className = 'osteo-info-tip';
          tipEl.style.position = 'fixed';
          tipEl.style.display = 'none';
          document.body.appendChild(tipEl);
        }
        const tid = btn.getAttribute('data-osteo-tid');
        const html = _osteoInfobulle(tid);
        if (!html) return;
        tipEl.innerHTML = html;
        const r = btn.getBoundingClientRect();
        tipEl.style.left = Math.max(8, Math.min(r.left, window.innerWidth - 478)) + 'px';
        tipEl.style.top = r.bottom + 6 + 'px';
        tipEl.style.display = '';
        btn._osteoTip = true;
      };
      const cacher = () => {
        if (tipEl) tipEl.style.display = 'none';
      };
      // Survol : mouseover (remonte dans le DOM) ; on ne masque qu'en quittant le bouton.
      page.addEventListener('mouseover', (e) => {
        const btn = e.target.closest('.osteo-i-btn');
        if (btn) montrer(btn);
      });
      page.addEventListener('mouseout', (e) => {
        const btn = e.target.closest('.osteo-i-btn');
        if (btn && btn._osteoTip) {
          btn._osteoTip = false;
          cacher();
        }
      });
      page.addEventListener('focusin', (e) => {
        const btn = e.target.closest('.osteo-i-btn');
        if (btn) montrer(btn);
      });
      page.addEventListener('focusout', (e) => {
        const btn = e.target.closest('.osteo-i-btn');
        if (btn) cacher();
      });
      // Clic/appui : bascule (tablette/téléphone).
      page.addEventListener('click', (e) => {
        const btn = e.target.closest('.osteo-i-btn');
        if (!btn) return;
        e.stopPropagation();
        if (btn._osteoTip) {
          btn._osteoTip = false;
          cacher();
        } else {
          montrer(btn);
        }
      });
      // Clic hors de la bulle : fermer.
      document.addEventListener('click', (e) => {
        if (!e.target.closest('.osteo-i-btn') && !e.target.closest('.osteo-info-tip')) {
          cacher();
        }
      });
      // Touche Échap.
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && tipEl && tipEl.style.display !== 'none') {
          tipEl.style.display = 'none';
        }
      });
    }
  }
}

/* ---------- 3. Lecture / écriture des champs ---------- */

function _osteoChamps() {
  return document.querySelectorAll('#pg-osteo .osteo-field');
}
// Lit le DOM dans un objet (sans rien écrire dans le patient).
function _osteoLireDOM() {
  const o = {};
  _osteoChamps().forEach((el) => {
    const f = el.dataset.field;
    if (!f) return;
    if (el.type === 'checkbox') o[f] = el.checked;
    else if (el.type === 'radio') {
      if (el.checked) o[f] = el.value;
    } else o[f] = el.value;
  });
  return o;
}
function _osteoEcrireDOM(d) {
  _osteoChamps().forEach((el) => {
    const f = el.dataset.field;
    if (!f) return;
    if (el.type === 'checkbox') el.checked = d[f] === true;
    else if (el.type === 'radio') el.checked = d[f] !== undefined && String(d[f]) === el.value;
    else el.value = d[f] !== undefined && d[f] !== null ? d[f] : '';
  });
}

// Affichages déduits (visibilité des sous-blocs, bandeaux, scores) : lecture seule des champs.
function _osteoMajAffichages() {
  const d = _osteoLireDOM();
  document.querySelectorAll('#pg-osteo [data-si]').forEach((el) => {
    el.style.display = d[el.dataset.si] === true ? '' : 'none';
  });
  document.querySelectorAll('#pg-osteo [data-si-val]').forEach((el) => {
    const kv = el.dataset.siVal.split('=');
    el.style.display = d[kv[0]] === kv[1] ? '' : 'none';
  });
  const set = (id, niveau, html) => {
    const b = document.getElementById(id);
    if (!b) return;
    b.className = 'osteo-bandeau ' + niveau;
    b.innerHTML = html;
    b.style.display = html ? '' : 'none';
  };
  const age = _osteoAgeInfo(currentPatient && currentPatient.ddn);
  set(
    'osteo-age-info',
    'info',
    age
      ? 'Âge d’après la fiche : ' + (age.ans < 2 ? age.mois + ' mois' : age.ans + ' ans') + '.'
      : 'Date de naissance absente de la fiche : âge non calculé.'
  );
  const rap = document.getElementById('osteo-rappels');
  if (rap)
    rap.innerHTML = _osteoRappelsLegaux(d, age)
      .map((r) => '<div class="osteo-bandeau attention">' + _oEsc(r.texte) + '</div>')
      .join('');
  const ok = d.os_consent_ok === true;
  set(
    'osteo-consent-etat',
    ok ? 'ok' : 'info',
    ok
      ? '✓ Consentement recueilli' +
          (d.os_consent_date
            ? ' le ' + _oEsc(d.os_consent_date.split('-').reverse().join('/'))
            : '') +
          '.'
      : 'Consentement non enregistré.'
  );
  const rf = _osteoDrapeauxRouges(d);
  set('osteo-rf-bandeau', rf.niveau, _oEsc(rf.message));
  const sb = _osteoStartBack(d);
  const lib = { faible: 'Risque faible', moyen: 'Risque moyen', eleve: 'Risque élevé' };
  set(
    'osteo-sbt-res',
    sb.complet
      ? sb.risque === 'eleve'
        ? 'rouge'
        : sb.risque === 'moyen'
          ? 'attention'
          : 'ok'
      : 'info',
    sb.repondus === 0
      ? 'Non renseigné.'
      : sb.complet
        ? '<strong>' +
          lib[sb.risque] +
          '</strong> — score total ' +
          sb.total +
          ' / 9, sous-score psychosocial ' +
          sb.sous +
          ' / 5.'
        : sb.repondus +
          ' réponse(s) sur 9 : le risque se calcule quand les 9 réponses sont saisies (score partiel ' +
          sb.total +
          ').'
  );
  _osteoMajExamen(d);
  _osteoMajMesures(d);
  _osteoMajSynthese(d);
  _osteoMajTraitement(d);
  const m = _osteoPsfsMoyenne(d);
  set(
    'osteo-psfs-moy',
    'info',
    m === null ? '' : 'Moyenne des notes : ' + String(m).replace('.', ',') + ' / 10.'
  );
}

function showOsteoSection(idx) {
  const secs = document.querySelectorAll('#pg-osteo .osteo-section');
  if (!secs.length) return;
  const cible = idx >= 0 && idx < secs.length ? idx : 0;
  secs.forEach((s, i) => {
    s.style.display = i === cible ? '' : 'none';
  });
  document.querySelectorAll('#pg-osteo .osteo-onglet').forEach((t, i) => {
    t.classList.toggle('act', i === cible);
    t.setAttribute('aria-current', i === cible ? 'true' : 'false');
    // Téléphone : la barre défile horizontalement, l'onglet actif doit rester visible.
    if (i === cible && typeof t.scrollIntoView === 'function')
      t.scrollIntoView({ block: 'nearest', inline: 'center' });
  });
  if (typeof _osteoMajSilhouette === 'function') _osteoMajSilhouette();
}

/* ---------- 4. Cycle de vie du bilan ---------- */

let currentOpenedBilanOsteoIdx = null;

function _osteoNouvelleEtat() {
  return {};
}

// Copie de l'état courant vers l'archive ouverte (consultation / reprise d'une archive).
function syncOpenedBilanOsteoToHistory() {
  if (currentOpenedBilanOsteoIdx == null) return;
  if (!currentPatient || !currentPatient.bilansOsteo) return;
  const cible = currentPatient.bilansOsteo[currentOpenedBilanOsteoIdx];
  if (!cible) return;
  cible.bilanDataOsteo = JSON.parse(JSON.stringify(currentPatient.bilanDataOsteo || {}));
}

// Sauvegarde : balaie les champs, écrit dans le patient, savePatients. Appelée par l'autosave,
// la capture-avant-quitter de nav() et le verrouillage. Ne lit rien d'un rapport.
function saveOsteoBilan(silent) {
  if (!currentPatient) {
    if (!silent) alert('Sélectionnez un patient');
    return;
  }
  if (globalThis._modeConsultation) return; // mode consultation : aucune écriture
  const monte = document.getElementById('osteo-corps');
  if (!monte || monte.dataset.monte !== '1' || monte.dataset.charge !== '1') return; // page non chargée : ne jamais écraser avec un DOM vide
  if (typeof _etatSauvegarde === 'function') _etatSauvegarde('saving');
  if (!currentPatient.bilanDataOsteo) currentPatient.bilanDataOsteo = {};
  const d = currentPatient.bilanDataOsteo;
  if (!d.id) d.id = crypto.randomUUID();
  const lu = _osteoLireDOM();
  Object.keys(lu).forEach((k) => {
    d[k] = lu[k];
  });
  _osteoLireProgramme(d);
  syncOpenedBilanOsteoToHistory();
  savePatients();
  if (!silent && typeof _etatSauvegarde === 'function') _etatSauvegarde('saved');
}

// Restauration autoritative depuis le patient courant, puis pré-remplissage des champs jamais saisis.
function loadOsteoBilan() {
  _osteoMonterPage();
  const corps = document.getElementById('osteo-corps');
  if (!corps || !currentPatient) return;
  if (!currentPatient.bilanDataOsteo) currentPatient.bilanDataOsteo = {};
  const d = currentPatient.bilanDataOsteo;
  const enCours =
    currentPatient.currentBilanOsteoSousType != null && currentOpenedBilanOsteoIdx == null;
  if (enCours) {
    const pre = _osteoPrefill(
      d,
      currentPatient,
      currentPatient.currentBilanOsteoSousType,
      typeof _todayISO === 'function' ? _todayISO() : new Date().toISOString().slice(0, 10)
    );
    Object.keys(pre).forEach((k) => {
      d[k] = pre[k];
    });
  }
  _osteoEcrireDOM(d);
  _osteoEcrireProgramme(d);
  corps.dataset.charge = '1';
  _osteoMajAffichages();
  // Bouton « Intégrer le questionnaire » (anamnèse du patient), seulement sur le bilan en cours.
  if (typeof _qstInjecterBouton === 'function') _qstInjecterBouton('osteo');
}

// Appelée par nav('pg-osteo').
function _osteoOuvrirPage() {
  const corps = document.getElementById('osteo-corps');
  if (corps) corps.dataset.charge = '0';
  _osteoMonterPage();
  setTimeout(() => {
    loadOsteoBilan();
    showOsteoSection(0);
    if (typeof _injectOsteoMicButtons === 'function') _injectOsteoMicButtons();
  }, 50);
  if (typeof _updateBilanHeaders === 'function') setTimeout(_updateBilanHeaders, 60);
}

function creerBilanOsteo(patIdx, type) {
  if (window._accessLevel && window._accessLevel !== 'full') {
    showAccessRestrictedModal('create_bilan');
    return;
  }
  const p = patients[patIdx];
  if (!p) return;
  const enCours = p.currentBilanOsteoSousType != null;
  if (enCours && _osteoADuContenu(p.bilanDataOsteo)) {
    const msg =
      'Vous avez un bilan ostéopathique en cours.\n\nVoulez-vous le finaliser et l’archiver maintenant, puis démarrer un nouveau bilan ?\n\n' +
      '• OK : finalise et archive le bilan en cours, puis démarre un nouveau bilan.\n' +
      '• Annuler : retour à la fiche patient pour utiliser « Finaliser » sur le bilan en cours.';
    if (!confirm(msg)) return;
    _osteoArchiver(p);
  }
  p.bilanDataOsteo = _osteoNouvelleEtat();
  p.currentBilanOsteoSousType = type === 'controle' ? 'controle' : 'initial';
  _intentionalReduction = true; // création volontaire : le contenu réinitialisé est archivé ci-dessus ou vide
  try {
    savePatients();
  } finally {
    _intentionalReduction = false;
  }
  currentOpenedBilanOsteoIdx = null;
  selectPatient(p);
  nav('pg-osteo');
}

// Archive le bilan en cours dans bilansOsteo ; retourne le libellé.
function _osteoArchiver(p) {
  if (!p.bilansOsteo) p.bilansOsteo = [];
  const n = p.bilansOsteo.length;
  const label = n === 0 ? 'Ostéo Initial' : 'Ostéo Contrôle ' + n;
  p.bilansOsteo.push({
    label: label,
    type: n === 0 ? 'initial' : 'controle',
    date: new Date().toLocaleDateString('fr-FR'),
    bilanDataOsteo: JSON.parse(JSON.stringify(p.bilanDataOsteo || {})),
  });
  p.bilanDataOsteo = {};
  delete p.currentBilanOsteoSousType;
  return label;
}

function ouvrirBilanOsteo(patIdx, bilanIdx) {
  const p = patients[patIdx];
  if (!p) return;
  const bilan = p.bilansOsteo && p.bilansOsteo[bilanIdx];
  if (!bilan) {
    selectPatient(p); // remet currentOpenedBilanOsteoIdx à null
    nav('pg-osteo');
    return;
  }
  // Ouvrir une archive remplace le bilan en cours (même garde que le bilan postural) : prévenir avant de perdre une saisie.
  if (
    p.currentBilanOsteoSousType &&
    _osteoADuContenu(p.bilanDataOsteo) &&
    !globalThis._modeConsultation
  ) {
    const msg =
      '⚠️ Vous avez un bilan ostéopathique en cours non archivé. Ouvrir cette archive perdra vos données actuelles.\n\n' +
      'Cliquez Annuler, puis finalisez ou abandonnez votre bilan en cours.';
    if (!confirm(msg)) return;
  }
  selectPatient(p); // remet currentOpenedBilanOsteoIdx à null
  currentPatient.bilanDataOsteo = JSON.parse(JSON.stringify(bilan.bilanDataOsteo || {}));
  currentOpenedBilanOsteoIdx = bilanIdx;
  delete p.currentBilanOsteoSousType; // consultation d'une archive : jamais « en cours » (évite une double ligne à la synchro)
  _intentionalReduction = true;
  try {
    savePatients();
  } finally {
    _intentionalReduction = false;
  }
  nav('pg-osteo');
}

function abandonnerBilanOsteo(patIdx) {
  const p = patients[patIdx];
  if (!p) return;
  const msg = _osteoADuContenu(p.bilanDataOsteo)
    ? 'Abandonner le bilan ostéopathique en cours ?\n\nVous allez perdre : saisie clinique.\n\nCette action est irréversible.'
    : 'Abandonner le bilan ostéopathique en cours ?\n\nLe bilan est vide (aucune donnée saisie). Cette action supprimera le bilan démarré.';
  if (!confirm(msg)) return;
  p.bilanDataOsteo = {};
  delete p.currentBilanOsteoSousType;
  currentOpenedBilanOsteoIdx = null;
  _intentionalReduction = true;
  try {
    savePatients();
  } finally {
    _intentionalReduction = false;
  }
  renderPatientList();
}

function finalizeBilanOsteo(patIdx) {
  const p = patients[patIdx];
  if (!p) return;
  if (!_osteoADuContenu(p.bilanDataOsteo)) {
    alert('Aucune saisie clinique n’a été effectuée dans le bilan ostéopathique en cours.');
    return;
  }
  _osteoArchiver(p);
  currentOpenedBilanOsteoIdx = null;
  savePatients();
  renderPatientList();
}

function supprimerBilanOsteo(patIdx, bilanIdx) {
  const p = patients[patIdx];
  if (!p) return;
  const bilan = p.bilansOsteo && p.bilansOsteo[bilanIdx];
  if (!bilan) return;
  if (
    !confirm(
      'Supprimer le bilan "' +
        bilan.label +
        '" du ' +
        bilan.date +
        ' ? Cette action est irréversible.'
    )
  )
    return;
  p.bilansOsteo.splice(bilanIdx, 1);
  _intentionalReduction = true;
  try {
    savePatients();
  } finally {
    _intentionalReduction = false;
  }
  renderPatientList();
}
