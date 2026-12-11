// R-CONSTRUCT : contrôleur de l'application (PWA, Supabase, saisie hors ligne).
// Règle d'or : l'interface masque ce que le rôle ne doit pas faire, mais la vraie protection
// est dans la base (RLS). Rien ici ne remplace ces règles.
import { CONFIG } from '../config.js';
import { createApi } from './api.js';
import { renderDocHtml, calcDevis, parseListe } from './documents.js';
import { createQueue } from './sync/queue.js';
import { createIdbStore } from './sync/stores.js';
import { createSyncEngine } from './sync/engine.js';
import { createSupabaseApi } from './sync/supabase-api.js';
import {
  $, $$, esc, uuid, localISODate, fmtDay, fmtTime, fmtDateTime, formatDuration, formatHMS, compressImage
} from './util.js';

const sb = globalThis.__RC_CLIENT__ ?? globalThis.supabase.createClient(CONFIG.url, CONFIG.key, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
});
const api = createApi(sb, CONFIG);

const ROLE_LABELS = {
  admin: 'Direction', conducteur: 'Conducteur de travaux', compagnon: 'Compagnon',
  client: 'Client', sous_traitant: 'Sous-traitant'
};
const SITE_STATUS = { en_cours: ['en-cours', 'En cours'], termine: ['termine', 'Terminé'], en_attente: ['planifie', 'En attente'] };
const RESERVE_STATUS = { ouverte: 'Ouverte', en_cours: 'En cours', levee: 'Levée' };
const METEO = { soleil: 'Ensoleillé', nuages: 'Nuageux', pluie: 'Pluie', orage: 'Orage' };
const TABLE_OF = { photos: 'photos', reserves: 'reserves', reports: 'daily_reports' };

const S = {
  profile: null, sites: [], siteId: null,
  data: { zones: [], photos: [], reserves: [], reports: [], entries: [], people: [], messages: [] },
  urls: new Map(), urlsAt: 0, blobUrls: new Map(),
  q: [], queue: null, engine: null, stopAuto: null,
  adminUsers: [], recoverySession: null, online: navigator.onLine !== false,
  pending: { photo: null, reservePhoto: null }, ticker: null, lastActive: Date.now()
};

const isClient = () => S.profile?.role === 'client';
const isAdmin = () => S.profile?.role === 'admin';
const isStaff = () => ['admin', 'conducteur'].includes(S.profile?.role);
const site = () => S.sites.find(s => s.id === S.siteId) ?? null;
const zoneName = id => S.data.zones.find(z => z.id === id)?.nom ?? 'Sans zone';
const personName = id => S.data.people.find(p => p.id === id)?.nom ?? (id === S.profile?.id ? S.profile.nom : '');
const initials = n => (n || '?').split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join('');

/* ---------- Utilitaires d'interface ---------- */
let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 3200);
}
const humanError = e => {
  const m = String(e?.message ?? e ?? '');
  if (/failed to fetch|network|load failed/i.test(m)) return 'Pas de connexion internet.';
  if (/row-level security|permission|insufficient/i.test(m)) return 'Action non autorisée pour votre profil.';
  return m || 'Une erreur est survenue.';
};
const showError = (id, msg) => { const el = $('#' + id); el.textContent = msg; el.hidden = !msg; };

function showScreen(id) {
  $$('.screen').forEach(s => s.classList.toggle('active', s.id === id));
  $$('.nav-item').forEach(n => n.classList.toggle('active', n.dataset.target === id));
  window.scrollTo(0, 0);
  if (id === 'screen-equipe') loadAdmin();
  if (id === 'screen-documents') loadDocuments();
}
function setNav(visible) { $('#bottom-nav').hidden = !visible; document.body.classList.toggle('has-nav', visible); }
function openSheet(id) { $('#' + id).hidden = false; document.body.style.overflow = 'hidden'; }
function closeSheet(id) {
  $('#' + id).hidden = true;
  if (id === 'sheet-photo') S.pending.photo = null;
  if (id === 'sheet-reserve') S.pending.reservePhoto = null;
  if ($$('.sheet-backdrop').every(s => s.hidden)) document.body.style.overflow = '';
}
function busy(btn, on) { if (btn) { btn.disabled = on; } }

/* ---------- Cache local (lecture hors ligne) ---------- */
const cacheKey = (k) => `rc_${k}_${S.profile?.id}`;
const cacheGet = k => { try { return JSON.parse(localStorage.getItem(cacheKey(k)) || 'null'); } catch { return null; } };
const cacheSet = (k, v) => { try { localStorage.setItem(cacheKey(k), JSON.stringify(v)); } catch { /* stockage plein : sans conséquence */ } };
function purgeCaches() {
  try { Object.keys(localStorage).filter(k => k.startsWith('rc_')).forEach(k => localStorage.removeItem(k)); } catch { /* ignoré */ }
}

/* ---------- Connexion ---------- */
async function showLogin() {
  setNav(false);
  S.recoverySession = null;
  $('#form-login').hidden = false;
  $('#form-password-reset').hidden = true;
  $('#login-links').hidden = false;
  $('#form-login').reset();
  $('#form-password-reset').reset();
  showError('login-error', '');
  showError('reset-error', '');
  showScreen('screen-login');
  const need = await api.needsBootstrap();
  $('#btn-first-start').hidden = need !== true;
}

function showPasswordUpdate(session) {
  S.recoverySession = session ?? null;
  setNav(false);
  $('#form-login').hidden = true;
  $('#login-links').hidden = true;
  $('#form-password-reset').hidden = false;
  showError('reset-error', '');
  showScreen('screen-login');
}

async function onLogin(e) {
  e.preventDefault();
  const email = $('#login-email').value.trim().toLowerCase();
  const password = $('#login-password').value;
  const btn = $('#login-submit');
  showError('login-error', ''); busy(btn, true);
  try {
    const session = await api.signIn(email, password);
    await enter(session.user.id);
  } catch (err) { showError('login-error', humanError(err)); }
  finally { busy(btn, false); }
}

async function onForgotPassword() {
  const email = $('#login-email').value.trim().toLowerCase();
  if (!email) return showError('login-error', 'Saisissez d\'abord votre adresse e-mail.');
  showError('login-error', '');
  try {
    await api.sendPasswordReset(email);
    toast('Si ce compte existe, un lien de réinitialisation vient d\'être envoyé. Vérifiez aussi vos courriers indésirables.');
  } catch (err) { showError('login-error', humanError(err)); }
}

async function onPasswordUpdate(e) {
  e.preventDefault();
  const password = $('#reset-password').value;
  const confirmation = $('#reset-password-confirm').value;
  const btn = $('#reset-submit');
  showError('reset-error', '');
  if (password.length < 10) return showError('reset-error', 'Le mot de passe doit contenir au moins 10 caractères.');
  if (password !== confirmation) return showError('reset-error', 'Les deux mots de passe ne correspondent pas.');
  busy(btn, true);
  try {
    await api.updatePassword(password);
    const session = S.recoverySession ?? await api.getSession();
    if (!session?.user) throw new Error('Lien de réinitialisation invalide ou expiré. Demandez-en un nouveau.');
    S.recoverySession = null;
    await enter(session.user.id);
    toast('Mot de passe enregistré. Bienvenue sur R-CONSTRUCT.');
  } catch (err) { showError('reset-error', humanError(err)); }
  finally { busy(btn, false); }
}

async function onBootstrap(e) {
  e.preventDefault();
  const btn = $('#bs-submit');
  showError('bs-error', ''); busy(btn, true);
  try {
    const email = $('#bs-email').value.trim().toLowerCase();
    const res = await api.bootstrap(email, $('#bs-nom').value.trim(), $('#bs-code').value);
    const session = await api.verifyCode(res.email ?? email, res.code);
    $('#form-bootstrap').reset();
    await enter(session.user.id);
    toast('Compte de direction créé');
  } catch (err) { showError('bs-error', humanError(err)); }
  finally { busy(btn, false); }
}

