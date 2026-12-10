// Classement des erreurs réseau / Supabase pour décider : réessayer, abandonner ou signaler.
//   network   : pas de connexion, à réessayer sans limite (le hors-ligne peut durer des jours)
//   server    : erreur serveur temporaire (5xx, 429), à réessayer un nombre limité de fois
//   auth      : session expirée, on garde tout et on demande de se reconnecter
//   duplicate : violation d'unicité (23505)
//   conflict  : la version a changé ailleurs (verrouillage optimiste)
//   forbidden : refus de la RLS ou d'un trigger (42501, 401/403)
//   invalid   : donnée refusée (contrainte, type, clé étrangère)
export const RETRIABLE = new Set(['network', 'server']);

const INVALID_CODES = new Set(['23502', '23503', '23514', '22P02', '22001', 'P0001']);

export function classifyError(err) {
  if (!err) return 'server';
  if (err.kind) return err.kind;                       // adaptateur qui a déjà classé
  const text = `${err.message ?? ''} ${err.details ?? ''}`.toLowerCase();
  if (err instanceof TypeError || /failed to fetch|networkerror|network request failed|load failed|offline/.test(text)) return 'network';
  const code = err.code ? String(err.code) : '';
  if (code === '23505') return 'duplicate';
  if (code === '42501') return 'forbidden';
  if (code === 'PGRST301' || /jwt expired/.test(text)) return 'auth';
  if (INVALID_CODES.has(code)) return 'invalid';
  const status = Number(err.status ?? err.statusCode);
  if (status === 401) return 'auth';
  if (status === 403) return 'forbidden';
  if (status === 409) return /already exists|duplicate/.test(text) ? 'duplicate' : 'conflict';
  if (status === 408 || status === 429 || status >= 500) return 'server';
  if (status === 400 || status === 404 || status === 413 || status === 422) return 'invalid';
  return 'server';
}

// Un doublon n'est un succès que s'il vient de NOTRE clé d'idempotence (client_uuid) ou d'un
// objet de stockage déjà envoyé (ou de notre identifiant de ligne, généré côté client). Une autre contrainte unique (ex. un seul pointage ouvert)
// est un vrai refus à montrer à l'utilisateur.
export function isOwnDuplicate(err) {
  if (err?.ownDuplicate === true) return true;
  return /client_uuid|_pkey|the resource already exists/i.test(`${err?.message ?? ''} ${err?.details ?? ''} ${err?.constraint ?? ''}`);
}

export function makeError(kind, message) {
  const e = new Error(message);
  e.kind = kind;
  return e;
}
