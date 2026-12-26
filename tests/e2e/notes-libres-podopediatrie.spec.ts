import { writeFileSync } from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import { login, requireCredentials } from './fixtures/auth';

// Bilan podopédiatrie : onglet final « Notes libres ». Patient FICTIF, supprimé en fin de test.
// PODOPEDIATRIE_CAPTURES=<dossier> écrit des captures (hors dépôt).

const PRENOM = 'E2E';
const TEXTE = 'Ligne un du praticien\nLigne deux <b>non gras</b>';

async function supprimerPatient(page: Page, nom: string) {
  const carte = page.locator('#pt-list-el > div', { has: page.locator(`text=${PRENOM} ${nom}`) });
  if ((await carte.count()) === 0) return;
  await carte.first().locator('button', { hasText: '✕' }).click();
  await expect(carte).toHaveCount(0, { timeout: 10_000 });
}

async function rapport(page: Page) {
  // le rapport est construit (asynchrone) depuis l'état courant de l'écran
  return page.evaluate(async () => {
    const html: string = await eval('buildPodopediatrieRapportHTML')();
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const corps = doc.querySelector('.rp-body')!;
    const dernier = corps.lastElementChild as HTMLElement | null;
    return {
      aNotes: html.includes('Notes du praticien'),
      echappe: html.includes('&lt;b&gt;non gras&lt;/b&gt;'),
      texte: doc.body.textContent || '',
      dernier: dernier ? (dernier.textContent || '').trim().slice(0, 60) : '',
    };
  });
}
async function ouvrir(page: Page, nom: string, rechargement: boolean) {
  await page.evaluate(
    async ({ n, rech }: { n: string; rech: boolean }) => {
      const p = eval('patients').find((x: any) => x.nom === n);
      if (!rech) {
        p.bilanDataPodopediatrie = { periode: 'IV', ageMonths: 150 };
        p.currentBilanPodopediatrieSousType = 'initial';
      }
      await eval('selectPatient')(p);
      eval('nav')('pg-podopediatrie');
    },
    { n: nom, rech: rechargement }
  );
}

test('podopédiatrie : onglet Notes libres, enregistrement, rapport, jamais au portail', async ({
  page,
}) => {
  test.setTimeout(240_000);
  requireCredentials();
  const erreurs: string[] = [];
  page.on('pageerror', (e) => erreurs.push(e.message));
  page.on('dialog', (d) => d.accept());
  const nom = `NotesPodo${Date.now()}`;
  const dossier = process.env.PODOPEDIATRIE_CAPTURES;
  await login(page);
  try {
    await page.click('button:has-text("Nouveau patient")');
    await page.fill('#np-nom', nom);
    await page.fill('#np-prenom', PRENOM);
    await page.fill('#np-ddn', '2014-06-15');
    await page.click('button:has-text("Créer le dossier")');
    await expect(page.locator('#modal-new-patient')).toBeHidden({ timeout: 10_000 });
    await ouvrir(page, nom, false);

    // onglets : Notes libres juste avant Synthèse, Rapport en dernier
    await page.waitForTimeout(300);
    const onglets = await page.locator('.podopediatrie-tab').allTextContents();
    expect(onglets).toHaveLength(13);
    expect(onglets[9]).toContain('Notes libres');
    expect(onglets[10]).toContain('Synthèse');
    expect(onglets[11]).toContain('Conclusion');
    expect(onglets[12]).toContain('Rapport');
    await page.click('#pdptab-9');
    await expect(page.locator('#pdpsec-9')).toBeVisible();
    await expect(page.locator('[data-field="podo_notes_libres"]')).toHaveAttribute('rows', '14');
    await expect(page.locator('#podo-notes-rapport')).not.toBeChecked();
    await expect(page.locator('[data-field="podo_notes_libres"] + button')).toHaveCount(1, {
      timeout: 5_000,
    });
    // la synthèse (onglet 10) et la conclusion (onglet 11) restent fonctionnelles
    await page.click('#pdptab-10');
    await expect(page.locator('#podopediatrie-synthese-body')).toBeVisible();
    await page.click('#pdptab-11');
    await page.fill('[data-field="podo_conclusion_txt"]', 'conclusion fictive');
    await page.click('#pdptab-9');
    await page.fill('[data-field="podo_notes_libres"]', TEXTE);
    if (dossier)
      await page.screenshot({ path: `${dossier}/podopediatrie-onglet.png`, fullPage: true });

    // case décochée : rien dans le rapport
    let r = await rapport(page);
    expect(r.aNotes).toBe(false);
    expect(r.texte).not.toContain('Ligne un du praticien');
    // case cochée : bloc en dernier, texte échappé
    await page.check('#podo-notes-rapport');
    r = await rapport(page);
    expect(r.aNotes).toBe(true);
    expect(r.echappe).toBe(true);
    expect(r.texte).toContain('Ligne un du praticien');
    expect(r.dernier).toContain('Notes du praticien');
    // onglet Rapport (le dernier) : l'aperçu contient les notes
    await page.click('#pdptab-12');
    await page.waitForFunction(
      () => {
        const f = document.querySelector(
          '#podopediatrie-rapport-body iframe'
        ) as HTMLIFrameElement | null;
        return !!f && f.srcdoc.includes('Notes du praticien');
      },
      undefined,
      { timeout: 15_000 }
    );
    const apercu = await page.evaluate(() => {
      const f = document.querySelector('#podopediatrie-rapport-body iframe') as HTMLIFrameElement;
      return f.srcdoc;
    });
    expect(apercu).toContain('Ligne un du praticien');
    if (dossier)
      await page.screenshot({ path: `${dossier}/podopediatrie-rapport.png`, fullPage: true });
    if (dossier) writeFileSync(`${dossier}/podopediatrie-rapport.html`, apercu);
    // publication au patient : le HTML publié ne contient PAS les notes, le reste du rapport y est
    const publie: string = await page.evaluate(() => eval('_portailHtmlRapport')('podopediatrie'));
    expect(publie).toContain('conclusion fictive');
    expect(publie).not.toContain('Ligne un du praticien');
    expect(publie).not.toContain('Notes du praticien');

    // enregistrement et rechargement
    await page.evaluate(() => eval('nav')('pg-patients'));
    await page.waitForTimeout(3000);
    const stocke: any = await page.evaluate(
      '({t: currentPatient.bilanDataPodopediatrie.podo_notes_libres, c: currentPatient.bilanDataPodopediatrie.podo_notes_rapport})'
    );
    expect(stocke).toEqual({ t: TEXTE, c: true });
    await page.reload();
    await expect(page.locator('#pwa-login')).toBeHidden({ timeout: 20_000 });
    await expect(
      page.locator('#pt-list-el > div', { has: page.locator(`text=${PRENOM} ${nom}`) }).first()
    ).toBeVisible({ timeout: 30_000 });
    await ouvrir(page, nom, true);
    await page.click('#pdptab-9');
    await expect(page.locator('[data-field="podo_notes_libres"]')).toHaveValue(TEXTE);
    await expect(page.locator('#podo-notes-rapport')).toBeChecked();
    expect(erreurs).toEqual([]);
  } finally {
    try {
      await page.goto('/index.html');
      await expect(page.locator('#pg-patients')).toBeVisible({ timeout: 15_000 });
      await supprimerPatient(page, nom);
    } catch {
      // nettoyage au mieux
    }
  }
});
