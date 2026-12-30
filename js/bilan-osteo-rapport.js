/* global _byScioHtml */
/* global currentPatient, praticiens, nav, _oEsc, _pratLogoBlockHTML, _rapportCss, _accessPermetImpression, showAccessRestrictedModal */
/* global OSTEO_REGIONS, OSTEO_FIN_COURSE, OSTEO_TART, OSTEO_DRAPEAUX_ROUGES, OSTEO_DRAPEAUX_JAUNES, OSTEO_SYNTHESE_CATEGORIES, OSTEO_SYNTHESE_DYSF_TYPES, OSTEO_TR_TECHNIQUES, OSTEO_TR_MAX, OSTEO_TR_CONTRE_INDICATIONS -- js/bilan-osteo*.js */
/* global _osteoStartBack, _osteoDrapeauxRouges, _osteoPsfsMoyenne, _osteoTrNbVisibles, _osteoTrSeanceRenseignee, _osteoSilhouetteSource, _osteoSilhouetteLegende, _osteoLireDOM, _osteoLireProgramme -- js/bilan-osteo*.js */
/* global _m3dVuesRapport, _m3dRapportHTML -- js/biomeca.js */
/* exported buildRapportOsteo, printRapportOsteo, _osteoRapportHTML, _osteoRapportSilhouette */
// ============================================================================
// Bilan ostéopathique — lot O4a : rapport professionnel (impression / PDF).
// Script classique chargé APRÈS js/bilan-osteo-o3.js. Lecture seule : générer
// le rapport n'écrit JAMAIS dans le patient ni dans le cloud (règle CLAUDE.md).
// Données FICTIVES en test.
// ============================================================================

const OSTEO_RAPPORT_CSS =
  '*{margin:0;padding:0;box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact;}' +
  'body{font-family:"Helvetica Neue",Arial,sans-serif;font-size:11px;color:#1f2937;background:#fff;}' +
  '.rp-page{width:210mm;max-width:100%;margin:0 auto;padding:0 0 12px;}' +
  '.header{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:14px 20px;background:#fff;color:#111827;border-bottom:1px solid #e5e7eb;}' +
  '.prat-info{text-align:right;font-size:10px;line-height:1.5;}.prat-name{font-weight:700;font-size:12px;}' +
  '.titre-rapport{padding:14px 20px 6px;}.titre-rapport h1{font-size:19px;color:#0E7C86;}.titre-rapport .sub{font-size:10px;color:#6b7280;margin-top:2px;}' +
  '.patient-card{margin:6px 20px 8px;padding:10px 14px;border:1px solid #d1e7e9;background:#f1fafa;border-radius:8px;}' +
  '.patient-name{font-size:14px;font-weight:700;}.patient-details{font-size:10.5px;color:#4b5563;margin-top:2px;}' +
  '.section{margin:0 20px 12px;page-break-inside:avoid;}' +
  '.section-title{display:flex;align-items:center;gap:8px;margin-bottom:6px;}' +
  '.section-num{background:#0E7C86;color:#fff;border-radius:50%;width:20px;height:20px;display:flex;align-items:center;justify-content:center;font-size:10px;font-weight:700;}' +
  '.section-label{font-weight:700;font-size:12px;color:#0E7C86;}.section-line{flex:1;height:1px;background:#cfe6e8;}' +
  '.l{margin:2px 0;line-height:1.5;}.l b{color:#374151;}' +
  '.sous{font-weight:700;margin:7px 0 2px;color:#374151;}' +
  '.alerte{background:#fef2f2;border:1px solid #fecaca;color:#991b1b;border-radius:6px;padding:6px 10px;margin:4px 0;}' +
  '.info{background:#f3f4f6;border-radius:6px;padding:5px 10px;margin:4px 0;color:#374151;}' +
  '.note{font-size:9.5px;color:#6b7280;margin-top:3px;}' +
  'ul{margin:3px 0 3px 18px;}li{margin:1px 0;}' +
  '.footer{margin:14px 20px 0;padding-top:6px;border-top:1px solid #d1d5db;font-size:9px;color:#6b7280;display:flex;justify-content:space-between;}' +
  '@media print{@page{size:A4;margin:10mm;}.section{page-break-inside:auto;}}';

function _orDate(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso === null || iso === undefined ? '' : iso));
  return m ? m[3] + '/' + m[2] + '/' + m[1] : iso ? String(iso) : '';
}

function _orMaj(t) {
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : t;
}

function _orNonVide(v) {
  return v !== undefined && v !== null && v !== '' && v !== false;
}

