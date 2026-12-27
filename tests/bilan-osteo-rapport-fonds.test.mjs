// Le rapport ostéo doit imprimer ses fonds (pastilles numérotées) même quand
// « Graphiques d'arrière-plan » est décoché dans la fenêtre d'impression du navigateur.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { RACINE } from './helpers/mirror-diff.mjs';

const SRC = process.env.OSTEO_RAP_SRC
  ? readFileSync(process.env.OSTEO_RAP_SRC, 'utf8')
  : readFileSync(join(RACINE, 'js/bilan-osteo-rapport.js'), 'utf8');

describe('Rapport ostéo : fonds imprimés', () => {
  const css = SRC.slice(SRC.indexOf('const OSTEO_RAPPORT_CSS'), SRC.indexOf('function _orDate'));
  it('la règle universelle force l’impression des couleurs de fond', () => {
    const m = css.match(/'\*\{([^}]*)\}'/);
    expect(m).not.toBeNull();
    expect(m[1]).toContain('-webkit-print-color-adjust:exact');
    expect(m[1].replace('-webkit-print-color-adjust', '')).toContain('print-color-adjust:exact');
  });
  it('les pastilles ont bien un fond coloré (donc concernées) ; l’en-tête est blanc', () => {
    expect(css).toMatch(/\.header\{[^}]*background:#fff/);
    expect(css).toMatch(/\.section-num\{[^}]*background:#0E7C86/);
  });
});
