import { test, expect, type Page } from '@playwright/test';
import { login, requireCredentials } from './fixtures/auth';

// Garde anti-perte des praticiens : une liste vidée par erreur n'est jamais envoyée au cloud,
// et « Restaurer mon profil » la reconstitue depuis la copie de secours de l'appareil.
// Compte de TEST uniquement, praticien FICTIF supprimé en fin de test (confirmation acceptée).

const noms = (page: Page) => page.evaluate(() => eval('praticiens').map((p: any) => p.nom));
const attendreChargement = (page: Page) =>
  expect.poll(() => page.evaluate(() => eval('_dataLoaded')), { timeout: 15_000 }).toBe(true);
const lirePage = async (page: Page) => {
  await page.goto('/index.html');
  await expect(page.locator('#pg-patients')).toBeVisible({ timeout: 15_000 });
  await attendreChargement(page);
};

test('garde praticiens : liste vidée jamais envoyée, restauration depuis la copie de secours', async ({
  page,
}) => {
  requireCredentials();
  test.setTimeout(180_000);
  page.on('dialog', (d) => d.accept());
  const nomPrat = `PratGarde${Date.now()}`;
  await login(page);
  try {
    // 1) créer un praticien fictif
    await attendreChargement(page);
    await page.waitForTimeout(1500); // fin du chargement (retour automatique sur Patients)
    await page.evaluate(() => eval('nav')('pg-praticiens'));
    await page.fill('#pr-nom', nomPrat);
    await page.click('button:has-text("Enregistrer le praticien")');
    await expect.poll(() => noms(page)).toContain(nomPrat);
    expect(
      await page.evaluate(
        () =>
          !!localStorage.getItem(
            Object.keys(localStorage).find((k) => k.startsWith('bm4-praticiens-secours:')) || ''
          )
      )
    ).toBe(true);
    await page.waitForTimeout(3000); // laisse partir l'envoi cloud

    // 2) vidage « par accident » : l'envoi doit être refusé, bannière visible
    await page.evaluate(() => {
      eval('praticiens = []');
      eval('savePraticiens')();
    });
    await expect(page.locator('#sync-error-banner')).toBeVisible();
    await expect(page.locator('#sync-error-banner-text')).toContainText('Enregistrement suspendu');
    await page.waitForTimeout(2000);

    // 3) rechargement : le cloud n'a PAS été écrasé
    await lirePage(page);
    expect(await noms(page)).toContain(nomPrat);

    // 4) liste vide à l'écran + copie de secours → bouton, puis restauration, puis persistance
    await page.evaluate(() => {
      eval('nav')('pg-praticiens');
      eval('praticiens = []');
      eval('renderPratList')();
    });
    await expect(page.locator('#prat-secours-btn')).toBeVisible();
    await page.click('#prat-secours-btn');
    await expect.poll(() => noms(page)).toContain(nomPrat);
    await page.waitForTimeout(3000);
    await lirePage(page);
    expect(await noms(page)).toContain(nomPrat);
  } finally {
    try {
      await lirePage(page);
      await page.evaluate((np) => {
        const i = eval('praticiens').findIndex((x: any) => x.nom === np);
        if (i >= 0) eval('deletePraticien')(i);
      }, nomPrat);
      await page.waitForTimeout(3000);
      await lirePage(page);
      expect(await noms(page)).not.toContain(nomPrat);
    } catch (e) {
      console.log('NETTOYAGE_A_VERIFIER ' + nomPrat + ' ' + String(e).slice(0, 300));
    }
  }
});
