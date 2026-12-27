/* global currentPatient, _oEsc, _oBloc, _oNote, _oTxt, _oRadios, _oChk -- js/bilan-osteo.js (chargé avant) */
/* global OSTEO_REGIONS, _osteoRegion, _osteoResumeAutresBilans -- js/bilan-osteo-examen.js (chargé avant) */
/* global _progLire, _progEcrire, _lireJoursCircuits, _ecrireJoursCircuits, _podoCircuitsLire, _podoCircuitsEcrire, _progMaj -- js/biomeca.js */
/* exported _osteoAutoContexte, _osteoHtmlProgramme, _osteoLireProgramme, _osteoEcrireProgramme, _osteoHtmlSynthese, _osteoMajSynthese, _osteoDoseSuggest, _osteoHtmlTraitement, _osteoMajTraitement, osteoTrAjouter */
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
        '<div class="osteo-bandeau attention">Orientation médicale : vous pouvez préparer un courrier au médecin. <button type="button" class="osteo-retour" onclick="_osteoCourrierOuvrir()">✉️ Courrier au médecin</button></div>';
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

/* ============================================================================
   O3b — Onglet 8 « Traitement » : liste répétable de séances (jusqu'à 10) dans
   le même bilan, garde-fous HVLA, réévaluation immédiate, conseils, effets
   indésirables. Validé par Joël le 25/12/2026. Clés : os_tr_<n>_* (n = 1..10)
   et os_tr_* pour ce qui concerne tout le bilan (plan, garde-fous, nb).
   ============================================================================ */

const OSTEO_TR_MAX = 10;

// Techniques (liste cochable, non prescriptive).
const OSTEO_TR_TECHNIQUES = [
  ['mobilisation', 'Mobilisation articulaire'],
  ['hvla', 'Manipulation structurelle (HVLA)'],
  ['myofasciale', 'Techniques myofasciales / tissus mous'],
  ['met', 'Énergie musculaire (MET)'],
  ['contre_tension', 'Contre-tension (strain-counterstrain)'],
  ['fasciale', 'Techniques fasciales'],
  ['neuro', 'Neuro-mobilisation'],
  ['visceral', 'Viscéral (option)'],
  ['cranien', 'Crânien (option)'],
];

// Contre-indications relatives aux manipulations : elles avertissent, jamais de blocage.
const OSTEO_TR_CONTRE_INDICATIONS = [
  ['osteo', 'Ostéoporose sévère'],
  ['anticoag', 'Anticoagulants'],
  ['instab', 'Instabilité articulaire'],
  ['inflamm', 'Inflammation aiguë'],
  ['cancer', 'Malignité connue'],
  ['grossesse', 'Grossesse (selon la région)'],
];

// Une séance est « renseignée » dès qu'un de ses champs a une valeur.
function _osteoTrSeanceRenseignee(d, n) {
  const pref = 'os_tr_' + n + '_';
  return Object.keys(d || {}).some((k) => {
    if (k.indexOf(pref) !== 0) return false;
    const v = d[k];
    return v !== undefined && v !== null && v !== '' && v !== false;
  });
}

// Nombre de séances à afficher : le compteur du bouton, mais jamais moins que la
// dernière séance contenant une saisie (données rechargées), entre 1 et OSTEO_TR_MAX.
function _osteoTrNbVisibles(d) {
  let nb = parseInt(d && d['os_tr_nb'], 10);
  if (isNaN(nb)) nb = 0;
  for (let n = OSTEO_TR_MAX; n > nb; n--) {
    if (_osteoTrSeanceRenseignee(d, n)) {
      nb = n;
      break;
    }
  }
  return Math.min(Math.max(nb, 1), OSTEO_TR_MAX);
}

