// Deux magasins interchangeables pour la file : mémoire (tests) et IndexedDB (navigateur).
export function createMemoryStore() {
  const map = new Map();
  return {
    async getAll() { return [...map.values()].map(i => structuredClone(i)); },
    async get(id) { return map.has(id) ? structuredClone(map.get(id)) : undefined; },
    async put(item) { map.set(item.id, structuredClone(item)); },
    async remove(id) { map.delete(id); }
  };
}

export function createIdbStore({ name = 'rconstruct-sync', idb = globalThis.indexedDB } = {}) {
  const opened = new Promise((resolve, reject) => {
    const req = idb.open(name, 1);
    req.onupgradeneeded = () => req.result.createObjectStore('queue', { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  const run = async (mode, fn) => {
    const db = await opened;
    return new Promise((resolve, reject) => {
      const tx = db.transaction('queue', mode);
      const req = fn(tx.objectStore('queue'));
      tx.oncomplete = () => resolve(req?.result);
      tx.onerror = tx.onabort = () => reject(tx.error);
    });
  };
  return {
    getAll: () => run('readonly', s => s.getAll()),
    get: id => run('readonly', s => s.get(id)),
    put: item => run('readwrite', s => s.put(item)),
    remove: id => run('readwrite', s => s.delete(id)),
    async close() { (await opened).close(); }
  };
}
