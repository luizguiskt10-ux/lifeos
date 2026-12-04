// LZN DOT <-> LIFE OS. Autenticacao propria: pareamento por codigo de 8 letras (gerado pelo dono
// logado no app) e depois um token de aparelho (guardado so o hash SHA-256 no banco).
// Acoes (POST JSON): pair {code,name} | sync {day,apps,stats,ideas,videos,projects} | agenda {from,to}
// | sleep {lines} (Atalho do iPhone: uma linha por amostra "inicioISO|fimISO|valor")
import { createClient } from "npm:@supabase/supabase-js@2";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-device-token",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (o: unknown, status = 200) =>
  new Response(JSON.stringify(o), { status, headers: { ...CORS, "content-type": "application/json" } });
const clamp = (n: unknown) => Math.max(0, Math.min(86400, Math.round(Number(n) || 0)));
const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

async function sha256(s: string) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
}

function newToken() {
  const raw = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...raw)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "use POST" }, 405);
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json({ error: "json invalido" }, 400);
  }
  const action = body?.action;

  // ---------- pareamento ----------
  if (action === "pair") {
    const code = String(body.code ?? "").toUpperCase().replace(/[^A-Z2-9]/g, "");
    if (!/^[A-Z2-9]{8}$/.test(code)) return json({ error: "codigo invalido" }, 400);
    const now = new Date().toISOString();
    // marca o codigo como usado de forma atomica (so funciona uma vez e dentro da validade)
    const { data: used } = await db
      .from("dot_pairing_codes")
      .update({ used_at: now })
      .eq("code", code)
      .is("used_at", null)
      .gt("expires_at", now)
      .select("user_id");
    if (!used?.length) return json({ error: "codigo invalido, expirado ou ja usado" }, 400);
    const token = newToken();
    const { error } = await db.from("dot_devices").insert({
      user_id: used[0].user_id,
      name: str(body.name, 60) || "Mac",
      token_hash: await sha256(token),
    });
    if (error) return json({ error: "falha ao parear" }, 500);
    return json({ token });
  }

  // ---------- acoes do aparelho ----------
  const token = req.headers.get("x-device-token") ?? "";
  if (token.length < 20) return json({ error: "sem token" }, 401);
  const { data: dev } = await db.from("dot_devices").select("id,user_id").eq("token_hash", await sha256(token)).maybeSingle();
  if (!dev) return json({ error: "aparelho nao autorizado" }, 401);
  const uid = dev.user_id as string;
  await db.from("dot_devices").update({ last_seen_at: new Date().toISOString() }).eq("id", dev.id);

  if (action === "sync") {
    const day = String(body.day ?? "");
    if (!DAY.test(day)) return json({ error: "day invalido" }, 400);
    const ts = new Date().toISOString();

    const apps = (Array.isArray(body.apps) ? body.apps : []).slice(0, 300) as Record<string, unknown>[];
    const usage = apps
      .filter((a) => str(a?.app, 120))
      .map((a) => ({ user_id: uid, day, app: str(a.app, 120), category: str(a.category, 40) || "Outros", seconds: clamp(a.seconds), updated_at: ts }));
    if (usage.length) {
      const { error } = await db.from("app_usage").upsert(usage, { onConflict: "user_id,day,app" });
      if (error) return json({ error: "uso: " + error.message }, 500);
    }

    const st = (body.stats ?? {}) as Record<string, unknown>;
    await db.from("day_stats").upsert(
      { user_id: uid, day, active_seconds: clamp(st.active_seconds), longest_focus_seconds: clamp(st.longest_focus_seconds), updated_at: ts },
      { onConflict: "user_id,day" },
    );

    const ideas = ((Array.isArray(body.ideas) ? body.ideas : []).slice(0, 200) as Record<string, unknown>[])
      .filter((i) => str(i?.text, 2000) && str(i?.id, 80))
      .map((i) => ({ user_id: uid, body: str(i.text, 2000), source: "lzn-dot", external_id: str(i.id, 80), created_at: str(i.at, 40) || ts }));
    if (ideas.length) await db.from("ideas").upsert(ideas, { onConflict: "user_id,external_id", ignoreDuplicates: true });

    const videos = ((Array.isArray(body.videos) ? body.videos : []).slice(0, 200) as Record<string, unknown>[])
      .filter((v) => str(v?.name, 200) && str(v?.id, 80))
      .map((v) => ({ user_id: uid, name: str(v.name, 200), project: str(v.project, 200) || null, source: "lzn-dot", external_id: str(v.id, 80), created_at: str(v.at, 40) || ts }));
    if (videos.length) await db.from("videos").upsert(videos, { onConflict: "user_id,external_id", ignoreDuplicates: true });

    const projects = ((Array.isArray(body.projects) ? body.projects : []).slice(0, 100) as unknown[])
      .map((p) => str(p, 200)).filter(Boolean)
      .map((project) => ({ user_id: uid, day, project }));
    if (projects.length) await db.from("edit_projects").upsert(projects, { onConflict: "user_id,day,project", ignoreDuplicates: true });

    return json({ ok: true });
  }

  if (action === "agenda") {
    const from = str(body.from, 40), to = str(body.to, 40);
    if (!from || !to || isNaN(Date.parse(from)) || isNaN(Date.parse(to))) return json({ error: "intervalo invalido" }, 400);
    const { data, error } = await db
      .from("plan_items")
      .select("id,title,starts_at,ends_at,deadline_at,is_fixed,done_at,day_plans!inner(status)")
      .eq("user_id", uid)
      .eq("day_plans.status", "aprovado")
      .gte("starts_at", from)
      .lt("starts_at", to)
      .order("starts_at");
    if (error) return json({ error: "agenda: " + error.message }, 500);
    return json({ items: (data ?? []).map(({ day_plans: _p, ...i }) => i) });
  }

  if (action === "sleep") {
    const r = sleepFrom(String(body.lines ?? ""));
    if (!r) return json({ error: "nenhum sono encontrado nas últimas 24 h" }, 400);
    const note = "iPhone (Saúde)";
    await db.from("health_logs").delete().eq("user_id", uid).eq("kind", "sono").eq("log_date", r.day).eq("note", note);
    const { error } = await db.from("health_logs").insert({ user_id: uid, kind: "sono", value: r.hours, log_date: r.day, note });
    if (error) return json({ error: "sono: " + error.message }, 500);
    return json({ ok: true, day: r.day, hours: r.hours, msg: `Sono de ${r.hours} h salvo no LIFE OS` });
  }

  return json({ error: "acao desconhecida" }, 400);
});

