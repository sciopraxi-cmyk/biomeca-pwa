/* global currentPatient, praticiens, nav, _oEsc, _pratLogoBlockHTML, _rapportCss, _accessPermetImpression, showAccessRestrictedModal */
/* global OSTEO_DRAPEAUX_ROUGES, OSTEO_TR_MAX -- js/bilan-osteo*.js */
/* global _osteoDrapeauxRouges, _osteoTrNbVisibles, _osteoTrSeanceRenseignee, _osteoRapportCapture -- js/bilan-osteo*.js */
/* global OSTEO_RAPPORT_CSS, _orDate, _orNonVide, _orVal, _orL, _orListe, _orSous, _orCat, _orSecExamen, _orSecTraitement, _byScioHtml -- js/bilan-osteo-rapport.js */
/* exported _osteoCourrierHTML, _osteoCourrierOuvrir, _osteoCourrierMaj, _osteoCourrierDest, printCourrierOsteo */
// ============================================================================
// Bilan ostéopathique — lot O4b : courrier au médecin (orientation).
// Script classique chargé APRÈS js/bilan-osteo-rapport.js. Lecture seule :
// ouvrir ou imprimer le courrier n'écrit JAMAIS dans le patient ni dans le cloud.
// Exclus par construction : Notes libres, drapeaux jaunes / STarT Back, silhouette
// 3D, exercices, tests de faible preuve [C]. Aucun diagnostic médical n'est posé.
// Données FICTIVES en test.
// ============================================================================

// [id, libellé, précoché]
const OSTEO_COURRIER_BLOCS = [
  ['motif', 'Motif de consultation et plainte', true],
  ['rouges', 'Drapeaux rouges relevés', true],
  ['atcd', 'Antécédents, médicaments, imagerie', true],
  ['exam', 'Examen clinique (tests de faible preuve exclus)', true],
  ['hyp', 'Hypothèse clinique fonctionnelle', true],
  ['trait', 'Traitement réalisé', true],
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
function _osteoCourrierBloc(id, d) {
  if (id === 'motif') return _ocMotif(d);
  if (id === 'rouges') return _ocRouges(d);
  if (id === 'atcd') return _ocAtcd(d);
  if (id === 'exam') return _orSecExamen(d, true);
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
  const blocs = Array.isArray(opts.blocs) ? opts.blocs : OSTEO_COURRIER_BLOCS.map((b) => b[0]);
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

  OSTEO_COURRIER_BLOCS.filter((b) => blocs.indexOf(b[0]) !== -1).forEach((b) => {
    const corps = _osteoCourrierBloc(b[0], d);
    if (!corps) return;
    h +=
      '<div class="section"><div class="section-title"><div class="section-label">' +
      _oEsc(b[1].replace(/ \(.*\)$/, '')) +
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

function _osteoCourrierMaj() {
  const ctx = _osteoCourrierCtx;
  const zone = document.getElementById('courrier-osteo-body');
  if (!ctx || !zone) return;
  const o = _osteoCourrierEtatForm();
  o.logo = ctx.logo;
  o.wordmark = ctx.wordmark;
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
}

function _osteoCourrierOuvrir() {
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
  _osteoCourrierCtx = {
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
    '<div style="font-size:11px;color:#6b7280;margin-top:4px;">Jamais inclus : notes libres, drapeaux jaunes, exercices, silhouette 3D.</div></div>' +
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
