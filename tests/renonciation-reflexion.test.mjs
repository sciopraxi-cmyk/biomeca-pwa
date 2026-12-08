// Renonciation au droit de réflexion de 15 jours (semelles orthopédiques) : bloc praticien,
// garde-fous de source (patient + SQL), chargement en deux étapes. Données FICTIVES.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fonction } from './helpers/extraire-biomeca.mjs';

const PATIENT_JS = readFileSync(new URL('../patient/patient.js', import.meta.url), 'utf8');
const PATIENT_HTML = readFileSync(new URL('../patient/index.html', import.meta.url), 'utf8');
const SQL = readFileSync(
  new URL('../supabase/migrations/renonciation-reflexion.sql', import.meta.url),
  'utf8'
);

describe('bloc praticien « Renonciation au droit de réflexion »', () => {
  const echapper = new Function(`${fonction('_escHtml')}; return _escHtml;`)();
  const bloc = new Function(
    '_escHtml',
    '_notifDateHeure',
    `${fonction('_htmlBlocRenonciation')}; return _htmlBlocRenonciation;`
  )(echapper, (iso) => 'LE ' + iso);
  const trace = 'data:image/png;base64,' + 'iVBORw0KGgo'.repeat(5);

  it('rien sans renonciation', () => {
    expect(bloc(null)).toBe('');
    expect(bloc(undefined)).toBe('');
  });
  it('affiche la date, l’IP, la formule et le tracé', () => {
    const h = bloc({ signe_at: '2026-10-25T10:00:00Z', ip: '203.0.113.7', trace });
    expect(h).toContain('Renonciation au droit de réflexion de 15 jours');
    expect(h).toContain('203.0.113.7');
    expect(h).toContain('renonce expressément');
    expect(h).toContain('<img alt="Signature du patient"');
  });
  it('n’affiche jamais un tracé qui n’est pas une image PNG en base64 (pas d’injection)', () => {
    const h = bloc({ signe_at: 'x', ip: '1.2.3.4', trace: 'javascript:alert(1)' });
    expect(h).not.toContain('<img');
    const h2 = bloc({ signe_at: 'x', ip: '<script>x</script>', trace });
    expect(h2).not.toContain('<script>');
  });
});

describe('affichage côté praticien', () => {
  it('fenêtre du devis émis, impression et liste', () => {
    expect(fonction('_htmlDocumentEmis')).toMatch(
      /_htmlBlocRenonciation\(_renonciations\[d\.id\]\)/
    );
    expect(fonction('_htmlPageImpressionDocument')).toMatch(
      /_htmlBlocRenonciation\(_renonciations\[d\.id\]\)/
    );
    expect(fonction('_htmlListeDocuments')).toMatch(/renonciation signée/);
  });
  it('détail de la notification « devis signé » : affiche aussi la renonciation du même devis', () => {
    const f = fonction('_notifChargerSignature');
    expect(f).toMatch(/documents_partages\?select=id&patient_id=eq\./);
    expect(f).toMatch(/source_ref=eq\./);
    expect(f).toMatch(/renonciations_reflexion\?select=/);
    expect(f).toMatch(/_htmlBlocRenonciation\(rl\[0\]\)/);
  });
  it('seuls les devis portent la renonciation (jamais les factures)', () => {
    expect(fonction('_htmlPageImpressionDocument')).toMatch(/d\.type === 'devis' \?/);
  });
  it('chargement en deux étapes, silencieux sans le SQL ou sans identifiant cloud', () => {
    const f = fonction('_chargerRenonciations');
    expect(f).toMatch(/if \(!patient \|\| !patient\._cloudId\) return;/);
    expect(f).toMatch(/documents_partages\?select=id,source_ref/);
    expect(f).toMatch(/renonciations_reflexion\?select=/);
    expect(f).toMatch(/catch \(_e\)/);
    expect(fonction('chargerDocuments')).toMatch(/_chargerRenonciations\(patient\)/);
  });
});

