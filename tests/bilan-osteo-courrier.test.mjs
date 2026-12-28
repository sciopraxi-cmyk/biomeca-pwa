// ═══════════════════════════════════════════════════════════
// Bilan ostéopathie O4b : courrier au médecin (HTML pur, blocs choisis, exclusions de sécurité,
// aucune écriture). Données FICTIVES uniquement.
// ═══════════════════════════════════════════════════════════
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { RACINE } from './helpers/mirror-diff.mjs';

const lire = (f) => readFileSync(join(RACINE, f), 'utf8');
const SRC = ['js/bilan-osteo.js', 'js/bilan-osteo-examen.js', 'js/bilan-osteo-o3.js'].map(lire);
const SRC_RAP = process.env.OSTEO_RAP_SRC
  ? readFileSync(process.env.OSTEO_RAP_SRC, 'utf8')
  : lire('js/bilan-osteo-rapport.js');
const SRC_COUR = process.env.OSTEO_COUR_SRC
  ? readFileSync(process.env.OSTEO_COUR_SRC, 'utf8')
  : lire('js/bilan-osteo-courrier.js');

function monter() {
  const ecritures = { save: 0 };
  const ctx = {
    window: {},
    document: {
      getElementById: () => null,
      querySelectorAll: () => [],
      querySelector: () => null,
    },
    crypto: { randomUUID: () => 'u' },
    savePatients() {
      ecritures.save++;
    },
    nav() {},
    alert() {},
  };
  vm.createContext(ctx);
  [...SRC, SRC_RAP, SRC_COUR].forEach((s) => vm.runInContext(s, ctx));
  return { ctx, ecritures };
}
const PRAT = '{nom:"Martin", prenom:"Léa", titre:"Ostéopathe"}';
const courrier = (ctx, d, p, o) => {
  ctx.__d = d;
  ctx.__p = p || { prenom: 'Jean', nom: 'Fictif', ddn: '1980-02-03' };
  ctx.__o = o || {};
  return vm.runInContext('_osteoCourrierHTML(__d, __p, ' + PRAT + ', __o)', ctx);
};

const D = {
  os_date_consult: '2026-12-20',
  os_decision: 'orienter',
  os_motif: 'Lombalgie MOTIFVISIBLE',
  os_rf_poids: true,
  os_atcd_chir: 'Appendicectomie ATCDVISIBLE',
  os_hyp_p_txt: 'HYPOVISIBLE',
  os_ex_lomb_slr_res: 'plus',
  os_ex_lomb_pit_res: 'plus',
  os_ex_lomb_tart_t: true,
  os_ex_lomb_tart_txt: 'TARTTXT',
  os_notes_libres: 'NOTEPRIVEE',
  os_notes_rapport: true,
  os_yf_stress: true,
  os_yf_prec: 'JAUNEPRIVE',
};

