// Purge RGPD des rapports/courriers publiés à « Supprimer ce patient ». Données FICTIVES.
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { RACINE } from './helpers/mirror-diff.mjs';
import { fonction } from './helpers/extraire-biomeca.mjs';

const STORAGE = readFileSync(join(RACINE, 'js/storage.js'), 'utf8');
const SQL = readFileSync(
  join(RACINE, 'supabase/migrations/portail-purge-documents-publies.sql'),
  'utf8'
);
const ID = '34508f2a-e943-42d0-963b-5b3ff79ddaa6';

function purge(reponses) {
  const appels = [];
  const authFetch = vi.fn(async (url, opts) => {
    appels.push([url, opts && opts.method, opts && opts.body]);
    return reponses.shift();
  });
  const src = STORAGE.slice(STORAGE.indexOf('async function deletePatientDocumentsPublies'));
  const corps = src.slice(0, src.indexOf('\n}\n') + 3);
  const f = new Function(
    'authFetch',
    'SUPA_URL',
    `${corps}; return deletePatientDocumentsPublies;`
  )(authFetch, 'https://x.supabase.co');
  return { f, appels };
}
const ok = (json) => ({ ok: true, status: 200, json: async () => json });

describe('deletePatientDocumentsPublies', () => {
  it('liste le dossier de la fiche puis supprime exactement ces fichiers', async () => {
    const { f, appels } = purge([
      ok([
        { id: 'a', name: 'x1.html' },
        { id: 'b', name: 'x2.html' },
      ]),
      ok({}),
    ]);
    expect(await f(ID)).toEqual({ ok: true, deleted: 2 });
    expect(appels[0][0]).toBe('https://x.supabase.co/storage/v1/object/list/patient-documents');
    expect(JSON.parse(appels[0][2]).prefix).toBe(ID);
    expect(appels[1][1]).toBe('DELETE');
    expect(JSON.parse(appels[1][2]).prefixes).toEqual([`${ID}/x1.html`, `${ID}/x2.html`]);
  });
  it('identifiant absent ou invalide : aucun appel (jamais de purge large)', async () => {
    for (const v of [undefined, '', 'abc', '../x', ID + '/..']) {
      const { f, appels } = purge([]);
      expect(await f(v)).toEqual({ ok: true, deleted: 0 });
      expect(appels).toEqual([]);
    }
  });
  it('dossier vide : pas de suppression ; échec réseau/HTTP : { ok:false } sans exception', async () => {
    const a = purge([ok([])]);
    expect(await a.f(ID)).toEqual({ ok: true, deleted: 0 });
    expect(a.appels).toHaveLength(1);
    const b = purge([{ ok: false, status: 500 }]);
    expect((await b.f(ID)).ok).toBe(false);
    const c = purge([ok([{ id: 'a', name: 'x.html' }]), { ok: false, status: 403 }]);
    expect((await c.f(ID)).ok).toBe(false);
  });
});

describe('deletePatient — ordre', () => {
  function monter(purgeRes) {
    const ordre = [];
    const ctx = {
      patients: [{ id: 1, _cloudId: ID }],
      currentPatient: null,
      _intentionalReduction: false,
      pwaUser: { id: 'u1' },
      SUPA_URL: 'https://x.supabase.co',
      authFetch: async (u, o) => (
        ordre.push('ligne-patients:' + o.method),
        { ok: true, status: 204 }
      ),
      confirm: () => true,
      deletePatientFolder: async () => ({ ok: true }),
      deletePatientDocumentsPublies: async () => (ordre.push('purge-docs'), purgeRes),
      savePatients: () => ordre.push('save'),
      renderPatientList: () => {},
    };
    const f = new Function(
      ...Object.keys(ctx),
      `${fonction('deletePatient')}; return deletePatient;`
    )(...Object.values(ctx));
    return { f, ordre, ctx };
  }
  it('purge des documents publiés AVANT la suppression de la ligne patients', async () => {
    const { f, ordre } = monter({ ok: true, deleted: 2 });
    await f(0);
    expect(ordre.indexOf('purge-docs')).toBeGreaterThanOrEqual(0);
    expect(ordre.indexOf('purge-docs')).toBeLessThan(ordre.indexOf('ligne-patients:DELETE'));
  });
  it('échec de la purge : la suppression du patient continue', async () => {
    const { f, ctx, ordre } = monter({ ok: false, error: 'x' });
    await f(0);
    expect(ctx.patients).toHaveLength(0);
    expect(ordre).toContain('ligne-patients:DELETE');
  });
});

describe('migration SQL', () => {
  it('une seule politique DELETE, limitée au bucket et aux fiches du praticien, jamais au patient', () => {
    expect(SQL.match(/CREATE POLICY/g)).toHaveLength(1);
    expect(SQL).toContain('FOR DELETE TO authenticated');
    expect(SQL).toContain("bucket_id = 'patient-documents'");
    expect(SQL).toContain('p.user_id = auth.uid()');
    expect(SQL).toContain("IS DISTINCT FROM 'patient'");
    expect(SQL).not.toMatch(/USING \(true\)/i);
  });
});
