// Iron Code Fitness — server.
// One function handles three things:
//   ?r=bot    — Telegram webhook (messages and button presses)
//   ?r=cron   — runs every 15 minutes: builds the schedule, sends reminders
//   ?r=setup  — connects the bot to this server (run once after the token is saved)
//   otherwise — the app API (POST JSON {action, ...})
import { createClient } from "npm:@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const BOT_TOKEN = Deno.env.get("TELEGRAM_BOT_TOKEN") ?? "";
const db = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });
const FN_URL = `${SUPABASE_URL}/functions/v1/app`;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "content-type, apikey, authorization, x-session, x-init-data",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
};
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { ...CORS, "Content-Type": "application/json" } });

class HttpError extends Error {
  constructor(public status: number, msg: string) { super(msg); }
}
const fail = (status: number, msg: string): never => { throw new HttpError(status, msg); };

async function q<T = any>(p: PromiseLike<{ data: T; error: any }>): Promise<T> {
  const { data, error } = await p;
  if (error) throw new Error(error.message);
  return data;
}

// ---------- dates (Europe/Madrid) ----------
const TZ = "Europe/Madrid";
function madridNow() {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    }).formatToParts(new Date()).map((p) => [p.type, p.value]),
  );
  const date = `${parts.year}-${parts.month}-${parts.day}`;
  return { date, time: `${parts.hour}:${parts.minute}`, hour: Number(parts.hour) };
}
function addDays(d: string, n: number) {
  const x = new Date(d + "T12:00:00Z");
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
}
function weekdayOf(d: string) {
  const w = new Date(d + "T12:00:00Z").getUTCDay();
  return w === 0 ? 7 : w;
}
const monthOf = (d: string) => d.slice(0, 7);
function nextMonth(m: string) {
  const [y, mo] = m.split("-").map(Number);
  return mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, "0")}`;
}
const MONTHS = ["январь", "февраль", "март", "апрель", "май", "июнь", "июль", "август", "сентябрь", "октябрь", "ноябрь", "декабрь"];
const MONTHS_GEN = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"];
const DOW = ["", "понедельник", "вторник", "среда", "четверг", "пятница", "суббота", "воскресенье"];
const DOW_SHORT = ["", "Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];
const monthName = (m: string) => MONTHS[Number(m.slice(5, 7)) - 1];
function humanDay(d: string) {
  return `${DOW[weekdayOf(d)]}, ${Number(d.slice(8, 10))} ${MONTHS_GEN[Number(d.slice(5, 7)) - 1]}`;
}
function billingMonth(today: string) {
  // Payment collected at the end of a month is for the next month.
  return Number(today.slice(8, 10)) >= 20 ? nextMonth(monthOf(today)) : monthOf(today);
}

// ---------- settings & prices ----------
async function getSettings() {
  return await q(db.from("settings").select("*").eq("id", 1).single());
}
function priceOf(c: any, prices: any) {
  if (c.tariff === "free" || c.tariff === "trial" || c.tariff === "none") return 0;
  // A personal price set by the trainer replaces the tariff price; nutrition is a separate monthly add-on on top.
  let base = 0;
  if (c.custom_price !== null && c.custom_price !== undefined) base = Number(c.custom_price) || 0;
  else if (c.tariff === "pack") base = c.pack_size === 8 ? prices.pack8 : prices.pack12;
  else base = prices[c.tariff] ?? 0;
  return base + (c.nutrition ? prices.nutrition : 0);
}
const TARIFF_LABEL: Record<string, string> = { "1x": "1 р/нед", "2x": "2 р/нед", "3x": "3 р/нед", online: "Онлайн", pack: "Пакет", free: "Бесплатно", trial: "Новичок", none: "Без абонемента" };
const isMonthly = (c: any) => c.tariff === "1x" || c.tariff === "2x" || c.tariff === "3x" || c.tariff === "online";
// Month ("YYYY-MM") up to which a client has paid without gaps, counting from the current month.
// If the current month is not paid, the latest paid month before it (so the client shows as unpaid).
async function paidUntilMap(clientIds?: number[]) {
  let pq = db.from("payments").select("client_id, period").not("period", "like", "pack:%");
  if (clientIds) pq = pq.in("client_id", clientIds);
  const rows = await q(pq);
  const cur = monthOf(madridNow().date);
  const sets = new Map<number, Set<string>>();
  for (const r of rows as any[]) { const st = sets.get(r.client_id) ?? new Set<string>(); st.add(r.period); sets.set(r.client_id, st); }
  const m = new Map<number, string>();
  for (const [cid, st] of sets) {
    if (st.has(cur)) { let x = cur; while (st.has(nextMonth(x))) x = nextMonth(x); m.set(cid, x); continue; }
    const before = [...st].filter((p) => p < cur).sort().pop();
    if (before) m.set(cid, before);
  }
  return m;
}
function payState(c: any, paidUntil: string | undefined, today: string) {
  // ok | soon | expired | none(free)
  const cur = monthOf(today);
  if (c.tariff === "free" || c.tariff === "trial" || c.tariff === "none") return { state: "none", label: TARIFF_LABEL[c.tariff] };
  if (c.tariff === "pack") {
    if (c.pack_left <= 0) return { state: "expired", label: "пакет закончился" };
    if (c.pack_left <= 1) return { state: "soon", label: `${c.pack_left} трен.` };
    return { state: "ok", label: `осталось ${c.pack_left}` };
  }
  if (!paidUntil || paidUntil < cur) return { state: "expired", label: "не оплачено", until: paidUntil ?? null };
  const lastDay = new Date(Date.UTC(Number(cur.slice(0, 4)), Number(cur.slice(5, 7)), 0)).getUTCDate();
  const left = lastDay - Number(today.slice(8, 10));
  if (paidUntil === cur && left <= 7) return { state: "soon", label: left === 0 ? "сегодня" : `${left} дн`, until: paidUntil };
  return { state: "ok", label: monthName(paidUntil), until: paidUntil };
}
function tariffText(c: any) {
  const t = c.tariff === "pack" ? `Пакет ${c.pack_size} трен.` : TARIFF_LABEL[c.tariff];
  return t + (c.nutrition ? " + питание" : "");
}

// ---------- telegram ----------
async function tg(method: string, payload: Record<string, unknown>) {
  if (!BOT_TOKEN) return null;
  const r = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/${method}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
  });
  const j = await r.json().catch(() => null);
  if (!j?.ok) console.log("telegram error", method, JSON.stringify(j));
  return j;
}
function appButton(settings: any, text = "Открыть приложение") {
  return { inline_keyboard: [[{ text, web_app: { url: settings.app_url } }]] };
}
// «Уведомления» switch in the trainer's settings: while off, the bot sends nothing on its own (to clients or to the trainer).
async function paused() { const s = await getSettings(); return !!s.notify_paused; }
async function sendToClient(client: any, text: string, kind: string, extra: Record<string, unknown> = {}) {
  await db.from("notifications").insert({ client_id: client.id, kind, text });
  if (client.tg_id && !(await paused())) await tg("sendMessage", { chat_id: client.tg_id, text, ...extra });
}
async function sendToTrainer(text: string, extra: Record<string, unknown> = {}) {
  const s = await getSettings();
  if (s.trainer_tg_id && !s.notify_paused) await tg("sendMessage", { chat_id: s.trainer_tg_id, text, ...extra });
}
function attendButtons(pid: number) {
  return { inline_keyboard: [[{ text: "Не приду", callback_data: `att:${pid}:no` }]] };
}

// ---------- auth ----------
function randomToken(bytes = 24) {
  const a = new Uint8Array(bytes);
  crypto.getRandomValues(a);
  return Array.from(a, (b) => b.toString(16).padStart(2, "0")).join("");
}
async function hmac(key: ArrayBuffer | Uint8Array, data: string) {
  const k = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(data)));
}
async function verifyInitData(initData: string): Promise<number | null> {
  if (!BOT_TOKEN || !initData) return null;
  const params = new URLSearchParams(initData);
  const hash = params.get("hash");
  if (!hash) return null;
  params.delete("hash");
  const check = [...params.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${k}=${v}`).join("\n");
  const secret = await hmac(new TextEncoder().encode("WebAppData"), BOT_TOKEN);
  const sig = Array.from(await hmac(secret, check), (b) => b.toString(16).padStart(2, "0")).join("");
  if (sig !== hash) return null;
  const authDate = Number(params.get("auth_date") ?? 0);
  if (Date.now() / 1000 - authDate > 7 * 24 * 3600) return null;
  try { return Number(JSON.parse(params.get("user") ?? "{}").id) || null; } catch { return null; }
}
async function newSession(tgId: number) {
  const token = randomToken();
  await q(db.from("app_sessions").insert({ token, tg_id: tgId }));
  return token;
}

