/* global currentPatient, savePatients, _horsConnexion, _portailAssurerFiche, _portailAvecCompte, _portailPreparerHtml, _portailDeposerFichier, _portailRpc, _portailEmpreinteRapport, _portailHtmlRapport, _portailHtmlRapportBrut, _portailCssRapportSport, _portailMajEtatRapports, _dateFr, showAccessRestrictedModal -- js/biomeca.js */
/* global _ccDecouper, _ccEsc, _ccEtatForm, CC_MODULES, _ccCtx -- js/courrier-confrere.js */
/* global _osteoCourrierEmpreinte, _osteoCourrierTitreDoc -- js/bilan-osteo-courrier.js */
/* exported _pubOuvrir, _pubConstruire, _ccPublier, _ccMajEtatPublie */
// ============================================================================
// « Publier au patient » — rapport et courrier, 5 bilans (lot O7).
// Le praticien choisit, section par section, ce que le patient verra : une fenêtre avec une case par
// section du rapport, un aperçu intégré (le document EXACT qui sera publié) et un avertissement.
// Tout est cochable (notes, photos, drapeaux, hypothèses…) ; les notes du praticien et les sections
// faites de photos seules sont seulement décochées par défaut. Rien n'est écrit tant que le
// praticien n'a pas cliqué sur « Publier » (la fenêtre est la confirmation).
// Données FICTIVES en test.
// ============================================================================

// Découpage du rapport (même mécanisme que le courrier à un confrère) et notes du praticien.
const PUB_MODULES = {
  sport: { mode: 'titres', notes: (p) => CC_MODULES.sport.notes(p) },
  posturo: { mode: 'sections', notes: (p) => CC_MODULES.posturo.notes(p) },
  pedicurie: { mode: 'enveloppes', notes: (p) => CC_MODULES.pedicurie.notes(p) },
  podopediatrie: { mode: 'enveloppes', notes: (p) => CC_MODULES.podopediatrie.notes(p) },
  osteo: {
    mode: 'sections',
    notes: (p) => String((p && p.bilanDataOsteo && p.bilanDataOsteo.os_notes_libres) || '').trim(),
  },
};

const PUB_AVERTISSEMENT =
  'Le patient lira les sections cochées telles quelles, sans explication de votre part ' +
  '(mesures chiffrées, drapeaux, hypothèses, notes, photos compris). ' +
  'Vous pourrez retirer l’accès ensuite depuis le bouton 🔑 de sa fiche.';

const PUB_NOTES_RE = /notes? (du praticien|libres?)/i;

// Notes écrites par le praticien mais absentes du rapport (case « Inclure dans le rapport »
// décochée) : ajoutées comme une section de plus, décochée par défaut, pour qu'elles restent cochables.
function _pubInsererNotes(doc, mode, texte) {
  const div = doc.createElement('div');
  div.setAttribute('data-notes-praticien', 'bloc');
  if (mode === 'sections') {
    const nums = doc.querySelectorAll('.section-num');
    const dernier = nums.length ? String(nums[nums.length - 1].textContent || '') : '';
    const n = String(nums.length + 1);
    const num = dernier.length >= 2 && dernier[0] === '0' ? n.padStart(dernier.length, '0') : n;
    div.className = 'section';
    div.innerHTML =
      '<div class="section-title"><div class="section-num">' +
      num +
      '</div><div class="section-label">Notes du praticien</div><div class="section-line"></div></div>' +
      '<div class="section-body"><div class="item" style="white-space:pre-wrap;">' +
      _ccEsc(texte) +
      '</div></div>';
    const cont = doc.querySelector('.rp-page') || doc.body;
    const pied = cont.querySelector(':scope > .footer');
    if (pied) cont.insertBefore(div, pied);
    else cont.appendChild(div);
    return;
  }
  div.className = 'rp-section';
  div.innerHTML =
    '<div class="rp-section-title">Notes du praticien</div><div style="white-space:pre-wrap;">' +
    _ccEsc(texte) +
    '</div>';
  const cont =
    doc.querySelector('.rp-body') ||
    doc.querySelector('.rp-page') ||
    doc.body.firstElementChild ||
    doc.body;
  cont.appendChild(div);
}

