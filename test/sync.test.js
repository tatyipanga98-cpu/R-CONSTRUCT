import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, uuid, pgError } from './helpers.js';
import { classifyError, isOwnDuplicate } from '../src/sync/errors.js';

const photo = (n, extra = {}) => ({
  id: uuid(n), kind: 'insert', table: 'photos',
  row: { site_id: 's1', storage_path: `s1/${n}.jpg` }, ...extra
});

test('la file garde l\'ordre et la mise en file est idempotente', async () => {
  const { queue } = setup();
  await queue.enqueue(photo(2)); await queue.enqueue(photo(1)); await queue.enqueue(photo(2));
  const ids = (await queue.list()).map(i => i.id);
  assert.deepEqual(ids, [uuid(2), uuid(1)]);
  assert.equal((await queue.list())[0].row.client_uuid, uuid(2), 'client_uuid imposé = id de l\'action');
});

test('rejette une action sans identifiant ou de type inconnu', async () => {
  const { queue } = setup();
  await assert.rejects(queue.enqueue({ kind: 'insert', table: 'photos', row: {} }), /UUID client/);
  await assert.rejects(queue.enqueue({ id: uuid(1), kind: 'delete', table: 'photos' }), /kind inconnu/);
});

test('flush rejoue dans l\'ordre et vide la file', async () => {
  const { engine, queue, api } = setup();
  for (const n of [1, 2, 3]) await queue.enqueue(photo(n));
  const r = await engine.flush();
  assert.equal(r.synced, 3);
  assert.deepEqual(api.calls.map(c => c[2]), [uuid(1), uuid(2), uuid(3)]);
  assert.equal((await queue.list()).length, 0);
});

test('hors ligne : rien n\'est envoyé, tout est conservé', async () => {
  const { engine, queue, api, state } = setup({ online: false });
  await queue.enqueue(photo(1));
  const r = await engine.flush();
  assert.equal(r.stopped, 'offline'); assert.equal(api.calls.length, 0);
  assert.equal((await engine.status()).pending, 1);
  state.online = true;
  assert.equal((await engine.flush()).synced, 1);
});

test('coupure réseau : arrêt, ordre conservé, recul exponentiel, puis reprise', async () => {
  const { engine, queue, api, clock } = setup();
  for (const n of [1, 2]) await queue.enqueue(photo(n));
  api.fail.push({ op: 'insert', error: new TypeError('Failed to fetch'), times: 2 });
  assert.equal((await engine.flush()).stopped, 'network');
  assert.equal(api.calls.length, 1, 'le 2e élément n\'est pas tenté avant le 1er');
  assert.equal((await engine.flush()).stopped, 'backoff');          // trop tôt : on attend
  assert.equal(api.calls.length, 1);
  clock.t += 1000;                                                  // 1er recul = 1 s
  assert.equal((await engine.flush()).stopped, 'network');          // 2e échec
  const waiting = (await queue.list())[0];
  assert.equal(waiting.attempts, 2); assert.equal(waiting.nextAttemptAt - clock.t, 2000);
  clock.t += 2000;
  const r = await engine.flush();
  assert.equal(r.synced, 2);
  assert.deepEqual(api.tables.photos.map(p => p.client_uuid), [uuid(1), uuid(2)]);
});

test('le recul est plafonné', async () => {
  const { engine, queue, api, clock } = setup({ opts: { maxDelayMs: 5000 } });
  await queue.enqueue(photo(1));
  api.fail.push({ op: 'insert', error: new TypeError('Failed to fetch'), times: 10 });
  for (let i = 0; i < 6; i++) { await engine.flush(); clock.t += 10_000; }
  const item = (await queue.list())[0];
  assert.ok(item.nextAttemptAt - (clock.t - 10_000) <= 5000);
  assert.equal(item.status, 'pending', 'une coupure réseau ne fait jamais échouer l\'action');
});

test('idempotence : la ligne existe déjà (crash après envoi) => succès sans doublon', async () => {
  const { engine, queue, api } = setup();
  await queue.enqueue(photo(1));
  await api.insertRow('photos', { client_uuid: uuid(1), site_id: 's1', storage_path: 's1/1.jpg' }); // déjà reçu
  const r = await engine.flush();
  assert.equal(r.synced, 1); assert.equal(api.tables.photos.length, 1);
});

