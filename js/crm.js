// ═════════════════════════════════════════════════════════════════
// Onglet « 👥 CRM » — clients de la SOCIÉTÉ Verticy (lot C). Administrateur seul (contact@verticy.fr).
// Sources : clients_verticy + paiements_verticy (RLS admin seul, lot B) + liste des comptes (admin-users `list`).
// Aucune donnée patient. Doit être chargé APRÈS js/biomeca.js et js/admin.js (authFetch, SUPA_URL, _escHtml, adminListUsers).
// ═════════════════════════════════════════════════════════════════

const CRM_FORMULES = {
  formule_1: 'Essentiel',
  formule_2: 'Sport',
  formule_3: 'Duo',
  formule_4: 'Duo Sport',
  formule_5: 'Intégral',
};
const CRM_ENGAGEMENTS = {
  sans: 'sans engagement',
  '1_an': 'engagement 12 mois',
  admin_gratuit: 'gratuit (admin)',
};
const CRM_TYPES = {
  abonnement: 'Abonnement',
  mise_en_service: 'Mise en service',
  remboursement: 'Remboursement',
};
// Coordonnées modifiables par l'administrateur : exactement les colonnes de clients_verticy autorisées en écriture utile.
const CRM_CHAMPS = [
  'nom',
  'adresse',
  'code_postal',
  'ville',
  'pays',
  'telephone',
  'siret',
  'tva_intracom',
];

let _crmLignes = [];
let _crmPaiements = [];
let _crmFactures = [];
let _crmFiltre = '';
let _crmOuvert = null;

function _crmEuros(cents) {
  const n = Math.round(Number(cents) || 0);
  const s = Math.abs(n);
  return (n < 0 ? '-' : '') + Math.floor(s / 100) + ',' + String(s % 100).padStart(2, '0');
}

function _crmDate(iso) {
  return iso ? String(iso).slice(0, 10) : '';
}

function _crmLibelleFormule(f) {
  return f ? CRM_FORMULES[f] || f : '';
}

// Fusionne : une ligne par client = fiche clients_verticy (si elle existe) + compte (user_data) + totaux des paiements.
// Un compte qui a une formule ou une licence mais pas encore de fiche apparaît quand même (fiche à créer).
// Montants nets = paiements (abonnement + mise en service) − remboursements. Les lignes « mode test » sont comptées à part.
function crmFusionner(clients, paiements, users) {
  const parUser = new Map();
  const parEmail = new Map();
  for (const u of users || []) {
    if (u.id) parUser.set(u.id, u);
    if (u.email) parEmail.set(String(u.email).toLowerCase(), u);
  }
  const lignes = [];
  const vus = new Set();
  const totauxDe = (clientId, email) => {
    const mien = (paiements || []).filter(
      (p) =>
        (clientId && p.client_id === clientId) ||
        (!p.client_id && email && String(p.email || '').toLowerCase() === email)
    );
    let net = 0;
    let netTest = 0;
    for (const p of mien) {
      const v = p.type === 'remboursement' ? -p.montant_ttc_cents : p.montant_ttc_cents;
      if (p.mode_test) netTest += v;
      else net += v;
    }
    return { nb: mien.length, net, netTest };
  };
  for (const c of clients || []) {
    const email = String(c.email || '').toLowerCase();
    const u = (c.user_id && parUser.get(c.user_id)) || parEmail.get(email) || null;
    if (u) vus.add(u.id);
    const t = totauxDe(c.id, email);
    lignes.push({
      cle: 'c:' + c.id,
      client_id: c.id,
      user_id: c.user_id || (u && u.id) || null,
      email: c.email,
      nom: c.nom || '',
      adresse: c.adresse || '',
      code_postal: c.code_postal || '',
      ville: c.ville || '',
      pays: c.pays || '',
      telephone: c.telephone || '',
      siret: c.siret || '',
      tva_intracom: c.tva_intracom || '',
      stripe_customer_id: c.stripe_customer_id || (u && u.stripe_customer_id) || '',
      formule: u ? u.formule || '' : '',
      engagement: u ? u.engagement || '' : '',
      date_debut: u ? _crmDate(u.date_debut_abonnement) : '',
      licence_payee: !!(u && u.licence_payee),
      cree_le: _crmDate(c.created_at),
      nb_paiements: t.nb,
      total_net_cents: t.net,
      total_net_test_cents: t.netTest,
      fiche: true,
    });
  }
  for (const u of users || []) {
    if (vus.has(u.id) || !(u.formule || u.licence_payee)) continue;
    const email = String(u.email || '').toLowerCase();
    const t = totauxDe(null, email);
    lignes.push({
      cle: 'u:' + u.id,
      client_id: null,
      user_id: u.id,
      email: u.email,
      nom: '',
      adresse: '',
      code_postal: '',
      ville: '',
      pays: '',
      telephone: '',
      siret: '',
      tva_intracom: '',
      stripe_customer_id: u.stripe_customer_id || '',
      formule: u.formule || '',
      engagement: u.engagement || '',
      date_debut: _crmDate(u.date_debut_abonnement),
      licence_payee: !!u.licence_payee,
      cree_le: _crmDate(u.created_at),
      nb_paiements: t.nb,
      total_net_cents: t.net,
      total_net_test_cents: t.netTest,
      fiche: false,
    });
  }
  lignes.sort((a, b) => String(a.email).localeCompare(String(b.email)));
  return lignes;
}