// ---------- schedule ----------
async function getOrCreateTraining(day: string, time: string) {
  const found = await q(db.from("trainings").select("id").eq("day", day).eq("time", time).maybeSingle());
  if (found) return found.id as number;
  const { data, error } = await db.from("trainings").insert({ day, time }).select("id").single();
  if (error) { // created at the same moment by another request
    const again = await q(db.from("trainings").select("id").eq("day", day).eq("time", time).single());
    return again.id as number;
  }
  return data.id as number;
}

// Create trainings from the weekly rules for the coming weeks. Existing rows are never overwritten,
// so a cancelled or moved training stays cancelled/moved.
async function ensureSchedule(onlyClientId?: number) {
  const today = madridNow().date;
  let rq = db.from("schedule_rules").select("client_id, weekday, time, valid_from, clients!inner(status, away, away_from, away_until, tariff)")
    .eq("clients.status", "active").neq("clients.tariff", "online");
  if (onlyClientId) rq = rq.eq("client_id", onlyClientId);
  const rules = await q(rq);
  for (let i = 0; i < 28; i++) {
    const day = addDays(today, i);
    const wd = weekdayOf(day);
    for (const r of rules.filter((r: any) => r.weekday === wd && (!r.valid_from || r.valid_from <= day))) {
      const c = r.clients;
      if (c.away && !c.away_until) continue; // away with no end date: nothing is planned until the trainer returns them
      const off = inAway(c, day);
      const tid = await getOrCreateTraining(day, r.time);
      await db.from("participations").upsert(
        { training_id: tid, client_id: r.client_id, status: off ? "away" : "planned", source: "rule" },
        { onConflict: "training_id,client_id", ignoreDuplicates: true },
      );
    }
  }
}

// Is this day inside the client's away dates?
function inAway(c: any, day: string) {
  return !!(c.away_until && day <= c.away_until && (!c.away_from || day >= c.away_from));
}
const MON_SHORT = ["янв", "фев", "мар", "апр", "мая", "июн", "июл", "авг", "сен", "окт", "ноя", "дек"];
function dShort(d: string) { return `${Number(d.slice(8, 10))} ${MON_SHORT[Number(d.slice(5, 7)) - 1]}`; }
function awayNote(from: string, until: string) { return `с ${dShort(from)} по ${dShort(until)}`; }

// Remove future rule-made trainings that no longer match the client's rules.
async function pruneFuture(clientId: number, fromDay?: string) {
  const today = fromDay && fromDay > madridNow().date ? fromDay : madridNow().date;
  const rules = await q(db.from("schedule_rules").select("weekday, time, valid_from").eq("client_id", clientId));
  const parts = await q(db.from("participations").select("id, source, status, trainings!inner(day, time)")
    .eq("client_id", clientId).eq("source", "rule").eq("status", "planned").gte("trainings.day", today));
  const drop = parts.filter((p: any) =>
    !rules.some((r: any) => r.weekday === weekdayOf(p.trainings.day) && r.time === p.trainings.time && (!r.valid_from || r.valid_from <= p.trainings.day))
  ).map((p: any) => p.id);
  if (drop.length) await q(db.from("participations").delete().in("id", drop));
}

async function clientTrainings(clientId: number, from: string, to: string, statuses: string[] = ["planned", "done"]) {
  const rows = await q(db.from("participations")
    .select("id, status, attendance, training_id, trainings!inner(day, time)")
    .eq("client_id", clientId).in("status", statuses)
    .gte("trainings.day", from).lte("trainings.day", to));
  return rows.map((r: any) => ({ id: r.id, status: r.status, attendance: r.attendance, training_id: r.training_id, day: r.trainings.day, time: r.trainings.time }))
    .sort((a: any, b: any) => (a.day + a.time).localeCompare(b.day + b.time));
}

// Is this training the last one of the month that the client will attend?
async function isLastOfMonth(clientId: number, day: string, time: string) {
  const m = monthOf(day);
  const list = await clientTrainings(clientId, `${m}-01`, `${m}-31`);
  const attended = list.filter((t: any) => t.attendance !== "no");
  const last = attended[attended.length - 1];
  return !!last && last.day === day && last.time === time;
}
async function isPaid(clientId: number, period: string) {
  const rows = await q(db.from("payments").select("id").eq("client_id", clientId).eq("period", period).limit(1));
  return rows.length > 0;
}

// Payment line for a client on a given training day, or "".
async function paymentNote(client: any, day: string, time: string, prices: any) {
  if (client.tariff === "1x" || client.tariff === "2x" || client.tariff === "3x") {
    const next = nextMonth(monthOf(day));
    if (await isLastOfMonth(client.id, day, time) && !(await isPaid(client.id, next))) {
      return `Сегодня оплата абонемента за ${monthName(next)}.`;
    }
  }
  if (client.tariff === "pack" && client.pack_left <= 1) {
    return `Сегодня последняя тренировка пакета. Оплата нового пакета.`;
  }
  return "";
}

function startedAlready(day: string, time: string) {
  const now = madridNow();
  return day < now.date || (day === now.date && time <= now.time);
}
// Mark a training as held; a pack loses one training (only once).
async function markDone(pid: number) {
  const p = await q(db.from("participations").select("id, client_id, counted, clients!inner(tariff, pack_left)").eq("id", pid).single());
  await q(db.from("participations").update({ status: "done", attendance: null, counted: true }).eq("id", p.id));
  if (p.clients.tariff === "pack" && !p.counted) {
    await db.from("clients").update({ pack_left: Math.max(0, p.clients.pack_left - 1) }).eq("id", p.client_id);
  }
}

async function once(key: string) {
  const { error } = await db.from("sent_log").insert({ key });
  return !error;
}

