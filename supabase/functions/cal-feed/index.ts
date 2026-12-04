// CAL-FEED — lê o calendário do iPhone (link .ics do iCloud ou Google) e devolve os eventos de um período.
// O navegador não consegue baixar o .ics direto (bloqueio de CORS), então a função faz isso no servidor.
// Só aceita links de calendário conhecidos, para não virar um proxy aberto.

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const HOSTS = [/(^|\.)icloud\.com$/i, /^calendar\.google\.com$/i, /(^|\.)outlook\.(live|office365)\.com$/i, /^outlook\.office\.com$/i];
const DEFAULT_TZ = "America/Sao_Paulo";
const DAY = 86400000;

// ---------- fuso horário ----------
function tzOffset(utcMs: number, tz: string): number { // quanto o fuso está à frente do UTC, em ms
  try {
    const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
      .formatToParts(new Date(utcMs)).map((x) => [x.type, x.value]));
    return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - utcMs;
  } catch { return tzOffset(utcMs, DEFAULT_TZ); }
}
function wallToUtc(w: number, tz: string): number { // w = horário "de parede" codificado como se fosse UTC
  let t = w - tzOffset(w, tz);
  t = w - tzOffset(t, tz);
  return t;
}

// ---------- leitura do .ics ----------
type Prop = { name: string; params: Record<string, string>; value: string };
function parseProps(block: string[]): Prop[] {
  return block.map((line) => {
    const i = line.indexOf(":"); if (i < 0) return null;
    const head = line.slice(0, i), value = line.slice(i + 1);
    const [name, ...ps] = head.split(";");
    const params: Record<string, string> = {};
    ps.forEach((p) => { const [k, v] = p.split("="); if (k && v) params[k.toUpperCase()] = v.replace(/^"|"$/g, ""); });
    return { name: name.toUpperCase(), params, value };
  }).filter(Boolean) as Prop[];
}
const unescape = (s: string) => s.replace(/\\n/gi, " ").replace(/\\([,;\\])/g, "$1").trim();

// devolve { wall: ms "de parede", utc: ms real, allDay }
function parseDT(p: Prop | undefined, calTz: string) {
  if (!p) return null;
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec(p.value.trim());
  if (!m) return null;
  const wall = Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0));
  if (!m[4] || p.params.VALUE === "DATE") return { wall, utc: wall, allDay: true, tz: calTz };
  if (m[7]) return { wall: wall + tzOffset(wall, calTz), utc: wall, allDay: false, tz: calTz };
  const tz = p.params.TZID || calTz;
  return { wall, utc: wallToUtc(wall, tz), allDay: false, tz };
}
function parseDuration(v?: string): number | null {
  if (!v) return null;
  const m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(v.trim());
  if (!m) return null;
  return ((+(m[2] || 0) * 7 + +(m[3] || 0)) * DAY + +(m[4] || 0) * 3600000 + +(m[5] || 0) * 60000 + +(m[6] || 0) * 1000) * (m[1] === "-" ? -1 : 1);
}

const WD: Record<string, number> = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };
// gera os inícios (horário de parede) de um evento repetido, até 'untilWall'
function expand(startWall: number, rule: Record<string, string>, untilWall: number): number[] {
  const freq = rule.FREQ, interval = Math.max(1, +(rule.INTERVAL || 1)), count = rule.COUNT ? +rule.COUNT : Infinity;
  let until = untilWall;
  if (rule.UNTIL) { const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2}))?/.exec(rule.UNTIL); if (m) until = Math.min(until, Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 23), +(m[5] || 59), +(m[6] || 59))); }
  const out: number[] = [];
  const s = new Date(startWall), tod = startWall % DAY;
  const byday = (rule.BYDAY || "").split(",").map((d) => WD[d.replace(/^[+-]?\d+/, "")]).filter((d) => d != null);
  let n = 0;
  const push = (t: number) => { if (t >= startWall && t <= until && n < count) { out.push(t); n++; } };
  if (freq === "DAILY") { for (let t = startWall; t <= until && n < count && out.length < 3000; t += interval * DAY) push(t); }
  else if (freq === "WEEKLY") {
    const days = byday.length ? byday : [s.getUTCDay()];
    const week0 = startWall - s.getUTCDay() * DAY - tod;
    for (let w = week0; w <= until && n < count && out.length < 3000; w += interval * 7 * DAY) [...days].sort().forEach((d) => push(w + d * DAY + tod));
  } else if (freq === "MONTHLY" || freq === "YEARLY") {
    for (let k = 0; n < count && out.length < 3000; k += interval) {
      const t = freq === "MONTHLY"
        ? Date.UTC(s.getUTCFullYear(), s.getUTCMonth() + k, s.getUTCDate()) + tod
        : Date.UTC(s.getUTCFullYear() + k, s.getUTCMonth(), s.getUTCDate()) + tod;
      if (t > until) break;
      if (new Date(t).getUTCDate() === s.getUTCDate()) push(t); // pula meses sem o dia (ex.: 31)
    }
  } else push(startWall);
  return out;
}

