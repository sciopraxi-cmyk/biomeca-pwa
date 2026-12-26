import { test, expect, type Page } from '@playwright/test';
import { login, requireCredentials } from './fixtures/auth';

// Bilan pédicurie : onglet final « Notes libres ». Patient FICTIF, supprimé en fin de test.
// PEDICURIE_CAPTURES=<dossier> écrit des captures (hors dépôt).

const PRENOM = 'E2E';
const TEXTE = 'Ligne un du praticien\nLigne deux <b>non gras</b>';

async function supprimerPatient(page: Page, nom: string) {
  const carte = page.locator('#pt-list-el > div', { has: page.locator(`text=${PRENOM} ${nom}`) });
  if ((await carte.count()) === 0) return;
  await carte.first().locator('button', { hasText: '✕' }).click();
  await expect(carte).toHaveCount(0, { timeout: 10_000 });
}

async function rapport(page: Page) {
  // le rapport pédicurie est construit depuis la synthèse + l'état courant des notes
  return page.evaluate(() => {
    eval('genererSynthesePedicurie')();
    const html: string = eval('buildPedicurieRapportHTML')();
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

test('pédicurie : onglet Notes libres, enregistrement, rapport, jamais au portail', async ({
  page,
}) => {
  test.setTimeout(240_000);
  requireCredentials();
  const erreurs: string[] = [];
  page.on('pageerror', (e) => erreurs.push(e.message));
  page.on('dialog', (d) => d.accept());
  const nom = `NotesPed${Date.now()}`;
  const dossier = process.env.PEDICURIE_CAPTURES;
  await login(page);
  try {
    await page.click('button:has-text("Nouveau patient")');
    await page.fill('#np-nom', nom);
    await page.fill('#np-prenom', PRENOM);
    await page.fill('#np-ddn', '1985-06-15');
    await page.click('button:has-text("Créer le dossier")');
    await expect(page.locator('#modal-new-patient')).toBeHidden({ timeout: 10_000 });
    await page.evaluate(async (n) => {
      const i = eval('patients').findIndex((p: any) => p.nom === n);
      eval('creerBilanPedicurie')(i, 'initial');
    }, nom);
    await page.evaluate(() => eval('nav')('pg-pedicurie'));

    // onglets : Notes libres juste avant Synthèse, Rapport en dernier
    const onglets = await page.locator('.pedicurie-tab').allTextContents();
    expect(onglets).toHaveLength(11);
    expect(onglets[8]).toContain('Notes libres');
    expect(onglets[9]).toContain('Synthèse');
    expect(onglets[10]).toContain('Rapport');
    await page.click('#pdtab-8');
    await expect(page.locator('#pdsec-9')).toBeVisible();
    await expect(page.locator('[data-field="ped_notes_libres"]')).toHaveAttribute('rows', '14');
    await expect(page.locator('#ped-notes-rapport')).not.toBeChecked();
    await expect(page.locator('[data-field="ped_notes_libres"] + button')).toHaveCount(1, {
      timeout: 5_000,
    });
    // « Notes complémentaires » de l'anamnèse intact
    await page.click('#pdtab-0');
    await page.fill('[data-field="ped_notes_generales"]', 'note anamnèse');
    await page.click('#pdtab-8');
    await page.fill('[data-field="ped_notes_libres"]', TEXTE);
    if (dossier) await page.screenshot({ path: `${dossier}/pedicurie-onglet.png`, fullPage: true });

    // case décochée : rien dans le rapport
    let r = await rapport(page);
    expect(r.aNotes).toBe(false);
    expect(r.texte).not.toContain('Ligne un du praticien');
    // case cochée : bloc en dernier, texte échappé
    await page.check('#ped-notes-rapport');
    r = await rapport(page);
    expect(r.aNotes).toBe(true);
    expect(r.echappe).toBe(true);
    expect(r.texte).toContain('Ligne un du praticien');
    expect(r.dernier).toContain('Notes du praticien');
    // onglet Rapport (le dernier) : l'aperçu contient les notes
    await page.click('#pdtab-10');
    await expect(page.locator('#pedicurie-rapport-body iframe')).toHaveCount(1, {
      timeout: 10_000,
    });
    await page.waitForFunction(
      () => {
        const f = document.querySelector(
          '#pedicurie-rapport-body iframe'
        ) as HTMLIFrameElement | null;
        return !!f && f.srcdoc.includes('Notes du praticien');
      },
      undefined,
      { timeout: 15_000 }
    );
    const apercu = await page.evaluate(() => {
      const f = document.querySelector('#pedicurie-rapport-body iframe') as HTMLIFrameElement;
      return f.srcdoc;
    });
    expect(apercu).toContain('Ligne un du praticien');
    if (dossier)
      await page.screenshot({ path: `${dossier}/pedicurie-rapport.png`, fullPage: true });
    // publication au patient : le HTML publié ne contient PAS les notes, le reste du rapport y est
    await page.fill('[data-field="ped_notes_libres"]', TEXTE).catch(() => undefined);
    const publie: string = await page.evaluate(() => eval('_portailHtmlRapport')('pedicurie'));
    expect(publie).toContain('note anamnèse');
    expect(publie).not.toContain('Ligne un du praticien');
    expect(publie).not.toContain('Notes du praticien');

    // enregistrement et rechargement
    await page.evaluate(() => eval('nav')('pg-patients'));
    await page.waitForTimeout(3000);
    const stocke: any = await page.evaluate(
      '({t: currentPatient.bilanDataPedicurie.ped_notes_libres, c: currentPatient.bilanDataPedicurie.ped_notes_rapport, n: currentPatient.bilanDataPedicurie.ped_notes_generales})'
    );
    expect(stocke).toEqual({ t: TEXTE, c: true, n: 'note anamnèse' });
    await page.reload();
    await expect(page.locator('#pwa-login')).toBeHidden({ timeout: 20_000 });
    await expect(
      page.locator('#pt-list-el > div', { has: page.locator(`text=${PRENOM} ${nom}`) }).first()
    ).toBeVisible({ timeout: 30_000 });
    await page.evaluate(async (n) => {
      const i = eval('patients').findIndex((p: any) => p.nom === n);
      await eval('selectPatient')(eval('patients')[i]);
      eval('nav')('pg-pedicurie');
    }, nom);
    await page.click('#pdtab-8');
    await expect(page.locator('[data-field="ped_notes_libres"]')).toHaveValue(TEXTE);
    await expect(page.locator('#ped-notes-rapport')).toBeChecked();
    await page.click('#pdtab-0');
    await expect(page.locator('[data-field="ped_notes_generales"]')).toHaveValue('note anamnèse');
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
