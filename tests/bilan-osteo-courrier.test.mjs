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

  it('câblage : page, scripts, boutons, navigation sans sauvegarde', () => {
    const idx = lire('index.html');
    expect(idx).toContain('id="pg-courrier-osteo"');
    expect(idx).toContain('<script src="js/bilan-osteo-courrier.js"></script>');
    expect(idx).toContain('onclick="_osteoCourrierOuvrir()"');
    expect(lire('js/bilan-osteo-o3.js')).toContain('_osteoCourrierOuvrir()');
    expect(lire('service-worker.js')).toContain("'./js/bilan-osteo-courrier.js'");
    expect(lire('eslint.config.js')).toContain("'js/bilan-osteo-courrier.js'");
    expect(lire('js/biomeca.js')).toContain("id === 'pg-courrier-osteo'");
    expect(SRC_COUR).not.toMatch(/savePatients|saveOsteoBilan|localStorage/);
  });
});