// ---------- cron ----------
async function runCron() {
  const s = await getSettings();
  const now = madridNow();
  const today = now.date;
  const tomorrow = addDays(today, 1);

  // Away periods: switch on when they start, end the day after the last day.
  const awayDated = await q(db.from("clients").select("id, name, away, away_from, away_until").not("away_until", "is", null).eq("status", "active"));
  for (const c of awayDated as any[]) {
    if (c.away_until < today) {
      await q(db.from("clients").update({ away: false, away_from: null, away_until: null, away_note: null, away_reason: null }).eq("id", c.id));
      const back = await q(db.from("participations").select("id, trainings!inner(day)").eq("client_id", c.id).eq("status", "away").gte("trainings.day", today));
      if (back.length) await q(db.from("participations").update({ status: "planned" }).in("id", back.map((p: any) => p.id)));
    } else if (!c.away && (!c.away_from || c.away_from <= today)) {
      await q(db.from("clients").update({ away: true }).eq("id", c.id));
    }
    if (c.away_until === today && now.hour >= 9 && (await once(`awayend:${c.id}:${today}`))) {
      await sendToTrainer(`${c.name} — сегодня последний день отсутствия. С завтрашнего дня снова в расписании.`, { reply_markup: appButton(s, "Открыть расписание") });
    }
  }

  if (await once(`schedule:${today}:${now.hour}`)) await ensureSchedule();

  // Trainings that have passed (1 hour after start) become "done"; packs are counted down.
  const past = await q(db.from("participations")
    .select("id, client_id, attendance, counted, trainings!inner(day, time), clients!inner(tariff, pack_left)")
    .eq("status", "planned").lte("trainings.day", today));
  const nowMin = now.hour * 60 + Number(now.time.slice(3));
  for (const p of past as any[]) {
    const [h, m] = p.trainings.time.split(":").map(Number);
    const passed = p.trainings.day < today || h * 60 + m + 60 <= nowMin;
    if (!passed) continue;
    if (p.attendance === "no") { await db.from("participations").update({ status: "cancelled" }).eq("id", p.id); continue; }
    await db.from("participations").update({ status: "done", counted: true }).eq("id", p.id);
    if (p.clients.tariff === "pack" && !p.counted) {
      await db.from("clients").update({ pack_left: Math.max(0, p.clients.pack_left - 1) }).eq("id", p.client_id);
    }
  }

  const listFor = async (day: string) =>
    (await q(db.from("participations")
      .select("id, attendance, client_id, trainings!inner(day, time), clients!inner(*)")
      .eq("status", "planned").eq("trainings.day", day).eq("clients.status", "active").eq("clients.is_self", false)))
      .sort((a: any, b: any) => a.trainings.time.localeCompare(b.trainings.time));

  // While notifications are switched off, no reminders are made at all (nothing piles up to be sent later).
  if (s.notify_paused) {
    await db.from("login_codes").delete().lt("created_at", new Date(Date.now() - 3600_000).toISOString());
    return { ok: true, paused: true };
  }
  // Morning: "today" reminders with the payment note.
  if (now.hour >= 8 && now.hour < 13) {
    for (const p of await listFor(today) as any[]) {
      if (p.attendance === "no" || !p.clients.tg_id) continue;
      if (!(await once(`morn:${p.id}`))) continue;
      const pay = await paymentNote(p.clients, today, p.trainings.time, s.prices);
      const text = `Сегодня тренировка в ${p.trainings.time}.\nЕсли не сможешь прийти — нажми «Не приду». Если придёшь — ничего нажимать не нужно.` + (pay ? `\n\n${pay}` : "");
      await sendToClient(p.clients, text, pay ? "payment" : "training", { reply_markup: attendButtons(p.id) });
    }
  }
  // Evening: "tomorrow" reminders to clients.
  if (now.hour >= 18 && now.hour < 23) {
    for (const p of await listFor(tomorrow) as any[]) {
      if (p.attendance === "no" || !p.clients.tg_id) continue;
      if (!(await once(`eve:${p.id}`))) continue;
      await sendToClient(p.clients, `Завтра тренировка: ${humanDay(tomorrow)} в ${p.trainings.time}.\nЕсли не сможешь прийти — нажми «Не приду». Если придёшь — ничего нажимать не нужно.`, "training",
        { reply_markup: attendButtons(p.id) });
    }
  }
  // Evening: tomorrow's list to the trainer.
  if (now.hour >= 20 && now.hour < 23 && s.trainer_tg_id && (await once(`trainer:${tomorrow}`))) {
    const list = await listFor(tomorrow) as any[];
    const byTime = new Map<string, string[]>();
    const payToday: string[] = [];
    for (const p of list) {
      if (p.attendance === "no") continue;
      const arr = byTime.get(p.trainings.time) ?? [];
      arr.push(p.clients.name);
      byTime.set(p.trainings.time, arr);
      if (await paymentNote(p.clients, tomorrow, p.trainings.time, s.prices)) payToday.push(p.clients.name);
    }
    let text = byTime.size
      ? `Завтра, ${humanDay(tomorrow)} — тренировок: ${byTime.size}\n\n` +
        [...byTime.entries()].map(([t, n]) => `${t} — ${n.join(" + ")}${n.length > 1 ? " (группа)" : ""}`).join("\n")
      : `Завтра, ${humanDay(tomorrow)}, тренировок нет.`;
    if (payToday.length) text += `\n\nОплата завтра: ${payToday.join(", ")}`;
    await tg("sendMessage", { chat_id: s.trainer_tg_id, text, reply_markup: appButton(s, "Открыть расписание") });
  }
  // Online clients: reminder on the last day of the month.
  if (now.hour >= 10 && addDays(today, 1).slice(0, 7) !== today.slice(0, 7)) {
    const period = nextMonth(monthOf(today));
    const online = await q(db.from("clients").select("*").eq("status", "active").eq("tariff", "online"));
    for (const c of online as any[]) {
      if (await isPaid(c.id, period) || !(await once(`online:${c.id}:${period}`))) continue;
      await sendToClient(c, `Сегодня оплата за ${monthName(period)}.`, "payment");
    }
  }
  // Old login codes.
  await db.from("login_codes").delete().lt("created_at", new Date(Date.now() - 3600_000).toISOString());
  return { ok: true };
}

// ---------- bot ----------
async function handleBot(update: any) {
  const s = await getSettings();
  if (update.callback_query) {
    const cq = update.callback_query;
    const [kind, pidStr, val] = String(cq.data ?? "").split(":");
    if (kind === "att" && val === "no" && cq.message) {
      // Ask first: «Точно не придёшь?»
      const p = await q(db.from("participations").select("id, status, trainings!inner(day, time), clients!inner(tg_id)").eq("id", Number(pidStr)).maybeSingle());
      await tg("answerCallbackQuery", { callback_query_id: cq.id });
      if (!p || p.clients.tg_id !== cq.from.id) return;
      if (p.status !== "planned") { await tg("sendMessage", { chat_id: cq.message.chat.id, text: "Эта тренировка уже прошла или отменена" }); return; }
      await tg("sendMessage", {
        chat_id: cq.message.chat.id, text: `Точно не придёшь?\n${humanDay(p.trainings.day)}, ${p.trainings.time}`,
        reply_markup: { inline_keyboard: [[{ text: "Да, не приду", callback_data: `attc:${pidStr}:${cq.message.message_id}` }, { text: "Нет", callback_data: `attx:${pidStr}` }]] },
      });
    } else if (kind === "attx") {
      await tg("answerCallbackQuery", { callback_query_id: cq.id });
      if (cq.message) await tg("deleteMessage", { chat_id: cq.message.chat.id, message_id: cq.message.message_id });
    } else if (kind === "attc") {
      const res = await setAttendance(cq.from.id, Number(pidStr), "no");
      await tg("answerCallbackQuery", { callback_query_id: cq.id });
      if (cq.message) {
        await tg("deleteMessage", { chat_id: cq.message.chat.id, message_id: cq.message.message_id });
        if (res.ok && Number(val)) await tg("editMessageReplyMarkup", { chat_id: cq.message.chat.id, message_id: Number(val), reply_markup: { inline_keyboard: [] } });
        await tg("sendMessage", { chat_id: cq.message.chat.id, text: res.message, ...(res.ok ? { reply_markup: changedMindButton(Number(pidStr)) } : {}) });
      }
    } else if (kind === "att" && (val === "yes" || val === "no")) {
      const res = await setAttendance(cq.from.id, Number(pidStr), val);
      await tg("answerCallbackQuery", { callback_query_id: cq.id, text: res.message });
      if (res.ok && cq.message) {
        await tg("editMessageReplyMarkup", { chat_id: cq.message.chat.id, message_id: cq.message.message_id, reply_markup: { inline_keyboard: [] } });
        await tg("sendMessage", { chat_id: cq.message.chat.id, text: res.message, ...(val === "no" ? { reply_markup: changedMindButton(Number(pidStr)) } : {}) });
      }
    } else if (kind === "chg") {
      const res = await changedMind(cq.from.id, Number(pidStr));
      await tg("answerCallbackQuery", { callback_query_id: cq.id });
      if (cq.message) {
        if (res.ok) await tg("editMessageReplyMarkup", { chat_id: cq.message.chat.id, message_id: cq.message.message_id, reply_markup: { inline_keyboard: [] } });
        await tg("sendMessage", { chat_id: cq.message.chat.id, text: res.message, ...(res.ok ? { reply_markup: { inline_keyboard: [[{ text: "Написать тренеру", url: TRAINER_CHAT }]] } } : {}) });
      }
    } else {
      await tg("answerCallbackQuery", { callback_query_id: cq.id });
    }
    return;
  }
  const msg = update.message;
  if (!msg?.from || msg.chat?.type !== "private") return;
  const from = msg.from;
  const text: string = msg.text ?? "";
  const fullName = [from.first_name, from.last_name].filter(Boolean).join(" ") || from.username || "Клиент";

  if (text.startsWith("/start")) {
    const arg = text.split(" ")[1] ?? "";
    // Login from the home-screen app.
    if (arg.startsWith("login_")) {
      const code = arg.slice(6);
      const row = await q(db.from("login_codes").select("*").eq("code", code).maybeSingle());
      if (!row) { await tg("sendMessage", { chat_id: from.id, text: "Ссылка для входа устарела. Нажмите «Войти» в приложении ещё раз." }); return; }
      const token = await newSession(from.id);
      await db.from("login_codes").update({ tg_id: from.id, token }).eq("code", code);
      await tg("sendMessage", { chat_id: from.id, text: "Вход выполнен. Вернитесь в приложение." });
      return;
    }
    // The first person to start the bot becomes the trainer.
    if (!s.trainer_tg_id) {
      await q(db.from("settings").update({ trainer_tg_id: from.id, trainer_name: fullName }).eq("id", 1));
      await tg("sendMessage", { chat_id: from.id, text: `${from.first_name ?? ""}, вы подключены как тренер. Здесь будут приходить уведомления, а приложение открывается кнопкой ниже.`, reply_markup: appButton(s) });
      return;
    }
    if (from.id === s.trainer_tg_id) {
      await tg("sendMessage", { chat_id: from.id, text: "Вы тренер. Приложение открывается кнопкой ниже.", reply_markup: appButton(s) });
      return;
    }
    let client = await q(db.from("clients").select("*").eq("tg_id", from.id).maybeSingle());
    if (client && (client.tg_username ?? null) !== (from.username ?? null)) { // the client changed the @username in Telegram
      await db.from("clients").update({ tg_username: from.username ?? null }).eq("id", client.id);
      client.tg_username = from.username ?? null;
    }
    if (!client && arg.startsWith("inv_")) {
      const [idStr, inv] = arg.slice(4).split("_");
      const invited = await q(db.from("clients").select("*").eq("id", Number(idStr)).eq("invite", inv ?? "").is("tg_id", null).maybeSingle());
      if (invited) {
        client = await q(db.from("clients").update({ tg_id: from.id, tg_username: from.username ?? null }).eq("id", invited.id).select("*").single());
        await sendToTrainer(`${client.name} подключился к боту и заполняет анкету.`);
      }
    }
    if (!client) {
      client = await q(db.from("clients").insert({ tg_id: from.id, tg_username: from.username ?? null, name: fullName, status: "new" }).select("*").single());
    }
    if (!client.form_done) {
      const hi = from.first_name ? `Привет, ${from.first_name}!` : "Привет!";
      const welcome = `${hi} Я Эдуард, твой тренер 👋\n\nДобро пожаловать в Iron Code Fitness. Здесь будет твоё расписание и напоминания о тренировках.\n\nЗаполни анкету, прими правила — и полетели 🚀`;
      const markup = appButton(s, "Заполнить анкету");
      const sent = s.welcome_photo ? await tg("sendPhoto", { chat_id: from.id, photo: s.welcome_photo, caption: welcome, reply_markup: markup }) : null;
      if (!sent?.ok) await tg("sendMessage", { chat_id: from.id, text: welcome, reply_markup: markup });
      return;
    }
    await tg("sendMessage", { chat_id: from.id, text: `Привет, ${from.first_name ?? ""}! Здесь будут приходить напоминания о тренировках и оплате.`, reply_markup: appButton(s) });
    return;
  }
  await tg("sendMessage", { chat_id: from.id, text: "Откройте приложение кнопкой ниже.", reply_markup: appButton(s) });
}

