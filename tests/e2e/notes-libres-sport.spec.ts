import { test, expect, type Page } from '@playwright/test';
import { login, requireCredentials } from './fixtures/auth';

// Bilan sport : onglet final « Notes libres ». Patient FICTIF, supprimé en fin de test.
// SPORT_CAPTURES=<dossier> écrit des captures (hors dépôt).

const PRENOM = 'E2E';
const TEXTE = 'Ligne un du praticien\nLigne deux <b>non gras</b>';

async function supprimerPatient(page: Page, nom: string) {
  const carte = page.locator('#pt-list-el > div', { has: page.locator(`text=${PRENOM} ${nom}`) });
  if ((await carte.count()) === 0) return;
  await carte.first().locator('button', { hasText: '✕' }).click();
  await expect(carte).toHaveCount(0, { timeout: 10_000 });
}

async function rapport(page: Page) {
  await page.evaluate(() => eval('nav')('pg-rapport'));
  await page.evaluate(() => eval('buildRapport')());
  await expect(page.locator('#rpt-body')).toBeVisible();
  await page.waitForTimeout(2500);
  return page.evaluate(() => {
    const corps = document.getElementById('rpt-body')!;
    const blocs = corps.querySelectorAll('.rp-section');
    const dernier = blocs[blocs.length - 1] as HTMLElement | null;
    return {
      aNotes: corps.innerHTML.includes('Notes du praticien'),
      echappe: corps.innerHTML.includes('&lt;b&gt;non gras&lt;/b&gt;'),
      texte: corps.textContent || '',
      dernier: dernier ? (dernier.textContent || '').trim().slice(0, 60) : '',
    };
  });
}

test('sport : onglet Notes libres, enregistrement, rapport, jamais au portail', async ({
  page,
}) => {
  test.setTimeout(240_000);
  requireCredentials();
  const erreurs: string[] = [];
  page.on('pageerror', (e) => erreurs.push(e.message));
  page.on('dialog', (d) => d.accept());
  const nom = `NotesSp${Date.now()}`;
  const dossier = process.env.SPORT_CAPTURES;
  await login(page);
  try {
    await page.click('button:has-text("Nouveau patient")');
    await page.fill('#np-nom', nom);
    await page.fill('#np-prenom', PRENOM);
    await page.fill('#np-ddn', '1985-06-15');
    await page.click('button:has-text("Créer le dossier")');
    await expect(page.locator('#modal-new-patient')).toBeHidden({ timeout: 10_000 });
    await page.evaluate(async (n) => {
      const i = eval('patients').findIndex((p: any) => p.nom === n);
      eval('creerBilanSport')(i, 'initial');
    }, nom);
    await page.evaluate(() => eval('nav')('pg-bilan'));

    // onglet en dernier, champ de 14 lignes, case décochée par défaut
    await expect(page.locator('.sport-tab').last()).toHaveText('10. Notes libres');
    await page.click('#stab-9');
    await expect(page.locator('#ssec-11')).toBeVisible();
    await expect(page.locator('[data-field="notes_libres"]')).toHaveAttribute('rows', '14');
    await expect(page.locator('#sp-notes-rapport')).not.toBeChecked();
    // micro posé à côté du champ
    await expect(page.locator('[data-field="notes_libres"] + button')).toHaveCount(1, {
      timeout: 5_000,
    });
    // « notes_generales » de l'anamnèse intact
    await page.click('#stab-0');
    await page.fill('[data-field="notes_generales"]', 'note anamnèse');
    await page.click('#stab-9');
    await page.fill('[data-field="notes_libres"]', TEXTE);
    if (dossier) await page.screenshot({ path: `${dossier}/sport-onglet.png`, fullPage: true });

    // case décochée : rien dans le rapport
    let r = await rapport(page);
    expect(r.aNotes).toBe(false);
    expect(r.texte).not.toContain('Ligne un du praticien');
    // case cochée : bloc en dernier, texte échappé
    await page.evaluate(() => eval('nav')('pg-bilan'));
    await page.click('#stab-9');
    await page.check('#sp-notes-rapport');
    r = await rapport(page);
    expect(r.aNotes).toBe(true);
    expect(r.echappe).toBe(true);
    expect(r.texte).toContain('Ligne un du praticien');
    expect(r.dernier).toContain('Notes du praticien');
    // publication au patient : le HTML publié ne contient PAS les notes, le reste du rapport y est
    const publie: string = await page.evaluate(() => eval('_portailHtmlRapport')('sport'));
    expect(publie).toContain('Notes complémentaires');
    expect(publie).not.toContain('Ligne un du praticien');
    expect(publie).not.toContain('Notes du praticien');
    if (dossier) {
      await page.evaluate(() => {
        const b = document.querySelectorAll('#rpt-body .rp-section');
        (b[b.length - 1] as HTMLElement).scrollIntoView();
      });
      await page.screenshot({ path: `${dossier}/sport-rapport.png` });
    }

    // enregistrement et rechargement
    await page.evaluate(() => eval('nav')('pg-bilan'));
    await page.waitForTimeout(3000);
    const stocke: any = await page.evaluate(
      '({t: currentPatient.bilanData.notes_libres, c: currentPatient.bilanData.notes_rapport, n: currentPatient.bilanData.notes_generales})'
    );
    expect(stocke).toEqual({ t: TEXTE, c: true, n: 'note anamnèse' });
    await page.reload();
    await expect(page.locator('#pwa-login')).toBeHidden({ timeout: 20_000 });
    await expect(
      page.locator('#pt-list-el > div', { has: page.locator(`text=${PRENOM} ${nom}`) }).first()
    ).toBeVisible({ timeout: 30_000 });
    await page.evaluate(async (n) => {
      const i = eval('patients').findIndex((p: any) => p.nom === n);
      eval('ouvrirBilanSport')(i, null);
    }, nom);
    await page.evaluate(() => eval('nav')('pg-bilan'));
    await page.click('#stab-9');
    await expect(page.locator('[data-field="notes_libres"]')).toHaveValue(TEXTE);
    await expect(page.locator('#sp-notes-rapport')).toBeChecked();
    await page.click('#stab-0');
    await expect(page.locator('[data-field="notes_generales"]')).toHaveValue('note anamnèse');

    // jamais au portail : le programme publié ne contient pas les notes
    const portail = await page.evaluate(() => {
      const prog = eval('_progPortailConstruire')('sport', eval('currentPatient').bilanData);
      return JSON.stringify(prog || {});
    });
    expect(portail).not.toContain('Ligne un');
    expect(erreurs).toEqual([]);
  } finally {
    try {
      await page.goto('/index.html');
      await expect(page.locator('#pg-patients')).toBeVisible({ timeout: 15_000 });
      await supprimerPatient(page, nom);
    } catch {
      // nettoyage au mieux
    }
  }
});
