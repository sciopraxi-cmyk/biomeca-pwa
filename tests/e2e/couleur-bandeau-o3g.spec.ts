import { writeFileSync } from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import { login, requireCredentials } from './fixtures/auth';

// O3g : couleur du bandeau des rapports, une par type de bilan, réglée dans la fiche praticien.
// Praticien et patient FICTIFS, supprimés en fin de test. O3G_CAPTURES=<dossier> écrit les rapports.

const PRENOM = 'E2E';
// clair (texte attendu noir) / foncé (texte attendu blanc)
const COULEURS: Record<string, string> = {
  sport: '#ffee00',
  posturo: '#aa3300',
  pedicurie: '#a9dfbf',
  podopediatrie: '#1a237e',
  osteo: '#f5f5f5',
};
const TEXTE: Record<string, string> = {
  sport: 'rgb(17, 17, 17)',
  posturo: 'rgb(255, 255, 255)',
  pedicurie: 'rgb(17, 17, 17)',
  podopediatrie: 'rgb(255, 255, 255)',
  osteo: 'rgb(17, 17, 17)',
};
const rgb = (h: string) =>
  `rgb(${parseInt(h.slice(1, 3), 16)}, ${parseInt(h.slice(3, 5), 16)}, ${parseInt(h.slice(5, 7), 16)})`;

async function supprimerPatient(page: Page, nom: string) {
  const carte = page.locator('#pt-list-el > div', { has: page.locator(`text=${PRENOM} ${nom}`) });
  if ((await carte.count()) === 0) return;
  await carte.first().locator('button', { hasText: '✕' }).click();
  await expect(carte).toHaveCount(0, { timeout: 10_000 });
}

// Rend le HTML du rapport dans un iframe neuf et lit les styles RÉELLEMENT calculés du bandeau.
async function rendu(page: Page, html: string) {
  return page.evaluate(async (h: string) => {
    const f = document.createElement('iframe');
    f.style.cssText = 'position:fixed;left:-9999px;width:900px;height:600px';
    document.body.appendChild(f);
    await new Promise<void>((ok) => {
      f.onload = () => ok();
      f.srcdoc = h;
    });
    const d = f.contentDocument!;
    const hd = d.querySelector('.header') as HTMLElement;
    const nom = d.querySelector('.header .prat-name') as HTMLElement;
    const r = {
      fond: getComputedStyle(hd).backgroundColor,
      nom: getComputedStyle(nom).color,
      titre: getComputedStyle(d.querySelector('.titre-rapport')!).backgroundColor,
    };
    f.remove();
    return r;
  }, html);
}

const enveloppe = (corps: string) =>
  `<!DOCTYPE html><html><head><meta charset="utf-8"></head><body>${corps}</body></html>`;

