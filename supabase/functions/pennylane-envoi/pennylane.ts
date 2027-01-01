// Lot F1 — envoi automatique des factures Stripe vers Pennylane. Logique pure (sans Deno) : testée par vitest avec un FAUX Pennylane.
// Le réseau et la base sont injectés (deps) : aucun appel réel dans les tests.
export const BASE_PENNYLANE = 'https://app.pennylane.com/api/external/v2';
export const MAX_TENTATIVES = 8;
// Délai (minutes) avant la tentative suivante, après l'échec n°1, 2, … (8e échec = abandon). Total ≈ 21 h 45.
export const DELAIS_MIN = [15, 30, 60, 120, 240, 360, 480];
const DELAI_JETON_MIN = 60;
const DELAI_HTTP_MS = 20000;
const PDF_MAX_OCTETS = 10 * 1024 * 1024;

export interface Config {
  actif: boolean; // interrupteur PENNYLANE_ENVOI_ACTIF = « oui »
  token: string | null;
  mode: 'sandbox' | 'production' | null; // PENNYLANE_MODE
  base: string;
  compteId: number | null; // PENNYLANE_COMPTE_706_ID (facultatif)
}
export interface FactureDb {
  id: string;
  stripe_invoice_id: string | null;
  numero: string | null;
  montant_ttc_cents: number;
  emise_le: string | null;
  pdf_url: string | null;
  mode_test: boolean;
  client_id: string | null;
  paiement_id: string | null;
  pennylane_statut: string;
  pennylane_invoice_id: string | null;
  pennylane_tentatives: number;
}
export interface ClientDb {
  id: string;
  email: string;
  nom: string | null;
  adresse: string | null;
  code_postal: string | null;
  ville: string | null;
  pays: string | null;
  telephone: string | null;
  siret: string | null;
  tva_intracom: string | null;
  pennylane_customer_id: string | null;
}
export interface PaiementDb {
  montant_ht_cents: number;
  tva_cents: number;
  montant_ttc_cents: number;
}
export interface Db {
  charger(
    id: string
  ): Promise<{ facture: FactureDb; client: ClientDb | null; paiement: PaiementDb | null } | null>;
  lierClient(clientId: string, pennylaneCustomerId: string): Promise<void>;
  marquerEnvoyee(id: string, pennylaneInvoiceId: string, maintenant: Date): Promise<void>;
  marquerEchec(
    id: string,
    patch: {
      statut: 'en_erreur' | 'abandonnee';
      erreur: string;
      tentatives: number;
      prochaine: Date | null;
    },
    maintenant: Date
  ): Promise<void>;
  liberer(id: string): Promise<void>; // lève le verrou sans compter de tentative (envoi ignoré)
  journal(e: {
    facture_id: string;
    resultat: 'ok' | 'erreur' | 'ignore';
    declencheur: Declencheur;
    detail: string | null;
  }): Promise<void>;
}
export type Declencheur = 'webhook' | 'reprise' | 'manuel';
export interface Deps {
  fetch: typeof fetch;
  now: () => Date;
  dormir: (ms: number) => Promise<void>;
  cfg: Config;
  db: Db;
}
export type Resultat = { resultat: 'ok' | 'erreur' | 'ignore'; detail: string };

// ── Fonctions pures ──
export function ventilerTtc(ttcCents: number): { ttc: number; ht: number; tva: number } {
  const ttc = Math.max(0, Math.round(ttcCents));
  const ht = Math.round(ttc / 1.2);
  return { ttc, ht, tva: ttc - ht };
}
export function euros(cents: number): string {
  const n = Math.round(cents);
  const signe = n < 0 ? '-' : '';
  const a = Math.abs(n);
  return signe + Math.floor(a / 100) + '.' + String(a % 100).padStart(2, '0');
}

// Message d'erreur borné : ni jeton, ni adresse e-mail, ni saut de ligne ; 300 caractères maximum.
export function erreurBornee(msg: unknown, secrets: Array<string | null | undefined> = []): string {
  let t =
    typeof msg === 'string' ? msg : msg instanceof Error ? msg.message : JSON.stringify(msg ?? '');
  for (const s of secrets) if (s && s.length >= 6) t = t.split(s).join('[secret]');
  t = t.replace(/Bearer\s+[A-Za-z0-9._~+\/=-]+/gi, 'Bearer [secret]');
  t = t.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[e-mail]');
  t = t.replace(/\s+/g, ' ').trim();
  return t.slice(0, 300) || 'erreur inconnue';
}

