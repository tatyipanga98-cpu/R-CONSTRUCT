/* ==========================================================
   R-CONSTRUCT : logique applicative (Vanilla JS, localStorage)
   ========================================================== */

const DB_KEY = 'rconstruct_db';
const SESSION_KEY = 'rconstruct_session';
const ACTIVE_KEY = 'rconstruct_chantier';

/* ---------- Données initiales ---------- */
const SEED = {
  users: [
    { id: 'u1', name: 'Administrateur R-CONSTRUCT', role: 'admin',      chantierId: null, initials: 'AD' },
    { id: 'u2', name: 'Jean K.',                    role: 'conducteur', chantierId: 'c1', initials: 'JK' },
    { id: 'u3', name: 'Paul M.',                    role: 'compagnon',  chantierId: 'c1', initials: 'PM' },
    { id: 'u4', name: 'Mme Dupont',                 role: 'client',     chantierId: 'c1', initials: 'MD' }
  ],
  chantiers: [
    { id: 'c1', nom: 'Résidence Mont-Ngafula', adresse: 'Avenue des Usines, Kinshasa', statut: 'en-cours' },
    { id: 'c2', nom: 'Villa Lemba',            adresse: 'Quartier Lemba, Kinshasa',    statut: 'planifie' }
  ],
  zones: [
    { id: 'z1', chantierId: 'c1', nom: 'Fondations' },
    { id: 'z2', chantierId: 'c1', nom: 'Gros œuvre – RDC' },
    { id: 'z3', chantierId: 'c1', nom: 'Étage 2' },
    { id: 'z4', chantierId: 'c2', nom: 'Extérieur' }
  ],
  photos: [],
  reserves: [
    { id: 'r1', chantierId: 'c1', zoneId: 'z3', description: 'Enduit à reprendre au 2e étage', statut: 'ouverte',
      assigneA: 'u3', echeance: '2026-11-20', visibleClient: false, photo: null, createdAt: '2026-11-02T08:00:00.000Z' }
  ],
  rapports: [],
  pointages: []
};

/* ---------- Base de données (localStorage) ---------- */
const DB = {
  load() {
    let stored = null;
    try { stored = JSON.parse(localStorage.getItem(DB_KEY) || 'null'); } catch (e) { stored = null; }
    const base = structuredClone(SEED);
    if (!stored) { DB.save(base); return base; }
    return { ...base, ...stored };
  },
  save(data) {
    try { localStorage.setItem(DB_KEY, JSON.stringify(data)); return true; }
    catch (e) { showToast('Stockage plein : supprimez d\'anciennes photos'); return false; }
  }
};

let db = { users: [], chantiers: [], zones: [], photos: [], reserves: [], rapports: [], pointages: [] };
let currentUser = null;
let activeChantierId = null;
let liveTimer = null;
let pendingPhoto = null;
let pendingReservePhoto = null;
let pendingDocumentId = null;

const persist = () => DB.save(db);

/* ---------- Utilitaires ---------- */
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

