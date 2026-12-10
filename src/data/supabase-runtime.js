import {
  mapDailyReport, mapPhoto, mapProfile, mapReserve, mapSite,
  mapSiteMembership, mapTimeEntry, mapZone
} from './supabase-mappers.js';

function unwrap(result, label) {
  if (result.error) {
    const error = new Error(label + ' : ' + result.error.message);
    error.code = result.error.code;
    throw error;
  }
  return result.data ?? [];
}

function initials(name = '') {
  return name.trim().split(/\s+/).slice(0, 2).map(part => part[0] || '').join('').toUpperCase();
}

export function createSupabaseRuntime(config, createClient) {
  if (typeof createClient !== 'function') throw new Error('SDK Supabase indisponible. Vérifiez votre connexion internet.');
  if (!config?.url || !config?.anonKey) throw new Error('Configuration Supabase absente.');
  if (!( /^https:\/\/[a-z0-9.-]+$/i.test(config.url) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(config.url) )) throw new Error('URL Supabase invalide.');
  let serviceRoleKey = /^sb_secret_/i.test(config.anonKey);
  try {
    const payloadPart = config.anonKey.split('.')[1];
    if (payloadPart) {
      const payload = JSON.parse(atob(payloadPart.replace(/-/g, '+').replace(/_/g, '/')));
      serviceRoleKey = serviceRoleKey || payload.role === 'service_role';
    }
  } catch { /* Les clés publishable non JWT sont valides. */ }
  if (serviceRoleKey) throw new Error('Clé service_role / secret refusée. Utilisez uniquement la clé publique anon ou publishable.');

  const client = createClient(config.url, config.anonKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
  });

  async function getSession() {
    const { data, error } = await client.auth.getSession();
    if (error) throw error;
    return data.session;
  }

  async function signIn(email, password) {
    const { data, error } = await client.auth.signInWithPassword({ email: email.trim(), password });
    if (error) throw error;
    return data.session;
  }

  async function signOut() {
    const { error } = await client.auth.signOut();
    if (error) throw error;
  }

  async function signedUrls(rows) {
    const paths = [...new Set(rows.map(row => row.storage_path).filter(Boolean))];
    if (!paths.length) return new Map();
    const result = await client.storage.from('photos').createSignedUrls(paths, 600);
    const data = unwrap(result, 'Génération des liens photos');
    return new Map(data.map(item => [item.path, item.signedUrl]));
  }

  async function loadWorkspace() {
    const { data: authData, error: authError } = await client.auth.getUser();
    if (authError) throw authError;
    const authUser = authData.user;
    if (!authUser) throw new Error('Session expirée. Reconnectez-vous.');

    const profileResult = await client.from('profiles')
      .select('id,nom,role,email,actif')
      .eq('id', authUser.id)
      .maybeSingle();
    if (profileResult.error) throw profileResult.error;
    if (!profileResult.data || !profileResult.data.actif) {
      throw new Error('Aucun profil actif associé à ce compte. Demandez à la direction de vérifier votre fiche.');
    }
    const profile = mapProfile(profileResult.data);

    const siteRows = unwrap(await client.from('sites')
      .select('id,nom,adresse,statut,archived')
      .eq('archived', false)
      .order('nom'), 'Chargement des chantiers');
    const zoneRows = unwrap(await client.from('zones')
      .select('id,site_id,nom,archived')
      .eq('archived', false)
      .order('nom'), 'Chargement des zones');

    const siteIds = siteRows.map(row => row.id);
    const membershipRows = ['admin', 'conducteur'].includes(profile.role)
      ? unwrap(await client.from('site_members')
          .select('site_id,user_id,zone_id'), 'Chargement des affectations')
      : profile.role === 'client'
        ? siteIds.map(site_id => ({ site_id, user_id: profile.id, zone_id: null }))
        : unwrap(await client.from('site_members')
            .select('site_id,user_id,zone_id')
            .eq('user_id', profile.id), 'Chargement des affectations');

    const memberships = membershipRows.map(mapSiteMembership);
    const usersResult = await client.from('profiles')
      .select('id,nom,role,email,actif')
      .eq('actif', true);
    const usersRows = unwrap(usersResult, 'Chargement des profils');
    const users = usersRows.map(mapProfile).map(user => ({
      ...user,
      siteIds: memberships.filter(m => m.userId === user.id).map(m => m.chantierId)
    }));

    let photoRows, reserveRows, reportRows, timeRows, documentRows;
    if (profile.role === 'client') {
      if (siteIds.length) {
        photoRows = unwrap(await client.rpc('portal_photos'), 'Chargement des photos publiées');
        reserveRows = unwrap(await client.rpc('portal_reserves'), 'Chargement des réserves publiées');
        reportRows = unwrap(await client.rpc('portal_reports'), 'Chargement des rapports publiés');
      } else {
        photoRows = [];
        reserveRows = [];
        reportRows = [];
      }
      timeRows = [];
      documentRows = documentRows = unwrap(await client.from('documents').select('id,document_id,site_id,zone_id,title,category,description,file_name,storage_path,mime_type,size_bytes,version_number,visible_client,created_by,created_at,archived').eq('archived', false).order('created_at', { ascending: false }), 'Chargement des documents');
    } else {
      [photoRows, reserveRows, reportRows, timeRows] = await Promise.all([
        client.from('photos').select('id,site_id,zone_id,author_id,storage_path,commentaire,visible_client,taken_at,created_at,archived').eq('archived', false).order('taken_at', { ascending: false }),
        client.from('reserves').select('id,site_id,zone_id,description,photo_id,statut,assignee_id,echeance,visible_client,created_by,created_at,levee_at,version,archived').eq('archived', false).order('created_at', { ascending: false }),
        client.from('daily_reports').select('id,site_id,zone_id,report_date,author_id,meteo,effectif,travaux_realises,incidents,visible_client,validated_by,validated_at,archived,created_at').eq('archived', false).order('report_date', { ascending: false }),
        client.from('time_entries').select('id,site_id,user_id,check_in_at,check_out_at,statut,server_recorded_at,server_closed_at,archived').eq('archived', false).order('check_in_at', { ascending: false })
      ]);
      photoRows = unwrap(photoRows, 'Chargement des photos');
      reserveRows = unwrap(reserveRows, 'Chargement des réserves');
      reportRows = unwrap(reportRows, 'Chargement des rapports');
      timeRows = unwrap(timeRows, 'Chargement des pointages');
      documentRows = unwrap(await client.from('documents').select('id,document_id,site_id,zone_id,title,category,description,file_name,storage_path,mime_type,size_bytes,version_number,visible_client,created_by,created_at,archived').eq('archived', false).order('created_at', { ascending: false }), 'Chargement des documents');
    }

    const urlByPath = await signedUrls(photoRows);
    const documentPaths = [...new Set(documentRows.map(row => row.storage_path).filter(Boolean))];
    const documentUrlResult = documentPaths.length
      ? unwrap(await client.storage.from('documents').createSignedUrls(documentPaths, 600), 'Génération des liens documents')
      : [];
    const documentUrlByPath = new Map(documentUrlResult.map(item => [item.path, item.signedUrl]));
    const userById = new Map(users.map(user => [user.id, user]));
    const photoUrlById = new Map(photoRows.map(row => [row.id, urlByPath.get(row.storage_path) ?? null]));

    const photos = photoRows.map(row => ({
      ...mapPhoto(row, {
        signedUrl: urlByPath.get(row.storage_path) ?? null,
        authorName: userById.get(row.author_id)?.name ?? ''
      }),
      visibleClient: profile.role === 'client' ? true : row.visible_client === true
    }));

    const reserves = profile.role === 'client'
      ? reserveRows.map(row => ({
          id: row.id, chantierId: row.site_id, zoneId: row.zone_id,
          description: row.description, statut: 'levee', assigneA: null,
          assigneeName: '', echeance: null, visibleClient: true,
          photo: null, createdAt: row.levee_at, archived: false
        }))
      : reserveRows.map(row => mapReserve(row, {
          assigneeName: userById.get(row.assignee_id)?.name ?? '',
          photoUrl: photoUrlById.get(row.photo_id) ?? null
        }));

    const rapports = profile.role === 'client'
      ? reportRows.map(row => ({
          id: row.id, chantierId: row.site_id, date: row.report_date,
          auteur: '', meteo: row.meteo ?? '', effectif: 0,
          travaux: row.travaux_realises, incidents: '', visibleClient: true
        }))
      : reportRows.map(row => mapDailyReport(row, {
          authorName: userById.get(row.author_id)?.name ?? ''
        }));

    const pointages = timeRows.map(mapTimeEntry).map(row => ({
      ...row,
      userId: row.userId,
      heureCheckIn: row.heureCheckIn,
      heureCheckOut: row.heureCheckOut
    }));

    const mappedProfile = {
      ...profile,
      siteIds,
      chantierId: siteIds.length === 1 ? siteIds[0] : null,
      initials: initials(profile.name)
    };

    return {
      user: mappedProfile,
      db: {
        users,
        chantiers: siteRows.map(mapSite),
        zones: zoneRows.map(mapZone),
        photos,
        reserves,
        rapports,
        pointages,
        documents: documentRows.map(row => ({
          id: row.id, documentId: row.document_id, chantierId: row.site_id,
          zoneId: row.zone_id, title: row.title, category: row.category,
          description: row.description || '', fileName: row.file_name,
          storagePath: row.storage_path, mimeType: row.mime_type,
          sizeBytes: Number(row.size_bytes), version: row.version_number,
          visibleClient: row.visible_client === true, createdBy: row.created_by,
          createdAt: row.created_at, url: documentUrlByPath.get(row.storage_path) || null
        }))
      }
    };
  }

  function requireSite(siteId) {
    if (!siteId) throw new Error('Aucun chantier sélectionné.');
    return siteId;
  }

  function clientUuid() {
    return globalThis.crypto?.randomUUID?.() || 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
      const r = Math.random() * 16 | 0;
      return (c === 'x' ? r : (r & 3 | 8)).toString(16);
    });
  }

  async function refreshWorkspace() {
    return loadWorkspace();
  }

  async function createSite({ nom, adresse = '', statut = 'en_attente' }) {
    const { data: authData, error: authError } = await client.auth.getUser();
    if (authError) throw authError;
    const { data, error } = await client.from('sites').insert({
      nom: nom.trim(), adresse: adresse.trim() || null, statut,
      created_by: authData.user.id
    }).select('id').single();
    if (error) throw error;
    return data;
  }

  async function createZone({ siteId, nom }) {
    const { data, error } = await client.from('zones').insert({
      site_id: requireSite(siteId), nom: nom.trim()
    }).select('id').single();
    if (error) throw error;
    return data;
  }

  async function uploadPhoto({ siteId, zoneId, dataUrl, commentaire = '', visibleClient = false }) {
    requireSite(siteId);
    if (!zoneId) throw new Error('Choisissez une zone.');
    if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) {
      throw new Error('Fichier image invalide.');
    }
    const blob = await (await fetch(dataUrl)).blob();
    if (!blob.type.startsWith('image/') || blob.size > 10 * 1024 * 1024) {
      throw new Error('La photo doit être une image de 10 Mo maximum.');
    }
    const path = siteId + '/' + clientUuid() + '.jpg';
    const { error: uploadError } = await client.storage.from('photos').upload(path, blob, {
      contentType: blob.type, upsert: false
    });
    if (uploadError) throw uploadError;
    const { data, error } = await client.from('photos').insert({
      site_id: siteId, zone_id: zoneId, storage_path: path,
      commentaire: commentaire.trim() || null,
      visible_client: visibleClient === true,
      client_uuid: clientUuid()
    }).select('id').single();
    if (error) {
      // On conserve le fichier privé pour éviter une suppression non autorisée ;
      // l'orphelin est identifiable par son chemin et pourra être nettoyé par la direction.
      throw Object.assign(new Error('La photo a été téléversée mais son enregistrement a échoué : ' + error.message), { cause: error, orphanedStoragePath: path });
    }
    return data;
  }

  async function createReserve({ siteId, zoneId, description, assigneeId, echeance, visibleClient, photoDataUrl }) {
    const { data, error } = await client.from('reserves').insert({
      site_id: requireSite(siteId), zone_id: zoneId || null,
      description: description.trim(), assignee_id: assigneeId || null,
      echeance: echeance || null, visible_client: visibleClient === true,
      client_uuid: clientUuid()
    }).select('id').single();
    if (error) throw error;
    if (photoDataUrl) {
      try {
        const photo = await uploadPhoto({
          siteId, zoneId, dataUrl: photoDataUrl,
          commentaire: 'Photo de réserve : ' + description,
          visibleClient: false
        });
        const update = await client.from('reserves').update({ photo_id: photo.id }).eq('id', data.id);
        if (update.error) throw update.error;
      } catch (photoError) {
        throw Object.assign(new Error('Réserve créée, mais la photo associée n’a pas pu être enregistrée : ' + photoError.message), {
          cause: photoError, partialSuccess: true, reserveId: data.id
        });
      }
    }
    return data;
  }

  async function setReserveStatus({ id, statut, expectedVersion }) {
    let query = client.from('reserves').update({ statut }).eq('id', id);
    if (expectedVersion != null) query = query.eq('version', expectedVersion);
    const { data, error } = await query.select('id');
    if (error) throw error;
    if (!data?.length) throw new Error('Cette réserve a été modifiée entre-temps. Actualisez les données avant de réessayer.');
  }

  async function setVisibility({ table, id, visible }) {
    if (!['photos', 'reserves', 'daily_reports'].includes(table)) throw new Error('Type de publication invalide.');
    const column = 'visible_client';
    const { data, error } = await client.from(table).update({ [column]: visible === true }).eq('id', id).select('id');
    if (error) throw error;
    if (!data?.length) throw new Error('Modification refusée ou élément introuvable.');
  }


  const DOCUMENT_MIME_BY_EXTENSION = {
    pdf: 'application/pdf', doc: 'application/msword',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    xls: 'application/vnd.ms-excel',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    xlsm: 'application/vnd.ms-excel.sheet.macroEnabled.12',
    ppt: 'application/vnd.ms-powerpoint',
    pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp',
    dwg: 'application/octet-stream', dxf: 'application/octet-stream'
  };

  async function uploadDocument({ siteId, zoneId, title, category, description = '', visibleClient = false, file, documentId = null }) {
    requireSite(siteId);
    if (!(file instanceof Blob) || !file.size) throw new Error('Sélectionnez un fichier valide.');
    if (file.size > 50 * 1024 * 1024) throw new Error('Le fichier dépasse la limite de 50 Mo.');
    const extension = String(file.name || '').split('.').pop().toLowerCase();
    const expectedMime = DOCUMENT_MIME_BY_EXTENSION[extension];
    if (!expectedMime) throw new Error('Format non pris en charge. Utilisez PDF, Word, Excel, PowerPoint, image, DWG ou DXF.');
    const mimeType = expectedMime;
    const safeTitle = String(title || '').trim();
    if (safeTitle.length < 2 || safeTitle.length > 180) throw new Error('Le titre doit contenir entre 2 et 180 caractères.');
    const categories = ['plan_architecture','plan_technique','devis','contrat','cahier_charges','rapport_technique','facture','autre'];
    if (!categories.includes(category)) throw new Error('Choisissez une catégorie valide.');

    let groupId = documentId;
    let version = 1;
    if (groupId) {
      const previous = unwrap(await client.from('documents').select('version_number')
        .eq('document_id', groupId).eq('site_id', siteId).eq('archived', false)
        .order('version_number', { ascending: false }).limit(1), 'Lecture de l’historique documentaire');
      if (!previous.length) throw new Error('Document d’origine introuvable ou inaccessible.');
      version = Number(previous[0].version_number) + 1;
    } else {
      groupId = clientUuid();
    }

    const objectId = clientUuid();
    const safeExtension = extension.replace(/[^a-z0-9]/g, '');
    const path = siteId + '/' + groupId + '/v' + version + '-' + objectId + '.' + safeExtension;
    const { error: uploadError } = await client.storage.from('documents').upload(path, file, {
      contentType: mimeType, upsert: false
    });
    if (uploadError) throw uploadError;

    const { data, error } = await client.from('documents').insert({
      document_id: groupId, site_id: siteId, zone_id: zoneId || null,
      title: safeTitle, category, description: String(description || '').trim() || null,
      file_name: file.name, storage_path: path, mime_type: mimeType,
      size_bytes: file.size, version_number: version, visible_client: visibleClient === true
    }).select('id').single();
    if (error) {
      throw Object.assign(new Error('Fichier téléversé mais fiche documentaire non enregistrée : ' + error.message), {
        cause: error, orphanedStoragePath: path
      });
    }
    return data;
  }

  async function setDocumentVisibility({ documentId, visible }) {
    const { data, error } = await client.from('documents').update({ visible_client: visible === true })
      .eq('document_id', documentId).eq('archived', false).select('id');
    if (error) throw error;
    if (!data?.length) throw new Error('Publication refusée ou document introuvable.');
  }

  async function archiveDocument({ documentId }) {
    const { data, error } = await client.from('documents').update({ archived: true })
      .eq('document_id', documentId).eq('archived', false).select('id');
    if (error) throw error;
    if (!data?.length) throw new Error('Archivage refusé ou document introuvable.');
  }

  async function createDailyReport({ siteId, date, meteo, effectif, travaux, incidents, visibleClient }) {
    const { data, error } = await client.from('daily_reports').insert({
      site_id: requireSite(siteId), report_date: date,
      meteo: meteo || null, effectif: Number(effectif) || 0,
      travaux_realises: travaux.trim(), incidents: incidents.trim() || null,
      visible_client: visibleClient === true, client_uuid: clientUuid()
    }).select('id').single();
    if (error) throw error;
    return data;
  }

  async function checkIn({ siteId }) {
    const { data, error } = await client.from('time_entries').insert({
      site_id: requireSite(siteId), client_uuid: clientUuid()
    }).select('id').single();
    if (error) throw error;
    return data;
  }

  async function checkOut({ id }) {
    const { data, error } = await client.from('time_entries').update({ statut: 'cloture' })
      .eq('id', id).eq('statut', 'en_cours').select('id');
    if (error) throw error;
    if (!data?.length) throw new Error('Aucun pointage ouvert correspondant. Actualisez les données.');
  }

  return { client, getSession, signIn, signOut, loadWorkspace, refreshWorkspace, createSite, createZone, uploadPhoto, uploadDocument, setDocumentVisibility, archiveDocument, createReserve, setReserveStatus, setVisibility, createDailyReport, checkIn, checkOut };
}