// Garde-fous : requis dès qu'une séance coche HVLA ou une région cervicale. Chaque
// manque produit un avertissement (jamais de blocage). HVLA cervicale = HVLA + cervical
// dans la MÊME séance : avis médical obligatoire (légal) en plus du consentement.
function _osteoTrGardeFous(d) {
  const nb = _osteoTrNbVisibles(d);
  let hvla = false;
  let cerv = false;
  let hvlaCerv = false;
  for (let n = 1; n <= nb; n++) {
    const h = d['os_tr_' + n + '_tech_hvla'] === true;
    const c = d['os_tr_' + n + '_reg_cerv'] === true;
    hvla = hvla || h;
    cerv = cerv || c;
    hvlaCerv = hvlaCerv || (h && c);
  }
  const requis = hvla || cerv;
  const avertissements = [];
  if (requis) {
    if (hvlaCerv && d['os_tr_avis_medical'] !== true) {
      avertissements.push('HVLA cervicale : avis médical à enregistrer avant la manipulation.');
    }
    if (d['os_tr_consentement'] !== true) {
      avertissements.push('Consentement éclairé non enregistré.');
    }
    if (hvla) {
      OSTEO_TR_CONTRE_INDICATIONS.forEach((ci) => {
        if (d['os_tr_ci_' + ci[0]] === true) {
          avertissements.push('Contre-indication relative cochée : ' + ci[1] + '.');
        }
      });
    }
  }
  return {
    requis: requis,
    hvla: hvla,
    cerv: cerv,
    hvlaCerv: hvlaCerv,
    avertissements: avertissements,
  };
}

function _osteoHtmlSeanceTraitement(n) {
  const k = (s) => 'os_tr_' + n + '_' + s;
  const regions = OSTEO_REGIONS.map((r) => _oChk(k('reg_' + r.id), _oEsc(r.nom))).join('');
  const techniques = OSTEO_TR_TECHNIQUES.map((t) => _oChk(k('tech_' + t[0]), _oEsc(t[1]))).join('');
  return (
    '<details class="osteo-region" id="osteo-tr-seance-' +
    n +
    '"' +
    (n === 1 ? ' open' : '') +
    ' style="display:' +
    (n === 1 ? '' : 'none') +
    ';"><summary>Séance ' +
    n +
    '</summary>' +
    _oTxt(k('date'), 'Date de la séance', { type: 'date', max: '220px' }) +
    '<div class="osteo-sstitre">Régions traitées</div><div class="osteo-grille">' +
    regions +
    '</div>' +
    '<div class="osteo-sstitre">Techniques utilisées (liste non prescriptive)</div><div class="osteo-grille">' +
    techniques +
    '</div>' +
    _oRadios(k('dose'), 'Dose', [
      ['douce', 'Douce'],
      ['moderee', 'Modérée'],
      ['forte', 'Forte'],
    ]) +
    '<div class="osteo-ligne">' +
    _oTxt(k('duree'), 'Durée', { ph: 'ex. 45 min' }) +
    '</div>' +
    _oTxt(k('positions'), 'Positions, notes de séance', { rows: 2 }) +
    '<div class="osteo-sstitre">Réévaluation immédiate (2 ou 3 signes comparables rejoués)</div>' +
    [1, 2, 3].map((i) => _oTxt(k('signe' + i), 'Signe comparable ' + i)).join('') +
    _oRadios(k('signe_res'), 'Résultat', [
      ['ameliore', 'Amélioré'],
      ['inchange', 'Inchangé'],
      ['aggrave', 'Aggravé'],
    ]) +
    _oTxt(
      k('conseils'),
      'Conseils au patient (activité, posture, ergonomie, sommeil, respiration, douleur)',
      { rows: 2 }
    ) +
    _oTxt(k('effets'), 'Effets indésirables', { rows: 2 }) +
    _oChk(k('surv'), 'Surveillance à 24-48 h via le portail') +
    '</details>'
  );
}

