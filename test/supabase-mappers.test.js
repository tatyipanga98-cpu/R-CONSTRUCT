import test from 'node:test';
import assert from 'node:assert/strict';
import {
  mapDailyReport, mapPhoto, mapProfile, mapReserve, mapSite,
  mapSiteMembership, mapTimeEntry, mapZone
} from '../src/data/supabase-mappers.js';

test('profile mapping preserves server role and does not invent a single chantier', () => {
  assert.deepEqual(mapProfile({ id: 'u-1', nom: 'Rodrigue MVULA', role: 'admin', actif: true }), {
    id: 'u-1', name: 'Rodrigue MVULA', role: 'admin', email: '', chantierId: null, initials: 'RM', actif: true
  });
});

test('site status is translated to the legacy interface vocabulary', () => {
  assert.equal(mapSite({ id: 's1', nom: 'Site', statut: 'en_attente' }).statut, 'planifie');
  assert.equal(mapSite({ id: 's1', nom: 'Site', statut: 'en_cours' }).statut, 'en-cours');
  assert.equal(mapSite({ id: 's1', nom: 'Site', statut: 'termine' }).statut, 'termine');
});

test('photo mapping requires a separately generated signed URL and never exposes storage_path', () => {
  const mapped = mapPhoto({
    id: 'p1', site_id: 's1', storage_path: 's1/p1.jpg',
    visible_client: false, taken_at: '2026-12-10T08:00:00Z'
  }, { signedUrl: 'https://signed.example/photo', authorName: 'Jean' });
  assert.equal(mapped.imageUrl, 'https://signed.example/photo');
  assert.equal(mapped.auteur, 'Jean');
  assert.equal('storage_path' in mapped, false);
  assert.equal(mapPhoto({ id: 'p1', site_id: 's1', storage_path: 's1/p1.jpg' }).imageUrl, null);
});

test('reserve mapping preserves the in-progress status and optimistic version', () => {
  const mapped = mapReserve({
    id: 'r1', site_id: 's1', description: 'Reprise enduit',
    statut: 'en_cours', version: 4, visible_client: false
  }, { assigneeName: 'Paul' });
  assert.equal(mapped.statut, 'en_cours');
  assert.equal(mapped.version, 4);
  assert.equal(mapped.assigneeName, 'Paul');
});

test('report and pointage map database field names to interface names', () => {
  const report = mapDailyReport({
    id: 'd1', site_id: 's1', report_date: '2026-12-10',
    travaux_realises: 'Coffrage', effectif: 8, visible_client: false
  }, { authorName: 'Jean' });
  assert.equal(report.travaux, 'Coffrage');
  assert.equal(report.auteur, 'Jean');

  const entry = mapTimeEntry({
    id: 't1', site_id: 's1', user_id: 'u1',
    check_in_at: '2026-12-10T07:00:00Z', check_out_at: null,
    server_recorded_at: '2026-12-10T07:00:02Z', statut: 'en_cours'
  });
  assert.equal(entry.heureCheckIn, '2026-12-10T07:00:00Z');
  assert.equal(entry.heureCheckOut, null);
  assert.equal(entry.serverRecordedAt, '2026-12-10T07:00:02Z');
});

test('zone and membership map their foreign keys without assuming one site per user', () => {
  assert.deepEqual(mapZone({ id: 'z1', site_id: 's1', nom: 'RDC' }), {
    id: 'z1', chantierId: 's1', nom: 'RDC', archived: false
  });
  assert.deepEqual(mapSiteMembership({ site_id: 's1', user_id: 'u1', zone_id: null }), {
    chantierId: 's1', userId: 'u1', zoneId: null
  });
});

test('malformed database rows fail loudly instead of producing partial UI records', () => {
  assert.throws(() => mapProfile({ id: 'u1', role: 'admin' }), /incomplet/);
  assert.throws(() => mapSite({ id: 's1' }), /incomplet/);
  assert.throws(() => mapZone({ id: 'z1', nom: 'RDC' }), /incomplète/);
});

test('profile initials tolerate leading, trailing and repeated spaces', () => {
  const mapped = mapProfile({
    id: 'u-2', nom: '  Ana   KABONGO  ', role: 'sous_traitant', email: 'ana@example.test', actif: true
  });
  assert.equal(mapped.initials, 'AK');
  assert.equal(mapped.role, 'sous_traitant');
  assert.equal(mapped.email, 'ana@example.test');
});
