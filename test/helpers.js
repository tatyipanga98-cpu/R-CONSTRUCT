import { createQueue } from '../src/sync/queue.js';
import { createMemoryStore } from '../src/sync/stores.js';
import { createSyncEngine } from '../src/sync/engine.js';

export const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

export function pgError(code, message, extra = {}) {
  return Object.assign(new Error(message), { code, ...extra });
}

// Faux serveur : mêmes règles d'unicité que la base (client_uuid, un seul pointage ouvert).
export function createFakeApi() {
  const tables = { photos: [], reserves: [], time_entries: [], daily_reports: [] };
  const files = new Set();
  const calls = [];
  const fail = [];                        // erreurs à lever aux prochains appels : { op, error, times }
  const api = {
    tables, files, calls, fail,
    maybeFail(op) {
      const f = fail.find(x => (x.op === op || x.op === '*') && x.times > 0);
      if (f) { f.times--; throw f.error; }
    },
    async uploadFile(path) {
      calls.push(['upload', path]); api.maybeFail('upload');
      if (files.has(path)) throw Object.assign(new Error('The resource already exists'), { status: 409 });
      files.add(path);
    },
    async insertRow(table, row) {
      calls.push(['insert', table, row.client_uuid]); api.maybeFail('insert');
      if (tables[table].some(r => r.client_uuid === row.client_uuid))
        throw pgError('23505', 'duplicate key value violates unique constraint "x_client_uuid_key"');
      if (table === 'time_entries' && row.statut === 'en_cours' &&
          tables.time_entries.some(r => r.user_id === row.user_id && r.statut === 'en_cours'))
        throw pgError('23505', 'duplicate key value violates unique constraint "time_entries_one_open"');
      tables[table].push({ version: 1, ...row });
    },
    async updateRow(table, match, patch, { expectedVersion } = {}) {
      calls.push(['update', table, match.id]); api.maybeFail('update');
      const row = tables[table].find(r => r.id === match.id && (expectedVersion == null || r.version === expectedVersion));
      if (!row) return { count: 0 };
      Object.assign(row, patch, { version: row.version + 1 });
      return { count: 1 };
    }
  };
  return api;
}

export function setup({ online = true, store = createMemoryStore(), opts = {} } = {}) {
  const clock = { t: 1_000_000 };
  const state = { online };
  const api = createFakeApi();
  const queue = createQueue(store, { now: () => clock.t });
  const engine = createSyncEngine({
    queue, api, isOnline: () => state.online, now: () => clock.t, random: () => 1, ...opts
  });
  return { clock, state, api, queue, engine, store };
}
