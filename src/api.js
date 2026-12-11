// Accès aux données Supabase (hors file de synchronisation, qui a son propre adaptateur).
// Le client ne lit jamais les tables sensibles : il passe par les vues portal_* (voir la migration 0001).
export function createApi(sb, cfg) {
  const run = async q => {
    const { data, error } = await q;
    if (error) throw Object.assign(new Error(error.message), { code: error.code, status: error.status });
    return data;
  };

  async function callFunction(body) {
    const { data } = await sb.auth.getSession();
    const token = data.session?.access_token ?? cfg.key;
    const res = await fetch(`${cfg.url}/functions/v1/admin-users`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: cfg.key, Authorization: `Bearer ${token}` },
      body: JSON.stringify(body)
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error || `Erreur serveur (${res.status})`);
    return json;
  }

  return {
    sb,

    // ----- Documents (devis et courriers) -----
    async nextDocumentNumber(type) {
      const { data, error } = await sb.rpc('next_document_number', { p_type: type });
      if (error) throw new Error(error.message);
      return data;
    },
    listDocuments: () => run(sb.from('documents').select('id,type,numero,date_doc,destinataire,objet,devise,total,contenu').order('created_at', { ascending: false }).limit(200)),
    // Extraction IA : renvoie des lignes à vérifier, rien n'est enregistré.
    async extractDevis(texte) {
      const { data } = await sb.auth.getSession();
      const res = await fetch(`${cfg.url}/functions/v1/extract-devis`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', apikey: cfg.key, Authorization: `Bearer ${data.session?.access_token ?? cfg.key}` },
        body: JSON.stringify({ texte })
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || `Erreur serveur (${res.status})`);
      return json;
    },
    saveDocument: doc => run(sb.from('documents').insert(doc).select('id').single()),

    // ----- Connexion -----
    async needsBootstrap() {
      try { const { data, error } = await sb.rpc('needs_bootstrap'); return error ? null : data; }
      catch { return null; }
    },
    async getSession() { const { data } = await sb.auth.getSession(); return data.session; },
    async signIn(email, password) {
      const { data, error } = await sb.auth.signInWithPassword({ email, password });
      if (error) throw new Error(error.message);
      return data.session;
    },
    async sendPasswordReset(email) {
      const redirectTo = new URL(window.location.pathname, window.location.origin).toString();
      const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo });
      if (error) throw new Error(error.message);
    },
    async updatePassword(password) {
      const { data, error } = await sb.auth.updateUser({ password });
      if (error) throw new Error(error.message);
      return data.user;
    },
    onPasswordRecovery(cb) {
      return sb.auth.onAuthStateChange((ev, session) => { if (ev === 'PASSWORD_RECOVERY') cb(session); });
    },
    onSignedOut(cb) { return sb.auth.onAuthStateChange(ev => { if (ev === 'SIGNED_OUT') cb(); }); },
    // Le code remis par la direction reste utilisé uniquement lors du premier démarrage.
    // Supabase le range sous le type « email » ou « magiclink » : on essaie les deux.
    async verifyCode(email, token) {
      let lastError = null;
      for (const type of ['email', 'magiclink']) {
        const { data, error } = await sb.auth.verifyOtp({ email, token, type });
        if (!error && data?.session) return data.session;
        lastError = error ?? lastError;
      }
      throw new Error(lastError?.message === 'Token has expired or is invalid'
        ? 'Code invalide ou expiré. Demandez un nouveau code à la direction.'
        : (lastError?.message || 'Connexion impossible'));
    },
    async sendEmailCode(email) {
      const { error } = await sb.auth.signInWithOtp({ email, options: { shouldCreateUser: false } });
      if (error) throw new Error(error.message);
    },
    async signOut() { try { await sb.auth.signOut(); } catch { /* hors ligne : la session locale est tout de même supprimée */ } },
    bootstrap: (email, nom, code) => callFunction({ action: 'bootstrap', email, nom, code }),

    // ----- Lecture -----
    getProfile: uid => run(sb.from('profiles').select('id,role,nom,email,telephone,actif').eq('id', uid).maybeSingle()),
    listSites: () => run(sb.from('sites').select('id,code,nom,adresse,statut').eq('archived', false).order('nom')),
    listZones: siteId => run(sb.from('zones').select('id,nom').eq('site_id', siteId).eq('archived', false).order('nom')),

    async siteData(siteId, profile) {
      const client = profile.role === 'client';
      const staff = profile.role === 'admin' || profile.role === 'conducteur';
      const zones = run(sb.from('zones').select('id,nom').eq('site_id', siteId).eq('archived', false).order('nom'));
      let photos, reserves, reports, entries = [], people = [], messages = [];

      if (client) {
        photos = run(sb.from('portal_photos').select('id,zone_id,storage_path,commentaire,taken_at').eq('site_id', siteId).order('taken_at', { ascending: false }).limit(200));
        reserves = run(sb.from('portal_reserves').select('id,zone_id,description,levee_at').eq('site_id', siteId).order('levee_at', { ascending: false }).limit(200));
        reports = run(sb.from('portal_reports').select('id,report_date,meteo,travaux_realises').eq('site_id', siteId).order('report_date', { ascending: false }).limit(100));
      } else {
        photos = run(sb.from('photos').select('id,zone_id,author_id,storage_path,commentaire,visible_client,taken_at').eq('site_id', siteId).eq('archived', false).order('taken_at', { ascending: false }).limit(200));
        reserves = run(sb.from('reserves').select('id,zone_id,description,photo_id,statut,assignee_id,echeance,visible_client,created_at,levee_at,version').eq('site_id', siteId).eq('archived', false).order('created_at', { ascending: false }).limit(300));
        reports = run(sb.from('daily_reports').select('id,report_date,author_id,meteo,effectif,travaux_realises,incidents,visible_client').eq('site_id', siteId).eq('archived', false).order('report_date', { ascending: false }).limit(100));
        entries = run(sb.from('time_entries').select('id,check_in_at,check_out_at,statut').eq('site_id', siteId).eq('user_id', profile.id).eq('archived', false).order('check_in_at', { ascending: false }).limit(60));
      }
      if (staff) {
        people = (async () => {
          const members = await run(sb.from('site_members').select('user_id').eq('site_id', siteId));
          const ids = members.map(m => m.user_id);
          if (!ids.length) return [];
          return run(sb.from('profiles').select('id,nom,role').in('id', ids).eq('actif', true));
        })();
        messages = run(sb.from('client_messages').select('id,author_id,body,created_at').eq('site_id', siteId).order('created_at', { ascending: false }).limit(20));
      }
      const [z, p, r, rep, e, ppl, msg] = await Promise.all([zones, photos, reserves, reports, entries, people, messages]);
      return client
        ? {
            zones: z, people: [], messages: [], entries: [],
            photos: p.map(x => ({ ...x, visible_client: true })),
            reserves: r.map(x => ({ ...x, statut: 'levee', visible_client: true })),
            reports: rep.map(x => ({ ...x, visible_client: true }))
          }
        : { zones: z, photos: p, reserves: r, reports: rep, entries: e, people: ppl, messages: msg };
    },

    async signedUrls(paths) {
      if (!paths.length) return [];
      const { data, error } = await sb.storage.from('photos').createSignedUrls(paths, 3600);
      if (error) throw new Error(error.message);
      return data.filter(x => x.signedUrl).map(x => [x.path, x.signedUrl]);
    },

    // ----- Écritures directes (en ligne uniquement) -----
    setVisible: (table, id, visible) => run(sb.from(table).update({ visible_client: visible }).eq('id', id).select('id')),
    createZone: (siteId, nom) => run(sb.from('zones').insert({ site_id: siteId, nom }).select('id')),
    sendMessage: (siteId, body) => run(sb.from('client_messages').insert({ site_id: siteId, body }).select('id')),

    // ----- Administration (direction) -----
    listUsers: () => run(sb.from('profiles').select('id,role,nom,email,telephone,actif').order('nom')),
    createSite: ({ nom, adresse, statut }) => run(sb.from('sites').insert({ nom, adresse: adresse || null, statut }).select('id,nom')),
    addMember: (siteId, userId, zoneId) => run(sb.from('site_members').insert({ site_id: siteId, user_id: userId, zone_id: zoneId || null }).select('user_id')),
    createUser: payload => callFunction({ action: 'create', ...payload }),
    newCode: userId => callFunction({ action: 'new_code', user_id: userId }),
    setActive: (userId, actif) => callFunction({ action: 'set_active', user_id: userId, actif }),
    updateProfile: (id, patch) => run(sb.from('profiles').update(patch).eq('id', id).select('id')),
    listMemberships: () => run(sb.from('site_members').select('site_id,user_id,sites(nom)')),
    unassign: (siteId, userId) => callFunction({ action: 'unassign', site_id: siteId, user_id: userId }),
    updateSite: (id, patch) => run(sb.from('sites').update(patch).eq('id', id).select('id')),
    setArchived: (table, id, archived) => run(sb.from(table).update({ archived }).eq('id', id).select('id')),
    updateReserve: (id, patch) => run(sb.from('reserves').update(patch).eq('id', id).select('id')),
    exportMyData: async uid => ({
      profil: await run(sb.from('profiles').select('nom,email,telephone,role').eq('id', uid)),
      pointages: await run(sb.from('time_entries').select('site_id,check_in_at,check_out_at').eq('user_id', uid)),
      rapports: await run(sb.from('daily_reports').select('site_id,report_date,travaux_realises,incidents').eq('author_id', uid)),
      reserves_assignees: await run(sb.from('reserves').select('site_id,description,statut,echeance').eq('assignee_id', uid))
    })
  };
}
