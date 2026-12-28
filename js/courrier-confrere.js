/* global currentPatient, praticiens, nav, _accessPermetImpression, showAccessRestrictedModal, _portailHtmlRapportBrut, showPedicurieSection, showPodopediatrieSection, _pedLireNotes, _podoLireNotes */
/* global _ccMajEtatPublie -- js/publier-patient.js */
/* global OSTEO_COURRIER_DEST, OSTEO_COURRIER_URGENCES, _ocDest -- js/bilan-osteo-courrier.js */
/* exported _ccOuvrir, _ccMaj, _ccDest, printCourrierConfrere, _ccLettreHTML, _ccDecouper, _ccCaseParDefaut, _ccRetour, _ccCtx */
// ============================================================================
// Courrier à un confrère — bilans NON ostéo (lot O4d, démarré par le bilan SPORT).
// Principe : le courrier reprend le rapport déjà affiché ; chaque SECTION du rapport devient une
// case à cocher. RIEN n'est exclu par construction : ce qui est sensible (photos, notes libres du
// praticien…) est simplement DÉCOCHÉ par défaut, le praticien peut le cocher.
// Lecture seule : ouvrir ou imprimer le courrier n'écrit JAMAIS dans le patient ni dans le cloud.
// Données FICTIVES en test.
// ============================================================================

// Un module par bilan. `rapport` : id de la page du rapport (bouton « retour ») ; `cssId` : id
// porté par le conteneur du rapport (les règles CSS du rapport sont préfixées par cet id).
const CC_MODULES = {
  sport: {
    libelle: 'Bilan podologique du sportif',
    consult: 'en consultation de podologie du sport',
    nature: 'podologique fonctionnel',
    mode: 'titres',
    cssApp: true,
    cssId: 'rpt-body',
    encre: 'var(--sport-btn)',
    retour: () => nav('pg-rapport'),
    bouton: '#pg-rapport button[onclick="envoyerRapportMail()"]',
    // Notes libres du praticien : reprises même si « Inclure dans le rapport » est décochée.
    notes: (p) => String((p && p.bilanData && p.bilanData.notes_libres) || '').trim(),
  },
  posturo: {
    libelle: 'Bilan postural',
    consult: 'en consultation de posturologie',
    nature: 'postural fonctionnel',
    mode: 'sections',
    encre: 'var(--posturo-encre)',
    retour: () => nav('pg-rapport-posturo'),
    bouton: '#pg-rapport-posturo button[onclick="envoyerRapportMail()"]',
    notes: (p) => String((p && p.bilanDataPosturo && p.bilanDataPosturo.notesLibres) || '').trim(),
  },
  pedicurie: {
    libelle: 'Bilan de pédicurie',
    consult: 'en consultation de pédicurie-podologie',
    nature: 'podologique fonctionnel',
    mode: 'enveloppes',
    encre: 'var(--pedicurie-encre)',
    retour: () => {
      nav('pg-pedicurie');
      if (typeof showPedicurieSection === 'function') showPedicurieSection(11);
    },
    bouton: '#pdsec-11 button[onclick="envoyerRapportMail()"]',
    notes: () =>
      typeof _pedLireNotes === 'function'
        ? String(_pedLireNotes().ped_notes_libres || '').trim()
        : '',
  },
  podopediatrie: {
    libelle: 'Bilan de podopédiatrie',
    consult: 'en consultation de podopédiatrie',
    nature: 'podologique fonctionnel',
    mode: 'enveloppes',
    encre: 'var(--podo-encre)',
    retour: () => {
      nav('pg-podopediatrie');
      if (typeof showPodopediatrieSection === 'function') showPodopediatrieSection(12);
    },
    bouton: '#pdpsec-12 button[onclick="envoyerRapportMail()"]',
    notes: () =>
      typeof _podoLireNotes === 'function'
        ? String(_podoLireNotes().podo_notes_libres || '').trim()
        : '',
  },
};

