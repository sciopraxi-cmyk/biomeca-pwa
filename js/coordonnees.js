// Lot 1 « coordonnées obligatoires » — écran bloquant « Vos coordonnées » + bloc « Mes coordonnées » de Mon compte.
// Script classique chargé AVANT biomeca.js (utilise authFetch, SUPA_URL, pwaLogout, définis plus tard par biomeca.js).
// Les règles (champs obligatoires, SIRET, interrupteur) sont appliquées par le SERVEUR (Edge Function coordonnees-client) ;
// l'écran ne fait que les refléter. Interrupteur serveur éteint => `obligatoire` faux => l'écran ne s'impose à personne.
// Panne réseau / hors connexion => on laisse passer (le serveur refuse de toute façon l'essai et le paiement sans coordonnées).
(function (g) {
  'use strict';

  var PAYS = [
    ['FR', 'France'],
    ['BE', 'Belgique'],
    ['CH', 'Suisse'],
    ['LU', 'Luxembourg'],
    ['MC', 'Monaco'],
  ];
  var CHAMPS = [
    ['prenom', 'Prénom', 'text'],
    ['nom_famille', 'Nom', 'text'],
    ['raison_sociale', 'Raison sociale', 'text'],
    ['adresse', 'Adresse', 'text'],
    ['code_postal', 'Code postal', 'text'],
    ['ville', 'Ville', 'text'],
    ['telephone', 'Téléphone', 'tel'],
    ['siret', 'SIRET (14 chiffres)', 'text'],
    ['tva_intracom', 'N° de TVA intracommunautaire (facultatif)', 'text'],
  ];
  var MSG_INDISPO = 'Service momentanément indisponible. Réessayez dans quelques instants.';

  function appeler(corps) {
    return authFetch(SUPA_URL + '/functions/v1/coordonnees-client', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(corps),
    });
  }

  // Lecture : { ok, obligatoire, completes, donnees } ou null si indisponible.
  async function lire() {
    try {
      var res = await appeler({ action: 'lire' });
      if (!res.ok) return null;
      var d = await res.json();
      return d && d.ok ? d : null;
    } catch (e) {
      return null;
    }
  }

  function el(tag, style, texte) {
    var n = document.createElement(tag);
    if (style) n.style.cssText = style;
    if (texte != null) n.textContent = texte;
    return n;
  }

  var STYLE_INP =
    'width:100%;box-sizing:border-box;font-size:14px;padding:9px 11px;border:1px solid var(--dim);border-radius:8px;background:var(--bg);color:var(--txt);';

  // Construit la fenêtre (bloquante ou non) ; résout { ok:true } après enregistrement, { ok:false } si fermée.
  function ouvrirFenetre(donnees, bloquant) {
    return new Promise(function (resoudre) {
      var ancienne = document.getElementById('modal-coordonnees');
      if (ancienne) ancienne.remove();
      var f = el(
        'div',
        'position:fixed;inset:0;background:rgba(0,0,0,0.55);z-index:20000;display:flex;align-items:center;justify-content:center;'
      );
      f.id = 'modal-coordonnees';
      f.className = 'page-claire';
      var carte = el(
        'div',
        'background:var(--card);border-radius:16px;padding:24px;width:92%;max-width:520px;max-height:92vh;overflow-y:auto;'
      );
      carte.appendChild(
        el(
          'div',
          'font-size:16px;font-weight:700;color:var(--blue);margin-bottom:6px;',
          'Vos coordonnées'
        )
      );
      carte.appendChild(
        el(
          'div',
          'font-size:13px;color:var(--mut);margin-bottom:14px;',
          bloquant
            ? 'Pour continuer, merci de renseigner vos coordonnées. Elles servent à votre facturation et au suivi de votre compte.'
            : 'Vos modifications sont enregistrées avec un historique.'
        )
      );

      var champs = {};
      var erreurs = {};
      var blocs = {};
      // Les champs courts se placent deux par deux pour que l'écran tienne sans trop défiler.
      function ligne(cle, libelle, noeud, parent) {
        var bloc = el('div', 'margin-bottom:10px;min-width:0;');
        bloc.appendChild(el('div', 'font-size:11px;color:var(--mut);margin-bottom:4px;', libelle));
        bloc.appendChild(noeud);
        var err = el('div', 'display:none;font-size:12px;color:var(--red);margin-top:3px;');
        bloc.appendChild(err);
        erreurs[cle] = err;
        champs[cle] = noeud;
        blocs[cle] = bloc;
        (parent || carte).appendChild(bloc);
        return bloc;
      }
      function paire() {
        var g2 = el('div', 'display:grid;grid-template-columns:1fr 1fr;gap:10px;');
        carte.appendChild(g2);
        return g2;
      }
      function champ(c, parent) {
        var inp = el('input', STYLE_INP);
        inp.type = c[2];
        inp.autocomplete = 'off';
        ligne(c[0], c[1] + (c[0] === 'tva_intracom' ? '' : ' *'), inp, parent);
        if (donnees && donnees[c[0]] != null) inp.value = donnees[c[0]];
      }
      var def = {};
      CHAMPS.forEach(function (c) {
        def[c[0]] = c;
      });
      var statut = el('select', STYLE_INP);
      [
        ['', 'Choisir…'],
        ['liberal', 'Praticien libéral'],
        ['societe', 'Société'],
      ].forEach(function (o) {
        var op = document.createElement('option');
        op.value = o[0];
        op.textContent = o[1];
        statut.appendChild(op);
      });
      ligne('statut', 'Vous exercez en tant que *', statut);
      var g1 = paire();
      champ(def.prenom, g1);
      champ(def.nom_famille, g1);
      champ(def.raison_sociale);
      champ(def.adresse);
      var g2 = paire();
      champ(def.code_postal, g2);
      champ(def.ville, g2);
      var pays = el('select', STYLE_INP);
      var valPays = (donnees && donnees.pays) || 'FR';
      var liste = PAYS.slice();
      if (
        !liste.some(function (p) {
          return p[0] === valPays;
        })
      )
        liste.push([valPays, valPays]);
      liste.forEach(function (p) {
        var op = document.createElement('option');
        op.value = p[0];
        op.textContent = p[1];
        pays.appendChild(op);
      });
      pays.value = valPays;
      var g3 = paire();
      ligne('pays', 'Pays *', pays, g3);
      champ(def.telephone, g3);
      champ(def.siret);
      champ(def.tva_intracom);
      if (donnees && donnees.statut) statut.value = donnees.statut;
      function majRaison() {
        blocs.raison_sociale.style.display = statut.value === 'societe' ? '' : 'none';
      }
      statut.onchange = majRaison;
      majRaison();

      var msg = el('div', 'display:none;font-size:13px;margin:8px 0;color:var(--red);');
      carte.appendChild(msg);
      var rangee = el('div', 'display:flex;gap:10px;margin-top:12px;');
      var ok = el(
        'button',
        'flex:1;background:var(--blue);color:#fff;border:none;padding:11px;border-radius:8px;font-size:14px;font-weight:600;cursor:pointer;',
        bloquant ? 'Enregistrer et continuer' : 'Enregistrer'
      );
      ok.id = 'coord-enregistrer';
      var sortie = el(
        'button',
        'background:none;border:1px solid var(--dim);color:var(--mut);padding:11px 14px;border-radius:8px;font-size:13px;cursor:pointer;',
        bloquant ? 'Se déconnecter' : 'Fermer'
      );
      sortie.id = 'coord-sortie';
      rangee.appendChild(ok);
      rangee.appendChild(sortie);
      carte.appendChild(rangee);
      f.appendChild(carte);
      document.body.appendChild(f);

      sortie.onclick = function () {
        if (bloquant && typeof g.pwaLogout === 'function') {
          sessionStorage.setItem('skip_logout_confirm', '1');
          g.pwaLogout();
          return;
        }
        f.remove();
        resoudre({ ok: false });
      };
      ok.onclick = async function () {
        Object.keys(erreurs).forEach(function (k) {
          erreurs[k].style.display = 'none';
        });
        msg.style.display = 'none';
        var d = {};
        Object.keys(champs).forEach(function (k) {
          d[k] = champs[k].value;
        });
        ok.disabled = true;
        var ancienTexte = ok.textContent;
        ok.textContent = 'Enregistrement…';
        try {
          var res = await appeler({ action: 'enregistrer', donnees: d });
          var r = await res.json().catch(function () {
            return {};
          });
          if (res.ok && r.ok) {
            f.remove();
            resoudre({ ok: true });
            return;
          }
          if (res.status === 422 && r.champs) {
            Object.keys(r.champs).forEach(function (k) {
              if (erreurs[k]) {
                erreurs[k].textContent = r.champs[k];
                erreurs[k].style.display = 'block';
              }
            });
            msg.textContent = 'Merci de corriger les champs signalés.';
          } else {
            msg.textContent = MSG_INDISPO;
          }
          msg.style.display = 'block';
        } catch (e) {
          msg.textContent = MSG_INDISPO;
          msg.style.display = 'block';
        }
        ok.disabled = false;
        ok.textContent = ancienTexte;
      };
    });
  }

  // Appelé par checkAccessStatus avant tout démarrage d'essai : résout true quand on peut continuer.
  async function verifier() {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
    var etat = await lire();
    if (!etat || !etat.obligatoire || etat.completes) return true;
    var r = await ouvrirFenetre(etat.donnees, true);
    return r.ok === true;
  }

  // Bloc « Mes coordonnées » de Mon compte (inséré par le script : la structure de la fenêtre est figée par les tests #268).
  function installerBloc() {
    if (document.getElementById('mc-coordonnees')) return;
    var cab = document.getElementById('mc-cabinet');
    var ancre = cab && cab.parentElement;
    if (!ancre || !ancre.parentElement) return;
    var bloc = el(
      'div',
      'background:var(--bg);border-radius:10px;padding:14px;margin-bottom:16px;'
    );
    bloc.id = 'mc-coordonnees';
    bloc.appendChild(
      el(
        'div',
        'font-size:11px;color:var(--mut);margin-bottom:8px;text-transform:uppercase;letter-spacing:0.5px;',
        'Mes coordonnées'
      )
    );
    var b = el(
      'button',
      'width:100%;background:var(--blue);color:#fff;border:none;padding:9px;border-radius:8px;font-size:13px;font-weight:600;cursor:pointer;',
      'Consulter / modifier mes coordonnées'
    );
    var info = el(
      'div',
      'display:none;font-size:12px;color:var(--red);margin-top:6px;',
      MSG_INDISPO
    );
    b.onclick = async function () {
      info.style.display = 'none';
      var etat = await lire();
      if (!etat) {
        info.style.display = 'block';
        return;
      }
      ouvrirFenetre(etat.donnees, false);
    };
    bloc.appendChild(b);
    bloc.appendChild(info);
    ancre.parentElement.insertBefore(bloc, ancre);
  }

  g.Coordonnees = {
    verifier: verifier,
    installerBloc: installerBloc,
    lire: lire,
    ouvrirFenetre: ouvrirFenetre,
  };
})(typeof window !== 'undefined' ? window : globalThis);
