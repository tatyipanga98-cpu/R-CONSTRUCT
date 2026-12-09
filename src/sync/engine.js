import { classifyError, isOwnDuplicate, makeError } from './errors.js';

// Moteur de synchronisation : rejoue la file dans l'ordre, de façon idempotente.
// `api` est un adaptateur (à brancher sur supabase-js) :
//   uploadFile(path, data, contentType)               -> Promise
//   insertRow(table, row)                             -> Promise
//   updateRow(table, match, patch, {expectedVersion}) -> Promise<{count}>
// Les erreurs sont classées par classifyError() (voir errors.js).
export function createSyncEngine({
  queue, api, isOnline = () => true, now = () => Date.now(), random = Math.random,
  maxAttempts = 8, baseDelayMs = 1000, maxDelayMs = 300_000
}) {
  let running = null;
  let authRequired = false;
  let lastSyncAt = null;
  const listeners = new Set();

  async function status() {
    return { online: isOnline(), syncing: running !== null, authRequired, lastSyncAt, ...(await queue.counts()) };
  }
  async function emit() {
    const s = await status();
    for (const l of listeners) { try { l(s); } catch { /* un abonné défaillant ne bloque pas */ } }
  }
  const backoff = attempts =>
    Math.round(Math.min(maxDelayMs, baseDelayMs * 2 ** (attempts - 1)) * (0.5 + random() / 2));

  async function apply(item) {
    if (item.upload && !item.uploaded) {
      try { await api.uploadFile(item.upload.path, item.upload.data, item.upload.contentType); }
      catch (e) { if (!(classifyError(e) === 'duplicate' && isOwnDuplicate(e))) throw e; }
      await queue.patch(item.id, { uploaded: true });      // ne pas renvoyer la photo si la ligne échoue ensuite
    }
    if (item.kind === 'insert') {
      try { await api.insertRow(item.table, item.row); }
      catch (e) { if (!(classifyError(e) === 'duplicate' && isOwnDuplicate(e))) throw e; }
    } else {
      const res = await api.updateRow(item.table, item.match, item.patch, { expectedVersion: item.expectedVersion });
      if (!res || res.count === 0) {
        throw item.expectedVersion != null
          ? makeError('conflict', 'Modifié ailleurs depuis votre dernière lecture, ou accès retiré')
          : makeError('forbidden', 'Aucune ligne modifiée : introuvable ou accès refusé');
      }
    }
  }

  async function runFlush() {
    const summary = { synced: 0, failed: 0, conflict: 0, stopped: null };
    for (const item of await queue.list()) {
      if (item.status !== 'pending') continue;
      if (!isOnline()) { summary.stopped = 'offline'; break; }
      if (item.nextAttemptAt > now()) { summary.stopped = 'backoff'; break; }  // garde l'ordre
      try {
        await apply(item);
        await queue.remove(item.id);
        summary.synced++; authRequired = false;
      } catch (err) {
        const kind = classifyError(err);
        const lastError = { kind, message: String(err?.message ?? err) };
        if (kind === 'auth') {
          authRequired = true; summary.stopped = 'auth'; await emit(); break;
        }
        if (kind === 'network' || kind === 'server') {
          const attempts = item.attempts + 1;
          if (kind === 'server' && attempts >= maxAttempts) {
            await queue.patch(item.id, { status: 'failed', attempts, lastError }); summary.failed++;
          } else {
            await queue.patch(item.id, { attempts, nextAttemptAt: now() + backoff(attempts), lastError });
            summary.stopped = kind; await emit(); break;
          }
        } else if (kind === 'conflict') {
          await queue.patch(item.id, { status: 'conflict', lastError }); summary.conflict++;
        } else {
          await queue.patch(item.id, { status: 'failed', lastError }); summary.failed++;
        }
      }
      await emit();
    }
    if (summary.synced > 0) lastSyncAt = now();
    return summary;
  }

  return {
    status,
    onChange(cb) { listeners.add(cb); return () => listeners.delete(cb); },
    // Un seul passage à la fois : les appels simultanés partagent le même résultat.
    flush() {
      if (!running) running = runFlush().finally(() => { running = null; emit(); });
      return running;
    },
    async retry(id) {
      await queue.patch(id, { status: 'pending', attempts: 0, nextAttemptAt: 0, lastError: null });
      return this.flush();
    },
    // Supprime une action locale jamais envoyée (échec ou conflit que l'utilisateur abandonne).
    async discard(id) { await queue.remove(id); await emit(); },
    // Déclencheurs navigateur : retour du réseau, retour au premier plan, minuteur.
    autoSync(target = globalThis, intervalMs = 30_000) {
      const go = () => { this.flush(); };
      target.addEventListener?.('online', go);
      target.addEventListener?.('visibilitychange', go);
      const timer = setInterval(go, intervalMs);
      timer.unref?.();                                   // ne retient pas un processus Node
      return () => {
        target.removeEventListener?.('online', go);
        target.removeEventListener?.('visibilitychange', go);
        clearInterval(timer);
      };
    }
  };
}
