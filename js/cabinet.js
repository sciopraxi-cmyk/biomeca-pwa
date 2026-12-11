// Cabinet de groupe (lot 2) — fenêtre « Mon cabinet », contrôle d'accès à la connexion.
// Script classique chargé AVANT biomeca.js (fonctions appelées plus tard) (utilise authFetch, SUPA_URL, supa, loadPwaSession, clearPwaSession, pwaUser).
// Les fonctions pures sont exposées sur `Cabinet` et testées sous Vitest (tests/cabinet-interface.test.mjs).
// Un compte sans cabinet (cabinet_mes_droits() = null) ne voit RIEN de ce module : comportement historique.
// Les règles (propriétaire seul, sièges, quota) sont appliquées par la base ; l'écran ne fait que les refléter.
(function (g) {
  'use strict';

  var LIBELLE_ROLE = {
    proprietaire: 'Propriétaire',
    titulaire: 'Titulaire',
    collaborateur: 'Collaborateur',
    remplacant: 'Remplaçant',
  };
  var MESSAGES = {
    reserve_proprietaire: 'Seul le propriétaire du cabinet peut faire cette action.',
    sieges_complets: 'Tous les sièges de votre formule sont déjà pris.',
    remplacants_complets: 'Le nombre de remplaçants inclus dans votre formule est atteint.',
    titulaire_seul_sans_autre_titulaire:
      'Un titulaire seul n\u2019a pas d\u2019autre titulaire : invitez un collaborateur ou un remplaçant.',
    quota_remplacant_atteint:
      'Ce remplaçant a atteint ses 12 semaines d\u2019accès sur l\u2019année écoulée.',
    proprietaire_non_modifiable: 'L\u2019accès du propriétaire ne peut pas être fermé.',
    membre_inconnu: 'Personne introuvable dans ce cabinet.',
    role_invalide: 'Rôle invalide.',
    adresse_invalide: 'Adresse e-mail invalide.',
    invitation_indisponible:
      'L\u2019invitation n\u2019a pas pu partir. Réessayez dans quelques minutes ; l\u2019accès est resté fermé.',
    indisponible: 'Service momentanément indisponible. Réessayez dans quelques instants.',
  };
  var MSG_NEUTRE = 'Si cette adresse est éligible, une invitation vient d\u2019être envoyée.';
  var MSG_ACCES_FERME = 'Votre accès est actuellement fermé, contactez le titulaire.';

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function messageErreur(code) {
    return MESSAGES[code] || MESSAGES.indisponible;
  }

  function libelleCabinet(d) {
    if (!d) return '';
    var t = d.type === 'scm' ? 'SCM' : 'Titulaire seul';
    return t + ' · formule ' + d.taille + ' personnes';
  }

  // Statut d'accès affiché dans la liste.
  function statutAcces(m) {
    if (m.role === 'proprietaire') return { texte: 'Ouvert', ouvert: true };
    if (m.acces_ouvert)
      return { texte: m.user_id ? 'Ouvert' : 'Ouvert · invitation envoyée', ouvert: true };
    return { texte: m.user_id ? 'Fermé' : 'Inscrit · accès fermé', ouvert: false };
  }

  // Rôles proposés à l'invitation : un titulaire seul n'a pas d'autre titulaire ; les places pleines sont retirées.
  function rolesProposes(droits) {
    if (!droits || !droits.sieges) return [];
    var s = droits.sieges,
      r = [];
    if (droits.type === 'scm' && s.cliniques_utilises < s.cliniques_max) r.push('titulaire');
    if (s.cliniques_utilises < s.cliniques_max) r.push('collaborateur');
    if (s.remplacants_utilises < s.remplacants_max) r.push('remplacant');
    return r;
  }

  function htmlQuota(q) {
    if (!q) return '';
    var alerte = q.alerte
      ? ' <span style="color:var(--red);font-weight:600;">⚠ proche du maximum</span>'
      : '';
    return (
      '<div style="font-size:11px;color:var(--mut);margin-top:2px;">Accès utilisés sur 12 mois : ' +
      esc(q.jours_utilises) +
      ' / ' +
      esc(q.quota_jours) +
      ' jours' +
      alerte +
      '</div>'
    );
  }

  // Liste du propriétaire. membres : lignes de cabinet_membres (+ champ jours pour les remplaçants).
  function htmlMembres(membres) {
    if (!membres || !membres.length)
      return '<div style="font-size:12px;color:var(--mut);">Aucun membre.</div>';
    return membres
      .map(function (m) {
        var st = statutAcces(m);
        var bouton =
          m.role === 'proprietaire'
            ? ''
            : '<button onclick="cabinetBasculer(\'' +
              esc(m.id) +
              "'," +
              (st.ouvert ? 'false' : 'true') +
              ')" ' +
              'style="background:var(--bg);border:1px solid var(--bord);color:' +
              (st.ouvert ? 'var(--red)' : 'var(--blue)') +
              ';padding:6px 10px;border-radius:8px;font-size:12px;cursor:pointer;white-space:nowrap;">' +
              (st.ouvert ? 'Fermer l\u2019accès' : 'Ouvrir l\u2019accès') +
              '</button>';
        var quota =
          m.role === 'remplacant' && m.jours != null
            ? htmlQuota({
                jours_utilises: m.jours,
                quota_jours: m.quota_jours,
                alerte: m.jours >= Math.ceil(m.quota_jours * 0.75),
              })
            : '';
        return (
          '<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 0;border-top:1px solid var(--bord);">' +
          '<div style="min-width:0;"><div style="font-size:13px;color:var(--txt);word-break:break-all;">' +
          esc(m.email) +
          '</div>' +
          '<div style="font-size:11px;color:var(--mut);">' +
          esc(LIBELLE_ROLE[m.role] || m.role) +
          ' · ' +
          '<span style="color:' +
          (st.ouvert ? 'var(--blue)' : 'var(--mut)') +
          ';">' +
          esc(st.texte) +
          '</span></div>' +
          quota +
          '</div>' +
          bouton +
          '</div>'
        );
      })
      .join('');
  }

  function htmlFormulaire(droits) {
    var roles = rolesProposes(droits);
    if (!roles.length) {
      return '<div style="font-size:12px;color:var(--mut);margin-top:10px;">Tous les sièges de votre formule sont pris.</div>';
    }
    var opts = roles
      .map(function (r) {
        return '<option value="' + r + '">' + esc(LIBELLE_ROLE[r]) + '</option>';
      })
      .join('');
    return (
      '<div style="margin-top:14px;border-top:1px solid var(--bord);padding-top:12px;">' +
      '<div style="font-size:11px;color:var(--mut);margin-bottom:8px;text-transform:uppercase;letter-spacing:0.5px;">Inscrire une personne</div>' +
      '<input id="cab-email" type="email" class="inp" placeholder="Adresse e-mail" autocomplete="off" style="width:100%;margin-bottom:8px;font-size:13px;"/>' +
      '<select id="cab-role" class="inp" style="width:100%;margin-bottom:8px;font-size:13px;">' +
      opts +
      '</select>' +
      '<label style="display:flex;gap:8px;align-items:flex-start;font-size:12px;color:var(--txt);margin-bottom:8px;cursor:pointer;">' +
      '<input id="cab-ouvrir" type="checkbox" checked style="margin-top:2px;"/>' +
      '<span>Ouvrir l\u2019accès et envoyer l\u2019invitation maintenant<br/><span style="color:var(--mut);">La personne choisit elle-même son mot de passe.</span></span></label>' +
      '<button onclick="cabinetInscrire()" style="width:100%;background:var(--blue);color:#fff;border:none;padding:9px;border-radius:8px;font-size:13px;font-weight:600;cursor:pointer;">Inscrire</button>' +
      '</div>'
    );
  }

  // Contenu complet de la fenêtre. membres = null pour un non-propriétaire.
  function htmlFenetre(droits, membres) {
    var h =
      '<div style="font-size:12px;color:var(--mut);margin-bottom:10px;">' +
      esc(libelleCabinet(droits)) +
      '</div>';
    h +=
      '<div style="background:var(--bg);border-radius:10px;padding:10px 12px;font-size:12px;color:var(--txt);margin-bottom:12px;">' +
      'Pour l\u2019instant, chaque praticien garde sa propre base de patients : le partage de la patientèle du cabinet arrive avec la prochaine étape technique.</div>';
    if (droits.peut_administrer) {
      var s = droits.sieges;
      h +=
        '<div style="font-size:12px;color:var(--txt);margin-bottom:6px;">Places cliniques : <b>' +
        esc(s.cliniques_utilises) +
        ' / ' +
        esc(s.cliniques_max) +
        '</b> · Remplaçants : <b>' +
        esc(s.remplacants_utilises) +
        ' / ' +
        esc(s.remplacants_max) +
        '</b></div>';
      h += htmlMembres(membres);
      h += htmlFormulaire(droits);
    } else {
      h +=
        '<div style="font-size:13px;color:var(--txt);">Votre rôle : <b>' +
        esc(LIBELLE_ROLE[droits.role] || droits.role) +
        '</b></div>';
      h += htmlQuota(droits.quota);
      h +=
        '<div style="font-size:12px;color:var(--mut);margin-top:8px;">La gestion des accès est réservée au propriétaire du cabinet.</div>';
    }
    h += '<div id="cab-msg" style="font-size:12px;margin-top:10px;"></div>';
    return h;
  }

  // ─── Réseau / écran (navigateur seulement) ───
  var _droits = null;
  var _timer = null;

  async function rpc(nom, args) {
    var res = await authFetch(SUPA_URL + '/rest/v1/rpc/' + nom, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(args || {}),
    });
    if (!res.ok) throw new Error('rpc ' + nom + ' ' + res.status);
    return res.json();
  }

  // Lit les droits ; en cas d'erreur réseau on garde l'état connu (jamais de blocage sur une panne).
  async function lireDroits() {
    try {
      _droits = await rpc('cabinet_mes_droits');
      return { ok: true, droits: _droits };
    } catch (e) {
      return { ok: false, droits: _droits };
    }
  }

  function afficherAccesFerme() {
    try {
      if (_timer) clearInterval(_timer);
    } catch (e) {
      /* rien */
    }
    _timer = null;
    // Déconnexion silencieuse (pas de confirmation : la personne n'a plus l'accès).
    var tok = null,
      rt = null;
    try {
      var s = loadPwaSession();
      tok = s.token;
      rt = s.refreshToken;
    } catch (e) {
      /* rien */
    }
    var fin = function () {
      try {
        clearPwaSession();
      } catch (e) {
        /* rien */
      }
      try {
        pwaUser = null;
        patients = [];
        praticiens = [];
        currentPatient = null;
      } catch (e) {
        /* rien */
      }
      var app = document.getElementById('biomeca-app');
      if (app) app.style.display = 'none';
      if (typeof lpVue === 'function') lpVue('praticien'); // la page de connexion, pas l'accueil à deux pancartes
      var lg = document.getElementById('pwa-login');
      if (lg) lg.style.display = 'flex';
      var err = document.getElementById('pwa-login-err');
      if (err) {
        err.textContent = MSG_ACCES_FERME;
        err.style.display = 'block';
      }
      var btn = document.getElementById('pwa-login-btn');
      if (btn) {
        btn.disabled = false;
        btn.textContent = 'Se connecter';
      }
    };
    if (tok) {
      Promise.resolve(supa.signOut(tok, rt))
        .catch(function () {})
        .then(fin);
    } else {
      fin();
    }
  }

  // Appelé au début de onPwaLoginSuccess : false = accès fermé (déjà déconnecté, message affiché).
  async function verifierAcces() {
    var r = await lireDroits();
    if (r.ok && r.droits && r.droits.acces_ouvert === false) {
      afficherAccesFerme();
      return false;
    }
    if (r.ok && r.droits && !_timer) {
      // Un accès fermé pendant une séance prend effet au plus tard dans 10 minutes.
      _timer = setInterval(
        async function () {
          var x = await lireDroits();
          if (x.ok && x.droits && x.droits.acces_ouvert === false) afficherAccesFerme();
        },
        10 * 60 * 1000
      );
    }
    return true;
  }

  // Bloc « Mon cabinet » de la fenêtre Mon compte : inséré par le script, seulement pour un compte lié à un cabinet.
  function rendreBloc() {
    var cab = document.getElementById('mc-cabinet');
    var ancre = cab && cab.parentElement;
    if (!ancre || !ancre.parentElement) return;
    var ex = document.getElementById('mc-cabinet-groupe');
    if (ex) ex.remove();
    if (!_droits || _droits.acces_ouvert !== true) return;
    var bloc = document.createElement('div');
    bloc.id = 'mc-cabinet-groupe';
    bloc.style.cssText = 'background:var(--bg);border-radius:10px;padding:14px;margin-bottom:16px;';
    bloc.innerHTML =
      '<div style="font-size:11px;color:var(--mut);margin-bottom:8px;text-transform:uppercase;letter-spacing:0.5px;">Mon cabinet</div>' +
      '<div style="font-size:13px;color:var(--txt);">' +
      esc(libelleCabinet(_droits)) +
      ' · ' +
      esc(LIBELLE_ROLE[_droits.role] || _droits.role) +
      '</div>' +
      '<button onclick="cabinetOuvrirFenetre()" style="margin-top:10px;width:100%;background:var(--blue);color:#fff;border:none;padding:9px;border-radius:8px;font-size:13px;font-weight:600;cursor:pointer;">' +
      (_droits.peut_administrer ? 'Gérer les accès du cabinet' : 'Voir mon accès') +
      '</button>';
    ancre.parentElement.insertBefore(bloc, ancre);
  }

  async function chargerMembres() {
    var res = await authFetch(
      SUPA_URL +
        '/rest/v1/cabinet_membres?select=id,email,role,acces_ouvert,user_id,quota_jours&order=created_at.asc'
    );
    if (!res.ok) throw new Error('membres ' + res.status);
    var membres = await res.json();
    var ordre = { proprietaire: 0, titulaire: 1, collaborateur: 2, remplacant: 3 };
    membres.sort(function (a, b) {
      return ordre[a.role] - ordre[b.role];
    });
    for (var i = 0; i < membres.length; i++) {
      if (membres[i].role === 'remplacant') {
        try {
          membres[i].jours = await rpc('cabinet_jours_utilises', { p_membre: membres[i].id });
        } catch (e) {
          membres[i].jours = null;
        }
      }
    }
    return membres;
  }

  function fenetre() {
    var f = document.getElementById('modal-cabinet');
    if (f) return f;
    f = document.createElement('div');
    f.id = 'modal-cabinet';
    f.className = 'page-claire';
    f.style.cssText =
      'display:none;position:fixed;inset:0;background:rgba(0,0,0,0.5);z-index:10001;align-items:center;justify-content:center;';
    f.innerHTML =
      '<div style="background:var(--card);border-radius:16px;padding:24px;width:92%;max-width:520px;max-height:90vh;overflow-y:auto;">' +
      '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:12px;">' +
      '<div style="font-size:16px;font-weight:700;color:var(--blue);">🏥 Mon cabinet</div>' +
      '<button onclick="cabinetFermerFenetre()" style="background:none;border:none;font-size:20px;cursor:pointer;color:var(--mut);">×</button></div>' +
      '<div id="cab-contenu"></div></div>';
    document.body.appendChild(f);
    return f;
  }

  async function actualiserFenetre(message) {
    var r = await lireDroits();
    var zone = document.getElementById('cab-contenu');
    if (!zone) return;
    if (!r.ok || !r.droits || r.droits.acces_ouvert !== true) {
      zone.innerHTML =
        '<div style="font-size:13px;color:var(--red);">' +
        esc(messageErreur('indisponible')) +
        '</div>';
      return;
    }
    var membres = null;
    if (r.droits.peut_administrer) {
      try {
        membres = await chargerMembres();
      } catch (e) {
        membres = [];
      }
    }
    zone.innerHTML = htmlFenetre(r.droits, membres);
    if (message) montrerMessage(message.texte, message.ok);
  }

  function montrerMessage(texte, ok) {
    var m = document.getElementById('cab-msg');
    if (!m) return;
    m.textContent = texte;
    m.style.color = ok ? 'var(--blue)' : 'var(--red)';
  }

  async function appelerFonction(corps) {
    var res = await authFetch(SUPA_URL + '/functions/v1/cabinet-membres', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(corps),
    });
    var data = await res.json().catch(function () {
      return {};
    });
    return { ok: res.ok && data && data.ok, data: data || {} };
  }

  g.cabinetOuvrirFenetre = async function () {
    fenetre().style.display = 'flex';
    var zone = document.getElementById('cab-contenu');
    if (zone) zone.innerHTML = '<div style="font-size:12px;color:var(--mut);">Chargement…</div>';
    await actualiserFenetre();
  };
  g.cabinetFermerFenetre = function () {
    var f = document.getElementById('modal-cabinet');
    if (f) f.style.display = 'none';
  };
  g.cabinetInscrire = async function () {
    var email = (document.getElementById('cab-email') || {}).value || '';
    var role = (document.getElementById('cab-role') || {}).value;
    var ouvrir = !!(document.getElementById('cab-ouvrir') || {}).checked;
    if (!email.trim()) {
      montrerMessage(messageErreur('adresse_invalide'), false);
      return;
    }
    montrerMessage('Envoi…', true);
    try {
      var r = await appelerFonction({
        action: 'inviter',
        email: email.trim(),
        role: role,
        ouvrir: ouvrir,
      });
      if (r.ok) {
        await actualiserFenetre({ texte: r.data.message || 'Personne inscrite.', ok: true });
      } else {
        montrerMessage(messageErreur(r.data.error), false);
      }
    } catch (e) {
      montrerMessage(messageErreur('indisponible'), false);
    }
  };
  g.cabinetBasculer = async function (membreId, ouvert) {
    montrerMessage('Mise à jour…', true);
    try {
      var r = await appelerFonction({ action: 'acces', membre_id: membreId, ouvert: !!ouvert });
      if (r.ok) {
        var txt = ouvert ? r.data.message || 'Accès ouvert.' : 'Accès fermé.';
        if (ouvert && r.data.alerte_quota)
          txt += ' Attention : ce remplaçant approche de ses 12 semaines d\u2019accès.';
        if (ouvert && r.data.droits_herites === false)
          txt +=
            ' Votre abonnement n\u2019est pas actif : cette personne n\u2019aura pas d\u2019accès complet.';
        await actualiserFenetre({ texte: txt, ok: true });
      } else {
        montrerMessage(messageErreur(r.data.error), false);
      }
    } catch (e) {
      montrerMessage(messageErreur('indisponible'), false);
    }
  };
  g.cabinetVerifierAcces = verifierAcces;
  g.cabinetRendreBloc = function () {
    lireDroits().then(rendreBloc);
    rendreBloc();
  };

  g.Cabinet = {
    htmlFenetre: htmlFenetre,
    htmlMembres: htmlMembres,
    statutAcces: statutAcces,
    rolesProposes: rolesProposes,
    messageErreur: messageErreur,
    libelleCabinet: libelleCabinet,
    MSG_ACCES_FERME: MSG_ACCES_FERME,
    MSG_NEUTRE: MSG_NEUTRE,
  };
})(typeof window !== 'undefined' ? window : globalThis);
