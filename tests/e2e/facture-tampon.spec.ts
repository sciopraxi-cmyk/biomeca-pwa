import { test, expect } from '@playwright/test';

// Facture : tampon rouge « ACQUITTÉE » ou bandeau « NON RÉGLÉE », rendus dans la page d'impression.
// Sans connexion ni base : facture FICTIVE.
test('facture : tampon acquittée et bandeau non réglée à l’impression', async ({
  page,
}, testInfo) => {
  const erreurs: string[] = [];
  page.on('pageerror', (e) => erreurs.push(String(e)));
  await page.goto('/index.html');
  const fiche = (reglee: boolean) =>
    `({id:'f1',type:'facture',statut:'emis',numero:'F-2027-0001',date_document:'2027-01-10',
      emetteur:{nom:'Dr Fictif',siret:'12345678900012'},patient:{nom:'Martin',prenom:'Paul'},
      regime:'standard',lignes:[{libelle:'Consultation',qte:1,prix_cents:6000,base_remboursable_cents:0}],
      total_fixe:true,total_cents:6000,mention_tva:'TVA non applicable, article 261-4-1° du CGI'
      ${reglee ? ",paiement_mode:'carte',paiement_date:'2027-01-12'" : ''}})`;
  for (const [nom, reglee] of [
    ['acquittee', true],
    ['non-reglee', false],
  ] as const) {
    const html = await page.evaluate((src) => {
      // eslint-disable-next-line no-eval
      return eval(`_htmlPageImpressionDocument(${src})`);
    }, fiche(reglee));
    await page.setContent(html);
    await expect(page.locator('.doc-etat-reglement')).toHaveAttribute(
      'data-etat',
      reglee ? 'acquittee' : 'non-reglee'
    );
    await page.screenshot({
      path: testInfo.outputPath(`facture-${nom}.png`),
      clip: { x: 250, y: 0, width: 780, height: 420 },
    });
  }
  expect(erreurs).toEqual([]);
});
