import { writeFileSync } from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import { login, requireCredentials } from './fixtures/auth';

// O3g : en-tête blanc partout ; bande de titre + titres de parties réglables par bilan dans la
// fiche praticien. Praticien et patient FICTIFS, supprimés en fin de test.
// O3G_CAPTURES=<dossier> écrit les rapports (hors dépôt).

const PRENOM = 'E2E';
const NOTES = 'Notes fictives du praticien';
// bande / titres : clair (texte attendu noir) ou foncé (texte attendu blanc)
const COULEURS: Record<string, Record<string, string>> = {
  sport: { titres: '#aa3300' },
  posturo: { bande: '#ffee00', titres: '#aa3300' },
  pedicurie: { bande: '#a9dfbf', titres: '#1a237e' },
  podopediatrie: { bande: '#1a237e', titres: '#a9dfbf' },
  osteo: { bande: '#7b1fa2', titres: '#f5a623' },
};
const rgb = (h: string) =>
  `rgb(${parseInt(h.slice(1, 3), 16)}, ${parseInt(h.slice(3, 5), 16)}, ${parseInt(h.slice(5, 7), 16)})`;
const BLANC = 'rgb(255, 255, 255)';
const NOIR = 'rgb(17, 17, 17)';

async function supprimerPatient(page: Page, nom: string) {
  const carte = page.locator('#pt-list-el > div', { has: page.locator(`text=${PRENOM} ${nom}`) });
  if ((await carte.count()) === 0) return;
  await carte.first().locator('button', { hasText: '✕' }).click();
  await expect(carte).toHaveCount(0, { timeout: 10_000 });
}

// Mesure les styles calculés d'un rapport. `html` = document complet rendu dans un iframe neuf ;
// sans `html`, mesure l'aperçu sport déjà présent dans la page (#rpt-body).
async function mesurer(page: Page, bilan: string, html: string | null) {
  return page.evaluate(
    async ({ b, h }: { b: string; h: string | null }) => {
      let d: Document = document;
      let f: HTMLIFrameElement | null = null;
      if (h !== null) {
        f = document.createElement('iframe');
        f.style.cssText = 'position:fixed;left:-9999px;width:900px;height:600px';
        document.body.appendChild(f);
        await new Promise<void>((ok) => {
          f!.onload = () => ok();
          f!.srcdoc = h;
        });
        d = f.contentDocument!;
      }
      const w = d.defaultView!;
      const cs = (e: Element | null, p: string) => (e ? (w.getComputedStyle(e) as any)[p] : null);
      const racine = b === 'sport' ? d.querySelector('#rpt-body')! : d;
      const q = (s: string) => racine.querySelector(s);
      const titreNotes = (sel: string) =>
        Array.from(racine.querySelectorAll(sel)).find((e) =>
          (e.textContent || '').trim().startsWith('Notes du praticien')
        ) || null;
      const entete = q(b === 'sport' ? '.rp-hdr' : '.header');
      const r: any = {
        enteteFond: cs(entete, 'backgroundColor'),
        nomPrat: cs(q('.prat-name, .rp-prat strong, .rp-prat'), 'color'),
        aBilan: !!entete && /(^|\s)BILAN(\s|$)/.test((entete.textContent || '').trim()),
        bandeFond: cs(q('.titre-rapport'), 'backgroundColor'),
        bandeTexte: cs(q('.titre-rapport h1'), 'color'),
      };
      if (b === 'posturo' || b === 'osteo') {
        const lab = titreNotes('.section-label');
        r.titreCouleur = cs(lab, 'color');
        const num = lab?.parentElement?.querySelector('.section-num') || null;
        r.pastilleFond = cs(num, 'backgroundColor');
        r.pastilleTexte = cs(num, 'color');
      } else if (b === 'podopediatrie') {
        const t = titreNotes('.rp-section-title');
        r.titreCouleur = cs(t, 'color');
        r.titreTrait = cs(t, 'borderBottomColor');
      } else {
        const t = titreNotes('div[style*="text-transform:uppercase"]');
        r.titreCouleur = cs(t, 'color');
        r.titreTrait = cs(t, 'borderBottomColor');
      }
      if (f) f.remove();
      return r;
    },
    { b: bilan, h: html }
  );
}

