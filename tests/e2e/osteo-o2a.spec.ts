import { test, expect, type Page } from '@playwright/test';
import { login, requireCredentials } from './fixtures/auth';

// Bilan ostéopathie, lot O2a : onglet 4 (observation) et onglet 5 (examen par région).
// Patient FICTIF, supprimé en fin de test. OSTEO_CAPTURES=<dossier> écrit des captures (hors dépôt).

const PRENOM = 'E2E';

async function creerPatient(page: Page, nom: string) {
  await page.click('button:has-text("Nouveau patient")');
  await expect(page.locator('#modal-new-patient')).toBeVisible();
  await page.fill('#np-nom', nom);
  await page.fill('#np-prenom', PRENOM);
  await page.fill('#np-ddn', '1985-06-15');
  await page.click('button:has-text("Créer le dossier")');
  await expect(page.locator('#modal-new-patient')).toBeHidden({ timeout: 10_000 });
  await expect(page.locator('#pg-patients')).toBeVisible();
}

async function supprimerPatient(page: Page, nom: string) {
  const carte = page.locator('#pt-list-el > div', { has: page.locator(`text=${PRENOM} ${nom}`) });
  if ((await carte.count()) === 0) return;
  await carte.first().locator('button', { hasText: '✕' }).click();
  await expect(carte).toHaveCount(0, { timeout: 10_000 });
}

async function supprimerRestes(page: Page) {
  for (let i = 0; i < 10; i++) {
    const reste = page.locator('#pt-list-el > div', { has: page.locator(`text=${PRENOM} Osteo`) });
    if ((await reste.count()) === 0) return;
    await reste.first().locator('button', { hasText: '✕' }).click();
    await page.waitForTimeout(500);
  }
}

async function pill(page: Page, nom: string, valeur: string) {
  await page.locator(`label.osteo-pill:has(input[name="${nom}"][value="${valeur}"])`).click();
}

async function capture(page: Page, nom: string) {
  const dossier = process.env.OSTEO_CAPTURES;
  if (!dossier) return;
  await page.screenshot({ path: `${dossier}/${nom}.png`, fullPage: true, timeout: 60_000 });
}

async function ouvrirBilan(page: Page, nom: string) {
  await page
    .locator('#pt-list-el > div', { has: page.locator(`text=${PRENOM} ${nom}`) })
    .first()
    .locator('.bl-carte', { hasText: 'Ostéopathie' })
    .getByRole('button', { name: 'Initial' })
    .click();
  await expect(page.locator('#pg-osteo')).toBeVisible();
}

