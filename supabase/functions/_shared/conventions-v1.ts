// Lot 2b « conventions signées » — logique pure (aucun réseau), testée sous Vitest.
// Les textes (convention d'essai ou d'abonnement, charte, DPA) sont versionnés en base (lot 2a) ; le praticien les accepte
// par un tracé. Ce module porte : l'interrupteur serveur, la garde commune (start-trial, prepare-module-change),
// la validation de la demande d'acceptation et l'extraction de l'IP côté serveur.

export const PARCOURS = ['essai', 'abonnement'] as const;
export type Parcours = (typeof PARCOURS)[number];

const ADMIN_EMAIL = 'contact@verticy.fr';
export const TRACE_MAX = 300000; // identique au CHECK de la base

export function parcoursValide(p: unknown): p is Parcours {
  return typeof p === 'string' && (PARCOURS as readonly string[]).includes(p);
}

function estOui(v: string | undefined | null): boolean {
  return (
    String(v ?? '')
      .trim()
      .toLowerCase() === 'oui'
  );
}

// Interrupteur serveur (variable CONVENTIONS_OBLIGATOIRES=oui) ; l'administrateur n'est jamais concerné. Éteint par défaut.
export function conventionsRequises(
  interrupteur: string | undefined,
  email: string | null | undefined
): boolean {
  if (!estOui(interrupteur)) return false;
  return (
    String(email ?? '')
      .trim()
      .toLowerCase() !== ADMIN_EMAIL
  );
}

// Un texte marqué « TEXTE DE TEST » (est_test) n'est servi et accepté que si CONVENTIONS_AUTORISER_TEXTES_TEST=oui.
export function textesTestAutorises(valeur: string | undefined): boolean {
  return estOui(valeur);
}

// Garde serveur commune : renvoie true si l'action doit être REFUSÉE (interrupteur allumé, compte non exempté, et au
// moins un document en vigueur non accepté). Lecture en erreur, parcours inconnu ou textes non publiés = refus (jamais fail-open).
// deno-lint-ignore no-explicit-any
export async function conventionsManquantes(
  supaAdmin: any,
  user: { id: string; email?: string | null },
  interrupteur: string | undefined,
  parcours: string
): Promise<boolean> {
  if (!conventionsRequises(interrupteur, user.email)) return false;
  if (!parcoursValide(parcours)) return true;
  const pret = await supaAdmin.rpc('conventions_pret', { p_parcours: parcours });
  if (pret.error || pret.data !== true) return true;
  const { data, error } = await supaAdmin.rpc('conventions_manquantes', {
    p_user_id: user.id,
    p_parcours: parcours,
  });
  if (error || !Array.isArray(data)) return true;
  return data.length > 0;
}

// IP du client = 1re valeur de x-forwarded-for posée par le serveur (jamais une valeur du corps de la requête).
export function ipClient(entetes: { get(nom: string): string | null }): string | null {
  const xff = entetes.get('x-forwarded-for');
  if (!xff) return null;
  const premiere = xff.split(',')[0].trim();
  return premiere ? premiere.slice(0, 100) : null;
}

export function agentClient(entetes: { get(nom: string): string | null }): string | null {
  const ua = (entetes.get('user-agent') || '').trim();
  return ua ? ua.slice(0, 400) : null;
}

// Tracé = image PNG en data URL, taille bornée (la base revérifie).
export function traceValide(trace: unknown): trace is string {
  return (
    typeof trace === 'string' &&
    trace.length <= TRACE_MAX &&
    /^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(trace) &&
    trace.length > 'data:image/png;base64,'.length + 20
  );
}

export async function sha256Hex(texte: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(texte));
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export type Manquante = {
  document_id: string;
  type: string;
  version: number;
  titre: string;
  empreinte: string;
  est_test: boolean;
};
export type Vue = { document_id: string; empreinte: string };

export type Demande = { ok: true; vues: Vue[]; trace: string } | { ok: false; error: string };

// Demande d'acceptation : { accepte: true, trace, documents: [{ document_id, empreinte }] }.
export function validerDemande(corps: Record<string, unknown>): Demande {
  if (corps.accepte !== true) return { ok: false, error: 'acceptation_explicite_requise' };
  if (!traceValide(corps.trace)) return { ok: false, error: 'trace_invalide' };
  const docs = corps.documents;
  if (!Array.isArray(docs) || docs.length < 1 || docs.length > 10)
    return { ok: false, error: 'documents_invalides' };
  const vues: Vue[] = [];
  for (const d of docs) {
    const o = (d && typeof d === 'object' ? d : {}) as Record<string, unknown>;
    if (typeof o.document_id !== 'string' || typeof o.empreinte !== 'string')
      return { ok: false, error: 'documents_invalides' };
    vues.push({ document_id: o.document_id, empreinte: o.empreinte });
  }
  return { ok: true, vues, trace: corps.trace };
}
