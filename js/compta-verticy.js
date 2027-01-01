// ═════════════════════════════════════════════════════════════════
// Onglet « 📈 Comptabilité Verticy » — comptabilité de la SOCIÉTÉ Verticy (lot D). Administrateur seul (contact@verticy.fr).
// À ne pas confondre avec l'onglet « Comptabilité » du praticien (pg-comptabilite).
// Source : paiements_verticy (RLS admin seul, lot B). Lecture seule, aucune donnée patient.
// Doit être chargé APRÈS js/biomeca.js et js/crm.js (authFetch, SUPA_URL, _escHtml, _crmLireTable).
// Règles (validées par Joël le 31/12/2026) : CA net = paiements − remboursements, en HT (TVA 20 % et TTC en dessous),
// remboursement compté à la date du remboursement, réel et test JAMAIS mélangés, mise en service séparée de
// l'abonnement d'après les lignes de la facture.
// ═════════════════════════════════════════════════════════════════

const CV_FORMULES = {
  formule_1: 'Essentiel',
  formule_2: 'Sport',
  formule_3: 'Duo',
  formule_4: 'Duo Sport',
  formule_5: 'Intégral',
};
const CV_ENGAGEMENTS = { sans: 'Sans engagement', '1_an': 'Engagement 12 mois' };
// Prix Stripe de la « mise en service » (150 €), en plus du repli sur le libellé. À renseigner à la bascule en
// production (les identifiants du compte de test ne sont pas ceux du compte réel).
const CV_PRIX_MISE_EN_SERVICE = [];
const CV_GRANULARITES = {
  mois: 'Mois',
  trimestre: 'Trimestre',
  semestre: 'Semestre',
  annee: 'Année',
};
const CV_MOIS = [
  'janvier',
  'février',
  'mars',
  'avril',
  'mai',
  'juin',
  'juillet',
  'août',
  'septembre',
  'octobre',
  'novembre',
  'décembre',
];
const CV_COULEURS = ['#2a6f97', '#e07a1f', '#3a9d5d', '#8a4fb3', '#c0392b', '#7f8c8d', '#d4a017'];

let _cvPaiements = [];
let _cvClients = [];
let _cvFactures = [];
let _cvEtat = { test: false, granularite: 'mois', annee: null };

