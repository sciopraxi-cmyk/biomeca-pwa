// Fonctions pures de la comptabilité Verticy (testées par vitest, sans dépendance Deno).
// Montants en centimes ; TVA 20 % calculée depuis le TTC.
export const TAUX_TVA = 0.2;

export function ventiler(ttcCents: number): { ttc: number; ht: number; tva: number } {
  const ttc = Math.max(0, Math.round(ttcCents));
  const ht = Math.round(ttc / (1 + TAUX_TVA));
  return { ttc, ht, tva: ttc - ht };
}

export interface LigneStripe {
  description?: string | null;
  amount: number;
  price?: { id?: string } | null;
}

export function lignesCompactes(lines: LigneStripe[]) {
  return lines.map((l) => ({
    description: (l.description ?? '').slice(0, 200),
    ttc_cents: l.amount,
    price_id: l.price?.id ?? null,
  }));
}

// type 'abonnement' si la facture Stripe porte un abonnement, sinon 'mise_en_service' (achat unique).
export function typePaiement(
  subscriptionId: string | null | undefined
): 'abonnement' | 'mise_en_service' {
  return subscriptionId ? 'abonnement' : 'mise_en_service';
}