describe('O4b courrier au médecin', () => {
  it('reprend motif, drapeaux rouges, antécédents, hypothèse, destinataire et signature', () => {
    const { ctx } = monter();
    const h = courrier(ctx, D, null, { medecin: 'Dupont <b>' });
    expect(h).toContain('MOTIFVISIBLE');
    expect(h).toContain('Perte de poids inexpliquée');
    expect(h).toContain('ATCDVISIBLE');
    expect(h).toContain('HYPOVISIBLE');
    expect(h).toContain('À l’attention du Dr Dupont &lt;b&gt;');
    expect(h).toContain('Jean Fictif');
    expect(h).toContain('03/02/1980');
    expect(h).toContain('un avis médical est nécessaire');
    expect(h).toContain('Léa');
    expect(h).toContain('troubles fonctionnels');
    expect(h).toContain('ne constitue pas un diagnostic médical');
    expect(h).toContain('Hypothèse principale (fonctionnelle)');
    expect(h).toContain('valeur diagnostique faible');
  });

  it('exclut notes libres, drapeaux jaunes, tests de faible preuve [C] et palpation', () => {
    const { ctx } = monter();
    const h = courrier(ctx, D);
    expect(h).not.toContain('NOTEPRIVEE');
    expect(h).not.toContain('JAUNEPRIVE');
    expect(h).not.toContain('Palpation');
    expect(h).not.toContain('STarT');
    expect(h).not.toContain('TARTTXT');
    expect(h).not.toContain('[C]');
    expect(h).not.toContain('procubitus'); // test [C] positif : absent du courrier
    expect(h).not.toContain('[A] [B] [C]');
    expect(h).toContain('jambe tendue');
    expect(h).not.toContain('[B]'); // le test SLR (non [C]) est bien présent
    const rap = vm.runInContext('_orSecExamen(__d, false)', Object.assign(ctx, { __d: D }));
    expect(rap).toContain('[C]'); // le rapport complet, lui, garde les tests [C]
    expect(rap).toContain('procubitus');
    expect(rap).toContain('Palpation');
  });

  it('rien n’est exclu : les blocs sensibles sont décochés par défaut et cochables', () => {
    const { ctx } = monter();
    const defauts = vm.runInContext(
      'OSTEO_COURRIER_BLOCS.filter(function(b){return b[2];}).map(function(b){return b[0];})',
      ctx
    );
    expect(defauts).toEqual(['motif', 'rouges', 'atcd', 'exam', 'hyp', 'trait']);
    const tous = vm.runInContext('OSTEO_COURRIER_BLOCS.map(function(b){return b[0];})', ctx);
    expect(tous).toEqual(expect.arrayContaining(['exam_c', 'jaunes', 'obs', 'notes']));
    const notes = courrier(ctx, D, null, { blocs: ['notes'] });
    expect(notes).toContain('NOTEPRIVEE');
    expect(notes).toContain('Notes libres du praticien');
    // le texte est repris même si la case « inclure dans le rapport » est décochée
    expect(courrier(ctx, { ...D, os_notes_rapport: false }, null, { blocs: ['notes'] })).toContain(
      'NOTEPRIVEE'
    );
    const jaunes = courrier(ctx, D, null, { blocs: ['jaunes'] });
    expect(jaunes).toContain('JAUNEPRIVE');
    expect(jaunes).toContain('Drapeaux jaunes');
    expect(jaunes).not.toContain('Perte de poids');
    const exam = courrier(ctx, D, null, { blocs: ['exam_c'] });
    expect(exam).toContain('[C]');
    expect(exam).toContain('procubitus');
    expect(exam).toContain('Palpation');
    expect(exam).toContain('Examen clinique');
    // « exam » + « exam_c » : un seul bloc d’examen, complet
    const deux = courrier(ctx, D, null, { blocs: ['exam', 'exam_c'] });
    expect(deux).toContain('procubitus');
    expect((deux.match(/class=\"section-label\"/g) || []).length).toBe(1);
    // examen seul (défaut) : toujours sans [C]
    expect(courrier(ctx, D, null, { blocs: ['exam'] })).not.toContain('procubitus');
  });

  it('ne garde que les blocs cochés ; un bloc vide est omis', () => {
    const { ctx } = monter();
    const h = courrier(ctx, D, null, { blocs: ['motif'] });
    expect(h).toContain('MOTIFVISIBLE');
    expect(h).not.toContain('ATCDVISIBLE');
    expect(h).not.toContain('HYPOVISIBLE');
    expect(h).not.toContain('Perte de poids');
    const vide = courrier(ctx, {}, null, { blocs: ['rouges', 'hyp'] });
    expect(vide).not.toContain('class="section-label"');
  });

  it('traitement : séance absente = mention explicite, sinon séance reprise', () => {
    const { ctx } = monter();
    expect(courrier(ctx, D, null, { blocs: ['trait'] })).toContain('Aucune séance de traitement');
    const h = courrier(
      ctx,
      { ...D, os_tr_nb: 1, os_tr_1_date: '2026-12-21', os_tr_1_conseils: 'CONSEILSVISIBLES' },
      null,
      {
        blocs: ['trait'],
      }
    );
    expect(h).toContain('CONSEILSVISIBLES');
  });

  it('destinataire non médecin : profession, formulation adaptée, pas de « Dr »', () => {
    const { ctx } = monter();
    const med = courrier(ctx, D, null, { medecin: 'Durand' });
    expect(med).toContain('du Dr Durand');
    expect(med).toContain('Courrier au médecin');
    const k = courrier(ctx, D, null, { dest: 'kine', medecin: 'Durand' });
    expect(k).toContain('À l’attention Durand, masseur-kinésithérapeute');
    expect(k).not.toContain('du Dr');
    expect(k).toContain('Courrier à un confrère');
    expect(k).toContain('avis spécialisé est utile');
    expect(k).not.toContain('avis médical est nécessaire');
    expect(k).toContain('prendre en charge ou évaluer ce patient');
    expect(k).toContain('troubles fonctionnels');
    expect(med).toContain('examiner ce patient');
  });

  it('destinataire « autre » : profession libre échappée ; vide = pas de virgule', () => {
    const { ctx } = monter();
    const h = courrier(ctx, D, null, {
      dest: 'autre',
      profLibre: 'Podo <b>posturologue',
      medecin: 'Roux',
    });
    expect(h).toContain('Roux, podo &lt;b&gt;posturologue');
    const v = courrier(ctx, D, null, { dest: 'autre', profLibre: '  ', medecin: 'Roux' });
    expect(v).toContain('À l’attention Roux</b>');
    expect(courrier(ctx, D, null, { dest: 'inconnu' })).toContain('du Dr');
  });

  it('urgence et motif libre échappés', () => {
    const { ctx } = monter();
    const h = courrier(ctx, D, null, { urgence: 'urgent', motifLibre: 'Avis <i>svp</i>' });
    expect(h).toContain('Avis souhaité sans délai');
    expect(h).toContain('Avis &lt;i&gt;svp&lt;/i&gt;');
    expect(courrier(ctx, D)).not.toContain('Avis souhaité');
  });

  it('couleurs d’impression : gabarit du rapport réutilisé', () => {
    const { ctx } = monter();
    expect(courrier(ctx, D)).toContain('print-color-adjust:exact');
  });

  it('générer le courrier n’écrit rien (savePatients jamais appelé)', () => {
    const { ctx, ecritures } = monter();
    courrier(ctx, D);
    expect(ecritures.save).toBe(0);
  });

  describe('publication au patient', () => {
    function monterPub(over = {}) {
      const j = { rpc: [], depots: [], alertes: [], confirms: [], saves: 0 };
      const { ctx } = monter();
      const iframe = {
        contentDocument: {
          documentElement: {
            outerHTML: '<html><body><div class="sub">Le 28/12/2026</div>CORPSAPERCU</body></html>',
          },
          body: { innerHTML: 'CORPSAPERCU' },
        },
      };
      const champs = {
        'oc-dest': { value: 'kine' },
        'oc-medecin': { value: '' },
        'oc-prof-libre': { value: '' },
        'oc-motif': { value: '' },
      };
      ctx.document = {
        getElementById: (id) => champs[id] || null,
        querySelector: (s) => (s.includes('iframe') ? iframe : null),
        querySelectorAll: () => [],
      };
      Object.assign(ctx, {
        currentPatient: { prenom: 'Jean', nom: 'Fictif', _cloudId: 'c1' },
        _dateFr: (x) => x,
        _horsConnexion: () => false,
        _portailAssurerFiche: async () => ({ ok: true }),
        _portailAvecCompte: async () => over.compte !== false,
        _portailPreparerHtml: async (h) => 'PREP:' + h,
        _portailDeposerFichier: async (_p, h) => (j.depots.push(h), 'chemin'),
        _portailRpc: async (n, c) => (
          j.rpc.push([n, c]),
          over.rpcRetour === undefined ? 'doc1' : over.rpcRetour
        ),
        _portailEmpreinteRapport: (h) => 'E' + String(h).length,
        savePatients: () => j.saves++,
        crypto: { randomUUID: () => 'ref-1' },
        alert: (m) => j.alertes.push(m),
        confirm: (m) => (j.confirms.push(m), over.confirm !== false),
        globalThis: ctx,
      });
      return { ctx, j };
    }
    const publier = (ctx) => vm.runInContext('_osteoCourrierPublier()', ctx);

    it('publie exactement l’aperçu, titre « à masseur-kinésithérapeute », mémorise la publication', async () => {
      const { ctx, j } = monterPub();
      await publier(ctx);
      expect(j.rpc).toHaveLength(1);
      expect(j.rpc[0][0]).toBe('documents_partager_rapport');
      expect(j.rpc[0][1].p_titre).toMatch(/^Courrier à masseur-kinésithérapeute du /);
      expect(j.rpc[0][1].p_patient).toBe('c1');
      expect(j.depots[0]).toContain('PREP:<!doctype html>');
      expect(j.depots[0]).toContain('CORPSAPERCU');
      expect(String(ctx.currentPatient.rapportsPublies?.courrier_osteo?.emp)).toMatch(/^E\d+$/);
      expect(j.saves).toBe(1);
      expect(j.alertes.join()).toContain('Courrier publié');
    });

    it('la confirmation prévient que drapeaux et hypothèses seront visibles', async () => {
      const { ctx, j } = monterPub();
      await publier(ctx);
      expect(j.confirms[0]).toContain('drapeaux rouges, hypothèses');
      expect(j.confirms[0]).toContain('Décochez');
    });

    it('refus de la confirmation : rien n’est déposé, publié ni enregistré', async () => {
      const { ctx, j } = monterPub({ confirm: false });
      await publier(ctx);
      expect(j.rpc).toEqual([]);
      expect(j.depots).toEqual([]);
      expect(j.saves).toBe(0);
    });

    it('patient sans accès portail : message, rien de publié', async () => {
      const { ctx, j } = monterPub({ compte: false });
      await publier(ctx);
      expect(j.alertes.join()).toContain("pas encore d'accès au portail");
      expect(j.confirms).toEqual([]);
      expect(j.rpc).toEqual([]);
    });

    it('refus du serveur : rien n’est mémorisé comme publié', async () => {
      const { ctx, j } = monterPub({ rpcRetour: null });
      await publier(ctx);
      expect(j.saves).toBe(0);
      expect(ctx.currentPatient.rapportsPublies).toBeUndefined();
    });

    it('mode consultation et hors connexion : bloqué', async () => {
      const a = monterPub();
      a.ctx.globalThis = { _modeConsultation: true };
      a.ctx.showAccessRestrictedModal = (m) => a.j.alertes.push('R:' + m);
      await publier(a.ctx);
      expect(a.j.rpc).toEqual([]);
      const b = monterPub();
      b.ctx._horsConnexion = () => true;
      await publier(b.ctx);
      expect(b.j.alertes.join()).toContain('connexion internet');
      expect(b.j.rpc).toEqual([]);
    });
  });

  it('câblage : page, scripts, boutons, navigation sans sauvegarde', () => {
    const idx = lire('index.html');
    expect(idx).toContain('id="pg-courrier-osteo"');
    expect(idx).toContain('<script src="js/bilan-osteo-courrier.js"></script>');
    expect(idx).toContain('onclick="_osteoCourrierOuvrir()"');
    expect(lire('js/bilan-osteo-o3.js')).toContain('_osteoCourrierOuvrir()');
    expect(lire('service-worker.js')).toContain("'./js/bilan-osteo-courrier.js'");
    expect(lire('eslint.config.js')).toContain("'js/bilan-osteo-courrier.js'");
    expect(lire('js/biomeca.js')).toContain("id === 'pg-courrier-osteo'");
    expect(SRC_COUR).not.toMatch(/saveOsteoBilan|localStorage/);
    // Seule écriture : savePatients, dans la publication (action explicite après confirmation).
    const horsPublication = SRC_COUR.replace(/^\/\* global [^\n]*\*\/\n/gm, '').replace(
      /async function _osteoCourrierPublier\(\)[\s\S]*?\n}\n\nfunction _osteoCourrierMaj/,
      'function _osteoCourrierMaj'
    );
    expect(horsPublication).not.toMatch(/savePatients/);
    expect(idx).toContain('onclick="_osteoCourrierPublier()"');
  });
});