function crmStatut(l) {
  return l.formule ? 'Actif' : 'Sans abonnement';
}

function crmFiltrer(lignes, texte) {
  const q = String(texte || '')
    .trim()
    .toLowerCase();
  if (!q) return lignes;
  return lignes.filter((l) =>
    [l.email, l.nom, l.ville, l.telephone, l.siret, l.stripe_customer_id].some((v) =>
      String(v || '')
        .toLowerCase()
        .includes(q)
    )
  );
}

// ── Export CSV (séparateur « ; », virgule décimale, BOM UTF-8 pour Excel, jamais de formule interprétée) ──
function _crmCsvCellule(v) {
  let s = String(v ?? '');
  // Un montant négatif (« -183,33 ») est un nombre, jamais une formule : on le laisse tel quel (même règle que le CSV des ventes).
  if (/^-\d+,\d{2}$/.test(s)) return s;
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[";\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
function _crmCsv(entete, lignes) {
  return (
    '\ufeff' +
    [entete]
      .concat(lignes)
      .map((l) => l.map(_crmCsvCellule).join(';'))
      .join('\r\n') +
    '\r\n'
  );
}

function crmCsvClients(lignes) {
  const entete = [
    'E-mail',
    'Nom',
    'Adresse',
    'Code postal',
    'Ville',
    'Pays',
    'Téléphone',
    'SIRET',
    'TVA intracommunautaire',
    'Identifiant client Stripe',
    'Formule',
    'Engagement',
    "Début d'abonnement",
    'Statut',
    'Licence payée',
    'Nb paiements',
    'Total net réel (EUR TTC)',
    'Total net test (EUR TTC)',
    'Client créé le',
  ];
  return _crmCsv(
    entete,
    lignes.map((l) => [
      l.email,
      l.nom,
      l.adresse,
      l.code_postal,
      l.ville,
      l.pays,
      l.telephone,
      l.siret,
      l.tva_intracom,
      l.stripe_customer_id,
      _crmLibelleFormule(l.formule),
      CRM_ENGAGEMENTS[l.engagement] || l.engagement,
      l.date_debut,
      crmStatut(l),
      l.licence_payee ? 'oui' : 'non',
      l.nb_paiements,
      _crmEuros(l.total_net_cents),
      _crmEuros(l.total_net_test_cents),
      l.cree_le,
    ])
  );
}

// Une ligne par paiement/remboursement (montants en EUR, les remboursements en négatif).
function crmCsvPaiements(paiements, clientsParId) {
  const entete = [
    'Date',
    'Type',
    'E-mail',
    'Client',
    'Formule',
    'Engagement',
    'TTC (EUR)',
    'HT (EUR)',
    'TVA (EUR)',
    'Mode',
    'Référence Stripe',
  ];
  return _crmCsv(
    entete,
    (paiements || []).map((p) => {
      const signe = p.type === 'remboursement' ? -1 : 1;
      const c = clientsParId && p.client_id ? clientsParId[p.client_id] : null;
      return [
        _crmDate(p.paye_le),
        CRM_TYPES[p.type] || p.type,
        p.email || '',
        c ? c.nom || '' : '',
        _crmLibelleFormule(p.formule),
        CRM_ENGAGEMENTS[p.engagement] || p.engagement || '',
        _crmEuros(signe * p.montant_ttc_cents),
        _crmEuros(signe * p.montant_ht_cents),
        _crmEuros(signe * p.tva_cents),
        p.mode_test ? 'test' : 'réel',
        p.stripe_objet_id,
      ];
    })
  );
}

// Valide les coordonnées saisies avant écriture ; retourne { ok, valeurs } ou { ok:false, erreur }.
function crmValiderCoordonnees(saisie) {
  const v = {};
  for (const k of CRM_CHAMPS) {
    const brut = String((saisie && saisie[k]) ?? '').trim();
    v[k] = brut === '' ? null : brut;
  }
  if (v.pays === null) v.pays = 'FR';
  if (v.siret !== null) {
    v.siret = v.siret.replace(/\s+/g, '');
    if (!/^[0-9]{14}$/.test(v.siret))
      return { ok: false, erreur: 'Le SIRET doit comporter 14 chiffres.' };
  }
  const max = {
    nom: 200,
    adresse: 300,
    code_postal: 20,
    ville: 120,
    pays: 60,
    telephone: 30,
    tva_intracom: 20,
  };
  for (const k of Object.keys(max)) {
    if (v[k] !== null && v[k].length > max[k])
      return { ok: false, erreur: 'Champ « ' + k + ' » trop long.' };
  }
  if (v.pays.length < 2)
    return { ok: false, erreur: 'Le pays doit comporter au moins 2 caractères.' };
  return { ok: true, valeurs: v };
}

// ── Chargement (lecture par pages de 1000 : plafond PostgREST) ──
async function _crmLireTable(table, ordre) {
  const tout = [];
  for (let offset = 0; offset < 20000; offset += 1000) {
    const res = await authFetch(
      SUPA_URL + '/rest/v1/' + table + '?select=*&order=' + ordre + '&limit=1000&offset=' + offset
    );
    if (!res.ok) throw new Error(table + ' : ' + res.status);
    const page = await res.json();
    tout.push(...page);
    if (page.length < 1000) break;
  }
  return tout;
}

async function crmCharger() {
  const [clients, paiements, factures, rep] = await Promise.all([
    _crmLireTable('clients_verticy', 'created_at.desc'),
    _crmLireTable('paiements_verticy', 'paye_le.desc'),
    _crmLireTable('factures_verticy', 'created_at.desc'),
    adminListUsers(),
  ]);
  if (!rep || rep.ok === false) throw new Error('comptes : ' + ((rep && rep.error) || 'inconnu'));
  _crmPaiements = paiements;
  _crmFactures = factures;
  _crmLignes = crmFusionner(clients, paiements, rep.users || []);
}

// ── Factures Stripe (lot F2) ──
// Lien cliquable seulement si l'adresse commence par https:// ; sinon simple texte grisé.
function _crmLien(url, texte) {
  if (typeof url !== 'string' || !url.startsWith('https://')) return '';
  return (
    '<a href="' +
    _escHtml(url) +
    '" target="_blank" rel="noopener noreferrer" style="color:var(--blue);">' +
    _escHtml(texte) +
    '</a>'
  );
}

// ── Envoi à Pennylane (lot F1) ──
// État d'envoi de chaque facture + alerte visible + bouton « Renvoyer » (l'envoi lui-même se fait côté serveur, fonction pennylane-envoi).
const _CRM_PENNYLANE_ETATS = {
  a_envoyer: ['À envoyer', '#7f8c8d'],
  envoyee: ['Envoyée à Pennylane', '#1e8449'],
  en_erreur: ["Erreur d'envoi", '#c0392b'],
  abandonnee: ['Abandonnée : à traiter à la main', '#c0392b'],
  ignoree: ['Non envoyée (ancienne facture)', '#7f8c8d'],
};

function _crmHtmlPennylane(f) {
  const etat = _CRM_PENNYLANE_ETATS[f.pennylane_statut] || ['État inconnu', '#7f8c8d'];
  let h = _crmBadge(etat[0], etat[1]);
  if ((f.pennylane_statut === 'en_erreur' || f.pennylane_statut === 'abandonnee') && f.erreur)
    h +=
      '<div class="crm-pl-erreur" style="font-size:11px;color:var(--red);margin-top:3px;max-width:340px;">' +
      _escHtml(f.erreur) +
      '</div>';
  if (f.pennylane_statut === 'en_erreur' && f.pennylane_tentatives)
    h +=
      '<div style="font-size:11px;color:var(--mut);">Tentative ' +
      _escHtml(String(f.pennylane_tentatives)) +
      ' sur 8, reprise automatique</div>';
  if (
    f.pennylane_statut &&
    f.pennylane_statut !== 'envoyee' &&
    typeof f.id === 'string' &&
    /^[0-9a-f-]{36}$/i.test(f.id)
  )
    h +=
      ' <button class="crm-pl-renvoyer" data-id="' +
      _escHtml(f.id) +
      '" onclick="crmRenvoyerPennylane(this.dataset.id, this)" style="padding:2px 9px;font-size:11px;border-radius:10px;cursor:pointer;border:1px solid var(--blue);background:transparent;color:var(--blue);">Renvoyer</button>';
  return h;
}

// Résumé pour l'alerte : erreurs en cours, abandons, factures en attente depuis plus d'une heure (interrupteur coupé, jeton absent…).
function crmResumePennylane(factures, maintenant) {
  const t = maintenant == null ? Date.now() : maintenant;
  let erreurs = 0;
  let abandonnees = 0;
  let attente = 0;
  for (const f of factures || []) {
    if (f.pennylane_statut === 'en_erreur') erreurs++;
    else if (f.pennylane_statut === 'abandonnee') abandonnees++;
    else if (
      f.pennylane_statut === 'a_envoyer' &&
      f.created_at &&
      t - Date.parse(f.created_at) > 3600000
    )
      attente++;
  }
  return { erreurs, abandonnees, attente, total: erreurs + abandonnees + attente };
}

function crmHtmlBandeauPennylane(factures, maintenant) {
  const r = crmResumePennylane(factures, maintenant);
  if (!r.total) return '';
  const morceaux = [];
  if (r.erreurs) morceaux.push(r.erreurs + ' en erreur (reprise automatique)');
  if (r.abandonnees) morceaux.push(r.abandonnees + ' abandonnée(s) après 8 tentatives');
  if (r.attente)
    morceaux.push(r.attente + " en attente depuis plus d'une heure (envoi désactivé ?)");
  return (
    '<div id="crm-bandeau-pennylane" style="background:#fdecea;border:1px solid #c0392b;color:#7b241c;border-radius:8px;padding:9px 12px;font-size:12px;margin-bottom:10px;"><b>Factures non envoyées à Pennylane : ' +
    r.total +
    '</b> — ' +
    _escHtml(morceaux.join(' ; ')) +
    ". Ouvrez la fiche du client concerné (onglet CRM, bloc « Factures ») pour voir l'erreur et cliquer sur « Renvoyer ».</div>"
  );
}

async function crmRenvoyerPennylane(id, bouton) {
  if (!pwaUser?.isAdmin || typeof id !== 'string' || !/^[0-9a-f-]{36}$/i.test(id)) return;
  if (bouton) {
    bouton.disabled = true;
    bouton.textContent = 'Envoi…';
  }
  let message = '';
  try {
    const res = await authFetch(SUPA_URL + '/functions/v1/pennylane-envoi', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'renvoyer', id }),
    });
    const rep = await res.json().catch(() => ({}));
    if (!res.ok) message = 'Envoi impossible : ' + (rep.error || res.status);
    else if (rep.resultat === 'erreur')
      message = 'Pennylane a refusé : ' + (rep.detail || 'erreur');
    else if (rep.resultat === 'ignore')
      message = 'Non envoyée : ' + (rep.detail || "voir l'état de la facture");
  } catch (e) {
    message = 'Envoi impossible : ' + (e && e.message ? e.message : String(e));
  }
  try {
    _crmFactures = await _crmLireTable('factures_verticy', 'created_at.desc');
  } catch (_e) {
    /* liste conservée */
  }
  _crmRendre();
  if (message && typeof alert === 'function') alert(message);
}

