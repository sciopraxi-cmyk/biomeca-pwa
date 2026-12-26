import { test, expect, type Page } from '@playwright/test';
import { login, requireCredentials } from './fixtures/auth';

// Bilan ostéopathie, lot O1 : création, onglets, accueil/consentement, anamnèse, drapeaux, STarT Back.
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
  // Les dialogues sont déjà acceptés par le gestionnaire du beforeEach (en accepter un 2e fois échoue).
  await carte.first().locator('button', { hasText: '✕' }).click();
  await expect(carte).toHaveCount(0, { timeout: 10_000 });
}

async function capture(page: Page, nom: string, carte?: string) {
  const dossier = process.env.OSTEO_CAPTURES;
  if (!dossier) return;
  // La liste des patients est trop lourde pour une pleine page : capture de la carte du patient seule.
  if (carte) {
    await page
      .locator('#pt-list-el > div', { has: page.locator(`text=${PRENOM} ${carte}`) })
      .first()
      .screenshot({ path: `${dossier}/${nom}.png`, timeout: 60_000 });
    return;
  }
  await page.screenshot({ path: `${dossier}/${nom}.png`, fullPage: true, timeout: 60_000 });
}

// Clic réel : l'utilisateur clique la pastille (le bouton radio est masqué).
async function pill(page: Page, nom: string, valeur: string) {
  await page.locator(`label.osteo-pill:has(input[name="${nom}"][value="${valeur}"])`).click();
}

function cartePatient(page: Page, nom: string) {
  return page.locator('#pt-list-el > div', { has: page.locator(`text=${PRENOM} ${nom}`) }).first();
}

// Restes d'un essai interrompu : patients fictifs « E2E Osteo… » supprimés avant de commencer.
async function supprimerRestes(page: Page) {
  for (let i = 0; i < 10; i++) {
    const reste = page.locator('#pt-list-el > div', { has: page.locator(`text=${PRENOM} Osteo`) });
    if ((await reste.count()) === 0) return;
    await reste.first().locator('button', { hasText: '✕' }).click();
    await page.waitForTimeout(500);
  }
}

function carteOsteo(page: Page, nom: string) {
  return page
    .locator('#pt-list-el > div', { has: page.locator(`text=${PRENOM} ${nom}`) })
    .first()
    .locator('.bl-carte', { hasText: 'Ostéopathie' });
}

