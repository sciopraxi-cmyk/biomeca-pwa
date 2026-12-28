import { test, expect } from '@playwright/test';

// Bilan ostéopathie O4b : courrier au médecin. Sans connexion ni base : patient et praticien
// FICTIFS posés en mémoire ; vérifie le bouton, les blocs, les exclusions, l'aperçu modifiable,
// l'absence de dialogue et un vrai PDF Chromium (fonds d'impression).
test('courrier au médecin : blocs, exclusions, aperçu modifiable, PDF', async ({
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
      `praticiens = [{id:1,nom:'MARTIN',prenom:'Léa',titre:'Ostéopathe',cabinet:'Cabinet fictif',adresse:'1 rue Fictive',tel:'0100000000'}]; currentPatient = {id:1,pratId:1,prenom:'Jean',nom:'Fictif',ddn:'1980-02-03',medecinTraitant:'Martin Dupont',bilanDataOsteo:{os_date_consult:'2026-12-20',os_decision:'orienter',os_motif:'Douleur lombaire fictive MOTIFVISIBLE',os_debut:'progressif',os_rf_cancer:true,os_rf_poids:true,os_atcd_chir:'Appendicectomie',os_medicaments:'Paracétamol',os_hyp_p_cat:'musculo',os_hyp_p_txt:'lombalgie commune',os_notes_libres:'NOTEPRIVEE',os_notes_rapport:true,os_yf_prec:'JAUNEPRIVE',os_ex_lomb_slr_res:'plus',os_ex_lomb_pit_res:'plus'}}`
    );
    // eslint-disable-next-line no-eval
    eval('_osteoCourrierOuvrir()');
  });
  await expect(page.locator('#pg-courrier-osteo')).toBeVisible();
  await expect(page.locator('#oc-medecin')).toHaveValue('Martin Dupont');
  // Destinataire non médecin : liste fixe + « Autre » avec profession libre ; nom non repris.
  await page.selectOption('#oc-dest', 'kine');
  await expect(page.locator('#oc-prof-libre')).toBeHidden();
  await expect(page.locator('#oc-medecin')).toHaveValue('');
  await page.fill('#oc-medecin', 'Paul Durand');
  const cadre0 = page.frameLocator('#courrier-osteo-body iframe');
  await expect(cadre0.locator('body')).toContainText('Paul Durand, masseur-kinésithérapeute');
  await expect(cadre0.locator('body')).toContainText('avis spécialisé est utile');
  await page.selectOption('#oc-dest', 'autre');
  await expect(page.locator('#oc-prof-libre')).toBeVisible();
  await page.fill('#oc-prof-libre', 'ostéopathe animalier');
  await expect(cadre0.locator('body')).toContainText('Paul Durand, ostéopathe animalier');
  await page.selectOption('#oc-dest', 'medecin');
  await page.fill('#oc-medecin', 'Martin Dupont');
  const cadre = page.frameLocator('#courrier-osteo-body iframe');
  await expect(cadre.locator('body')).toContainText('MOTIFVISIBLE');
  await expect(cadre.locator('body')).toContainText('Antécédent de cancer');
  await expect(cadre.locator('body')).toContainText('Dr Martin Dupont');
  await expect(cadre.locator('body')).not.toContainText('NOTEPRIVEE');
  await expect(cadre.locator('body')).not.toContainText('JAUNEPRIVE');
  await expect(cadre.locator('body')).not.toContainText('[C]');
  await expect(cadre.locator('body')).not.toContainText('[B]');
  await expect(cadre.locator('body')).toContainText('Léa');
  await expect(cadre.locator('body')).toContainText('Cabinet fictif');
  await expect(page.getByRole('button', { name: '📤 Publier au patient' })).toBeVisible();
  await expect(page.locator('#oc-etat-publie')).toHaveText('');
  await page.screenshot({ path: testInfo.outputPath('courrier.png'), fullPage: true });
  // rien n'est exclu : les blocs sensibles sont décochés mais cochables
  for (const id of ['notes', 'jaunes', 'exam_c', 'obs']) {
    await expect(page.locator('#oc-bloc-' + id)).not.toBeChecked();
  }
  await page.locator('#oc-bloc-notes').check();
  await expect(cadre.locator('body')).toContainText('NOTEPRIVEE');
  await page.locator('#oc-bloc-jaunes').check();
  await expect(cadre.locator('body')).toContainText('JAUNEPRIVE');
  await page.locator('#oc-bloc-exam_c').check();
  await expect(cadre.locator('body')).toContainText('[C]');
  await page.locator('#oc-bloc-notes').uncheck();
  await page.locator('#oc-bloc-jaunes').uncheck();
  await page.locator('#oc-bloc-exam_c').uncheck();
  await expect(cadre.locator('body')).not.toContainText('NOTEPRIVEE');
  await page.locator('#oc-bloc-atcd').uncheck();
  await expect(cadre.locator('body')).not.toContainText('Appendicectomie');
  await page.locator('input[name="oc-urgence"][value="urgent"]').check();
  await page.fill('#oc-motif', 'Avis sur douleur nocturne');
  await expect(cadre.locator('body')).toContainText('sans délai');
  await expect(cadre.locator('body')).toContainText('Avis sur douleur nocturne');
  expect(
    await page
      .locator('#courrier-osteo-body iframe')
      .evaluate((f: HTMLIFrameElement) => f.contentDocument!.designMode)
  ).toBe('on');
  // vrai PDF Chromium du contenu de l'iframe (fonds colorés conservés)
  const html = await page
    .locator('#courrier-osteo-body iframe')
    .evaluate((f: HTMLIFrameElement) => f.contentDocument!.documentElement.outerHTML);
  const p2 = await page.context().newPage();
  await p2.setContent(html);
  await p2.pdf({ path: testInfo.outputPath('courrier.pdf'), format: 'A4', printBackground: false });
  expect(dialogues).toEqual([]);
  expect(erreurs).toEqual([]);
});
