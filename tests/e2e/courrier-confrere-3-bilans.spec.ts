import { test, expect } from '@playwright/test';

// Courrier à un confrère : posturo, pédicurie, podopédiatrie (O4d, suite). Sans connexion ni base :
// rapports FICTIFS (même structure HTML que les vrais rapports) injectés à la place du rapport affiché.
const POSTURO = `<!doctype html><html><head><style>*{margin:0}.section-title{display:flex}</style></head><body><div class="rp-page"><div class="header"><b>ENTETEPOST</b></div>
<div class="section"><div class="section-title"><div class="section-num">1</div><div class="section-label">Anamnèse</div><div class="section-line"></div></div><div class="section-body"><div class="item">MOTIFPOST</div></div></div>
<div class="section"><div class="section-title"><div class="section-num">2</div><div class="section-label">Morphostatique</div><div class="section-line"></div></div><div class="section-body"><img src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="></div></div>
<div class="section"><div class="section-title"><div class="section-num">3</div><div class="section-label">Notes du praticien</div><div class="section-line"></div></div><div class="section-body"><div class="item" data-notes-praticien="item">NOTEPOST</div></div></div>
<div class="section"><div class="section-title"><div class="section-num">4</div><div class="section-label">Vide</div><div class="section-line"></div></div><div class="section-body"></div></div>
</div></body></html>`;
const PEDI = `<!doctype html><html><head><style>.rp-body{counter-reset:rps}</style></head><body><div class="rp-page"><div class="header"><b>ENTETEPED</b></div><div class="rp-body">
<div class="rp-synthese-fond"><div style="margin-bottom:14px;"><div class="rp-section-title" style="font-size:12px;">📋 Anamnèse</div><ul><li>MOTIFPED</li></ul></div>
<div style="padding:0 24px;"><div style="font-size:10px;text-transform:uppercase;border-bottom:2px solid #333;">📷 Photos plantaires</div><img src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="></div>
<div style="margin-bottom:14px;"><div class="rp-section-title">🦶 Examen</div><ul><li>EXAMPED</li></ul></div></div>
<div class="rp-section" data-notes-praticien="bloc"><div class="rp-section-title">Notes du praticien</div><div>NOTEPED</div></div>
</div></div></body></html>`;

async function preparer(page: import('@playwright/test').Page) {
  await page.goto('/index.html');
  await page.addStyleTag({
    content:
      '#biomeca-app{display:block !important} #pwa-login, #landing, .landing, [id^="lp-"]{display:none !important}',
  });
  await page.evaluate(() => {
    // eslint-disable-next-line no-eval
    eval(
      `praticiens = [{id:1,nom:'MARTIN',prenom:'Léa',titre:'Podologue',cabinet:'Cabinet fictif'}]; currentPatient = {id:1,pratId:1,prenom:'Jean',nom:'Fictif',ddn:'1985-06-15',date:'20/12/2026',medecinTraitant:'Martin Dupont',bilanDataPosturo:{},bilanDataPedicurie:{},bilanDataPodopediatrie:{}}`
    );
  });
}

test('un bouton « Courrier à un confrère » dans le rapport des 4 bilans', async ({ page }) => {
  const erreurs: string[] = [];
  page.on('pageerror', (e) => erreurs.push(String(e)));
  await preparer(page);
  for (const [m, zone] of [
    ['sport', '#pg-rapport'],
    ['posturo', '#pg-rapport-posturo'],
    ['pedicurie', '#pdsec-11'],
    ['podopediatrie', '#pdpsec-12'],
  ]) {
    await expect(page.locator(`${zone} [data-cc-bouton="${m}"]`)).toHaveCount(1);
  }
  expect(erreurs).toEqual([]);
});