async function enter(uid, resume = false) {
  let profile = null;
  try { profile = await api.getProfile(uid); }
  catch { S.profile = { id: uid }; profile = cacheGet('profile'); }
  if (!profile) { S.profile = null; return showNoAccess(); }
  if (!profile.actif) return showNoAccess('Votre accès a été désactivé. Contactez la direction.');
  S.profile = profile;
  cacheSet('profile', profile);
  const prev = Number(localStorage.getItem('rc_last_active')) || 0;
  if (resume && prev && Date.now() - prev > idleLimitMs()) { await logout(true); toast('Session fermée pour inactivité'); return; }

  S.queue = createQueue(createIdbStore({ name: `rconstruct-sync-${uid}` }));
  S.stopAuto?.();
  S.engine = createSyncEngine({
    queue: S.queue, api: createSupabaseApi(sb), isOnline: () => navigator.onLine !== false
  });
  S.engine.onChange(onSyncChange);
  S.stopAuto = S.engine.autoSync(window);

  try { S.sites = await api.listSites(); cacheSet('sites', S.sites); }
  catch { S.sites = cacheGet('sites') ?? []; }
  const saved = localStorage.getItem(`rc_site_${uid}`);
  S.siteId = S.sites.some(s => s.id === saved) ? saved : S.sites[0]?.id ?? null;

  $('#nav-equipe').hidden = !isAdmin();
  $('#btn-documents').hidden = !isStaff();
  $('#btn-zone-add').hidden = !isStaff();
  $('#fab-photo').hidden = isClient();
  $('#fab-reserve').hidden = !isStaff();
  $('#fab-rapport').hidden = isClient();
  touch();
  setNav(true);
  showScreen('screen-home');
  await refresh();
  S.engine.flush().then(s => { if (s.synced) refresh(); });
}

function showNoAccess(text) {
  setNav(false);
  $('#noaccess-text').textContent = text ?? 'Votre compte n\'est pas encore rattaché à un chantier ou n\'est pas activé. Contactez la direction.';
  showScreen('screen-noaccess');
}

async function logout(force = false) {
  if (!force && S.queue) {
    const n = (await S.queue.counts());
    if (n.pending + n.failed + n.conflict > 0 &&
        !confirm('Des éléments ne sont pas encore envoyés. Ils resteront sur cet appareil jusqu\'à votre prochaine connexion. Se déconnecter quand même ?')) return;
  }
  S.stopAuto?.(); S.stopAuto = null;
  clearInterval(S.ticker);
  await api.signOut();
  purgeCaches();
  S.blobUrls.forEach(u => URL.revokeObjectURL(u)); S.blobUrls.clear();
  S.profile = null; S.sites = []; S.siteId = null; S.queue = null; S.engine = null;
  S.urls.clear(); S.q = [];
  await showLogin();
}

/* ---------- Inactivité ---------- */
function touch() { S.lastActive = Date.now(); try { localStorage.setItem('rc_last_active', String(S.lastActive)); } catch { /* ignoré */ } }
function idleLimitMs() { return (isClient() ? 30 : 12 * 60) * 60_000; }
function checkIdle() {
  if (!S.profile) return;
  const last = Math.max(S.lastActive, Number(localStorage.getItem('rc_last_active')) || 0);
  if (Date.now() - last > idleLimitMs()) { logout(true).then(() => toast('Session fermée pour inactivité')); }
}

/* ---------- Données ---------- */
async function refresh() {
  if (!S.profile) return;
  if (!S.siteId) { S.data = { zones: [], photos: [], reserves: [], reports: [], entries: [], people: [], messages: [] }; return render(); }
  try {
    S.data = await api.siteData(S.siteId, S.profile);
    cacheSet(`data_${S.siteId}`, S.data);
    S.online = true;
    await loadUrls();
  } catch (err) {
    const cached = cacheGet(`data_${S.siteId}`);
    if (cached) S.data = cached;
    if (!/failed to fetch|network|load failed/i.test(String(err?.message))) toast(humanError(err));
  }
  await render();
}

async function loadUrls() {
  if (Date.now() - S.urlsAt > 50 * 60_000) { S.urls.clear(); S.urlsAt = Date.now(); }
  const paths = S.data.photos.map(p => p.storage_path).filter(p => p && !S.urls.has(p));
  if (!paths.length) return;
  try { (await api.signedUrls(paths)).forEach(([p, u]) => S.urls.set(p, u)); } catch { /* photos indisponibles : tuiles sans image */ }
}

/* Vue = données du serveur + actions encore en file d'attente (affichées « en attente »). */
const stateOf = item => (item.status === 'pending' ? 'wait' : item.status);
function blobUrl(item) {
  if (!item.upload?.data) return null;
  if (!S.blobUrls.has(item.id)) S.blobUrls.set(item.id, URL.createObjectURL(item.upload.data));
  return S.blobUrls.get(item.id);
}
function view() {
  const live = arr => arr.filter(x => !x.archived);
  const d = { ...S.data, photos: live(S.data.photos), reserves: live(S.data.reserves), reports: live(S.data.reports) };
  const q = S.q.filter(i => i.row?.site_id === S.siteId || i.kind === 'update');
  const has = (list, id) => list.some(x => x.id === id);
  const ins = t => q.filter(i => i.kind === 'insert' && i.table === t);

  const photos = [...d.photos,
    ...ins('photos').filter(i => !has(d.photos, i.id)).map(i => ({
      ...i.row, id: i.id, taken_at: i.row.taken_at ?? new Date(i.createdAt).toISOString(), _state: stateOf(i), _local: blobUrl(i)
    }))];
  let reserves = d.reserves.map(r => {
    const up = S.q.find(i => i.kind === 'update' && i.table === 'reserves' && i.match?.id === r.id);
    return up ? { ...r, ...up.patch, _state: stateOf(up) } : r;
  });
  reserves = [...reserves, ...ins('reserves').filter(i => !has(d.reserves, i.id))
    .map(i => ({ ...i.row, id: i.id, statut: i.row.statut ?? 'ouverte', created_at: new Date(i.createdAt).toISOString(), _state: stateOf(i) }))];
  const reports = [...d.reports, ...ins('daily_reports').filter(i => !has(d.reports, i.id))
    .map(i => ({ ...i.row, id: i.id, _state: stateOf(i) }))];
  let entries = d.entries.map(e => {
    const up = S.q.find(i => i.kind === 'update' && i.table === 'time_entries' && i.match?.id === e.id);
    return up ? { ...e, ...up.patch, _state: stateOf(up) } : e;
  });
  entries = [...entries, ...ins('time_entries').filter(i => !has(d.entries, i.id))
    .map(i => ({ ...i.row, id: i.id, _state: stateOf(i) }))];
  const bySiteLate = (a, b) => String(b).localeCompare(String(a));
  photos.sort((a, b) => bySiteLate(a.taken_at, b.taken_at));
  entries.sort((a, b) => bySiteLate(a.check_in_at, b.check_in_at));
  return { photos, reserves, reports, entries };
}

/* ---------- Rendu ---------- */
async function render() {
  if (!S.profile) return;
  S.q = S.queue ? await S.queue.list() : [];
  const v = view();
  renderHome(v); renderReminder(v); renderPhotos(v); renderReserves(v); renderReports(v); renderProfile(v);
  const label = site()?.nom ?? '—';
  ['#photo-chantier', '#reserve-chantier', '#rapport-chantier'].forEach(s => { $(s).textContent = label; });
  renderSyncBar();
}

const wait = x => (x._state === 'wait' ? '<span class="pill pill-wait">En attente d\'envoi</span>'
  : x._state === 'failed' ? '<span class="pill pill-fail">Envoi refusé</span>'
  : x._state === 'conflict' ? '<span class="pill pill-fail">Conflit</span>' : '');

function renderHome(v) {
  $('#home-user-name').textContent = S.profile.nom ?? '—';
  $('#stat-chantiers').textContent = S.sites.length;
  if (isClient()) {
    $('#stat-label-2').textContent = 'Réserves levées';
    $('#stat-reserves').textContent = v.reserves.filter(r => r.statut === 'levee').length;
  } else {
    $('#stat-label-2').textContent = 'Réserves ouvertes';
    $('#stat-reserves').textContent = v.reserves.filter(r => r.statut !== 'levee').length;
  }
  $('#chantier-list').innerHTML = S.sites.length ? S.sites.map(c => {
    const [cls, lbl] = SITE_STATUS[c.statut] ?? ['planifie', c.statut];
    return `<button class="chantier-card ${c.id === S.siteId ? 'selected' : ''}" data-site="${esc(c.id)}">
      <h4>${esc(c.nom)}</h4><p class="addr">${esc(c.adresse || '')}</p>
      <span class="status ${cls}">${esc(lbl)}</span></button>`;
  }).join('') : `<div class="empty">${isAdmin()
      ? 'Aucun chantier. Ouvrez l\'onglet « Équipe » pour en créer un.'
      : 'Aucun chantier assigné pour le moment.'}</div>`;

  const msgs = S.data.messages ?? [];
  $('#questions-block').innerHTML = isStaff() && msgs.length
    ? '<h3 class="section-title">Questions des clients</h3>' + msgs.slice(0, 5).map(m =>
        `<div class="q-card">${esc(m.body)}<small>${esc(personName(m.author_id) || 'Client')} · ${esc(fmtDateTime(m.created_at))}</small></div>`).join('')
    : '';
}