function _crmHtmlFactures(l) {
  const mes = _crmFactures.filter((f) => l.client_id && f.client_id === l.client_id);
  const td = 'padding:5px 8px;font-size:12px;border-bottom:1px solid var(--bord);color:var(--txt);';
  const lignes = mes.length
    ? mes
        .map(
          (f) =>
            '<tr><td style="' +
            td +
            '">' +
            _escHtml(f.numero || 'sans numéro') +
            '</td><td style="' +
            td +
            '">' +
            _escHtml(_crmDate(f.emise_le)) +
            '</td><td style="' +
            td +
            'text-align:right;">' +
            _crmEuros(f.montant_ttc_cents) +
            ' €</td><td style="' +
            td +
            '">' +
            (_crmLien(f.pdf_url, 'PDF') ||
              '<span style="color:var(--mut);">PDF indisponible</span>') +
            ' ' +
            _crmLien(f.hosted_url, 'Page Stripe') +
            '</td><td style="' +
            td +
            '">' +
            (f.mode_test ? _crmBadge('test', '#8e44ad') : '') +
            '</td><td style="' +
            td +
            '">' +
            _crmHtmlPennylane(f) +
            '</td></tr>'
        )
        .join('')
    : '<tr><td colspan="6" style="' +
      td +
      'color:var(--mut);">Aucune facture enregistrée (seules les factures Stripe payées après la mise en service de cette fonction apparaissent ; un achat sans facture Stripe, comme la mise en service, n\'en a pas).</td></tr>';
  return (
    '<div class="stitle" style="margin-top:16px;">Factures</div>' +
    '<table id="crm-factures" style="width:100%;border-collapse:collapse;"><tbody>' +
    lignes +
    '</tbody></table>'
  );
}