// Après l'échec n° `tentatives` (déjà incrémenté) : abandon au 8e, sinon délai croissant.
export function apresEchec(
  tentatives: number,
  maintenant: Date
): { statut: 'en_erreur' | 'abandonnee'; prochaine: Date | null } {
  if (tentatives >= MAX_TENTATIVES) return { statut: 'abandonnee', prochaine: null };
  const min =
    DELAIS_MIN[Math.min(tentatives, DELAIS_MIN.length) - 1] ?? DELAIS_MIN[DELAIS_MIN.length - 1];
  return { statut: 'en_erreur', prochaine: new Date(maintenant.getTime() + min * 60000) };
}

export function paysAlpha2(p: string | null | undefined): string | null {
  const v = (p ?? '').trim();
  if (/^[A-Za-z]{2}$/.test(v)) return v.toUpperCase();
  if (/^france$/i.test(v)) return 'FR';
  return null;
}

// Lien de PDF Stripe accepté : https et domaine stripe.com seulement (pas d'appel vers une adresse quelconque).
export function pdfStripeAutorise(u: string | null | undefined): boolean {
  if (typeof u !== 'string' || u.length > 500) return false;
  try {
    const x = new URL(u);
    return (
      x.protocol === 'https:' &&
      !x.username &&
      !x.password &&
      (x.hostname === 'stripe.com' || x.hostname.endsWith('.stripe.com'))
    );
  } catch {
    return false;
  }
}

export class ErreurEnvoi extends Error {
  constructor(
    message: string,
    public kind: 'jeton' | 'donnee' | 'reseau' | 'autre' = 'autre'
  ) {
    super(message);
  }
}

export function corpsClient(c: ClientDb): Record<string, unknown> {
  const pays = paysAlpha2(c.pays);
  if (!c.adresse || !c.code_postal || !c.ville || !pays)
    throw new ErreurEnvoi(
      'Adresse du client incomplète (adresse, code postal, ville, pays) : complétez la fiche CRM puis cliquez sur Renvoyer',
      'donnee'
    );
  const corps: Record<string, unknown> = {
    name: (c.nom || c.email).slice(0, 200),
    emails: [c.email],
    billing_address: {
      address: c.adresse,
      postal_code: c.code_postal,
      city: c.ville,
      country_alpha2: pays,
    },
  };
  if (c.tva_intracom) corps.vat_number = c.tva_intracom;
  if (c.siret) corps.reg_no = c.siret;
  if (c.telephone) corps.phone = c.telephone;
  return corps;
}

export function corpsImport(
  f: FactureDb,
  pennylaneCustomerId: number,
  fichierId: number,
  p: PaiementDb | null,
  compteId: number | null
): Record<string, unknown> {
  // Montants repris de la base (jamais recalculés côté Pennylane). Sans paiement rattaché : ventilation 20 %.
  const m =
    p && p.montant_ttc_cents === f.montant_ttc_cents
      ? { ttc: p.montant_ttc_cents, ht: p.montant_ht_cents, tva: p.tva_cents }
      : ventilerTtc(f.montant_ttc_cents);
  const date = f.emise_le || new Date().toISOString().slice(0, 10);
  const ligne: Record<string, unknown> = {
    currency_amount: euros(m.ttc),
    currency_tax: euros(m.tva),
    quantity: 1,
    raw_currency_unit_price: euros(m.ht),
    unit: 'piece',
    vat_rate: 'FR_200',
  };
  if (compteId) ligne.ledger_account_id = compteId;
  const corps: Record<string, unknown> = {
    file_attachment_id: fichierId,
    customer_id: pennylaneCustomerId,
    date,
    deadline: date,
    currency_amount_before_tax: euros(m.ht),
    currency_tax: euros(m.tva),
    currency_amount: euros(m.ttc),
    external_reference: f.stripe_invoice_id,
    invoice_lines: [ligne],
  };
  if (f.numero && /^[A-Za-z0-9\-+_/]{1,35}$/.test(f.numero)) corps.invoice_number = f.numero;
  return corps;
}

