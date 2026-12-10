// Adaptateurs de lecture Supabase -> modèle historique de l'interface vanilla.
// Ces fonctions sont pures : elles ne créent ni client Supabase, ni session, ni requête.
// Les URL signées Storage doivent être obtenues séparément par un service authentifié.
const SITE_STATUS = Object.freeze({
  en_attente: 'planifie',
  en_cours: 'en-cours',
  termine: 'termine'
});

export function mapProfile(row) {
  if (!row?.id || !row?.nom || !row?.role) throw new TypeError('Profil Supabase incomplet');
  const name = row.nom.trim();
  const initials = name.split(/\\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase();
  return {
    id: row.id,
    name,
    role: row.role,
    email: row.email ?? '',
    chantierId: null, // Les affectations sont portées par site_members, jamais par profiles.
    initials,
    actif: row.actif !== false
  };
}

export function mapSite(row) {
  if (!row?.id || !row?.nom) throw new TypeError('Chantier Supabase incomplet');
  return {
    id: row.id,
    nom: row.nom,
    adresse: row.adresse ?? '',
    statut: SITE_STATUS[row.statut] ?? 'planifie',
    archived: row.archived === true
  };
}

export function mapZone(row) {
  if (!row?.id || !row?.site_id || !row?.nom) throw new TypeError('Zone Supabase incomplète');
  return {
    id: row.id,
    chantierId: row.site_id,
    nom: row.nom,
    archived: row.archived === true
  };
}

export function mapPhoto(row, { signedUrl = null, authorName = '' } = {}) {
  if (!row?.id || !row?.site_id || !row?.storage_path) throw new TypeError('Photo Supabase incomplète');
  return {
    id: row.id,
    chantierId: row.site_id,
    zoneId: row.zone_id ?? null,
    imageUrl: signedUrl, // Ne jamais utiliser storage_path comme URL publique.
    commentaire: row.commentaire ?? '',
    auteur: authorName,
    date: row.taken_at ?? row.created_at,
    visibleClient: row.visible_client === true,
    archived: row.archived === true
  };
}

export function mapReserve(row, { assigneeName = '', photoUrl = null } = {}) {
  if (!row?.id || !row?.site_id || !row?.description) throw new TypeError('Réserve Supabase incomplète');
  return {
    id: row.id,
    chantierId: row.site_id,
    zoneId: row.zone_id ?? null,
    description: row.description,
    statut: row.statut, // Conserver ouverte / en_cours / levee sans perte d'information.
    assigneA: row.assignee_id ?? null,
    assigneeName,
    echeance: row.echeance ?? null,
    visibleClient: row.visible_client === true,
    photo: photoUrl,
    createdAt: row.created_at,
    version: row.version,
    archived: row.archived === true
  };
}

export function mapDailyReport(row, { authorName = '' } = {}) {
  if (!row?.id || !row?.site_id || !row?.report_date) throw new TypeError('Rapport Supabase incomplet');
  return {
    id: row.id,
    chantierId: row.site_id,
    date: row.report_date,
    auteur: authorName,
    meteo: row.meteo ?? '',
    effectif: Number(row.effectif) || 0,
    travaux: row.travaux_realises,
    incidents: row.incidents ?? '',
    visibleClient: row.visible_client === true,
    validatedBy: row.validated_by ?? null,
    validatedAt: row.validated_at ?? null,
    archived: row.archived === true
  };
}

export function mapTimeEntry(row) {
  if (!row?.id || !row?.site_id || !row?.user_id || !row?.check_in_at) {
    throw new TypeError('Pointage Supabase incomplet');
  }
  return {
    id: row.id,
    chantierId: row.site_id,
    userId: row.user_id,
    heureCheckIn: row.check_in_at,
    heureCheckOut: row.check_out_at ?? null,
    statut: row.statut,
    serverRecordedAt: row.server_recorded_at,
    serverClosedAt: row.server_closed_at ?? null,
    archived: row.archived === true
  };
}

// Le front doit filtrer les éléments archivés après leur lecture.
// Les affectations sont un jeu de données distinct : un profil peut appartenir à plusieurs chantiers.
export function mapSiteMembership(row) {
  if (!row?.site_id || !row?.user_id) throw new TypeError('Affectation de chantier incomplète');
  return { chantierId: row.site_id, userId: row.user_id, zoneId: row.zone_id ?? null };
}
