import { test, expect } from '@playwright/test';

// Questionnaire d'anamnèse ostéo : intégration à l'anamnèse du bilan ostéo (page réelle, sans connexion ni base).
// Patient et réponses FICTIFS ; le réseau est remplacé par des espions.
test('ostéo ENFANT : bouton, aperçu, intégration dans les champs dédiés du bloc Enfant, rien d’écrasé', async ({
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
      currentPatient={id:1,_cloudId:'c1',pratId:1,prenom:'Lola',nom:'Fictive',ddn:'2019-03-02',antecedents:'',examens:'',
        currentBilanOsteoSousType:'initial',bilanDataOsteo:{os_mineur:true,os_motif:'Torticolis (saisie praticien)',os_debut:'progressif',os_enf_marche:'12'}};
      window.__rpc=[];
      pwaUser={id:'u1'}; savePatients=function(){}; _horsConnexion=function(){return false};
      var rep={osteo_motif_txt:'Pleure beaucoup',motif:['pleurs_coliques','torticolis'],osteo_debut:'brutal',osteo_evolution:'pire',
        enf_grossesse_txt:'Sans problème',terme_sa:38,enf_accouchement_txt:'Ventouse',age_marche_mois:14,enf_langage_txt:'Premiers mots',
        enf_orl_txt:'Otites',enf_vaccins:'oui',enf_scolarite_txt:'Crèche',enf_ecrans_txt:'Aucun',enf_alimentation_txt:'Diversification',
        osteo_alertes:['fievre','cicatrice_gonflement'],osteo_alertes_txt:'Hier',allergies_txt:'Lait',notes_txt:'Merci'};
      _portailRpc=async function(n,a){window.__rpc.push([n,a]);
        if(n==='questionnaire_lire_praticien') return [{id:'q1',type:'osteo_enfant',rempli_at:'2026-12-28T09:00:00Z',reponses:rep}];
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
  await expect(fen).toContainText('Pleure beaucoup');
  await expect(fen).toContainText('Otites');
  await page.screenshot({ path: testInfo.outputPath('apercu.png'), fullPage: true });
  await page.click('#qst-valider');
  await expect(fen).toContainText('Intégration faite');
  const champ = (k: string) => page.locator(`#pg-osteo [data-field="${k}"]`);
  // le texte du praticien est conservé, le questionnaire est ajouté
  await expect(champ('os_motif')).toHaveValue(/Torticolis \(saisie praticien\)\nPleure beaucoup/);
  await expect(champ('os_motif')).toHaveValue(/Motifs cochés : Pleurs, coliques, Torticolis/);
  // « Début » choisi par le praticien : pas écrasé
  await expect(page.locator('#pg-osteo input[name="os_debut"][value="progressif"]')).toBeChecked();
  await expect(page.locator('#pg-osteo input[name="os_debut"][value="brutal"]')).not.toBeChecked();
  await expect(page.locator('#pg-osteo input[name="os_evolution"][value="pire"]')).toBeChecked();
  // champs dédiés du bloc Enfant (visible car patient mineur)
  await expect(page.locator('#osec-1 .osteo-sous[data-si="os_mineur"]').first()).toBeVisible();
  await expect(champ('os_enf_grossesse')).toHaveValue('Sans problème');
  await expect(champ('os_enf_terme')).toHaveValue('38');
  await expect(champ('os_enf_accouchement')).toHaveValue('Ventouse');
  await expect(champ('os_enf_langage')).toHaveValue('Premiers mots');
  await expect(champ('os_enf_orl')).toHaveValue('Otites');
  await expect(champ('os_enf_vaccins')).toHaveValue('Oui');
  await expect(champ('os_enf_scolarite')).toHaveValue('Crèche');
  await expect(champ('os_enf_ecrans')).toHaveValue('Aucun');
  await expect(champ('os_alimentation')).toHaveValue('Diversification');
  await expect(champ('os_allergies')).toHaveValue(/Lait/);
  await expect(champ('os_sys_general')).toBeChecked();
  // la marche déjà saisie par le praticien (12) est gardée, 14 s'ajoute
  await expect(champ('os_enf_marche')).toHaveValue(/12.*14/);
  await expect(champ('os_attentes')).toHaveValue(/Cicatrice ou gonflement inexpliqué/);
  await expect(champ('os_attentes')).not.toHaveValue(/Grossesse/);
  // l'état du bilan (mémoire) suit : enregistré par les écouteurs habituels de l'onglet
  const etat = await page.evaluate(() => {
    // eslint-disable-next-line no-eval
    const d = eval('_osteoLireDOM()');
    return { motif: d.os_motif, terme: d.os_enf_terme, ecrans: d.os_enf_ecrans };
  });
  expect(etat.motif).toContain('Pleure beaucoup');
  expect(etat.terme).toBe('38');
  expect(etat.ecrans).toBe('Aucun');
  const rpc = await page.evaluate(() => (window as any).__rpc.map((r: any) => r[0]));
  expect(rpc).toContain('questionnaire_integrer');
  expect(erreurs).toEqual([]);
});