// Document publié = le rapport dont on a retiré les sections non cochées. Aperçu et publication
// utilisent CETTE fonction : ce que le praticien voit est exactement ce que le patient recevra.
// ids = null : rien n'est retiré (liste des sections). css : style ajouté (aperçu seulement).
function _pubConstruire(brut, cfg, ids, notes, css) {
  const doc = new DOMParser().parseFromString(String(brut || ''), 'text/html');
  let src = _ccDecouper(doc, cfg.mode);
  if (
    notes &&
    !src.blocs.some((b) => PUB_NOTES_RE.test(b.titre) || /data-notes-praticien/.test(b.html))
  ) {
    _pubInsererNotes(doc, cfg.mode, notes);
    src = _ccDecouper(doc, cfg.mode);
  }
  if (ids) {
    src.blocs.forEach((b) => {
      if (ids.indexOf(b.id) === -1) b.els.forEach((e) => e.remove());
    });
    if (cfg.mode === 'sections') {
      // numérotation écrite en dur dans le rapport : renumérotée dans l'ordre des sections gardées
      doc.querySelectorAll('.section-num').forEach((e, i) => {
        const ancien = String(e.textContent || '');
        const n = String(i + 1);
        e.textContent =
          ancien.length >= 2 && ancien[0] === '0' ? n.padStart(ancien.length, '0') : n;
      });
    }
  }
  if (css) {
    const st = doc.createElement('style');
    st.textContent = css;
    doc.head.appendChild(st);
  }
  return { src: src, html: '<!doctype html>' + doc.documentElement.outerHTML };
}

function _pubTouche(e) {
  if (e.key === 'Escape') _pubFermer();
}
function _pubFermer() {
  const f = document.getElementById('pub-fenetre');
  if (f) f.remove();
  document.removeEventListener('keydown', _pubTouche);
}

// Contrôles communs (patient, connexion, fiche cloud, accès au portail) avant de publier un courrier.
async function _pubVerifierPortail(p, quoi) {
  if (!p) {
    alert('Aucun patient sélectionné.');
    return false;
  }
  if (globalThis._modeConsultation) {
    showAccessRestrictedModal('create_portail');
    return false;
  }
  if (typeof _horsConnexion === 'function' && _horsConnexion()) {
    alert('Cette fonction demande une connexion internet.');
    return false;
  }
  if (!p._cloudId) {
    const r0 = await _portailAssurerFiche(p);
    if (!r0.ok) {
      alert(r0.message);
      return false;
    }
  }
  if (!(await _portailAvecCompte(p))) {
    alert(
      "Ce patient n'a pas encore d'accès au portail.\n\nCréez-le avec le bouton 🔑 de sa fiche, puis publiez à nouveau " +
        quoi +
        '.'
    );
    return false;
  }
  return true;
}

