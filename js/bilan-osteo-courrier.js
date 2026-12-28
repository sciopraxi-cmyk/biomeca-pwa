/* global currentPatient, praticiens, nav, _oEsc, _pratLogoBlockHTML, _rapportCss, _accessPermetImpression, showAccessRestrictedModal, savePatients */
/* global OSTEO_DRAPEAUX_ROUGES, OSTEO_TR_MAX -- js/bilan-osteo*.js */
/* global _horsConnexion, _portailAssurerFiche, _portailAvecCompte, _portailPreparerHtml, _portailDeposerFichier, _portailRpc, _portailEmpreinteRapport, _dateFr -- js/biomeca.js */
/* global _osteoDrapeauxRouges, _osteoTrNbVisibles, _osteoTrSeanceRenseignee, _osteoRapportCapture, _osteoRapportSilhouette, _osteoStartBack, OSTEO_DRAPEAUX_JAUNES -- js/bilan-osteo*.js */
/* global OSTEO_RAPPORT_CSS, _orDate, _orNonVide, _orVal, _orL, _orListe, _orSous, _orCat, _orSecExamen, _orSecObservation, _orSecTraitement, _byScioHtml -- js/bilan-osteo-rapport.js */
/* exported _osteoCourrierHTML, _osteoCourrierOuvrir, _osteoCourrierMaj, _osteoCourrierDest, _osteoCourrierPublier, printCourrierOsteo */
// ============================================================================
// Bilan ostéopathique — lot O4b : courrier au médecin (orientation).
// Script classique chargé APRÈS js/bilan-osteo-rapport.js. Lecture seule :
// ouvrir ou imprimer le courrier n'écrit JAMAIS dans le patient ni dans le cloud.
// RIEN n'est exclu par construction (règle de Joël, 28/12) : notes libres, drapeaux jaunes /
// STarT Back, observation + silhouette 3D, tests de faible preuve [C], palpation et mentions de
// fiabilité sont des blocs DÉCOCHÉS par défaut, que le praticien peut cocher. Aucun diagnostic
// médical n'est posé.
// Données FICTIVES en test.
// ============================================================================

// [id, libellé, précoché]
const OSTEO_COURRIER_BLOCS = [
  ['motif', 'Motif de consultation et plainte', true],
  ['rouges', 'Drapeaux rouges relevés', true],
  ['atcd', 'Antécédents, médicaments, imagerie', true],
  ['exam', 'Examen clinique (sans les tests de faible preuve)', true],
  ['hyp', 'Hypothèse clinique fonctionnelle', true],
  ['trait', 'Traitement réalisé', true],
  // Décochés par défaut, cochables à volonté.
  [
    'exam_c',
    'Examen : ajouter tests de faible preuve [C], palpation et mentions [A]/[B]/[C]',
    false,
  ],
  ['jaunes', 'Drapeaux jaunes, orange, bleus, noirs et STarT Back', false],
  ['obs', 'Observation (constantes, morphologie) et silhouette 3D', false],
  ['notes', 'Notes libres du praticien', false],
];

// Destinataires : [id, libellé]. « medecin » = courrier médical ; « autre » = profession à écrire.
const OSTEO_COURRIER_DEST = [
  ['medecin', 'Médecin'],
  ['kine', 'Masseur-kinésithérapeute'],
  ['infirmier', 'Infirmier(ère)'],
  ['sagefemme', 'Sage-femme'],
  ['podologue', 'Pédicure-podologue'],
  ['ergo', 'Ergothérapeute'],
  ['psychomot', 'Psychomotricien(ne)'],
  ['ortho', 'Orthophoniste'],
  ['dieteticien', 'Diététicien(ne)'],
  ['dentiste', 'Chirurgien-dentiste'],
  ['autre', 'Autre professionnel (à préciser)'],
];

// Résout le destinataire : { medecin: bool, prof: libellé de la profession (vide pour un médecin) }.
function _ocDest(opts) {
  const id = (opts && opts.dest) || 'medecin';
  if (id === 'medecin') return { medecin: true, prof: '' };
  if (id === 'autre')
    return { medecin: false, prof: String((opts && opts.profLibre) || '').trim() };
  const f = OSTEO_COURRIER_DEST.find((x) => x[0] === id);
  return f ? { medecin: false, prof: f[1] } : { medecin: true, prof: '' };
}

const OSTEO_COURRIER_URGENCES = [
  ['', 'Pas de délai particulier'],
  ['rapide', 'Avis souhaité dans les prochains jours'],
  ['urgent', 'Avis souhaité sans délai'],
];