// ---------- sono vindo do Atalho ----------
// Cada linha: inicio|fim|valor (datas ISO 8601). Usa "dormindo" (núcleo/profundo/REM); se só houver
// "na cama" (iPhone sem relógio), usa esse. Junta sobreposições e pega a última noite (pausas < 3 h).
export function sleepFrom(text: string, tz = "America/Sao_Paulo") {
  const rows = text.split(/\r?\n/).map((l) => l.split("|").map((x) => x.trim())).filter((p) => p.length >= 2)
    .map(([a, b, v = ""]) => ({ s: Date.parse(a), e: Date.parse(b), v: v.toLowerCase() }))
    .filter((r) => r.s < r.e && r.e - r.s < 16 * 3600e3);
  const awake = (v: string) => /acordad|awake/.test(v);
  const inBed = (v: string) => /cama|in ?bed/.test(v);
  let use = rows.filter((r) => !awake(r.v) && !inBed(r.v));
  if (!use.length) use = rows.filter((r) => inBed(r.v));
  if (!use.length) return null;
  use.sort((x, y) => x.s - y.s);
  const merged: { s: number; e: number }[] = [];
  for (const r of use) {
    const m = merged[merged.length - 1];
    if (m && r.s <= m.e) m.e = Math.max(m.e, r.e); else merged.push({ s: r.s, e: r.e });
  }
  const nights: { s: number; e: number }[][] = [];
  for (const m of merged) {
    const n = nights[nights.length - 1];
    if (n && m.s - n[n.length - 1].e < 3 * 3600e3) n.push(m); else nights.push([m]);
  }
  const last = nights[nights.length - 1];
  const ms = last.reduce((t, m) => t + (m.e - m.s), 0);
  const hours = Math.round((ms / 3600e3) * 10) / 10;
  if (hours <= 0 || hours > 24) return null;
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(last[last.length - 1].e));
  return { day, hours };
}
