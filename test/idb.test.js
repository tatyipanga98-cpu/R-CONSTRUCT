import 'fake-indexeddb/auto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { IDBFactory } from 'fake-indexeddb';
import { createIdbStore } from '../src/sync/stores.js';
import { setup, uuid } from './helpers.js';

test('IndexedDB : la file et le fichier photo survivent à la fermeture de l\'application', async () => {
  const idb = new IDBFactory();
  const first = createIdbStore({ name: 'q', idb });
  const env1 = setup({ store: first });
  await env1.queue.enqueue({
    id: uuid(1), kind: 'insert', table: 'photos', row: { site_id: 's1', storage_path: 's1/1.jpg' },
    upload: { path: 's1/1.jpg', data: new Uint8Array([9, 8, 7]), contentType: 'image/jpeg' }
  });
  await first.close();                                   // « fermeture » de l'application

  const second = createIdbStore({ name: 'q', idb });     // « réouverture »
  const env2 = setup({ store: second });
  const [item] = await env2.queue.list();
  assert.equal(item.id, uuid(1)); assert.deepEqual([...item.upload.data], [9, 8, 7]);
  assert.equal((await env2.engine.flush()).synced, 1);
  assert.equal(env2.api.tables.photos.length, 1);
  assert.equal((await env2.queue.list()).length, 0);
  await second.close();
});