function _ocMotif(d) {
  const nprs = [
    ['os_nprs_actuelle', 'actuelle'],
    ['os_nprs_moyenne', 'moyenne 7 jours'],
    ['os_nprs_pire', 'pire'],
  ]
    .filter((x) => _orNonVide(d[x[0]]))
    .map((x) => x[1] + ' ' + d[x[0]] + '/10')
    .join(' · ');
  const debut = [_orVal(d, 'os_debut'), d.os_debut_quand].filter(_orNonVide).join(' — ');
  return (
    _orL('Motif', d.os_motif) +
    _orL('Début', debut) +
    _orL('Mécanisme, circonstances', d.os_mecanisme) +
    _orL('Évolution', _orVal(d, 'os_evolution')) +
    _orL('Localisation', d.os_localisation) +
    _orL('Irradiation', d.os_irradiation) +
    _orL('Douleur (NPRS)', nprs)
  );
}

function _ocRouges(d) {
  const rf = _osteoDrapeauxRouges(d);
  const rouges = OSTEO_DRAPEAUX_ROUGES.filter((f) => rf.ids.indexOf(f.id) !== -1);
  if (!rouges.length) return '';
  return (
    _orListe(rouges.map((f) => f.label + (f.urgent ? ' — à évaluer en priorité' : ''))) +
    '<div class="note">' +
    (rouges.length === 1
      ? 'Un signe isolé a une valeur diagnostique faible.'
      : 'Ce sont les combinaisons de signes, plus qu’un signe isolé, qui orientent.') +
    '</div>'
  );
}

function _ocAtcd(d) {
  return (
    [
      ['os_atcd_trauma', 'Antécédents traumatiques'],
      ['os_atcd_chir', 'Antécédents chirurgicaux'],
      ['os_atcd_medicaux', 'Antécédents médicaux'],
      ['os_atcd_familiaux', 'Antécédents familiaux'],
    ]
      .map((x) => _orL(x[1], d[x[0]]))
      .join('') +
    _orL('Médicaments', d.os_medicaments) +
    _orL('Allergies', d.os_allergies) +
    _orL('Imagerie et biologie connues', d.os_imagerie)
  );
}

