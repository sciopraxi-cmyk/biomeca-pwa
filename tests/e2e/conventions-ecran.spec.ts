// Lot 2c — écran de signature des conventions (js/conventions.js) : base simulée, aucun réseau, textes fictifs.
import { test, expect, type Page } from '@playwright/test';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RACINE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const DOCS = ['essai', 'charte', 'dpa'].map((t, i) => ({
  document_id: 'doc-' + t,
  type: t,
  version: 1,
  titre: 'Document fictif ' + t,
  empreinte: 'e' + i,
  texte: ('TEXTE DE TEST ' + t + ' — ligne fictive.\n').repeat(60),
}));

async function monter(page: Page, mode: 'normal' | 'obsolete' | 'eteint' = 'normal') {
  await page.addInitScript((m) => {
    const w = window as any;
    w.SUPA_URL = 'https://x.supabase.co';
    w.appels = [];
    w.logout = 0;
    w.pwaLogout = () => {
      w.logout++;
    };
    let obsolete = m === 'obsolete';
    w.authFetch = async (_u: string, o: any) => {
      const c = JSON.parse(o.body);
      w.appels.push(c);
      const rep = (s: number, b: any) => ({ ok: s < 400, status: s, json: async () => b });
      if (c.action === 'lire') {
        if (m === 'eteint')
          return rep(200, { ok: true, obligatoire: false, completes: true, a_signer: [] });
        return rep(200, { ok: true, obligatoire: true, completes: false, a_signer: w.DOCS });
      }
      if (obsolete) {
        obsolete = false;
        w.DOCS = w.DOCS.map((d: any) => ({ ...d, version: 2, empreinte: 'n' + d.empreinte }));
        return rep(409, { ok: false, error: 'convention_obsolete' });
      }
      return rep(200, { ok: true, completes: true });
    };
  }, mode);
  // Origine fictive (sessionStorage exige une vraie origine) ; aucune requête ne sort.
  await page.route('https://harness.invalid/', (r) =>
    r.fulfill({ contentType: 'text/html', body: '<!doctype html><body style="margin:0"></body>' })
  );
  await page.goto('https://harness.invalid/');
  await page.evaluate((d) => {
    (window as any).DOCS = d;
  }, DOCS);
  await page.addStyleTag({
    content:
      ':root{--card:#fff;--bg:#f4f6f8;--txt:#222;--mut:#667;--dim:#bbb;--blue:#2c6fbb;--red:#c0392b}',
  });
  await page.addScriptTag({ path: path.join(RACINE, 'js', 'conventions.js') });
}
async function signer(page: Page) {
  const cv = page.locator('#conv-trace');
  const b = (await cv.boundingBox())!;
  await page.mouse.move(b.x + 30, b.y + 100);
  await page.mouse.down();
  for (let i = 0; i < 20; i++) await page.mouse.move(b.x + 30 + i * 10, b.y + 100 + (i % 2) * 30);
  await page.mouse.up();
}
const ouvrir = (page: Page) =>
  page.evaluate(() => {
    (window as any).fin = (window as any).Conventions.verifier('essai');
  });
const bas = (page: Page) =>
  page.locator('#conv-lecteur').evaluate((e) => {
    e.scrollTop = e.scrollHeight;
  });

test('interrupteur éteint : aucun écran, on continue', async ({ page }) => {
  await monter(page, 'eteint');
  expect(await page.evaluate(() => (window as any).Conventions.verifier('essai'))).toBe(true);
  await expect(page.locator('#modal-conventions')).toHaveCount(0);
});