// Sections décochées par défaut : photos / images seules et notes libres du praticien.
function _ccCaseParDefaut(titre, html) {
  const t = String(titre || '').toLowerCase();
  const h = String(html || '');
  if (/notes? du praticien|notes? libres?/.test(t)) return false;
  if (h.indexOf('data-notes-praticien') !== -1) return false;
  // section faite surtout d'images (peu de texte) : décochée ; un test chiffré avec ses photos reste coché
  if (
    /<img[\s>]/i.test(h) &&
    h
      .replace(/<[^>]*>/g, '')
      .replace(/\s+/g, ' ')
      .trim().length < 60
  )
    return false;
  if (/photo|silhouette|mannequin|annot/.test(t)) return false;
  return true;
}

// Découpe le rapport (Document) en sections. Une section = un titre (`.rp-section-title` ou titre
// en majuscules souligné, comme le rapport sport) + les éléments qui le suivent jusqu'au titre
// suivant. Ce qui précède le premier titre (en-tête, fiche patient) n'est pas une section.
// Retourne { styles:[texte CSS], entete:'<div class="rp-hdr">…', blocs:[{id,titre,html,defaut}] }.
function _ccDecouper(doc, mode) {
  if (mode === 'sections') return _ccDecouperSections(doc);
  if (mode === 'enveloppes') return _ccDecouperEnveloppes(doc);
  const SEL_TITRE =
    '.rp-section-title, div[style*="text-transform:uppercase"][style*="border-bottom"]';
  const estTitre = (el) => el.nodeType === 1 && el.matches && el.matches(SEL_TITRE);
  const contientTitre = (el) =>
    el.nodeType === 1 && (estTitre(el) || (el.querySelector && el.querySelector(SEL_TITRE)));
  const styles = Array.from(doc.querySelectorAll('style')).map((s) => s.textContent || '');
  const hdr = doc.querySelector('.rp-hdr, .header');
  const blocs = [];
  doc.querySelectorAll(SEL_TITRE).forEach((titre) => {
    // un titre qui en contient d'autres (ou englobe une section entière) n'est pas une section
    if (titre.querySelector && titre.querySelector(SEL_TITRE)) return;
    const morceaux = [titre.outerHTML];
    const els = [titre];
    let n = titre.nextSibling;
    while (n && !contientTitre(n)) {
      if (n.nodeType === 1) {
        morceaux.push(n.outerHTML);
        els.push(n);
      } else if (n.nodeType === 3 && n.textContent.trim()) morceaux.push(_ccEsc(n.textContent));
      n = n.nextSibling;
    }
    const html = morceaux.join('');
    const libelle = (titre.textContent || '').replace(/\s+/g, ' ').trim();
    // titre sans contenu (le gros titre du bilan clinique, par exemple) : rien à transmettre
    const contenu = morceaux.slice(1).join('');
    if (!contenu.replace(/<[^>]*>/g, '').trim() && !/<(img|svg|canvas|table)[\s>]/i.test(contenu))
      return;
    // notes du praticien : le marqueur est posé sur la section englobante, pas sur le titre
    const marque = titre.closest ? titre.closest('[data-notes-praticien]') : null;
    const corps = marque ? marque.outerHTML : html;
    if (marque && blocs.some((b) => b.html === corps)) return;
    blocs.push({
      id: 's' + blocs.length,
      titre: libelle || 'Section ' + (blocs.length + 1),
      html: corps,
      els: marque ? [marque] : els,
      defaut: _ccCaseParDefaut(libelle, corps),
    });
  });
  return { styles: styles, entete: hdr ? hdr.outerHTML : '', blocs: blocs };
}

