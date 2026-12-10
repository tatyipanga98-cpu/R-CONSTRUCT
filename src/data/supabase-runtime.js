import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.120.0';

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

export function createSupabaseRuntime(config) {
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
    const membershipRows = ['admin', 'client'].includes(profile.role)
      ? siteIds.map(site_id => ({ site_id, user_id: profile.id, zone_id: null }))
      : profile.role === 'conducteur'
        ? unwrap(await client.from('site_members')
            .select('site_id,user_id,zone_id'), 'Chargement des affectations')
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

    let photoRows, reserveRows, reportRows, timeRows;
    if (profile.role === 'client') {
      if (siteIds.length) {
        photoRows = unwrap(await client.from('portal_photos')
          .select('id,site_id,zone_id,storage_path,commentaire,taken_at')
          .in('site_id', siteIds), 'Chargement des photos publiées');
        reserveRows = unwrap(await client.from('portal_reserves')
          .select('id,site_id,zone_id,description,levee_at')
          .in('site_id', siteIds), 'Chargement des réserves publiées');
        reportRows = unwrap(await client.from('portal_reports')
          .select('id,site_id,zone_id,report_date,meteo,travaux_realises')
          .in('site_id', siteIds), 'Chargement des rapports publiés');
      } else {
        photoRows = [];
        reserveRows = [];
        reportRows = [];
      }
      timeRows = [];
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
    }

    const urlByPath = await signedUrls(photoRows);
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
        pointages
      }
    };
  }

  return { client, getSession, signIn, signOut, loadWorkspace };
}