const TRAINER_CHAT = "https://t.me/eduardvlc";
function changedMindButton(pid: number) {
  return { inline_keyboard: [[{ text: "Передумал", callback_data: `chg:${pid}` }]] };
}
// The client pressed «Не приду» and then changed their mind. The training is NOT restored automatically:
// the trainer may already have used that time, so the client must contact the trainer personally.
async function changedMind(tgId: number, pid: number) {
  const p = await q(db.from("participations").select("id, status, attendance, client_id, trainings!inner(day, time), clients!inner(*)").eq("id", pid).maybeSingle());
  if (!p || p.clients.tg_id !== tgId) return { ok: false, message: "Тренировка не найдена" };
  const now = madridNow();
  const past = p.trainings.day < now.date || (p.trainings.day === now.date && p.trainings.time <= now.time);
  if (past || !["planned", "cancelled"].includes(p.status)) return { ok: false, message: "Эта тренировка уже прошла или отменена" };
  const when = `${humanDay(p.trainings.day)}, ${p.trainings.time}`;
  if (await once(`chg:${pid}`)) {
    await sendToTrainer(`${p.clients.name} передумал(а) и хочет прийти: ${when}. Если время свободно — нажмите «Вернуть» в расписании.`, { reply_markup: appButton(await getSettings(), "Открыть расписание") });
  }
  return { ok: true, message: "Тренировка пока остаётся отменённой. Обязательно напиши тренеру лично — он мог уже занять это время." };
}

async function setAttendance(tgId: number, pid: number, value: "yes" | "no") {
  const p = await q(db.from("participations").select("id, status, client_id, trainings!inner(day, time), clients!inner(*)").eq("id", pid).maybeSingle());
  if (!p || p.clients.tg_id !== tgId) return { ok: false, message: "Тренировка не найдена" };
  if (p.status !== "planned") return { ok: false, message: "Эта тренировка уже прошла или отменена" };
  await q(db.from("participations").update({ attendance: value }).eq("id", pid));
  const when = `${humanDay(p.trainings.day)}, ${p.trainings.time}`;
  await sendToTrainer(`${p.clients.name} отметил: ${value === "yes" ? "придёт" : "не придёт"} — ${when}.`);
  let message = value === "yes" ? `Отлично, ждём тебя: ${when}.` : `Понял, тренер получил уведомление: ${when}.`;
  if (value === "no" && (p.clients.tariff === "1x" || p.clients.tariff === "2x" || p.clients.tariff === "3x")) {
    const next = nextMonth(monthOf(p.trainings.day));
    const m = monthOf(p.trainings.day);
    const rest = (await clientTrainings(p.client_id, p.trainings.day, `${m}-31`)).filter((t: any) => t.attendance !== "no" && t.status === "planned");
    if (!rest.length && !(await isPaid(p.client_id, next))) {
      const s = await getSettings();
      message += `\n\nВ этом месяце тренировок больше нет. Оплату за ${monthName(next)} нужно передать тренеру на ближайшей тренировке.`;
    }
  }
  await db.from("notifications").insert({ client_id: p.client_id, kind: "attendance", text: value === "yes" ? `Вы отметили: приду — ${when}` : `Вы отметили: не приду — ${when}` });
  return { ok: true, message };
}

// ---------- API ----------
async function handleApi(req: Request) {
  const body = await req.json().catch(() => ({}));
  const action = String(body.action ?? "");
  const s = await getSettings();

  // Login (works without a session).
  if (action === "login_start") {
    if (!s.bot_username) fail(400, "Бот ещё не подключён");
    const code = randomToken(8);
    await q(db.from("login_codes").insert({ code }));
    return { code, link: `https://t.me/${s.bot_username}?start=login_${code}` };
  }
  if (action === "login_poll") {
    const row = await q(db.from("login_codes").select("token").eq("code", String(body.code ?? "")).maybeSingle());
    if (row?.token) await db.from("login_codes").delete().eq("code", String(body.code));
    return { token: row?.token ?? null };
  }

  // Who is calling?
  let tgId: number | null = null;
  let issued: string | null = null;
  const sess = req.headers.get("x-session");
  if (sess) {
    const row = await q(db.from("app_sessions").select("tg_id").eq("token", sess).maybeSingle());
    tgId = row?.tg_id ?? null;
  }
  if (!tgId) {
    const id = await verifyInitData(req.headers.get("x-init-data") ?? "");
    if (id) { tgId = id; issued = await newSession(id); }
  }
  if (!tgId) fail(401, "Нужно войти");
  const isTrainer = s.trainer_tg_id === tgId;
  const me = isTrainer ? null : await q(db.from("clients").select("*").eq("tg_id", tgId).maybeSingle());
  if (me) await db.from("clients").update({ last_seen_at: new Date().toISOString() }).eq("id", me.id);

  const result = isTrainer ? await trainerAction(action, body, s) : await clientAction(action, body, s, me, tgId!);
  return { ...(result ?? {}), ...(issued ? { session: issued } : {}) };
}

async function clientAction(action: string, b: any, s: any, me: any, tgId: number) {
  if (action === "me") return { role: me ? "client" : "guest", bot_username: s.bot_username, name: me?.name ?? null, form_done: !!me?.form_done, today: madridNow().date };
  if (!me) fail(403, "Сначала нажмите Start в боте");
  // Rules are shown to a client only while registering.
  if (action === "rules") { if (me.form_done) fail(403, "Нет доступа"); return { rules: s.rules, accepted_at: me.rules_accepted_at }; }
  if (action === "onboard") {
    const f = b.form ?? {};
    const str = (v: unknown, max = 500) => String(v ?? "").trim().slice(0, max);
    const name = str(f.name, 80);
    if (!name || !str(f.phone) || !str(f.age) || !str(f.goal) || !str(f.experience)) fail(400, "Заполните все обязательные поля");
    if (!b.accept) fail(400, "Нужно принять правила");
    const patch = {
      name, phone: str(f.phone, 40), age: str(f.age, 10), height_weight: str(f.height_weight, 40), goal: str(f.goal, 200),
      experience: str(f.experience, 60), health: str(f.health, 1000) || null, meds: f.meds_yes ? (str(f.meds, 1000) || "да") : null,
      nutrition_interest: !!f.nutrition, form_done: true, rules_accepted_at: new Date().toISOString(),
    };
    await q(db.from("clients").update(patch).eq("id", me.id));
    if (me.form_done) return { ok: true }; // already registered: no second notification
    const lines = [
      `Новый клиент: ${name}${me.tg_username ? " (@" + me.tg_username + ")" : ""}`,
      `Телефон: ${patch.phone}`, `Возраст: ${patch.age}`, patch.height_weight ? `Рост и вес: ${patch.height_weight}` : "",
      `Цель: ${patch.goal}`, `Опыт: ${patch.experience}`,
      `Здоровье: ${patch.health ?? "без ограничений"}`, `Препараты: ${patch.meds ?? "нет"}`,
      `Питание: ${patch.nutrition_interest ? "интересует" : "не интересует"}`, "Правила приняты ✅",
      "", "Откройте карточку клиента и укажите тариф и расписание.",
    ].filter((x) => x !== "");
    await sendToTrainer(lines.join("\n"), { reply_markup: appButton(s, "Открыть приложение") });
    await db.from("notifications").insert({ client_id: me.id, kind: "info", text: "Анкета заполнена, правила приняты. Тренер скоро добавит ваше расписание." });
    return { ok: true };
  }
  if (!me.form_done) fail(403, "Сначала заполните анкету");
  if (action === "home") return await buildHome(me, s);
  if (action === "changed_mind") {
    const r = await changedMind(tgId, Number(b.pid));
    if (!r.ok) fail(400, r.message);
    return { ok: true, message: r.message };
  }
  if (action === "attend") {
    const r = await setAttendance(tgId, Number(b.pid), b.value === "no" ? "no" : "yes");
    if (!r.ok) fail(400, r.message);
    return { ok: true, message: r.message };
  }
  fail(400, "Неизвестное действие");
}