test('bouton verrouillé tant que : pas lu jusqu’en bas, case non cochée, pas de tracé ; puis envoi complet', async ({
  page,
}) => {
  await monter(page);
  const fin = page.evaluate(() => (window as any).Conventions.verifier('essai'));
  await expect(page.locator('#modal-conventions')).toBeVisible();
  await expect(page.locator('#conv-sortie')).toBeVisible();
  await expect(page.locator('#conv-signer')).toBeDisabled();
  await expect(page.locator('#conv-accepte')).toBeDisabled(); // pas lu jusqu'en bas
  await signer(page);
  await expect(page.locator('#conv-signer')).toBeDisabled();
  await bas(page);
  await expect(page.locator('#conv-accepte')).toBeEnabled();
  await expect(page.locator('#conv-signer')).toBeDisabled(); // case non cochée
  await page.locator('#conv-accepte').check();
  await expect(page.locator('#conv-signer')).toBeEnabled();
  await page.locator('#conv-effacer').click();
  await expect(page.locator('#conv-signer')).toBeDisabled(); // tracé effacé
  await signer(page);
  await page.locator('#conv-signer').click();
  expect(await fin).toBe(true);
  const acc = await page.evaluate(() =>
    (window as any).appels.find((a: any) => a.action === 'accepter')
  );
  expect(acc.accepte).toBe(true);
  expect(acc.parcours).toBe('essai');
  expect(acc.trace).toMatch(/^data:image\/png;base64,/);
  expect(acc.trace.length).toBeGreaterThan(1500); // un vrai PNG 600×220 tracé, pas une image vide
  expect(acc.documents).toEqual(
    DOCS.map((d) => ({ document_id: d.document_id, empreinte: d.empreinte }))
  );
  await expect(page.locator('#modal-conventions')).toHaveCount(0);
});

test('un effleurement (un point) ne compte pas comme signature', async ({ page }) => {
  await monter(page);
  await ouvrir(page);
  await bas(page);
  await page.locator('#conv-accepte').check();
  const b = (await page.locator('#conv-trace').boundingBox())!;
  await page.mouse.click(b.x + 50, b.y + 50);
  await expect(page.locator('#conv-signer')).toBeDisabled();
});

test('texte republié (409) : relecture et nouvelle version affichée, rien n’est accepté à l’aveugle', async ({
  page,
}) => {
  await monter(page, 'obsolete');
  const fin = page.evaluate(() => (window as any).Conventions.verifier('abonnement'));
  await bas(page);
  await page.locator('#conv-accepte').check();
  await signer(page);
  await page.locator('#conv-signer').click();
  await expect(page.locator('#conv-lecteur')).toContainText('version 2');
  await expect(page.locator('#conv-signer')).toBeDisabled(); // tout est à refaire sur la nouvelle version
  await expect(page.locator('#conv-accepte')).toBeDisabled();
  await bas(page);
  await page.locator('#conv-accepte').check();
  await signer(page);
  await page.locator('#conv-signer').click();
  expect(await fin).toBe(true);
});

test('« Se déconnecter » appelle pwaLogout, il n’y a aucun bouton fermer', async ({ page }) => {
  await monter(page);
  await ouvrir(page);
  await expect(page.locator('#modal-conventions button')).toHaveCount(3); // effacer, signer, déconnecter
  await page.locator('#conv-sortie').click();
  expect(await page.evaluate(() => (window as any).logout)).toBe(1);
  await expect(page.locator('#modal-conventions')).toBeVisible();
});

test('texte affiché en texte brut : le HTML du document n’est jamais interprété', async ({
  page,
}) => {
  await monter(page);
  await page.evaluate(() => {
    (window as any).DOCS[0].texte = '<img src=x onerror="window.pirate=1"><b>gras</b>';
  });
  await ouvrir(page);
  await expect(page.locator('#conv-lecteur')).toContainText('<b>gras</b>');
  expect(await page.evaluate(() => (window as any).pirate)).toBeUndefined();
});

for (const [nom, vp] of [
  ['mobile', { width: 390, height: 780 }],
  ['bureau', { width: 1280, height: 800 }],
] as const) {
  test('captures ' + nom, async ({ page }) => {
    await page.setViewportSize(vp);
    await monter(page);
    await ouvrir(page);
    await expect(page.locator('#modal-conventions')).toBeVisible();
    await page.screenshot({ path: `/tmp/conv-${nom}-1-debut.png` });
    await bas(page);
    await page.locator('#conv-accepte').check();
    await signer(page);
    await page.screenshot({ path: `/tmp/conv-${nom}-2-pret.png` });
  });
}