// Gabarit de l'onglet 8 (rempli par _osteoMajTraitement).
function _osteoHtmlTraitement() {
  const plan =
    '<div class="osteo-ligne">' +
    _oTxt('os_tr_nb_prevues', 'Nombre de séances prévues', { type: 'number', max: '160px' }) +
    '</div>';
  const garde =
    '<div id="osteo-tr-garde" style="display:none;">' +
    _oNote(
      'Contre-indications relatives aux manipulations : elles avertissent, elles ne bloquent jamais. ' +
        'Les tests de sécurité vasculaire se saisissent dans l’onglet Examen (cadre IFOMPT).'
    ) +
    '<div class="osteo-grille">' +
    OSTEO_TR_CONTRE_INDICATIONS.map((c) => _oChk('os_tr_ci_' + c[0], _oEsc(c[1]))).join('') +
    '</div>' +
    _oChk('os_tr_avis_medical', 'Avis médical enregistré (obligatoire avant HVLA cervicale)') +
    _oChk('os_tr_consentement', 'Consentement éclairé recueilli') +
    '</div>' +
    '<div id="osteo-tr-garde-av" role="status"></div>';
  let seances = '';
  for (let n = 1; n <= OSTEO_TR_MAX; n++) seances += _osteoHtmlSeanceTraitement(n);
  return (
    _oBloc('Plan de traitement', plan) +
    _oBloc('Garde-fous (manipulations)', garde) +
    _oBloc(
      'Séances',
      '<input type="hidden" class="osteo-field" data-field="os_tr_nb" value=""/>' +
        seances +
        '<button type="button" class="osteo-pill" id="osteo-tr-ajout" onclick="osteoTrAjouter()">+ Ajouter une séance</button>'
    )
  );
}

// Affichages déduits : séances visibles, bouton d'ajout, garde-fous.
function _osteoMajTraitement(d) {
  const el = (id) => document.getElementById(id);
  const nb = _osteoTrNbVisibles(d);
  for (let n = 1; n <= OSTEO_TR_MAX; n++) {
    const s = el('osteo-tr-seance-' + n);
    if (s) s.style.display = n <= nb ? '' : 'none';
  }
  const ajout = el('osteo-tr-ajout');
  if (ajout) ajout.style.display = nb >= OSTEO_TR_MAX ? 'none' : '';
  const g = _osteoTrGardeFous(d);
  const blocG = el('osteo-tr-garde');
  if (blocG) blocG.style.display = g.requis ? '' : 'none';
  const av = el('osteo-tr-garde-av');
  if (av) {
    av.innerHTML = g.avertissements
      .map((t) => '<div class="osteo-bandeau attention">' + _oEsc(t) + '</div>')
      .join('');
  }
}

// Bouton « Ajouter une séance » : incrémente le compteur caché et déclenche l'événement
// « input » (mise à jour des affichages et sauvegarde automatique).
function osteoTrAjouter() {
  const champ = document.querySelector('#pg-osteo [data-field="os_tr_nb"]');
  if (!champ) return;
  const d = { os_tr_nb: champ.value };
  document.querySelectorAll('#pg-osteo .osteo-field').forEach((c) => {
    if (c.dataset.field && c.dataset.field.indexOf('os_tr_') === 0 && c.type !== 'radio') {
      d[c.dataset.field] = c.type === 'checkbox' ? c.checked : c.value;
    }
  });
  const suivant = Math.min(_osteoTrNbVisibles(d) + 1, OSTEO_TR_MAX);
  champ.value = String(suivant);
  champ.dispatchEvent(new Event('input', { bubbles: true }));
  const nouvelle = document.getElementById('osteo-tr-seance-' + suivant);
  if (nouvelle) nouvelle.open = true;
  if (typeof _injectOsteoMicButtons === 'function') _injectOsteoMicButtons();
}

// ============================================================================
// Lot O3c : onglet 9 « Programme » — réutilise le bloc « Programme du patient »
// de biomeca.js avec le préfixe « os » (programme du pied, circuits Express 1 et 2,
// circuit Échauffement, jours des circuits ; pas de réathlétisation sport).
// Ces données ne sont pas des champs .osteo-field : lues/écrites ici.
// ============================================================================
function _osteoHtmlProgramme() {
  return (
    _oNote(
      'Exercices tirés de la bibliothèque. Début proposé le lendemain de la consultation, 28 jours, modifiable. ' +
        'La publication sur le portail du patient viendra au lot O4.'
    ) + '<div id="os-programmes-wrap"></div>'
  );
}
// Lecture du programme dans l'objet du bilan (appelée par saveOsteoBilan).
function _osteoLireProgramme(d) {
  if (typeof _progLire !== 'function' || !document.getElementById('os-programmes-wrap')) return;
  d.programmes = _progLire('os');
  d.joursCircuits = _lireJoursCircuits('os');
  d.circuitsOs = _podoCircuitsLire('os');
}
// Restauration (appelée par loadOsteoBilan).
function _osteoEcrireProgramme(d) {
  if (typeof _progEcrire !== 'function' || !document.getElementById('os-programmes-wrap')) return;
  _progEcrire('os', d.programmes);
  _ecrireJoursCircuits('os', d.joursCircuits);
  _podoCircuitsEcrire(d.circuitsOs, 'os');
  _progMaj('os'); // résumé des séances : après la restauration des jours
}