function esc(str) {
  return String(str ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

const ROLE_LABELS = { admin: 'Direction', conducteur: 'Conducteur de travaux', compagnon: 'Compagnon', sous_traitant: 'Sous-traitant', client: 'Client' };
const READ_ONLY_MODE = false;
const STATUS_LABELS = { 'en-cours': 'En cours', 'termine': 'Terminé', 'planifie': 'Planifié' };
const METEO = { soleil: 'Ensoleillé', nuages: 'Nuageux', pluie: 'Pluie', orage: 'Orage' };

const isClient = () => currentUser?.role === 'client';
const canManage = () => ['admin', 'conducteur'].includes(currentUser?.role);

const chantierName = id => db.chantiers.find(c => c.id === id)?.nom ?? '—';
const zoneName = id => db.zones.find(z => z.id === id)?.nom ?? 'Sans zone';
const userName = id => db.users.find(u => u.id === id)?.name ?? '';
const zonesActives = () => db.zones.filter(z => z.chantierId === activeChantierId);

function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }

function localISODate(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function fmtDay(value) {
  const d = new Date(value.length === 10 ? value + 'T12:00:00' : value);
  return d.toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' });
}
function fmtTime(iso) {
  return new Date(iso).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
}
function fmtDateTime(iso) {
  return `${fmtDay(iso)} · ${fmtTime(iso)}`;
}
function formatDuration(ms) {
  const m = Math.max(0, Math.floor(ms / 60000));
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`;
}
function formatHMS(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const p = n => String(n).padStart(2, '0');
  return `${p(Math.floor(s / 3600))}:${p(Math.floor(s / 60) % 60)}:${p(s % 60)}`;
}

function fileToDataURL(file, maxSize = 1280, quality = 0.82) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = reject;
    reader.onload = () => {
      const img = new Image();
      img.onerror = reject;
      img.onload = () => {
        const ratio = Math.min(1, maxSize / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * ratio);
        canvas.height = Math.round(img.height * ratio);
        canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

let toastTimer = null;
function showToast(message) {
  const el = $('#toast');
  el.textContent = message;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
}

/* ---------- Écrans, feuilles, navigation ---------- */
function showScreen(id) {
  $$('.screen').forEach(s => s.classList.toggle('active', s.id === id));
  $$('.nav-item').forEach(b => b.classList.toggle('active', b.dataset.target === id));
  window.scrollTo({ top: 0, behavior: 'instant' });
}
function setNavVisible(visible) { $('#bottom-nav').hidden = !visible; }

function openSheet(id) {
  $('#' + id).hidden = false;
  document.body.style.overflow = 'hidden';
}
function closeSheet(id) {
  $('#' + id).hidden = true;
  pendingPhoto = null;
  pendingReservePhoto = null;
  if (id === 'sheet-document') pendingDocumentId = null;
  if (Array.from(document.querySelectorAll('.sheet-backdrop')).every(s => s.hidden)) document.body.style.overflow = '';
}

function fillZoneSelect(select, selected = '') {
  const zones = zonesActives();
  select.innerHTML = '<option value="">Choisir une zone</option>' +
    zones.map(z => `<option value="${esc(z.id)}">${esc(z.nom)}</option>`).join('');
  select.value = zones.some(z => z.id === selected) ? selected : '';
}

/* ---------- Connexion ---------- */
function renderLogin(message = '') {
  const status = $('#login-status');
  const submit = $('#login-submit');
  if (status && message) status.textContent = message;
  if (submit) submit.disabled = !window.RC_RUNTIME;
}

function resolveChantier() {
  const visibleIds = currentUser.siteIds || db.chantiers.map(site => site.id);
  const saved = localStorage.getItem(ACTIVE_KEY);
  activeChantierId = visibleIds.includes(saved) ? saved : visibleIds[0] ?? null;
}

async function loadAuthenticatedWorkspace() {
  const workspace = await window.RC_RUNTIME.loadWorkspace();
  db = workspace.db;
  currentUser = workspace.user;
  resolveChantier();
  setNavVisible(true);
  renderAll();
  showScreen('screen-home');
  const status = $('#login-status');
  if (status) status.textContent = '';
}

async function refreshAfterWrite(successMessage) {
  const selected = activeChantierId;
  const workspace = await window.RC_RUNTIME.refreshWorkspace();
  db = workspace.db;
  currentUser = workspace.user;
  resolveChantier();
  if (selected && currentUser.siteIds.includes(selected)) activeChantierId = selected;
  renderAll();
  if (successMessage) showToast(successMessage);
}

async function runWrite(operation, successMessage) {
  try {
    await operation();
    await refreshAfterWrite(successMessage);
    return true;
  } catch (error) {
    if (error.partialSuccess) await refreshAfterWrite('Réserve créée ; vérifiez la photo associée.');
    showToast(error.message || 'Enregistrement impossible. Vérifiez vos droits et votre connexion.');
    return false;
  }
}

async function authenticate(email, password) {
  const status = $('#login-status');
  const submit = $('#login-submit');
  submit.disabled = true;
  status.classList.remove('error', 'success');
  status.textContent = 'Vérification de vos identifiants…';
  try {
    await window.RC_RUNTIME.signIn(email, password);
    await loadAuthenticatedWorkspace();
    showToast(`Bienvenue, ${currentUser.name.split(' ')[0]}`);
  } catch (error) {
    try { await window.RC_RUNTIME.signOut(); } catch { /* Le formulaire reste disponible même si le nettoyage échoue. */ }
    currentUser = null;
    db = { users: [], chantiers: [], zones: [], photos: [], reserves: [], rapports: [], pointages: [] };
    status.classList.add('error');
    status.textContent = error.message || 'Connexion impossible. Vérifiez vos identifiants.';
  } finally {
    submit.disabled = !window.RC_RUNTIME;
  }
}

async function logout() {
  try {
    await window.RC_RUNTIME.signOut();
  } catch (error) {
    showToast('La déconnexion a échoué : ' + error.message);
    return;
  }
  currentUser = null;
  db = { users: [], chantiers: [], zones: [], photos: [], reserves: [], rapports: [], pointages: [] };
  activeChantierId = null;
  stopTimer();
  setNavVisible(false);
  showScreen('screen-login');
}

function renderAll() {
  if (!currentUser) return;
  renderHome();
  renderPhotos();
  renderDocuments();
  renderReserves();
  renderRapports();
  renderProfil();
  const label = chantierName(activeChantierId);
  $('#photo-chantier').textContent = label;
  $('#reserve-chantier').textContent = label;
  $('#rapport-chantier').textContent = label;
  $('#documents-site').textContent = label;
  $('#btn-document-add').hidden = !canManage() || !activeChantierId;
  $('#btn-zone-add').hidden = !canManage() || !activeChantierId;
  $('#btn-site-add').hidden = currentUser.role !== 'admin';
}

/* ---------- Accueil ---------- */
function chantiersVisibles() {
  const allowed = new Set(currentUser.siteIds || []);
  return db.chantiers.filter(site => allowed.has(site.id));
}

function renderHome() {
  $('#home-user-name').textContent = currentUser.name;
  const list = chantiersVisibles();
  const ids = list.map(c => c.id);
  $('#stat-chantiers').textContent = list.length;

  if (isClient()) {
    $('#stat-label-2').textContent = 'Réserves levées';
    $('#stat-reserves').textContent = db.reserves.filter(r =>
      ids.includes(r.chantierId) && r.visibleClient && r.statut === 'levee').length;
  } else {
    $('#stat-label-2').textContent = 'Réserves ouvertes';
    $('#stat-reserves').textContent = db.reserves.filter(r =>
      ids.includes(r.chantierId) && r.statut !== 'levee').length;
  }

  $('#chantier-list').innerHTML = list.length ? list.map(c => `
    <button class="chantier-card ${c.id === activeChantierId ? 'selected' : ''}" data-chantier="${esc(c.id)}">
      <h4>${esc(c.nom)}</h4>
      <p class="addr">${esc(c.adresse)}</p>
      <span class="status ${esc(c.statut)}">${esc(STATUS_LABELS[c.statut] || c.statut)}</span>
    </button>`).join('') : '<div class="empty">Aucun chantier assigné pour le moment.</div>';
}

/* ---------- Photos ---------- */
function renderPhotos() {
  const sel = $('#photo-zone-filter');
  const prev = sel.value;
  const zones = zonesActives();
  sel.innerHTML = '<option value="">Toutes les zones</option>' +
    zones.map(z => `<option value="${esc(z.id)}">${esc(z.nom)}</option>`).join('');
  sel.value = zones.some(z => z.id === prev) ? prev : '';

  let items = db.photos.filter(p => p.chantierId === activeChantierId);
  if (isClient()) items = items.filter(p => p.visibleClient);
  if (sel.value) items = items.filter(p => p.zoneId === sel.value);
  items.sort((a, b) => b.date.localeCompare(a.date));

  $('#photo-grid').innerHTML = items.length ? items.map(p => `
    <button class="photo-tile" data-photo="${esc(p.id)}">
      <img src="${esc(p.imageUrl)}" alt="${esc(p.commentaire || 'Photo de chantier')}" loading="lazy">
      <span class="tile-label">${esc(zoneName(p.zoneId))}</span>
      ${p.visibleClient && !isClient() ? '<span class="tile-badge">Client</span>' : ''}
    </button>`).join('') : '<div class="empty" style="grid-column:1/-1">Aucune photo pour le moment.</div>';

  $('#fab-photo').hidden = isClient() || !activeChantierId;
}

function openLightbox(id) {
  const p = db.photos.find(x => x.id === id);
  if (!p) return;
  $('#lb-img').src = p.imageUrl;
  $('#lb-meta').innerHTML = `<strong>${esc(zoneName(p.zoneId))}</strong><br>
    ${esc(p.commentaire || 'Sans commentaire')}<br>
    <small>${esc(p.auteur)} · ${esc(fmtDateTime(p.date))}</small>`;
  const btn = $('#lb-toggle');
  btn.hidden = !canManage() || READ_ONLY_MODE;
  btn.dataset.id = id;
  btn.textContent = p.visibleClient ? 'Retirer du portail' : 'Publier au client';
  openSheet('sheet-lightbox');
}


/* ---------- Bibliothèque documentaire ---------- */
const DOCUMENT_CATEGORIES = {
  plan_architecture: 'Plan d’architecture',
  plan_technique: 'Plan technique',
  devis: 'Devis et métrés',
  contrat: 'Contrat / marché',
  cahier_charges: 'Cahier des charges',
  rapport_technique: 'Rapport technique',
  facture: 'Facture',
  autre: 'Autre document'
};

function formatFileSize(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '—';
  if (bytes < 1024 * 1024) return Math.round(bytes / 1024) + ' Ko';
  return (bytes / (1024 * 1024)).toFixed(1).replace('.', ',') + ' Mo';
}

function documentIcon(fileName) {
  const ext = String(fileName || '').split('.').pop().toLowerCase();
  if (ext === 'pdf') return 'PDF';
  if (['doc','docx'].includes(ext)) return 'DOC';
  if (['xls','xlsx','xlsm'].includes(ext)) return 'XLS';
  if (['dwg','dxf'].includes(ext)) return 'CAD';
  if (['jpg','jpeg','png','webp'].includes(ext)) return 'IMG';
  return ext.toUpperCase().slice(0, 4) || 'FILE';
}

function renderDocuments() {
  const filter = $('#document-category-filter');
  if (!filter) return;
  const previous = filter.value;
  const rows = (db.documents || []).filter(item => item.chantierId === activeChantierId);
  const groups = new Map();
  rows.forEach(item => {
    if (!groups.has(item.documentId)) groups.set(item.documentId, []);
    groups.get(item.documentId).push(item);
  });
  const items = [...groups.values()].map(versions => {
    versions.sort((a, b) => b.version - a.version);
    return { current: versions[0], versions };
  }).filter(group => !previous || group.current.category === previous)
    .sort((a, b) => b.current.createdAt.localeCompare(a.current.createdAt));
  $('#documents-count').textContent = items.length + (items.length > 1 ? ' documents' : ' document');
  $('#document-list').innerHTML = items.length ? items.map(({ current, versions }) => {
    const history = versions.map(version => `
      <div class="document-version">
        <div><strong>Version ${Number(version.version)}</strong><small>${esc(fmtDateTime(version.createdAt))} · ${esc(formatFileSize(version.sizeBytes))}</small></div>
        ${version.url ? `<a class="btn-small btn-ghost-sm" href="${esc(version.url)}" target="_blank" rel="noopener">Télécharger</a>` : '<span class="muted">Lien indisponible</span>'}
      </div>`).join('');
    return `
      <article class="document-card">
        <div class="document-filetype">${esc(documentIcon(current.fileName))}</div>
        <div class="document-main">
          <div class="document-meta"><span>${esc(DOCUMENT_CATEGORIES[current.category] || current.category)}</span><span>V${Number(current.version)}</span></div>
          <h3>${esc(current.title)}</h3>
          <p class="document-filename">${esc(current.fileName)} · ${esc(formatFileSize(current.sizeBytes))}</p>
          ${current.description ? `<p class="document-description">${esc(current.description)}</p>` : ''}
          <p class="document-byline">${esc(current.zoneId ? zoneName(current.zoneId) : 'Tout le chantier')} · ${esc(fmtDay(current.createdAt))} · ${esc(userName(current.createdBy) || 'Équipe')} ${current.visibleClient ? ' · Visible client' : ''}</p>
          <div class="document-actions">
            ${current.url ? `<a class="btn-small btn-primary" href="${esc(current.url)}" target="_blank" rel="noopener">Ouvrir / télécharger</a>` : '<span class="muted">Lien indisponible</span>'}
            ${canManage() ? `<button class="btn-small btn-ghost-sm" data-doc-version="${esc(current.documentId)}">Nouvelle version</button>
              <button class="btn-small btn-ghost-sm" data-doc-visible="${esc(current.documentId)}">${current.visibleClient ? 'Masquer au client' : 'Partager au client'}</button>
              <button class="btn-small btn-danger-sm" data-doc-archive="${esc(current.documentId)}">Archiver</button>` : ''}
          </div>
          ${versions.length > 1 ? `<details class="document-history"><summary>Historique · ${versions.length} versions</summary>${history}</details>` : ''}
        </div>
      </article>`;
  }).join('') : '<div class="empty">Aucun document pour ce chantier. Les plans, devis et pièces techniques que vous ajouterez apparaîtront ici.</div>';
}

function openDocumentSheet(document = null) {
  $('#form-document').reset();
  pendingDocumentId = document?.documentId || null;
  $('#t-document').textContent = document ? 'Déposer une nouvelle version' : 'Ajouter un document';
  $('#document-submit').textContent = document ? 'Enregistrer la nouvelle version' : 'Enregistrer le document';
  $('#document-title').value = document?.title || '';
  $('#document-title').readOnly = Boolean(document);
  $('#document-category').value = document?.category || 'plan_architecture';
  $('#document-description').value = document?.description || '';
  $('#document-visible').checked = document?.visibleClient === true;
  $('#document-file-name').textContent = document
    ? 'La nouvelle version sera ajoutée à l’historique de ce document.'
    : 'PDF, Word, Excel, PowerPoint, images, DWG ou DXF · 50 Mo maximum.';
  const zone = $('#document-zone');
  zone.innerHTML = '<option value="">Tout le chantier</option>' +
    zonesActives().map(item => `<option value="${esc(item.id)}">${esc(item.nom)}</option>`).join('');
  zone.value = document?.zoneId || '';
  $('#document-visible-row').hidden = isClient();
  openSheet('sheet-document');
}

/* ---------- Réserves ---------- */
function renderReserves() {
  let items = db.reserves.filter(r => r.chantierId === activeChantierId);
  if (isClient()) items = items.filter(r => r.visibleClient && r.statut === 'levee');
  const statusOrder = { ouverte: 0, en_cours: 1, levee: 2 };
  items.sort((a, b) =>
    (statusOrder[a.statut] ?? 3) - (statusOrder[b.statut] ?? 3) ||
    (a.echeance || '9999').localeCompare(b.echeance || '9999'));

  const today = localISODate();
  $('#reserve-list').innerHTML = items.length ? items.map(r => {
    const ouverte = r.statut === 'ouverte';
    const levee = r.statut === 'levee';
    const statusLabel = { ouverte: 'Ouverte', en_cours: 'En cours', levee: 'Levée' }[r.statut] || r.statut;
    const late = !levee && r.echeance && r.echeance < today;
    return `
    <article class="item-card ${levee ? 'is-done' : ''}">
      ${r.photo ? `<img class="item-thumb" src="${esc(r.photo)}" alt="Photo de la réserve">` : ''}
      <div class="item-body">
        <div class="item-head">
          <span class="pill ${levee ? 'pill-done' : 'pill-open'}">${esc(statusLabel)}</span>
          ${late ? '<span class="pill pill-late">En retard</span>' : ''}
        </div>
        <h4>${esc(r.description)}</h4>
        <p class="addr">${esc(zoneName(r.zoneId))} · ${esc(userName(r.assigneA) || 'Non assignée')}
          ${r.echeance ? ` · Échéance ${esc(fmtDay(r.echeance))}` : ''}</p>
        <div class="item-actions">
          ${ouverte && !isClient() && !READ_ONLY_MODE ? `<button class="btn-small btn-success" data-levee="${esc(r.id)}">Marquer comme levée</button>` : ''}
          ${canManage() && !READ_ONLY_MODE ? `<button class="btn-small btn-ghost-sm" data-visible="${esc(r.id)}">${r.visibleClient ? 'Visible client' : 'Masquée client'}</button>` : ''}
        </div>
      </div>
    </article>`;
  }).join('') : '<div class="empty">Aucune réserve.</div>';

  $('#fab-reserve').hidden = !canManage() || !activeChantierId;
}

function openReserveSheet() {
  $('#form-reserve').reset();
  pendingReservePhoto = null;
  const img = $('#reserve-preview');
  img.hidden = true;
  img.removeAttribute('src');
  fillZoneSelect($('#reserve-zone'));
  const staff = db.users.filter(u => u.siteIds?.includes(activeChantierId) && u.role !== 'client');
  $('#reserve-assignee').innerHTML = '<option value="">Non assignée</option>' +
    staff.map(u => `<option value="${esc(u.id)}">${esc(u.name)} (${esc(ROLE_LABELS[u.role])})</option>`).join('');
  openSheet('sheet-reserve');
}

/* ---------- Rapports ---------- */
function renderRapports() {
  let items = db.rapports.filter(r => r.chantierId === activeChantierId);
  if (isClient()) items = items.filter(r => r.visibleClient);
  items.sort((a, b) => b.date.localeCompare(a.date));

  $('#rapport-list').innerHTML = items.length ? items.map(r => `
    <article class="item-card rapport-card">
      <div class="item-head">
        <span class="pill pill-date">${esc(fmtDay(r.date))}</span>
        <span class="pill pill-meteo">${esc(METEO[r.meteo] || r.meteo)}</span>
      </div>
      <p class="addr">Effectif : ${Number(r.effectif) || 0} personne(s) · Par ${esc(r.auteur)}</p>
      <h4>Travaux réalisés</h4>
      <p class="prewrap">${esc(r.travaux)}</p>
      ${r.incidents ? `<h4 class="warn">Incidents</h4><p class="prewrap">${esc(r.incidents)}</p>` : ''}
      ${canManage() && !READ_ONLY_MODE ? `<button class="btn-small btn-ghost-sm" data-rvisible="${esc(r.id)}">${r.visibleClient ? 'Visible client' : 'Masqué client'}</button>` : ''}
    </article>`).join('') : '<div class="empty">Aucun rapport.</div>';

  $('#fab-rapport').hidden = isClient() || !activeChantierId;
}

function openRapportSheet() {
  $('#form-rapport').reset();
  $('#rapport-date').value = fmtDay(new Date().toISOString());
  openSheet('sheet-rapport');
}

/* ---------- Profil & pointage ---------- */
const openPointage = () => db.pointages.find(p => p.userId === currentUser.id && !p.heureCheckOut);

function renderProfil() {
  $('#profil-card').innerHTML = `
    <span class="avatar avatar-lg">${esc(currentUser.initials)}</span>
    <div>
      <h3>${esc(currentUser.name)}</h3>
      <p class="addr">${esc(ROLE_LABELS[currentUser.role])} · ${esc(chantierName(activeChantierId))}</p>
    </div>`;

  const block = $('#pointage-block');
  if (isClient()) {
    stopTimer();
    block.innerHTML = '<div class="info-box">Espace client en lecture seule : retrouvez vos photos, réserves levées et rapports publiés.</div>';
    $('#pointage-history').innerHTML = '';
    return;
  }

  if (READ_ONLY_MODE) {
    stopTimer();
    block.innerHTML = '<div class="info-box">Consultation uniquement : les opérations de pointage seront activées après validation des écritures sécurisées dans Supabase.</div>';
    renderHistory();
    return;
  }

  const open = openPointage();
  if (open) {
    block.innerHTML = `
      <div class="clock-card on">
        <p class="clock-label">Pointage en cours depuis ${esc(fmtTime(open.heureCheckIn))}</p>
        <p class="clock-time" id="elapsed">00:00:00</p>
        <button class="btn-big btn-white" id="btn-checkout">Check-out</button>
      </div>`;
    startTimer(open.heureCheckIn);
  } else {
    stopTimer();
    block.innerHTML = `
      <div class="clock-card">
        <p class="clock-label">Vous n'êtes pas pointé</p>
        <button class="btn-big btn-orange" id="btn-checkin">Check-in</button>
      </div>`;
  }
  renderHistory();
}

function startTimer(startISO) {
  stopTimer();
  const tick = () => {
    const el = $('#elapsed');
    if (el) el.textContent = formatHMS(Date.now() - new Date(startISO));
  };
  tick();
  liveTimer = setInterval(tick, 1000);
}
function stopTimer() {
  clearInterval(liveTimer);
  liveTimer = null;
}

function renderHistory() {
  const items = db.pointages
    .filter(p => p.userId === currentUser.id && p.heureCheckOut)
    .sort((a, b) => b.heureCheckIn.localeCompare(a.heureCheckIn));
  const total = items.reduce((s, p) => s + (new Date(p.heureCheckOut) - new Date(p.heureCheckIn)), 0);

  $('#pointage-history').innerHTML = items.length
    ? `<div class="section-title-inline">Historique · Total ${esc(formatDuration(total))}</div>` +
      items.map(p => `
        <div class="log-row">
          <span>${esc(fmtDay(p.heureCheckIn))}</span>
          <span>${esc(fmtTime(p.heureCheckIn))} → ${esc(fmtTime(p.heureCheckOut))}</span>
          <strong>${esc(formatDuration(new Date(p.heureCheckOut) - new Date(p.heureCheckIn)))}</strong>
        </div>`).join('')
    : '<div class="empty">Aucun pointage terminé.</div>';
}

/* ---------- Événements ---------- */
function bindEvents() {
  $('#login-form').addEventListener('submit', async e => {
    e.preventDefault();
    await authenticate($('#login-email').value, $('#login-password').value);
  });

  $('#btn-logout').addEventListener('click', () => {
    logout();
    showToast('Vous êtes déconnecté');
  });

  $('#bottom-nav').addEventListener('click', e => {
    const btn = e.target.closest('.nav-item');
    if (btn) showScreen(btn.dataset.target);
  });

  $('#btn-site-add').addEventListener('click', () => {
    if (currentUser?.role !== 'admin') return;
    $('#form-site').reset();
    openSheet('sheet-site');
  });

  $('#form-site').addEventListener('submit', async e => {
    e.preventDefault();
    if (currentUser?.role !== 'admin') return showToast('Action réservée à la direction.');
    const nom = $('#site-name').value.trim();
    if (!nom) return;
    const ok = await runWrite(() => window.RC_RUNTIME.createSite({
      nom, adresse: $('#site-address').value
    }), 'Chantier créé. Ajoutez maintenant ses zones.');
    if (ok) closeSheet('sheet-site');
  });


  // Documents : dépôt, versions, partage et archivage logique.
  $('#btn-document-add').addEventListener('click', () => {
    if (!canManage() || !activeChantierId) return;
    openDocumentSheet();
  });
  $('#document-category-filter').addEventListener('change', renderDocuments);
  $('#document-file').addEventListener('change', e => {
    const file = e.target.files[0];
    $('#document-file-name').textContent = file
      ? file.name + ' · ' + formatFileSize(file.size)
      : 'PDF, Word, Excel, PowerPoint, images, DWG ou DXF · 50 Mo maximum.';
  });
  $('#form-document').addEventListener('submit', async e => {
    e.preventDefault();
    if (!canManage() || !activeChantierId) return showToast('Action réservée à la direction ou au conducteur.');
    const file = $('#document-file').files[0];
    if (!file) return showToast('Choisissez le fichier à déposer.');
    const ok = await runWrite(() => window.RC_RUNTIME.uploadDocument({
      siteId: activeChantierId, zoneId: $('#document-zone').value,
      title: $('#document-title').value, category: $('#document-category').value,
      description: $('#document-description').value,
      visibleClient: $('#document-visible').checked, file, documentId: pendingDocumentId
    }), pendingDocumentId ? 'Nouvelle version enregistrée.' : 'Document ajouté au chantier.');
    if (ok) closeSheet('sheet-document');
  });
  $('#document-list').addEventListener('click', async e => {
    const version = e.target.closest('[data-doc-version]');
    if (version) {
      const doc = (db.documents || []).filter(item => item.documentId === version.dataset.docVersion).sort((a, b) => b.version - a.version)[0];
      if (doc) openDocumentSheet(doc);
      return;
    }
    const visible = e.target.closest('[data-doc-visible]');
    if (visible) {
      const doc = (db.documents || []).filter(item => item.documentId === visible.dataset.docVisible).sort((a, b) => b.version - a.version)[0];
      if (!doc || !canManage()) return;
      await runWrite(() => window.RC_RUNTIME.setDocumentVisibility({
        documentId: doc.documentId, visible: !doc.visibleClient
      }), doc.visibleClient ? 'Document masqué au client.' : 'Document partagé avec le client.');
      return;
    }
    const archive = e.target.closest('[data-doc-archive]');
    if (archive) {
      if (!canManage() || !confirm('Archiver ce document et toutes ses versions ? Les fichiers seront conservés dans le stockage privé.')) return;
      await runWrite(() => window.RC_RUNTIME.archiveDocument({ documentId: archive.dataset.docArchive }), 'Document archivé.');
    }
  });

  // Sélection du chantier (admin) : pilote tous les modules
  $('#chantier-list').addEventListener('click', e => {
    const card = e.target.closest('[data-chantier]');
    if (!card || !currentUser.siteIds?.includes(card.dataset.chantier)) return;
    activeChantierId = card.dataset.chantier;
    localStorage.setItem(ACTIVE_KEY, activeChantierId);
    renderAll();
    showToast(`Chantier sélectionné : ${chantierName(activeChantierId)}`);
  });

  // Fermeture des feuilles
  document.addEventListener('click', e => {
    const closer = e.target.closest('[data-close]');
    if (closer) closeSheet(closer.dataset.close);
    if (e.target.classList.contains('sheet-backdrop')) closeSheet(e.target.id);
  });

  // Photos
  $('#fab-photo').addEventListener('click', () => {
    if (zonesActives().length === 0) {
      if (canManage()) openSheet('sheet-zone');
      else showToast('Un conducteur doit d\'abord créer une zone');
      return;
    }
    $('#photo-input').click();
  });

  $('#photo-input').addEventListener('change', async e => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      pendingPhoto = await fileToDataURL(file);
    } catch (err) {
      showToast('Image illisible');
      return;
    } finally {
      e.target.value = '';
    }
    $('#form-photo').reset();
    $('#photo-preview').src = pendingPhoto;
    fillZoneSelect($('#photo-form-zone'), $('#photo-zone-filter').value);
    openSheet('sheet-photo');
  });

  $('#form-photo').addEventListener('submit', async e => {
    e.preventDefault();
    const zoneId = $('#photo-form-zone').value;
    if (!zoneId || !pendingPhoto) return showToast('Choisissez une zone.');
    if ($('#photo-visible').checked && !canManage()) return showToast('Seule la direction peut publier une photo au client.');
    const ok = await runWrite(() => window.RC_RUNTIME.uploadPhoto({
      siteId: activeChantierId, zoneId, dataUrl: pendingPhoto,
      commentaire: $('#photo-comment').value, visibleClient: $('#photo-visible').checked
    }), 'Photo enregistrée dans le chantier.');
    if (ok) closeSheet('sheet-photo');
  });

  $('#photo-grid').addEventListener('click', e => {
    const tile = e.target.closest('[data-photo]');
    if (tile) openLightbox(tile.dataset.photo);
  });

  $('#photo-zone-filter').addEventListener('change', renderPhotos);

  $('#lb-toggle').addEventListener('click', async e => {
    const p = db.photos.find(x => x.id === e.currentTarget.dataset.id);
    if (!p || !canManage()) return;
    const next = !p.visibleClient;
    const ok = await runWrite(() => window.RC_RUNTIME.setVisibility({ table: 'photos', id: p.id, visible: next }),
      next ? 'Photo publiée au client.' : 'Photo retirée du portail.');
    if (ok) closeSheet('sheet-lightbox');
  });

  // Zones
  $('#btn-zone-add').addEventListener('click', () => {
    $('#form-zone').reset();
    openSheet('sheet-zone');
    $('#zone-name').focus();
  });

  $('#form-zone').addEventListener('submit', async e => {
    e.preventDefault();
    const nom = $('#zone-name').value.trim();
    if (!nom || !canManage()) return;
    const ok = await runWrite(() => window.RC_RUNTIME.createZone({ siteId: activeChantierId, nom }), 'Zone ajoutée.');
    if (ok) closeSheet('sheet-zone');
  });

  // Réserves
  $('#fab-reserve').addEventListener('click', openReserveSheet);

  $('#reserve-photo').addEventListener('change', async e => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      pendingReservePhoto = await fileToDataURL(file);
      const img = $('#reserve-preview');
      img.src = pendingReservePhoto;
      img.hidden = false;
    } catch (err) {
      showToast('Image illisible');
    } finally {
      e.target.value = '';
    }
  });

  $('#form-reserve').addEventListener('submit', async e => {
    e.preventDefault();
    const description = $('#reserve-desc').value.trim();
    if (!description || !canManage()) return showToast('Décrivez la réserve.');
    const ok = await runWrite(() => window.RC_RUNTIME.createReserve({
      siteId: activeChantierId, zoneId: $('#reserve-zone').value,
      description, assigneeId: $('#reserve-assignee').value,
      echeance: $('#reserve-date').value,
      visibleClient: $('#reserve-visible').checked,
      photoDataUrl: pendingReservePhoto
    }), 'Réserve créée.');
    if (ok) closeSheet('sheet-reserve');
  });

  $('#reserve-list').addEventListener('click', async e => {
    const levee = e.target.closest('[data-levee]');
    if (levee) {
      const r = db.reserves.find(x => x.id === levee.dataset.levee);
      if (!r) return;
      await runWrite(() => window.RC_RUNTIME.setReserveStatus({ id: r.id, statut: 'levee', expectedVersion: r.version }),
        'Réserve marquée comme levée.');
      return;
    }
    const vis = e.target.closest('[data-visible]');
    if (vis) {
      const r = db.reserves.find(x => x.id === vis.dataset.visible);
      if (!r || !canManage()) return;
      await runWrite(() => window.RC_RUNTIME.setVisibility({ table: 'reserves', id: r.id, visible: !r.visibleClient }),
        r.visibleClient ? 'Réserve masquée au client.' : 'Réserve publiée au client.');
    }
  });

  // Rapports
  $('#fab-rapport').addEventListener('click', openRapportSheet);

  $('#form-rapport').addEventListener('submit', async e => {
    e.preventDefault();
    const travaux = $('#rapport-travaux').value.trim();
    if (!travaux) return showToast('Décrivez les travaux réalisés.');
    if ($('#rapport-visible').checked && !canManage()) return showToast('Seule la direction peut publier un rapport.');
    const ok = await runWrite(() => window.RC_RUNTIME.createDailyReport({
      siteId: activeChantierId, date: localISODate(),
      meteo: $('#rapport-meteo').value, effectif: $('#rapport-effectif').value,
      travaux, incidents: $('#rapport-incidents').value,
      visibleClient: $('#rapport-visible').checked
    }), 'Rapport enregistré.');
    if (ok) closeSheet('sheet-rapport');
  });

  $('#rapport-list').addEventListener('click', async e => {
    const btn = e.target.closest('[data-rvisible]');
    if (!btn || !canManage()) return;
    const r = db.rapports.find(x => x.id === btn.dataset.rvisible);
    if (!r) return;
    await runWrite(() => window.RC_RUNTIME.setVisibility({ table: 'daily_reports', id: r.id, visible: !r.visibleClient }),
      r.visibleClient ? 'Rapport masqué au client.' : 'Rapport publié au client.');
  });

  // Pointage
  $('#pointage-block').addEventListener('click', async e => {
    if (e.target.closest('#btn-checkin')) {
      await runWrite(() => window.RC_RUNTIME.checkIn({ siteId: activeChantierId }), 'Check-in enregistré par le serveur.');
    } else if (e.target.closest('#btn-checkout')) {
      const p = openPointage();
      if (!p) return;
      await runWrite(() => window.RC_RUNTIME.checkOut({ id: p.id }), 'Check-out enregistré par le serveur.');
    }
  });
}

/* ---------- Démarrage ---------- */
// Le SDK Supabase est chargé par un module ESM : son import réseau peut
// terminer après DOMContentLoaded. Attendre explicitement son événement
// évite de laisser le bouton de connexion désactivé définitivement.
function waitForRuntime(timeoutMs = 20000) {
  if (window.RC_RUNTIME) return Promise.resolve(window.RC_RUNTIME);
  if (window.RC_RUNTIME_ERROR) return Promise.reject(new Error(window.RC_RUNTIME_ERROR));

  return new Promise((resolve, reject) => {
    let timeout;
    const cleanup = () => {
      clearTimeout(timeout);
      window.removeEventListener('rc-runtime-ready', onReady);
      window.removeEventListener('rc-runtime-error', onError);
    };
    const onReady = () => {
      cleanup();
      resolve(window.RC_RUNTIME);
    };
    const onError = event => {
      cleanup();
      reject(new Error(event.detail || window.RC_RUNTIME_ERROR || 'Impossible de charger Supabase.'));
    };
    window.addEventListener('rc-runtime-ready', onReady, { once: true });
    window.addEventListener('rc-runtime-error', onError, { once: true });
    timeout = setTimeout(() => {
      cleanup();
      reject(new Error('Le service de connexion met trop de temps à répondre. Vérifiez votre connexion puis rechargez la page.'));
    }, timeoutMs);

    // Ferme la fenêtre de course si l'événement arrive pendant l'inscription.
    if (window.RC_RUNTIME) onReady();
    else if (window.RC_RUNTIME_ERROR) onError({ detail: window.RC_RUNTIME_ERROR });
  });
}

async function init() {
  bindEvents();
  setNavVisible(false);
  showScreen('screen-login');
  renderLogin('Initialisation de la connexion sécurisée…');
  try {
    await waitForRuntime();
    renderLogin('Connectez-vous avec votre compte R-CONSTRUCT.');
    const session = await window.RC_RUNTIME.getSession();
    if (session) await loadAuthenticatedWorkspace();
  } catch (error) {
    if (window.RC_RUNTIME) {
      try { await window.RC_RUNTIME.signOut(); } catch { /* Session locale invalidée au prochain accès. */ }
    }
    renderLogin('Connexion indisponible : ' + error.message);
  }
}

document.addEventListener('DOMContentLoaded', init);