test('rejeu complet de la file : jamais de doublon', async () => {
  const { engine, queue, api, store } = setup();
  for (const n of [1, 2, 3]) await queue.enqueue(photo(n));
  const snapshot = await store.getAll();                 // file avant l'envoi
  await engine.flush();
  for (const i of snapshot) await store.put(i);          // la file « revient » (ex. onglet fermé en plein envoi)
  await engine.flush();
  assert.equal(api.tables.photos.length, 3);
});

test('photo : téléversement puis ligne ; un échec de la ligne ne renvoie pas le fichier', async () => {
  const { engine, queue, api, clock } = setup();
  await queue.enqueue(photo(1, { upload: { path: 's1/1.jpg', data: new Uint8Array([1, 2, 3]), contentType: 'image/jpeg' } }));
  api.fail.push({ op: 'insert', error: new TypeError('Failed to fetch'), times: 1 });
  await engine.flush();
  assert.deepEqual(api.calls.map(c => c[0]), ['upload', 'insert']);
  assert.equal((await queue.list())[0].uploaded, true);
  clock.t += 1000;
  await engine.flush();
  assert.deepEqual(api.calls.map(c => c[0]), ['upload', 'insert', 'insert'], 'pas de 2e téléversement');
  assert.equal(api.tables.photos.length, 1);
});

test('photo : fichier déjà présent côté stockage => on continue', async () => {
  const { engine, queue, api } = setup();
  api.files.add('s1/1.jpg');
  await queue.enqueue(photo(1, { upload: { path: 's1/1.jpg', data: new Uint8Array([1]), contentType: 'image/jpeg' } }));
  assert.equal((await engine.flush()).synced, 1);
});

test('refus de la RLS : action en échec, les suivantes continuent', async () => {
  const { engine, queue, api } = setup();
  for (const n of [1, 2]) await queue.enqueue(photo(n));
  api.fail.push({ op: 'insert', error: pgError('42501', 'new row violates row-level security policy'), times: 1 });
  const r = await engine.flush();
  assert.equal(r.failed, 1); assert.equal(r.synced, 1);
  const [failed] = await queue.list();
  assert.equal(failed.status, 'failed'); assert.equal(failed.lastError.kind, 'forbidden');
  assert.deepEqual(await engine.status(), { ...(await engine.status()), pending: 0, failed: 1 });
});

test('retry remet une action en échec dans la file ; discard l\'abandonne', async () => {
  const { engine, queue, api } = setup();
  await queue.enqueue(photo(1)); await queue.enqueue(photo(2));
  api.fail.push({ op: 'insert', error: pgError('42501', 'refus'), times: 2 });
  await engine.flush();
  assert.equal((await engine.status()).failed, 2);
  const r = await engine.retry(uuid(1));
  assert.equal(r.synced, 1);
  await engine.discard(uuid(2));
  assert.equal((await queue.list()).length, 0);
});

test('autre contrainte unique (un seul pointage ouvert) : refus visible, pas un succès', async () => {
  const { engine, queue, api } = setup();
  api.tables.time_entries.push({ client_uuid: uuid(90), user_id: 'u1', statut: 'en_cours' });
  await queue.enqueue({ id: uuid(1), kind: 'insert', table: 'time_entries', row: { user_id: 'u1', statut: 'en_cours' } });
  const r = await engine.flush();
  assert.equal(r.failed, 1); assert.equal(r.synced, 0);
  assert.match((await queue.list())[0].lastError.message, /one_open/);
});

test('levée de réserve : conflit de version signalé, le reste continue', async () => {
  const { engine, queue, api } = setup();
  api.tables.reserves.push({ id: 'r1', version: 3, statut: 'ouverte' });
  await queue.enqueue({ id: uuid(1), kind: 'update', table: 'reserves', match: { id: 'r1' }, patch: { statut: 'levee' }, expectedVersion: 2 });
  await queue.enqueue(photo(2));
  const r = await engine.flush();
  assert.equal(r.conflict, 1); assert.equal(r.synced, 1);
  assert.equal(api.tables.reserves[0].statut, 'ouverte', 'rien n\'est écrasé');
  assert.equal((await engine.status()).conflict, 1);
});

