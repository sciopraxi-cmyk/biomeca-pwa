// Lot B — comptabilité Verticy : calcul HT/TVA et branchement du webhook Stripe.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  ventiler,
  lignesCompactes,
  typePaiement,
  abonnementDeFacture,
  priceIdDeLigne,
} from '../supabase/functions/stripe-webhook/compta.ts';
const src = readFileSync(
  new URL('../supabase/functions/stripe-webhook/index.ts', import.meta.url),
  'utf8'
);
const sql = readFileSync(
  new URL('../supabase/migrations/compta-verticy-a-donnees.sql', import.meta.url),
  'utf8'
);

describe('ventiler (TVA 20 %)', () => {
  it('150 € TTC = 125 € HT + 25 € TVA', () =>
    expect(ventiler(15000)).toEqual({ ttc: 15000, ht: 12500, tva: 2500 }));
  it('HT + TVA = TTC toujours (arrondis)', () => {
    for (const t of [1, 99, 100, 1234, 5990, 59900, 100001]) {
      const v = ventiler(t);
      expect(v.ht + v.tva).toBe(t);
    }
  });
  it('montant négatif ramené à 0', () => expect(ventiler(-5)).toEqual({ ttc: 0, ht: 0, tva: 0 }));
});
describe('lignes et type', () => {
  it('compacte sans données superflues', () =>
    expect(
      lignesCompactes([{ description: 'Formule 2', amount: 6000, price: { id: 'price_x' } }])
    ).toEqual([{ description: 'Formule 2', ttc_cents: 6000, price_id: 'price_x' }]));
  it('abonnement vs mise en service', () => {
    expect(typePaiement('sub_1')).toBe('abonnement');
    expect(typePaiement(null)).toBe('mise_en_service');
  });
});
describe('webhook', () => {
  it('traite invoice.paid, charge.refunded et le paiement unique', () => {
    expect(src).toContain("case 'invoice.paid'");
    expect(src).toContain("case 'charge.refunded'");
    expect(src).toContain('handleCheckoutPaiementUnique');
  });
  it("la compta n'est jamais bloquante pour l'activation de la licence", () => {
    expect(src).toMatch(/async function compta\(fn[\s\S]*?catch/);
    expect(src).toMatch(/await compta\(\(\) =>\s*handleCheckoutPaiementUnique/);
  });
  it('mode test marqué selon livemode', () => expect(src).toContain('mode_test: !live'));
});
describe('migration', () => {
  it("RLS activée et accès réservé à l'admin sur les 4 tables", () => {
    for (const t of ['clients_verticy', 'paiements_verticy', 'factures_verticy', 'avoirs_verticy'])
      expect(sql).toContain(`'${t}'`);
    expect(sql).toContain('ENABLE ROW LEVEL SECURITY');
    expect(sql).toContain('REVOKE ALL ON public.%I FROM anon, authenticated');
    expect(sql).not.toMatch(/GRANT[^;]*DELETE/);
  });
});

describe("versions d'API Stripe", () => {
  it('abonnement : ancien et nouveau format', () => {
    expect(abonnementDeFacture({ subscription: 'sub_1' })).toBe('sub_1');
    expect(abonnementDeFacture({ subscription: { id: 'sub_2' } })).toBe('sub_2');
    expect(
      abonnementDeFacture({ parent: { subscription_details: { subscription: 'sub_3' } } })
    ).toBe('sub_3');
    expect(abonnementDeFacture({})).toBeNull();
  });
  it('prix : ancien et nouveau format', () => {
    expect(priceIdDeLigne({ price: { id: 'price_a' } })).toBe('price_a');
    expect(priceIdDeLigne({ pricing: { price_details: { price: 'price_b' } } })).toBe('price_b');
    expect(priceIdDeLigne({})).toBeNull();
  });
});