test.describe('Bilan ostéopathie O1', () => {
  test.setTimeout(150_000); // connexion + base de test distante
  let nom: string;
  let dialogues: string[];

  test.beforeEach(async ({ page }) => {
    requireCredentials();
    nom = `Osteo${Date.now()}`;
    dialogues = [];
    page.on('dialog', (d) => {
      dialogues.push(d.message());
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

  test('création, saisie, rechargement, finalisation', async ({ page }) => {
    await creerPatient(page, nom);
    await capture(page, '1-liste-patients', nom);

    await carteOsteo(page, nom).getByRole('button', { name: 'Initial' }).click();
    await expect(page.locator('#pg-osteo')).toBeVisible();
    await expect(page.locator('#osteo-onglets .osteo-onglet')).toHaveCount(9);
    await expect(page.locator('#osec-0')).toBeVisible();
    await expect(page.locator('#osteo-patient-info')).toContainText(`${PRENOM} ${nom}`);
    await expect(page.locator('#osteo-patient-info')).toContainText('Initial');
    await expect(page.locator('#osteo-age-info')).toContainText('ans');

    // Accueil : consentement, case « mineur » ouvre le bloc représentant.
    await expect(page.locator('#osteo-consent-etat')).toContainText('non enregistré');
    await page.locator('[data-field="os_consent_ok"]').check();
    await page.fill('[data-field="os_consent_date"]', '2026-12-22');
    await expect(page.locator('#osteo-consent-etat')).toContainText('Consentement recueilli');
    await expect(page.locator('[data-si="os_mineur"]')).toBeHidden();
    await page.locator('[data-field="os_mineur"]').check();
    await expect(page.locator('[data-si="os_mineur"]')).toBeVisible();
    await page.locator('[data-field="os_nourrisson6"]').check();
    await expect(page.locator('[data-si="os_nourrisson6"]')).toContainText('moins de 6 mois');
    await page.locator('label.osteo-pill', { hasText: 'Non obtenu' }).click();
    await expect(page.locator('[data-si-val="os_cervical=absent"]')).toBeVisible();
    await capture(page, '2-accueil');

    // Anamnèse.
    await page.click('#osteo-onglet-1');
    await expect(page.locator('#osec-1')).toBeVisible();
    await page.fill('[data-field="os_motif"]', 'Douleur lombaire fictive');
    await page.fill('[data-field="os_psfs_1_act"]', 'Marcher');
    await page.selectOption('[data-field="os_psfs_1_score"]', '4');
    await page.selectOption('[data-field="os_psfs_2_score"]', '7');
    await expect(page.locator('#osteo-psfs-moy')).toContainText('5,5');
    await page.locator('[data-field="os_sys_digestif"]').check();
    await expect(page.locator('[data-si="os_sys_digestif"]')).toBeVisible();
    await capture(page, '3-anamnese');

    // Drapeaux.
    await page.click('#osteo-onglet-2');
    await expect(page.locator('#osteo-rf-bandeau')).toContainText('non passée en revue');
    await page.locator('[data-field="os_rf_cancer"]').check();
    await expect(page.locator('#osteo-rf-bandeau')).toContainText('1 drapeau rouge relevé');
    await expect(page.locator('#osteo-rf-bandeau')).toContainText('valeur diagnostique faible');
    await page.locator('[data-field="os_rf_cauda"]').check();
    await expect(page.locator('#osteo-rf-bandeau')).toContainText('2 drapeaux rouges');
    await expect(page.locator('#osteo-rf-bandeau')).toContainText('en priorité');
    // STarT Back : 6 « d'accord » dont items 5-8 + gêne « beaucoup » → total 6, sous-score 5 → élevé.
    for (const k of [1, 2, 5, 6, 7, 8]) {
      await pill(page, `os_sbt_${k}`, '1');
    }
    await pill(page, 'os_sbt_3', '0');
    await pill(page, 'os_sbt_4', '0');
    await expect(page.locator('#osteo-sbt-res')).toContainText('risque se calcule');
    await pill(page, 'os_sbt_9', '3');
    await expect(page.locator('#osteo-sbt-res')).toContainText('Risque élevé');
    await expect(page.locator('#osteo-sbt-res')).toContainText('score total 7 / 9');
    await capture(page, '4-drapeaux');

    // Onglet 9 Programme (O3c) : bloc « Programme du patient » monté.
    await page.click('#osteo-onglet-8');
    await expect(page.locator('#osec-8')).toContainText('Programme du patient');
    await capture(page, '5-onglet-programme');

    // Retour à la liste (capture avant de quitter) puis bandeau « en cours ».
    await page.click('#pg-osteo .osteo-retour');
    await expect(page.locator('#pg-patients')).toBeVisible();
    await expect(cartePatient(page, nom)).toContainText('Bilan ostéopathie en cours');
    await capture(page, '6-bandeau-en-cours', nom);

    // Rechargement : la saisie est conservée.
    await page.reload();
    await expect(page.locator('#pwa-login')).toBeHidden({ timeout: 15_000 });
    await expect(page.locator('#pg-patients')).toBeVisible();
    await page
      .locator('#pt-list-el > div', { has: page.locator(`text=${PRENOM} ${nom}`) })
      .first()
      .getByRole('button', { name: /Continuer/ })
      .last()
      .click();
    await expect(page.locator('#pg-osteo')).toBeVisible();
    await expect(page.locator('[data-field="os_consent_ok"]')).toBeChecked();
    await expect(page.locator('[data-field="os_nourrisson6"]')).toBeChecked();
    await page.click('#osteo-onglet-1');
    await expect(page.locator('[data-field="os_motif"]')).toHaveValue('Douleur lombaire fictive');
    await expect(page.locator('[data-field="os_psfs_1_score"]')).toHaveValue('4');
    await page.click('#osteo-onglet-2');
    await expect(page.locator('[data-field="os_rf_cauda"]')).toBeChecked();
    await expect(page.locator('#osteo-sbt-res')).toContainText('Risque élevé');

    // Finaliser → archive « Ostéo Initial », ouverture, suppression.
    await page.click('#pg-osteo .osteo-retour');
    await expect(page.locator('#pg-patients')).toBeVisible();
    await page
      .locator('#pt-list-el > div', { has: page.locator(`text=${PRENOM} ${nom}`) })
      .first()
      .getByRole('button', { name: /Finaliser/ })
      .last()
      .click();
    await expect(cartePatient(page, nom)).toContainText('Ostéo Initial');
    await expect(cartePatient(page, nom)).not.toContainText('Bilan ostéopathie en cours');
    await capture(page, '7-archive', nom);
    await page
      .locator('#pt-list-el > div', { has: page.locator(`text=${PRENOM} ${nom}`) })
      .first()
      .locator('.osteo-ligne-archive', { hasText: 'Ostéo Initial' })
      .getByRole('button', { name: 'Ouvrir' })
      .click();
    await expect(page.locator('#pg-osteo')).toBeVisible();
    await expect(page.locator('#osteo-patient-info')).toContainText('Ostéo Initial');
    await expect(page.locator('[data-field="os_consent_ok"]')).toBeChecked();

    // Aucun dialogue bloquant n'a été déclenché pendant l'ouverture/rechargement (seuls ceux du patient/suppression).
    expect(dialogues.filter((m) => /ostéo/i.test(m))).toEqual([]);
  });

  test('téléphone : aucun débordement horizontal', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await creerPatient(page, nom);
    await carteOsteo(page, nom).getByRole('button', { name: 'Initial' }).click();
    await expect(page.locator('#pg-osteo')).toBeVisible();
    for (const i of [0, 1, 2, 5]) {
      await page.click(`#osteo-onglet-${i}`);
      await page.waitForTimeout(100);
      const debord = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth
      );
      expect(debord).toBeLessThanOrEqual(0);
      await capture(page, `tel-${i}`);
    }
  });
});
