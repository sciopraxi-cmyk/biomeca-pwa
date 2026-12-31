// Lot C — onglet CRM (administrateur seul) : fusion, filtre, validation, export CSV, branchement.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const racine = new URL('../', import.meta.url);
const lire = (f) => readFileSync(new URL(f, racine), 'utf8');
const src = lire('js/crm.js');
const ctx = vm.createContext({ _escHtml: (s) => String(s) });
vm.runInContext(
  src +
    '\n;globalThis.API={crmFusionner,crmFiltrer,crmStatut,crmCsvClients,crmCsvPaiements,crmValiderCoordonnees,_crmEuros,_crmHtmlListe,_setL:(l)=>{_crmLignes=l;}}',
  ctx
);
const A = ctx.API;

const clients = [
  {
    id: 'c1',
    user_id: 'u1',
    email: 'Pod@Exemple.invalid',
    nom: 'Cabinet Fictif',
    ville: 'Lyon',
    created_at: '2026-12-01T10:00:00Z',
    stripe_customer_id: 'cus_A',
  },
  {
    id: 'c2',
    user_id: null,
    email: 'resilie@exemple.invalid',
    nom: '=HYPERLINK("x")',
    created_at: '2026-12-02T10:00:00Z',
  },
];
const users = [
  {
    id: 'u1',
    email: 'pod@exemple.invalid',
    formule: 'formule_5',
    engagement: 'sans',
    date_debut_abonnement: '2026-12-01T10:00:00Z',
    licence_payee: true,
  },
  {
    id: 'u2',
    email: 'gratuit@exemple.invalid',
    formule: 'formule_1',
    engagement: 'admin_gratuit',
    licence_payee: true,
  },
  { id: 'u3', email: 'essai@exemple.invalid', formule: null, licence_payee: false },
];
const paiements = [
  {
    client_id: 'c1',
    type: 'abonnement',
    montant_ttc_cents: 22000,
    montant_ht_cents: 18333,
    tva_cents: 3667,
    mode_test: false,
    paye_le: '2026-12-01T10:00:00Z',
    stripe_objet_id: 'in_1',
    formule: 'formule_5',
  },
  {
    client_id: 'c1',
    type: 'remboursement',
    montant_ttc_cents: 7000,
    montant_ht_cents: 5833,
    tva_cents: 1167,
    mode_test: false,
    paye_le: '2026-12-05T10:00:00Z',
    stripe_objet_id: 'ch_1',
  },
  {
    client_id: 'c1',
    type: 'abonnement',
    montant_ttc_cents: 3000,
    montant_ht_cents: 2500,
    tva_cents: 500,
    mode_test: true,
    paye_le: '2026-12-06T10:00:00Z',
    stripe_objet_id: 'in_t',
  },
];

describe('fusion clients / comptes / paiements', () => {
  const l = A.crmFusionner(clients, paiements, users);
  it('une ligne par fiche + les comptes avec formule ou licence sans fiche (pas les simples essais)', () => {
    expect(l.map((x) => x.email.toLowerCase()).sort()).toEqual([
      'gratuit@exemple.invalid',
      'pod@exemple.invalid',
      'resilie@exemple.invalid',
    ]);
  });
  it("rapproche le compte par user_id, insensible à la casse de l'e-mail", () => {
    const c = l.find((x) => x.client_id === 'c1');
    expect(c.formule).toBe('formule_5');
    expect(A.crmStatut(c)).toBe('Actif');
  });
  it('total net = paiements − remboursements, réel et test séparés', () => {
    const c = l.find((x) => x.client_id === 'c1');
    expect(c.total_net_cents).toBe(15000);
    expect(c.total_net_test_cents).toBe(3000);
    expect(c.nb_paiements).toBe(3);
  });
  it('compte sans fiche marqué « fiche à créer »', () => {
    expect(l.find((x) => x.user_id === 'u2').fiche).toBe(false);
    expect(A.crmStatut(l.find((x) => x.client_id === 'c2'))).toBe('Sans abonnement');
  });
});

describe('filtre et montants', () => {
  const l = A.crmFusionner(clients, paiements, users);
  it('recherche sur e-mail, nom, ville', () => {
    expect(A.crmFiltrer(l, 'lyon')).toHaveLength(1);
    expect(A.crmFiltrer(l, 'CUS_A')).toHaveLength(1);
    expect(A.crmFiltrer(l, '')).toHaveLength(3);
  });
  it('euros avec virgule', () => {
    expect(A._crmEuros(22000)).toBe('220,00');
    expect(A._crmEuros(-7005)).toBe('-70,05');
  });
});