// ── Affichage ──
function _crmBadge(texte, couleur) {
  return (
    '<span style="display:inline-block;padding:1px 8px;border-radius:10px;font-size:11px;font-weight:600;color:#fff;background:' +
    couleur +
    ';">' +
    _escHtml(texte) +
    '</span>'
  );
}

function _crmHtmlListe() {
  const lignes = crmFiltrer(_crmLignes, _crmFiltre);
  const th =
    'text-align:left;padding:6px 8px;font-size:11px;color:var(--mut);border-bottom:1px solid var(--bord);white-space:nowrap;';
  const td = 'padding:7px 8px;font-size:12px;border-bottom:1px solid var(--bord);color:var(--txt);';
  const corps = lignes.length
    ? lignes
        .map(
          (l) =>
            '<tr style="cursor:pointer;" onclick="crmOuvrir(\'' +
            _escHtml(l.cle) +
            '\')">' +
            '<td style="' +
            td +
            'font-weight:600;">' +
            _escHtml(l.email) +
            '</td>' +
            '<td style="' +
            td +
            '">' +
            _escHtml(l.nom || '—') +
            '</td>' +
            '<td style="' +
            td +
            '">' +
            _escHtml(l.ville || '—') +
            '</td>' +
            '<td style="' +
            td +
            '">' +
            _escHtml(_crmLibelleFormule(l.formule) || '—') +
            '</td>' +
            '<td style="' +
            td +
            '">' +
            _escHtml(l.date_debut || '—') +
            '</td>' +
            '<td style="' +
            td +
            '">' +
            (l.formule ? _crmBadge('Actif', '#2a7a4e') : _crmBadge('Sans abonnement', '#7f8c8d')) +
            '</td>' +
            '<td style="' +
            td +
            'text-align:right;white-space:nowrap;">' +
            _crmEuros(l.total_net_cents) +
            ' €' +
            (l.total_net_test_cents
              ? ' <span style="color:var(--mut);">(+' +
                _crmEuros(l.total_net_test_cents) +
                ' test)</span>'
              : '') +
            '</td>' +
            '<td style="' +
            td +
            '">' +
            (l.fiche ? '' : _crmBadge('fiche à créer', '#e67e22')) +
            '</td></tr>'
        )
        .join('')
    : '<tr><td colspan="8" style="' + td + 'color:var(--mut);">Aucun client.</td></tr>';
  return (
    '<div style="display:flex;gap:8px;align-items:center;margin-bottom:10px;flex-wrap:wrap;">' +
    '<input id="crm-recherche" class="inp" placeholder="Rechercher (e-mail, nom, ville, SIRET…)" value="' +
    _escHtml(_crmFiltre) +
    '" oninput="crmRechercher(this.value)" style="flex:1;min-width:220px;"/>' +
    '<div style="font-size:12px;color:var(--mut);">' +
    lignes.length +
    ' client(s)</div>' +
    '<button onclick="crmExporter()" style="background:var(--blue);color:#fff;border:none;padding:8px 16px;border-radius:8px;font-size:13px;font-weight:600;cursor:pointer;">⬇ Export</button>' +
    '<button onclick="crmExporterPaiements()" style="background:none;color:var(--blue);border:1px solid var(--blue);padding:8px 14px;border-radius:8px;font-size:13px;cursor:pointer;">⬇ Export des paiements</button></div>' +
    '<div style="overflow-x:auto;"><table style="width:100%;border-collapse:collapse;"><thead><tr>' +
    ['E-mail', 'Nom', 'Ville', 'Formule', 'Début', 'Statut', 'Total net TTC', '']
      .map((h) => '<th style="' + th + '">' + h + '</th>')
      .join('') +
    '</tr></thead><tbody>' +
    corps +
    '</tbody></table></div>'
  );
}

