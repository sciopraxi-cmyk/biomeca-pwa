// Lot F2 — factures Stripe en base + bloc « Factures » de la fiche CRM. Aucun appel Stripe réel, données fictives.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { ligneFacture } from '../supabase/functions/stripe-webhook/compta.ts';
const racine = new URL('../', import.meta.url);
const lire = (f) => readFileSync(new URL(f, racine), 'utf8');
const webhook = lire('supabase/functions/stripe-webhook/index.ts');
const sql = lire('supabase/migrations/compta-verticy-f2-factures-stripe.sql');
const crm = lire('js/crm.js');

const facture = {
  id: 'in_TEST1',
  number: 'VRV-0001',
  amount_paid: 6000,
  created: 1798700000,
  status_transitions: { finalized_at: 1798700100 },
  invoice_pdf: 'https://pay.stripe.com/invoice/x/pdf',
  hosted_invoice_url: 'https://invoice.stripe.com/i/x',
};
const ctx = { paiementId: 'p1', clientId: 'c1', live: false };

describe('ligneFacture (facture Stripe -> ligne factures_verticy)', () => {
  it('reprend numéro, montant, liens, date, mode test', () => {
    expect(ligneFacture(facture, ctx)).toEqual({
      stripe_invoice_id: 'in_TEST1',
      paiement_id: 'p1',
      client_id: 'c1',
      numero: 'VRV-0001',
      montant_ttc_cents: 6000,
      statut: 'payee',
      emise_le: '2026-12-31',
      pdf_url: 'https://pay.stripe.com/invoice/x/pdf',
      hosted_url: 'https://invoice.stripe.com/i/x',
      mode_test: true,
    });
  });
  it('mode réel : mode_test faux', () =>
    expect(ligneFacture(facture, { ...ctx, live: true }).mode_test).toBe(false));
  it('sans PDF, sans page, sans numéro : enregistrée quand même (C1)', () => {
    const l = ligneFacture(
      { id: 'in_X', amount_paid: 100, created: 1798700000, number: null },
      { paiementId: null, clientId: null, live: true }
    );
    expect(l.numero).toBeNull();
    expect(l.pdf_url).toBeNull();
    expect(l.hosted_url).toBeNull();
    expect(l.stripe_invoice_id).toBe('in_X');
  });
  it('lien non https ou trop long écarté', () => {
    const l = ligneFacture(
      { ...facture, invoice_pdf: 'javascript:alert(1)', hosted_invoice_url: 'http://x.invalid/a' },
      ctx
    );
    expect(l.pdf_url).toBeNull();
    expect(l.hosted_url).toBeNull();
    expect(
      ligneFacture({ ...facture, invoice_pdf: 'https://a.invalid/' + 'x'.repeat(500) }, ctx).pdf_url
    ).toBeNull();
  });
  it('numéro tronqué à 40 caractères', () =>
    expect(ligneFacture({ ...facture, number: 'N'.repeat(60) }, ctx).numero).toHaveLength(40));
});

describe('webhook : enregistrement de la facture', () => {
  it('appelé après le paiement, idempotent sur stripe_invoice_id', () => {
    expect(webhook).toMatch(
      /lignes: lignesCompactes\(lines\),[\s\S]*?await enregistrerFacture\(invoice, clientId, live\)/
    );
    expect(webhook).toContain("onConflict: 'stripe_invoice_id'");
    expect(webhook).toContain('ignoreDuplicates: true');
  });
  it('jamais bloquant : erreur base ou exception journalisées seulement', () => {
    const f = webhook.slice(webhook.indexOf('async function enregistrerFacture'));
    const corps = f.slice(0, f.indexOf('\n}\n'));
    expect(corps).toMatch(/try \{[\s\S]*catch \(err\)/);
    expect(corps).toContain("console.error('factures_verticy upsert failed'");
    expect(corps).not.toMatch(/throw /);
  });
});

describe('migration F2', () => {
  it('colonnes, unicités et liens https', () => {
    expect(sql).toContain('stripe_invoice_id');
    expect(sql).toContain('UNIQUE (numero, mode_test)');
    expect(sql).toContain('DROP CONSTRAINT IF EXISTS factures_verticy_numero_key');
    expect(sql).toContain("~ '^https://'");
    expect(sql).not.toMatch(/GRANT|DELETE FROM|DROP TABLE/);
  });
});

describe('fiche CRM : bloc Factures', () => {
  const c = vm.createContext({
    _escHtml: (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;'),
  });
  vm.runInContext(crm + '\n;globalThis.API={_crmHtmlFactures,_setF:(f)=>{_crmFactures=f;}}', c);
  const A = c.API;
  const l = { client_id: 'c1' };
  it('liste n°, date, TTC, PDF, page Stripe, badge test ; liens sûrs', () => {
    A._setF([
      {
        client_id: 'c1',
        numero: 'VRV-0001',
        emise_le: '2026-12-31',
        montant_ttc_cents: 6000,
        pdf_url: 'https://pay.stripe.com/p.pdf',
        hosted_url: 'https://invoice.stripe.com/i/x',
        mode_test: true,
      },
    ]);
    const h = A._crmHtmlFactures(l);
    expect(h).toContain('VRV-0001');
    expect(h).toContain('60,00 €');
    expect(h).toContain('href="https://pay.stripe.com/p.pdf"');
    expect(h).toContain('href="https://invoice.stripe.com/i/x"');
    expect(h).toContain('rel="noopener noreferrer"');
    expect(h).toContain('test</span>');
  });
  it("n'affiche que les factures du client ouvert", () => {
    A._setF([{ client_id: 'c2', numero: 'AUTRE-9', montant_ttc_cents: 1, mode_test: false }]);
    const h = A._crmHtmlFactures(l);
    expect(h).not.toContain('AUTRE-9');
    expect(h).toContain('Aucune facture enregistrée');
  });
  it('lien non https jamais rendu cliquable ; PDF absent signalé', () => {
    A._setF([
      {
        client_id: 'c1',
        numero: 'V1',
        montant_ttc_cents: 1,
        pdf_url: 'javascript:alert(1)',
        hosted_url: 'data:x',
        mode_test: false,
      },
    ]);
    const h = A._crmHtmlFactures(l);
    expect(h).not.toContain('href=');
    expect(h).toContain('PDF indisponible');
  });
  it('fiche sans client_id : aucune facture rattachée', () => {
    A._setF([{ client_id: null, numero: 'ORPH', montant_ttc_cents: 1, mode_test: false }]);
    expect(A._crmHtmlFactures({ client_id: null })).not.toContain('ORPH');
  });
  it('chargée avec les autres tables', () =>
    expect(crm).toContain("_crmLireTable('factures_verticy'"));
});