type Ev = { uid: string; title: string; start: string; end: string; allDay: boolean };
function eventsIn(ics: string, fromMs: number, toMs: number): Ev[] {
  const lines = ics.replace(/\r\n/g, "\n").replace(/\n[ \t]/g, "").split("\n");
  const calTz = (lines.find((l) => l.startsWith("X-WR-TIMEZONE:")) || "").slice(14).trim() || DEFAULT_TZ;
  const blocks: string[][] = []; let cur: string[] | null = null;
  for (const l of lines) { if (l === "BEGIN:VEVENT") cur = []; else if (l === "END:VEVENT") { if (cur) blocks.push(cur); cur = null; } else if (cur) cur.push(l); }

  const overrides = new Set<string>(); // uid|horário substituído
  const out: Ev[] = [];
  const events = blocks.map(parseProps);
  for (const ps of events) {
    const rid = ps.find((p) => p.name === "RECURRENCE-ID"), uid = ps.find((p) => p.name === "UID")?.value || "";
    if (rid) { const r = parseDT(rid, calTz); if (r) overrides.add(uid + "|" + r.utc); }
  }
  for (const ps of events) {
    const get = (n: string) => ps.find((p) => p.name === n);
    if ((get("STATUS")?.value || "").toUpperCase() === "CANCELLED") continue;
    const uid = get("UID")?.value || crypto.randomUUID();
    const st = parseDT(get("DTSTART"), calTz); if (!st) continue;
    const en = parseDT(get("DTEND"), calTz);
    const dur = en ? en.wall - st.wall : parseDuration(get("DURATION")?.value) ?? (st.allDay ? DAY : 0);
    const title = unescape(get("SUMMARY")?.value || "(sem título)").slice(0, 120);
    const ex = new Set(ps.filter((p) => p.name === "EXDATE").flatMap((p) => p.value.split(",").map((v) => parseDT({ ...p, value: v }, calTz)?.utc)));
    const rrule = get("RRULE"), isOverride = !!get("RECURRENCE-ID");
    const fromWall = fromMs + tzOffset(fromMs, st.tz) - Math.max(dur, 0), toWall = toMs + tzOffset(toMs, st.tz);
    const starts = rrule && !isOverride
      ? expand(st.wall, Object.fromEntries(rrule.value.split(";").map((kv) => kv.split("=")).map(([k, v]) => [k.toUpperCase(), v])), toWall)
      : [st.wall];
    for (const w of starts) {
      if (w < fromWall || w > toWall) continue;
      const s = st.allDay ? w : wallToUtc(w, st.tz), e = st.allDay ? w + dur : wallToUtc(w + dur, st.tz);
      if (ex.has(s) || (!isOverride && rrule && overrides.has(uid + "|" + s))) continue;
      if (!st.allDay && (e <= fromMs || s >= toMs)) continue;
      if (st.allDay && (w + dur <= fromMs + tzOffset(fromMs, st.tz) || w >= toWall)) continue;
      out.push({ uid, title, start: new Date(s).toISOString(), end: new Date(e).toISOString(), allDay: st.allDay });
      if (out.length > 500) break;
    }
  }
  return out.sort((a, b) => a.start.localeCompare(b.start));
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "method" }, 405);
  let body: { url?: string; from?: string; to?: string };
  try { body = await req.json(); } catch { return json({ error: "json" }, 400); }
  let url: URL;
  try { url = new URL(String(body.url || "").trim().replace(/^webcals?:\/\//i, "https://")); } catch { return json({ error: "link inválido" }, 400); }
  if (url.protocol !== "https:" || !HOSTS.some((h) => h.test(url.hostname))) return json({ error: "use o link do iCloud ou do Google Agenda" }, 400);
  const from = Date.parse(body.from || ""), to = Date.parse(body.to || "");
  if (!(from < to) || to - from > 40 * DAY) return json({ error: "período inválido" }, 400);
  try {
    const r = await fetch(url, { headers: { "User-Agent": "LIFE-OS-cal/1.0", Accept: "text/calendar,*/*" }, redirect: "follow" });
    if (!r.ok) return json({ error: `calendário respondeu ${r.status}` }, 502);
    const text = await r.text();
    if (!text.includes("BEGIN:VCALENDAR")) return json({ error: "o link não é de um calendário" }, 502);
    return json({ events: eventsIn(text.slice(0, 5_000_000), from, to) });
  } catch (e) {
    console.error("cal-feed", (e as Error).message);
    return json({ error: "não consegui ler o calendário" }, 502);
  }
});
