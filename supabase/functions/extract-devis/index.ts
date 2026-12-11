// Extraction d'un devis à partir d'un texte libre (liste collée) via l'API Claude.
// La clé ANTHROPIC_API_KEY reste côté serveur (secret Supabase), jamais dans le navigateur.
// Réservé au personnel actif (admin ou conducteur). Ne crée rien en base : renvoie des lignes
// que l'utilisateur vérifie avant d'enregistrer le devis.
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

const MAX_CHARS = 8000;
const SYSTEM = `Tu extrais les lignes d'un devis de construction à partir d'un texte libre (en français).
Réponds UNIQUEMENT par un objet JSON, sans texte autour, de la forme :
{"lignes":[{"designation":"...","unite":"...","qte":0,"pu":0}],"mo":[{"designation":"...","qte":0,"pu":0}],"non_reconnu":["..."]}
- lignes : matériaux, avec quantité et prix unitaire en dollars (nombres, point décimal).
- mo : prestations de main-d'œuvre explicitement demandées (ex. crépissage à 2 $ le m²). Sinon [].
- non_reconnu : phrases qui ne sont pas des articles. N'invente jamais un prix ou une quantité absents du texte ; dans ce cas, mets la ligne dans non_reconnu.`;

const num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) && n >= 0 ? n : null; };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return json({ error: "Méthode non autorisée" }, 405);

  // Vérification de l'appelant : compte actif et personnel.
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data: auth, error: authErr } = await admin.auth.getUser(token);
  if (authErr || !auth?.user) return json({ error: "Session invalide" }, 401);
  const { data: p } = await admin.from("profiles").select("role, actif").eq("id", auth.user.id).maybeSingle();
  if (!p?.actif || !["admin", "conducteur"].includes(p.role)) return json({ error: "Réservé au personnel" }, 403);

  const apiKey = Deno.env.get("ANTHROPIC_API_KEY");
  if (!apiKey) return json({ error: "Extraction IA non configurée (clé absente)" }, 503);

  let texte = "";
  try { texte = String((await req.json())?.texte ?? "").trim(); } catch { /* corps invalide */ }
  if (!texte) return json({ error: "Texte vide" }, 400);
  if (texte.length > MAX_CHARS) return json({ error: `Texte trop long (maximum ${MAX_CHARS} caractères)` }, 413);

  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": apiKey, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({
      model: "claude-haiku-5-5",
      max_tokens: 2000,
      system: SYSTEM,
      messages: [{ role: "user", content: texte }]
    })
  });
  if (!res.ok) return json({ error: `Service IA indisponible (${res.status})` }, 502);

  const out = await res.json();
  const brut = (out?.content ?? []).map((c: { text?: string }) => c.text ?? "").join("");
  let parsed: any;
  try { parsed = JSON.parse(brut.slice(brut.indexOf("{"), brut.lastIndexOf("}") + 1)); }
  catch { return json({ error: "Réponse IA illisible, saisissez les lignes à la main" }, 502); }

  const lignes = (parsed.lignes ?? [])
    .map((l: any) => ({ designation: String(l.designation ?? "").trim(), unite: String(l.unite ?? "").trim(), qte: num(l.qte), pu: num(l.pu) }))
    .filter((l: any) => l.designation && l.qte !== null && l.pu !== null);
  const mo = (parsed.mo ?? [])
    .map((l: any) => ({ designation: String(l.designation ?? "").trim(), qte: num(l.qte), pu: num(l.pu) }))
    .filter((l: any) => l.designation && l.qte !== null && l.pu !== null);
  const non = (parsed.non_reconnu ?? []).map((x: unknown) => String(x)).slice(0, 20);
  return json({ lignes, mo, non_reconnu: non });
});
