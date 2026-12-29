import { test, expect, type Page } from '@playwright/test';

// « Publier au patient » : fenêtre de choix par section, aperçu = document publié, avertissement,
// courrier. Sans connexion ni base : patient et rapports FICTIFS ; le réseau (dépôt, partage) est
// remplacé par des espions qui gardent ce qui AURAIT été publié.
const IMG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const SECTIONS = (
  nums: string[]
) => `<!doctype html><html><head><style>*{margin:0}</style></head><body><div class="rp-page"><div class="header"><b>ENTETEPUB</b></div>
<div class="section"><div class="section-title"><div class="section-num">${nums[0]}</div><div class="section-label">Anamnèse</div><div class="section-line"></div></div><div class="section-body"><div class="item">MOTIFPUB</div></div></div>
<div class="section"><div class="section-title"><div class="section-num">${nums[1]}</div><div class="section-label">Drapeaux rouges</div><div class="section-line"></div></div><div class="section-body"><div class="item">DRAPEAUPUB</div></div></div>
<div class="section"><div class="section-title"><div class="section-num">${nums[2]}</div><div class="section-label">Photos</div><div class="section-line"></div></div><div class="section-body"><img src="${IMG}"></div></div>
<div class="footer"><span>Verticy</span></div></div></body></html>`;
const POSTURO = SECTIONS(['1', '2', '3']);
const OSTEO = SECTIONS(['01', '02', '03']);
const PEDI = `<!doctype html><html><head><style>.rp-body{counter-reset:rps}</style></head><body><div class="rp-page"><div class="header"><b>ENTETEPUB</b></div><div class="rp-body">
<div class="rp-synthese-fond"><div style="margin-bottom:14px;"><div class="rp-section-title">📋 Anamnèse</div><ul><li>MOTIFPUB</li></ul></div>
<div style="margin-bottom:14px;"><div class="rp-section-title">🦶 Examen</div><ul><li>EXAMENPUB</li></ul></div></div></div></div></body></html>`;

async function preparer(page: Page, brutParModule: Record<string, string>) {
  await page.goto('/index.html');
  await page.addStyleTag({
    content:
      '#biomeca-app{display:block !important} #pwa-login, #landing, .landing, [id^="lp-"]{display:none !important}',
  });
  await page.evaluate((b) => {
    // eslint-disable-next-line no-eval
    eval(`praticiens=[{id:1,nom:'MARTIN',prenom:'Léa',titre:'Podologue'}];
      currentPatient={id:1,_cloudId:'c1',pratId:1,prenom:'Jean',nom:'Fictif',ddn:'1985-06-15',date:'20/12/2026',
        bilanData:{notes_libres:'NOTESPORT',notes_rapport:false},bilanDataPosturo:{notesLibres:'NOTEPOSTURO',notesRapport:false},
        bilanDataPedicurie:{ped_notes_libres:'NOTEPED',ped_notes_rapport:false},bilanDataOsteo:{os_notes_libres:'NOTEOSTEO'}};
      window.__pub=[]; window.__rpc=[]; window.__alertes=[];
      alert=function(m){window.__alertes.push(String(m))};
      confirm=function(m){window.__confirms=(window.__confirms||[]).concat([String(m)]);return true};
      savePatients=function(){}; _horsConnexion=function(){return false};
      _portailAvecCompte=async function(){return true};
      _portailPreparerHtml=async function(h){return h};
      _portailDeposerFichier=async function(p,h){window.__pub.push(h);return 'chemin/x.html'};
      _portailRpc=async function(n,a){window.__rpc.push([n,a]);return 'id1'};
      window.__brut=${JSON.stringify(b)};
      _portailHtmlRapportBrut=async function(m){return window.__brut[m]||''};
      _portailHtmlRapport=async function(m){return window.__brut[m]||''};`);
  }, brutParModule);
}
const caseDe = (page: Page, titre: string) =>
  page.locator('#pub-fenetre [data-pub-cases] label', { hasText: titre }).locator('input');
const apercu = (page: Page) => page.frameLocator('#pub-fenetre iframe[data-pub-apercu]');