function fillZones(select, withEmpty = true, selected = '') {
  const z = S.data.zones;
  select.innerHTML = (withEmpty ? `<option value="">${S.profile.role === 'sous_traitant' ? 'Choisir une zone' : 'Sans zone'}</option>` : '') +
    z.map(x => `<option value="${esc(x.id)}">${esc(x.nom)}</option>`).join('');
  select.value = z.some(x => x.id === selected) ? selected : '';
}

function renderPhotos(v) {
  const sel = $('#photo-zone-filter'), prev = sel.value;
  sel.innerHTML = '<option value="">Toutes les zones</option>' + S.data.zones.map(z => `<option value="${esc(z.id)}">${esc(z.nom)}</option>`).join('');
  sel.value = S.data.zones.some(z => z.id === prev) ? prev : '';
  const items = v.photos.filter(p => !sel.value || p.zone_id === sel.value);
  $('#photo-grid').innerHTML = items.length ? items.map(p => {
    const src = p._local || S.urls.get(p.storage_path);
    return `<button class="photo-tile ${src ? '' : 'noimg'}" data-photo="${esc(p.id)}">
      ${src ? `<img src="${esc(src)}" alt="${esc(p.commentaire || 'Photo de chantier')}" loading="lazy">` : ''}
      <span class="tile-label">${esc(zoneName(p.zone_id))}</span>
      ${p._state ? '<span class="tile-badge">En attente</span>' : (p.visible_client && !isClient() ? '<span class="tile-badge">Client</span>' : '')}
    </button>`;
  }).join('') : '<div class="empty" style="grid-column:1/-1">Aucune photo pour le moment.</div>';
}

function renderReserves(v) {
  const today = localISODate();
  S.resFilter = S.resFilter ?? 'ouvertes';
  const zsel = $('#reserve-zone-filter'), zPrev = zsel.value;
  zsel.innerHTML = '<option value="">Toutes les zones</option>' + S.data.zones.map(z => `<option value="${esc(z.id)}">${esc(z.nom)}</option>`).join('');
  zsel.value = S.data.zones.some(z => z.id === zPrev) ? zPrev : '';
  $('#reserve-filter').value = S.resFilter;
  const late = r => r.statut !== 'levee' && r.echeance && r.echeance < today;
  const keep = r => (!zsel.value || r.zone_id === zsel.value) &&
    (S.resFilter === 'ouvertes' ? r.statut !== 'levee' : S.resFilter === 'retard' ? late(r) : S.resFilter === 'levees' ? r.statut === 'levee' : true);
  const items = v.reserves.filter(keep).sort((a, b) =>
    (a.statut === 'levee' ? 1 : 0) - (b.statut === 'levee' ? 1 : 0) ||
    String(a.echeance || '9999').localeCompare(String(b.echeance || '9999')));
  $('#reserve-list').innerHTML = items.length ? items.map(r => {
    const open = r.statut !== 'levee';
    const ph = r.photo_id ? v.photos.find(p => p.id === r.photo_id) : null;
    const src = ph && (ph._local || S.urls.get(ph.storage_path));
    const canClose = open && !isClient() && !r._state && (isStaff() || r.assignee_id === S.profile.id);
    const staffOk = isStaff() && !r._state;
    return `<article class="item-card ${open ? '' : 'is-done'} ${r._state ? 'is-pending' : ''}">
      ${src ? `<img class="item-thumb" src="${esc(src)}" alt="Photo de la réserve">` : ''}
      <div class="item-body">
        <div class="item-head">
          <span class="pill ${open ? 'pill-open' : 'pill-done'}">${esc(RESERVE_STATUS[r.statut] ?? r.statut)}</span>
          ${late(r) ? '<span class="pill pill-late">En retard</span>' : ''}${wait(r)}
        </div>
        <h4>${esc(r.description)}</h4>
        <p class="addr">${esc(zoneName(r.zone_id))}${isClient() ? '' : ` · ${esc(personName(r.assignee_id) || 'Non assignée')}`}
          ${r.echeance ? ` · Échéance ${esc(fmtDay(r.echeance))}` : ''}</p>
        <div class="item-actions">
          ${canClose ? `<button class="btn-small btn-success" data-levee="${esc(r.id)}">Marquer comme levée</button>` : ''}
          ${staffOk ? `<button class="btn-small btn-ghost-sm" data-edit-reserve="${esc(r.id)}">Modifier</button>` : ''}
          ${staffOk ? `<button class="btn-small btn-ghost-sm" data-visible="reserves:${esc(r.id)}:${r.visible_client ? 0 : 1}">${r.visible_client ? 'Visible client' : 'Masquée client'}</button>` : ''}
          ${staffOk ? `<button class="btn-small btn-danger-sm" data-archive="reserves:${esc(r.id)}">Archiver</button>` : ''}
        </div>
      </div></article>`;
  }).join('') : '<div class="empty">Aucune réserve pour ce filtre.</div>';
}

function renderReports(v) {
  $('#rapport-list').innerHTML = v.reports.length ? v.reports.map(r => `
    <article class="item-card rapport-card ${r._state ? 'is-pending' : ''}">
      <div class="item-head">
        <span class="pill pill-date">${esc(fmtDay(r.report_date))}</span>
        ${r.meteo ? `<span class="pill pill-meteo">${esc(METEO[r.meteo] || r.meteo)}</span>` : ''}${wait(r)}
      </div>
      ${isClient() ? '' : `<p class="addr">Effectif : ${Number(r.effectif) || 0} personne(s)${personName(r.author_id) ? ` · Par ${esc(personName(r.author_id))}` : ''}</p>`}
      <h4>Travaux réalisés</h4><p class="prewrap">${esc(r.travaux_realises)}</p>
      ${r.incidents ? `<h4 class="warn">Incidents</h4><p class="prewrap">${esc(r.incidents)}</p>` : ''}
      ${isStaff() && !r._state ? `<div class="item-actions"><button class="btn-small btn-ghost-sm" data-visible="daily_reports:${esc(r.id)}:${r.visible_client ? 0 : 1}">${r.visible_client ? 'Visible client' : 'Masqué client'}</button>
        <button class="btn-small btn-danger-sm" data-archive="daily_reports:${esc(r.id)}">Archiver</button></div>` : ''}
    </article>`).join('') : '<div class="empty">Aucun rapport.</div>';
}

const openEntry = v => v.entries.find(e => !e.check_out_at && e.statut !== 'cloture');

function renderProfile(v) {
  $('#profil-card').innerHTML = `<span class="avatar avatar-lg">${esc(initials(S.profile.nom))}</span>
    <div><h3>${esc(S.profile.nom)}</h3>
    <p class="addr">${esc(ROLE_LABELS[S.profile.role])}${site() ? ' · ' + esc(site().nom) : ''}</p>
    <p class="addr">${esc(S.profile.email || '')}</p></div>`;
  const cb = $('#client-block'), block = $('#pointage-block');
  clearInterval(S.ticker);
  if (isClient()) {
    cb.hidden = false;
    cb.innerHTML = '<div class="info-box">Espace client en lecture seule : retrouvez les photos, réserves levées et rapports que l\'équipe a publiés.</div>' +
      '<button class="btn-big btn-orange" id="btn-ask" style="margin-top:12px">Poser une question à l\'équipe</button>';
    block.innerHTML = ''; $('#pointage-history').innerHTML = '';
    return;
  }
  cb.hidden = true;
  if (!site()) { block.innerHTML = '<div class="info-box">Aucun chantier sélectionné.</div>'; $('#pointage-history').innerHTML = ''; return; }
  const open = openEntry(v);
  if (open) {
    block.innerHTML = `<div class="clock-card on">
      <p class="clock-label">Pointage en cours depuis ${esc(fmtTime(open.check_in_at))}${open._state ? ' · en attente d\'envoi' : ''}</p>
      <p class="clock-time" id="elapsed">00:00:00</p>
      <button class="btn-big btn-white" id="btn-checkout">Check-out</button></div>`;
    const tick = () => { const el = $('#elapsed'); if (el) el.textContent = formatHMS(Date.now() - new Date(open.check_in_at)); };
    tick(); S.ticker = setInterval(tick, 1000);
  } else {
    block.innerHTML = `<div class="clock-card"><p class="clock-label">Vous n'êtes pas pointé</p>
      <button class="btn-big btn-orange" id="btn-checkin">Check-in</button></div>`;
  }
  const done = v.entries.filter(e => e.check_out_at);
  const total = done.reduce((s, e) => s + (new Date(e.check_out_at) - new Date(e.check_in_at)), 0);
  $('#pointage-history').innerHTML = done.length
    ? `<div class="section-title-inline">Historique · Total ${esc(formatDuration(total))}</div>` + done.map(e => `
      <div class="log-row"><span>${esc(fmtDay(e.check_in_at))}</span>
      <span>${esc(fmtTime(e.check_in_at))} → ${esc(fmtTime(e.check_out_at))}</span>
      <strong>${esc(formatDuration(new Date(e.check_out_at) - new Date(e.check_in_at)))}</strong></div>`).join('')
    : '<div class="empty">Aucun pointage terminé.</div>';
}