test('O3g : couleur du bandeau par bilan (fiche praticien → 5 rapports → portail)', async ({
  page,
}) => {
  test.setTimeout(300_000);
  requireCredentials();
  const erreurs: string[] = [];
  page.on('pageerror', (e) => erreurs.push(e.message));
  page.on('dialog', (d) => d.accept());
  const nom = `Bandeau${Date.now()}`;
  const nomPrat = `PratO3g${Date.now()}`;
  const dossier = process.env.O3G_CAPTURES;
  await login(page);
  try {
    // 1) fiche praticien : 5 sélecteurs, créer un praticien fictif avec les 5 couleurs
    await page.evaluate(() => eval('nav')('pg-praticiens'));
    for (const k of Object.keys(COULEURS)) {
      await expect(page.locator(`#pr-bd-${k}`)).toBeVisible();
      await expect(page.locator(`#pr-bd-rz-${k}`)).toBeHidden();
    }
    await page.fill('#pr-nom', nomPrat);
    for (const [k, c] of Object.entries(COULEURS)) {
      await page.locator(`#pr-bd-${k}`).evaluate((el: HTMLInputElement, v: string) => {
        el.value = v;
        el.dispatchEvent(new Event('change', { bubbles: true }));
      }, c);
      await expect(page.locator(`#pr-bd-rz-${k}`)).toBeVisible();
    }
    await page.click('button:has-text("Enregistrer le praticien")');
    const stocke: any = await page.evaluate(
      (n) => eval('praticiens').find((x: any) => x.nom === n)?.couleursBandeau,
      nomPrat
    );
    expect(stocke).toEqual(COULEURS);
    // formulaire remis à zéro après création
    for (const k of Object.keys(COULEURS))
      await expect(page.locator(`#pr-bd-rz-${k}`)).toBeHidden();

    // 2) patient fictif rattaché à ce praticien
    await page.evaluate(() => eval('nav')('pg-patients'));
    await page.click('button:has-text("Nouveau patient")');
    await page.fill('#np-nom', nom);
    await page.fill('#np-prenom', PRENOM);
    await page.fill('#np-ddn', '2014-06-15');
    await page.click('button:has-text("Créer le dossier")');
    await expect(page.locator('#modal-new-patient')).toBeHidden({ timeout: 10_000 });
    await page.evaluate(
      ({ n, np }) => {
        const p = eval('patients').find((x: any) => x.nom === n);
        p.pratId = eval('praticiens').find((x: any) => x.nom === np).id;
        p.bilanDataPodopediatrie = { periode: 'IV', ageMonths: 150 };
        p.currentBilanPodopediatrieSousType = 'initial';
      },
      { n: nom, np: nomPrat }
    );

    const html: Record<string, string> = {};
    // podopédiatrie
    html.podopediatrie = await page.evaluate(async (n) => {
      const p = eval('patients').find((x: any) => x.nom === n);
      await eval('selectPatient')(p);
      eval('nav')('pg-podopediatrie');
      return await eval('buildPodopediatrieRapportHTML')();
    }, nom);
    // pédicurie
    html.pedicurie = await page.evaluate(async (n) => {
      const p = eval('patients').find((x: any) => x.nom === n);
      await eval('selectPatient')(p);
      eval('nav')('pg-pedicurie');
      eval('genererSynthesePedicurie')();
      return eval('buildPedicurieRapportHTML')();
    }, nom);
    // posturo
    html.posturo = await page.evaluate(async (n) => {
      const i = eval('patients').findIndex((x: any) => x.nom === n);
      await eval('ouvrirBilanPosturo')(i, null);
      await eval('buildRapportPosturo')();
      const f = document.querySelector('#rapport-posturo-body iframe') as HTMLIFrameElement;
      return f.contentDocument!.documentElement.outerHTML;
    }, nom);
    // sport
    html.sport = await page.evaluate(async (n) => {
      const i = eval('patients').findIndex((x: any) => x.nom === n);
      eval('creerBilanSport')(i, 'initial');
      eval('nav')('pg-rapport');
      await eval('buildRapport')();
      await new Promise((r) => setTimeout(r, 2500));
      return document.getElementById('rpt-body')!.innerHTML;
    }, nom);
    // ostéo (fonction pure du rapport)
    html.osteo = await page.evaluate((n) => {
      const p = eval('patients').find((x: any) => x.nom === n);
      const prat = eval('praticiens').find((x: any) => x.id == p.pratId);
      return eval('_osteoRapportHTML')({ os_motif: 'fictif' }, p, prat, {});
    }, nom);

    // sport : en-tête .rp-hdr de l'aperçu, styles calculés EN DIRECT (la règle est portée par #rpt-body)
    const sp = await page.evaluate(() => {
      const hd = document.querySelector('#rpt-body .rp-hdr') as HTMLElement;
      const pr = document.querySelector(
        '#rpt-body .rp-hdr .rp-prat strong, #rpt-body .rp-hdr .rp-prat'
      ) as HTMLElement;
      return { fond: getComputedStyle(hd).backgroundColor, nom: getComputedStyle(pr).color };
    });
    expect(sp.fond).toBe(rgb(COULEURS.sport));
    expect(sp.nom).toBe(TEXTE.sport);
    expect(html.sport).toContain('#rpt-body .rp-hdr{background:' + COULEURS.sport + ';');
    if (dossier) writeFileSync(`${dossier}/bandeau-sport.html`, html.sport);

    for (const [k, c] of Object.entries(COULEURS)) {
      if (k === 'sport') continue;
      const h = html[k];
      expect(h, k).toContain(`.header{background:${c};`);
      const r = await rendu(page, enveloppe(h));
      expect(r.fond, `fond ${k}`).toBe(rgb(c));
      expect(r.nom, `texte ${k}`).toBe(TEXTE[k]);
      // bandeau seul : la bande de titre n'est pas la couleur choisie
      if (k !== 'osteo') expect(r.titre, `titre ${k}`).not.toBe(rgb(c));
      if (dossier) writeFileSync(`${dossier}/bandeau-${k}.html`, enveloppe(h));
    }

    // 3) le rapport publié au patient reprend la couleur (même HTML)
    const publie: string = await page.evaluate(() => eval('_portailHtmlRapport')('podopediatrie'));
    expect(publie).toContain(`.header{background:${COULEURS.podopediatrie};`);

    // 4) modifier le praticien : les 5 couleurs reviennent, ↺ rétablit la couleur d'origine
    await page.evaluate(() => eval('nav')('pg-praticiens'));
    await page.evaluate((np) => {
      const i = eval('praticiens').findIndex((x: any) => x.nom === np);
      eval('editPraticien')(i);
    }, nomPrat);
    for (const [k, c] of Object.entries(COULEURS)) {
      await expect(page.locator(`#pr-bd-${k}`)).toHaveValue(c);
    }
    await page.click('#pr-bd-rz-sport');
    await expect(page.locator('#pr-bd-sport')).toHaveValue('#c8a96e');
    await expect(page.locator('#pr-bd-rz-sport')).toBeHidden();
    await page.click('button:has-text("Modifier le praticien")');
    const apres: any = await page.evaluate(
      (n) => eval('praticiens').find((x: any) => x.nom === n)?.couleursBandeau,
      nomPrat
    );
    const attendu = { ...COULEURS } as Record<string, string>;
    delete attendu.sport;
    expect(apres).toEqual(attendu);
    // sport retrouve sa couleur d'origine : plus aucune règle ajoutée
    const sportApres: string = await page.evaluate(async (n) => {
      const i = eval('patients').findIndex((x: any) => x.nom === n);
      eval('creerBilanSport')(i, 'initial');
      eval('nav')('pg-rapport');
      await eval('buildRapport')();
      await new Promise((r) => setTimeout(r, 2500));
      return document.getElementById('rpt-body')!.innerHTML;
    }, nom);
    expect(sportApres).not.toContain('#rpt-body .rp-hdr{background:');
    expect(erreurs).toEqual([]);
  } finally {
    try {
      await page.goto('/index.html');
      await expect(page.locator('#pg-patients')).toBeVisible({ timeout: 15_000 });
      await supprimerPatient(page, nom);
      await page.evaluate((np) => {
        const i = eval('praticiens').findIndex((x: any) => x.nom === np);
        if (i >= 0) eval('deletePraticien')(i);
      }, nomPrat);
    } catch {
      // nettoyage au mieux
    }
  }
});