function _crmChamp(id, libelle, valeur, large) {
  return (
    '<div style="' +
    (large ? 'grid-column:1 / -1;' : '') +
    '"><label style="font-size:11px;color:var(--mut);">' +
    libelle +
    '</label>' +
    '<input id="crm-f-' +
    id +
    '" class="inp" value="' +
    _escHtml(valeur) +
    '" style="width:100%;"/></div>'
  );
}

function _crmHtmlFiche(l) {
  const mes = _crmPaiements.filter(
    (p) =>
      (l.client_id && p.client_id === l.client_id) ||
      (!p.client_id && String(p.email || '').toLowerCase() === String(l.email).toLowerCase())
  );
  const td = 'padding:5px 8px;font-size:12px;border-bottom:1px solid var(--bord);color:var(--txt);';
  const histo = mes.length
    ? mes
        .map(
          (p) =>
            '<tr><td style="' +
            td +
            '">' +
            _escHtml(_crmDate(p.paye_le)) +
            '</td><td style="' +
            td +
            '">' +
            _escHtml(CRM_TYPES[p.type] || p.type) +
            '</td><td style="' +
            td +
            '">' +
            _escHtml(_crmLibelleFormule(p.formule) || '—') +
            '</td><td style="' +
            td +
            'text-align:right;">' +
            _crmEuros((p.type === 'remboursement' ? -1 : 1) * p.montant_ttc_cents) +
            ' €</td><td style="' +
            td +
            '">' +
            (p.mode_test ? _crmBadge('test', '#8e44ad') : '') +
            '</td></tr>'
        )
        .join('')
    : '<tr><td colspan="5" style="' +
      td +
      'color:var(--mut);">Aucun paiement enregistré.</td></tr>';
  const formulaire = l.fiche
    ? '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:10px;">' +
      _crmChamp('nom', 'Nom ou raison sociale', l.nom, true) +
      _crmChamp('adresse', 'Adresse', l.adresse, true) +
      _crmChamp('code_postal', 'Code postal', l.code_postal) +
      _crmChamp('ville', 'Ville', l.ville) +
      _crmChamp('pays', 'Pays', l.pays) +
      _crmChamp('telephone', 'Téléphone', l.telephone) +
      _crmChamp('siret', 'SIRET (14 chiffres)', l.siret) +
      _crmChamp('tva_intracom', 'N° TVA intracommunautaire', l.tva_intracom) +
      '</div><div id="crm-msg" style="font-size:12px;margin-top:8px;"></div>' +
      '<button onclick="crmEnregistrer()" style="margin-top:8px;background:var(--blue);color:#fff;border:none;padding:8px 16px;border-radius:8px;font-size:13px;font-weight:600;cursor:pointer;">Enregistrer les coordonnées</button>'
    : '<div style="margin-top:10px;font-size:12px;color:var(--mut);">Ce compte n\'a pas encore de fiche client (aucun paiement reçu par le webhook).</div>' +
      '<div id="crm-msg" style="font-size:12px;margin-top:8px;"></div>' +
      '<button onclick="crmCreerFiche()" style="margin-top:8px;background:var(--blue);color:#fff;border:none;padding:8px 16px;border-radius:8px;font-size:13px;font-weight:600;cursor:pointer;">Créer la fiche client</button>';
  const ligne = (k, v) =>
    '<div style="font-size:12px;color:var(--txt);"><span style="color:var(--mut);">' +
    k +
    ' : </span>' +
    _escHtml(v || '—') +
    '</div>';
  return (
    '<div class="card" style="margin-top:12px;"><div style="display:flex;align-items:center;gap:8px;">' +
    '<div class="stitle" style="flex:1;margin:0;">' +
    _escHtml(l.email) +
    '</div>' +
    '<button onclick="crmFermer()" style="background:none;border:none;color:var(--mut);font-size:18px;cursor:pointer;">✕</button></div>' +
    '<div style="display:grid;grid-template-columns:1fr 1fr;gap:4px 16px;margin-top:8px;">' +
    ligne('Formule', _crmLibelleFormule(l.formule)) +
    ligne('Engagement', CRM_ENGAGEMENTS[l.engagement] || l.engagement) +
    ligne("Début d'abonnement", l.date_debut) +
    ligne('Licence payée', l.licence_payee ? 'oui' : 'non') +
    ligne('Client Stripe', l.stripe_customer_id) +
    ligne('Client depuis', l.cree_le) +
    '</div>' +
    formulaire +
    '<div class="stitle" style="margin-top:16px;">Paiements et factures Stripe</div>' +
    '<div style="font-size:11px;color:var(--mut);margin-bottom:4px;">Les factures sont émises par Stripe ; les avoirs arrivent à un lot suivant.</div>' +
    '<table style="width:100%;border-collapse:collapse;"><tbody>' +
    histo +
    '</tbody></table>' +
    _crmHtmlFactures(l) +
    '</div>'
  );
}

