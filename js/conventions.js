// Lot 2c « conventions signées » — écran bloquant de lecture et de signature (convention d'essai ou d'abonnement, charte, DPA).
// Script classique chargé AVANT biomeca.js, APRÈS coordonnees.js (utilise authFetch, SUPA_URL, pwaLogout, définis plus tard par biomeca.js).
// Toutes les règles (interrupteur, documents en vigueur, empreintes, tracé, IP) sont appliquées par le SERVEUR (Edge Function
// conventions-client) ; l'écran ne fait que les refléter. Interrupteur serveur éteint => `obligatoire` faux => aucun écran.
// Panne réseau / hors connexion => on laisse passer (le serveur refuse de toute façon l'essai et le paiement sans signature).
// Les textes sont affichés en texte brut (textContent), jamais en HTML.
(function (g) {
  'use strict';

  var MSG_INDISPO = 'Service momentanément indisponible. Réessayez dans quelques instants.';
  var MSG_OBSOLETE =
    'Un document vient d’être mis à jour. Merci de le relire : il s’affiche à nouveau ci-dessous.';
  var TITRES = {
    essai: 'Convention d’essai, charte et DPA',
    abonnement: 'Convention d’abonnement, charte et DPA',
  };

  function appeler(corps) {
    return authFetch(SUPA_URL + '/functions/v1/conventions-client', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(corps),
    });
  }

  // Lecture : { ok, obligatoire, completes, a_signer } ou null si indisponible.
  async function lire(parcours) {
    try {
      var res = await appeler({ action: 'lire', parcours: parcours });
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

  // Zone de signature : canvas 600×220 (même patron que la signature des devis), souris + tactile + stylet.
  function zoneSignature(surChangement) {
    var cv = document.createElement('canvas');
    cv.width = 600;
    cv.height = 220;
    cv.id = 'conv-trace';
    cv.style.cssText =
      'width:100%;height:auto;aspect-ratio:600/220;background:#fff;border:1px solid var(--dim);border-radius:8px;touch-action:none;cursor:crosshair;display:block;';
    var ctx = cv.getContext('2d');
    ctx.lineWidth = 2.5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#111';
    var etat = { dessine: false, points: 0 };
    function pos(e) {
      var r = cv.getBoundingClientRect();
      return [
        ((e.clientX - r.left) * cv.width) / r.width,
        ((e.clientY - r.top) * cv.height) / r.height,
      ];
    }
    cv.addEventListener('pointerdown', function (e) {
      e.preventDefault();
      etat.dessine = true;
      var p = pos(e);
      ctx.beginPath();
      ctx.moveTo(p[0], p[1]);
      if (cv.setPointerCapture) {
        try {
          cv.setPointerCapture(e.pointerId);
        } catch (x) {
          /* ignoré */
        }
      }
    });
    cv.addEventListener('pointermove', function (e) {
      if (!etat.dessine) return;
      e.preventDefault();
      var p = pos(e);
      ctx.lineTo(p[0], p[1]);
      ctx.stroke();
      etat.points++;
      surChangement();
    });
    function fin() {
      etat.dessine = false;
      surChangement();
    }
    cv.addEventListener('pointerup', fin);
    cv.addEventListener('pointercancel', fin);
    return {
      canvas: cv,
      // Un simple point ou un effleurement ne compte pas comme signature.
      aTrace: function () {
        return etat.points >= 8;
      },
      effacer: function () {
        ctx.clearRect(0, 0, cv.width, cv.height);
        etat.points = 0;
        surChangement();
      },
      donnees: function () {
        // Fond blanc sous le tracé (PNG opaque lisible dans un PDF).
        var tmp = document.createElement('canvas');
        tmp.width = cv.width;
        tmp.height = cv.height;
        var c2 = tmp.getContext('2d');
        c2.fillStyle = '#fff';
        c2.fillRect(0, 0, tmp.width, tmp.height);
        c2.drawImage(cv, 0, 0);
        return tmp.toDataURL('image/png');
      },
    };
  }

  // Construit la fenêtre bloquante ; résout { ok:true } après enregistrement. Pas de bouton fermer : seulement « Se déconnecter ».
  function ouvrirFenetre(parcours, documents) {
    return new Promise(function (resoudre) {
      var ancienne = document.getElementById('modal-conventions');
      if (ancienne) ancienne.remove();
      var f = el(
        'div',
        'position:fixed;inset:0;background:rgba(0,0,0,0.55);z-index:20000;display:flex;align-items:center;justify-content:center;'
      );
      f.id = 'modal-conventions';
      f.className = 'page-claire';
      var carte = el(
        'div',
        'background:var(--card);border-radius:16px;padding:20px;width:94%;max-width:640px;max-height:94vh;overflow-y:auto;'
      );
      carte.appendChild(
        el(
          'div',
          'font-size:16px;font-weight:700;color:var(--blue);margin-bottom:6px;',
          TITRES[parcours] || 'Documents à accepter'
        )
      );
      carte.appendChild(
        el(
          'div',
          'font-size:13px;color:var(--mut);margin-bottom:10px;',
          'Pour continuer, lisez les documents ci-dessous jusqu’en bas, puis acceptez-les et signez avec le doigt ou la souris.'
        )
      );

      var lecteur = el(
        'div',
        'height:38vh;min-height:180px;overflow-y:auto;border:1px solid var(--dim);border-radius:8px;padding:12px;background:var(--bg);margin-bottom:10px;'
      );
      lecteur.id = 'conv-lecteur';
      lecteur.tabIndex = 0;
      documents.forEach(function (d) {
        lecteur.appendChild(
          el(
            'div',
            'font-size:14px;font-weight:700;color:var(--txt);margin:10px 0 6px;',
            d.titre + ' (version ' + d.version + ')'
          )
        );
        lecteur.appendChild(
          el(
            'div',
            'font-size:13px;color:var(--txt);white-space:pre-wrap;word-break:break-word;line-height:1.45;',
            d.texte
          )
        );
      });
      carte.appendChild(lecteur);
      var etatLecture = el('div', 'font-size:12px;color:var(--mut);margin-bottom:10px;');
      etatLecture.id = 'conv-etat-lecture';
      carte.appendChild(etatLecture);

      var ligneCase = el(
        'label',
        'display:flex;gap:8px;align-items:flex-start;font-size:13px;color:var(--txt);margin-bottom:10px;'
      );
      var caseLu = document.createElement('input');
      caseLu.type = 'checkbox';
      caseLu.id = 'conv-accepte';
      caseLu.disabled = true;
      caseLu.style.cssText = 'margin-top:2px;';
      ligneCase.appendChild(caseLu);
      ligneCase.appendChild(
        el('span', null, 'J’ai lu l’ensemble des documents ci-dessus et je les accepte.')
      );
      carte.appendChild(ligneCase);

      carte.appendChild(
        el('div', 'font-size:11px;color:var(--mut);margin-bottom:4px;', 'Votre signature')
      );
      var lu = false;
      function maj() {
        ok.disabled = !(lu && caseLu.checked && sig.aTrace());
        ok.style.opacity = ok.disabled ? '0.5' : '1';
      }
      var sig = zoneSignature(maj);
      carte.appendChild(sig.canvas);
      var effacer = el(
        'button',
        'background:none;border:none;color:var(--mut);font-size:12px;text-decoration:underline;cursor:pointer;padding:6px 0;',
        'Effacer la signature'
      );
      effacer.id = 'conv-effacer';
      effacer.onclick = function () {
        sig.effacer();
      };
      carte.appendChild(effacer);

      var msg = el('div', 'display:none;font-size:13px;margin:8px 0;color:var(--red);');
      msg.id = 'conv-message';
      carte.appendChild(msg);
      var rangee = el('div', 'display:flex;gap:10px;margin-top:8px;');
      var ok = el(
        'button',
        'flex:1;background:var(--blue);color:#fff;border:none;padding:11px;border-radius:8px;font-size:14px;font-weight:600;cursor:pointer;opacity:0.5;',
        'Accepter et signer'
      );
      ok.id = 'conv-signer';
      ok.disabled = true;
      var sortie = el(
        'button',
        'background:none;border:1px solid var(--dim);color:var(--mut);padding:11px 14px;border-radius:8px;font-size:13px;cursor:pointer;',
        'Se déconnecter'
      );
      sortie.id = 'conv-sortie';
      rangee.appendChild(ok);
      rangee.appendChild(sortie);
      carte.appendChild(rangee);
      f.appendChild(carte);
      document.body.appendChild(f);

      // Défilement obligatoire : la case ne se débloque qu'une fois le bas du texte atteint.
      function verifierLecture() {
        if (lu) return;
        if (lecteur.scrollHeight - lecteur.scrollTop - lecteur.clientHeight <= 4) {
          lu = true;
          caseLu.disabled = false;
          etatLecture.textContent = 'Lecture terminée : vous pouvez accepter.';
          maj();
        } else {
          etatLecture.textContent = 'Faites défiler jusqu’en bas du texte pour pouvoir accepter.';
        }
      }
      lecteur.addEventListener('scroll', verifierLecture);
      caseLu.addEventListener('change', maj);
      verifierLecture();

      sortie.onclick = function () {
        if (typeof g.pwaLogout === 'function') {
          sessionStorage.setItem('skip_logout_confirm', '1');
          g.pwaLogout();
        }
      };
      ok.onclick = async function () {
        msg.style.display = 'none';
        if (ok.disabled) return;
        ok.disabled = true;
        var ancienTexte = ok.textContent;
        ok.textContent = 'Enregistrement…';
        try {
          var res = await appeler({
            action: 'accepter',
            parcours: parcours,
            accepte: caseLu.checked === true,
            trace: sig.donnees(),
            documents: documents.map(function (d) {
              return { document_id: d.document_id, empreinte: d.empreinte };
            }),
          });
          var r = await res.json().catch(function () {
            return {};
          });
          if (res.ok && r.ok) {
            f.remove();
            resoudre({ ok: true });
            return;
          }
          if (res.status === 409 && r.error === 'convention_obsolete') {
            // Texte republié entre-temps : on relit et on réaffiche la nouvelle version.
            var neuf = await lire(parcours);
            f.remove();
            if (neuf && neuf.a_signer && neuf.a_signer.length) {
              var suite = await ouvrirFenetre(parcours, neuf.a_signer);
              var m2 = document.getElementById('conv-message');
              if (m2 && !suite.ok) m2.textContent = MSG_OBSOLETE;
              resoudre(suite);
            } else resoudre({ ok: neuf ? neuf.completes === true : false });
            return;
          }
          msg.textContent = MSG_INDISPO;
          msg.style.display = 'block';
        } catch (e) {
          msg.textContent = MSG_INDISPO;
          msg.style.display = 'block';
        }
        ok.textContent = ancienTexte;
        maj();
      };
    });
  }

  // Appelé avant l'essai ('essai') ou le paiement ('abonnement') : résout true quand on peut continuer.
  async function verifier(parcours) {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
    var etat = await lire(parcours);
    if (!etat || !etat.obligatoire || etat.completes) return true;
    var r = await ouvrirFenetre(parcours, etat.a_signer);
    return r.ok === true;
  }

  g.Conventions = {
    verifier: verifier,
    lire: lire,
    ouvrirFenetre: ouvrirFenetre,
  };
})(typeof window !== 'undefined' ? window : globalThis);