async function buildHome(me: any, s: any) {
  const today = madridNow().date;
  // This month's trainings (at least two weeks ahead) for the client's calendar.
  const [y, mo] = today.split("-").map(Number);
  const endOfMonth = new Date(Date.UTC(y, mo, 0)).toISOString().slice(0, 10);
  const to = endOfMonth > addDays(today, 13) ? endOfMonth : addDays(today, 13);
  const trainings = await clientTrainings(me.id, today, to);
  const upcoming = trainings.filter((t: any) => t.status === "planned");
  const next = upcoming.find((t: any) => t.attendance !== "no") ?? upcoming[0] ?? null;
  // The client never sees money: only the tariff and, for a pack, how many trainings are left.
  const pay: any = me.tariff === "pack" ? { tariff: me.tariff, pack_size: me.pack_size, pack_left: me.pack_left } : { tariff: me.tariff };
  const notes = await q(db.from("notifications").select("kind, text, created_at").eq("client_id", me.id).order("created_at", { ascending: false }).limit(30));
  return { client: { name: me.name, status: me.status, away: me.away }, today, next, trainings: upcoming, pay, notifications: notes };
}

async function clientSummary(c: any, s: any, period: string, paidSet: Set<string>) {
  return {
    id: c.id, name: c.name, status: c.status, tariff: c.tariff, nutrition: c.nutrition, pack_size: c.pack_size,
    pack_left: c.pack_left, away: c.away, away_note: c.away_note, linked: !!c.tg_id, tg_username: c.tg_username, form_done: c.form_done,
    price: priceOf(c, s.prices), custom_price: c.custom_price ?? null, tariff_text: tariffText(c),
    paid: c.tariff === "pack" ? c.pack_left > 1 : paidSet.has(`${c.id}:${period}`),
  };
}