// ── Appels HTTP (réseau injecté) ──
async function appeler(
  d: Deps,
  chemin: string,
  init: RequestInit & { headers?: Record<string, string> }
): Promise<Response> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), DELAI_HTTP_MS);
  try {
    return await d.fetch(d.cfg.base + chemin, {
      ...init,
      signal: ctl.signal,
      headers: {
        Authorization: 'Bearer ' + d.cfg.token,
        Accept: 'application/json',
        ...(init.headers ?? {}),
      },
    });
  } catch (e) {
    throw new ErreurEnvoi(
      'Pennylane injoignable ou trop lent (' + (e instanceof Error ? e.name : 'erreur') + ')',
      'reseau'
    );
  } finally {
    clearTimeout(t);
  }
}

async function lireReponse(d: Deps, r: Response, etape: string): Promise<Record<string, unknown>> {
  if (r.status === 401 || r.status === 403)
    throw new ErreurEnvoi(
      'Pennylane refuse le jeton (' +
        r.status +
        ', étape ' +
        etape +
        ') : vérifier le jeton et ses droits',
      'jeton'
    );
  if (!r.ok) {
    let txt = '';
    try {
      txt = await r.text();
    } catch {
      /* corps illisible */
    }
    throw new ErreurEnvoi(
      'Pennylane ' + r.status + " à l'étape " + etape + ' : ' + erreurBornee(txt, [d.cfg.token]),
      r.status === 422 ? 'donnee' : 'autre'
    );
  }
  try {
    return (await r.json()) as Record<string, unknown>;
  } catch {
    throw new ErreurEnvoi("Réponse Pennylane illisible à l'étape " + etape);
  }
}

function idEntier(o: Record<string, unknown>, etape: string): number {
  const v = o.id;
  if (typeof v !== 'number' || !Number.isInteger(v) || v <= 0)
    throw new ErreurEnvoi('Réponse Pennylane sans identifiant (' + etape + ')');
  return v;
}

async function telechargerPdf(d: Deps, url: string): Promise<Uint8Array> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), DELAI_HTTP_MS);
  try {
    const r = await d.fetch(url, { signal: ctl.signal, redirect: 'error' });
    if (!r.ok) throw new ErreurEnvoi('PDF Stripe inaccessible (' + r.status + ')');
    const buf = new Uint8Array(await r.arrayBuffer());
    if (buf.length > PDF_MAX_OCTETS) throw new ErreurEnvoi('PDF Stripe trop volumineux');
    if (!(buf[0] === 0x25 && buf[1] === 0x50 && buf[2] === 0x44 && buf[3] === 0x46))
      throw new ErreurEnvoi("Le fichier Stripe n'est pas un PDF");
    return buf;
  } catch (e) {
    if (e instanceof ErreurEnvoi) throw e;
    throw new ErreurEnvoi('PDF Stripe injoignable', 'reseau');
  } finally {
    clearTimeout(t);
  }
}