// ── Rapport : fenêtre de choix ──
async function _pubOuvrir(module, p, label) {
  const cfg = PUB_MODULES[module];
  if (!cfg) return;
  const brut = await _portailHtmlRapportBrut(module);
  if (!brut) {
    alert(
      "Le rapport n'est pas encore affiché. Ouvrez-le (onglet Rapport / Synthèse) puis réessayez."
    );
    return;
  }
  const notes = cfg.notes(p);
  const css =
    module === 'sport' && typeof _portailCssRapportSport === 'function'
      ? _portailCssRapportSport()
      : '';
  const base = _pubConstruire(brut, cfg, null, notes, '');
  if (!base.src.blocs.length) {
    alert('Le rapport ne contient encore aucune section à publier.');
    return;
  }
  _pubFermer();
  const ctx = { module: module, cfg: cfg, p: p, label: label, brut: brut, notes: notes, css: css };
  const fond = document.createElement('div');
  fond.id = 'pub-fenetre';
  fond.style.cssText =
    'position:fixed;inset:0;z-index:100001;background:rgba(15,23,42,.55);display:flex;align-items:center;justify-content:center;padding:10px;';
  const carte = document.createElement('div');
  carte.style.cssText =
    'background:#fff;color:#111;border-radius:12px;width:100%;max-width:min(1600px,98vw);height:96vh;max-height:96vh;display:flex;flex-direction:column;overflow:hidden;font-size:13px;';
  carte.innerHTML =
    '<div style="padding:14px 18px;border-bottom:1px solid #e5e7eb;"><div style="font-size:16px;font-weight:700;">Que voulez-vous montrer à ' +
    _ccEsc(p.prenom || 'ce patient') +
    ' ?</div>' +
    '<div style="font-size:12px;color:#92400e;margin-top:6px;" data-pub-avertissement>⚠️ ' +
    _ccEsc(PUB_AVERTISSEMENT) +
    '</div></div>' +
    '<div style="display:flex;flex-wrap:wrap;gap:14px;padding:12px 18px;overflow:auto;flex:1;min-height:0;">' +
    '<div style="flex:0 0 280px;min-width:240px;max-height:100%;overflow:auto;" data-pub-cases></div>' +
    '<div style="flex:1 1 600px;min-width:320px;"><div style="font-weight:700;margin-bottom:4px;">Aperçu : ce que le patient verra</div>' +
    '<iframe data-pub-apercu sandbox="allow-same-origin" style="width:100%;height:calc(96vh - 185px);min-height:300px;border:1px solid #e5e7eb;background:#fff;"></iframe></div></div>' +
    '<div style="padding:12px 18px;border-top:1px solid #e5e7eb;display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap;">' +
    '<button class="btn" data-pub-annuler style="padding:8px 16px;border:1px solid #9ca3af;border-radius:6px;background:#fff;color:#111;cursor:pointer;">Annuler</button>' +
    '<button class="btn btn-blue" data-pub-publier style="padding:8px 16px;border:none;border-radius:6px;background:#1d4ed8;color:#fff;cursor:pointer;font-weight:700;">📤 Publier au patient</button></div>';
  fond.appendChild(carte);
  document.body.appendChild(fond);
  document.addEventListener('keydown', _pubTouche);

  const zoneCases = carte.querySelector('[data-pub-cases]');
  const cadre = carte.querySelector('[data-pub-apercu]');
  const btnPub = carte.querySelector('[data-pub-publier]');
  const intro = document.createElement('div');
  intro.style.cssText = 'font-weight:700;margin-bottom:4px;';
  intro.textContent = 'Sections à publier';
  zoneCases.appendChild(intro);
  const cases = base.src.blocs.map((b) => {
    const lab = document.createElement('label');
    lab.style.cssText = 'display:block;margin:3px 0;cursor:pointer;';
    const c = document.createElement('input');
    c.type = 'checkbox';
    c.checked = !!b.defaut;
    c.setAttribute('data-pub-case', b.id);
    lab.appendChild(c);
    lab.appendChild(document.createTextNode(' ' + b.titre));
    zoneCases.appendChild(lab);
    c.addEventListener('change', maj);
    return { id: b.id, el: c };
  });
  const aide = document.createElement('div');
  aide.style.cssText = 'font-size:11px;color:#6b7280;margin-top:6px;';
  aide.textContent =
    'Rien n’est exclu : notes du praticien et sections de photos sont décochées par défaut, cochez-les si vous le souhaitez.';
  zoneCases.appendChild(aide);

  function ids() {
    return cases.filter((c) => c.el.checked).map((c) => c.id);
  }
  function maj() {
    const sel = ids();
    btnPub.disabled = !sel.length;
    btnPub.style.opacity = sel.length ? '1' : '.5';
    cadre.srcdoc = _pubConstruire(ctx.brut, ctx.cfg, sel, ctx.notes, ctx.css).html;
  }
  carte.querySelector('[data-pub-annuler]').addEventListener('click', _pubFermer);
  fond.addEventListener('click', (e) => {
    if (e.target === fond) _pubFermer();
  });
  btnPub.addEventListener('click', () => _pubPublier(ctx, ids(), btnPub));
  maj();
}

async function _pubPublier(ctx, sel, btn) {
  const p = ctx.p;
  if (!sel.length) {
    alert('Cochez au moins une section.');
    return;
  }
  const texteBtn = btn.textContent;
  btn.disabled = true;
  btn.textContent = 'Publication…';
  try {
    const html = await _portailPreparerHtml(
      _pubConstruire(ctx.brut, ctx.cfg, sel, ctx.notes, '').html,
      ctx.css
    );
    const chemin = await _portailDeposerFichier(p, html);
    const jour = new Date().toISOString().slice(0, 10);
    const id = await _portailRpc('documents_partager_rapport', {
      p_patient: p._cloudId,
      p_source_ref: crypto.randomUUID(),
      p_titre: ctx.label + ' du ' + _dateFr(jour),
      p_date: jour,
      p_chemin: chemin,
    });
    if (!id) {
      alert("Publication impossible : le patient n'a pas d'accès au portail.");
      return;
    }
    // Date + empreinte du rapport (petit objet dans la fiche, sans contenu) : « Publié le … ✓ à jour ».
    try {
      p.rapportsPublies = p.rapportsPublies || {};
      p.rapportsPublies[ctx.module] = {
        date: jour,
        emp: _portailEmpreinteRapport(await _portailHtmlRapport(ctx.module)),
      };
      if (typeof savePatients === 'function') savePatients();
      if (typeof _portailMajEtatRapports === 'function') _portailMajEtatRapports();
    } catch (_e) {
      /* jamais bloquant */
    }
    _pubFermer();
    alert(
      '✅ Rapport publié : ' + (p.prenom || 'le patient') + ' le trouvera dans « Mes documents ».'
    );
  } catch (e) {
    console.warn('[portail documents] publication :', e && e.message);
    alert(
      'Publication impossible pour le moment (' +
        (e && e.message ? e.message : 'erreur') +
        "). Rien n'a été partagé. Réessayez."
    );
  } finally {
    btn.disabled = false;
    btn.textContent = texteBtn;
  }
}