function _crmRendre() {
  const el = document.getElementById('crm-contenu');
  if (!el) return;
  const ouvert = _crmLignes.find((l) => l.cle === _crmOuvert);
  const zone = document.getElementById('crm-liste');
  if (!zone) {
    el.innerHTML =
      '<div id="crm-bandeau"></div><div id="crm-liste"></div><div id="crm-fiche"></div>';
  }
  const bandeau = document.getElementById('crm-bandeau');
  if (bandeau) bandeau.innerHTML = crmHtmlBandeauPennylane(_crmFactures);
  const listeEl = document.getElementById('crm-liste');
  // Ne reconstruit pas la liste pendant la frappe dans la recherche (garde le focus).
  if (!(document.activeElement && document.activeElement.id === 'crm-recherche'))
    listeEl.innerHTML = _crmHtmlListe();
  document.getElementById('crm-fiche').innerHTML = ouvert ? _crmHtmlFiche(ouvert) : '';
}

async function renderCrmPage() {
  const el = document.getElementById('crm-contenu');
  if (!el) return;
  if (!pwaUser?.isAdmin) {
    el.innerHTML = '';
    return;
  }
  el.innerHTML =
    '<div style="font-size:12px;color:var(--mut);padding:8px 0;">Chargement des clients…</div>';
  try {
    await crmCharger();
  } catch (e) {
    el.innerHTML =
      '<div style="font-size:12px;color:var(--red);padding:8px 0;">Erreur : ' +
      _escHtml(e.message || String(e)) +
      '</div>';
    return;
  }
  _crmOuvert = null;
  _crmRendre();
}