// ── Traitement d'une facture déjà réservée (verrou posé) ──
export async function traiterFacture(
  d: Deps,
  id: string,
  declencheur: Declencheur
): Promise<Resultat> {
  const charge = await d.db.charger(id);
  if (!charge) return { resultat: 'ignore', detail: 'facture introuvable' };
  const { facture: f, client, paiement } = charge;
  const ignorer = async (detail: string): Promise<Resultat> => {
    await d.db.liberer(id);
    await d.db.journal({ facture_id: id, resultat: 'ignore', declencheur, detail });
    return { resultat: 'ignore', detail };
  };
  if (f.pennylane_statut === 'envoyee' || f.pennylane_invoice_id) return ignorer('déjà envoyée');
  if (!['a_envoyer', 'en_erreur'].includes(f.pennylane_statut))
    return ignorer('statut ' + f.pennylane_statut);
  if (!d.cfg.actif) return ignorer('envoi désactivé (PENNYLANE_ENVOI_ACTIF)');
  if (!d.cfg.token) return ignorer('jeton Pennylane absent');
  if (d.cfg.mode !== 'sandbox' && d.cfg.mode !== 'production')
    return ignorer('PENNYLANE_MODE absent ou invalide');
  // Les factures de test ne vont qu'au bac à sable ; les réelles qu'à la production.
  if (f.mode_test && d.cfg.mode !== 'sandbox')
    return ignorer('facture de test : envoi seulement vers le bac à sable');
  if (!f.mode_test && d.cfg.mode !== 'production')
    return ignorer('facture réelle : envoi seulement vers la production');

  try {
    if (!f.stripe_invoice_id) throw new ErreurEnvoi('Facture sans identifiant Stripe', 'donnee');
    if (!client)
      throw new ErreurEnvoi(
        'Facture sans client : impossible de créer le client Pennylane',
        'donnee'
      );
    if (!f.pdf_url)
      throw new ErreurEnvoi(
        'PDF Stripe absent : facture en attente (Pennylane doit recevoir la pièce)',
        'donnee'
      );
    if (!pdfStripeAutorise(f.pdf_url))
      throw new ErreurEnvoi('Adresse du PDF refusée (https et stripe.com seulement)', 'donnee');

    // 1. client Pennylane (créé une fois, mémorisé tout de suite)
    let customerId = client.pennylane_customer_id ? Number(client.pennylane_customer_id) : NaN;
    if (!Number.isInteger(customerId) || customerId <= 0) {
      const corps = corpsClient(client);
      const r = await appeler(d, '/company_customers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(corps),
      });
      customerId = idEntier(await lireReponse(d, r, 'client'), 'client');
      await d.db.lierClient(client.id, String(customerId));
    }
    // 2. PDF
    const pdf = await telechargerPdf(d, f.pdf_url);
    const form = new FormData();
    form.append(
      'file',
      new Blob([pdf as unknown as BlobPart], { type: 'application/pdf' }),
      (f.numero || f.stripe_invoice_id) + '.pdf'
    );
    const rf = await appeler(d, '/file_attachments', { method: 'POST', body: form });
    const fichierId = idEntier(await lireReponse(d, rf, 'pièce jointe'), 'pièce jointe');
    // 3. import (409 = fichier pas encore prêt : 2 nouvelles tentatives courtes)
    const corpsImp = JSON.stringify(
      corpsImport(f, customerId, fichierId, paiement, d.cfg.compteId)
    );
    let ri: Response;
    for (let essai = 0; ; essai++) {
      ri = await appeler(d, '/customer_invoices/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: corpsImp,
      });
      if (ri.status !== 409 || essai >= 2) break;
      await d.dormir(1000 * (essai + 1));
    }
    const factureId = idEntier(await lireReponse(d, ri, 'import'), 'import');
    await d.db.marquerEnvoyee(id, String(factureId), d.now());
    await d.db.journal({
      facture_id: id,
      resultat: 'ok',
      declencheur,
      detail: 'Pennylane n° ' + factureId,
    });
    return { resultat: 'ok', detail: String(factureId) };
  } catch (e) {
    const err = e instanceof ErreurEnvoi ? e : new ErreurEnvoi(erreurBornee(e, [d.cfg.token]));
    const msg = erreurBornee(err.message, [d.cfg.token]);
    const maintenant = d.now();
    let patch;
    if (err.kind === 'jeton') {
      // Problème de jeton : on ne consomme pas de tentative, nouvel essai dans 1 h (alerte visible dans l'application).
      patch = {
        statut: 'en_erreur' as const,
        erreur: msg,
        tentatives: f.pennylane_tentatives,
        prochaine: new Date(maintenant.getTime() + DELAI_JETON_MIN * 60000),
      };
    } else {
      const n = f.pennylane_tentatives + 1;
      patch = { ...apresEchec(n, maintenant), erreur: msg, tentatives: n };
    }
    await d.db.marquerEchec(id, patch, maintenant);
    await d.db.journal({ facture_id: id, resultat: 'erreur', declencheur, detail: msg });
    return { resultat: 'erreur', detail: msg };
  }
}

// Traite les factures déjà réservées, une par une (aucune exception ne sort).
export async function traiterLot(
  d: Deps,
  ids: string[],
  declencheur: Declencheur
): Promise<{ ok: number; erreur: number; ignore: number }> {
  const bilan = { ok: 0, erreur: 0, ignore: 0 };
  for (const id of ids) {
    try {
      bilan[(await traiterFacture(d, id, declencheur)).resultat]++;
    } catch {
      bilan.erreur++;
    }
  }
  return bilan;
}

export function configDepuisEnv(get: (k: string) => string | undefined): Config {
  const mode = get('PENNYLANE_MODE');
  const compte = Number(get('PENNYLANE_COMPTE_706_ID'));
  return {
    actif: get('PENNYLANE_ENVOI_ACTIF') === 'oui',
    token: get('PENNYLANE_TOKEN') || null,
    mode: mode === 'sandbox' || mode === 'production' ? mode : null,
    base: BASE_PENNYLANE,
    compteId: Number.isInteger(compte) && compte > 0 ? compte : null,
  };
}