// ── Courrier à un confrère (sport, posturo, pédicurie, podopédiatrie) : bouton « Publier au patient » ──
function _ccMajEtatPublie() {
  const el = document.getElementById('cc-etat-publie');
  const p = typeof currentPatient !== 'undefined' ? currentPatient : null;
  if (!el || !_ccCtx) return;
  const pub = p && p.rapportsPublies && p.rapportsPublies['courrier_' + _ccCtx.module];
  if (!pub) {
    el.textContent = '';
    return;
  }
  const iframe = document.querySelector('#courrier-confrere-body iframe');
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

async function _ccPublier() {
  const p = typeof currentPatient !== 'undefined' ? currentPatient : null;
  const ctx = _ccCtx;
  const iframe = document.querySelector('#courrier-confrere-body iframe');
  const doc = iframe && iframe.contentDocument;
  if (!ctx || !doc || !doc.documentElement || !doc.body || !doc.body.innerHTML.trim()) {
    alert('Courrier non généré. Ouvrez-le depuis le rapport du bilan.');
    return;
  }
  if (!(await _pubVerifierPortail(p, 'le courrier'))) return;
  if (
    !confirm(
      "Publier ce courrier dans l'espace de " +
        (p.prenom || 'ce patient') +
        ' ?\n\n' +
        PUB_AVERTISSEMENT +
        '\n\nDécochez ce que vous ne souhaitez pas lui montrer avant de publier.'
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
      p_titre: _osteoCourrierTitreDoc(_ccEtatForm(), jour),
      p_date: jour,
      p_chemin: chemin,
    });
    if (!id) {
      alert("Publication impossible : le patient n'a pas d'accès au portail.");
      return;
    }
    try {
      p.rapportsPublies = p.rapportsPublies || {};
      p.rapportsPublies['courrier_' + ctx.module] = {
        date: jour,
        emp: _osteoCourrierEmpreinte(brut),
      };
      if (typeof savePatients === 'function') savePatients();
      _ccMajEtatPublie();
    } catch (_e) {
      /* jamais bloquant */
    }
    alert(
      '✅ Courrier publié : ' + (p.prenom || 'le patient') + ' le trouvera dans « Mes documents ».'
    );
  } catch (e) {
    console.warn('[courrier] publication :', e && e.message);
    alert(
      'Publication impossible pour le moment (' +
        (e && e.message ? e.message : 'erreur') +
        "). Rien n'a été partagé. Réessayez."
    );
  }
}

// Rapport ostéo : bouton « Publier au patient » ajouté à côté de « Envoyer un mail »
// (aucune balise ajoutée à index.html : structure figée par les tests #268).
function _pubInstallerBoutons() {
  const cible = document.querySelector('#pg-rapport-osteo button[onclick="envoyerRapportMail()"]');
  if (!cible || cible.parentNode.querySelector('[onclick^="portailPublierRapport("]')) return;
  const b = document.createElement('button');
  b.className = 'no-print';
  b.setAttribute('onclick', "portailPublierRapport('osteo')");
  b.style.cssText =
    'background:#fff;color:var(--osteo-encre);border:1px solid var(--osteo-encre);padding:8px 16px;border-radius:6px;cursor:pointer;font-weight:700;';
  b.textContent = '📤 Publier au patient';
  cible.parentNode.insertBefore(b, cible);
}
document.addEventListener('DOMContentLoaded', _pubInstallerBoutons);