async function trainerAction(action: string, b: any, s: any): Promise<any> {
  const today = madridNow().date;
  switch (action) {
    case "me":
      return { role: "trainer", bot_username: s.bot_username, name: s.trainer_name, settings: { prices: s.prices, work_hours: s.work_hours, group_max: s.group_max, rules: s.rules, notify_paused: !!s.notify_paused }, today };

    case "schedule": {
      const from = String(b.from ?? today), to = String(b.to ?? addDays(today, 6));
      const rows = await q(db.from("trainings").select("id, day, time, participations(id, status, attendance, source, client_id, clients(name, tariff, away, pack_left, is_self, tg_username))")
        .gte("day", from).lte("day", to).order("day").order("time"));
      const ids = [...new Set(rows.flatMap((t: any) => (t.participations ?? []).map((p: any) => p.client_id)))] as number[];
      const pu = ids.length ? await paidUntilMap(ids) : new Map();
      const unpaidFor = (p: any, day: string) => {
        const c = p.clients ?? {};
        if (c.tariff === "pack") return c.pack_left <= 0;
        if (c.tariff === "1x" || c.tariff === "2x" || c.tariff === "3x") { const u = pu.get(p.client_id); return !u || u < monthOf(day); }
        return false;
      };
      const trainings = rows.map((t: any) => {
        const ps = (t.participations ?? []).filter((p: any) => !p.clients?.is_self);
        return {
          id: t.id, day: t.day, time: t.time,
          people: ps.filter((p: any) => ["planned", "done", "missed"].includes(p.status) && p.attendance !== "no")
            .map((p: any) => ({ pid: p.id, client_id: p.client_id, name: p.clients?.name, status: p.status, attendance: p.attendance, unpaid: unpaidFor(p, t.day), trial: p.clients?.tariff === "trial" })),
          cancelled: ps.filter((p: any) => p.status === "cancelled" || (p.status === "planned" && p.attendance === "no"))
            .map((p: any) => ({ pid: p.id, client_id: p.client_id, name: p.clients?.name, by_client: p.attendance === "no" })),
        };
      });
      const away = (await q(db.from("clients").select("id, name, away, away_from, away_until, away_note, away_reason").eq("status", "active").eq("is_self", false)
        .or(`away.eq.true,and(away_until.gte.${from},away_from.lte.${to})`)))
        .map((c: any) => ({ id: c.id, name: c.name, away_note: c.away_note, away_reason: c.away_reason }));
      return { today, from, to, trainings, work_hours: s.work_hours, group_max: s.group_max, away };
    }

    case "week_rules": {
      // The permanent weekly schedule (template): who trains on which weekday and time.
      const rows = await q(db.from("schedule_rules").select("client_id, weekday, time, clients!inner(name, status, away, away_reason, is_self)")
        .eq("clients.status", "active").eq("clients.is_self", false));
      return {
        rules: rows.map((r: any) => ({ client_id: r.client_id, name: r.clients.name, weekday: r.weekday, time: r.time, away: r.clients.away, away_reason: r.clients.away_reason })),
        work_hours: s.work_hours, group_max: s.group_max,
      };
    }

    case "today": {
      const clients = await q(db.from("clients").select("*").neq("status", "archived").eq("is_self", false));
      const pu = await paidUntilMap();
      const renew: any[] = [];
      let active = 0;
      for (const c of clients as any[]) {
        if (c.status !== "active") continue;
        const st = payState(c, pu.get(c.id), today);
        if (st.state === "ok" || st.state === "soon" || st.state === "none") active++;
        if (st.state === "soon" || st.state === "expired") renew.push({ id: c.id, name: c.name, tariff_text: tariffText(c), state: st.state, label: st.label });
      }
      renew.sort((a, z) => (a.state === z.state ? 0 : a.state === "expired" ? -1 : 1));
      const tq = async (day: string) => (await q(db.from("trainings").select("id, day, time, participations(id, status, attendance, client_id, clients(name, is_self))").eq("day", day).order("time")))
        .map((t: any) => ({ id: t.id, day: t.day, time: t.time, people: (t.participations ?? []).filter((p: any) => !p.clients?.is_self && ["planned", "done"].includes(p.status) && p.attendance !== "no").map((p: any) => ({ name: p.clients?.name, attendance: p.attendance, status: p.status })) }))
        .filter((t: any) => t.people.length);
      const todayList = await tq(today);
      let next = todayList, nextDay = today;
      if (!todayList.some((t: any) => t.people.some((p: any) => p.status === "planned"))) { nextDay = addDays(today, 1); next = await tq(nextDay); }
      const newbies = clients.filter((c: any) => c.status === "new" && c.form_done).map((c: any) => ({ id: c.id, name: c.name }));
      return { today, stats: { clients: clients.filter((c: any) => c.status !== "archived").length, active, today: todayList.length }, renew, trainings: next, trainings_day: nextDay, newbies };
    }

    case "restore": {
      // A training that has already started comes back as held; a future one goes back into the schedule.
      const p = await q(db.from("participations").select("id, trainings!inner(day, time)").eq("id", Number(b.pid)).single());
      if (startedAlready(p.trainings.day, p.trainings.time)) await markDone(p.id);
      else await q(db.from("participations").update({ status: "planned", attendance: null }).eq("id", p.id));
      return { ok: true };
    }
    case "mark_done": {
      await markDone(Number(b.pid));
      return { ok: true };
    }
    case "mark_missed": {
      await q(db.from("participations").update({ status: b.undo ? "planned" : "missed" }).eq("id", Number(b.pid)));
      return { ok: true };
    }
    case "newbie": {
      const name = String(b.name ?? "").trim();
      if (!name) fail(400, "Введите имя");
      const c = await q(db.from("clients").insert({ name, status: "active", tariff: "trial" }).select("*").single());
      const tid = await getOrCreateTraining(String(b.day), String(b.time));
      await q(db.from("participations").insert({ training_id: tid, client_id: c.id, status: "planned", source: "manual" }));
      return { id: c.id, invite_link: s.bot_username ? `https://t.me/${s.bot_username}?start=inv_${c.id}_${c.invite}` : null };
    }
    case "self": {
      let me = await q(db.from("clients").select("id").eq("is_self", true).maybeSingle());
      if (!me) me = await q(db.from("clients").insert({ name: s.trainer_name || "Тренер", status: "active", tariff: "free", is_self: true, form_done: true }).select("id").single());
      return { id: me.id };
    }
    case "progress": {
      const rows = await q(db.from("set_log").select("day, exercise_name, weight, reps").eq("client_id", Number(b.client_id)).order("day"));
      const by = new Map<string, Map<string, number>>();
      for (const r of rows as any[]) {
        const w = parseFloat(String(r.weight).replace(",", "."));
        if (isNaN(w)) continue;
        const m = by.get(r.exercise_name) ?? new Map();
        m.set(r.day, Math.max(m.get(r.day) ?? 0, w));
        by.set(r.exercise_name, m);
      }
      return { exercises: [...by.entries()].map(([name, m]) => ({ name, points: [...m.entries()].map(([day, w]) => ({ day, w })) })) };
    }
    case "notes_all":
      return { notes: await q(db.from("notes").select("*").is("client_id", null).order("created_at", { ascending: false })) };
    case "preview": {
      const c = await q(db.from("clients").select("*").eq("id", Number(b.id)).single());
      return await buildHome(c, s);
    }

    case "add_to_slot": {
      const day = String(b.day), time = String(b.time), cid = Number(b.client_id);
      if (b.weekly) {
        await db.from("schedule_rules").upsert({ client_id: cid, weekday: weekdayOf(day), time }, { onConflict: "client_id,weekday,time", ignoreDuplicates: true });
        await db.from("clients").update({ status: "active" }).eq("id", cid).eq("status", "new");
      }
      const tid = await getOrCreateTraining(day, time);
      await q(db.from("participations").upsert({ training_id: tid, client_id: cid, status: "planned", attendance: null, source: b.weekly ? "rule" : "manual" }, { onConflict: "training_id,client_id" }));
      if (b.weekly) await ensureSchedule(cid);
      const c = await q(db.from("clients").select("*").eq("id", cid).single());
      await sendToClient(c, b.weekly
        ? `Вы записаны на постоянное время: каждый ${DOW[weekdayOf(day)]} в ${time}.`
        : `Вы записаны на тренировку: ${humanDay(day)} в ${time}.`, "schedule");
      return { ok: true };
    }

    case "move": {
      const p = await q(db.from("participations").select("id, client_id, source, trainings!inner(day, time), clients!inner(*)").eq("id", Number(b.pid)).single());
      const day = String(b.day), time = String(b.time);
      if (b.all) {
        const oldWd = weekdayOf(p.trainings.day);
        await db.from("schedule_rules").delete().eq("client_id", p.client_id).eq("weekday", oldWd).eq("time", p.trainings.time);
        // The new time applies from the moved training onwards; earlier weeks stay as they were.
        const startFrom = day < p.trainings.day ? day : p.trainings.day;
        await db.from("schedule_rules").upsert({ client_id: p.client_id, weekday: weekdayOf(day), time, valid_from: day }, { onConflict: "client_id,weekday,time", ignoreDuplicates: true });
        await db.from("participations").update({ status: "moved" }).eq("id", p.id);
        await pruneFuture(p.client_id, startFrom);
        const tid = await getOrCreateTraining(day, time);
        await q(db.from("participations").upsert({ training_id: tid, client_id: p.client_id, status: "planned", attendance: null, source: "rule" }, { onConflict: "training_id,client_id" }));
        await ensureSchedule(p.client_id);
        await sendToClient(p.clients, `Ваше расписание изменилось: вместо «${DOW_SHORT[oldWd]} ${p.trainings.time}» теперь каждый ${DOW[weekdayOf(day)]} в ${time}. Первая тренировка: ${humanDay(day)}.`, "schedule");
      } else {
        await db.from("participations").update({ status: "moved" }).eq("id", p.id);
        const tid = await getOrCreateTraining(day, time);
        await q(db.from("participations").upsert({ training_id: tid, client_id: p.client_id, status: "planned", attendance: null, source: "manual" }, { onConflict: "training_id,client_id" }));
        await sendToClient(p.clients, `Тренировка перенесена: ${humanDay(p.trainings.day)} ${p.trainings.time} → ${humanDay(day)} в ${time}.`, "schedule");
      }
      return { ok: true };
    }

    case "remove": {
      const p = await q(db.from("participations").select("id, trainings!inner(day, time), clients!inner(*)").eq("id", Number(b.pid)).single());
      await q(db.from("participations").update({ status: "cancelled" }).eq("id", p.id));
      if (b.notify !== false) await sendToClient(p.clients, `Тренировка ${humanDay(p.trainings.day)} в ${p.trainings.time} отменена.`, "schedule");
      return { ok: true };
    }

    case "mark_attendance": {
      await q(db.from("participations").update({ attendance: b.value === "no" ? "no" : b.value === "yes" ? "yes" : null }).eq("id", Number(b.pid)));
      return { ok: true };
    }

    case "clients": {
      const clients = await q(db.from("clients").select("*").neq("status", "archived").eq("is_self", false).order("name"));
      const pu = await paidUntilMap();
      const rules = await q(db.from("schedule_rules").select("client_id, weekday, time"));
      const out = [];
      for (const c of clients) {
        const sum: any = await clientSummary(c, s, monthOf(today), new Set());
        const r = rules.filter((x: any) => x.client_id === c.id).sort((a: any, z: any) => a.weekday - z.weekday);
        const byTime = new Map<string, number[]>();
        for (const x of r) byTime.set(x.time, [...(byTime.get(x.time) ?? []), x.weekday]);
        sum.schedule_text = [...byTime.entries()].map(([t, wds]) => wds.map((w) => DOW_SHORT[w]).join("·") + " " + t).join(" · ");
        sum.pay = payState(c, pu.get(c.id), today);
        sum.last_seen_at = c.last_seen_at;
        sum.away_reason = c.away_reason;
        out.push(sum);
      }
      return { period: monthOf(today), period_name: monthName(monthOf(today)), clients: out };
    }

    case "client_add": {
      const name = String(b.name ?? "").trim();
      if (!name) fail(400, "Введите имя");
      const c = await q(db.from("clients").insert({ name, status: "active", tariff: b.tariff ?? "3x" }).select("*").single());
      return { id: c.id };
    }

    case "client_get": {
      const c = await q(db.from("clients").select("*").eq("id", Number(b.id)).single());
      const period = billingMonth(today);
      const pays = await q(db.from("payments").select("*").eq("client_id", c.id).order("paid_at", { ascending: false }).limit(12));
      const paidSet = new Set(pays.map((p: any) => `${c.id}:${p.period}`));
      const rules = await q(db.from("schedule_rules").select("weekday, time").eq("client_id", c.id).order("weekday"));
      const programs = await q(db.from("programs").select("id, name, position, last_used, exercises(id)").eq("client_id", c.id).order("position"));
      const notes = await q(db.from("notes").select("*").eq("client_id", c.id).order("created_at", { ascending: false }));
      const next = (await clientTrainings(c.id, today, addDays(today, 13))).filter((t: any) => t.status === "planned").slice(0, 6);
      return {
        client: await clientSummary(c, s, period, paidSet), period, period_name: monthName(period),
        invite_link: !c.tg_id && s.bot_username ? `https://t.me/${s.bot_username}?start=inv_${c.id}_${c.invite}` : null,
        rules, next, payments: pays,
        programs: programs.map((p: any) => ({ id: p.id, name: p.name, last_used: p.last_used, count: p.exercises?.length ?? 0 })),
        notes, prices: s.prices,
        stats: await (async () => {
          const all = await q(db.from("participations").select("status, attendance, trainings!inner(day)").eq("client_id", c.id));
          const done = all.filter((p: any) => p.status === "done").length;
          const missed = all.filter((p: any) => p.status === "missed").length;
          const ahead = all.filter((p: any) => p.status === "planned" && p.trainings.day >= today && p.attendance !== "no").length;
          return { done, missed, ahead, rate: done + missed ? Math.round(done / (done + missed) * 100) : null };
        })(),
        pay_state: payState(c, (await paidUntilMap([c.id])).get(c.id), today),
        paid_until: (await paidUntilMap([c.id])).get(c.id) ?? null,
        history: (await clientTrainings(c.id, addDays(today, -60), addDays(today, -1), ["done", "missed"])).reverse().slice(0, 12),
        tg_id: c.tg_id, tg_username: c.tg_username, note_pin: c.note_pin, note_pin_at: c.note_pin_at, away_reason: c.away_reason, away_from: c.away_from, away_until: c.away_until, last_seen_at: c.last_seen_at, bot_link: s.bot_username ? `https://t.me/${s.bot_username}` : null,
        form: { done: c.form_done, phone: c.phone, age: c.age, height_weight: c.height_weight, goal: c.goal, experience: c.experience, health: c.health, meds: c.meds, nutrition_interest: c.nutrition_interest, rules_accepted_at: c.rules_accepted_at },
      };
    }

    case "client_update": {
      const TARIFFS = ["1x", "2x", "3x", "online", "pack", "free", "trial", "none"];
      if ("tariff" in (b.fields ?? {}) && !TARIFFS.includes(b.fields.tariff)) fail(400, "Неизвестный тариф");
      const allowed = ["name", "status", "tariff", "nutrition", "pack_size", "pack_left", "away_note", "note_pin", "note_pin_at", "custom_price"];
      const patch: any = {};
      for (const k of allowed) if (k in (b.fields ?? {})) patch[k] = b.fields[k];
      if (patch.tariff && patch.tariff !== "online" && !("status" in patch)) {
        const c = await q(db.from("clients").select("status").eq("id", Number(b.id)).single());
        if (c.status === "new") patch.status = "active";
      }
      if (patch.note_pin === "") { patch.note_pin = null; patch.note_pin_at = null; }
      if ("custom_price" in patch) {
        const v = patch.custom_price === "" || patch.custom_price === null ? null : Math.round(Number(patch.custom_price));
        if (v !== null && (!Number.isFinite(v) || v < 0 || v > 10000)) fail(400, "Введите сумму числом");
        patch.custom_price = v;
      }
      if (patch.tariff === "online") {
        patch.status = "active";
        await db.from("schedule_rules").delete().eq("client_id", Number(b.id));
        await pruneFuture(Number(b.id));
      }
      await q(db.from("clients").update(patch).eq("id", Number(b.id)));
      if (patch.status === "archived") {
        await db.from("schedule_rules").delete().eq("client_id", Number(b.id));
        await pruneFuture(Number(b.id));
      }
      return { ok: true };
    }

    case "rules_set": {
      const cid = Number(b.id);
      const old = await q(db.from("schedule_rules").select("weekday, time, valid_from").eq("client_id", cid));
      const rules = (b.rules ?? []).map((r: any) => ({ client_id: cid, weekday: Number(r.weekday), time: String(r.time),
        valid_from: (old.find((o: any) => o.weekday === Number(r.weekday) && o.time === String(r.time)) ?? {}).valid_from ?? null }));
      await q(db.from("schedule_rules").delete().eq("client_id", cid));
      if (rules.length) await q(db.from("schedule_rules").insert(rules));
      await db.from("clients").update({ status: "active" }).eq("id", cid).eq("status", "new");
      await pruneFuture(cid);
      await ensureSchedule(cid);
      return { ok: true };
    }

    case "away_set": {
      const cid = Number(b.id);
      const reason = b.reason === "sick" ? "sick" : "away";
      const isDate = (x: any) => typeof x === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x);
      if (b.away && isDate(b.until)) {
        // Away for a set period: hidden from the schedule only on those days, back automatically after.
        const from = isDate(b.from) && b.from > today ? b.from : today;
        if (b.until < from) fail(400, "Дата окончания раньше начала");
        await q(db.from("clients").update({ away: from <= today, away_from: from, away_until: b.until, away_reason: reason, away_note: awayNote(from, b.until) }).eq("id", cid));
        const parts = await q(db.from("participations").select("id, status, trainings!inner(day)").eq("client_id", cid)
          .in("status", ["planned", "away"]).gte("trainings.day", today));
        const toAway = parts.filter((p: any) => p.status === "planned" && p.trainings.day >= from && p.trainings.day <= b.until).map((p: any) => p.id);
        const toBack = parts.filter((p: any) => p.status === "away" && (p.trainings.day < from || p.trainings.day > b.until)).map((p: any) => p.id);
        if (toAway.length) await q(db.from("participations").update({ status: "away" }).in("id", toAway));
        if (toBack.length) await q(db.from("participations").update({ status: "planned" }).in("id", toBack));
        await ensureSchedule(cid);
        return { ok: true };
      }
      const away = !!b.away;
      await q(db.from("clients").update({ away, away_from: null, away_until: null, away_note: away ? (b.note ?? null) : null, away_reason: away ? reason : null }).eq("id", cid));
      const parts = await q(db.from("participations").select("id, trainings!inner(day)").eq("client_id", cid)
        .eq("status", away ? "planned" : "away").gte("trainings.day", today));
      if (parts.length) await q(db.from("participations").update({ status: away ? "away" : "planned" }).in("id", parts.map((p: any) => p.id)));
      if (!away) await ensureSchedule(cid);
      return { ok: true };
    }

    case "pay": {
      const c = await q(db.from("clients").select("*").eq("id", Number(b.client_id)).single());
      if (c.tariff === "free" || c.tariff === "trial" || c.tariff === "none") fail(400, "Этому клиенту оплата не нужна");
      if (c.tariff === "pack") {
        await q(db.from("payments").insert({ client_id: c.id, period: `pack:${today}`, amount: priceOf(c, s.prices) }));
        await q(db.from("clients").update({ pack_left: c.pack_left + c.pack_size }).eq("id", c.id));
        return { ok: true };
      }
      const months = Math.min(12, Math.max(1, Number(b.months ?? 1)));
      let start = b.period ? String(b.period) : null;
      if (!start) {
        const pu = (await paidUntilMap([c.id])).get(c.id);
        const base = monthOf(today);
        start = pu && pu >= base ? nextMonth(pu) : base;
      }
      const rows = [];
      let per = start;
      for (let i = 0; i < months; i++) { rows.push({ client_id: c.id, period: per, amount: priceOf(c, s.prices) }); per = nextMonth(per); }
      const existing = await q(db.from("payments").select("period").eq("client_id", c.id).in("period", rows.map((r) => r.period)));
      const have = new Set(existing.map((e: any) => e.period));
      const fresh = rows.filter((r) => !have.has(r.period));
      if (fresh.length) await q(db.from("payments").insert(fresh));
      return { ok: true, until: rows[rows.length - 1].period };
    }

    case "unpay": {
      const p = await q(db.from("payments").select("*, clients(*)").eq("id", Number(b.payment_id)).single());
      await q(db.from("payments").delete().eq("id", p.id));
      if (p.period.startsWith("pack:")) await db.from("clients").update({ pack_left: Math.max(0, p.clients.pack_left - p.clients.pack_size) }).eq("id", p.client_id);
      return { ok: true };
    }

    case "payments": {
      const period = String(b.period ?? billingMonth(today));
      const clients = (await q(db.from("clients").select("*").eq("status", "active").eq("is_self", false).order("name"))).filter((c: any) => c.tariff !== "free" && c.tariff !== "trial" && c.tariff !== "none");
      const pays = await q(db.from("payments").select("*").eq("period", period));
      const packPays = await q(db.from("payments").select("*").like("period", `pack:${period}%`));
      const paid: any[] = [], unpaid: any[] = [];
      for (const c of clients) {
        const price = priceOf(c, s.prices);
        const base = { id: c.id, name: c.name, tariff_text: tariffText(c), price, away: c.away };
        if (c.tariff === "pack") {
          const pp = packPays.find((p: any) => p.client_id === c.id);
          if (pp) paid.push({ ...base, payment_id: pp.id, date: pp.paid_at, amount: pp.amount });
          else if (c.pack_left <= 1) unpaid.push({ ...base, due: c.pack_left === 1 ? "последняя тренировка пакета" : "пакет закончился" });
          continue;
        }
        const pp = pays.find((p: any) => p.client_id === c.id);
        if (pp) paid.push({ ...base, payment_id: pp.id, date: pp.paid_at, amount: pp.amount });
        else unpaid.push({ ...base, due: c.tariff === "online" ? "онлайн" : "месяц" }); // away clients pay too (trainer's rule)
      }
      const received = paid.reduce((a, p) => a + p.amount, 0);
      const owed = unpaid.reduce((a, p) => a + p.price, 0);
      return { period, period_name: monthName(period), paid, unpaid, received, owed, expected: received + owed };
    }

    case "notes_add": {
      const text = String(b.text ?? "").trim();
      if (text) await q(db.from("notes").insert({ client_id: b.client_id ? Number(b.client_id) : null, text }));
      return { ok: true };
    }
    case "notes_delete":
      await q(db.from("notes").delete().eq("id", Number(b.id)));
      return { ok: true };

    case "program_add": {
      const name = String(b.name ?? "").trim() || "Новая программа";
      const p = await q(db.from("programs").insert({ client_id: Number(b.client_id), name, position: Date.now() % 1e9 }).select("id").single());
      return { id: p.id };
    }
    case "program_rename":
      await q(db.from("programs").update({ name: String(b.name) }).eq("id", Number(b.id)));
      return { ok: true };
    case "program_delete":
      await q(db.from("programs").delete().eq("id", Number(b.id)));
      return { ok: true };
    case "program_copy": {
      const src = await loadProgram(Number(b.id));
      const p = await q(db.from("programs").insert({ client_id: Number(b.client_id ?? src.client_id), name: src.name + " (копия)", position: Date.now() % 1e9 }).select("id").single());
      await saveProgram(p.id, src.exercises);
      return { id: p.id };
    }
    case "program_get":
      return await loadProgram(Number(b.id));
    case "program_save":
      await saveProgram(Number(b.id), b.exercises ?? []);
      return { ok: true };

    case "workout": {
      // People of one training (or a single client) with their programs.
      let people: any[] = [];
      let training: any = null;
      if (b.training_id) {
        training = await q(db.from("trainings").select("id, day, time, participations(id, status, attendance, client_id, clients(id, name))").eq("id", Number(b.training_id)).single());
        people = (training.participations ?? []).filter((p: any) => (p.status === "planned" || p.status === "done") && p.attendance !== "no")
          .map((p: any) => ({ pid: p.id, client_id: p.client_id, name: p.clients.name }));
      } else if (b.client_id) {
        const c = await q(db.from("clients").select("id, name").eq("id", Number(b.client_id)).single());
        people = [{ pid: null, client_id: c.id, name: c.name }];
      }
      for (const p of people) {
        p.programs = await q(db.from("programs").select("id, name, last_used").eq("client_id", p.client_id).order("position"));
        p.days = [...new Set((await q(db.from("schedule_rules").select("weekday").eq("client_id", p.client_id))).map((r: any) => r.weekday))].sort();
      }
      return { training: training ? { id: training.id, day: training.day, time: training.time } : null, people };
    }

    case "workout_finish": {
      for (const e of b.entries ?? []) {
        const prog = await loadProgram(Number(e.program_id));
        const rows: any[] = [];
        const wd = Number(e.day) || 0;
        for (const ex of prog.exercises.filter((x: any) => !wd || !x.day || x.day === wd)) ex.sets.forEach((st: any, i: number) => {
          if (st.weight || st.reps) rows.push({ client_id: prog.client_id, day: today, exercise_name: ex.name, set_no: i + 1, weight: st.weight, reps: st.reps, feel: st.feel });
        });
        if (rows.length) await db.from("set_log").insert(rows);
        await db.from("programs").update({ last_used: today }).eq("id", prog.id);
      }
      return { ok: true };
    }

    case "broadcast": {
      const text = String(b.text ?? "").trim();
      if (!text) fail(400, "Напишите сообщение");
      let cq = db.from("clients").select("*").eq("status", "active").eq("is_self", false).not("tg_id", "is", null);
      if (!b.all) cq = cq.in("id", (b.client_ids ?? []).map(Number));
      const list = await q(cq);
      for (const c of list) await sendToClient(c, `Сообщение от тренера:\n\n${text}`, "message");
      return { sent: list.length };
    }

    case "settings_save": {
      const patch: any = {};
      if (b.prices) patch.prices = b.prices;
      if (b.work_hours) patch.work_hours = b.work_hours;
      if (b.group_max) patch.group_max = Number(b.group_max);
      if (typeof b.rules === "string" && b.rules.trim()) patch.rules = b.rules.trim();
      if (typeof b.notify_paused === "boolean") patch.notify_paused = b.notify_paused;
      await q(db.from("settings").update(patch).eq("id", 1));
      return { ok: true };
    }

    case "tariff_stats": {
      const clients = await q(db.from("clients").select("*").eq("status", "active").eq("is_self", false));
      const count = (f: (c: any) => boolean) => clients.filter(f).length;
      return {
        prices: s.prices,
        counts: { "1x": count((c) => c.tariff === "1x"), "2x": count((c) => c.tariff === "2x"), "3x": count((c) => c.tariff === "3x"), online: count((c) => c.tariff === "online"), pack: count((c) => c.tariff === "pack"), free: count((c) => c.tariff === "free"), nutrition: count((c) => c.nutrition) },
        total: clients.reduce((a: number, c: any) => a + priceOf(c, s.prices), 0),
      };
    }
  }
  fail(400, "Неизвестное действие");
}

