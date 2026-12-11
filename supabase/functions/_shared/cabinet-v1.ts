// Cabinet de groupe (lot 2) — fonctions pures partagées par l'Edge Function `cabinet-membres`.
// Aucune API propre à Deno : le module est testé sous Vitest (tests/cabinet-membres.test.mjs).

export const ROLES_INVITABLES = ['titulaire', 'collaborateur', 'remplacant'] as const;

/** Message toujours identique : on ne révèle jamais si une adresse existe déjà (spec 01/09, §7). */
export const MESSAGE_NEUTRE = "Si cette adresse est éligible, une invitation vient d'être envoyée.";

export function normaliserEmail(s: unknown): string | null {
  if (typeof s !== 'string') return null;
  const e = s.trim().toLowerCase();
  if (e.length < 3 || e.length > 254) return null;
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e) ? e : null;
}

export function roleInvitable(r: unknown): r is (typeof ROLES_INVITABLES)[number] {
  return typeof r === 'string' && (ROLES_INVITABLES as readonly string[]).includes(r);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function uuidValide(s: unknown): s is string {
  return typeof s === 'string' && UUID.test(s);
}

/**
 * Erreur levée par une fonction SQL du cabinet → (code lisible, statut HTTP).
 * Seuls les messages connus (RAISE EXCEPTION du lot 1) sont relayés ; tout autre texte reste interne.
 */
const CODES_CONNUS: Record<string, number> = {
  reserve_proprietaire: 403,
  sieges_complets: 409,
  remplacants_complets: 409,
  titulaire_seul_sans_autre_titulaire: 409,
  quota_remplacant_atteint: 409,
  proprietaire_non_modifiable: 409,
  membre_inconnu: 404,
  role_invalide: 400,
  adresse_invalide: 400,
};
export function erreurSql(message: unknown): { code: string; status: number } {
  const m = typeof message === 'string' ? message : '';
  for (const code of Object.keys(CODES_CONNUS)) {
    if (m === code || m.includes(code)) return { code, status: CODES_CONNUS[code] };
  }
  return { code: 'indisponible', status: 503 };
}

export interface DroitsProprietaire {
  licence_payee?: boolean | null;
  formule?: string | null;
  engagement?: string | null;
  date_debut_abonnement?: string | null;
}

/**
 * Droits hérités du propriétaire (B1 : copie, comme `partner-activation`). Renvoie null si le propriétaire
 * n'a pas d'abonnement actif : le membre reste alors sans accès complet (jamais de droits inventés).
 */
export function droitsHerites(
  proprietaire: DroitsProprietaire | null | undefined,
  modules: unknown
): {
  userData: {
    licence_payee: true;
    formule: string;
    engagement: string | null;
    date_debut_abonnement: string | null;
  };
  modules: string[];
} | null {
  if (!proprietaire || proprietaire.licence_payee !== true || !proprietaire.formule) return null;
  const mods = Array.isArray(modules)
    ? modules.filter((m): m is string => typeof m === 'string')
    : [];
  return {
    userData: {
      licence_payee: true,
      formule: proprietaire.formule,
      engagement: proprietaire.engagement ?? null,
      date_debut_abonnement: proprietaire.date_debut_abonnement ?? null,
    },
    modules: mods,
  };
}

/** Une adresse déjà inscrite ailleurs fait échouer l'invitation Supabase : on ne le dit jamais. */
export function adresseDejaInscrite(message: unknown): boolean {
  const m = typeof message === 'string' ? message.toLowerCase() : '';
  return (
    m.includes('already') &&
    (m.includes('registered') || m.includes('exists') || m.includes('been'))
  );
}
