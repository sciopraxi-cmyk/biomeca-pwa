import { test, expect } from '@playwright/test';

// Avis facturation électronique : rendu du bandeau et du « i » (sans connexion, aucune donnée).
test('avis facturation électronique : bandeau, « i » ouvrable, lien nouvel onglet', async ({
  page,
}, testInfo) => {
  const erreurs: string[] = [];
  page.on('pageerror', (e) => erreurs.push(String(e)));
  await page.goto('/index.html');
  await page.addStyleTag({
    content:
      '#biomeca-app{display:block !important} #pwa-login, #landing, .landing, [id^="lp-"]{display:none !important}',
  });
  await page.evaluate(() => {
    // eslint-disable-next-line no-eval
    const html = eval('_htmlAvisFactureElec()');
    document.getElementById('compta-contenu')!.innerHTML = html;
    document.querySelectorAll('.page').forEach((p) => p.classList.remove('active'));
    document.getElementById('pg-comptabilite')!.classList.add('active');
  });
  const avis = page.locator('.avis-facture-elec');
  await expect(avis).toBeVisible();
  await expect(avis).toContainText('selon votre situation');
  await expect(avis.locator('li').first()).toBeHidden();
  await avis.locator('summary').click();
  await expect(avis.locator('li').first()).toBeVisible();
  const lien = avis.locator('a');
  await expect(lien).toHaveAttribute('target', '_blank');
  await expect(lien).toHaveAttribute('href', /impots\.gouv\.fr/);
  await page.screenshot({ path: testInfo.outputPath('avis.png') });
  expect(erreurs).toEqual([]);
});