function _cvEuros(cents) {
  const n = Math.round(Number(cents) || 0);
  const s = Math.abs(n);
  const entier = String(Math.floor(s / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, '\u202f');
  return (n < 0 ? '-' : '') + entier + ',' + String(s % 100).padStart(2, '0') + ' €';
}

// Année et mois civils À PARIS (un paiement du 31/12 à 23 h 30 appartient à décembre, pas à janvier UTC).
function _cvAnneeMois(iso) {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return null;
  const parts = new Intl.DateTimeFormat('fr-FR', {
    timeZone: 'Europe/Paris',
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(d);
  const get = (t) => Number(parts.find((p) => p.type === t).value);
  return { annee: get('year'), mois: get('month') };
}

// Clé de période triable : 2026-12 / 2026-T4 / 2026-S2 / 2026.
function cvCle(iso, granularite) {
  const am = _cvAnneeMois(iso);
  if (!am) return null;
  if (granularite === 'mois') return am.annee + '-' + String(am.mois).padStart(2, '0');
  if (granularite === 'trimestre') return am.annee + '-T' + (Math.floor((am.mois - 1) / 3) + 1);
  if (granularite === 'semestre') return am.annee + '-S' + (am.mois <= 6 ? 1 : 2);
  return String(am.annee);
}

function cvLibelleCle(cle) {
  const m = /^(\d{4})-(\d{2})$/.exec(cle);
  if (m) return CV_MOIS[Number(m[2]) - 1] + ' ' + m[1];
  const t = /^(\d{4})-T(\d)$/.exec(cle);
  if (t) return t[2] + (t[2] === '1' ? 'er' : 'e') + ' trimestre ' + t[1];
  const s = /^(\d{4})-S(\d)$/.exec(cle);
  if (s) return s[2] + (s[2] === '1' ? 'er' : 'e') + ' semestre ' + s[1];
  return cle;
}

function cvClesDeLAnnee(annee, granularite) {
  if (granularite === 'mois')
    return Array.from({ length: 12 }, (_, i) => annee + '-' + String(i + 1).padStart(2, '0'));
  if (granularite === 'trimestre') return [1, 2, 3, 4].map((i) => annee + '-T' + i);
  if (granularite === 'semestre') return [1, 2].map((i) => annee + '-S' + i);
  return [String(annee)];
}

// Une ligne de facture est-elle la mise en service ? Prix connu, sinon libellé.
function cvEstMiseEnService(ligne) {
  if (!ligne) return false;
  if (ligne.price_id && CV_PRIX_MISE_EN_SERVICE.includes(ligne.price_id)) return true;
  return /mise\s+en\s+service/i.test(String(ligne.description || ''));
}

// Sépare un paiement en parts « abonnement » et « mise en service » (centimes, HT/TVA/TTC).
// Achat unique de type mise_en_service : tout est mise en service. Facture d'abonnement : la part « mise en service »
// est celle des lignes reconnues, l'abonnement est le RESTE (remise, arrondi), de sorte que la somme est toujours exacte.
function cvVentilerPaiement(p) {
  const ttc = Number(p.montant_ttc_cents) || 0;
  const ht = Number(p.montant_ht_cents) || 0;
  const tva = Number(p.tva_cents) || 0;
  if (p.type === 'mise_en_service')
    return { abonnement: { ttc: 0, ht: 0, tva: 0 }, mise_en_service: { ttc, ht, tva } };
  let msTtc = 0;
  if (p.type === 'abonnement' && Array.isArray(p.lignes)) {
    for (const l of p.lignes) if (cvEstMiseEnService(l)) msTtc += Number(l.ttc_cents) || 0;
  }
  msTtc = Math.min(Math.max(msTtc, 0), ttc);
  const msHt = Math.min(Math.round(msTtc / 1.2), ht);
  return {
    abonnement: { ttc: ttc - msTtc, ht: ht - msHt, tva: tva - (msTtc - msHt) },
    mise_en_service: { ttc: msTtc, ht: msHt, tva: msTtc - msHt },
  };
}

function cvFiltrerMode(paiements, test) {
  return (paiements || []).filter((p) => !!p.mode_test === !!test);
}

// Tableau des périodes d'une année (ou de toutes les années pour « Année »).
// Chaque ligne : ventes, remboursements et net, en centimes HT / TVA / TTC.
function cvAgreger(paiements, { test, granularite, annee }) {
  const vide = () => ({ ht: 0, tva: 0, ttc: 0 });
  const lignes = new Map();
  const ligne = (cle) => {
    if (!lignes.has(cle))
      lignes.set(cle, {
        cle,
        ventes: vide(),
        remboursements: vide(),
        net: vide(),
        abonnementHt: 0,
        miseEnServiceHt: 0,
        nb: 0,
      });
    return lignes.get(cle);
  };
  const annees = new Set();
  for (const p of cvFiltrerMode(paiements, test)) {
    const cle = cvCle(p.paye_le, granularite);
    const am = _cvAnneeMois(p.paye_le);
    if (!cle || !am) continue;
    annees.add(am.annee);
    if (granularite !== 'annee' && am.annee !== annee) continue;
    const l = ligne(cle);
    if (p.type === 'remboursement') {
      l.remboursements.ht += p.montant_ht_cents;
      l.remboursements.tva += p.tva_cents;
      l.remboursements.ttc += p.montant_ttc_cents;
      l.net.ht -= p.montant_ht_cents;
      l.net.tva -= p.tva_cents;
      l.net.ttc -= p.montant_ttc_cents;
    } else {
      const v = cvVentilerPaiement(p);
      l.ventes.ht += p.montant_ht_cents;
      l.ventes.tva += p.tva_cents;
      l.ventes.ttc += p.montant_ttc_cents;
      l.net.ht += p.montant_ht_cents;
      l.net.tva += p.tva_cents;
      l.net.ttc += p.montant_ttc_cents;
      l.abonnementHt += v.abonnement.ht;
      l.miseEnServiceHt += v.mise_en_service.ht;
      l.nb += 1;
    }
  }
  if (granularite !== 'annee') for (const c of cvClesDeLAnnee(annee, granularite)) ligne(c);
  const triees = [...lignes.values()].sort((a, b) => (a.cle < b.cle ? -1 : 1));
  const total = {
    ventes: vide(),
    remboursements: vide(),
    net: vide(),
    abonnementHt: 0,
    miseEnServiceHt: 0,
    nb: 0,
  };
  for (const l of triees) {
    for (const k of ['ventes', 'remboursements', 'net'])
      for (const m of ['ht', 'tva', 'ttc']) total[k][m] += l[k][m];
    total.abonnementHt += l.abonnementHt;
    total.miseEnServiceHt += l.miseEnServiceHt;
    total.nb += l.nb;
  }
  return { lignes: triees, total, annees: [...annees].sort() };
}

// Camemberts de l'année choisie : CA HT des VENTES (remboursements non répartis : ils n'ont pas toujours de formule).
function cvCamemberts(paiements, { test, annee }) {
  const formules = {};
  const types = { Abonnement: 0, 'Mise en service': 0 };
  const engagements = {};
  const ajoute = (o, k, v) => {
    o[k] = (o[k] || 0) + v;
  };
  for (const p of cvFiltrerMode(paiements, test)) {
    if (p.type === 'remboursement') continue;
    const am = _cvAnneeMois(p.paye_le);
    if (!am || am.annee !== annee) continue;
    const v = cvVentilerPaiement(p);
    ajoute(
      formules,
      p.formule ? CV_FORMULES[p.formule] || p.formule : 'Non renseignée',
      p.montant_ht_cents
    );
    types.Abonnement += v.abonnement.ht;
    types['Mise en service'] += v.mise_en_service.ht;
    ajoute(
      engagements,
      p.engagement ? CV_ENGAGEMENTS[p.engagement] || p.engagement : 'Non renseigné',
      p.montant_ht_cents
    );
  }
  const liste = (o) =>
    Object.entries(o)
      .filter(([, v]) => v > 0)
      .map(([label, ht]) => ({ label, ht }))
      .sort((a, b) => b.ht - a.ht);
  return { formules: liste(formules), types: liste(types), engagements: liste(engagements) };
}

// ── Affichage ──
// Couleur d'une part : fixe pour abonnement / mise en service (même couleur quel que soit le tri), sinon selon le rang.
const CV_COULEURS_TYPES = { Abonnement: CV_COULEURS[0], 'Mise en service': CV_COULEURS[1] };
function _cvCouleur(part, i) {
  return CV_COULEURS_TYPES[part.label] || CV_COULEURS[i % CV_COULEURS.length];
}

function _cvSvgCamembert(parts) {
  const total = parts.reduce((s, p) => s + p.ht, 0);
  if (!total)
    return '<div style="font-size:12px;color:var(--mut);padding:18px 0;">Aucune vente sur cette année.</div>';
  const R = 60;
  const C = 2 * Math.PI * R;
  let decalage = 0;
  const arcs = parts
    .map((p, i) => {
      const len = (p.ht / total) * C;
      const s =
        '<circle r="' +
        R +
        '" cx="80" cy="80" fill="none" stroke="' +
        _cvCouleur(p, i) +
        '" stroke-width="40" stroke-dasharray="' +
        len.toFixed(2) +
        ' ' +
        (C - len).toFixed(2) +
        '" stroke-dashoffset="' +
        (-decalage).toFixed(2) +
        '" transform="rotate(-90 80 80)"></circle>';
      decalage += len;
      return s;
    })
    .join('');
  const legende = parts
    .map(
      (p, i) =>
        '<div style="display:flex;align-items:center;gap:6px;font-size:12px;margin:3px 0;">' +
        '<span style="width:11px;height:11px;border-radius:2px;background:' +
        _cvCouleur(p, i) +
        ';display:inline-block;"></span>' +
        '<span style="flex:1;">' +
        _escHtml(p.label) +
        '</span><b>' +
        Math.round((p.ht / total) * 100) +
        ' %</b><span style="color:var(--mut);">' +
        _cvEuros(p.ht) +
        ' HT</span></div>'
    )
    .join('');
  return (
    '<div style="display:flex;gap:14px;align-items:center;flex-wrap:wrap;">' +
    '<svg viewBox="0 0 160 160" width="150" height="150" role="img" aria-label="Camembert">' +
    arcs +
    '</svg><div style="flex:1;min-width:190px;">' +
    legende +
    '</div></div>'
  );
}

function _cvHtmlTableau(agr, granularite) {
  const th =
    'text-align:right;padding:6px 8px;font-size:11px;color:var(--mut);border-bottom:1px solid var(--bord);white-space:nowrap;';
  const td =
    'padding:7px 8px;font-size:12px;border-bottom:1px solid var(--bord);color:var(--txt);text-align:right;white-space:nowrap;';
  const ligne = (l, gras) =>
    '<tr' +
    (gras ? ' style="font-weight:700;background:var(--bg2,rgba(0,0,0,.04));"' : '') +
    '><td style="' +
    td +
    'text-align:left;">' +
    _escHtml(gras ? 'Total' : cvLibelleCle(l.cle)) +
    '</td><td style="' +
    td +
    '">' +
    l.nb +
    '</td><td style="' +
    td +
    '">' +
    _cvEuros(l.ventes.ht) +
    '</td><td style="' +
    td +
    '">' +
    _cvEuros(-l.remboursements.ht) +
    '</td><td style="' +
    td +
    'font-weight:700;">' +
    _cvEuros(l.net.ht) +
    '</td><td style="' +
    td +
    '">' +
    _cvEuros(l.net.tva) +
    '</td><td style="' +
    td +
    '">' +
    _cvEuros(l.net.ttc) +
    '</td></tr>';
  return (
    '<div style="overflow-x:auto;"><table style="width:100%;border-collapse:collapse;"><thead><tr>' +
    '<th style="' +
    th +
    'text-align:left;">' +
    _escHtml(CV_GRANULARITES[granularite]) +
    '</th><th style="' +
    th +
    '">Paiements</th><th style="' +
    th +
    '">Ventes HT</th><th style="' +
    th +
    '">Remboursés HT</th><th style="' +
    th +
    '">CA net HT</th><th style="' +
    th +
    '">TVA</th><th style="' +
    th +
    '">Net TTC</th></tr></thead><tbody>' +
    agr.lignes.map((l) => ligne(l, false)).join('') +
    ligne(agr.total, true) +
    '</tbody></table></div>'
  );
}

// ── Lot E : export CSV « ventes » pour Pennylane (format générique, à ajuster après l'expert-comptable) ──
// Une ligne par paiement ou remboursement, de l'année affichée (toutes les années si « Année »), réel OU test.
// Remboursements en négatif, à leur date. Dépend de _crmTelecharger (js/crm.js, chargé avant).
const CV_CSV_ENTETE = [
  'Date',
  'Type',
  'Client',
  'E-mail',
  'Formule',
  'Engagement',
  'HT (EUR)',
  'TVA (EUR)',
  'TTC (EUR)',
  'Mode',
  'Réf. Stripe',
];

// Cellule CSV : jamais de formule interprétée (« = + - @ » en tête neutralisés), SAUF un montant négatif légitime
// (« -183,33 ») qui doit rester un nombre pour Pennylane / Excel (le helper du CRM le transformerait en texte).
function _cvCsvCellule(v) {
  let s = String(v ?? '');
  if (/^-\d+,\d{2}$/.test(s)) return s;
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[";\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

function _cvCsv(entete, lignes) {
  return (
    '\ufeff' +
    [entete]
      .concat(lignes)
      .map((l) => l.map(_cvCsvCellule).join(';'))
      .join('\r\n') +
    '\r\n'
  );
}

function _cvMontantCsv(cents) {
  const n = Math.round(Number(cents) || 0);
  const s = Math.abs(n);
  return (n < 0 ? '-' : '') + Math.floor(s / 100) + ',' + String(s % 100).padStart(2, '0');
}

// Date civile à Paris, JJ/MM/AAAA.
function _cvDateCsv(iso) {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  const parts = new Intl.DateTimeFormat('fr-FR', {
    timeZone: 'Europe/Paris',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).formatToParts(d);
  const get = (t) => parts.find((x) => x.type === t).value;
  return get('day') + '/' + get('month') + '/' + get('year');
}

const CV_TYPES = {
  abonnement: 'Abonnement',
  mise_en_service: 'Mise en service',
  remboursement: 'Remboursement',
};

// Lignes à exporter : mode demandé, année affichée (ou toutes si granularité « annee »), triées par date.
function cvPaiementsAExporter(paiements, { test, granularite, annee }) {
  return cvFiltrerMode(paiements, test)
    .filter((p) => {
      const am = _cvAnneeMois(p.paye_le);
      return am && (granularite === 'annee' || am.annee === annee);
    })
    .sort(
      (a, b) =>
        new Date(a.paye_le) - new Date(b.paye_le) ||
        (a.stripe_objet_id < b.stripe_objet_id ? -1 : 1)
    );
}

function cvCsvVentes(paiements, clientsParId, etat) {
  const lignes = cvPaiementsAExporter(paiements, etat).map((p) => {
    const signe = p.type === 'remboursement' ? -1 : 1;
    const c = clientsParId && p.client_id ? clientsParId[p.client_id] : null;
    return [
      _cvDateCsv(p.paye_le),
      CV_TYPES[p.type] || p.type,
      (c && c.nom) || p.email || '',
      p.email || '',
      CV_FORMULES[p.formule] || p.formule || '',
      CV_ENGAGEMENTS[p.engagement] || p.engagement || '',
      _cvMontantCsv(signe * p.montant_ht_cents),
      _cvMontantCsv(signe * p.tva_cents),
      _cvMontantCsv(signe * p.montant_ttc_cents),
      p.mode_test ? 'TEST' : 'réel',
      p.stripe_objet_id,
    ];
  });
  return { nb: lignes.length, texte: _cvCsv(CV_CSV_ENTETE, lignes) };
}

function cvNomFichierVentes(etat) {
  return (
    'Verticy-ventes-' +
    (etat.granularite === 'annee' ? 'toutes-annees' : etat.annee) +
    '-' +
    (etat.test ? 'test' : 'reel') +
    '.csv'
  );
}

function cvExporterVentes() {
  if (!pwaUser?.isAdmin) return;
  const parId = {};
  for (const c of _cvClients) parId[c.id] = c;
  const r = cvCsvVentes(_cvPaiements, parId, _cvEtat);
  const msg = document.getElementById('cv-export-msg');
  if (!r.nb) {
    if (msg) msg.textContent = 'Aucun paiement à exporter pour cette période.';
    return;
  }
  if (msg) msg.textContent = r.nb + ' ligne(s) exportée(s).';
  _crmTelecharger(cvNomFichierVentes(_cvEtat), r.texte);
}

function cvHtml(paiements, etat) {
  const agr = cvAgreger(paiements, etat);
  const toutes = cvAgreger(paiements, { test: etat.test, granularite: 'annee', annee: etat.annee });
  const anneeCourante = new Date().getFullYear();
  const annees = [...new Set([...toutes.annees, etat.annee, anneeCourante])].sort().reverse();
  const cam = cvCamemberts(paiements, etat);
  const btn = (actif, texte, js, rouge) =>
    '<button onclick="' +
    js +
    '" style="padding:5px 12px;font-size:12px;border-radius:14px;cursor:pointer;border:1px solid ' +
    (actif ? (rouge ? '#e07a1f' : 'var(--blue)') : 'var(--bord)') +
    ';background:' +
    (actif ? (rouge ? '#e07a1f' : 'var(--blue)') : 'transparent') +
    ';color:' +
    (actif ? '#fff' : 'var(--txt)') +
    ';">' +
    texte +
    '</button>';
  const carte = (titre, contenu) =>
    '<div class="card" style="flex:1;min-width:290px;"><div class="stitle">' +
    titre +
    '</div>' +
    contenu +
    '</div>';
  const net = agr.total.net;
  return (
    (etat.test
      ? '<div style="background:#fdebd0;border:1px solid #e07a1f;color:#7a3d00;border-radius:8px;padding:9px 12px;font-size:12px;margin-bottom:10px;"><b>MODE TEST</b> — paiements de test Stripe, sans valeur comptable. Ne pas utiliser pour la comptabilité.</div>'
      : '') +
    '<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:12px;">' +
    btn(!etat.test, 'Réel', 'cvChoisir({test:false})', false) +
    btn(etat.test, 'Test', 'cvChoisir({test:true})', true) +
    '<span style="width:14px;"></span>' +
    Object.entries(CV_GRANULARITES)
      .map(([k, v]) =>
        btn(etat.granularite === k, v, "cvChoisir({granularite:'" + k + "'})", false)
      )
      .join('') +
    '<span style="flex:1;"></span><label style="font-size:12px;color:var(--mut);">Année ' +
    '<select id="cv-annee" onchange="cvChoisir({annee:Number(this.value)})" class="inp" style="width:auto;display:inline-block;padding:4px 8px;">' +
    annees
      .map(
        (a) =>
          '<option value="' +
          a +
          '"' +
          (a === etat.annee ? ' selected' : '') +
          '>' +
          a +
          '</option>'
      )
      .join('') +
    '</select></label></div>' +
    '<div style="display:flex;gap:10px;align-items:center;margin-bottom:10px;">' +
    '<button onclick="cvExporterVentes()" style="background:none;color:var(--blue);border:1px solid var(--blue);padding:6px 14px;border-radius:8px;font-size:12px;cursor:pointer;">Exporter les ventes (CSV Pennylane)</button>' +
    '<span id="cv-export-msg" style="font-size:12px;color:var(--mut);"></span></div>' +
    '<div class="card"><div style="font-size:12px;color:var(--mut);">Chiffre d\'affaires net HT ' +
    (etat.granularite === 'annee' ? '(toutes années)' : etat.annee) +
    '</div><div style="font-size:26px;font-weight:700;color:var(--blue);">' +
    _cvEuros(net.ht) +
    '</div><div style="font-size:12px;color:var(--mut);">TVA ' +
    _cvEuros(net.tva) +
    ' · TTC ' +
    _cvEuros(net.ttc) +
    ' · dont abonnement ' +
    _cvEuros(agr.total.abonnementHt) +
    ' HT, mise en service ' +
    _cvEuros(agr.total.miseEnServiceHt) +
    ' HT (avant remboursements)</div></div>' +
    '<div class="card">' +
    _cvHtmlTableau(agr, etat.granularite) +
    '<div style="font-size:11px;color:var(--mut);margin-top:6px;">CA net = paiements − remboursements, par date de paiement ou de remboursement. TVA 20 %. À faire confirmer par l\'expert-comptable.</div></div>' +
    '<div style="font-size:12px;color:var(--mut);margin:6px 2px;">Camemberts : ventes HT de l\'année ' +
    etat.annee +
    ' (remboursements non répartis).</div>' +
    '<div style="display:flex;gap:12px;flex-wrap:wrap;">' +
    carte('Formules', _cvSvgCamembert(cam.formules)) +
    carte('Abonnement / mise en service', _cvSvgCamembert(cam.types)) +
    carte('Engagement', _cvSvgCamembert(cam.engagements)) +
    '</div>'
  );
}

function _cvRendre() {
  const el = document.getElementById('compta-verticy-contenu');
  if (el) el.innerHTML = crmHtmlBandeauPennylane(_cvFactures) + cvHtml(_cvPaiements, _cvEtat);
}

function cvChoisir(changement) {
  if (!pwaUser?.isAdmin) return;
  _cvEtat = Object.assign({}, _cvEtat, changement);
  _cvRendre();
}

async function renderComptaVerticyPage() {
  const el = document.getElementById('compta-verticy-contenu');
  if (!el) return;
  if (!pwaUser?.isAdmin) {
    el.innerHTML = '';
    return;
  }
  el.innerHTML = '<div style="font-size:12px;color:var(--mut);padding:8px 0;">Chargement…</div>';
  try {
    _cvPaiements = await _crmLireTable('paiements_verticy', 'paye_le.desc');
    try {
      _cvFactures = await _crmLireTable('factures_verticy', 'created_at.desc');
    } catch (_e) {
      _cvFactures = []; // sans la liste, seule l'alerte Pennylane manque
    }
    try {
      _cvClients = await _crmLireTable('clients_verticy', 'created_at.asc');
    } catch (_e) {
      _cvClients = []; // sans fiches clients, le fichier utilise l'e-mail comme nom
    }
  } catch (e) {
    el.innerHTML =
      '<div style="font-size:12px;color:var(--red);padding:8px 0;">Erreur : ' +
      _escHtml(e.message || String(e)) +
      '</div>';
    return;
  }
  if (!_cvEtat.annee) _cvEtat.annee = new Date().getFullYear();
  _cvRendre();
}
