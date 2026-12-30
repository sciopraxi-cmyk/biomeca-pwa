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
  pricing?: { price_details?: { price?: string } } | null;
}

export function lignesCompactes(lines: LigneStripe[]) {
  return lines.map((l) => ({
    description: (l.description ?? '').slice(0, 200),
    ttc_cents: l.amount,
    price_id: priceIdDeLigne(l),
  }));
}

// type 'abonnement' si la facture Stripe porte un abonnement, sinon 'mise_en_service' (achat unique).
export function typePaiement(
  subscriptionId: string | null | undefined
): 'abonnement' | 'mise_en_service' {
  return subscriptionId ? 'abonnement' : 'mise_en_service';
}

// Le contenu des événements dépend de la version d'API du point de terminaison Stripe (2024-06-20 ou plus récente).
// Ancien format : invoice.subscription et ligne.price.id ; nouveau : invoice.parent.subscription_details.subscription
// et ligne.pricing.price_details.price.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function abonnementDeFacture(inv: any): string | null {
  const s = inv?.subscription ?? inv?.parent?.subscription_details?.subscription ?? null;
  if (!s) return null;
  return typeof s === 'string' ? s : (s.id ?? null);
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function priceIdDeLigne(l: any): string | null {
  const p = l?.price?.id ?? l?.pricing?.price_details?.price ?? null;
  return typeof p === 'string' ? p : null;
}
