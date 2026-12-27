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
  sport: { bandeau: '#ffee00', titres: '#aa3300' },
  posturo: { bandeau: '#a9dfbf', titres: '#1a237e' },
  pedicurie: { bandeau: '#f5a623', titres: '#7b1fa2' },
  podopediatrie: { bandeau: '#1a237e', titres: '#2e7d32' },
  osteo: { bandeau: '#c0392b', titres: '#00695c' },
};
const TITRE: Record<string, string> = {
  sport: 'Bilan podologique du sportif',
  posturo: 'Bilan Étude de la Posture',
  pedicurie: 'Bilan de Pédicurie',
  podopediatrie: 'Bilan de Podopédiatrie',
  osteo: 'Bilan ostéopathique',
};
// teinte = couleur éclaircie vers le blanc (part = proportion de couleur gardée)
const teinte = (h: string, part: number) =>
  `rgb(${[1, 3, 5].map((i) => Math.round(255 - (255 - parseInt(h.slice(i, i + 2), 16)) * part)).join(', ')})`;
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
      const cs = (e: Element | null, p: string, pseudo?: string) =>
        e ? (w.getComputedStyle(e, pseudo) as any)[p] : null;
      const racine = b === 'sport' ? d.querySelector('#rpt-body')! : d;
      const q = (s: string) => racine.querySelector(s);
      const entete = q(b === 'sport' ? '.rp-hdr' : '.header');
      const carte = q(b === 'sport' ? '.rp-pt-info' : '.patient-card');
      const notes = Array.from(racine.querySelectorAll('.rp-section-title, .section-label')).find(
        (e) => (e.textContent || '').trim().startsWith('Notes du praticien')
      )!;
      const r: any = {
        enteteFond: cs(entete, 'backgroundColor'),
        enteteTexte: (entete?.textContent || '').trim(),
        nomPrat: cs(q('.prat-name, .rp-prat strong, .rp-prat'), 'color'),
        aBilan: /(^|\s)BILAN(\s|$)/.test((entete?.textContent || '').trim()),
        titreRapport: (q('.titre-rapport h1')?.textContent || '').trim(),
        titreRapportCouleur: cs(q('.titre-rapport h1'), 'color'),
        titreRapportTaille: cs(q('.titre-rapport h1'), 'fontSize'),
        bandeFond: cs(q('.titre-rapport'), 'backgroundColor'),
        carteFond: cs(carte, 'backgroundColor'),
        carteBordure: cs(carte, 'borderTopColor'),
        titreCouleur: cs(notes, 'color'),
        pied: cs(q('.footer'), 'backgroundColor'),
        fondSection: cs(q('.rp-section'), 'backgroundColor'),
        fondSynthese: cs(q('.rp-synthese-fond'), 'backgroundColor'),
      };
      if (notes.classList.contains('rp-section-title')) {
        r.pastille = cs(notes, 'backgroundColor', '::before');
        r.numero = cs(notes, 'content', '::before');
        r.trait = cs(notes, 'backgroundColor', '::after');
      } else {
        const num = notes.parentElement?.querySelector('.section-num') || null;
        r.pastille = cs(num, 'backgroundColor');
        r.trait = cs(
          notes.parentElement?.querySelector('.section-line') || null,
          'backgroundColor'
        );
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
    if (dossier) await page.locator('#rpt-body').screenshot({ path: `${dossier}/sport-appli.png` });

    for (const b of ['posturo', 'pedicurie', 'podopediatrie', 'osteo']) {
      mes[b] = await mesurer(page, b, html[b]);
      if (dossier) writeFileSync(`${dossier}/rapport-${b}.html`, html[b]);
    }
    if (dossier) writeFileSync(`${dossier}/rapport-sport.html`, html.sport);

    // 3) vérifications : en-tête blanc + coordonnées, titre du rapport, carte patient, titres, pas de fond
    const sombre = (c: string) => {
      const m = /rgb\((\d+), (\d+), (\d+)/.exec(c)!;
      return (+m[1] + +m[2] + +m[3]) / 3 < 100;
    };
    const TRANSPARENT = ['rgba(0, 0, 0, 0)', BLANC];
    for (const [b, m] of Object.entries(mes) as [string, any][]) {
      const z = COULEURS[b];
      expect(TRANSPARENT, `entête ${b}`).toContain(m.enteteFond);
      expect(m.enteteTexte, `coordonnées praticien ${b}`).toContain(nomPrat);
      expect(sombre(m.nomPrat), `nom praticien lisible ${b}`).toBe(true);
      expect(m.aBilan, `mot BILAN ${b}`).toBe(false);
      expect(m.titreRapport, `titre ${b}`).toBe(TITRE[b]);
      expect(m.titreRapportCouleur, `titre couleur ${b}`).toBe(rgb(z.titres));
      expect(m.titreRapportTaille, `titre taille ${b}`).toBe('19px');
      expect(TRANSPARENT, `plus de bande ${b}`).toContain(m.bandeFond);
      expect(m.carteFond, `carte fond ${b}`).toBe(teinte(z.bandeau, 0.06));
      expect(m.carteBordure, `carte bordure ${b}`).toBe(teinte(z.bandeau, 0.18));
      expect(m.titreCouleur, `titres ${b}`).toBe(rgb(z.titres));
      expect(m.pastille, `pastille ${b}`).toBe(rgb(z.titres));
      expect(m.trait, `trait ${b}`).toBe(teinte(z.titres, 0.2));
      if (m.pied !== null) expect(TRANSPARENT, `pied ${b}`).toContain(m.pied);
      if (m.fondSection !== null) expect(TRANSPARENT, `fond section ${b}`).toContain(m.fondSection);
      if (m.fondSynthese !== null)
        expect(TRANSPARENT, `fond synthèse ${b}`).toContain(m.fondSynthese);
    }
    expect(mes.pedicurie.fondSynthese, 'synthèse pédicurie présente').not.toBeNull();

    // 4) le rapport publié au patient reprend les couleurs ; les notes n'y sont pas
    await page.evaluate(async (n) => {
      await eval('selectPatient')(eval('patients').find((x: any) => x.nom === n));
      eval('nav')('pg-podopediatrie');
    }, nom);
    const publie: string = await page.evaluate(() => eval('_portailHtmlRapport')('podopediatrie'));
    expect(publie).toMatch(
      new RegExp(`\\.titre-rapport h1\\{[^}]*color:${COULEURS.podopediatrie.titres};`)
    );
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
    await page.click('#pr-bd-rz-posturo-bandeau');
    await expect(page.locator('#pr-bd-posturo-bandeau')).toHaveValue('#0e1f38');
    await expect(page.locator('#pr-bd-rz-posturo-bandeau')).toBeHidden();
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