describe('espace patient', () => {
  it('panneau : case à cocher, cadre de signature, bouton et zone d’erreur', () => {
    for (const id of [
      'zone-renonciation',
      'renonciation-statut',
      'btn-renonciation-ouvrir',
      'renonciation-panneau',
      'renonciation-accord',
      'renonciation-canvas',
      'btn-renonciation-valider',
      'erreur-renonciation',
    ])
      expect(PATIENT_HTML).toContain('id="' + id + '"');
  });
  it('la signature exige la case cochée ET un tracé suffisant avant l’appel serveur', () => {
    const i = PATIENT_JS.indexOf('async function renoncerReflexion');
    const corps = PATIENT_JS.slice(i, i + 1800);
    expect(corps.indexOf('renonciation-accord')).toBeGreaterThan(-1);
    expect(corps.indexOf('traceSuffisant')).toBeGreaterThan(corps.indexOf('renonciation-accord'));
    expect(corps.indexOf('renonciation_signer')).toBeGreaterThan(corps.indexOf('traceSuffisant'));
  });
  it('aucun envoi de l’IP ni de la date par le client (le serveur les prend)', () => {
    const i = PATIENT_JS.indexOf('async function renoncerReflexion');
    const corps = PATIENT_JS.slice(i, i + 1800);
    expect(corps).toMatch(/p_document/);
    expect(corps).toMatch(/p_trace/);
    expect(corps).not.toMatch(/\bip\b\s*:/);
  });
  it('pas de panneau dans l’aperçu praticien (rien n’y est enregistré)', () => {
    const i = PATIENT_JS.indexOf('function preparerRenonciation');
    expect(PATIENT_JS.slice(i, i + 200)).toMatch(/APERCU/);
  });
});

describe('SQL de la renonciation', () => {
  it('table : une seule renonciation par devis, RLS, lecture réservée au praticien', () => {
    expect(SQL).toMatch(/document_id uuid NOT NULL UNIQUE REFERENCES public\.documents_partages/);
    expect(SQL).toMatch(/ENABLE ROW LEVEL SECURITY/);
    expect(SQL).toMatch(/REVOKE ALL ON public\.renonciations_reflexion FROM anon, authenticated/);
    expect(SQL).toMatch(/GRANT SELECT ON public\.renonciations_reflexion TO authenticated/);
    expect(SQL).not.toMatch(/GRANT (INSERT|UPDATE|DELETE)/);
    expect(SQL).toMatch(/praticien_id = auth\.uid\(\)/);
  });
  it('preuve figée : tout UPDATE est refusé', () => {
    expect(SQL).toMatch(/RAISE EXCEPTION 'renonciation_figee'/);
    expect(SQL).toMatch(/BEFORE UPDATE ON public\.renonciations_reflexion/);
  });
  it('fonction de signature : patient du portail, devis non retiré, non expiré, non déjà signé, tracé PNG borné', () => {
    expect(SQL).toMatch(/portail_patient_actuel\(\)/);
    expect(SQL).toMatch(/type = 'devis' AND NOT retire AND patient_id = v_pat/);
    expect(SQL).toMatch(/devis expire/);
    expect(SQL).toMatch(/deja_signe/);
    expect(SQL).toMatch(/\^data:image\/png;base64,/);
    expect(SQL).toMatch(/150000/);
  });
  it('fonctions exposées aux seuls utilisateurs connectés (jamais anon)', () => {
    expect(SQL).toMatch(
      /REVOKE ALL ON FUNCTION public\.renonciation_signer\(uuid, text\) FROM PUBLIC, anon/
    );
    expect(SQL).toMatch(
      /REVOKE ALL ON FUNCTION public\.renonciations_etats_patient\(\) FROM PUBLIC, anon/
    );
    expect(SQL).toMatch(
      /REVOKE ALL ON FUNCTION public\.renonciations_fige\(\) FROM PUBLIC, anon, authenticated/
    );
  });
  it('idempotent', () => {
    expect(SQL).toMatch(/CREATE TABLE IF NOT EXISTS/);
    expect(SQL).toMatch(/DROP POLICY IF EXISTS/);
    expect(SQL).toMatch(/DROP TRIGGER IF EXISTS/);
    expect(SQL).toMatch(/CREATE OR REPLACE FUNCTION/);
  });
  it('aucune donnée réelle dans le fichier', () => {
    expect(SQL).not.toMatch(/@(gmail|yahoo|orange|outlook)\./i);
  });
});