// Libellé affiché d'une réponse (radio, liste) ou d'une case, lu dans le formulaire monté ;
// à défaut (formulaire absent, banc de test) : la valeur brute.
function _orEtiquette(key, val) {
  if (typeof document === 'undefined' || typeof document.querySelector !== 'function') return null;
  const base = '#pg-osteo [data-field="' + key + '"]';
  let el = null;
  if (val !== undefined) {
    el = document.querySelector(base + '[value="' + String(val).replace(/"/g, '') + '"]');
    if (el && el.tagName === 'SELECT') el = null;
    if (!el) {
      const sel = document.querySelector(base);
      if (sel && sel.tagName === 'SELECT') {
        const o = Array.prototype.find.call(sel.options, (x) => x.value === String(val));
        return o ? o.textContent.trim() : null;
      }
    }
  } else {
    el = document.querySelector(base);
  }
  if (!el) return null;
  const lab = el.closest('label');
  if (!lab) return null;
  const t = (el.type === 'checkbox' || val !== undefined ? lab : lab.querySelector('span') || lab)
    .textContent;
  return t.replace(/\s+/g, ' ').trim() || null;
}
function _orVal(d, key) {
  const v = d[key];
  if (!_orNonVide(v)) return '';
  return _orEtiquette(key, v) || String(v);
}
function _orCoches(d, prefixe, exclure) {
  return Object.keys(d)
    .filter((k) => k.indexOf(prefixe) === 0 && d[k] === true && !(exclure && exclure.test(k)))
    .map((k) => _orEtiquette(k) || k.slice(prefixe.length));
}

// Petits constructeurs HTML (tout texte saisi est échappé).
function _orL(libelle, valeur) {
  if (!_orNonVide(valeur)) return '';
  return '<div class="l"><b>' + _oEsc(libelle) + ' :</b> ' + _oEsc(valeur) + '</div>';
}
function _orListe(items) {
  return items.length
    ? '<ul>' + items.map((t) => '<li>' + _oEsc(t) + '</li>').join('') + '</ul>'
    : '';
}
function _orSous(titre) {
  return '<div class="sous">' + _oEsc(titre) + '</div>';
}
function _orSection(titre, corps) {
  return corps ? { titre: titre, corps: corps } : null;
}

/* ---------- Sections ---------- */

function _orSecConsultation(d) {
  const mineur = d.os_mineur === true;
  return (
    _orL('Date de consultation', _orDate(d.os_date_consult)) +
    _orL('Type', _orMaj(_orVal(d, 'os_type_consult'))) +
    _orL('Médecin traitant', d.os_medecin) +
    (d.os_consent_ok === true
      ? _orL(
          'Consentement du patient',
          'recueilli' +
            (d.os_consent_date ? ' le ' + _orDate(d.os_consent_date) : '') +
            (d.os_consent_mode ? ' (' + _orVal(d, 'os_consent_mode') + ')' : '')
        )
      : '') +
    (mineur
      ? _orL(
          'Patient mineur — représentant légal',
          [
            d.os_rep_nom,
            d.os_rep_lien ? '(' + d.os_rep_lien + ')' : '',
            d.os_rep_consent === true ? '· consentement recueilli' : '',
          ]
            .filter(Boolean)
            .join(' ')
        )
      : '') +
    (d.os_nourrisson6 === true
      ? _orL(
          'Nourrisson de moins de 6 mois — avis médical préalable',
          d.os_nourrisson_avis === true
            ? 'obtenu' +
                (d.os_nourrisson_date ? ' le ' + _orDate(d.os_nourrisson_date) : '') +
                (d.os_nourrisson_med ? ' (' + d.os_nourrisson_med + ')' : '')
            : 'non enregistré'
        )
      : '') +
    (_orNonVide(d.os_cervical)
      ? _orL(
          'Avis médical préalable (rachis cervical)',
          _orVal(d, 'os_cervical') +
            (d.os_cervical_date ? ' — ' + _orDate(d.os_cervical_date) : '') +
            (d.os_cervical_med ? ' (' + d.os_cervical_med + ')' : '')
        )
      : '')
  );
}

function _orSecAnamnese(d) {
  const nprs = [
    ['os_nprs_actuelle', 'actuelle'],
    ['os_nprs_moyenne', 'moyenne 7 jours'],
    ['os_nprs_pire', 'pire'],
    ['os_nprs_meilleure', 'meilleure'],
  ]
    .filter((x) => _orNonVide(d[x[0]]))
    .map((x) => x[1] + ' ' + d[x[0]] + '/10')
    .join(' · ');
  const psfs = [1, 2, 3]
    .filter(
      (k) => _orNonVide(d['os_psfs_' + k + '_act']) || _orNonVide(d['os_psfs_' + k + '_score'])
    )
    .map(
      (k) =>
        (d['os_psfs_' + k + '_act'] || 'Activité ' + k) +
        (_orNonVide(d['os_psfs_' + k + '_score'])
          ? ' : ' + d['os_psfs_' + k + '_score'] + '/10'
          : '')
    );
  const moy = _osteoPsfsMoyenne(d);
  const rythme = [
    _orVal(d, 'os_rythme'),
    d.os_reveil_nocturne === true ? 'réveil nocturne par la douleur' : '',
    d.os_derouillage30 === true ? 'dérouillage matinal > 30 min' : '',
  ]
    .filter(Boolean)
    .join(' ; ');
  const debut = [_orVal(d, 'os_debut'), d.os_debut_quand].filter(_orNonVide).join(' — ');
  const qual = _orCoches(d, 'os_qual_');
  return (
    _orL('Motif', d.os_motif) +
    _orL('Attentes du patient', d.os_attentes) +
    _orL('Début', debut) +
    _orL('Mécanisme, circonstances', d.os_mecanisme) +
    _orL('Évolution', _orVal(d, 'os_evolution')) +
    _orL('Localisation', d.os_localisation) +
    _orL('Irradiation', d.os_irradiation) +
    _orL('Qualité de la douleur', qual.join(', ')) +
    _orL('Facteurs aggravants', d.os_aggravants) +
    _orL('Facteurs soulageants', d.os_soulageants) +
    _orL('Rythme', rythme) +
    _orL('Traitements déjà essayés', d.os_traitements_essayes) +
    _orL('Douleur (NPRS)', nprs) +
    (psfs.length
      ? _orL(
          'Activités importantes (PSFS)',
          psfs.join(' ; ') + (moy !== null ? ' — moyenne ' + moy + '/10' : '')
        )
      : '')
  );
}

function _orSecContexte(d) {
  const atcd = [
    ['os_atcd_trauma', 'Traumatiques'],
    ['os_atcd_chir', 'Chirurgicaux'],
    ['os_atcd_medicaux', 'Médicaux'],
    ['os_atcd_familiaux', 'Familiaux'],
    ['os_atcd_perinat', 'Obstétricaux, périnataux'],
    ['os_atcd_dentaire', 'Dentaires, ATM'],
    ['os_atcd_visuels', 'Visuels'],
    ['os_atcd_cicatrices', 'Cicatrices'],
  ];
  const vie = [
    ['os_sommeil', 'Sommeil'],
    ['os_stress', 'Stress'],
    ['os_activite', 'Activité physique'],
    ['os_travail', 'Travail'],
    ['os_tabac', 'Tabac'],
    ['os_alcool', 'Alcool'],
    ['os_hydratation', 'Hydratation'],
    ['os_alimentation', 'Alimentation'],
  ];
  const sys = Object.keys(d)
    .filter((k) => /^os_sys_[a-z0-9]+$/.test(k) && d[k] === true)
    .map((k) => {
      const prec = d[k + '_prec'];
      return (_orEtiquette(k) || k) + (_orNonVide(prec) ? ' : ' + prec : '');
    });
  return (
    atcd.map((x) => _orL('Antécédents ' + x[1].toLowerCase(), d[x[0]])).join('') +
    _orL(
      'Médicaments',
      [_orCoches(d, 'os_med_').join(', '), d.os_medicaments].filter(_orNonVide).join(' — ')
    ) +
    _orL('Allergies', d.os_allergies) +
    _orL('Imagerie et biologie connues', d.os_imagerie) +
    (sys.length ? _orSous('Revue des systèmes') + _orListe(sys) : '') +
    (d.os_grossesse === true
      ? _orL('Grossesse ou post-partum', d.os_grossesse_prec || 'oui')
      : '') +
    vie.map((x) => _orL(x[1], d[x[0]])).join('') +
    (d.os_mineur === true ? _orEnfant(d) : '')
  );
}

// Enfant (patient mineur) : grossesse, naissance, développement, quotidien (réponses du parent).
const _OR_ENFANT = [
  ['os_enf_grossesse', 'Grossesse'],
  ['os_enf_terme', 'Terme (semaines)'],
  ['os_enf_naissance', 'Poids et taille de naissance'],
  ['os_enf_accouchement', 'Accouchement'],
  ['os_enf_neonat', 'Réanimation, couveuse, néonatalogie'],
  ['os_enf_allaitement', 'Allaitement ou biberon'],
  ['os_enf_motricite', 'Motricité'],
  ['os_enf_marche', 'Âge de la marche (mois)'],
  ['os_enf_langage', 'Langage, propreté'],
  ['os_enf_dev_inquietude', 'Inquiétude sur le développement'],
  ['os_enf_suivis', 'Suivis'],
  ['os_enf_orl', 'ORL, bronchiolites, asthme'],
  ['os_enf_vaccins', 'Vaccinations à jour'],
  ['os_enf_cartable', 'Cartable, chaussures'],
  ['os_enf_scolarite', 'Scolarité ou garde'],
  ['os_enf_ecrans', 'Écrans'],
];
function _orEnfant(d) {
  const l = _OR_ENFANT.map((x) => _orL(x[1], d[x[0]])).join('');
  return l ? _orSous('Enfant') + l : '';
}

function _orSecDrapeaux(d) {
  const rf = _osteoDrapeauxRouges(d);
  const rouges = OSTEO_DRAPEAUX_ROUGES.filter((f) => rf.ids.indexOf(f.id) !== -1);
  const jaunes = OSTEO_DRAPEAUX_JAUNES.filter((j) => d['os_yf_' + j[0]] === true).map((j) => j[1]);
  const sb = _osteoStartBack(d);
  let h = '';
  if (rouges.length) {
    h +=
      '<div class="alerte"><b>Drapeaux rouges relevés (' +
      rouges.length +
      ') :</b>' +
      _orListe(rouges.map((f) => f.label + (f.urgent ? ' — à évaluer en priorité' : ''))) +
      '</div>';
  } else if (rf.revu) {
    h += '<div class="info">Liste des drapeaux rouges passée en revue : aucun signe relevé.</div>';
  }
  h += _orL('Précisions (drapeaux rouges)', d.os_rf_prec);
  if (jaunes.length) h += _orSous('Drapeaux jaunes') + _orListe(jaunes);
  h += _orL('Précisions (drapeaux jaunes)', d.os_yf_prec);
  h +=
    _orL('Drapeau orange', d.os_orange) +
    _orL('Drapeaux bleus', d.os_bleu) +
    _orL('Drapeaux noirs', d.os_noir);
  if (sb.complet)
    h += _orL(
      'STarT Back',
      'score ' +
        sb.total +
        '/9 (sous-score ' +
        sb.sous +
        '/5) — risque ' +
        { faible: 'faible', moyen: 'moyen', eleve: 'élevé' }[sb.risque]
    );
  return h;
}

// Silhouette : mode choisi au bilan (postural / refaire / aucun) avec repli
// refaire > postural > rien ; « aucun » = absente. Rendu seulement, aucune écriture.
// Retourne { mq, legende } ou null.
async function _osteoRapportSilhouette(d, p) {
  const mode = d.os_obs_morpho_mode;
  if (mode === 'aucun') return null;
  const rendre = async (bilan) => {
    let mq = null;
    try {
      mq = await _m3dVuesRapport(bilan, 'adulte');
    } catch (_e) {
      mq = null;
    }
    if (!mq || !mq.imgs) return null;
    // mécanismes lésionnels et chaîne musculaire retenus : repris tels que dans le bilan source
    return mq;
  };
  const m = d.mannequin3d;
  if (mode === 'refaire' && m && m.valeurs && Object.keys(m.valeurs).length) {
    const mq = await rendre({ mannequin3d: m });
    if (mq) return { mq: mq, legende: 'Mannequin établi pour ce bilan ostéopathique.' };
  }
  const src = _osteoSilhouetteSource(p);
  if (src) {
    const mq = await rendre(src.bilan);
    if (mq) return { mq: mq, legende: _osteoSilhouetteLegende(src) };
  }
  return null;
}

function _orSecObservation(d, sil) {
  const ta =
    _orNonVide(d.os_obs_ta_sys) || _orNonVide(d.os_obs_ta_dia)
      ? (d.os_obs_ta_sys || '?') + '/' + (d.os_obs_ta_dia || '?') + ' mmHg'
      : '';
  const constantes = [
    ta ? 'TA ' + ta : '',
    _orNonVide(d.os_obs_fc) ? 'FC ' + d.os_obs_fc + '/min' : '',
    _orNonVide(d.os_obs_temp) ? 'T° ' + d.os_obs_temp + ' °C' : '',
    _orNonVide(d.os_obs_spo2) ? 'SpO₂ ' + d.os_obs_spo2 + ' %' : '',
  ]
    .filter(Boolean)
    .join(' · ');
  const marche = [
    d.os_obs_boiterie === true ? 'boiterie' : '',
    d.os_obs_esquive === true ? 'marche antalgique' : '',
    d.os_obs_asym === true ? 'marche asymétrique' : '',
    d.os_obs_marche,
  ]
    .filter(_orNonVide)
    .join(' ; ');
  const uni = (cote, k) =>
    _orNonVide(d['os_obs_unipodal_' + k])
      ? cote +
        ' ' +
        d['os_obs_unipodal_' + k] +
        ' s' +
        (d['os_obs_unipodal_' + k + '_yf'] === true ? ' (yeux fermés)' : '')
      : '';
  const unipodal = [uni('droit', 'd'), uni('gauche', 'g')].filter(Boolean).join(' · ');
  let romberg = '';
  if (_orNonVide(d.os_obs_romberg)) {
    romberg = _orVal(d, 'os_obs_romberg');
    if (d.os_obs_romberg === 'lateralise' && _orNonVide(d.os_obs_romberg_cote))
      romberg += ' — côté ' + _orVal(d, 'os_obs_romberg_cote').toLowerCase();
  }
  let h =
    _orL('Constantes', constantes) +
    _orL('Attitude générale', d.os_obs_attitude) +
    _orL('Marche', marche) +
    _orL('Lever de chaise ×5', _orNonVide(d.os_obs_chaise) ? d.os_obs_chaise + ' s' : '') +
    _orL('Équilibre unipodal', unipodal) +
    _orL('Romberg', romberg) +
    _orL('Observations', d.os_obs_fonction);
  if (sil && sil.mq) {
    h +=
      _orSous('Silhouette 3D') +
      '<div class="note">' +
      _oEsc(sil.legende) +
      '</div>' +
      _m3dRapportHTML(sil.mq);
  }
  return h;
}

function _orLibMvt(v) {
  return { libre: 'libre', limite: 'limité', douloureux: 'douloureux' }[v] || v;
}

// courrier = true : version destinée à un tiers (courrier au médecin) ; les tests de faible
// preuve [C] et la palpation segmentaire en sont exclus.
function _orSecExamen(d, courrier) {
  let h = '';
  OSTEO_REGIONS.forEach((reg) => {
    const pre = 'os_ex_' + reg.id + '_';
    const plus = [];
    const moins = [];
    reg.tests.forEach((t) => {
      if (courrier && t.p === 'C') return;
      const res = d[pre + t.id + '_res'];
      if (res === 'plus') {
        const cote = d[pre + t.id + '_cote'];
        plus.push(
          t.fr +
            (courrier ? '' : ' [' + t.p + ']') +
            (cote ? ' (' + { d: 'droit', g: 'gauche', b: 'bilatéral' }[cote] + ')' : '') +
            (d[pre + t.id + '_dl'] === true ? ' — douleur reproduite' : '') +
            (d[pre + t.id + '_com'] ? ' — ' + d[pre + t.id + '_com'] : '')
        );
      } else if (res === 'moins') moins.push(t.fr);
    });
    const mob = reg.mvts
      .map((m) => {
        const a = d[pre + 'm_' + m[0] + '_act'];
        const ps = d[pre + 'm_' + m[0] + '_pas'];
        const ang = d[pre + 'm_' + m[0] + '_angle'];
        const fin = d[pre + 'm_' + m[0] + '_fin'];
        const anormal =
          (a && a !== 'libre') || (ps && ps !== 'libre') || _orNonVide(ang) || _orNonVide(fin);
        if (!anormal) return null;
        const f = OSTEO_FIN_COURSE.find((o) => o[0] === fin);
        return (
          m[1] +
          ' : ' +
          [
            a ? 'actif ' + _orLibMvt(a) : '',
            _orNonVide(ang) ? ang + '°' : '',
            ps ? 'passif ' + _orLibMvt(ps) : '',
            f && f[0] ? 'fin de course ' + f[1].toLowerCase() : '',
          ]
            .filter(Boolean)
            .join(', ')
        );
      })
      .filter(Boolean);
    const tart = courrier
      ? []
      : OSTEO_TART.filter((x) => d[pre + 'tart_' + x[0]] === true).map((x) => x[1].toLowerCase());
    const divers = [];
    if (reg.id === 'lomb') {
      if (d.os_ex_lomb_rep_flex)
        divers.push(
          'Flexion répétée : ' +
            (_orEtiquette('os_ex_lomb_rep_flex', d.os_ex_lomb_rep_flex) || d.os_ex_lomb_rep_flex)
        );
      if (d.os_ex_lomb_rep_ext)
        divers.push(
          'Extension répétée : ' +
            (_orEtiquette('os_ex_lomb_rep_ext', d.os_ex_lomb_rep_ext) || d.os_ex_lomb_rep_ext)
        );
      if (d.os_ex_lomb_ctrl) divers.push('Contrôle moteur : ' + d.os_ex_lomb_ctrl);
    }
    if (reg.id === 'epau') {
      if (_orNonVide(d.os_ex_epau_arc_debut) || _orNonVide(d.os_ex_epau_arc_fin))
        divers.push(
          'Arc douloureux : de ' +
            (d.os_ex_epau_arc_debut || '?') +
            '° à ' +
            (d.os_ex_epau_arc_fin || '?') +
            '°'
        );
      if (d.os_ex_epau_dysk === 'oui') divers.push('Dyskinésie scapulaire observée');
      if (d.os_ex_epau_cerv === true) divers.push('Douleur reproduite par les mouvements du cou');
    }
    if (reg.id === 'bass' && d.os_ex_bass_central === true)
      divers.push('Symptômes centralisés pendant l’examen lombaire');
    if (reg.id === 'cerv') {
      const v = _orCoches(d, 'os_ex_cerv_vasc_');
      if (v.length)
        divers.push('Sécurité vasculaire cervicale — éléments relevés : ' + v.join(' ; '));
    }
    if (!courrier && d[pre + 'tart_txt']) divers.push('Palpation : ' + d[pre + 'tart_txt']);
    const com = d[pre + 'com'];
    if (!plus.length && !moins.length && !mob.length && !tart.length && !divers.length && !com)
      return;
    h += '<div class="sous">' + _oEsc(reg.nom) + '</div>';
    if (plus.length) h += '<div class="l"><b>Tests positifs :</b></div>' + _orListe(plus);
    if (moins.length)
      h += '<div class="l"><b>Tests négatifs :</b> ' + _oEsc(moins.join(', ')) + '</div>';
    if (mob.length) h += '<div class="l"><b>Mobilité :</b></div>' + _orListe(mob);
    if (tart.length)
      h +=
        '<div class="l"><b>Palpation (faible preuve, non retenue pour l’orientation) :</b> ' +
        _oEsc(tart.join(', ')) +
        '</div>';
    h += _orListe(divers);
    h += _orL('Commentaire', com);
  });
  if (h && !courrier)
    h +=
      '<div class="note">[A] [B] [C] : niveau de preuve du test. Un test « non fait » n’est jamais compté comme négatif ; les tests [C] ne comptent dans aucune règle d’orientation.</div>';
  return h;
}

function _orCat(code) {
  const c = OSTEO_SYNTHESE_CATEGORIES.find((x) => x[0] === code);
  return c ? c[1] : code || '';
}

// Notes libres : imprimées seulement si la case « Inclure dans le rapport » est cochée.
function _orSecNotes(d) {
  if (d.os_notes_rapport !== true || !String(d.os_notes_libres || '').trim()) return '';
  return (
    '<div class="l" style="white-space:pre-wrap;">' +
    _oEsc(String(d.os_notes_libres).trim()) +
    '</div>'
  );
}
function _orSecSynthese(d) {
  let h = '';
  if (_orNonVide(d.os_hyp_p_cat) || _orNonVide(d.os_hyp_p_txt)) {
    h +=
      '<div class="l"><b>Hypothèse principale :</b> ' +
      _oEsc([_orCat(d.os_hyp_p_cat), d.os_hyp_p_txt].filter(_orNonVide).join(' — ')) +
      (d.os_hyp_p_proba
        ? ' (probabilité ' + _oEsc(_orVal(d, 'os_hyp_p_proba').toLowerCase()) + ')'
        : '') +
      '</div>';
  }
  const diff = [1, 2, 3]
    .map((k) =>
      [_orCat(d['os_hyp_d' + k + '_cat']), d['os_hyp_d' + k + '_txt']]
        .filter(_orNonVide)
        .join(' — ')
    )
    .filter(Boolean);
  if (diff.length) h += _orSous('Hypothèses différentielles') + _orListe(diff);
  const clas = [
    _orVal(d, 'os_clas_type'),
    _orVal(d, 'os_clas_nature'),
    _orVal(d, 'os_clas_stade'),
  ].filter(Boolean);
  h += _orL('Classification', clas.join(' · ').toLowerCase());
  const dys = [1, 2, 3, 4, 5]
    .filter((k) => d['os_dysf_' + k + '_region'] || d['os_dysf_' + k + '_type'])
    .map((k) => {
      const reg = OSTEO_REGIONS.find((r) => r.id === d['os_dysf_' + k + '_region']);
      const ty = OSTEO_SYNTHESE_DYSF_TYPES.find((t) => t[0] === d['os_dysf_' + k + '_type']);
      const cote = { D: 'droite', G: 'gauche', B: 'bilatérale' }[d['os_dysf_' + k + '_cote']];
      return [reg ? reg.nom : '', ty ? ty[1] : '', cote].filter(Boolean).join(' — ');
    });
  if (dys.length)
    h +=
      _orSous('Dysfonctions somatiques retenues (CIM-10 M99)') +
      _orListe(dys) +
      '<div class="note">Terme de classification, à interpréter avec prudence : il n’a pas de validité diagnostique démontrée.</div>';
  const sin = [
    d.os_sin_sev ? 'sévérité ' + _orVal(d, 'os_sin_sev') : '',
    d.os_sin_irrit ? 'irritabilité ' + _orVal(d, 'os_sin_irrit') : '',
    d.os_sin_nature ? 'nature ' + _orVal(d, 'os_sin_nature') : '',
  ]
    .filter(Boolean)
    .join(' · ');
  h += _orL('Sévérité, irritabilité, nature', sin.toLowerCase());
  h += _orL('Dose de traitement retenue', _orVal(d, 'os_sin_dose'));
  h +=
    _orL('Pronostic — facteurs favorables', d.os_pro_fav) +
    _orL('Pronostic — facteurs défavorables', d.os_pro_defav);
  if (d.os_decision) {
    const dec = _orVal(d, 'os_decision');
    const orient = /orient|urgen/i.test(dec + ' ' + d.os_decision);
    h +=
      (orient ? '<div class="alerte">' : '<div class="info">') +
      '<b>Décision :</b> ' +
      _oEsc(dec) +
      '</div>';
  }
  return h;
}

function _orSecTraitement(d) {
  const nb = _osteoTrNbVisibles(d);
  let h = _orL('Séances prévues', d.os_tr_nb_prevues);
  for (let n = 1; n <= Math.min(nb, OSTEO_TR_MAX); n++) {
    if (!_osteoTrSeanceRenseignee(d, n)) continue;
    const k = (s) => 'os_tr_' + n + '_' + s;
    const regs = OSTEO_REGIONS.filter((r) => d[k('reg_' + r.id)] === true).map((r) => r.nom);
    const techs = OSTEO_TR_TECHNIQUES.filter((t) => d[k('tech_' + t[0])] === true).map((t) => t[1]);
    const signes = [1, 2, 3].map((i) => d[k('signe' + i)]).filter(_orNonVide);
    h +=
      _orSous('Séance ' + n + (d[k('date')] ? ' — ' + _orDate(d[k('date')]) : '')) +
      _orL('Régions traitées', regs.join(', ')) +
      _orL('Techniques', techs.join(', ')) +
      _orL('Dose', _orVal(d, k('dose'))) +
      _orL('Durée', d[k('duree')]) +
      _orL('Positions, notes', d[k('positions')]) +
      _orL(
        'Réévaluation immédiate',
        signes.join(' ; ') +
          (d[k('signe_res')] ? ' → ' + _orVal(d, k('signe_res')).toLowerCase() : '')
      ) +
      _orL('Conseils', d[k('conseils')]) +
      _orL('Effets indésirables', d[k('effets')]) +
      (d[k('surv')] === true
        ? '<div class="l">Surveillance à 24-48 h prévue via le portail.</div>'
        : '');
  }
  const gardes = [];
  if (d.os_tr_avis_medical === true) gardes.push('avis médical enregistré');
  if (d.os_tr_consentement === true) gardes.push('consentement éclairé recueilli');
  OSTEO_TR_CONTRE_INDICATIONS.filter((c) => d['os_tr_ci_' + c[0]] === true).forEach((c) =>
    gardes.push('contre-indication relative : ' + c[1].toLowerCase())
  );
  h += _orL('Garde-fous', gardes.join(' ; '));
  return h;
}

/* ---------- Assemblage ---------- */

// Corps HTML du rapport (document complet pour l'iframe). Pure : tout vient des arguments.
function _osteoRapportHTML(d, p, prat, opts) {
  opts = opts || {};
  d = d || {};
  p = p || {};
  prat = prat || {};
  const secs = [
    _orSection('Consultation et consentement', _orSecConsultation(d)),
    _orSection('Motif et anamnèse', _orSecAnamnese(d)),
    _orSection('Antécédents et contexte', _orSecContexte(d)),
    _orSection('Drapeaux', _orSecDrapeaux(d)),
    _orSection('Observation', _orSecObservation(d, opts.silhouette)),
    _orSection('Examen clinique', _orSecExamen(d)),
    _orSection('Synthèse clinique', _orSecSynthese(d)),
    _orSection('Traitement réalisé', _orSecTraitement(d)),
    _orSection('Notes du praticien', _orSecNotes(d)),
  ].filter(Boolean);
  const age = p.ddn ? Math.floor((Date.now() - new Date(p.ddn)) / 31557600000) : '';
  const dateStr = opts.dateGeneration || new Date().toLocaleDateString('fr-FR');
  const logoCabinet = typeof _pratLogoBlockHTML === 'function' ? _pratLogoBlockHTML(prat) : '';
  const cssCouleurs = typeof _rapportCss === 'function' ? _rapportCss(prat, 'osteo') : '';
  let h = '<style>' + OSTEO_RAPPORT_CSS + cssCouleurs + '</style><div class="rp-page">';
  h +=
    '<div class="header"><span style="display:inline-flex;flex-direction:column;align-items:center;background:#fff;border-radius:8px;padding:10px 16px;gap:6px;">' +
    (opts.logo
      ? '<img src="' + _oEsc(opts.logo) + '" alt="Verticy" style="height:48px;display:block;"/>'
      : '<b style="color:#0E7C86;">Verticy</b>') +
    (opts.wordmark
      ? '<img src="' + _oEsc(opts.wordmark) + '" alt="Verticy" style="height:14px;display:block;"/>'
      : '') +
    (typeof _byScioHtml === 'function' ? _byScioHtml(16) : '') +
    '</span>' +
    logoCabinet +
    '<div class="prat-info"><div class="prat-name">' +
    _oEsc((prat.nom || '') + ' ' + (prat.prenom || '')) +
    (prat.titre ? ' — ' + _oEsc(prat.titre) : '') +
    '</div>' +
    ['cabinet', 'adresse', 'tel', 'email']
      .filter((k) => prat[k])
      .map((k) => '<div>' + _oEsc(prat[k]) + '</div>')
      .join('') +
    '</div></div>';
  h +=
    '<div class="titre-rapport"><h1>Bilan ostéopathique</h1><div class="sub">Généré le ' +
    _oEsc(dateStr) +
    '</div></div>';
  h +=
    '<div class="patient-card"><div class="patient-name">' +
    _oEsc((p.prenom || '') + ' ' + (p.nom || '')) +
    '</div><div class="patient-details">' +
    [
      p.ddn ? 'Né(e) le ' + _orDate(p.ddn) + (age !== '' ? ' (' + age + ' ans)' : '') : '',
      d.os_date_consult ? 'Bilan du ' + _orDate(d.os_date_consult) : '',
      d.os_type_consult ? _orMaj(_orVal(d, 'os_type_consult')) : '',
    ]
      .filter(Boolean)
      .map(_oEsc)
      .join(' · ') +
    '</div></div>';
  secs.forEach((s, i) => {
    h +=
      '<div class="section"><div class="section-title"><div class="section-num">' +
      (i + 1 < 10 ? '0' : '') +
      (i + 1) +
      '</div><div class="section-label">' +
      _oEsc(s.titre) +
      '</div><div class="section-line"></div></div><div class="section-body">' +
      s.corps +
      '</div></div>';
  });
  if (!secs.length)
    h += '<div class="section"><div class="info">Aucune donnée saisie dans ce bilan.</div></div>';
  h +=
    '<div class="footer"><span>Verticy</span><span>Bilan ostéopathique · ' +
    _oEsc((p.prenom || '') + ' ' + (p.nom || '')) +
    ' · ' +
    _oEsc(dateStr) +
    '</span></div></div>';
  return h;
}

// Copie EN MÉMOIRE de l'état courant du formulaire (jamais d'écriture : ni savePatients ni cloud).
function _osteoRapportCapture() {
  const p = typeof currentPatient !== 'undefined' ? currentPatient : null;
  if (!p) return null;
  if (!p.bilanDataOsteo) p.bilanDataOsteo = {};
  const corps = document.getElementById('osteo-corps');
  // Comme le rapport postural : la saisie affichée est reportée dans l'objet en mémoire (l'autosave
  // déjà programmé la persistera) ; aucun savePatients ici. En mode consultation : rien n'est reporté.
  if (
    !globalThis._modeConsultation &&
    corps &&
    corps.dataset.monte === '1' &&
    corps.dataset.charge === '1'
  ) {
    const lu = _osteoLireDOM();
    Object.keys(lu).forEach((k) => {
      p.bilanDataOsteo[k] = lu[k];
    });
    if (typeof _osteoLireProgramme === 'function') _osteoLireProgramme(p.bilanDataOsteo);
  }
  return JSON.parse(JSON.stringify(p.bilanDataOsteo));
}

async function buildRapportOsteo() {
  const p = typeof currentPatient !== 'undefined' ? currentPatient : null;
  if (!p) {
    alert('Sélectionnez un patient');
    return;
  }
  const d = _osteoRapportCapture() || {};
  // Même repli que les autres rapports : cabinet unique → ses coordonnées, même sans praticien rattaché.
  const prat =
    (typeof praticiens !== 'undefined' &&
      (praticiens.find((pr) => pr.id == p.pratId) ||
        (praticiens.length === 1 ? praticiens[0] : null))) ||
    {};
  const logo = (document.getElementById('imgjs-logo-sciopraxi') || {}).src || '';
  let sil = null;
  try {
    sil = await _osteoRapportSilhouette(d, p);
  } catch (_e) {
    sil = null;
  }
  const wordmark = (document.getElementById('imgjs-verticy-wordmark') || {}).src || '';
  const html = _osteoRapportHTML(d, p, prat, { logo: logo, wordmark: wordmark, silhouette: sil });
  nav('pg-rapport-osteo');
  const body = document.getElementById('rapport-osteo-body');
  if (!body) return;
  body.innerHTML = '';
  const iframe = document.createElement('iframe');
  iframe.style.cssText = 'width:100%;height:calc(100vh - 120px);border:none;';
  body.appendChild(iframe);
  const idoc = iframe.contentDocument || iframe.contentWindow.document;
  idoc.open();
  idoc.write(
    '<!DOCTYPE html><html><head><meta charset="UTF-8"></head><body style="margin:0;padding:0;">' +
      html +
      '</body></html>'
  );
  idoc.close();
}

function printRapportOsteo() {
  if (typeof _accessPermetImpression === 'function' && !_accessPermetImpression()) {
    showAccessRestrictedModal('export_pdf');
    return;
  }
  const body = document.getElementById('rapport-osteo-body');
  const iframe = body && body.querySelector('iframe');
  if (!iframe) {
    alert('Rapport non généré. Ouvrez-le depuis le bilan ostéopathique (bouton « Rapport »).');
    return;
  }
  try {
    iframe.contentWindow.focus();
    iframe.contentWindow.print();
  } catch (e) {
    console.error('Print iframe error:', e);
    alert('Erreur lors de l’impression. Réessayez ou utilisez Cmd/Ctrl+P depuis l’aperçu.');
  }
}