test('O3g : en-tête blanc, couleurs de bande et de titres par bilan (fiche → 5 rapports → portail)', async ({
  page,
}) => {
  test.setTimeout(420_000);
  requireCredentials();
  const erreurs: string[] = [];
  page.on('pageerror', (e) => erreurs.push(e.message));
  page.on('dialog', (d) => d.accept());
  const nom = `Couleurs${Date.now()}`;
  const nomPrat = `PratO3g${Date.now()}`;
  const dossier = process.env.O3G_CAPTURES;
  await login(page);
  try {
    // 1) fiche praticien : un sélecteur par zone, pas de bande pour le sport
    await page.evaluate(() => eval('nav')('pg-praticiens'));
    await expect(page.locator('#pr-bd-sport-bande')).toHaveCount(0);
    for (const [k, zs] of Object.entries(COULEURS)) {
      for (const z of Object.keys(zs)) {
        await expect(page.locator(`#pr-bd-${k}-${z}`)).toBeVisible();
        await expect(page.locator(`#pr-bd-rz-${k}-${z}`)).toBeHidden();
      }
    }
    await page.fill('#pr-nom', nomPrat);
    for (const [k, zs] of Object.entries(COULEURS)) {
      for (const [z, c] of Object.entries(zs)) {
        await page.locator(`#pr-bd-${k}-${z}`).evaluate((el: HTMLInputElement, v: string) => {
          el.value = v;
          el.dispatchEvent(new Event('change', { bubbles: true }));
        }, c);
        await expect(page.locator(`#pr-bd-rz-${k}-${z}`)).toBeVisible();
      }
    }
    await page.click('button:has-text("Enregistrer le praticien")');
    const stocke: any = await page.evaluate(
      (n) => eval('praticiens').find((x: any) => x.nom === n)?.couleursRapport,
      nomPrat
    );
    expect(stocke).toEqual(COULEURS);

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
        p.bilanDataPodopediatrie = {
          periode: 'IV',
          ageMonths: 150,
          podo_notes_libres: 'Notes fictives du praticien',
          podo_notes_rapport: true,
        };
        p.currentBilanPodopediatrieSousType = 'initial';
      },
      { n: nom, np: nomPrat }
    );

    const mes: Record<string, any> = {};
    const html: Record<string, string> = {};

    // podopédiatrie
    await page.evaluate(async (n) => {
      await eval('selectPatient')(eval('patients').find((x: any) => x.nom === n));
      eval('nav')('pg-podopediatrie');
    }, nom);
    await page.click('#pdptab-9');
    await page.fill('[data-field="podo_notes_libres"]', NOTES);
    await page.check('#podo-notes-rapport');
    html.podopediatrie = await page.evaluate(() => eval('buildPodopediatrieRapportHTML')());
    // pédicurie
    await page.evaluate(async (n) => {
      await eval('selectPatient')(eval('patients').find((x: any) => x.nom === n));
      eval('nav')('pg-pedicurie');
    }, nom);
    await page.click('#pdtab-8');
    await page.fill('[data-field="ped_notes_libres"]', NOTES);
    await page.check('#ped-notes-rapport');
    html.pedicurie = await page.evaluate(() => {
      eval('genererSynthesePedicurie')();
      return eval('buildPedicurieRapportHTML')();
    });
    // posturo
    await page.evaluate(async (n) => {
      await eval('ouvrirBilanPosturo')(
        eval('patients').findIndex((x: any) => x.nom === n),
        null
      );
    }, nom);
    await page.click('#ptab-9');
    await page.fill('#po-notes-libres', NOTES);
    await page.check('#po-notes-rapport');
    html.posturo = await page.evaluate(async () => {
      await eval('buildRapportPosturo')();
      const f = document.querySelector('#rapport-posturo-body iframe') as HTMLIFrameElement;
      return '<!DOCTYPE html>' + f.contentDocument!.documentElement.outerHTML;
    });
    // ostéo (fonction pure du rapport)
    html.osteo = await page.evaluate((n) => {
      const p = eval('patients').find((x: any) => x.nom === n);
      const prat = eval('praticiens').find((x: any) => x.id == p.pratId);
      return (
        '<!DOCTYPE html><html><head><meta charset="utf-8"></head><body>' +
        eval('_osteoRapportHTML')(
          { os_notes_libres: 'Notes fictives du praticien', os_notes_rapport: true },
          p,
          prat,
          {}
        ) +
        '</body></html>'
      );
    }, nom);
    // sport (aperçu #rpt-body, mesuré en direct)
    await page.evaluate(async (n) => {
      eval('creerBilanSport')(
        eval('patients').findIndex((x: any) => x.nom === n),
        'initial'
      );
      eval('nav')('pg-bilan');
    }, nom);
    await page.click('#stab-9');
    await page.fill('[data-field="notes_libres"]', NOTES);
    await page.check('#sp-notes-rapport');
    await page.evaluate(async () => {
      eval('nav')('pg-rapport');
      await eval('buildRapport')();
      await new Promise((r) => setTimeout(r, 2500));
    });
    mes.sport = await mesurer(page, 'sport', null);
    html.sport = await page.evaluate(() => document.getElementById('rpt-body')!.innerHTML);

    for (const b of ['posturo', 'pedicurie', 'podopediatrie', 'osteo']) {
      mes[b] = await mesurer(page, b, html[b]);
      if (dossier) writeFileSync(`${dossier}/rapport-${b}.html`, html[b]);
    }
    if (dossier) writeFileSync(`${dossier}/rapport-sport.html`, html.sport);

    // 3) vérifications : en-tête blanc, plus de « BILAN », bande, titres
    const sombre = (c: string) => {
      const m = /rgb\((\d+), (\d+), (\d+)/.exec(c)!;
      return (+m[1] + +m[2] + +m[3]) / 3 < 100;
    };
    for (const [b, m] of Object.entries(mes) as [string, any][]) {
      if (b === 'sport') expect(['rgba(0, 0, 0, 0)', BLANC], `entête ${b}`).toContain(m.enteteFond);
      else expect(m.enteteFond, `entête ${b}`).toBe(BLANC);
      expect(sombre(m.nomPrat), `nom praticien lisible ${b}`).toBe(true);
      expect(m.aBilan, `mot BILAN ${b}`).toBe(false);
      const z = COULEURS[b];
      if (z.bande && b !== 'osteo') {
        expect(m.bandeFond, `bande ${b}`).toBe(rgb(z.bande));
        expect(m.bandeTexte, `texte bande ${b}`).toBe(
          ['#ffee00', '#a9dfbf'].includes(z.bande) ? NOIR : BLANC
        );
      }
      if (z.bande && b === 'osteo') expect(m.bandeTexte, 'titre ostéo').toBe(rgb(z.bande));
      expect(m.titreCouleur, `titres ${b}`).toBe(rgb(z.titres));
      if (b === 'posturo' || b === 'osteo') {
        expect(m.pastilleFond, `pastille ${b}`).toBe(rgb(z.titres));
      } else {
        expect(m.titreTrait, `trait ${b}`).toBe(rgb(z.titres));
      }
    }
    // la bande ne bouge pas quand seul « titres » est réglé (sport : pas de bande du tout)
    expect(mes.sport.bandeFond).toBeNull();

    // 4) le rapport publié au patient reprend les couleurs ; les notes n'y sont pas
    await page.evaluate(async (n) => {
      await eval('selectPatient')(eval('patients').find((x: any) => x.nom === n));
      eval('nav')('pg-podopediatrie');
    }, nom);
    const publie: string = await page.evaluate(() => eval('_portailHtmlRapport')('podopediatrie'));
    expect(publie).toContain(`.titre-rapport{background:${COULEURS.podopediatrie.bande};}`);
    expect(publie).not.toContain(NOTES);

    // 5) modifier le praticien : les couleurs reviennent, ↺ rétablit la couleur d'origine
    await page.evaluate(() => eval('nav')('pg-praticiens'));
    await page.evaluate((np) => {
      eval('editPraticien')(eval('praticiens').findIndex((x: any) => x.nom === np));
    }, nomPrat);
    for (const [k, zs] of Object.entries(COULEURS)) {
      for (const [z, c] of Object.entries(zs)) {
        await expect(page.locator(`#pr-bd-${k}-${z}`)).toHaveValue(c);
      }
    }
    await page.click('#pr-bd-rz-posturo-bande');
    await expect(page.locator('#pr-bd-posturo-bande')).toHaveValue('#0f766e');
    await expect(page.locator('#pr-bd-rz-posturo-bande')).toBeHidden();
    await page.click('button:has-text("Modifier le praticien")');
    const apres: any = await page.evaluate(
      (n) => eval('praticiens').find((x: any) => x.nom === n)?.couleursRapport,
      nomPrat
    );
    expect(apres.posturo).toEqual({ titres: COULEURS.posturo.titres });
    expect(apres.sport).toEqual(COULEURS.sport);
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