// Règles .rp-* de la feuille de style de l'application (grille des côtés D/G, jauges, photos…) :
// l'aperçu du courrier est un document à part (iframe) qui ne les hérite pas, sans elles les
// photos des tests s'empilent et débordent. Lecture seule du CSS déjà chargé.
function _ccCssApp() {
  let css = '';
  try {
    Array.from(document.styleSheets).forEach(function (f) {
      try {
        Array.from(f.cssRules).forEach(function (r) {
          const t = r.cssText || '';
          if (t.indexOf('.rp-') !== -1 && t.indexOf('#rpt-print') === -1) css += t + '\n';
        });
      } catch (_e) {
        /* feuille externe illisible */
      }
    });
  } catch (_e) {
    /* ignoré */
  }
  return css;
}

const _CC_SEL_TITRE =
  '.rp-section-title, div[style*="text-transform:uppercase"][style*="border-bottom"]';

function _ccTexte(html) {
  return String(html || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function _ccBase(doc) {
  const hdr = doc.querySelector('.rp-hdr, .header');
  return {
    styles: Array.from(doc.querySelectorAll('style')).map((s) => s.textContent || ''),
    entete: hdr ? hdr.outerHTML : '',
    blocs: [],
  };
}

function _ccAjouter(res, titre, html, els) {
  res.blocs.push({
    id: 's' + res.blocs.length,
    titre: titre || 'Section ' + (res.blocs.length + 1),
    html: html,
    els: els || [],
    defaut: _ccCaseParDefaut(titre, html),
  });
}

// Rapport posturo : chaque `.section` (titre `.section-label` + `.section-body`) est une section.
function _ccDecouperSections(doc) {
  const res = _ccBase(doc);
  doc.querySelectorAll('.section').forEach((sec) => {
    const corps = sec.querySelector('.section-body');
    const html = sec.outerHTML;
    if (
      !corps ||
      (!_ccTexte(corps.innerHTML) && !/<(img|svg|canvas|table)[\s>]/i.test(corps.innerHTML))
    )
      return;
    const lib = sec.querySelector('.section-label');
    _ccAjouter(res, (lib ? lib.textContent : '').replace(/\s+/g, ' ').trim(), html, [sec]);
  });
  return res;
}

// Rapports pédicurie / podopédiatrie : chaque titre est dans une enveloppe propre (`<div><div
// titre/>…</div>`) ; les blocs insérés entre deux enveloppes (galeries de photos…) suivent l'enveloppe
// qui les précède.
function _ccDecouperEnveloppes(doc) {
  const res = _ccBase(doc);
  const titres = Array.from(doc.querySelectorAll(_CC_SEL_TITRE)).filter(
    (t) => !t.querySelector(_CC_SEL_TITRE)
  );
  const unites = [];
  titres.forEach((t) => {
    const par = t.parentElement;
    const u = par && par !== doc.body && par.querySelectorAll(_CC_SEL_TITRE).length === 1 ? par : t;
    if (unites.indexOf(u) === -1) unites.push(u);
  });
  unites.forEach((u) => {
    const titre = u.querySelector(_CC_SEL_TITRE) || u;
    let html = u.outerHTML;
    const els = [u];
    if (u === titre) {
      // titre sans enveloppe : on prend les éléments qui le suivent jusqu'au titre suivant
      const morceaux = [html];
      let n = u.nextElementSibling;
      while (n && unites.indexOf(n) === -1 && !n.querySelector(_CC_SEL_TITRE)) {
        morceaux.push(n.outerHTML);
        els.push(n);
        n = n.nextElementSibling;
      }
      html = morceaux.join('');
    } else {
      // blocs sans titre qui suivent l'enveloppe (dans le même parent)
      let n = u.nextElementSibling;
      while (n && unites.indexOf(n) === -1 && !n.querySelector(_CC_SEL_TITRE)) {
        html += n.outerHTML;
        els.push(n);
        n = n.nextElementSibling;
      }
    }
    const contenu = html.replace(titre.outerHTML, '');
    if (!_ccTexte(contenu) && !/<(img|svg|canvas|table)[\s>]/i.test(contenu)) return;
    _ccAjouter(res, (titre.textContent || '').replace(/\s+/g, ' ').trim(), html, els);
  });
  return res;
}

function _ccEsc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// Courrier complet (HTML pur). cfg = CC_MODULES[x] ; src = résultat de _ccDecouper ;
// opts : { ids:[blocs cochés], dest, profLibre, medecin, urgence, motifLibre, dateGeneration }.
function _ccLettreHTML(cfg, p, prat, src, opts) {
  opts = opts || {};
  p = p || {};
  prat = prat || {};
  src = src || { styles: [], entete: '', blocs: [] };
  const ids = Array.isArray(opts.ids)
    ? opts.ids
    : src.blocs.filter((b) => b.defaut).map((b) => b.id);
  const dateStr = opts.dateGeneration || new Date().toLocaleDateString('fr-FR');
  const nomPat = ((p.prenom || '') + ' ' + (p.nom || '')).trim();
  const dest = _ccDestinataire(opts);
  const medecin = String(opts.medecin || '').trim();
  const urg = OSTEO_COURRIER_URGENCES.find((u) => u[0] === (opts.urgence || ''));
  const identite = ['cabinet', 'adresse', 'tel', 'email']
    .filter((k) => prat[k])
    .map((k) => '<div>' + _ccEsc(prat[k]) + '</div>')
    .join('');
  const entete =
    src.entete ||
    '<div style="margin-bottom:10px;"><b>' +
      _ccEsc(((prat.nom || '') + ' ' + (prat.prenom || '')).trim()) +
      (prat.titre ? ' — ' + _ccEsc(prat.titre) : '') +
      '</b>' +
      identite +
      '</div>';

  let h =
    '<div' +
    (cfg.cssId ? ' id="' + _ccEsc(cfg.cssId) + '"' : '') +
    '><style>' +
    (opts.cssApp || '') +
    '\n' +
    src.styles.join('\n') +
    '</style>';
  h +=
    '<div style="background:#fff;color:#111;font-family:\'DM Sans\',sans-serif;font-size:12px;padding:20px 28px;line-height:1.5;">';
  h += entete;
  h +=
    '<div class="titre-rapport"><h1>' +
    (dest.medecin ? 'Courrier au médecin' : 'Courrier à un confrère') +
    '</h1><div class="sub">Le ' +
    _ccEsc(dateStr) +
    '</div></div>';
  h +=
    '<div style="margin:10px 0;"><div><b>À l’attention ' +
    (dest.medecin ? 'du Dr ' : '') +
    (medecin ? _ccEsc(medecin) : '………………………') +
    (!dest.medecin && dest.prof ? ', ' + _ccEsc(dest.prof.toLowerCase()) : '') +
    '</b></div><div><b>Objet :</b> ' +
    _ccEsc(cfg.libelle.toLowerCase()) +
    ' de ' +
    _ccEsc(nomPat || '………') +
    '</div></div>';
  h += '<div style="margin:10px 0;"><div>Cher Confrère, chère Consœur,</div>';
  h +=
    '<div style="margin-top:6px;">Je vous adresse ' +
    _ccEsc(nomPat || 'ce patient') +
    ', reçu(e) ' +
    _ccEsc(cfg.consult) +
    (p.date ? ' le ' + _ccEsc(p.date) : '') +
    '.</div>';
  const motif = String(opts.motifLibre || '').trim();
  if (motif)
    h +=
      '<div style="margin-top:6px;white-space:pre-wrap;"><b>Motif de ma demande :</b> ' +
      _ccEsc(motif) +
      '</div>';
  if (urg && urg[0]) h += '<div style="margin-top:6px;"><b>' + _ccEsc(urg[1]) + '.</b></div>';
  h +=
    '<div style="margin-top:6px;font-size:11px;color:#555;">Mon bilan est un bilan ' +
    _ccEsc(cfg.nature || 'fonctionnel') +
    ' ; il ne constitue pas un diagnostic médical.</div></div>';

  // `.rp-body` : la numérotation des titres (compteur CSS) repart de 01 et suit les sections gardées.
  // `.section-num` (posturo) est écrit en dur dans le rapport : renuméroté ici dans l'ordre.
  const retenus = src.blocs.filter((b) => ids.indexOf(b.id) !== -1);
  h += '<div class="rp-body">';
  retenus.forEach((b, k) => {
    const corps =
      cfg.mode === 'sections'
        ? b.html.replace(/(class="section-num">)[^<]*/, '$1' + (k + 1))
        : b.html;
    h +=
      (cfg.mode === 'titres'
        ? '<div class="rp-section" style="margin:12px 0;">'
        : '<div style="margin:12px 0;">') +
      corps +
      '</div>';
  });
  h += '</div>';

  h +=
    '<div style="margin:16px 0;"><div>Je vous remercie de bien vouloir ' +
    (dest.medecin ? 'examiner' : 'prendre en charge ou évaluer') +
    ' ce patient et de me tenir informé de votre avis. Je reste à votre disposition pour tout complément.</div>' +
    '<div style="margin-top:8px;">Confraternellement,</div>' +
    '<div style="margin-top:28px;"><b>' +
    _ccEsc(((prat.prenom || '') + ' ' + (prat.nom || '')).trim()) +
    '</b>' +
    (prat.titre ? ' — ' + _ccEsc(prat.titre) : '') +
    '</div></div></div></div>';
  return h;
}

// Destinataire : même liste que le courrier ostéo (médecin / professions / autre libre).
function _ccDestinataire(opts) {
  if (typeof _ocDest === 'function') return _ocDest(opts);
  return { medecin: !opts || !opts.dest || opts.dest === 'medecin', prof: '' };
}

/* ---------- Écran (cases à cocher + aperçu modifiable) ---------- */

let _ccCtx = null;

function _ccEtatForm() {
  const val = (id) => (document.getElementById(id) || {}).value || '';
  const urg = document.querySelector('input[name="cc-urgence"]:checked');
  const ids = _ccCtx
    ? _ccCtx.src.blocs
        .filter((b) => {
          const c = document.getElementById('cc-bloc-' + b.id);
          return c && c.checked;
        })
        .map((b) => b.id)
    : [];
  return {
    ids: ids,
    medecin: val('cc-medecin'),
    dest: val('cc-dest') || 'medecin',
    profLibre: val('cc-prof-libre'),
    motifLibre: val('cc-motif'),
    urgence: urg ? urg.value : '',
  };
}

function _ccDest() {
  const ctx = _ccCtx;
  const dest = (document.getElementById('cc-dest') || {}).value || 'medecin';
  const lib = document.getElementById('cc-prof-libre');
  if (lib) lib.style.display = dest === 'autre' ? '' : 'none';
  const nom = document.getElementById('cc-medecin');
  if (nom && ctx) {
    if (dest !== 'medecin' && nom.value === ctx.medecinFiche) nom.value = '';
    else if (dest === 'medecin' && !nom.value) nom.value = ctx.medecinFiche;
  }
  _ccMaj();
}

function _ccMaj() {
  const ctx = _ccCtx;
  const zone = document.getElementById('courrier-confrere-body');
  if (!ctx || !zone) return;
  const o = _ccEtatForm();
  o.cssApp = ctx.cssApp;
  const html = _ccLettreHTML(ctx.cfg, ctx.p, ctx.prat, ctx.src, o);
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
  if (typeof _ccMajEtatPublie === 'function') _ccMajEtatPublie();
}

// La page du courrier est créée à la demande (aucune balise ajoutée à index.html).
function _ccAssurerPage(cfg) {
  let page = document.getElementById('pg-courrier-confrere');
  if (!page) {
    page = document.createElement('div');
    page.className = 'page page-claire';
    page.id = 'pg-courrier-confrere';
    page.style.cssText = 'padding:0;background:#fff;';
    const racine = document.getElementById('pg-courrier-osteo');
    if (racine && racine.parentNode) racine.parentNode.insertBefore(page, racine.nextSibling);
    else document.body.appendChild(page);
  }
  page.innerHTML =
    '<div style="position:sticky;top:0;z-index:100;background:#fff;padding:10px 20px;border-bottom:1px solid #ddd;display:flex;align-items:center;justify-content:space-between;">' +
    '<button onclick="_ccRetour()" style="background:none;border:none;color:#888;font-size:13px;cursor:pointer;">← Rapport</button>' +
    '<span style="font-weight:700;color:' +
    cfg.encre +
    ';">✉️ Courrier à un confrère</span>' +
    '<div style="display:flex;gap:6px;align-items:center;"><span id="cc-etat-publie" class="no-print" style="font-size:11px;color:var(--mut);"></span>' +
    '<button onclick="_ccPublier()" class="no-print" style="background:#fff;color:' +
    cfg.encre +
    ';border:1px solid ' +
    cfg.encre +
    ';padding:8px 16px;border-radius:6px;cursor:pointer;font-weight:700;">📤 Publier au patient</button>' +
    '<button onclick="printCourrierConfrere()" class="no-print" style="background:' +
    cfg.encre +
    ';color:#fff;border:none;padding:8px 16px;border-radius:6px;cursor:pointer;font-weight:700;">🖨️ Imprimer / PDF</button></div></div>' +
    '<div style="padding:14px 20px 0;max-width:860px;margin:0 auto;" id="courrier-confrere-form"></div>' +
    '<div id="courrier-confrere-body" style="padding:10px 20px 20px;max-width:860px;margin:0 auto;"></div>';
  return page;
}

async function _ccOuvrir(module) {
  const cfg = CC_MODULES[module];
  const p = typeof currentPatient !== 'undefined' ? currentPatient : null;
  if (!cfg) return;
  if (!p) {
    alert('Sélectionnez un patient');
    return;
  }
  let brut = '';
  try {
    brut = await _portailHtmlRapportBrut(module);
  } catch (_e) {
    brut = '';
  }
  if (!brut) {
    alert('Le rapport n’est pas encore affiché. Ouvrez-le (onglet Rapport), puis réessayez.');
    return;
  }
  const doc = new DOMParser().parseFromString(brut, 'text/html');
  const src = _ccDecouper(doc, cfg.mode);
  if (!src.blocs.length) {
    alert('Le rapport ne contient encore aucune section à transmettre.');
    return;
  }
  const prat =
    (typeof praticiens !== 'undefined' &&
      (praticiens.find((pr) => pr.id == p.pratId) ||
        (praticiens.length === 1 ? praticiens[0] : null))) ||
    {};
  // Notes libres : toujours cochables, même si le rapport ne les contient pas.
  const notes = cfg.notes ? cfg.notes(p) : '';
  if (notes && !src.blocs.some((b) => b.html.indexOf('data-notes-praticien') !== -1)) {
    src.blocs.push({
      id: 's' + src.blocs.length,
      titre: 'Notes du praticien',
      html:
        '<div class="rp-section-title">Notes du praticien</div><div style="white-space:pre-wrap;">' +
        _ccEsc(notes) +
        '</div>',
      defaut: false,
    });
  }
  _ccAssurerPage(cfg);
  _ccCtx = {
    cfg: cfg,
    p: p,
    prat: prat,
    src: src,
    module: module,
    cssApp: cfg.cssApp ? _ccCssApp() : '',
    medecinFiche: p.medecinTraitant || '',
  };
  nav('pg-courrier-confrere');
  const form = document.getElementById('courrier-confrere-form');
  if (!form) return;
  form.innerHTML =
    '<div style="display:flex;flex-wrap:wrap;gap:18px;align-items:flex-start;">' +
    '<div style="flex:1;min-width:240px;"><div style="font-weight:700;margin-bottom:4px;">Sections à inclure</div>' +
    src.blocs
      .map(
        (b) =>
          '<label style="display:block;font-size:13px;margin:2px 0;"><input type="checkbox" id="cc-bloc-' +
          b.id +
          '"' +
          (b.defaut ? ' checked' : '') +
          ' onchange="_ccMaj()"> ' +
          _ccEsc(b.titre) +
          '</label>'
      )
      .join('') +
    '<div style="font-size:11px;color:#6b7280;margin-top:4px;">Rien n’est exclu : photos, notes libres et mentions internes sont simplement décochées, cochez-les si vous le souhaitez.</div></div>' +
    '<div style="flex:1;min-width:240px;"><label style="font-weight:700;font-size:13px;">Destinataire</label>' +
    '<select id="cc-dest" class="inp" style="width:100%;margin:3px 0 4px;" onchange="_ccDest()">' +
    OSTEO_COURRIER_DEST.map(
      (x) => '<option value="' + x[0] + '">' + _ccEsc(x[1]) + '</option>'
    ).join('') +
    '</select>' +
    '<input id="cc-prof-libre" class="inp" style="width:100%;margin:0 0 4px;display:none;" placeholder="Profession (ex. : podo-posturologue)" oninput="_ccMaj()">' +
    '<input id="cc-medecin" class="inp" style="width:100%;margin:3px 0 8px;" value="' +
    _ccEsc(_ccCtx.medecinFiche) +
    '" placeholder="Nom du destinataire" oninput="_ccMaj()">' +
    '<label style="font-weight:700;font-size:13px;">Motif de ma demande (facultatif)</label>' +
    '<textarea id="cc-motif" class="inp" rows="3" style="width:100%;margin:3px 0 8px;" oninput="_ccMaj()"></textarea>' +
    OSTEO_COURRIER_URGENCES.map(
      (u, i) =>
        '<label style="display:block;font-size:13px;"><input type="radio" name="cc-urgence" value="' +
        u[0] +
        '"' +
        (i === 0 ? ' checked' : '') +
        ' onchange="_ccMaj()"> ' +
        _ccEsc(u[1]) +
        '</label>'
    ).join('') +
    '</div></div>' +
    '<div style="font-size:12px;color:#92400e;margin:8px 0;">Vous pouvez corriger le texte directement dans l’aperçu. Modifier une case ou un champ ci-dessus refait l’aperçu et efface vos corrections à la main. Rien n’est enregistré ni envoyé.</div>';
  _ccMaj();
}

function _ccRetour() {
  const cfg = _ccCtx && _ccCtx.cfg;
  if (cfg && cfg.retour) cfg.retour();
}

function printCourrierConfrere() {
  if (typeof _accessPermetImpression === 'function' && !_accessPermetImpression()) {
    showAccessRestrictedModal('export_pdf');
    return;
  }
  const body = document.getElementById('courrier-confrere-body');
  const iframe = body && body.querySelector('iframe');
  if (!iframe) {
    alert('Courrier non généré. Ouvrez-le depuis le rapport du bilan.');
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

// Bouton « ✉️ Courrier à un confrère » ajouté à côté de « Envoyer un mail » du rapport de chaque
// bilan (aucune balise ajoutée à index.html : structure figée par les tests #268).
function _ccInstallerBoutons() {
  Object.keys(CC_MODULES).forEach((m) => {
    const cfg = CC_MODULES[m];
    const cible = document.querySelector(cfg.bouton);
    if (!cible || cible.parentNode.querySelector('[data-cc-bouton="' + m + '"]')) return;
    const b = document.createElement('button');
    b.className = 'btn no-print';
    b.setAttribute('data-cc-bouton', m);
    b.setAttribute('onclick', "_ccOuvrir('" + m + "')");
    b.style.cssText =
      'background:transparent;color:' +
      cfg.encre +
      ';border:1px solid ' +
      cfg.encre +
      ';font-size:12px;padding:7px 14px;border-radius:6px;cursor:pointer;font-weight:600;';
    b.textContent = '✉️ Courrier à un confrère';
    cible.parentNode.insertBefore(b, cible);
  });
}
document.addEventListener('DOMContentLoaded', _ccInstallerBoutons);
