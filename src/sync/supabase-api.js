// Adaptateur entre le moteur de synchronisation et supabase-js v2.
// supabase-js ne lève pas d'exception sur une erreur serveur : il renvoie { data, error }.
// On relève l'erreur en conservant code, détails et statut pour que classifyError() décide.
// Une coupure réseau, elle, est déjà une exception (ou une erreur « Failed to fetch »).
function raise(error, status) {
  throw Object.assign(new Error(error.message ?? 'Erreur Supabase'), {
    code: error.code || undefined,
    details: error.details,
    status: error.status ?? error.statusCode ?? status,
    name: error.name
  });
}

export function createSupabaseApi(supabase, { bucket = 'photos' } = {}) {
  return {
    async uploadFile(path, data, contentType) {
      const { error } = await supabase.storage.from(bucket).upload(path, data, { contentType, upsert: false });
      if (error) raise(error);
    },

    async insertRow(table, row) {
      const { error, status } = await supabase.from(table).insert(row);
      if (error) raise(error, status);
    },

    // La condition sur `version` rend l'écriture atomique : si quelqu'un a modifié la réserve
    // entre-temps, aucune ligne ne correspond et on renvoie count = 0 (le moteur signale un conflit).
    async updateRow(table, match, patch, { expectedVersion } = {}) {
      let q = supabase.from(table).update(patch).match(match);
      if (expectedVersion != null) q = q.eq('version', expectedVersion);
      const { data, error, status } = await q.select('id');
      if (error) raise(error, status);
      return { count: data?.length ?? 0 };
    }
  };
}