// Drapeaux jaunes (+ orange, bleus, noirs) et STarT Back : les drapeaux rouges ont leur bloc.
function _ocJaunes(d) {
  const jaunes = OSTEO_DRAPEAUX_JAUNES.filter((j) => d['os_yf_' + j[0]] === true).map((j) => j[1]);
  const sb = _osteoStartBack(d);
  let h = '';
  if (jaunes.length) h += _orSous('Drapeaux jaunes') + _orListe(jaunes);
  h +=
    _orL('Précisions (drapeaux jaunes)', d.os_yf_prec) +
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

// Notes libres : le texte est repris même si la case « inclure dans le rapport » est décochée
// (le praticien choisit ici, bloc par bloc).
function _ocNotes(d) {
  const t = String(d.os_notes_libres || '').trim();
  return t ? '<div class="l" style="white-space:pre-wrap;">' + _oEsc(t) + '</div>' : '';
}

function _ocHyp(d) {
  let h = '';
  if (_orNonVide(d.os_hyp_p_cat) || _orNonVide(d.os_hyp_p_txt)) {
    h += _orL(
      'Hypothèse principale (fonctionnelle)',
      [_orCat(d.os_hyp_p_cat), d.os_hyp_p_txt].filter(_orNonVide).join(' — ')
    );
  }
  const diff = [1, 2, 3]
    .map((k) =>
      [_orCat(d['os_hyp_d' + k + '_cat']), d['os_hyp_d' + k + '_txt']]
        .filter(_orNonVide)
        .join(' — ')
    )
    .filter(Boolean);
  if (diff.length) h += _orSous('Hypothèses différentielles') + _orListe(diff);
  return h;
}

function _ocTrait(d) {
  const nb = Math.min(_osteoTrNbVisibles(d), OSTEO_TR_MAX);
  let fait = false;
  for (let n = 1; n <= nb; n++) if (_osteoTrSeanceRenseignee(d, n)) fait = true;
  return fait
    ? _orSecTraitement(d)
    : '<div class="l">Aucune séance de traitement renseignée à ce jour.</div>';
}

// Contenu (HTML) de chaque bloc du courrier ; '' = bloc vide (omis).
function _osteoCourrierBloc(id, d, opts) {
  if (id === 'motif') return _ocMotif(d);
  if (id === 'rouges') return _ocRouges(d);
  if (id === 'atcd') return _ocAtcd(d);
  if (id === 'exam') return _orSecExamen(d, !(opts && opts.complet));
  if (id === 'exam_c') return _orSecExamen(d, false);
  if (id === 'jaunes') return _ocJaunes(d);
  if (id === 'obs') return _orSecObservation(d, (opts && opts.silhouette) || null);
  if (id === 'notes') return _ocNotes(d);
  if (id === 'hyp') return _ocHyp(d);
  if (id === 'trait') return _ocTrait(d);
  return '';
}

// Courrier complet (HTML pur) : tout vient des arguments. opts : { blocs:[ids], medecin,
// urgence ('' | 'rapide' | 'urgent'), motifLibre, dateGeneration, logo, wordmark }.
function _osteoCourrierHTML(d, p, prat, opts) {
  opts = opts || {};
  d = d || {};
  p = p || {};
  prat = prat || {};
  const blocs = Array.isArray(opts.blocs)
    ? opts.blocs
    : OSTEO_COURRIER_BLOCS.filter((b) => b[2]).map((b) => b[0]);
  const dateStr = opts.dateGeneration || new Date().toLocaleDateString('fr-FR');
  const nomPat = ((p.prenom || '') + ' ' + (p.nom || '')).trim();
  const dest = _ocDest(opts);
  const medecin = String(opts.medecin || '').trim();
  const logoCabinet = typeof _pratLogoBlockHTML === 'function' ? _pratLogoBlockHTML(prat) : '';
  const cssCouleurs = typeof _rapportCss === 'function' ? _rapportCss(prat, 'osteo') : '';
  const urg = OSTEO_COURRIER_URGENCES.find((u) => u[0] === (opts.urgence || ''));
  const dec =
    d.os_decision === 'urgence' ? 'urgence' : d.os_decision === 'orienter' ? 'orienter' : '';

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
    '<div class="titre-rapport"><h1>' +
    (dest.medecin ? 'Courrier au médecin' : 'Courrier à un confrère') +
    '</h1><div class="sub">Le ' +
    _oEsc(dateStr) +
    '</div></div>';
  h +=
    '<div class="section"><div class="l"><b>À l’attention ' +
    (dest.medecin ? 'du Dr ' : '') +
    (medecin ? _oEsc(medecin) : '………………………') +
    (!dest.medecin && dest.prof ? ', ' + _oEsc(dest.prof.toLowerCase()) : '') +
    '</b></div>' +
    '<div class="l"><b>Objet :</b> orientation de ' +
    _oEsc(nomPat || '………') +
    (p.ddn ? ', né(e) le ' + _oEsc(_orDate(p.ddn)) : '') +
    '</div></div>';

  h += '<div class="section"><div class="l">Cher Confrère, chère Consœur,</div>';
  h +=
    '<div class="l" style="margin-top:6px;">Je vous adresse ' +
    _oEsc(nomPat || 'ce patient') +
    ', reçu(e) en consultation d’ostéopathie' +
    (d.os_date_consult ? ' le ' + _oEsc(_orDate(d.os_date_consult)) : '') +
    '.' +
    (dec === 'orienter' || dec === 'urgence'
      ? ' À l’issue de mon bilan, j’estime qu’un ' +
        (dest.medecin ? 'avis médical est nécessaire' : 'avis spécialisé est utile') +
        '.'
      : '') +
    '</div>';
  if (_orNonVide(opts.motifLibre) && String(opts.motifLibre).trim())
    h +=
      '<div class="l" style="margin-top:6px;white-space:pre-wrap;"><b>Motif de ma demande :</b> ' +
      _oEsc(String(opts.motifLibre).trim()) +
      '</div>';
  if (urg && urg[0]) h += '<div class="alerte"><b>' + _oEsc(urg[1]) + '.</b></div>';
  h +=
    '<div class="note">Mon bilan porte sur des troubles fonctionnels ; il ne constitue pas un diagnostic médical.</div></div>';

  // « exam_c » complète l'examen : s'il est coché avec « exam », un seul bloc d'examen complet.
  const examComplet = blocs.indexOf('exam_c') !== -1;
  OSTEO_COURRIER_BLOCS.filter((b) => blocs.indexOf(b[0]) !== -1).forEach((b) => {
    if (b[0] === 'exam_c' && blocs.indexOf('exam') !== -1) return;
    const corps = _osteoCourrierBloc(b[0], d, {
      complet: examComplet,
      silhouette: opts.silhouette,
    });
    if (!corps) return;
    const titre = b[0] === 'exam_c' ? 'Examen clinique' : b[1];
    h +=
      '<div class="section"><div class="section-title"><div class="section-label">' +
      _oEsc(titre.replace(/ \(.*\)$/, '')) +
      '</div><div class="section-line"></div></div><div class="section-body">' +
      corps +
      '</div></div>';
  });

  h +=
    '<div class="section"><div class="l">Je vous remercie de bien vouloir ' +
    (dest.medecin ? 'examiner' : 'prendre en charge ou évaluer') +
    ' ce patient et de me tenir informé de votre avis. Je reste à votre disposition pour tout complément.</div>' +
    '<div class="l" style="margin-top:8px;">Confraternellement,</div>' +
    '<div class="l" style="margin-top:28px;"><b>' +
    _oEsc(((prat.prenom || '') + ' ' + (prat.nom || '')).trim()) +
    '</b>' +
    (prat.titre ? ' — ' + _oEsc(prat.titre) : '') +
    '</div></div>';
  h +=
    '<div class="footer"><span>Verticy</span><span>Courrier · ' +
    _oEsc(nomPat) +
    ' · ' +
    _oEsc(dateStr) +
    '</span></div></div>';
  return h;
}

/* ---------- Écran (cases à cocher + aperçu modifiable) ---------- */

let _osteoCourrierCtx = null;

function _osteoCourrierEtatForm() {
  const blocs = OSTEO_COURRIER_BLOCS.filter((b) => {
    const c = document.getElementById('oc-bloc-' + b[0]);
    return c && c.checked;
  }).map((b) => b[0]);
  const val = (id) => (document.getElementById(id) || {}).value || '';
  const urg = document.querySelector('input[name="oc-urgence"]:checked');
  return {
    blocs: blocs,
    medecin: val('oc-medecin'),
    dest: val('oc-dest') || 'medecin',
    profLibre: val('oc-prof-libre'),
    motifLibre: val('oc-motif'),
    urgence: urg ? urg.value : '',
  };
}

// Changement de destinataire : champ « profession » visible pour « Autre » ; le médecin traitant
// de la fiche ne préremplit le nom que pour un médecin (jamais écrasé s'il a été modifié).
function _osteoCourrierDest() {
  const ctx = _osteoCourrierCtx;
  const dest = (document.getElementById('oc-dest') || {}).value || 'medecin';
  const lib = document.getElementById('oc-prof-libre');
  if (lib) lib.style.display = dest === 'autre' ? '' : 'none';
  const nom = document.getElementById('oc-medecin');
  if (nom && ctx) {
    if (dest !== 'medecin' && nom.value === ctx.medecinFiche) nom.value = '';
    else if (dest === 'medecin' && !nom.value) nom.value = ctx.medecinFiche;
  }
  _osteoCourrierMaj();
}

// Titre du document publié : « Courrier au médecin du … » / « Courrier à [profession] du … ».
function _osteoCourrierTitreDoc(opts, jourIso) {
  const dest = _ocDest(opts);
  const qui = dest.medecin
    ? 'au médecin'
    : 'à ' + (dest.prof ? dest.prof.toLowerCase() : 'un confrère');
  return 'Courrier ' + qui + ' du ' + _dateFr(jourIso);
}

// Empreinte du courrier : la date du jour (« Le … ») est ignorée pour ne pas signaler une
// mise à jour qui n'en est pas une.
function _osteoCourrierEmpreinte(html) {
  return _portailEmpreinteRapport(
    String(html || '').replace(/<div class="sub">Le [^<]*<\/div>/, '')
  );
}

function _osteoCourrierMajEtatPublie() {
  const el = document.getElementById('oc-etat-publie');
  const p = typeof currentPatient !== 'undefined' ? currentPatient : null;
  if (!el) return;
  const pub = p && p.rapportsPublies && p.rapportsPublies.courrier_osteo;
  if (!pub) {
    el.textContent = '';
    return;
  }
  const iframe = document.querySelector('#courrier-osteo-body iframe');
  const doc = iframe && iframe.contentDocument;
  const aJour =
    doc && doc.documentElement
      ? _osteoCourrierEmpreinte('<!doctype html>' + doc.documentElement.outerHTML) === pub.emp
      : true;
  el.textContent = aJour
    ? 'Publié le ' + _dateFr(pub.date) + ' ✓ à jour'
    : 'Publié le ' + _dateFr(pub.date) + ' · mis à jour depuis';
  el.style.fontWeight = aJour ? '400' : '700';
}

// Publication dans « Mes documents » du patient : seule action qui écrit, et uniquement après
// confirmation. Publie exactement l'aperçu affiché (blocs cochés, corrections à la main).
async function _osteoCourrierPublier() {
  const p = typeof currentPatient !== 'undefined' ? currentPatient : null;
  if (!p) {
    alert('Aucun patient sélectionné.');
    return;
  }
  if (globalThis._modeConsultation) {
    showAccessRestrictedModal('create_portail');
    return;
  }
  if (typeof _horsConnexion === 'function' && _horsConnexion()) {
    alert('Cette fonction demande une connexion internet.');
    return;
  }
  const iframe = document.querySelector('#courrier-osteo-body iframe');
  const doc = iframe && iframe.contentDocument;
  if (!doc || !doc.documentElement || !doc.body || !doc.body.innerHTML.trim()) {
    alert('Courrier non généré. Ouvrez-le depuis le bilan ostéopathique.');
    return;
  }
  if (!p._cloudId) {
    const r0 = await _portailAssurerFiche(p);
    if (!r0.ok) {
      alert(r0.message);
      return;
    }
  }
  if (!(await _portailAvecCompte(p))) {
    alert(
      "Ce patient n'a pas encore d'accès au portail.\n\nCréez-le avec le bouton 🔑 de sa fiche, puis publiez à nouveau le courrier."
    );
    return;
  }
  if (
    !confirm(
      "Publier ce courrier dans l'espace de " +
        (p.prenom || 'ce patient') +
        ' ?\n\nLe patient pourra le lire tel qu’il est affiché : les blocs cochés (drapeaux rouges, hypothèses, antécédents, examen) lui seront visibles, sans explication de votre part. Décochez ce que vous ne souhaitez pas lui montrer avant de publier.\n\nVous pourrez retirer l’accès ensuite.'
    )
  )
    return;
  try {
    const brut = '<!doctype html>' + doc.documentElement.outerHTML;
    const html = await _portailPreparerHtml(brut, '');
    const chemin = await _portailDeposerFichier(p, html);
    const jour = new Date().toISOString().slice(0, 10);
    const id = await _portailRpc('documents_partager_rapport', {
      p_patient: p._cloudId,
      p_source_ref: crypto.randomUUID(),
      p_titre: _osteoCourrierTitreDoc(_osteoCourrierEtatForm(), jour),
      p_date: jour,
      p_chemin: chemin,
    });
    if (!id) {
      alert("Publication impossible : le patient n'a pas d'accès au portail.");
      return;
    }
    try {
      p.rapportsPublies = p.rapportsPublies || {};
      p.rapportsPublies.courrier_osteo = { date: jour, emp: _osteoCourrierEmpreinte(brut) };
      if (typeof savePatients === 'function') savePatients();
      _osteoCourrierMajEtatPublie();
    } catch (_e) {
      /* jamais bloquant */
    }
    alert(
      '✅ Courrier publié : ' + (p.prenom || 'le patient') + ' le trouvera dans « Mes documents ».'
    );
  } catch (e) {
    console.warn('[courrier ostéo] publication :', e && e.message);
    alert(
      'Publication impossible pour le moment (' +
        (e && e.message ? e.message : 'erreur') +
        "). Rien n'a été partagé. Réessayez."
    );
  }
}

function _osteoCourrierMaj() {
  const ctx = _osteoCourrierCtx;
  const zone = document.getElementById('courrier-osteo-body');
  if (!ctx || !zone) return;
  const o = _osteoCourrierEtatForm();
  o.logo = ctx.logo;
  o.wordmark = ctx.wordmark;
  o.silhouette = ctx.silhouette;
  const html = _osteoCourrierHTML(ctx.d, ctx.p, ctx.prat, o);
  zone.innerHTML = '';
  const iframe = document.createElement('iframe');
  iframe.style.cssText =
    'width:100%;height:calc(100vh - 260px);min-height:420px;border:1px solid #e5e7eb;';
  zone.appendChild(iframe);
  const idoc = iframe.contentDocument || iframe.contentWindow.document;
  idoc.open();
  idoc.write(
    '<!DOCTYPE html><html><head><meta charset="UTF-8"></head><body style="margin:0;padding:0;">' +
      html +
      '</body></html>'
  );
  idoc.close();
  // Aperçu modifiable à la main avant impression (rien n'est enregistré).
  idoc.designMode = 'on';
  _osteoCourrierMajEtatPublie();
}

async function _osteoCourrierOuvrir() {
  const p = typeof currentPatient !== 'undefined' ? currentPatient : null;
  if (!p) {
    alert('Sélectionnez un patient');
    return;
  }
  const d = _osteoRapportCapture() || {};
  const prat =
    (typeof praticiens !== 'undefined' &&
      (praticiens.find((pr) => pr.id == p.pratId) ||
        (praticiens.length === 1 ? praticiens[0] : null))) ||
    {};
  let silhouette = null;
  try {
    silhouette = await _osteoRapportSilhouette(d, p);
  } catch (_e) {
    silhouette = null;
  }
  _osteoCourrierCtx = {
    silhouette: silhouette,
    d: d,
    p: p,
    prat: prat,
    logo: (document.getElementById('imgjs-logo-sciopraxi') || {}).src || '',
    wordmark: (document.getElementById('imgjs-verticy-wordmark') || {}).src || '',
  };
  nav('pg-courrier-osteo');
  const form = document.getElementById('courrier-osteo-form');
  if (!form) return;
  const medecin = d.os_medecin || p.medecinTraitant || '';
  _osteoCourrierCtx.medecinFiche = medecin;
  form.innerHTML =
    '<div style="display:flex;flex-wrap:wrap;gap:18px;align-items:flex-start;">' +
    '<div style="flex:1;min-width:240px;"><div style="font-weight:700;margin-bottom:4px;">Blocs à inclure</div>' +
    OSTEO_COURRIER_BLOCS.map(
      (b) =>
        '<label style="display:block;font-size:13px;margin:2px 0;"><input type="checkbox" id="oc-bloc-' +
        b[0] +
        '"' +
        (b[2] ? ' checked' : '') +
        ' onchange="_osteoCourrierMaj()"> ' +
        _oEsc(b[1]) +
        '</label>'
    ).join('') +
    '<div style="font-size:11px;color:#6b7280;margin-top:4px;">Rien n’est exclu : les blocs sensibles sont décochés, cochez-les si vous le souhaitez.</div></div>' +
    '<div style="flex:1;min-width:240px;"><label style="font-weight:700;font-size:13px;">Destinataire</label>' +
    '<select id="oc-dest" class="inp" style="width:100%;margin:3px 0 4px;" onchange="_osteoCourrierDest()">' +
    OSTEO_COURRIER_DEST.map(
      (x) => '<option value="' + x[0] + '">' + _oEsc(x[1]) + '</option>'
    ).join('') +
    '</select>' +
    '<input id="oc-prof-libre" class="inp" style="width:100%;margin:0 0 4px;display:none;" placeholder="Profession (ex. : podo-posturologue)" oninput="_osteoCourrierMaj()">' +
    '<input id="oc-medecin" class="inp" style="width:100%;margin:3px 0 8px;" value="' +
    _oEsc(medecin) +
    '" placeholder="Nom du destinataire" oninput="_osteoCourrierMaj()">' +
    '<label style="font-weight:700;font-size:13px;">Motif de ma demande (facultatif)</label>' +
    '<textarea id="oc-motif" class="inp" rows="3" style="width:100%;margin:3px 0 8px;" oninput="_osteoCourrierMaj()"></textarea>' +
    OSTEO_COURRIER_URGENCES.map(
      (u, i) =>
        '<label style="display:block;font-size:13px;"><input type="radio" name="oc-urgence" value="' +
        u[0] +
        '"' +
        (i === 0 ? ' checked' : '') +
        ' onchange="_osteoCourrierMaj()"> ' +
        _oEsc(u[1]) +
        '</label>'
    ).join('') +
    '</div></div>' +
    '<div style="font-size:12px;color:#92400e;margin:8px 0;">Vous pouvez corriger le texte directement dans l’aperçu. Modifier une case ou un champ ci-dessus refait l’aperçu et efface vos corrections à la main. Rien n’est enregistré ni envoyé.</div>';
  _osteoCourrierMaj();
}

function printCourrierOsteo() {
  if (typeof _accessPermetImpression === 'function' && !_accessPermetImpression()) {
    showAccessRestrictedModal('export_pdf');
    return;
  }
  const body = document.getElementById('courrier-osteo-body');
  const iframe = body && body.querySelector('iframe');
  if (!iframe) {
    alert('Courrier non généré. Ouvrez-le depuis le bilan ostéopathique.');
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