/* ---------- Synchronisation ---------- */
function onSyncChange(st) {
  renderSyncBar(st);
  if (st.authRequired) toast('Session expirée : reconnectez-vous pour envoyer vos saisies.');
}
async function renderSyncBar(st) {
  const bar = $('#sync-bar');
  if (!S.engine) { bar.hidden = true; return; }
  st = st ?? await S.engine.status();
  const offline = navigator.onLine === false;
  const todo = st.pending, bad = st.failed + st.conflict;
  bar.className = 'sync-bar';
  if (bad) { bar.classList.add('bad'); bar.textContent = `⚠ ${bad} élément(s) à vérifier. Touchez pour voir.`; bar.hidden = false; }
  else if (todo) { bar.textContent = `${st.syncing ? '⟳ Envoi en cours…' : `⏳ ${todo} élément(s) en attente d'envoi`}${offline ? ' · hors ligne' : ''}`; bar.hidden = false; }
  else if (offline) { bar.classList.add('off'); bar.textContent = 'Hors ligne : vos saisies seront envoyées au retour du réseau.'; bar.hidden = false; }
  else bar.hidden = true;
}

const describe = i => ({
  photos: 'Photo', reserves: i.kind === 'update' ? 'Réserve marquée comme levée' : `Réserve : ${i.row?.description ?? ''}`,
  daily_reports: `Rapport du ${i.row?.report_date ?? ''}`,
  time_entries: i.kind === 'update' ? 'Pointage : départ' : 'Pointage : arrivée'
}[i.table] ?? i.table);

async function openSyncSheet() {
  const list = await S.queue.list();
  $('#sync-list').innerHTML = list.length ? list.map(i => `<div class="sync-row">
      <strong>${esc(describe(i))}</strong><br>
      <span class="muted small">${i.status === 'pending' ? 'En attente d\'envoi' : i.status === 'conflict' ? 'Conflit : modifié ailleurs' : 'Refusé'}${i.lastError ? ' · ' + esc(i.lastError.message) : ''}</span>
      ${i.status !== 'pending' ? `<div class="row-actions">
        ${i.status === 'failed' ? `<button class="btn-small btn-ghost-sm" data-sync-retry="${esc(i.id)}">Réessayer</button>` : ''}
        <button class="btn-small btn-danger-sm" data-sync-discard="${esc(i.id)}">Abandonner</button></div>` : ''}
    </div>`).join('') : '<div class="empty">Tout est synchronisé.</div>';
  openSheet('sheet-sync');
}

async function enqueue(action) { await S.queue.enqueue(action); await render(); S.engine.flush().then(s => { if (s.synced) refresh(); }); }

/* ---------- Actions : photos, réserves, rapports, pointage ---------- */
function photoAction(blob, { zoneId, commentaire, visible }) {
  const id = uuid();
  return {
    id, kind: 'insert', table: 'photos',
    row: { id, site_id: S.siteId, zone_id: zoneId || null, author_id: S.profile.id, storage_path: `${S.siteId}/${id}.jpg`,
           commentaire: commentaire || null, visible_client: !!visible && isStaff(), taken_at: new Date().toISOString() },
    upload: { path: `${S.siteId}/${id}.jpg`, data: blob, contentType: 'image/jpeg' }
  };
}

async function pickImage(file) {
  try { return await compressImage(file); } catch { toast('Image illisible'); return null; }
}

async function onPhotoPicked(e) {
  const file = e.target.files[0]; e.target.value = '';
  if (!file) return;
  const blob = await pickImage(file); if (!blob) return;
  S.pending.photo = blob;
  $('#form-photo').reset();
  $('#photo-preview').src = URL.createObjectURL(blob);
  fillZones($('#photo-form-zone'), true, $('#photo-zone-filter').value);
  $('#photo-visible').closest('.toggle-row').hidden = !isStaff();
  openSheet('sheet-photo');
}

async function onPhotoSubmit(e) {
  e.preventDefault();
  const zoneId = $('#photo-form-zone').value;
  if (S.profile.role === 'sous_traitant' && !zoneId) return toast('Choisissez votre zone');
  if (!S.pending.photo) return;
  await enqueue(photoAction(S.pending.photo, { zoneId, commentaire: $('#photo-comment').value.trim(), visible: $('#photo-visible').checked }));
  closeSheet('sheet-photo');
  toast(navigator.onLine === false ? 'Photo enregistrée : envoi au retour du réseau' : 'Photo enregistrée');
}

function openReserveSheet(r = null) {
  S.editingReserve = r?.id ?? null;
  $('#sheet-reserve h3').textContent = r ? 'Modifier la réserve' : 'Nouvelle réserve';
  $('#form-reserve').reset(); S.pending.reservePhoto = null;
  const img = $('#reserve-preview'); img.hidden = true; img.removeAttribute('src');
  fillZones($('#reserve-zone'), true, r?.zone_id ?? '');
  $('#reserve-assignee').innerHTML = '<option value="">Non assignée</option>' +
    S.data.people.filter(p => p.role !== 'client').map(p => `<option value="${esc(p.id)}">${esc(p.nom)} (${esc(ROLE_LABELS[p.role])})</option>`).join('');
  $('#reserve-assignee').value = r?.assignee_id ?? '';
  $('#reserve-desc').value = r?.description ?? '';
  $('#reserve-date').value = r?.echeance ?? '';
  $('#reserve-visible').checked = !!r?.visible_client;
  openSheet('sheet-reserve');
}

async function onReserveSubmit(e) {
  e.preventDefault();
  const description = $('#reserve-desc').value.trim();
  if (!description) return toast('Décrivez la réserve');
  if (S.editingReserve) {
    const id = S.editingReserve; S.editingReserve = null;
    const patch = { description, zone_id: $('#reserve-zone').value || null, assignee_id: $('#reserve-assignee').value || null,
      echeance: $('#reserve-date').value || null, visible_client: $('#reserve-visible').checked };
    await online(async () => { await api.updateReserve(id, patch); closeSheet('sheet-reserve'); await refresh(); }, 'Réserve modifiée');
    return;
  }
  const id = uuid();
  let photoId = null;
  if (S.pending.reservePhoto) {
    const pa = photoAction(S.pending.reservePhoto, { zoneId: $('#reserve-zone').value, commentaire: `Réserve : ${description.slice(0, 80)}`, visible: false });
    await S.queue.enqueue(pa); photoId = pa.id;
  }
  await enqueue({
    id, kind: 'insert', table: 'reserves',
    row: { id, site_id: S.siteId, zone_id: $('#reserve-zone').value || null, description, photo_id: photoId,
           assignee_id: $('#reserve-assignee').value || null, echeance: $('#reserve-date').value || null,
           visible_client: $('#reserve-visible').checked, created_by: S.profile.id }
  });
  closeSheet('sheet-reserve');
  toast('Réserve enregistrée');
}

async function onLevee(id) {
  const r = S.data.reserves.find(x => x.id === id);
  if (!r) return;
  await enqueue({ id: uuid(), kind: 'update', table: 'reserves', match: { id }, patch: { statut: 'levee' }, expectedVersion: r.version });
  toast('Réserve marquée comme levée');
}

async function onReportSubmit(e) {
  e.preventDefault();
  const travaux = $('#rapport-travaux').value.trim();
  if (!travaux) return toast('Décrivez les travaux');
  const id = uuid();
  await enqueue({
    id, kind: 'insert', table: 'daily_reports',
    row: { id, site_id: S.siteId, report_date: localISODate(), author_id: S.profile.id, meteo: $('#rapport-meteo').value,
           effectif: Math.max(0, parseInt($('#rapport-effectif').value, 10) || 0), travaux_realises: travaux,
           incidents: $('#rapport-incidents').value.trim() || null, visible_client: isStaff() && $('#rapport-visible').checked }
  });
  closeSheet('sheet-rapport');
  toast('Rapport enregistré');
}

async function onCheckIn() {
  if (openEntry(view())) return;
  const id = uuid();
  await enqueue({ id, kind: 'insert', table: 'time_entries',
    row: { id, site_id: S.siteId, user_id: S.profile.id, check_in_at: new Date().toISOString(), statut: 'en_cours' } });
  toast('Pointage démarré');
}
async function onCheckOut() {
  const open = openEntry(view());
  if (!open) return;
  await enqueue({ id: uuid(), kind: 'update', table: 'time_entries', match: { id: open.id },
    patch: { statut: 'cloture', check_out_at: new Date().toISOString() } });
  toast('Pointage terminé');
}

/* ---------- Actions en ligne uniquement ---------- */
async function online(fn, okMsg) {
  if (navigator.onLine === false) return toast('Cette action nécessite une connexion internet.');
  try { await fn(); if (okMsg) toast(okMsg); } catch (err) { toast(humanError(err)); }
}

async function onToggleVisible(spec) {
  const [table, id, val] = spec.split(':');
  await online(async () => {
    const rows = await api.setVisible(table, id, val === '1');
    if (!rows?.length) throw new Error('Modification refusée.');
    await refresh();
  }, val === '1' ? 'Publié au client' : 'Retiré du portail');
}

function openLightbox(id) {
  const p = view().photos.find(x => x.id === id);
  if (!p) return;
  const src = p._local || S.urls.get(p.storage_path);
  $('#lb-img').src = src || ''; $('#lb-img').hidden = !src;
  $('#lb-meta').innerHTML = `<strong>${esc(zoneName(p.zone_id))}</strong><br>${esc(p.commentaire || 'Sans commentaire')}<br>
    <small>${esc(personName(p.author_id) || '')}${personName(p.author_id) ? ' · ' : ''}${esc(fmtDateTime(p.taken_at))}${p._state ? ' · en attente d\'envoi' : ''}</small>`;
  const btn = $('#lb-toggle');
  btn.hidden = !isStaff() || !!p._state;
  btn.dataset.spec = `photos:${p.id}:${p.visible_client ? 0 : 1}`;
  btn.textContent = p.visible_client ? 'Retirer du portail' : 'Publier au client';
  const lbA = $('#lb-archive'); lbA.hidden = !isStaff() || !!p._state; lbA.dataset.id = p.id;
  openSheet('sheet-lightbox');
}

/* ---------- Administration (direction) ---------- */
async function loadAdmin() {
  if (!isAdmin()) return;
  try {
    const [users, members] = await Promise.all([api.listUsers(), api.listMemberships()]);
    S.adminUsers = users; S.memberships = members;
  } catch (err) { toast(humanError(err)); }
  const mine = S.profile.id;
  $('#site-admin-list').innerHTML = S.sites.length ? S.sites.map(c => `
    <article class="item-card"><div class="item-body">
      <div class="item-head"><span class="pill pill-info">${esc(SITE_STATUS[c.statut]?.[1] ?? c.statut)}</span></div>
      <h4>${esc(c.nom)}</h4>
      <p class="addr">${esc(c.adresse || 'Adresse non renseignée')}</p>
      <div class="user-row-actions">
        <button class="btn-small btn-ghost-sm" data-edit-site="${esc(c.id)}">Modifier</button>
        <button class="btn-small btn-danger-sm" data-archive="sites:${esc(c.id)}">Archiver</button>
      </div></div></article>`).join('') : '<div class="empty">Aucun chantier.</div>';
  $('#user-admin-list').innerHTML = S.adminUsers.length ? S.adminUsers.map(u => {
    const chips = (S.memberships ?? []).filter(m => m.user_id === u.id).map(m =>
      `<span class="pill pill-info member-chip">${esc(m.sites?.nom ?? 'Chantier')}${u.id !== mine ? ` <button class="chip-x" data-unassign="${esc(m.site_id)}:${esc(u.id)}" aria-label="Retirer du chantier">✕</button>` : ''}</span>`).join(' ');
    return `<article class="item-card"><div class="item-body">
      <div class="item-head"><span class="pill pill-info">${esc(ROLE_LABELS[u.role])}</span>
        ${u.actif ? '' : '<span class="pill pill-fail">Désactivé</span>'}</div>
      <h4>${esc(u.nom)}</h4>
      <p class="addr">${esc(u.email || '')}${u.telephone ? ' · ' + esc(u.telephone) : ''}</p>
      <p class="member-line">${chips || '<span class="addr">Aucun chantier</span>'}</p>
      <div class="user-row-actions">
        <button class="btn-small btn-ghost-sm" data-edit-user="${esc(u.id)}">Modifier</button>
        <button class="btn-small btn-ghost-sm" data-newcode="${esc(u.id)}">Nouveau code</button>
        ${u.role !== 'admin' ? `<button class="btn-small btn-ghost-sm" data-assign="${esc(u.id)}">Affecter</button>` : ''}
        ${u.id !== mine ? `<button class="btn-small ${u.actif ? 'btn-danger-sm' : 'btn-success'}" data-active="${esc(u.id)}:${u.actif ? 0 : 1}">${u.actif ? 'Désactiver' : 'Réactiver'}</button>` : ''}
      </div></div></article>`;
  }).join('') : '<div class="empty">Aucune personne.</div>';
}

function showCode(user, code) {
  $('#code-who').textContent = `Pour ${user.nom} (${user.email})`;
  $('#code-value').textContent = code;
  const msg = `Bonjour ${user.nom.split(' ')[0]}, voici votre accès R-CONSTRUCT.\nAdresse : ${location.origin}\nE-mail : ${user.email}\nCode (valable 1 heure, usage unique) : ${code}`;
  const digits = String(user.telephone || '').replace(/\D/g, '');
  $('#code-wa').href = `https://wa.me/${digits}?text=${encodeURIComponent(msg)}`;
  openSheet('sheet-code');
}

async function fillUserZones() {
  const role = $('#user-role').value, siteId = $('#user-site').value;
  $('#user-zone-field').hidden = role !== 'sous_traitant' || !siteId;
  if (role !== 'sous_traitant' || !siteId) return;
  try {
    const zones = await api.listZones(siteId);
    $('#user-zone').innerHTML = '<option value="">Choisir un lot</option>' + zones.map(z => `<option value="${esc(z.id)}">${esc(z.nom)}</option>`).join('');
  } catch (err) { toast(humanError(err)); }
}

async function onUserSubmit(e) {
  e.preventDefault();
  showError('user-error', '');
  const role = $('#user-role').value, siteId = $('#user-site').value;
  if (role !== 'admin' && !siteId) return showError('user-error', 'Créez d\'abord un chantier, puis choisissez-le.');
  if (role === 'sous_traitant' && !$('#user-zone').value) return showError('user-error', 'Choisissez le lot du sous-traitant (créez la zone au préalable).');
  const btn = e.submitter; busy(btn, true);
  try {
    const payload = { email: $('#user-email').value.trim().toLowerCase(), nom: $('#user-nom').value.trim(), role,
      telephone: $('#user-tel').value.trim(), site_ids: siteId && role !== 'admin' ? [siteId] : [],
      zone_id: role === 'sous_traitant' ? $('#user-zone').value : null };
    await api.createUser(payload);
    closeSheet('sheet-user');
    await loadAdmin();
    try {
      await api.sendPasswordReset(payload.email);
      toast('Compte créé. Un lien pour définir son mot de passe a été envoyé par e-mail.');
    } catch {
      toast('Compte créé. La personne devra utiliser « Mot de passe oublié ? » pour définir son mot de passe.');
    }
  } catch (err) { showError('user-error', humanError(err)); }
  finally { busy(btn, false); }
}

/* ---------- Archivage, édition, rappels, export ---------- */
async function onArchive(spec) {
  const [table, id] = spec.split(':');
  const label = { sites: 'ce chantier', reserves: 'cette réserve', photos: 'cette photo', daily_reports: 'ce rapport' }[table] ?? 'cet élément';
  if (!confirm(`Archiver ${label} ? Il disparaîtra de l'application et du portail client. Rien n'est supprimé définitivement.`)) return;
  await online(async () => {
    await api.setArchived(table, id, true);
    if (table === 'sites') {
      S.sites = await api.listSites(); cacheSet('sites', S.sites);
      if (S.siteId === id) S.siteId = S.sites[0]?.id ?? null;
    }
    await refresh();
    if (table === 'sites') await loadAdmin();
  }, 'Élément archivé');
}

function openEditUser(id) {
  const u = S.adminUsers.find(x => x.id === id); if (!u) return;
  $('#form-edit-user').dataset.id = id;
  $('#edit-user-nom').value = u.nom ?? '';
  $('#edit-user-tel').value = u.telephone ?? '';
  $('#edit-user-role').value = u.role;
  $('#edit-user-role').disabled = u.id === S.profile.id;
  showError('edit-user-error', '');
  openSheet('sheet-edit-user');
}

async function onEditUserSubmit(e) {
  e.preventDefault();
  const id = e.target.dataset.id;
  const u = S.adminUsers.find(x => x.id === id);
  const role = $('#edit-user-role').value;
  const nom = $('#edit-user-nom').value.trim();
  showError('edit-user-error', '');
  if (!nom) return showError('edit-user-error', 'Le nom est requis.');
  if (role === 'sous_traitant' && u?.role !== 'sous_traitant')
    return showError('edit-user-error', 'Pour passer en sous-traitant, utilisez « Affecter » : il faut un chantier et un lot.');
  const patch = { nom, telephone: $('#edit-user-tel').value.trim() || null, role };
  await online(async () => { await api.updateProfile(id, patch); closeSheet('sheet-edit-user'); await loadAdmin(); }, 'Personne modifiée');
}

function openEditSite(id) {
  const c = S.sites.find(x => x.id === id); if (!c) return;
  $('#form-edit-site').dataset.id = id;
  $('#edit-site-nom').value = c.nom ?? '';
  $('#edit-site-adresse').value = c.adresse ?? '';
  $('#edit-site-statut').value = c.statut;
  showError('edit-site-error', '');
  openSheet('sheet-edit-site');
}

async function onEditSiteSubmit(e) {
  e.preventDefault();
  const id = e.target.dataset.id;
  const nom = $('#edit-site-nom').value.trim();
  if (!nom) return showError('edit-site-error', 'Le nom est requis.');
  const patch = { nom, adresse: $('#edit-site-adresse').value.trim() || null, statut: $('#edit-site-statut').value };
  await online(async () => {
    await api.updateSite(id, patch);
    S.sites = await api.listSites(); cacheSet('sites', S.sites);
    closeSheet('sheet-edit-site'); await refresh(); await loadAdmin();
  }, 'Chantier modifié');
}

async function onUnassign(spec) {
  const [siteId, userId] = spec.split(':');
  if (!confirm('Retirer cette personne de ce chantier ?')) return;
  await online(async () => { await api.unassign(siteId, userId); await loadAdmin(); }, 'Affectation retirée');
}

async function onExportData() {
  await online(async () => {
    const data = await api.exportMyData(S.profile.id);
    const blob = new Blob([JSON.stringify({ exporte_le: new Date().toISOString(), ...data }, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `r-construct-mes-donnees-${localISODate()}.json`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  }, 'Fichier téléchargé');
}

function renderReminder(v) {
  const el = $('#reminder-block'); if (!el) return;
  const today = localISODate();
  const late = isStaff() ? v.reserves.filter(r => r.statut !== 'levee' && r.echeance && r.echeance < today) : [];
  el.innerHTML = late.length
    ? `<div class="reminder-card" role="status"><strong>${late.length} réserve(s) en retard</strong>
       <span>Échéance dépassée sur ${esc(site()?.nom ?? 'ce chantier')}.</span>
       <button class="btn-small btn-ghost-sm" data-reserve-late>Voir</button></div>`
    : '';
}

/* ---------- Événements ---------- */
function bind() {
  $('#form-login').addEventListener('submit', onLogin);
  $('#btn-forgot-password').addEventListener('click', onForgotPassword);
  $('#form-password-reset').addEventListener('submit', onPasswordUpdate);
  api.onPasswordRecovery(session => showPasswordUpdate(session));
  $('#btn-first-start').addEventListener('click', () => showScreen('screen-bootstrap'));
  $('#bs-back').addEventListener('click', () => showScreen('screen-login'));
  $('#form-bootstrap').addEventListener('submit', onBootstrap);
  $('#noaccess-logout').addEventListener('click', () => logout(true));
  $('#btn-logout').addEventListener('click', () => logout());
  $('#bottom-nav').addEventListener('click', e => { const b = e.target.closest('.nav-item'); if (b) showScreen(b.dataset.target); });

  $('#chantier-list').addEventListener('click', async e => {
    const c = e.target.closest('[data-site]'); if (!c) return;
    S.siteId = c.dataset.site;
    localStorage.setItem(`rc_site_${S.profile.id}`, S.siteId);
    await refresh();
    toast(`Chantier : ${site()?.nom ?? ''}`);
  });

  document.addEventListener('click', e => {
    const closer = e.target.closest('[data-close]');
    if (closer) closeSheet(closer.dataset.close);
    if (e.target.classList.contains('sheet-backdrop')) closeSheet(e.target.id);
  });

  // Photos
  $('#fab-photo').addEventListener('click', () => { if (!S.siteId) return toast('Aucun chantier sélectionné'); $('#photo-input').click(); });
  $('#photo-input').addEventListener('change', onPhotoPicked);
  $('#form-photo').addEventListener('submit', onPhotoSubmit);
  $('#photo-grid').addEventListener('click', e => { const t = e.target.closest('[data-photo]'); if (t) openLightbox(t.dataset.photo); });
  $('#photo-zone-filter').addEventListener('change', () => render());
  $('#lb-toggle').addEventListener('click', async e => { closeSheet('sheet-lightbox'); await onToggleVisible(e.currentTarget.dataset.spec); });

  // Zones
  $('#btn-zone-add').addEventListener('click', () => { $('#form-zone').reset(); openSheet('sheet-zone'); $('#zone-name').focus(); });
  $('#form-zone').addEventListener('submit', async e => {
    e.preventDefault();
    const nom = $('#zone-name').value.trim(); if (!nom) return;
    await online(async () => { await api.createZone(S.siteId, nom); closeSheet('sheet-zone'); await refresh(); }, 'Zone ajoutée');
  });

  // Réserves
  $('#fab-reserve').addEventListener('click', () => { if (!S.siteId) return toast('Aucun chantier sélectionné'); openReserveSheet(); });
  $('#reserve-photo').addEventListener('change', async e => {
    const file = e.target.files[0]; e.target.value = ''; if (!file) return;
    const blob = await pickImage(file); if (!blob) return;
    S.pending.reservePhoto = blob;
    const img = $('#reserve-preview'); img.src = URL.createObjectURL(blob); img.hidden = false;
  });
  $('#form-reserve').addEventListener('submit', onReserveSubmit);
  $('#reserve-list').addEventListener('click', e => {
    const l = e.target.closest('[data-levee]'); if (l) return onLevee(l.dataset.levee);
    const v = e.target.closest('[data-visible]'); if (v) onToggleVisible(v.dataset.visible);
  });

  // Rapports
  $('#fab-rapport').addEventListener('click', () => {
    if (!S.siteId) return toast('Aucun chantier sélectionné');
    $('#form-rapport').reset();
    $('#rapport-date').value = fmtDay(new Date().toISOString());
    $('#rapport-visible').closest('.toggle-row').hidden = !isStaff();
    openSheet('sheet-rapport');
  });
  $('#form-rapport').addEventListener('submit', onReportSubmit);
  $('#rapport-list').addEventListener('click', e => { const v = e.target.closest('[data-visible]'); if (v) onToggleVisible(v.dataset.visible); });

  // Profil, pointage, questions client
  $('#pointage-block').addEventListener('click', e => {
    if (e.target.closest('#btn-checkin')) onCheckIn();
    if (e.target.closest('#btn-checkout')) onCheckOut();
  });
  $('#client-block').addEventListener('click', e => { if (e.target.closest('#btn-ask')) { $('#form-message').reset(); openSheet('sheet-message'); } });
  $('#form-message').addEventListener('submit', async e => {
    e.preventDefault();
    const body = $('#message-body').value.trim(); if (!body) return;
    await online(async () => { await api.sendMessage(S.siteId, body); closeSheet('sheet-message'); }, 'Message envoyé à l\'équipe');
  });

  // Changer son mot de passe (utilisateur connecté)
  $('#form-change-pwd').addEventListener('submit', async e => {
    e.preventDefault();
    const pwd = $('#pwd-new').value, conf = $('#pwd-confirm').value;
    showError('pwd-error', '');
    if (pwd.length < 10) return showError('pwd-error', 'Le mot de passe doit contenir au moins 10 caractères.');
    if (pwd !== conf) return showError('pwd-error', 'Les deux mots de passe ne correspondent pas.');
    const btn = $('#pwd-submit'); busy(btn, true);
    try {
      await api.updatePassword(pwd);
      $('#form-change-pwd').reset();
      toast('Mot de passe mis à jour');
    } catch (err) { showError('pwd-error', humanError(err)); }
    finally { busy(btn, false); }
  });

  // Actions délégées : archivage, édition, retrait, impression, export, rappel
  document.addEventListener('click', e => {
    const t = e.target;
    const ar = t.closest('[data-archive]'); if (ar) return onArchive(ar.dataset.archive);
    const er = t.closest('[data-edit-reserve]'); if (er) return openReserveSheet(view().reserves.find(x => x.id === er.dataset.editReserve));
    const eu = t.closest('[data-edit-user]'); if (eu) return openEditUser(eu.dataset.editUser);
    const es = t.closest('[data-edit-site]'); if (es) return openEditSite(es.dataset.editSite);
    const un = t.closest('[data-unassign]'); if (un) return onUnassign(un.dataset.unassign);
    const rl = t.closest('[data-reserve-late]');
    if (rl) { S.resFilter = 'retard'; showScreen($('#reserve-list').closest('.screen').id); return render(); }
    if (t.closest('[data-print]')) return window.print();
    if (t.closest('#btn-export-data')) return onExportData();
    const g = t.closest('[data-go]'); if (g) return showScreen(g.dataset.go);
    const rp = t.closest('[data-reprint]'); if (rp) return reprintDocument(rp.dataset.reprint);
  });
  $('#reserve-filter').addEventListener('change', e => { S.resFilter = e.target.value; render(); });
  $('#reserve-zone-filter').addEventListener('change', () => render());
  $('#form-edit-user').addEventListener('submit', onEditUserSubmit);
  $('#btn-documents').addEventListener('click', () => showScreen('screen-documents'));
  $('#btn-new-devis').addEventListener('click', () => openDocSheet('devis'));
  $('#btn-new-courrier').addEventListener('click', () => openDocSheet('courrier'));
  $('#form-document').addEventListener('submit', onDocSubmit);
  $('#btn-parse-liste').addEventListener('click', onParseListe);
  $('#btn-extract-ia').addEventListener('click', onExtractIA);
  $('#form-edit-site').addEventListener('submit', onEditSiteSubmit);
  const lbA = document.createElement('button');
  lbA.id = 'lb-archive'; lbA.type = 'button'; lbA.className = 'btn-ghost btn-block'; lbA.textContent = 'Archiver cette photo'; lbA.hidden = true;
  $('#lb-toggle').after(lbA);
  lbA.addEventListener('click', () => { closeSheet('sheet-lightbox'); onArchive('photos:' + lbA.dataset.id); });
  // Synchronisation
  $('#sync-bar').addEventListener('click', openSyncSheet);
  $('#sync-now').addEventListener('click', async () => { await S.engine.flush(); await refresh(); await openSyncSheet(); });
  $('#sync-list').addEventListener('click', async e => {
    const r = e.target.closest('[data-sync-retry]'), d = e.target.closest('[data-sync-discard]');
    if (r) { await S.engine.retry(r.dataset.syncRetry); await refresh(); await openSyncSheet(); }
    if (d && confirm('Abandonner cette saisie ? Elle ne sera jamais envoyée.')) { await S.engine.discard(d.dataset.syncDiscard); await render(); await openSyncSheet(); }
  });

  // Administration
  $('#btn-new-site').addEventListener('click', () => { $('#form-site').reset(); openSheet('sheet-site'); });
  $('#form-site').addEventListener('submit', async e => {
    e.preventDefault();
    await online(async () => {
      const rows = await api.createSite({ nom: $('#site-nom').value.trim(), adresse: $('#site-adresse').value.trim(), statut: $('#site-statut').value });
      S.sites = await api.listSites(); cacheSet('sites', S.sites);
      if (!S.siteId && rows?.[0]) S.siteId = rows[0].id;
      closeSheet('sheet-site'); await refresh();
    }, 'Chantier créé');
  });
  $('#btn-new-user').addEventListener('click', async () => {
    $('#form-user').reset(); showError('user-error', '');
    $('#user-site').innerHTML = '<option value="">(aucun)</option>' + S.sites.map(s => `<option value="${esc(s.id)}">${esc(s.nom)}</option>`).join('');
    if (S.siteId) $('#user-site').value = S.siteId;
    await fillUserZones();
    openSheet('sheet-user');
  });
  $('#user-role').addEventListener('change', fillUserZones);
  $('#user-site').addEventListener('change', fillUserZones);
  $('#form-user').addEventListener('submit', onUserSubmit);

  $('#user-admin-list').addEventListener('click', async e => {
    const nc = e.target.closest('[data-newcode]'), as = e.target.closest('[data-assign]'), ac = e.target.closest('[data-active]');
    if (nc) await online(async () => {
      const u = S.adminUsers.find(x => x.id === nc.dataset.newcode);
      if (!u?.email) throw new Error('Adresse e-mail introuvable.');
      await api.sendPasswordReset(u.email);
    }, 'Lien de réinitialisation envoyé par e-mail.');
    if (as) {
      S.assignUser = as.dataset.assign; showError('assign-error', '');
      $('#assign-site').innerHTML = S.sites.map(s => `<option value="${esc(s.id)}">${esc(s.nom)}</option>`).join('');
      await fillAssignZones(); openSheet('sheet-assign');
    }
    if (ac) {
      const [id, val] = ac.dataset.active.split(':');
      if (val === '0' && !confirm('Désactiver cet accès ? La personne ne pourra plus se connecter.')) return;
      await online(async () => { await api.setActive(id, val === '1'); await loadAdmin(); }, val === '1' ? 'Accès réactivé' : 'Accès désactivé');
    }
  });
  $('#assign-site').addEventListener('change', fillAssignZones);
  $('#form-assign').addEventListener('submit', async e => {
    e.preventDefault(); showError('assign-error', '');
    const u = S.adminUsers.find(x => x.id === S.assignUser);
    if (u?.role === 'sous_traitant' && !$('#assign-zone').value) return showError('assign-error', 'Choisissez le lot du sous-traitant.');
    try { await api.addMember($('#assign-site').value, S.assignUser, u?.role === 'sous_traitant' ? $('#assign-zone').value : null); closeSheet('sheet-assign'); toast('Affectation enregistrée'); }
    catch (err) { showError('assign-error', /duplicate|23505/i.test(String(err.message)) ? 'Déjà affecté à ce chantier.' : humanError(err)); }
  });

  // Réseau, activité, inactivité
  window.addEventListener('online', () => { S.online = true; renderSyncBar(); S.engine?.flush().then(s => { if (s.synced) refresh(); }); });
  window.addEventListener('offline', () => { S.online = false; renderSyncBar(); });
  let lastTouch = 0;
  ['pointerdown', 'keydown', 'touchstart'].forEach(ev => document.addEventListener(ev, () => {
    if (Date.now() - lastTouch > 5000) { lastTouch = Date.now(); if (S.profile) touch(); }
  }, { passive: true }));
  setInterval(checkIdle, 60_000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) checkIdle(); });
  api.onSignedOut(() => { if (S.profile) logout(true); });
}

async function fillAssignZones() {
  const u = S.adminUsers.find(x => x.id === S.assignUser);
  const st = u?.role === 'sous_traitant';
  $('#assign-zone-field').hidden = !st;
  if (!st) return;
  try {
    const zones = await api.listZones($('#assign-site').value);
    $('#assign-zone').innerHTML = '<option value="">Choisir un lot</option>' + zones.map(z => `<option value="${esc(z.id)}">${esc(z.nom)}</option>`).join('');
  } catch (err) { toast(humanError(err)); }
}

/* ---------- Démarrage ---------- */
async function boot() {
  bind();
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').catch(() => { /* l'application fonctionne sans */ });
  }
  let session = null;
  try { session = await api.getSession(); } catch { session = null; }
  if (session?.user && /(?:^|[&#?])type=recovery(?:&|$)/i.test(location.hash + location.search)) {
    showPasswordUpdate(session);
  } else if (session?.user) {
    try { await enter(session.user.id, true); } catch (err) { console.error(err); await showLogin(); }
  } else {
    await showLogin();
  }
}
boot();

/* ---------- Documents : devis et courriers sur le modèle R-CONSTRUCT ---------- */
let docType = 'devis';
let docRows = [];

// Une ligne par article, champs séparés par « | ». Retourne null si la ligne est incomplète.
const parseRows = (txt, n) => String(txt ?? '').split('\n').map(l => l.trim()).filter(Boolean).map(l => {
  const p = l.split('|').map(x => x.trim());
  if (p.length < n || !p[0]) throw new Error(`Ligne incomplète : « ${l} »`);
  return p;
});
const toNum = s => { const v = Number(String(s).replace(/\s/g, '').replace(',', '.')); if (!Number.isFinite(v) || v < 0) throw new Error(`Nombre invalide : « ${s} »`); return v; };

function openDocSheet(type) {
  if (!isStaff()) return;
  docType = type;
  $('#form-document').reset();
  $('#doc-date').value = localISODate();
  $('#doc-signataire').value = 'Ir. Rodrigue MVULA INOKA';
  const devis = type === 'devis';
  $('#doc-sheet-title').textContent = devis ? 'Nouveau devis' : 'Nouveau courrier';
  $('#doc-devis-only').hidden = !devis;
  $('#doc-liste-field').hidden = !devis;
  $('#doc-devis-mo').hidden = !devis;
  $('#doc-devis-pct').hidden = !devis;
  $('#doc-courrier-only').hidden = devis;
  showError('doc-error', '');
  openSheet('sheet-document');
}

// Transforme la liste collée en lignes du formulaire : l'utilisateur vérifie avant d'enregistrer.
function onParseListe() {
  const { lignes, erreurs } = parseListe($('#doc-liste').value);
  if (!lignes.length) return showError('doc-error', 'Aucune ligne reconnue. Format attendu : « Désignation : 140 pcs à 1 $ ».');
  $('#doc-lignes').value = lignes.map(l => [l.designation, l.unite, l.qte, l.pu].join(' | ')).join('\n');
  showError('doc-error', erreurs.length ? `Lignes non reconnues (à saisir à la main) : ${erreurs.join(' ; ')}` : '');
  toast(`${lignes.length} ligne(s) remplie(s). Vérifiez avant d'enregistrer.`);
}

// Analyse IA du texte collé : remplit les lignes, à vérifier avant enregistrement.
async function onExtractIA() {
  const texte = $('#doc-liste').value.trim();
  if (!texte) return showError('doc-error', 'Collez d’abord la liste à analyser.');
  if (!navigator.onLine) return showError('doc-error', 'Pas de connexion internet.');
  const btn = $('#btn-extract-ia'); btn.disabled = true; btn.textContent = 'Analyse en cours…';
  try {
    const r = await api.extractDevis(texte);
    if (!r.lignes.length) return showError('doc-error', 'Aucun article reconnu. Vérifiez le texte ou saisissez les lignes à la main.');
    $('#doc-lignes').value = r.lignes.map(l => [l.designation, l.unite, l.qte, l.pu].join(' | ')).join('\n');
    if (r.mo.length) $('#doc-mo').value = r.mo.map(l => [l.designation, l.qte, l.pu].join(' | ')).join('\n');
    const non = r.non_reconnu.length ? `À vérifier, non reconnu : ${r.non_reconnu.join(' ; ')}` : '';
    showError('doc-error', non);
    toast(`${r.lignes.length} ligne(s) extraite(s). Vérifiez avant d'enregistrer.`);
  } catch (err) {
    showError('doc-error', humanError(err));
  } finally { btn.disabled = false; btn.textContent = 'Analyser avec l’IA'; }
}

async function onDocSubmit(e) {
  e.preventDefault();
  // Fenêtre ouverte pendant le clic : sinon le navigateur la bloque après l'enregistrement.
  const w = window.open('', '_blank');
  const type = docType;
  if (!$('#doc-destinataire').value.trim()) { if (w) w.close(); return showError('doc-error', 'Indiquez le destinataire.'); }
  if (!$('#doc-objet').value.trim()) { if (w) w.close(); return showError('doc-error', 'Indiquez l’objet.'); }
  if (!$('#doc-date').value) { if (w) w.close(); return showError('doc-error', 'Indiquez la date.'); }
  if (w) w.document.write('<p style="font-family:sans-serif;padding:24px">Enregistrement en cours…</p>');
  const devise = $('#doc-devise').value;
  const signataire = $('#doc-signataire').value.trim() || 'Ir. Rodrigue MVULA INOKA';
  let contenu;
  try {
    if (type === 'devis') {
      const lignes = parseRows($('#doc-lignes').value, 4).map(p => ({ designation: p[0], unite: p[1], qte: toNum(p[2]), pu: toNum(p[3]) }));
      const mo = parseRows($('#doc-mo').value, 3).map(p => ({ designation: p[0], qte: toNum(p[1]), pu: toNum(p[2]) }));
      if (!lignes.length) throw new Error('Ajoutez au moins une ligne de matériaux.');
      contenu = { lignes, mo, moPct: toNum($('#doc-mo-pct').value || 0), signataire };
    } else {
      const corps = $('#doc-corps').value.trim();
      if (!corps) throw new Error('Le texte du courrier est vide.');
      contenu = { corps, signataire };
    }
  } catch (err) { if (w) w.close(); return showError('doc-error', err.message); }

  const base = {
    type, date_doc: $('#doc-date').value,
    destinataire: $('#doc-destinataire').value.trim(),
    objet: $('#doc-objet').value.trim(), devise, contenu,
    total: type === 'devis' ? calcDevis(contenu).total : null
  };
  const btn = e.submitter ?? e.target.querySelector('button[type=submit]');
  btn.disabled = true; showError('doc-error', '');
  if (!navigator.onLine) { btn.disabled = false; if (w) w.close(); return showError('doc-error', 'Pas de connexion internet : le document ne peut pas être enregistré.'); }
  try {
    // Le numéro est attribué par le serveur (compteur partagé, sans trou ni doublon).
    const numero = await api.nextDocumentNumber(type);
    const row = await api.saveDocument({ ...base, numero });
    closeSheet('sheet-document');
    toast(`Document ${numero} enregistré`);
    printDocument({ ...base, numero, id: row?.id, signataire }, w);
    loadDocuments();
  } catch (err) {
    if (w) w.close();
    showError('doc-error', /failed to fetch|network|load failed/i.test(String(err?.message)) ? 'Pas de connexion internet : le document n’a pas été enregistré.' : humanError(err));
  } finally { btn.disabled = false; }
}

function printDocument(doc, opened) {
  const w = opened || window.open('', '_blank');
  if (!w) return toast('Fenêtre bloquée : autorisez les pop-up, puis imprimez depuis la liste.');
  const logo = new URL('logo.jpg', location.href).toString();
  w.document.open();
  w.document.write(renderDocHtml({ ...doc, signataire: doc.contenu?.signataire ?? doc.signataire }, { logoUrl: logo }));
  w.document.close();
  w.onload = () => { w.focus(); w.print(); };
}

async function loadDocuments() {
  const el = $('#documents-list');
  try {
    docRows = await api.listDocuments();
    el.innerHTML = docRows.length ? docRows.map(d => `
      <article class="item-card">
        <div><strong>${esc(d.numero)}</strong> · ${d.type === 'devis' ? 'Devis' : 'Courrier'}
          <br><span class="muted">${esc(d.objet)} — ${esc(String(d.destinataire ?? '').split('\n')[0])}</span></div>
        <button class="btn-small btn-ghost-sm" data-reprint="${esc(d.id)}">Imprimer</button>
      </article>`).join('') : '<p class="empty">Aucun document pour l’instant.</p>';
  } catch (err) {
    el.innerHTML = `<p class="empty">${esc(humanError(err))}</p>`;
  }
}

function reprintDocument(id) {
  const d = docRows.find(x => x.id === id);
  if (d) printDocument({ ...d, signataire: d.contenu?.signataire });
}