async function loadProgram(id: number) {
  const p = await q(db.from("programs").select("id, client_id, name, exercises(id, name, position, day, exercise_sets(id, position, weight, reps, feel))").eq("id", id).single());
  const exercises = (p.exercises ?? []).sort((a: any, z: any) => a.position - z.position).map((e: any) => ({
    name: e.name, day: e.day ?? null,
    sets: (e.exercise_sets ?? []).sort((a: any, z: any) => a.position - z.position).map((st: any) => ({ weight: st.weight, reps: st.reps, feel: st.feel })),
  }));
  return { id: p.id, client_id: p.client_id, name: p.name, exercises };
}
async function saveProgram(id: number, exercises: any[]) {
  await q(db.from("exercises").delete().eq("program_id", id));
  for (let i = 0; i < exercises.length; i++) {
    const e = exercises[i];
    const ex = await q(db.from("exercises").insert({ program_id: id, name: String(e.name || "Упражнение"), position: i, day: Number(e.day) >= 1 && Number(e.day) <= 7 ? Number(e.day) : null }).select("id").single());
    const sets = (e.sets ?? []).map((st: any, j: number) => ({
      exercise_id: ex.id, position: j, weight: String(st.weight ?? ""), reps: String(st.reps ?? ""),
      feel: ["easy", "mid", "hard"].includes(st.feel) ? st.feel : null,
    }));
    if (sets.length) await q(db.from("exercise_sets").insert(sets));
  }
}