// ============================================================================
// Lot O3d : contexte du bouton « Proposer les exercices des circuits » (moteur
// js/mannequin3d/exercices-auto.js). Fonction pure : d = champs du bilan ostéo,
// patient = fiche (pour le bilan postural : pied, chaînes). Règles validées par
// Joël le 25/12/2026. Seuils d'équilibre : unipodal < 30 s ou écart D/G > 5 s.
// ============================================================================
const OSTEO_UNIPODAL_MAX_S = 30;
const OSTEO_UNIPODAL_ECART_S = 5;
const OSTEO_HYP_VESTIBULAIRES = [
  ['vertige_cervical', 'hypothèse : vertige d’origine cervicale'],
  ['cephalee_cervicogene', 'hypothèse : céphalée cervicogène'],
];
function _osteoNombre(v) {
  if (v === undefined || v === null || String(v).trim() === '') return null;
  const n = Number(String(v).replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}
function _osteoAutoContexte(d, patient) {
  d = d || {};
  const post = (patient && patient.bilanDataPosturo) || {};
  const equilibre = [];
  const uD = _osteoNombre(d.os_obs_unipodal_d);
  const uG = _osteoNombre(d.os_obs_unipodal_g);
  if (uD !== null && uD < OSTEO_UNIPODAL_MAX_S)
    equilibre.push('unipodal droit ' + uD + ' s (moins de 30 s)');
  if (uG !== null && uG < OSTEO_UNIPODAL_MAX_S)
    equilibre.push('unipodal gauche ' + uG + ' s (moins de 30 s)');
  if (uD !== null && uG !== null && Math.abs(uD - uG) > OSTEO_UNIPODAL_ECART_S)
    equilibre.push('écart droite/gauche de ' + Math.abs(uD - uG) + ' s au unipodal');
  const visuel = [];
  if (d.os_obs_romberg === 'anterieur') visuel.push('Romberg antériorisé');
  const motifs = [];
  if (d.os_obs_romberg === 'lateralise')
    motifs.push(
      'Romberg latéralisé' +
        (d.os_obs_romberg_cote
          ? ' à ' + (d.os_obs_romberg_cote === 'droite' ? 'droite' : 'gauche')
          : '')
    );
  const cats = Object.keys(d)
    .filter((k) => /^os_hyp_(p|d\d+)_cat$/.test(k))
    .map((k) => d[k]);
  OSTEO_HYP_VESTIBULAIRES.forEach((h) => {
    if (cats.includes(h[0])) motifs.push(h[1]);
  });
  const atm = [];
  const regAtm = typeof _osteoRegion === 'function' ? _osteoRegion('atm') : null;
  if (regAtm)
    regAtm.tests.forEach((t) => {
      if (d['os_ex_atm_' + t.id + '_res'] === 'plus') atm.push('test ATM positif : ' + t.fr);
    });
  // régions examinées (test positif) ou traitées (case cochée dans une séance) : elles orientent le complément
  const regions = [];
  OSTEO_REGIONS.forEach((r) => {
    const positif = r.tests.some((t) => d['os_ex_' + r.id + '_' + t.id + '_res'] === 'plus');
    const traitee = Object.keys(d).some(
      (k) => new RegExp('^os_tr_\\d+_reg_' + r.id + '$').test(k) && d[k] === true
    );
    if (positif || traitee) regions.push(r.id);
  });
  return {
    bilan: 'osteo',
    regions: regions,
    valeurs: (post.mannequin3d && post.mannequin3d.valeurs) || null,
    analyseVues: post._postureAnalysis || null,
    neuro: {},
    equilibre: equilibre,
    visuel: visuel,
    atm: atm,
    vestibulaireRenseigne: motifs.length > 0,
    vestibulaireMotif: motifs.join(', '),
  };
}
