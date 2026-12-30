import { test, expect } from '@playwright/test';
test.use({ viewport: { width: 1280, height: 692 } });
test('publier : fenêtre large, aperçu entier, tout tient à l’écran', async ({ page }, ti) => {
  page.on('dialog', (d) => {
    console.log('DIALOG', d.message().slice(0, 150));
    d.accept();
  });
  page.on('pageerror', (e) => console.log('PAGEERR', String(e).slice(0, 200)));
  await page.goto('/index.html');
  await page.addStyleTag({
    content:
      '#biomeca-app{display:block !important} #pwa-login, #landing, .landing, [id^="lp-"]{display:none !important}',
  });
  const rap =
    '<!doctype html><html><head><style>*{margin:0}</style></head><body><div class="rp-page" style="width:794px;margin:auto"><div class="header"><b>RAPPORT</b></div>' +
    Array.from(
      { length: 12 },
      (_, i) =>
        `<div class="section"><div class="section-title"><div class="section-num">${i + 1}</div><div class="section-label">Section ${i + 1}</div><div class="section-line"></div></div><div class="section-body"><div class="item">Contenu fictif ${i + 1}</div></div></div>`
    ).join('') +
    '</div></body></html>';
  await page.evaluate((r) => {
    // eslint-disable-next-line no-eval
    eval(`praticiens=[{id:1,nom:'M',prenom:'L',titre:'Podologue'}];
      currentPatient={id:1,_cloudId:'c1',pratId:1,prenom:'Lucy',nom:'Fictive',ddn:'1985-06-15'};
      savePatients=function(){}; _horsConnexion=function(){return false}; _portailAvecCompte=async function(){return true};
      _portailPreparerHtml=async function(h){return h};
      window.__brut=${JSON.stringify(r)};
      _portailHtmlRapportBrut=async function(){return window.__brut}; _portailHtmlRapport=async function(){return window.__brut};`);
  }, rap);
  await page.evaluate(() => {
    // eslint-disable-next-line no-eval
    eval(`portailPublierRapport('posturo')`);
  });
  await page.waitForSelector('#pub-fenetre iframe[data-pub-apercu]');
  await page.waitForTimeout(1500);
  const m = await page.evaluate(() => {
    const r = (s: string) => {
      const e = document.querySelector(s) as HTMLElement;
      const b = e.getBoundingClientRect();
      return [Math.round(b.width), Math.round(b.height)];
    };
    const f = document.querySelector('#pub-fenetre iframe') as HTMLIFrameElement;
    return {
      fenetre: r('#pub-fenetre > div'),
      apercu: r('#pub-fenetre iframe'),
      cases: r('[data-pub-cases]'),
      pageApercu: f.contentDocument!.documentElement.scrollWidth,
    };
  });
  // 1280×692 (écran du praticien) : fenêtre quasi pleine largeur, aperçu large (rapport A4 ≈ 794 px sans défilement horizontal), tout dans l'écran
  expect(m.fenetre[0]).toBeGreaterThanOrEqual(1200);
  expect(m.fenetre[1]).toBeLessThanOrEqual(692);
  expect(m.apercu[0]).toBeGreaterThanOrEqual(850);
  expect(m.apercu[1]).toBeGreaterThanOrEqual(450);
  expect(m.pageApercu).toBeLessThanOrEqual(m.apercu[0]);
  const boutons = await page.locator('#pub-fenetre [data-pub-publier]').boundingBox();
  expect(boutons!.y + boutons!.height).toBeLessThanOrEqual(692);
  await page.screenshot({ path: ti.outputPath('large.png') });
});
