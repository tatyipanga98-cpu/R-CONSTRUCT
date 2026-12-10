// Gestion des comptes (création, nouveau code d'accès, activation) et premier démarrage.
// verify_jwt = false : le premier démarrage se fait sans compte. Toutes les autres actions
// vérifient ici que l'appelant est un administrateur actif.
// Les codes d'accès sont générés sans envoi d'e-mail : l'administrateur les remet à la personne
// (WhatsApp, SMS, en main propre). Ils sont à usage unique et expirent (réglage Supabase Auth).
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS"
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false, autoRefreshToken: false }
});

const ROLES = ["admin", "conducteur", "compagnon", "client", "sous_traitant"];
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

class Refus extends Error { constructor(msg: string, public status = 400) { super(msg); } }

async function accessCode(email: string): Promise<string> {
  const { data, error } = await admin.auth.admin.generateLink({ type: "magiclink", email });
  const otp = data?.properties?.email_otp;
  if (error || !otp) throw new Refus(error?.message ?? "Code d'accès indisponible", 500);
  return otp;
}

async function findAuthUserId(email: string): Promise<string | null> {
  for (let page = 1; page <= 20; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw new Refus(error.message, 500);
    const hit = data.users.find((u) => u.email?.toLowerCase() === email);
    if (hit) return hit.id;
    if (data.users.length < 1000) break;
  }
  return null;
}

async function ensureAuthUser(email: string): Promise<string> {
  const created = await admin.auth.admin.createUser({ email, email_confirm: true });
  if (created.data?.user) return created.data.user.id;
  const existing = await findAuthUserId(email);
  if (existing) return existing;
  throw new Refus(created.error?.message ?? "Création du compte impossible", 500);
}

async function callerAdminId(req: Request): Promise<string> {
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token) throw new Refus("Connexion requise", 401);
  const { data, error } = await admin.auth.getUser(token);
  if (error || !data.user) throw new Refus("Session invalide", 401);
  const { data: p } = await admin.from("profiles").select("id, role, actif").eq("id", data.user.id).maybeSingle();
  if (!p || !p.actif || p.role !== "admin") throw new Refus("Réservé à la direction", 403);
  return p.id;
}

async function audit(actor: string | null, action: string, entityId: string, payload: unknown) {
  await admin.from("audit_log").insert({ actor_id: actor, action, entity: "profiles", entity_id: entityId, payload });
}

function cleanText(v: unknown, max = 120): string {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}
function cleanEmail(v: unknown): string {
  const e = cleanText(v, 200).toLowerCase();
  if (!EMAIL.test(e)) throw new Refus("Adresse e-mail invalide");
  return e;
}

async function createProfile(email: string, nom: string, role: string, telephone: string | null) {
  const uid = await ensureAuthUser(email);
  const { data: existing } = await admin.from("profiles").select("id").eq("id", uid).maybeSingle();
  if (existing) throw new Refus("Ce compte existe déjà : demandez un nouveau code", 409);
  const { error } = await admin.from("profiles").insert({ id: uid, role, nom, email, telephone });
  if (error) throw new Refus(error.message, 500);
  return uid;
}

async function handle(req: Request): Promise<Response> {
  const body = await req.json().catch(() => ({}));
  const action = body?.action;

  if (action === "bootstrap") {
    const code = cleanText(body.code, 64).toUpperCase().replace(/[^A-Z0-9]/g, "");
    const email = cleanEmail(body.email);
    const nom = cleanText(body.nom);
    if (!nom) throw new Refus("Nom requis");
    const { data: ok, error } = await admin.rpc("bootstrap_check", { p_code: code });
    if (error) throw new Refus(error.message, 500);
    if (!ok) throw new Refus("Code de démarrage invalide ou déjà utilisé", 403);
    const uid = await createProfile(email, nom, "admin", null);
    await audit(uid, "bootstrap", uid, { email });
    return json({ user_id: uid, email, code: await accessCode(email) });
  }

  const actor = await callerAdminId(req);

  if (action === "create") {
    const email = cleanEmail(body.email);
    const nom = cleanText(body.nom);
    const role = cleanText(body.role, 20);
    const telephone = cleanText(body.telephone, 40) || null;
    if (!nom) throw new Refus("Nom requis");
    if (!ROLES.includes(role)) throw new Refus("Rôle inconnu");
    const siteIds: string[] = Array.isArray(body.site_ids) ? body.site_ids.filter((s: unknown) => typeof s === "string" && UUID.test(s)) : [];
    const zoneId = typeof body.zone_id === "string" && UUID.test(body.zone_id) ? body.zone_id : null;
    if (role !== "admin" && siteIds.length === 0) throw new Refus("Choisissez au moins un chantier");
    if (role === "sous_traitant" && (siteIds.length !== 1 || !zoneId)) throw new Refus("Un sous-traitant a un seul chantier et un lot (zone)");
    const uid = await createProfile(email, nom, role, telephone);
    if (siteIds.length) {
      const rows = siteIds.map((site_id) => ({ site_id, user_id: uid, zone_id: role === "sous_traitant" ? zoneId : null }));
      const { error } = await admin.from("site_members").insert(rows);
      if (error) throw new Refus("Compte créé mais affectation refusée : " + error.message, 500);
    }
    await audit(actor, "create_user", uid, { role, email });
    return json({ user_id: uid, email });
  }

  if (action === "new_code") {
    const userId = cleanText(body.user_id, 40);
    if (!UUID.test(userId)) throw new Refus("Utilisateur inconnu");
    const { data: p } = await admin.from("profiles").select("email, actif").eq("id", userId).maybeSingle();
    if (!p?.email) throw new Refus("Utilisateur inconnu", 404);
    if (!p.actif) throw new Refus("Compte désactivé", 409);
    await audit(actor, "new_code", userId, {});
    return json({ user_id: userId, email: p.email, code: await accessCode(p.email) });
  }

  if (action === "unassign") {
    const siteId = cleanText(body.site_id, 40);
    const userId = cleanText(body.user_id, 40);
    if (!UUID.test(siteId) || !UUID.test(userId)) throw new Refus("Requête invalide");
    if (userId === actor) throw new Refus("Vous ne pouvez pas vous retirer de votre propre chantier", 409);
    const { error } = await admin.from("site_members").delete().eq("site_id", siteId).eq("user_id", userId);
    if (error) throw new Refus(error.message, 500);
    await audit(actor, "unassign_user", userId, { site_id: siteId });
    return json({ site_id: siteId, user_id: userId });
  }

  if (action === "set_active") {
    const userId = cleanText(body.user_id, 40);
    if (!UUID.test(userId)) throw new Refus("Utilisateur inconnu");
    if (userId === actor) throw new Refus("Vous ne pouvez pas désactiver votre propre compte", 409);
    const actif = body.actif === true;
    const { error } = await admin.from("profiles").update({ actif }).eq("id", userId);
    if (error) throw new Refus(error.message, 500);
    await audit(actor, actif ? "reactivate_user" : "deactivate_user", userId, { actif });
    return json({ user_id: userId, actif });
  }

  throw new Refus("Action inconnue");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return json({ error: "Méthode non autorisée" }, 405);
  try {
    return await handle(req);
  } catch (e) {
    if (e instanceof Refus) return json({ error: e.message }, e.status);
    console.error(e);
    return json({ error: "Erreur serveur" }, 500);
  }
});