for (const [module, rapport, mode, attendu, notes, retour] of [
  [
    'posturo',
    POSTURO,
    'sections',
    ['Anamnèse', 'Morphostatique', 'Notes du praticien'],
    'NOTEPOST',
    'MOTIFPOST',
  ],
  [
    'pedicurie',
    PEDI,
    'enveloppes',
    ['Anamnèse', 'Photos plantaires', 'Examen', 'Notes du praticien'],
    'NOTEPED',
    'MOTIFPED',
  ],
] as const) {
  test(`courrier ${module} : sections, sensibles décochées mais cochables, numérotation`, async ({
    page,
  }, testInfo) => {
    const erreurs: string[] = [];
    page.on('pageerror', (e) => erreurs.push(String(e)));
    await preparer(page);
    const dec = await page.evaluate(
      ([h, md]) => {
        // eslint-disable-next-line no-eval
        const d = eval('_ccDecouper')(new DOMParser().parseFromString(h, 'text/html'), md);
        return {
          entete: d.entete.includes('ENTETE'),
          blocs: d.blocs.map((b: any) => [
            b.titre.replace(/^\p{Extended_Pictographic}\s*/u, ''),
            b.defaut,
          ]),
        };
      },
      [rapport, mode]
    );
    expect(dec.entete).toBe(true);
    expect(dec.blocs.map((b: any) => b[0])).toEqual(attendu);
    const defauts = Object.fromEntries(dec.blocs as [string, boolean][]);
    expect(defauts['Notes du praticien']).toBe(false);
    if (module === 'posturo') expect(defauts['Morphostatique']).toBe(false); // images seules
    if (module === 'pedicurie') expect(defauts['Photos plantaires']).toBe(false);
    expect(defauts['Anamnèse']).toBe(true);

    // parcours complet : le rapport affiché est remplacé par un rapport fictif
    await page.evaluate((h) => {
      // eslint-disable-next-line no-eval
      eval(`_portailHtmlRapportBrut = async function () { return ${JSON.stringify(h)}; }`);
    }, rapport);
    await page.evaluate((m) => {
      // eslint-disable-next-line no-eval
      eval(`_ccOuvrir('${m}')`);
    }, module);
    await expect(page.locator('#pg-courrier-confrere')).toBeVisible();
    const cadre = page.frameLocator('#courrier-confrere-body iframe');
    await expect(cadre.locator('body')).toContainText(retour);
    await expect(cadre.locator('body')).toContainText('ENTETE');
    await expect(cadre.locator('body')).toContainText('Dr Martin Dupont');
    await expect(cadre.locator('body')).not.toContainText(notes);
    const caseNotes = page.locator('#courrier-confrere-form label:has-text("Notes") input');
    await expect(caseNotes).not.toBeChecked();
    await caseNotes.check();
    await expect(cadre.locator('body')).toContainText(notes);
    // rien n'est exclu : tout se coche
    for (const c of await page.locator('#courrier-confrere-form input[type=checkbox]').all())
      await c.check();
    await expect(cadre.locator('body .rp-body')).toHaveCount(1);
    if (module === 'posturo') {
      // numérotation dans l'ordre des sections gardées
      const nums = await cadre.locator('.section-num').allTextContents();
      expect(nums).toEqual(['1', '2', '3']);
    }
    await page.screenshot({ path: testInfo.outputPath(`${module}.png`), fullPage: true });
    expect(erreurs).toEqual([]);
  });
}

test('section vide ignorée ; notes du praticien proposées même hors rapport', async ({ page }) => {
  await preparer(page);
  const vide = await page.evaluate((h) => {
    // eslint-disable-next-line no-eval
    return eval('_ccDecouper')(
      new DOMParser().parseFromString(h, 'text/html'),
      'sections'
    ).blocs.map((b: any) => b.titre);
  }, POSTURO);
  expect(vide).not.toContain('Vide');
  // posturo : le rapport n'a PAS de bloc notes (case décochée) mais le praticien en a écrit
  const sansNotes = POSTURO.replace(
    /<div class="section"><div class="section-title"><div class="section-num">3[\s\S]*?<\/div><\/div><\/div>\s*(?=<div class="section"><div class="section-title"><div class="section-num">4)/,
    ''
  );
  await page.evaluate((h) => {
    // eslint-disable-next-line no-eval
    eval(
      `currentPatient.bilanDataPosturo = {notesLibres:'NOTEHORSRAPPORT', notesRapport:false}; _portailHtmlRapportBrut = async function () { return ${JSON.stringify(h)}; }; _ccOuvrir('posturo')`
    );
  }, sansNotes);
  await expect(
    page.locator('#courrier-confrere-form label:has-text("Notes du praticien")')
  ).toHaveCount(1);
  await page.locator('#courrier-confrere-form label:has-text("Notes du praticien") input').check();
  await expect(page.frameLocator('#courrier-confrere-body iframe').locator('body')).toContainText(
    'NOTEHORSRAPPORT'
  );
});
