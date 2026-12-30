import { test, expect } from '@playwright/test';

// Questionnaire d'anamnèse ostéo : intégration à l'anamnèse du bilan ostéo (page réelle, sans connexion ni base).
// Patient et réponses FICTIFS ; le réseau est remplacé par des espions.
test('ostéo : bouton, aperçu, intégration dans les champs réels, rien d’écrasé', async ({
  page,
}, testInfo) => {
  const erreurs: string[] = [];
  page.on('pageerror', (e) => erreurs.push(String(e)));
  page.on('dialog', (d) => d.accept());
  await page.goto('/index.html');
  await page.addStyleTag({
    content:
      '#biomeca-app{display:block !important} #pwa-login, #landing, .landing, [id^="lp-"]{display:none !important}',
  });
  await page.evaluate(() => {
    // eslint-disable-next-line no-eval
    eval(`praticiens=[{id:1,nom:'MARTIN',prenom:'Léa',titre:'Ostéopathe'}];
      currentPatient={id:1,_cloudId:'c1',pratId:1,prenom:'Jean',nom:'Fictif',ddn:'1985-06-15',antecedents:'',examens:'',
        currentBilanOsteoSousType:'initial',bilanDataOsteo:{os_motif:'Lombalgie (saisie praticien)',os_debut:'progressif'}};
      window.__rpc=[];
      pwaUser={id:'u1'}; savePatients=function(){}; _horsConnexion=function(){return false};
      var rep={osteo_motif_txt:'Mal au dos depuis une semaine',osteo_depuis_txt:'1 semaine',osteo_debut:'brutal',
        osteo_evolution:'pire',douleur:'oui',douleur_zones:['bas_dos'],douleur_quand:['nuit'],eva:6,
        atcd_traumatiques_txt:'Entorse cheville 2020',allergies_txt:'Pollen',
        osteo_alertes:['anticoagulants','fourmillements','cancer'],osteo_alertes_txt:'Jambe droite',metier_txt:'Infirmière',notes_txt:'Merci'};
      _portailRpc=async function(n,a){window.__rpc.push([n,a]);
        if(n==='questionnaire_lire_praticien') return [{id:'q1',type:'osteo',rempli_at:'2026-12-28T09:00:00Z',reponses:rep}];
        return true};`);
    // eslint-disable-next-line no-eval
    eval(`nav('pg-osteo')`);
  });
  await expect(page.locator('#osec-1')).toBeAttached();
  await page.evaluate(() => {
    // eslint-disable-next-line no-eval
    eval(`showOsteoSection(1)`);
  });
  const bouton = page.locator('#osec-1 [data-qst-bouton] button', {
    hasText: 'Intégrer le questionnaire',
  });
  await expect(bouton).toBeVisible({ timeout: 10_000 });
  await bouton.click();
  const fen = page.locator('#qst-modal');
  await expect(fen).toContainText('anamnèse du bilan ostéopathique');
  await expect(fen).toContainText('Mal au dos depuis une semaine');
  await expect(fen).toContainText('Bas du dos');
  await page.screenshot({ path: testInfo.outputPath('apercu.png'), fullPage: true });
  await page.click('#qst-valider');
  await expect(fen).toContainText('Intégration faite');
  const champ = (k: string) => page.locator(`#pg-osteo [data-field="${k}"]`);
  // le texte du praticien est conservé, le questionnaire est ajouté
  await expect(champ('os_motif')).toHaveValue(
    /Lombalgie \(saisie praticien\)\nMal au dos depuis une semaine/
  );
  // le « Début » choisi par le praticien n'est PAS écrasé
  await expect(page.locator('#pg-osteo input[name="os_debut"][value="progressif"]')).toBeChecked();
  await expect(page.locator('#pg-osteo input[name="os_debut"][value="brutal"]')).not.toBeChecked();
  await expect(page.locator('#pg-osteo input[name="os_evolution"][value="pire"]')).toBeChecked();
  await expect(champ('os_localisation')).toHaveValue('Bas du dos');
  await expect(champ('os_nprs_actuelle')).toHaveValue('6');
  await expect(champ('os_reveil_nocturne')).toBeChecked();
  await expect(champ('os_med_anticoag')).toBeChecked();
  await expect(champ('os_sys_neuro')).toBeChecked();
  await expect(champ('os_atcd_trauma')).toHaveValue(/Entorse cheville 2020/);
  await expect(champ('os_allergies')).toHaveValue(/Pollen/);
  await expect(champ('os_travail')).toHaveValue(/Infirmière/);
  await expect(champ('os_attentes')).toHaveValue(/Antécédent de cancer/);
  await expect(champ('os_notes_libres')).toHaveValue('');
  // l'état du bilan (mémoire) suit : enregistré par les écouteurs habituels de l'onglet
  const etat = await page.evaluate(() => {
    // eslint-disable-next-line no-eval
    const d = eval('_osteoLireDOM()');
    return { motif: d.os_motif, nprs: d.os_nprs_actuelle, anticoag: d.os_med_anticoag };
  });
  expect(etat.motif).toContain('Mal au dos');
  expect(String(etat.nprs)).toBe('6');
  expect(etat.anticoag).toBe(true);
  const rpc = await page.evaluate(() => (window as any).__rpc.map((r: any) => r[0]));
  expect(rpc).toContain('questionnaire_integrer');
  expect(erreurs).toEqual([]);
});