for (const [module, rapport, sensible] of [
  ['posturo', POSTURO, 'Drapeaux rouges'],
  ['osteo', OSTEO, 'Drapeaux rouges'],
] as const) {
  test(`rapport ${module} : fenêtre, cases, aperçu = document publié, renumérotation`, async ({
    page,
  }, testInfo) => {
    const erreurs: string[] = [];
    page.on('pageerror', (e) => erreurs.push(String(e)));
    await preparer(page, { [module]: rapport });
    await page.evaluate((m) => {
      // eslint-disable-next-line no-eval
      eval(`portailPublierRapport('${m}')`);
    }, module);
    await expect(page.locator('#pub-fenetre')).toBeVisible();
    await expect(page.locator('#pub-fenetre')).toContainText('Que voulez-vous montrer à Jean');
    await expect(page.locator('#pub-fenetre [data-pub-avertissement]')).toContainText(
      'sans explication de votre part'
    );
    // une case par section + les notes du praticien (absentes du rapport mais cochables)
    const titres = await page.locator('#pub-fenetre [data-pub-cases] label').allTextContents();
    expect(titres.map((t) => t.trim())).toEqual([
      'Anamnèse',
      'Drapeaux rouges',
      'Photos',
      'Notes du praticien',
    ]);
    await expect(caseDe(page, 'Anamnèse')).toBeChecked();
    await expect(caseDe(page, 'Drapeaux rouges')).toBeChecked();
    await expect(caseDe(page, 'Photos')).not.toBeChecked();
    await expect(caseDe(page, 'Notes du praticien')).not.toBeChecked();
    await expect(apercu(page).locator('body')).toContainText('MOTIFPUB');
    await expect(apercu(page).locator('body')).not.toContainText('NOTE');
    // tout est cochable
    await caseDe(page, 'Notes du praticien').check();
    await expect(apercu(page).locator('body')).toContainText(`NOTE${module.toUpperCase()}`);
    await caseDe(page, 'Notes du praticien').uncheck();
    // décocher une section sensible la retire de l'aperçu ET renumérote
    await caseDe(page, sensible).uncheck();
    await expect(apercu(page).locator('body')).not.toContainText('DRAPEAUPUB');
    const nums = await apercu(page).locator('.section-num').allTextContents();
    expect(nums).toEqual(module === 'osteo' ? ['01'] : ['1']);
    await page.screenshot({ path: testInfo.outputPath(`${module}.png`), fullPage: true });
    // publication : le document déposé EST l'aperçu
    await page.locator('#pub-fenetre [data-pub-publier]').click();
    await expect(page.locator('#pub-fenetre')).toHaveCount(0);
    const res = await page.evaluate(() => ({
      pub: (window as any).__pub,
      rpc: (window as any).__rpc,
      alertes: (window as any).__alertes,
      etat: eval('currentPatient').rapportsPublies,
    }));
    expect(res.pub).toHaveLength(1);
    expect(res.pub[0]).toContain('MOTIFPUB');
    expect(res.pub[0]).not.toContain('DRAPEAUPUB');
    expect(res.pub[0]).not.toContain('NOTE');
    expect(res.rpc).toHaveLength(1);
    expect(res.rpc[0][0]).toBe('documents_partager_rapport');
    expect(res.rpc[0][1].p_patient).toBe('c1');
    expect(res.rpc[0][1].p_titre).toMatch(
      module === 'osteo' ? /^Bilan ostéopathique du / : /^Bilan postural du /
    );
    expect(res.etat[module].date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(res.alertes.join('|')).toContain('Rapport publié');
    expect(erreurs).toEqual([]);
  });
}

test('rapport pédicurie (enveloppes) : sections, retrait, notes cochables', async ({ page }) => {
  await preparer(page, { pedicurie: PEDI });
  await page.evaluate(() => {
    // le texte affiché dans l'onglet fait foi (comme dans l'application)
    (
      document.querySelector('#pg-pedicurie [data-field="ped_notes_libres"]') as HTMLTextAreaElement
    ).value = 'NOTEPED';
    // eslint-disable-next-line no-eval
    eval(`portailPublierRapport('pedicurie')`);
  });
  const titres = (await page.locator('#pub-fenetre [data-pub-cases] label').allTextContents()).map(
    (t) => t.trim().replace(/^\p{Extended_Pictographic}\s*/u, '')
  );
  expect(titres).toEqual(['Anamnèse', 'Examen', 'Notes du praticien']);
  await caseDe(page, 'Examen').uncheck();
  await caseDe(page, 'Notes du praticien').check();
  await page.locator('#pub-fenetre [data-pub-publier]').click();
  const pub: string = await page.evaluate(() => (window as any).__pub[0]);
  expect(pub).toContain('MOTIFPUB');
  expect(pub).toContain('NOTEPED');
  expect(pub).not.toContain('EXAMENPUB');
});

test('rapport sport (vrai constructeur) : notes hors rapport cochables, aucune section → refus', async ({
  page,
}) => {
  await preparer(page, {});
  await page.evaluate(() => {
    // eslint-disable-next-line no-eval
    eval(
      `currentPatient.bilanData={motif:'Douleur talon MOTIFSPORT',antecedents:'ATCDSPORT',notes_libres:'NOTESPORT',notes_rapport:false}; currentPatient.mesures={};`
    );
    // eslint-disable-next-line no-eval
    const r = eval(
      '_buildSportRapportContentHTML(currentPatient, praticiens[0], {}, [], {}, null)'
    );
    // eslint-disable-next-line no-eval
    eval(
      `__brut.sport = '<!doctype html><html><head></head><body><div><div class="rp-hdr">ENTETEPUB</div><div>' + ${JSON.stringify(r.bodyHTML)} + '</div></div></body></html>'`
    );
    // eslint-disable-next-line no-eval
    eval(`portailPublierRapport('sport')`);
  });
  await expect(page.locator('#pub-fenetre')).toBeVisible();
  const n = await page.locator('#pub-fenetre [data-pub-case]').count();
  expect(n).toBeGreaterThan(1);
  await expect(caseDe(page, 'Notes du praticien')).not.toBeChecked();
  await caseDe(page, 'Notes du praticien').check();
  await expect(apercu(page).locator('body')).toContainText('NOTESPORT');
  await caseDe(page, 'Notes du praticien').uncheck();
  // aucune section cochée : bouton désactivé
  for (const c of await page.locator('#pub-fenetre [data-pub-case]').all()) await c.uncheck();
  await expect(page.locator('#pub-fenetre [data-pub-publier]')).toBeDisabled();
  await caseDe(page, 'Anamnèse').check();
  await page.locator('#pub-fenetre [data-pub-publier]').click();
  const pub: string = await page.evaluate(() => (window as any).__pub[0]);
  expect(pub).toContain('MOTIFSPORT');
  expect(pub).not.toContain('NOTESPORT');
});

test('annuler / Échap : rien n’est publié ; bouton ostéo présent ; courriers publiables', async ({
  page,
}) => {
  await preparer(page, { posturo: POSTURO });
  await expect(
    page.locator('#pg-rapport-osteo [onclick^="portailPublierRapport(\'osteo\')"]')
  ).toHaveCount(1);
  await page.evaluate(() => {
    // eslint-disable-next-line no-eval
    eval(`portailPublierRapport('posturo')`);
  });
  await page.locator('#pub-fenetre [data-pub-annuler]').click();
  await expect(page.locator('#pub-fenetre')).toHaveCount(0);
  await page.evaluate(() => {
    // eslint-disable-next-line no-eval
    eval(`portailPublierRapport('posturo')`);
  });
  await page.keyboard.press('Escape');
  await expect(page.locator('#pub-fenetre')).toHaveCount(0);
  const res = await page.evaluate(() => ({
    pub: (window as any).__pub,
    rpc: (window as any).__rpc,
  }));
  expect(res.pub).toEqual([]);
  expect(res.rpc).toEqual([]);

  // courrier posturo : bouton « Publier au patient », confirmation avec avertissement, état
  await page.evaluate(() => {
    // eslint-disable-next-line no-eval
    eval(`_ccOuvrir('posturo')`);
  });
  await expect(page.locator('#pg-courrier-confrere')).toBeVisible();
  const bouton = page.locator('#pg-courrier-confrere button', { hasText: 'Publier au patient' });
  await expect(bouton).toHaveCount(1);
  await page.locator('#courrier-confrere-form input[type=checkbox]').first().uncheck();
  await expect(page.locator('#cc-etat-publie')).toHaveText('');
  await bouton.click();
  await expect.poll(() => page.evaluate(() => (window as any).__rpc.length)).toBe(1);
  const apres = await page.evaluate(() => ({
    pub: (window as any).__pub,
    conf: (window as any).__confirms,
    rpc: (window as any).__rpc,
    etat: eval('currentPatient').rapportsPublies,
  }));
  expect(apres.conf[0]).toContain('sans explication de votre part');
  expect(apres.pub[0]).toContain('Cher Confrère');
  expect(apres.rpc[0][1].p_titre).toMatch(/^Courrier au médecin du /);
  expect(apres.etat.courrier_posturo.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  await expect(page.locator('#cc-etat-publie')).toContainText('✓ à jour');
});