function crmRechercher(texte) {
  _crmFiltre = texte;
  const listeEl = document.getElementById('crm-liste');
  if (listeEl) {
    const pos = document.getElementById('crm-recherche')?.selectionStart;
    listeEl.innerHTML = _crmHtmlListe();
    const champ = document.getElementById('crm-recherche');
    if (champ) {
      champ.focus();
      if (pos != null) champ.setSelectionRange(pos, pos);
    }
  }
}

function crmOuvrir(cle) {
  _crmOuvert = cle;
  _crmRendre();
  document.getElementById('crm-fiche')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function crmFermer() {
  _crmOuvert = null;
  _crmRendre();
}

function _crmMessage(texte, ok) {
  const m = document.getElementById('crm-msg');
  if (m) {
    m.style.color = ok ? '#2a7a4e' : '#e74c3c';
    m.textContent = texte;
  }
}

async function crmEnregistrer() {
  const l = _crmLignes.find((x) => x.cle === _crmOuvert);
  if (!l || !l.client_id) return;
  const saisie = {};
  for (const k of CRM_CHAMPS) saisie[k] = document.getElementById('crm-f-' + k)?.value;
  const r = crmValiderCoordonnees(saisie);
  if (!r.ok) return _crmMessage(r.erreur, false);
  const res = await authFetch(
    SUPA_URL + '/rest/v1/clients_verticy?id=eq.' + encodeURIComponent(l.client_id),
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Prefer: 'return=minimal' },
      body: JSON.stringify(r.valeurs),
    }
  );
  if (!res.ok) return _crmMessage("Échec de l'enregistrement (" + res.status + ').', false);
  Object.assign(l, {
    nom: r.valeurs.nom || '',
    adresse: r.valeurs.adresse || '',
    code_postal: r.valeurs.code_postal || '',
    ville: r.valeurs.ville || '',
    pays: r.valeurs.pays || '',
    telephone: r.valeurs.telephone || '',
    siret: r.valeurs.siret || '',
    tva_intracom: r.valeurs.tva_intracom || '',
  });
  _crmMessage('Coordonnées enregistrées.', true);
  const listeEl = document.getElementById('crm-liste');
  if (listeEl) listeEl.innerHTML = _crmHtmlListe();
}