// ---------- entry ----------
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const url = new URL(req.url);
  const r = url.searchParams.get("r");
  try {
    if (r === "bot") {
      const s = await getSettings();
      if (req.headers.get("x-telegram-bot-api-secret-token") !== s.webhook_secret) return new Response("forbidden", { status: 403 });
      const update = await req.json();
      await handleBot(update).catch((e) => console.log("bot error", e?.message ?? e));
      return new Response("ok");
    }
    if (r === "cron" || r === "setup") {
      const s = await getSettings();
      if (req.headers.get("x-cron-secret") !== s.cron_secret) return new Response("forbidden", { status: 403 });
      if (r === "cron") return json(await runCron());
      if (!BOT_TOKEN) return json({ ok: false, error: "TELEGRAM_BOT_TOKEN is not set" }, 400);
      const meInfo = await tg("getMe", {});
      if (!meInfo?.ok) return json({ ok: false, error: "bad token" }, 400);
      await q(db.from("settings").update({ bot_username: meInfo.result.username }).eq("id", 1));
      const hook = await tg("setWebhook", { url: `${FN_URL}?r=bot`, secret_token: s.webhook_secret, allowed_updates: ["message", "callback_query"] });
      await tg("setChatMenuButton", { menu_button: { type: "web_app", text: "Приложение", web_app: { url: s.app_url } } });
      await tg("setMyDescription", { description: "Приложение для тренировок: твоё расписание, напоминания, абонемент и сообщения от тренера. Нажми «Старт»." });
      await tg("setMyShortDescription", { short_description: "Приложение для тренировок: расписание, напоминания, твой абонемент и сообщения от тренера." });
      return json({ ok: true, bot: meInfo.result.username, webhook: hook?.ok ?? false });
    }
    if (req.method !== "POST") return json({ ok: true, app: "ironcode" });
    return json(await handleApi(req));
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.message }, e.status);
    console.log("error", e instanceof Error ? e.stack : e);
    return json({ error: "Ошибка сервера. Попробуйте ещё раз." }, 500);
  }
});
