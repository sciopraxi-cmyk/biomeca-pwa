// Lot 1 « coordonnées obligatoires » — logique pure (aucun réseau), testée sous Vitest.
// Les coordonnées du praticien (libéral ou société) sont copiées dans clients_verticy (CRM + facturation).
// La base (fonction coordonnees_enregistrer) revérifie les champs obligatoires : ce module donne les messages clairs.

export const STATUTS = ['liberal', 'societe'] as const;
export type Statut = (typeof STATUTS)[number];

export type Coordonnees = {
  statut: Statut;
  prenom: string;
  nom_famille: string;
  raison_sociale: string | null;
  adresse: string;
  code_postal: string;
  ville: string;
  pays: string;
  telephone: string;
  siret: string;
  tva_intracom: string | null;
};

export type Resultat =
  | { ok: true; valeurs: Coordonnees }
  | { ok: false; champs: Record<string, string> };

const ADMIN_EMAIL = 'contact@verticy.fr';

function texte(v: unknown): string {
  return typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '';
}

// Clé de Luhn (SIRET). La Poste (SIREN 356000000) suit une règle particulière : acceptée sans contrôle de clé.
export function siretValide(siret: string): boolean {
  if (!/^[0-9]{14}$/.test(siret)) return false;
  if (siret.startsWith('356000000')) return true;
  let somme = 0;
  for (let i = 0; i < 14; i++) {
    let c = Number(siret[13 - i]);
    if (i % 2 === 1) {
      c *= 2;
      if (c > 9) c -= 9;
    }
    somme += c;
  }
  return somme % 10 === 0;
}

export function validerCoordonnees(entree: unknown): Resultat {
  const e = (entree && typeof entree === 'object' ? entree : {}) as Record<string, unknown>;
  const champs: Record<string, string> = {};

  const statut = texte(e.statut);
  if (!(STATUTS as readonly string[]).includes(statut))
    champs.statut = 'Choisissez « Praticien libéral » ou « Société ».';

  const prenom = texte(e.prenom);
  if (prenom.length < 1 || prenom.length > 100) champs.prenom = 'Indiquez votre prénom.';
  const nom = texte(e.nom_famille);
  if (nom.length < 1 || nom.length > 100) champs.nom_famille = 'Indiquez votre nom.';

  const raison = texte(e.raison_sociale);
  if (statut === 'societe' && (raison.length < 2 || raison.length > 200))
    champs.raison_sociale = 'Indiquez la raison sociale de la société.';

  const adresse = texte(e.adresse);
  if (adresse.length < 5 || adresse.length > 300)
    champs.adresse = 'Indiquez votre adresse complète.';

  const pays = texte(e.pays || 'FR').toUpperCase();
  if (!/^[A-Z]{2}$/.test(pays)) champs.pays = 'Pays : code à 2 lettres (ex. FR).';

  const cp = texte(e.code_postal);
  if (pays === 'FR' ? !/^[0-9]{5}$/.test(cp) : cp.length < 2 || cp.length > 20)
    champs.code_postal = 'Code postal invalide.';

  const ville = texte(e.ville);
  if (ville.length < 1 || ville.length > 120) champs.ville = 'Indiquez la ville.';

  const telBrut = texte(e.telephone);
  const chiffres = telBrut.replace(/[^0-9]/g, '');
  if (!/^\+?[0-9 .()-]+$/.test(telBrut) || chiffres.length < 8 || chiffres.length > 15)
    champs.telephone = 'Numéro de téléphone invalide.';

  const siret = texte(e.siret).replace(/ /g, '');
  if (!siretValide(siret)) champs.siret = 'SIRET invalide (14 chiffres).';

  const tvaBrut = texte(e.tva_intracom).replace(/ /g, '').toUpperCase();
  if (tvaBrut && !/^[A-Z]{2}[0-9A-Z]{2,12}$/.test(tvaBrut))
    champs.tva_intracom = 'Numéro de TVA invalide (ex. FR12345678901).';

  if (Object.keys(champs).length) return { ok: false, champs };
  return {
    ok: true,
    valeurs: {
      statut: statut as Statut,
      prenom,
      nom_famille: nom,
      raison_sociale: statut === 'societe' ? raison : null,
      adresse,
      code_postal: cp,
      ville,
      pays,
      telephone: telBrut.slice(0, 30),
      siret,
      tva_intracom: tvaBrut || null,
    },
  };
}

// Interrupteur serveur (variable COORDONNEES_OBLIGATOIRES=oui) ; l'administrateur n'est jamais concerné.
export function coordonneesRequises(
  interrupteur: string | undefined,
  email: string | null | undefined
): boolean {
  if (
    String(interrupteur ?? '')
      .trim()
      .toLowerCase() !== 'oui'
  )
    return false;
  return (
    String(email ?? '')
      .trim()
      .toLowerCase() !== ADMIN_EMAIL
  );
}

// Garde serveur commune (start-trial, prepare-module-change) : renvoie true si l'action doit être REFUSÉE
// (interrupteur allumé, compte non exempté, coordonnées incomplètes). Erreur de lecture = refus (jamais fail-open).
// deno-lint-ignore no-explicit-any
export async function coordonneesManquantes(
  supaAdmin: any,
  user: { id: string; email?: string | null },
  interrupteur: string | undefined
): Promise<boolean> {
  if (!coordonneesRequises(interrupteur, user.email)) return false;
  const { data, error } = await supaAdmin.rpc('coordonnees_completes', { p_user_id: user.id });
  return error || data !== true;
}
