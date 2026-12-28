import { test, expect } from '@playwright/test';

// « ✉️ Envoyer un mail » : sans connexion ni base (patient et praticien FICTIFS en mémoire).
// Vérifie la fenêtre, l'objet neutre, le message vide, l'avertissement HDS, le mailto produit.
test('envoyer un mail : fenêtre, objet neutre, message vide, mailto', async ({
  page,
}, testInfo) => {
  const dialogues: string[] = [];
  page.on('dialog', (d) => {
    dialogues.push(d.message());
    d.accept();
  });
  const erreurs: string[] = [];
  page.on('pageerror', (e) => erreurs.push(String(e)));
  await page.goto('/index.html');
  await page.addStyleTag({
    content:
      '#biomeca-app{display:block !important} #pwa-login, #landing, .landing, [id^="lp-"]{display:none !important}',
  });
  await page.evaluate(() => {
    // eslint-disable-next-line no-eval
    eval(
      `praticiens = [{id:1,nom:'MARTIN',prenom:'Léa',titre:'Ostéopathe',cabinet:'Cabinet fictif',tel:'0100000000'}]; currentPatient = {id:'p1',nom:'FICTIF',prenom:'Paul',email:'paul@exemple.invalid',pratId:1}`
    );
    (window as any).__liens = [];
    HTMLAnchorElement.prototype.click = function () {
      (window as any).__liens.push(this.href);
    };
    // eslint-disable-next-line no-eval
    eval('envoyerRapportMail()');
  });
  const f = page.locator('#mail-modal');
  await expect(f).toBeVisible();
  await expect(f).toContainText('pas couvert par l’hébergement de santé');
  await expect(page.locator('#mail-dest')).toHaveValue('paul@exemple.invalid');
  await expect(page.locator('#mail-objet')).toHaveValue('Message de Cabinet fictif');
  await expect(page.locator('#mail-message')).toHaveValue('');
  await expect(page.locator('#mail-pj')).not.toBeChecked();
  await expect(page.locator('#mail-sig')).toBeChecked();
  await page.screenshot({ path: testInfo.outputPath('fenetre-mail.png') });
  await page.fill('#mail-message', 'Bonjour, votre rendez-vous est confirmé.');
  await page.check('#mail-pj');
  await page.click('#mail-ouvrir');
  await expect(f).toBeHidden();
  const liens = await page.evaluate(() => (window as any).__liens);
  expect(liens).toHaveLength(1);
  const u = new URL(liens[0].replace('mailto:', 'http://x/'));
  expect(decodeURIComponent(u.pathname.slice(1))).toBe('paul@exemple.invalid');
  expect(u.searchParams.get('subject')).toBe('Message de Cabinet fictif');
  const corps = u.searchParams.get('body') || '';
  expect(corps).toContain('Bonjour, votre rendez-vous est confirmé.');
  expect(corps).toContain('Pièce jointe à ajouter');
  expect(corps).toContain('Léa MARTIN');
  expect(corps.toLowerCase()).not.toContain('bilan');
  // Échap ferme ; destinataire vide : pas de mail.
  await page.evaluate(() => {
    // eslint-disable-next-line no-eval
    eval(`currentPatient.email=''; envoyerRapportMail()`);
  });
  await page.click('#mail-ouvrir');
  await expect(page.locator('#mail-modal')).toBeVisible();
  expect(await page.evaluate(() => (window as any).__liens.length)).toBe(1);
  await page.keyboard.press('Escape');
  await expect(page.locator('#mail-modal')).toHaveCount(0);
  expect(dialogues).toEqual([]);
  expect(erreurs).toEqual([]);
});