async function crmCreerFiche() {
  const l = _crmLignes.find((x) => x.cle === _crmOuvert);
  if (!l || l.client_id) return;
  const res = await authFetch(SUPA_URL + '/rest/v1/clients_verticy', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Prefer: 'return=minimal' },
    body: JSON.stringify({
      email: String(l.email).toLowerCase(),
      user_id: l.user_id,
      stripe_customer_id: l.stripe_customer_id || null,
    }),
  });
  if (!res.ok) return _crmMessage('Échec de la création (' + res.status + ').', false);
  await renderCrmPage();
}

function _crmTelecharger(nom, texte) {
  const url = URL.createObjectURL(new Blob([texte], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = nom;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function crmExporter() {
  if (!pwaUser?.isAdmin) return;
  _crmTelecharger(
    'Verticy-clients-' + new Date().toISOString().slice(0, 10) + '.csv',
    crmCsvClients(crmFiltrer(_crmLignes, _crmFiltre))
  );
}

function crmExporterPaiements() {
  if (!pwaUser?.isAdmin) return;
  const parId = {};
  for (const l of _crmLignes) if (l.client_id) parId[l.client_id] = l;
  _crmTelecharger(
    'Verticy-paiements-' + new Date().toISOString().slice(0, 10) + '.csv',
    crmCsvPaiements(_crmPaiements, parId)
  );
}
