import { test, expect, type Page } from '@playwright/test';
import { login, requireCredentials } from './fixtures/auth';

// Bilan posturo : onglet final « Notes libres ». Patient FICTIF, supprimé en fin de test.
// POSTURO_CAPTURES=<dossier> écrit des captures (hors dépôt).

const PRENOM = 'E2E';
const TEXTE = 'Ligne un du praticien\nLigne deux <b>non gras</b>';

async function supprimerPatient(page: Page, nom: string) {
  const carte = page.locator('#pt-list-el > div', { has: page.locator(`text=${PRENOM} ${nom}`) });
  if ((await carte.count()) === 0) return;
  await carte.first().locator('button', { hasText: '✕' }).click();
  await expect(carte).toHaveCount(0, { timeout: 10_000 });
}

async function rapportHtml(page: Page) {
  return page.evaluate(async () => {
    // eslint-disable-next-line no-undef
    await buildRapportPosturo();
    const ifr = document.querySelector('#rapport-posturo-body iframe') as HTMLIFrameElement;
    const d = ifr.contentDocument!;
    const titres = Array.from(d.querySelectorAll('.section-title, .section > *:first-child')).map(
      (x) => (x.textContent || '').trim()
    );
    const secs = Array.from(d.querySelectorAll('.section')).map((x) =>
      (x.textContent || '').trim().slice(0, 40)
    );
    return {
      aNotes: d.body.innerHTML.includes('Notes du praticien'),
      brut: d.body.innerHTML.includes('&lt;b&gt;non gras&lt;/b&gt;'),
      texte: d.body.textContent || '',
      dernier: secs[secs.length - 1] || '',
      titres,
    };
  });
}

test('posturo : onglet Notes libres, enregistrement, rapport, jamais au portail', async ({
  page,
}) => {
  test.setTimeout(240_000);
  requireCredentials();
  const erreurs: string[] = [];
  page.on('pageerror', (e) => erreurs.push(e.message));
  page.on('dialog', (d) => d.accept());
  const nom = `Notes${Date.now()}`;
  const dossier = process.env.POSTURO_CAPTURES;
  await login(page);
  try {
    await page.click('button:has-text("Nouveau patient")');
    await page.fill('#np-nom', nom);
    await page.fill('#np-prenom', PRENOM);
    await page.fill('#np-ddn', '1985-06-15');
    await page.click('button:has-text("Créer le dossier")');
    await expect(page.locator('#modal-new-patient')).toBeHidden({ timeout: 10_000 });
    const ouvrir = () =>
      page.evaluate(async (n) => {
        // eslint-disable-next-line no-undef
        const i = patients.findIndex((p: any) => p.nom === n);
        // eslint-disable-next-line no-undef
        await ouvrirBilanPosturo(i, null);
      }, nom);
    await ouvrir();

    // onglet en dernier, champ de 14 lignes, case décochée par défaut
    await expect(page.locator('.posturo-tab').last()).toHaveText('10. Notes libres');
    await page.click('#ptab-9');
    await expect(page.locator('#psec-9')).toBeVisible();
    await expect(page.locator('#po-notes-libres')).toHaveAttribute('rows', '14');
    await expect(page.locator('#po-notes-rapport')).not.toBeChecked();
    // micro de dictée posé à côté du champ
    await expect(page.locator('#po-notes-libres ~ button, #po-notes-libres + button')).toHaveCount(
      1,
      { timeout: 5_000 }
    );
    // « po-notes » de l'anamnèse intact
    await page.click('#ptab-0');
    await page.fill('#po-notes', 'note anamnèse');
    await page.click('#ptab-9');
    await page.fill('#po-notes-libres', TEXTE);
    if (dossier) await page.screenshot({ path: `${dossier}/posturo-onglet.png`, fullPage: true });

    // case décochée : rien dans le rapport
    let r = await rapportHtml(page);
    expect(r.aNotes).toBe(false);
    expect(r.texte).not.toContain('Ligne un du praticien');
    // case cochée : section en dernier, texte échappé
    await page.evaluate(() => {
      // eslint-disable-next-line no-undef
      nav('pg-bilan-posturo');
    });
    await page.click('#ptab-9');
    await page.check('#po-notes-rapport');
    r = await rapportHtml(page);
    expect(r.aNotes).toBe(true);
    expect(r.brut).toBe(true);
    expect(r.texte).toContain('Ligne un du praticien');
    expect(r.dernier).toContain('Notes du praticien');
    // publication au patient : le HTML publié ne contient PAS les notes
    const publie: string = await page.evaluate(() => eval('_portailHtmlRapport')('posturo'));
    expect(publie.length).toBeGreaterThan(500);
    expect(publie).not.toContain('Ligne un du praticien');
    expect(publie).not.toContain('Notes du praticien');
    if (dossier) {
      await page.evaluate(() => {
        const ifr = document.querySelector('#rapport-posturo-body iframe') as HTMLIFrameElement;
        const s = Array.from(ifr.contentDocument!.querySelectorAll('.section')).pop();
        (s as HTMLElement).scrollIntoView();
      });
      await page.screenshot({ path: `${dossier}/posturo-rapport.png` });
    }

    // enregistrement et rechargement
    await page.evaluate(async () => {
      // eslint-disable-next-line no-undef
      nav('pg-bilan-posturo');
    });
    await page.waitForTimeout(3000);
    const stocke: any = await page.evaluate(
      '({t: currentPatient.bilanDataPosturo.notesLibres, c: currentPatient.bilanDataPosturo.notesRapport, n: currentPatient.bilanDataPosturo.notes})'
    );
    expect(stocke).toEqual({ t: TEXTE, c: true, n: 'note anamnèse' });
    await page.reload();
    await expect(page.locator('#pg-patients')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('#pwa-login')).toBeHidden({ timeout: 20_000 });
    await expect(
      page.locator('#pt-list-el > div', { has: page.locator(`text=${PRENOM} ${nom}`) }).first()
    ).toBeVisible({ timeout: 30_000 });
    await ouvrir();
    await page.click('#ptab-9');
    await expect(page.locator('#po-notes-libres')).toHaveValue(TEXTE);
    await expect(page.locator('#po-notes-rapport')).toBeChecked();
    await page.click('#ptab-0');
    await expect(page.locator('#po-notes')).toHaveValue('note anamnèse');

    // jamais au portail : le programme publié ne contient pas les notes
    const portail = await page.evaluate(() => {
      // eslint-disable-next-line no-undef
      const prog = _progPortailConstruire('posturo', currentPatient.bilanDataPosturo);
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
