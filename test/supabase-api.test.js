import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSupabaseApi } from '../src/sync/supabase-api.js';
import { classifyError, isOwnDuplicate } from '../src/sync/errors.js';
import { createQueue } from '../src/sync/queue.js';
import { createMemoryStore } from '../src/sync/stores.js';
import { createSyncEngine } from '../src/sync/engine.js';
import { uuid } from './helpers.js';

// Faux client reproduisant la forme des réponses de supabase-js v2 : { data, error, status }.
function fakeClient(script = {}) {
  const log = [];
  const next = (op) => script[op]?.shift?.() ?? { data: [{ id: 'x' }], error: null, status: 200 };
  const client = {
    log,
    storage: { from: bucket => ({ upload: async (path, data, opts) => { log.push(['upload', bucket, path, opts]); return next('upload'); } }) },
    from: table => ({
      insert: async row => { log.push(['insert', table, row]); return next('insert'); },
      update: patch => {
        const q = { filters: {} };
        q.match = m => { Object.assign(q.filters, m); return q; };
        q.eq = (k, v) => { q.filters[k] = v; return q; };
        q.select = async cols => { log.push(['update', table, patch, { ...q.filters }, cols]); return next('update'); };
        return q;
      }
    })
  };
  return client;
}

test('insertRow : succès et erreur PostgREST conservant code et message', async () => {
  const c = fakeClient({ insert: [
    { data: null, error: null, status: 201 },
    { data: null, status: 409, error: { code: '23505', message: 'duplicate key value violates unique constraint "photos_client_uuid_key"', details: 'Key (client_uuid)=(x) already exists.' } },
    { data: null, status: 403, error: { code: '42501', message: 'new row violates row-level security policy for table "photos"' } }
  ] });
  const api = createSupabaseApi(c);
  await api.insertRow('photos', { a: 1 });
  const dup = await api.insertRow('photos', { a: 2 }).catch(e => e);
  assert.equal(classifyError(dup), 'duplicate'); assert.equal(isOwnDuplicate(dup), true);
  const rls = await api.insertRow('photos', { a: 3 }).catch(e => e);
  assert.equal(classifyError(rls), 'forbidden');
});

test('insertRow : « Failed to fetch » renvoyé par supabase-js = coupure réseau', async () => {
  const c = fakeClient({ insert: [{ data: null, status: 0, error: { code: '', message: 'TypeError: Failed to fetch', details: '' } }] });
  const err = await createSupabaseApi(c).insertRow('photos', {}).catch(e => e);
  assert.equal(classifyError(err), 'network');
});

test('insertRow : un autre doublon (pointage déjà ouvert) n\'est pas un succès', async () => {
  const c = fakeClient({ insert: [{ status: 409, error: { code: '23505', message: 'duplicate key value violates unique constraint "time_entries_one_open"' } }] });
  const err = await createSupabaseApi(c).insertRow('time_entries', {}).catch(e => e);
  assert.equal(classifyError(err), 'duplicate'); assert.equal(isOwnDuplicate(err), false);
});

test('uploadFile : bucket privé, jamais d\'écrasement, fichier déjà présent reconnu', async () => {
  const c = fakeClient({ upload: [
    { data: { path: 'p' }, error: null },
    { data: null, error: { message: 'The resource already exists', statusCode: '409' } }
  ] });
  const api = createSupabaseApi(c);
  await api.uploadFile('s/1.jpg', new Uint8Array([1]), 'image/jpeg');
  assert.deepEqual(c.log[0].slice(0, 3), ['upload', 'photos', 's/1.jpg']);
  assert.equal(c.log[0][3].upsert, false);
  const err = await api.uploadFile('s/1.jpg', new Uint8Array([1]), 'image/jpeg').catch(e => e);
  assert.equal(classifyError(err), 'duplicate'); assert.equal(isOwnDuplicate(err), true);
});

test('updateRow : filtre sur la version attendue et renvoie le nombre de lignes modifiées', async () => {
  const c = fakeClient({ update: [{ data: [{ id: 'r1' }], error: null }, { data: [], error: null }] });
  const api = createSupabaseApi(c);
  assert.deepEqual(await api.updateRow('reserves', { id: 'r1' }, { statut: 'levee' }, { expectedVersion: 4 }), { count: 1 });
  assert.deepEqual(c.log[0].slice(1, 4), ['reserves', { statut: 'levee' }, { id: 'r1', version: 4 }]);
  assert.deepEqual(await api.updateRow('reserves', { id: 'r1' }, { statut: 'levee' }, { expectedVersion: 3 }), { count: 0 });
  await api.updateRow('reserves', { id: 'r1' }, { statut: 'levee' });
  assert.equal('version' in c.log[2][3], false, 'sans version attendue, pas de filtre de version');
});

test('de bout en bout avec le moteur : conflit de version et refus de la RLS', async () => {
  const c = fakeClient({ update: [{ data: [], error: null }], insert: [{ status: 403, error: { code: '42501', message: 'rls' } }] });
  const queue = createQueue(createMemoryStore());
  const engine = createSyncEngine({ queue, api: createSupabaseApi(c) });
  await queue.enqueue({ id: uuid(1), kind: 'update', table: 'reserves', match: { id: 'r1' }, patch: { statut: 'levee' }, expectedVersion: 2 });
  await queue.enqueue({ id: uuid(2), kind: 'insert', table: 'photos', row: { site_id: 's' } });
  const r = await engine.flush();
  assert.equal(r.conflict, 1); assert.equal(r.failed, 1);
});

test('un doublon sur la clé primaire que nous avons générée est un succès ; « Key (...) already exists » seul ne l\'est pas', () => {
  const pk = Object.assign(new Error('duplicate key value violates unique constraint "photos_pkey"'), { code: '23505', status: 409 });
  assert.equal(isOwnDuplicate(pk), true);
  const open = Object.assign(new Error('duplicate key value violates unique constraint "time_entries_one_open"'), { code: '23505', status: 409, details: 'Key (user_id)=(u) already exists.' });
  assert.equal(isOwnDuplicate(open), false);
});