test('levée de réserve : version à jour => appliquée', async () => {
  const { engine, queue, api } = setup();
  api.tables.reserves.push({ id: 'r1', version: 2, statut: 'ouverte' });
  await queue.enqueue({ id: uuid(1), kind: 'update', table: 'reserves', match: { id: 'r1' }, patch: { statut: 'levee' }, expectedVersion: 2 });
  assert.equal((await engine.flush()).synced, 1);
  assert.equal(api.tables.reserves[0].statut, 'levee'); assert.equal(api.tables.reserves[0].version, 3);
});

test('session expirée : tout est conservé et la reconnexion est demandée', async () => {
  const { engine, queue, api } = setup();
  for (const n of [1, 2]) await queue.enqueue(photo(n));
  api.fail.push({ op: 'insert', error: pgError('PGRST301', 'JWT expired'), times: 1 });
  const r = await engine.flush();
  assert.equal(r.stopped, 'auth');
  const s = await engine.status();
  assert.equal(s.authRequired, true); assert.equal(s.pending, 2);
  assert.equal((await engine.flush()).synced, 2);
  assert.equal((await engine.status()).authRequired, false);
});

test('erreurs serveur répétées : abandon après maxAttempts', async () => {
  const { engine, queue, api, clock } = setup({ opts: { maxAttempts: 3 } });
  await queue.enqueue(photo(1));
  api.fail.push({ op: 'insert', error: Object.assign(new Error('boom'), { status: 500 }), times: 99 });
  for (let i = 0; i < 3; i++) { await engine.flush(); clock.t += 60_000; }
  assert.equal((await engine.status()).failed, 1);
});

test('appels simultanés à flush : un seul passage', async () => {
  const { engine, queue, api } = setup();
  for (const n of [1, 2]) await queue.enqueue(photo(n));
  const [a, b] = await Promise.all([engine.flush(), engine.flush()]);
  assert.strictEqual(a, b); assert.equal(api.calls.length, 2);
});

test('les abonnés reçoivent l\'état à chaque étape', async () => {
  const { engine, queue } = setup();
  const seen = [];
  const off = engine.onChange(s => seen.push(s.pending));
  await queue.enqueue(photo(1)); await queue.enqueue(photo(2));
  await engine.flush(); off();
  assert.ok(seen.includes(1) && seen.at(-1) === 0);
});

test('autoSync : se déclenche au retour du réseau et s\'arrête proprement', async () => {
  const { engine, queue, api } = setup();
  await queue.enqueue(photo(1));
  const target = new EventTarget();
  const stop = engine.autoSync(target, 3_600_000);
  target.dispatchEvent(new Event('online'));
  await new Promise(r => setTimeout(r, 20));
  assert.equal(api.tables.photos.length, 1);
  stop();
  await queue.enqueue(photo(2));
  target.dispatchEvent(new Event('online'));
  await new Promise(r => setTimeout(r, 20));
  assert.equal(api.tables.photos.length, 1, 'plus rien après stop()');
});

test('classifyError', () => {
  const cases = [
    [new TypeError('Failed to fetch'), 'network'],
    [pgError('23505', 'dup'), 'duplicate'],
    [pgError('42501', 'rls'), 'forbidden'],
    [pgError('23503', 'fk'), 'invalid'],
    [pgError('PGRST301', 'x'), 'auth'],
    [{ status: 401 }, 'auth'], [{ status: 403 }, 'forbidden'], [{ status: 429 }, 'server'],
    [{ status: 503 }, 'server'], [{ status: 422 }, 'invalid'],
    [{ status: 409, message: 'The resource already exists' }, 'duplicate'], [{ status: 409, message: 'x' }, 'conflict'],
    [{ kind: 'conflict' }, 'conflict'], [new Error('inconnu'), 'server']
  ];
  for (const [err, kind] of cases) assert.equal(classifyError(err), kind, JSON.stringify(err));
  assert.equal(isOwnDuplicate(pgError('23505', 'violates "photos_client_uuid_key"')), true);
  assert.equal(isOwnDuplicate(pgError('23505', 'violates "time_entries_one_open"')), false);
});
