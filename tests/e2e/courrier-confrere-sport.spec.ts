import { test, expect } from '@playwright/test';

// Courrier à un confrère, bilan SPORT (O4d). Sans connexion ni base : patient, praticien et bilan
// FICTIFS posés en mémoire ; le rapport est rendu par le vrai constructeur du rapport sport.
test('courrier sport : une case par section, sensibles décochées mais cochables, PDF', async ({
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
    eval(`praticiens = [{id:1,nom:'MARTIN',prenom:'Léa',titre:'Podologue',cabinet:'Cabinet fictif',adresse:'1 rue Fictive',tel:'0100000000'}];
      currentPatient = {id:1,pratId:1,prenom:'Jean',nom:'Fictif',ddn:'1985-06-15',date:'20/12/2026',sport:'Course',medecinTraitant:'Martin Dupont',mesures:{'kfppa-marche':{photos:[{side:'',angleD:10,angleG:12,dataUrl:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='},{side:'D',angle:25,dataUrl:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='},{side:'G',angle:27,dataUrl:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='}]}},
        bilanData:{motif:'Douleur talon MOTIFVISIBLE',antecedents:'Entorse ATCDVISIBLE',douleur_oui_non:'oui',eva:'6',notes_libres:'NOTEPRIVEE',notes_rapport:false}}`);
    // eslint-disable-next-line no-eval
    const r = eval(
      '_buildSportRapportContentHTML(currentPatient, praticiens[0], {}, [], {}, null)'
    );
    document.getElementById('rpt-body')!.innerHTML =
      '<div><style>#rpt-body .rp-section-title{color:#123456}</style><div class="rp-hdr">ENTETEFICTIF</div><div class="rp-pt-info">' +
      r.patientHTML +
      '</div><div>' +
      r.bodyHTML +
      '</div></div>';
    document.querySelectorAll('.page').forEach((p) => p.classList.remove('active'));
    document.getElementById('pg-rapport')!.classList.add('active');
  });
  // bouton ajouté à côté de « Envoyer un mail »
  const bouton = page.locator('#pg-rapport [data-cc-bouton="sport"]');
  await expect(bouton).toHaveCount(1);
  await expect(bouton).toHaveText('✉️ Courrier à un confrère');
  await bouton.click();
  await expect(page.locator('#pg-courrier-confrere')).toBeVisible();
  const cases = page.locator('#courrier-confrere-form input[type=checkbox]');
  const n = await cases.count();
  expect(n).toBeGreaterThan(1);
  const titres = await page
    .locator('#courrier-confrere-form label:has(input[type=checkbox])')
    .allTextContents();
  await testInfo.attach('sections', { body: titres.join('\n') });
  const cadre = page.frameLocator('#courrier-confrere-body iframe');
  await expect(cadre.locator('body')).toContainText('MOTIFVISIBLE');
  await expect(cadre.locator('body')).toContainText('ENTETEFICTIF');
  await expect(cadre.locator('body')).toContainText('Courrier au médecin');
  await expect(cadre.locator('body')).toContainText('Dr Martin Dupont');
  // mise en page du rapport conservée : côtés D/G côte à côte (CSS .rp-* de l'application reprise)
  const grille = await page.locator('#courrier-confrere-body iframe').evaluate((f) => {
    const g = (f as HTMLIFrameElement).contentDocument!.querySelector('.rp-side-grid');
    return g ? getComputedStyle(g).display : 'absent';
  });
  expect(grille).toBe('grid');
  // notes libres : décochées par défaut, rien d'exclu : cochable
  await expect(cadre.locator('body')).not.toContainText('NOTEPRIVEE');
  const caseNotes = page.locator('#courrier-confrere-form label:has-text("Notes") input');
  await expect(caseNotes).toHaveCount(1);
  await expect(caseNotes).not.toBeChecked();
  await caseNotes.check();
  await expect(cadre.locator('body')).toContainText('NOTEPRIVEE');
  await caseNotes.uncheck();
  await expect(cadre.locator('body')).not.toContainText('NOTEPRIVEE');
  // aperçu modifiable
  const mode = await page
    .locator('#courrier-confrere-body iframe')
    .evaluate((f) => (f as HTMLIFrameElement).contentDocument!.designMode);
  expect(mode).toBe('on');
  await page.screenshot({ path: testInfo.outputPath('courrier-sport.png'), fullPage: true });
  // PDF réel
  const pdf = await page.pdf({ format: 'A4', printBackground: true });
  expect(pdf.length).toBeGreaterThan(5000);
  expect(dialogues).toEqual([]);
  expect(erreurs).toEqual([]);
});
