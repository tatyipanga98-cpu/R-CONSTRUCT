// File d'attente persistante des actions faites hors ligne. Chaque action porte un
// identifiant client (UUID) qui sert de clé d'idempotence côté serveur (colonne client_uuid).
// Mono-onglet : deux onglets simultanés ne sont pas gérés.
export function createQueue(store, { now = () => Date.now() } = {}) {
  let lastSeq = null;
  async function nextSeq() {
    if (lastSeq === null) lastSeq = (await store.getAll()).reduce((m, i) => Math.max(m, i.seq), 0);
    return ++lastSeq;
  }
  const sorted = items => items.sort((a, b) => a.seq - b.seq);

  return {
    // Insertion : { id, kind:'insert', table, row, upload?:{path, data, contentType} }
    // Mise à jour : { id, kind:'update', table, match:{id}, patch, expectedVersion? }
    async enqueue(action) {
      if (!action?.id) throw new Error('action.id (UUID client) requis');
      if (!['insert', 'update'].includes(action.kind)) throw new Error(`kind inconnu : ${action.kind}`);
      if (!action.table) throw new Error('table requise');
      const existing = await store.get(action.id);
      if (existing) return existing;                      // mise en file idempotente
      const item = {
        ...action,
        ...(action.kind === 'insert' ? { row: { ...action.row, client_uuid: action.id } } : {}),
        seq: await nextSeq(), status: 'pending', attempts: 0, nextAttemptAt: 0,
        uploaded: false, lastError: null, createdAt: now()
      };
      await store.put(item);
      return item;
    },
    async list() { return sorted(await store.getAll()); },
    async get(id) { return store.get(id); },
    async patch(id, changes) {
      const item = await store.get(id);
      if (!item) return null;
      const next = { ...item, ...changes };
      await store.put(next);
      return next;
    },
    async remove(id) { await store.remove(id); },
    async counts() {
      const all = await store.getAll();
      const n = s => all.filter(i => i.status === s).length;
      return { pending: n('pending'), failed: n('failed'), conflict: n('conflict') };
    }
  };
}