describe('export CSV', () => {
  const l = A.crmFusionner(clients, paiements, users);
  it('BOM, séparateur « ; », une ligne par client, en-têtes accentués', () => {
    const csv = A.crmCsvClients(l);
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv.trim().split('\r\n')).toHaveLength(4);
    expect(csv).toContain('E-mail;Nom;Adresse');
    expect(csv).toContain('Intégral');
    expect(csv).toContain('150,00');
  });
  it('une cellule commençant par = est neutralisée (pas de formule dans Excel)', () => {
    expect(A.crmCsvClients(l)).toContain('"\'=HYPERLINK(""x"")"');
  });
  it('un montant négatif reste un nombre (sans apostrophe) mais un texte commençant par « - » reste neutralisé', () => {
    const csv = A.crmCsvPaiements(paiements, { c1: { nom: 'Cabinet Fictif' } });
    expect(csv).toContain(';-70,00;');
    expect(csv).not.toContain("'-70,00");
    const l2 = [{ ...l[0], nom: '-2+3', adresse: '-12,3' }];
    const c2 = A.crmCsvClients(l2);
    expect(c2).toContain(";'-2+3;");
    expect(c2).toContain(";'-12,3;");
  });
  it('paiements : remboursement en négatif, mode test indiqué', () => {
    const csv = A.crmCsvPaiements(paiements, { c1: { nom: 'Cabinet Fictif' } });
    expect(csv).toContain('-70,00');
    expect(csv).toContain(';test;in_t');
    expect(csv).toContain('Cabinet Fictif');
  });
});

describe('validation des coordonnées', () => {
  it('SIRET : 14 chiffres, espaces tolérés', () => {
    expect(A.crmValiderCoordonnees({ siret: '123 456 789 01234' }).valeurs.siret).toBe(
      '12345678901234'
    );
    expect(A.crmValiderCoordonnees({ siret: '123' }).ok).toBe(false);
  });
  it('vide devient null, pays par défaut FR', () => {
    const r = A.crmValiderCoordonnees({ nom: '  ', ville: 'Nice' });
    expect(r.valeurs.nom).toBeNull();
    expect(r.valeurs.pays).toBe('FR');
  });
  it('champ trop long refusé', () => {
    expect(A.crmValiderCoordonnees({ nom: 'x'.repeat(201) }).ok).toBe(false);
  });
});

describe('affichage : échappement', () => {
  it("une balise dans un nom n'est pas injectée telle quelle quand _escHtml est actif", () => {
    const ctx2 = vm.createContext({ _escHtml: (s) => String(s).replace(/</g, '&lt;') });
    vm.runInContext(
      src +
        '\n;globalThis.H=(()=>{_crmLignes=[{cle:"c:1",email:"<img onerror=x>",nom:"<b>",ville:"",formule:"",total_net_cents:0,total_net_test_cents:0,fiche:true}];return _crmHtmlListe();})()',
      ctx2
    );
    expect(ctx2.H).not.toContain('<img');
    expect(ctx2.H).not.toContain('<b>');
  });
});

describe("branchement dans l'application", () => {
  const html = lire('index.html');
  const bio = lire('js/biomeca.js');
  it('bouton CRM masqué par défaut, affiché seulement si administrateur', () => {
    expect(html).toMatch(/id="tn-crm" style="display:none;"/);
    expect(bio).toContain("crmBtn.style.display = pwaUser?.isAdmin ? '' : 'none'");
  });
  it('page, script et précache', () => {
    expect(html).toContain('id="pg-crm"');
    expect(html).toContain('<script src="js/crm.js"></script>');
    expect(lire('service-worker.js')).toContain("'./js/crm.js'");
  });
  it("les actions d'export et d'écriture vérifient l'administrateur ou passent par la RLS", () => {
    expect(src).toMatch(/function crmExporter\(\) \{\s*if \(!pwaUser\?\.isAdmin\) return;/);
    expect(src).toMatch(
      /function crmExporterPaiements\(\) \{\s*if \(!pwaUser\?\.isAdmin\) return;/
    );
    expect(src).toMatch(/renderCrmPage\(\) \{[\s\S]*?if \(!pwaUser\?\.isAdmin\) \{/);
  });
  it('aucune donnée patient lue par le CRM', () => {
    expect(src).not.toMatch(/rest\/v1\/(patients|bilans|documents)/);
  });
});