test.describe('Bilan ostéopathie O2a', () => {
  test.setTimeout(170_000);
  let nom: string;

  test.beforeEach(async ({ page }) => {
    requireCredentials();
    nom = `Osteo${Date.now()}`;
    page.on('dialog', (d) => {
      d.accept();
    });
    await login(page);
    await supprimerRestes(page);
  });

  test.afterEach(async ({ page }) => {
    try {
      await page.goto('/index.html');
      await expect(page.locator('#pg-patients')).toBeVisible({ timeout: 15_000 });
      await supprimerPatient(page, nom);
    } catch {
      // nettoyage au mieux
    }
  });

  test('observation, cluster sacro-iliaque, rechargement', async ({ page }) => {
    await creerPatient(page, nom);
    await ouvrirBilan(page, nom);

    // Onglet 4 : observation, résumé des autres bilans en lecture seule.
    await page.click('#osteo-onglet-3');
    await expect(page.locator('#osec-3')).not.toContainText('pas encore disponible');
    await page.fill('[data-field="os_obs_fc"]', '72');
    await page.fill('[data-field="os_obs_chaise"]', '11');
    await page.locator('[data-field="os_obs_boiterie"]').check();
    await expect(page.locator('#osteo-autres-bilans')).toContainText('Posturo : aucun bilan');
    await capture(page, 'o2a-1-observation');

    // Onglet 5 : région bassin, cluster de Laslett.
    await page.click('#osteo-onglet-4');
    await page.locator('#osteo-region-bass > summary').click();
    await expect(page.locator('#osteo-cluster-bass')).toContainText(
      'Aucun test du cluster renseigné'
    );
    await pill(page, 'os_ex_bass_dist_res', 'plus');
    await pill(page, 'os_ex_bass_comp_res', 'plus');
    await pill(page, 'os_ex_bass_thigh_res', 'moins');
    await pill(page, 'os_ex_bass_gaen_res', 'nf');
    await expect(page.locator('#osteo-cluster-bass')).toContainText('2 positif(s) sur 3 testé(s)');
    await expect(page.locator('#osteo-cluster-bass')).toContainText('incomplet');
    await expect(page.locator('#osteo-region-n-bass')).toContainText('2 test(s) positif(s)');
    // Test témoin : le cisaillement de cuisse est négatif -> suite par sensibilité décroissante.
    await expect(page.locator('#osteo-temoin-sij')).toContainText(
      'Test témoin : Cisaillement de cuisse'
    );
    await expect(page.locator('#osteo-temoin-sij')).toContainText('négatif');
    await expect(page.locator('#osteo-temoin-sij')).toContainText('sensibilité décroissante');
    await expect(page.locator('#osteo-region-bass .osteo-se').first()).toContainText('Se ');
    await pill(page, 'os_ex_bass_thigh_res', 'plus');
    await expect(page.locator('#osteo-temoin-sij')).toContainText('spécificité décroissante');
    await expect(page.locator('#osteo-temoin-sij li').first()).toContainText(
      'Distraction sacro-iliaque (Sp 81 %'
    );
    await expect(page.locator('#osteo-cluster-bass')).toContainText('Seuil de 3 atteint');
    await pill(page, 'os_ex_bass_thigh_cote', 'd');
    await page.locator('[data-field="os_ex_bass_thigh_dl"]').check();
    await page.fill('[data-field="os_ex_bass_thigh_com"]', 'commentaire fictif');
    await capture(page, 'o2a-2-bassin');

    // Cervical : aide-mémoire vasculaire (questions, pas un test).
    await page.locator('#osteo-region-cerv > summary').click();
    await expect(page.locator('#osteo-vasc-res')).toContainText('ne prouve pas');
    await page.locator('[data-field="os_ex_cerv_vasc_diplopie"]').check();
    await expect(page.locator('#osteo-vasc-res')).toContainText('avis médical est à envisager');
    await capture(page, 'o2a-3-cervical');

    // Épaule : cluster à 3 éléments, mobilité.
    await page.locator('#osteo-region-epau > summary').click();
    await pill(page, 'os_ex_epau_m_abd_act', 'douloureux');
    await pill(page, 'os_ex_epau_arc_res', 'plus');
    await pill(page, 'os_ex_epau_hawk_res', 'plus');
    await expect(page.locator('#osteo-cluster-epau')).toContainText('2 positif(s) sur 2 testé(s)');
    await capture(page, 'o2a-4-epaule');

    // Lombaire : le test de faible preuve [C] est saisissable.
    await page.locator('#osteo-region-lomb > summary').click();
    await pill(page, 'os_ex_lomb_pit_res', 'plus');
    await expect(page.locator('#osteo-region-n-lomb')).toContainText('1 test(s) positif(s)');

    // Retour liste puis réouverture : tout est restauré (autosave et capture avant de quitter).
    await page.click('#pg-osteo .osteo-retour');
    await expect(page.locator('#pg-patients')).toBeVisible();
    await page.reload();
    await expect(page.locator('#pg-patients')).toBeVisible({ timeout: 20_000 });
    await page
      .locator('#pt-list-el > div', { has: page.locator(`text=${PRENOM} ${nom}`) })
      .first()
      .getByRole('button', { name: /Continuer/ })
      .click();
    await expect(page.locator('#pg-osteo')).toBeVisible();
    await page.click('#osteo-onglet-3');
    await expect(page.locator('[data-field="os_obs_fc"]')).toHaveValue('72');
    await expect(page.locator('[data-field="os_obs_boiterie"]')).toBeChecked();
    await page.click('#osteo-onglet-4');
    await expect(page.locator('input[name="os_ex_bass_thigh_res"][value="plus"]')).toBeChecked();
    await expect(page.locator('input[name="os_ex_bass_gaen_res"][value="nf"]')).toBeChecked();
    await expect(page.locator('[data-field="os_ex_bass_thigh_com"]')).toHaveValue(
      'commentaire fictif'
    );
    await expect(page.locator('#osteo-cluster-bass')).toContainText('Seuil de 3 atteint');
    await expect(page.locator('input[name="os_ex_lomb_pit_res"][value="plus"]')).toBeChecked();
    await expect(page.locator('[data-field="os_ex_cerv_vasc_diplopie"]')).toBeChecked();
  });

  test('téléphone : pas de débordement horizontal, régions ouvertes', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await creerPatient(page, nom);
    await ouvrirBilan(page, nom);
    for (const i of [3, 4]) {
      await page.click(`#osteo-onglet-${i}`);
      if (i === 4) {
        for (const r of ['cerv', 'lomb', 'bass', 'epau'])
          await page.locator(`#osteo-region-${r} > summary`).click();
      }
      await page.waitForTimeout(150);
      const debord = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth
      );
      expect(debord).toBeLessThanOrEqual(0);
      await capture(page, `o2a-tel-${i}`);
    }
  });
});
