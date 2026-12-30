// Iron Code Fitness — app (trainer and client screens).
"use strict";

const API = "https://csrxzonnwzdwvfldomkp.supabase.co/functions/v1/app";
const TG = window.Telegram && window.Telegram.WebApp && window.Telegram.WebApp.initData ? window.Telegram.WebApp : null;
const LOGO = "icons/icon-192.png";
const VERSION = "123";
const TRAINER_CHAT = "https://t.me/eduardvlc";

const DOW_SHORT = ["", "Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];
const MONTHS_PREP = ["январе", "феврале", "марте", "апреле", "мае", "июне", "июле", "августе", "сентябре", "октябре", "ноябре", "декабре"];
const DOW_LONG = ["", "Понедельник", "Вторник", "Среда", "Четверг", "Пятница", "Суббота", "Воскресенье"];
const MONTHS_GEN = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"];
const MONTHS = ["Январь", "Февраль", "Март", "Апрель", "Май", "Июнь", "Июль", "Август", "Сентябрь", "Октябрь", "Ноябрь", "Декабрь"];

const state = { me: null, today: null };
const STANDALONE = !TG && (window.navigator.standalone === true || window.matchMedia("(display-mode: standalone)").matches);
if (STANDALONE) document.documentElement.classList.add("standalone");
function pageScrollY() { return STANDALONE ? $app.scrollTop : window.pageYOffset; }
function setScrollY(y) { if (STANDALONE) $app.scrollTop = y; else window.scrollTo(0, y); }
function scrollToTop() { if (STANDALONE) $app.scrollTop = 0; else window.scrollTo(0, 0); }
const $app = document.getElementById("app");

// ---------- helpers ----------
function esc(s) { return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }
function storeGet(k) { try { return localStorage.getItem(k); } catch { return null; } }
function storeSet(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch {} }

// Requests that only read data: safe to repeat if the connection drops.
const READ_ACTIONS = new Set(["me", "home", "today", "schedule", "week_rules", "clients", "client_get", "payments", "tariff_stats", "notes_all", "rules", "program_get", "progress", "workout", "preview", "self", "login_poll"]);
// Screens open instantly from the last loaded data; fresh data is fetched in the background
// and the screen is quietly redrawn only if something changed. Any change (save, mark, pay…) clears it.
const NO_CACHE = new Set(["me", "login_poll", "preview"]);
const EDIT_PAGES = new Set(["weights", "me", "workout"]); // never redrawn under the user's fingers
const apiCache = new Map();
let cacheGen = 0;
function clearApiCache() { apiCache.clear(); cacheGen++; if (typeof liveTabs !== "undefined") liveTabs.clear(); }
function pageOfHash() { return location.hash.replace(/^#\//, "").split(/[/?]/)[0]; }
async function api(action, data = {}) {
  const key = READ_ACTIONS.has(action) && !NO_CACHE.has(action) ? action + JSON.stringify(data) : null;
  if (!key) { if (!READ_ACTIONS.has(action)) clearApiCache(); return apiNet(action, data).finally(() => { if (!READ_ACTIONS.has(action)) clearApiCache(); }); }
  const hit = apiCache.get(key);
  if (hit) {
    if (Date.now() - hit.at > 3000 && !hit.busy) revalidate(key, action, data, hit);
    return JSON.parse(hit.json);
  }
  const gen = cacheGen;
  const json = await apiNet(action, data);
  if (gen === cacheGen) apiCache.set(key, { json: JSON.stringify(json), at: Date.now() });
  return json;
}
async function revalidate(key, action, data, hit) {
  hit.busy = true;
  const gen = cacheGen, hash = location.hash;
  try {
    const fresh = JSON.stringify(await apiNet(action, data));
    if (gen !== cacheGen) return;
    const changed = fresh !== hit.json;
    apiCache.set(key, { json: fresh, at: Date.now() });
    if (changed && location.hash === hash && !EDIT_PAGES.has(pageOfHash()) && !document.querySelector(".overlay")
      && !document.body.classList.contains("typing") && !(document.activeElement && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName))) quietRoute();
  } catch {} finally { hit.busy = false; }
}
// Redraw the current screen in place: no spinner, same scroll position.
let quiet = false;
function quietRoute() {
  const y = STANDALONE ? $app.scrollTop : window.scrollY;
  if (pageOfHash() === "schedule" && typeof sched !== "undefined") sched.data = null;
  quiet = true;
  try { route(); } finally { quiet = false; }
  setTimeout(() => setScrollY(y), 0);
}
// Load the main sections in the background so the first tap on each is instant too.
function prefetchMain() {
  if (!state.me || state.me.role !== "trainer") return;
  for (const [a, d] of [["today", {}], ["clients", {}], ["week_rules", {}], ["schedule", schedWindow(localToday())]]) api(a, d).catch(() => {});
  api("self").then((me) => api("workout", { client_id: me.id })).catch(() => {});
}
async function apiNet(action, data = {}) {
  const headers = { "Content-Type": "application/json" };
  const sess = storeGet("session");
  if (sess) headers["x-session"] = sess;
  if (TG) headers["x-init-data"] = TG.initData;
  const body = JSON.stringify({ action, ...data });
  const tries = READ_ACTIONS.has(action) ? 3 : 1;
  let res;
  for (let i = 0; i < tries; i++) {
    const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), 20000) : null;
    try { res = await fetch(API, { method: "POST", headers, body, cache: "no-store", signal: ctrl ? ctrl.signal : undefined }); break; }
    catch (e) {
      if (i === tries - 1) throw new Error("Нет связи с сервером. Проверьте интернет и попробуйте ещё раз.");
      await new Promise((r) => setTimeout(r, 700 * (i + 1)));
    }
    finally { if (timer) clearTimeout(timer); }
  }
  const json = await res.json().catch(() => ({}));
  if (json.session) storeSet("session", json.session);
  if (res.status === 401) { storeSet("session", null); const e = new Error(json.error || "Нужно войти"); e.auth = true; throw e; }
  if (!res.ok) throw new Error(json.error || "Ошибка. Попробуйте ещё раз.");
  return json;
}
let toastTimer;
function toast(msg) {
  const t = document.getElementById("toast");
  t.textContent = msg; t.classList.add("show");
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove("show"), 2600);
}
async function run(fn, okMsg) {
  try { const r = await fn(); if (okMsg) toast(okMsg); return r; }
  catch (e) { toast(e.message || "Ошибка"); if (e.auth) route(); return null; }
}
function addDays(d, n) { const x = new Date(d + "T12:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); }
function weekdayOf(d) { const w = new Date(d + "T12:00:00Z").getUTCDay(); return w === 0 ? 7 : w; }
function mondayOf(d) { return addDays(d, 1 - weekdayOf(d)); }
function dayNum(d) { return Number(d.slice(8, 10)); }
function humanDay(d) { return `${DOW_LONG[weekdayOf(d)]}, ${dayNum(d)} ${MONTHS_GEN[Number(d.slice(5, 7)) - 1]}`; }
function shortDay(d) { return `${DOW_SHORT[weekdayOf(d)]}, ${dayNum(d)} ${MONTHS_GEN[Number(d.slice(5, 7)) - 1]}`; }
function monthName(p) { return MONTHS[Number(p.slice(5, 7)) - 1]; }
function monthTitle(p) { return `${monthName(p)} ${p.slice(0, 4)}`; }
function shiftMonth(p, n) { let y = Number(p.slice(0, 4)), m = Number(p.slice(5, 7)) + n; while (m > 12) { m -= 12; y++; } while (m < 1) { m += 12; y--; } return `${y}-${String(m).padStart(2, "0")}`; }
function mins(t) { const [h, m] = String(t).split(":").map(Number); return h * 60 + (m || 0); }
// A free hour is hidden when a training starts less than an hour before or after it (e.g. 18:30 covers 18:00 and 19:00).
function clashes(time, busyTimes) { return busyTimes.some((b) => b !== time && Math.abs(mins(b) - mins(time)) < 60); }
function plural(n, one, few, many) { const a = Math.abs(n) % 100, b = a % 10; return `${n} ${a > 10 && a < 20 ? many : b === 1 ? one : b >= 2 && b <= 4 ? few : many}`; }
function initials(n) { return String(n || "?").split(/\s+/).filter((w) => /^[A-Za-zА-Яа-яЁё]/.test(w)).slice(0, 2).map((w) => w[0].toUpperCase()).join(""); }
function relDay(d) { if (d === state.today) return "Сегодня"; if (d === addDays(state.today, 1)) return "Завтра"; return shortDay(d); }
function dateTimeShort(iso) { const d = new Date(iso); return `${d.getDate()} ${MONTHS_GEN[d.getMonth()]}, ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; }
function dateShort(iso) { const d = new Date(iso); return `${d.getDate()} ${MONTHS_GEN[d.getMonth()]}`; }
function lastSeen(iso) {
  if (!iso) return "ещё не заходил";
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
  if (days <= 0) return "был сегодня"; if (days === 1) return "был вчера";
  if (days < 7) return `был ${days} дн назад`; if (days < 30) return `был ${Math.floor(days / 7)} нед назад`;
  return "давно не заходил";
}

const svg = (d, s = 22) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const CAL = '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>';
const DB = '<path d="M6.5 6.5v11M17.5 6.5v11M3 9v6M21 9v6M6.5 12h11"/>';
const I = {
  back: svg('<path d="M15 18l-6-6 6-6"/>', 20),
  uplus: svg('<circle cx="9" cy="8" r="4"/><path d="M2 21v-1a6 6 0 0 1 12 0v1M19 8v6M16 11h6"/>', 21), right: svg('<path d="M9 18l6-6-6-6"/>', 18), left: svg('<path d="M15 18l-6-6 6-6"/>', 18),
  home: svg('<path d="M3 10.5L12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/>'),
  homeOn: svg('<path d="M3 10.5L12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z" fill="currentColor"/>'),
  usersOn: svg('<circle cx="9" cy="7" r="4" fill="currentColor"/><path d="M3 21v-2a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v2z" fill="currentColor"/><path d="M16 3.1a4 4 0 0 1 0 7.8M21 21v-2a4 4 0 0 0-3-3.9"/>'),
  calOn: svg('<rect x="3" y="4" width="18" height="18" rx="2" fill="currentColor"/><path d="M16 2v4M8 2v4"/><path d="M7 10h10" stroke="#fff"/>'),
  dumbbellOn: svg(DB).replace('stroke-width="2"', 'stroke-width="3"'),
  me: svg('<circle cx="12" cy="12" r="10"/><circle cx="12" cy="10" r="3.2"/><path d="M6.4 18.6a6.4 6.4 0 0 1 11.2 0"/>'),
  meOn: svg('<circle cx="12" cy="12" r="10" fill="currentColor"/><circle cx="12" cy="10" r="3.4" fill="#fff" stroke="none"/><path d="M6 18.9a6.8 6.8 0 0 1 12 0z" fill="#fff" stroke="none"/>'),
  users: svg('<circle cx="9" cy="7" r="4"/><path d="M3 21v-2a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v2M16 3.1a4 4 0 0 1 0 7.8M21 21v-2a4 4 0 0 0-3-3.9"/>'),
  cal: svg(CAL), cal18: svg(CAL, 18), cal14: svg(CAL, 14),
  dumbbell: svg(DB), dumbbell18: svg(DB, 18),
  trend: svg('<path d="M3 17l6-6 4 4 8-8"/><path d="M14 7h7v7"/>'),
  more: svg('<circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/>'),
  card: svg('<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20"/>'),
  note: svg('<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6"/>'),
  bell: svg('<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>'),
  gear: svg('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>'),
  send: svg('<path d="M22 2L11 13M22 2l-7 20-4-9-9-4 20-7z"/>', 18),
  plus: svg('<path d="M12 5v14M5 12h14"/>', 20), x: svg('<path d="M18 6L6 18M6 6l12 12"/>', 18), check: svg('<path d="M20 6L9 17l-5-5"/>', 18),
  up: svg('<path d="M18 15l-6-6-6 6"/>', 18), down: svg('<path d="M6 9l6 6 6-6"/>', 18), trash: svg('<path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/>', 18),
  search: svg('<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/>', 20), link: svg('<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>', 18),
  eye: svg('<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>', 18), pen: svg('<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>', 16),
  thermo: svg('<path d="M14 14.76V3.5a2.5 2.5 0 0 0-5 0v11.26a4.5 4.5 0 1 0 5 0z"/>'), plane: svg('<path d="M17.8 19.2L16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.5-.1 1 .3 1.3L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.3c.3.4.8.5 1.3.3l.5-.2c.4-.3.6-.7.5-1.2z"/>'),
  pin: svg('<path d="M12 17v5"/><path d="M9 10.76V6h6v4.76l2 2.24v2H7v-2z"/>', 18), user: svg('<circle cx="12" cy="8" r="4"/><path d="M4 21v-1a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v1"/>', 18),
  list: svg('<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>', 18), bolt: svg('<path d="M13 2L3 14h9l-1 8 10-12h-9z"/>', 14),
  undo: svg('<path d="M9 14L4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-1"/>', 16), chat: svg('<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>', 20),
};

function loading() { if (!quiet) $app.innerHTML = '<div class="spin" aria-label="Загрузка"></div>'; }
// The highlighted pill under the active icon — copied from Instagram, measured frame by frame (60 fps):
// - it keeps its size: it slides as one capsule, it does not stretch across the icons;
// - every move takes about the same time (~0.26 s) whatever the distance, so a far jump is simply faster;
//   it starts quickly and slows down softly at the end;
// - to a neighbour it bulges a tiny bit (≈10 %) at the start of the move;
// - only on the first and last icon it runs a little past its place into the edge (≈15 % of its width)
//   and comes back. In the middle it lands without any bounce.
// Drawn with transforms only (smooth on iPhone). Positions are in cells (6 equal cells).
const NAV_N = 5; // icons in the bottom bar
const PILL_W = 100 / NAV_N;
function pillEdges(p, a, b) { p.style.left = `${a * PILL_W}%`; p.style.right = `${(NAV_N - 1 - b) * PILL_W}%`; }
function pillMove(p, to, from, start) {
  p.style.transition = "border-radius .5s, background .3s";
  pillEdges(p, to, to);
  if (to === from || !p.animate) return;
  const c = p.parentElement.clientWidth / NAV_N, dist = Math.abs(to - from);
  p.style.transformOrigin = "50% 50%";
  // position of the pill's centre relative to its place, and its width — in cells
  const at = (x, w = 1) => ({ transform: `translateX(${(x - to) * c}px) scaleX(${w})` });
  const first = start ? at((start[0] + start[1]) / 2, start[1] - start[0] + 1) : at(from);
  const edge = to === 0 || to === NAV_N - 1;
  const go = "cubic-bezier(.25,.8,.25,1)";
  const frames = [{ ...first, offset: 0, easing: go }];
  if (dist === 1 && !start) frames.push({ ...at(from + (to - from) * 0.3, 1.1), offset: 0.3, easing: go });
  if (edge) {
    const w = 0.86, sq = (1 - w) / 2; // flattened against the end of the bar, never past it
    frames.push({ ...at(to + (to === 0 ? -sq : sq), w), offset: 0.62, easing: "cubic-bezier(.3,0,.3,1)" });
    frames.push({ ...at(to), offset: 1 });
    p.animate(frames, { duration: 430 });
  } else {
    frames.push({ ...at(to), offset: 1 });
    p.animate(frames, { duration: 260 });
  }
}
let navLast = -1;
function nav(active) {
  const items = [["today", "Главная", I.home], ["clients", "Клиенты", I.users], ["schedule", "Расписание", I.cal], ["weights", "Веса", I.dumbbell], ["me", "Профиль", I.me]];
  const ON = { today: I.homeOn, clients: I.usersOn, schedule: I.calOn, weights: I.dumbbellOn, me: I.meOn };
  // Everything of the trainer's own (program, progress, payments, notes, broadcast, settings) lives under «Профиль».
  if (["trainer", "more", "payments", "notes", "broadcast", "settings"].includes(active)) active = "me";
  const idx = Math.max(0, items.findIndex(([k]) => k === active));
  const from = navLast < 0 ? idx : navLast;
  navLast = idx;
  if (from !== idx) requestAnimationFrame(() => requestAnimationFrame(() => {
    const p = document.querySelector("#app .nav .pill"); if (p) pillMove(p, idx, from);
  }));
  return `<nav class="nav" aria-label="Разделы"><div class="in"><span class="pill" style="left:${from * PILL_W}%;right:${(NAV_N - 1 - from) * PILL_W}%"></span>${items.map(([k, t, ic]) => `<a href="#/${k}" class="${k === active ? "on" : ""}" aria-label="${t}"><i class="i0">${ic}</i><i class="i1">${ON[k]}</i><span>${t}</span></a>`).join("")}</div></nav>`;
}
function topbar(href, right = "") { return `<div class="topbar">${href ? `<a class="back" href="${href}" aria-label="Назад">${I.back}</a>` : ""}<div class="grow"></div>${right}</div>`; }
function title(h, sub = "", right = "") { return `<div class="title"><div class="tt"><h1>${esc(h)}</h1>${sub ? `<div class="sub">${esc(sub)}</div>` : ""}</div>${right ? `<div class="hbtns">${right}</div>` : ""}</div>`; }
// Pages opened from the profile: back button on the left, name in the middle (like iPhone).
function subTitle(h, sub = "", back = "#/me") { return `<div class="title sp"><a class="ib" href="${back}" aria-label="Назад">${I.back}</a><div class="tt"><h1>${esc(h)}</h1>${sub ? `<div class="sub">${esc(sub)}</div>` : ""}</div><span class="ib-sp"></span></div>`; }
// Client name that sticks to the top once the big name plate has scrolled away (weights / workout).
function whoBar(name) { return `<div class="whobar-wrap" aria-hidden="true"><div class="whobar"><span class="av">${esc(initials(name))}</span><b>${esc(name)}</b></div></div>`; }
// Joint training: everyone of the training by first name, the one being edited in green; tap a name to switch.
function swBtns(people, activeId) { return people.map((p) => `<button class="sw${p.client_id === activeId ? " on" : ""}" data-gp="${p.client_id}" aria-pressed="${p.client_id === activeId}" aria-label="${esc(p.name)}">${esc(p.name.split(" ")[0])}</button>`).join(""); }
// Under the name plate: «Сегодня в 18:00 тренируются вместе:» and the whole group; lead is already safe HTML.
function withLine(lead, people, activeId) { return `<div class="with"><div class="wl">${lead}</div><div class="sws">${swBtns(people, activeId)}</div></div>`; }
// The bar that slides in on scroll, for a joint training: like the single one (initials + full name of the person
// being edited), plus small round initials of the others on the right — tap one to switch.
function groupBar(people, activeId) {
  const a = people.find((p) => p.client_id === activeId) || people[0];
  const bubs = people.filter((p) => p !== a).map((p) => `<button class="bub" data-gp="${p.client_id}" aria-label="Переключиться на ${esc(p.name)}">${esc(initials(p.name))}</button>`).join("");
  return `<div class="whobar-wrap"><div class="whobar"><span class="av">${esc(initials(a.name))}</span><b>${esc(a.name)}</b><span class="bubs">${bubs}</span></div></div>`;
}
// After switching to another person: new bar (stays shown if it was) and new name plate in #ghead.
function swapWho(barHtml, headHtml) {
  const old = $app.querySelector(".whobar-wrap"), was = !!(old && old.querySelector(".whobar.show"));
  if (old) old.outerHTML = barHtml;
  if (was) { const nb = $app.querySelector(".whobar"); if (nb) nb.classList.add("show"); }
  const h = document.getElementById("ghead"); if (h) h.innerHTML = headHtml;
  watchWho();
}
let whoObs = null;
function watchWho() {
  if (whoObs) { whoObs.disconnect(); whoObs = null; }
  const who = $app.querySelector(".who"), bar = $app.querySelector(".whobar");
  if (!who || !bar || typeof IntersectionObserver === "undefined") return;
  whoObs = new IntersectionObserver(([e]) => {
    const top = e.rootBounds ? e.rootBounds.top : 0;
    bar.classList.toggle("show", (!e.isIntersecting && e.boundingClientRect.top < top) || hiddenByKeyboard(who));
  }, { root: STANDALONE ? $app : null });
  whoObs.observe(who);
}
// The iPhone keyboard pushes the whole screen up (the top part goes off the glass). The name bar moves down by the same
// amount so it stays at the visible top, and shows when the big name plate is pushed off.
function kbShift() { return window.visualViewport ? Math.max(0, Math.round(visualViewport.offsetTop)) : 0; }
function hiddenByKeyboard(who) { const y = kbShift(); return y > 0 && who.getBoundingClientRect().bottom < y + 8; }
if (window.visualViewport) {
  const onVV = () => {
    document.documentElement.style.setProperty("--kb-shift", kbShift() + "px");
    const who = $app.querySelector(".who"), bar = $app.querySelector(".whobar");
    if (who && bar && hiddenByKeyboard(who)) bar.classList.add("show");
  };
  visualViewport.addEventListener("resize", onVV); visualViewport.addEventListener("scroll", onVV);
}
const IB = (id, icon, label, cls = "") => `<button class="ib ${cls}" id="${id}" aria-label="${label}">${icon}</button>`;

function openSheet(html) {
  const root = document.getElementById("sheet-root");
  const was = !!root.querySelector(".overlay"); // one sheet replaced by the next: no second slide-in
  root.innerHTML = `<div class="overlay${was ? "" : " enter"}"><div class="sheet" role="dialog" aria-modal="true"><div class="grab" aria-hidden="true"></div>${html}</div></div>`;
  const ov = root.firstElementChild, sh = ov.querySelector(".sheet");
  ov.addEventListener("click", (e) => { if (e.target === ov) dismissSheet(); });
  ov.querySelectorAll("[data-close]").forEach((b) => b.onclick = closeSheet);
  // The slide-in animation must not stay on the sheet, or it would hold it in place while the finger drags it.
  sh.addEventListener("animationend", () => ov.classList.remove("enter"), { once: true });
  sheetDrag(ov, sh);
  const fit = () => { sh.style.touchAction = sh.scrollHeight <= sh.clientHeight + 1 ? "pan-x" : ""; };
  requestAnimationFrame(fit); setTimeout(fit, 450);
  return sh;
}
// Closing by tapping outside or swiping down works like the sheet's own "close"/"no" button.
function dismissSheet() {
  const ov = document.querySelector("#sheet-root .overlay");
  if (!ov) return;
  const b = ov.querySelector("[data-close], [data-a=no]");
  if (b) b.click(); else closeSheet();
}
// Slide the sheet down and remove it. Other code may open a new sheet right away; that one is kept.
function closeSheet() {
  const ov = document.querySelector("#sheet-root .overlay");
  if (!ov) return;
  const sh = ov.querySelector(".sheet");
  ov.className = "overlay-out";
  const y = sh.getBoundingClientRect().height + 40;
  sh.style.transition = "transform .3s cubic-bezier(.32,.72,0,1)";
  sh.style.transform = `translateY(${y}px)`;
  ov.style.transition = "opacity .3s ease"; ov.style.opacity = "0";
  setTimeout(() => ov.remove(), 310);
}
// The sheet follows the finger up and down, like iOS. The page behind fades in as it goes down.
// Pulled far or flicked down: it closes. Let go higher up: it springs back.
function sheetDrag(ov, sh) {
  let y0 = 0, x0 = 0, py = 0, dy = 0, on = false, dead = false, last = [];
  const paint = () => {
    const h = sh.offsetHeight || 1;
    const shown = dy >= 0 ? dy : -Math.pow(-dy, 0.72); // above the top it gives a little, like rubber
    sh.style.transform = `translateY(${shown}px)`;
    const k = 1 - Math.min(1, Math.max(0, dy) / h);
    ov.style.backgroundColor = `rgba(18,20,17,${(0.42 * k).toFixed(3)})`;
    const blur = `blur(${(4 * k).toFixed(2)}px)`;
    ov.style.backdropFilter = blur; ov.style.webkitBackdropFilter = blur;
  };
  sh.addEventListener("touchstart", (e) => {
    if (e.touches.length !== 1) { dead = true; return; }
    y0 = py = e.touches[0].clientY; x0 = e.touches[0].clientX; dy = 0; on = false; dead = false; last = [[Date.now(), y0]];
  }, { passive: true });
  sh.addEventListener("touchmove", (e) => {
    if (dead) return;
    const y = e.touches[0].clientY, x = e.touches[0].clientX;
    if (!on) {
      // Decide on the very first move: iPhone ignores a late "stop scrolling", so the sheet must take the finger at once.
      if (Math.abs(x - x0) > Math.abs(y - y0)) { dead = true; return; } // sideways: chips etc.
      const flat = sh.scrollHeight <= sh.clientHeight + 1;
      const inner = e.target.closest && e.target.closest("textarea, [data-noswipe]");
      if (inner || !(flat || (sh.scrollTop <= 0 && y >= py))) { dead = true; return; } // let the content scroll
      on = true; y0 = py; sh.style.transition = "none"; ov.style.transition = "none";
    }
    e.preventDefault();
    dy = y - y0;
    paint();
    last.push([Date.now(), y]); if (last.length > 5) last.shift();
  }, { passive: false });
  const end = () => {
    if (!on) return;
    on = false;
    const [ta, ya] = last[0], [tb, yb] = last[last.length - 1];
    const v = tb > ta ? (yb - ya) / (tb - ta) : 0; // px per ms, positive = down
    const close = v > 0.5 || (v > -0.3 && dy > Math.min(160, sh.offsetHeight * 0.4));
    if (close) { dismissSheet(); return; }
    sh.style.transition = "transform .45s cubic-bezier(.2,.9,.25,1.04)"; sh.style.transform = "";
    ov.style.transition = "background-color .35s ease, backdrop-filter .35s ease, -webkit-backdrop-filter .35s ease";
    ov.style.backgroundColor = ""; ov.style.backdropFilter = ""; ov.style.webkitBackdropFilter = "";
  };
  sh.addEventListener("touchend", end); sh.addEventListener("touchcancel", end);
}
function sheetHead(t) { return `<div class="sh-h"><h2>${esc(t)}</h2><button class="icon" data-close aria-label="Закрыть">${I.x}</button></div>`; }
// Away dates: from (default today) and until (empty = until returned by hand).
function awaySheet(t) {
  return new Promise((resolve) => {
    const today = localToday();
    const sh = openSheet(`${sheetHead(t)}
      <label class="muted" style="display:block;font-size:14px;margin:4px 2px 6px">С какого числа</label><input class="input" type="date" id="af" value="${today}" min="${today}">
      <label class="muted" style="display:block;font-size:14px;margin:14px 2px 6px">По какое число</label><input class="input" type="date" id="au" min="${today}">
      <div class="muted" style="font-size:13px;line-height:1.4;margin:8px 2px 0">Если не знаете — оставьте пустым, вернёте вручную.</div>
      <button class="btn block" style="margin-top:16px" data-a="yes">Отметить</button>`);
    const af = sh.querySelector("#af"), au = sh.querySelector("#au");
    af.onchange = () => { au.min = af.value || today; if (au.value && au.value < au.min) au.value = au.min; };
    sh.querySelector("[data-close]").onclick = () => { closeSheet(); resolve(null); };
    sh.querySelector('[data-a="yes"]').onclick = () => {
      const from = af.value || today, until = au.value || null;
      if (until && until < from) return toast("Дата окончания раньше начала");
      closeSheet(); resolve({ from, until });
    };
  });
}
function confirmSheet(text, yes = "Да", danger = true) {
  return new Promise((resolve) => {
    const sh = openSheet(`<h2 style="font-size:20px;line-height:1.3">${esc(text)}</h2><div class="btns" style="margin-top:18px"><button class="btn soft" data-a="no">Нет</button><button class="btn ${danger ? "danger" : ""}" data-a="yes">${esc(yes)}</button></div>`);
    sh.querySelector('[data-a="no"]').onclick = () => { closeSheet(); resolve(false); };
    sh.querySelector('[data-a="yes"]').onclick = () => { closeSheet(); resolve(true); };
  });
}
function promptSheet(t, value = "", placeholder = "", okText = "Сохранить", multi = false) {
  return new Promise((resolve) => {
    const sh = openSheet(`${sheetHead(t)}${multi ? `<textarea class="input" rows="4" placeholder="${esc(placeholder)}">${esc(value)}</textarea>` : `<input class="input" value="${esc(value)}" placeholder="${esc(placeholder)}">`}
      <button class="btn block" style="margin-top:14px" data-a="yes">${esc(okText)}</button>`);
    const inp = sh.querySelector("input, textarea");
    setTimeout(() => inp.focus(), 60);
    sh.querySelector("[data-close]").onclick = () => { closeSheet(); resolve(null); };
    sh.querySelector('[data-a="yes"]').onclick = () => { const v = inp.value.trim(); closeSheet(); resolve(v || null); };
  });
}
async function copyText(text, msg) {
  try { await navigator.clipboard.writeText(text); toast(msg); }
  catch { await promptSheet("Скопируйте", text, "", "Готово"); }
}

// ---------- login ----------
function isStandalone() { return window.navigator.standalone === true || window.matchMedia("(display-mode: standalone)").matches; }
function renderLogin(msg) {
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  $app.innerHTML = `<div class="screen no-nav" style="display:flex;flex-direction:column;gap:16px;align-items:center;text-align:center;padding-top:calc(60px + var(--safe-top))">
    <img src="${LOGO}" alt="Iron Code Fitness" style="width:120px;height:120px;border-radius:30px">
    <h1 style="font-size:28px;font-weight:800">Iron Code Fitness</h1>
    <p class="muted" style="margin:0;line-height:1.5">${esc(msg || "Нажмите кнопку, в Telegram нажмите «Старт», потом вернитесь сюда.")}</p>
    <button class="btn block" id="login">Войти через Telegram</button>
    <div id="login-status" class="muted" style="font-size:14px"></div>
    ${ios && !isStandalone() ? `<div class="card" style="text-align:left;font-size:15px;line-height:1.5"><b>Иконка на экране телефона</b><br>Внизу Safari нажмите «Поделиться» → «На экран „Домой“». Потом откройте приложение с иконки и войдите.</div>` : ""}</div>`;
  document.getElementById("login").onclick = startLogin;
}
let pollTimer;
// Home-screen login: the code is remembered, so the login finishes even if iPhone reloads the app
// while the person is in Telegram.
async function startLogin() {
  const r = await run(() => api("login_start"));
  if (!r) return;
  storeSet("loginCode", JSON.stringify({ code: r.code, at: Date.now() }));
  waitLogin();
  const start = r.link.split("start=")[1];
  const bot = r.link.split("t.me/")[1].split("?")[0];
  // Open the Telegram app directly; fall back to the t.me link.
  window.location.href = `tg://resolve?domain=${bot}&start=${start}`;
  setTimeout(() => { if (document.visibilityState === "visible" && !storeGet("session")) window.location.href = r.link; }, 1500);
}
function pendingLogin() {
  try { const p = JSON.parse(storeGet("loginCode") || "null"); return p && Date.now() - p.at < 15 * 60000 ? p.code : null; } catch { return null; }
}
async function checkLogin() {
  const code = pendingLogin();
  if (!code) return false;
  const p = await api("login_poll", { code }).catch(() => null);
  if (p && p.token) { clearInterval(pollTimer); storeSet("loginCode", null); storeSet("session", p.token); boot(); return true; }
  return false;
}
function waitLogin() {
  const st = document.getElementById("login-status");
  if (st) st.textContent = "Ждём подтверждения в Telegram… Нажмите там «Старт» и вернитесь сюда.";
  clearInterval(pollTimer);
  let tries = 0;
  pollTimer = setInterval(async () => {
    if (++tries > 300) { clearInterval(pollTimer); storeSet("loginCode", null); const s2 = document.getElementById("login-status"); if (s2) s2.textContent = "Время вышло. Нажмите «Войти» ещё раз."; return; }
    await checkLogin();
  }, 2000);
}
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && !storeGet("session") && pendingLogin()) checkLogin(); });

// ---------- router ----------
async function boot() {
  if (TG) { try { TG.ready(); TG.expand(); TG.setHeaderColor("#F4F5F1"); TG.setBackgroundColor("#F4F5F1"); } catch {} }
  if (!TG && !storeGet("session")) { renderLogin(); if (pendingLogin()) waitLogin(); return; }
  loading();
  try { state.me = await api("me"); state.today = state.me.today || new Date().toISOString().slice(0, 10); }
  catch (e) {
    if (e.auth) return renderLogin(TG ? "Не получилось войти. Закройте и откройте приложение ещё раз." : null);
    $app.innerHTML = `<div class="center"><div><p>${esc(e.message)}</p><button class="btn" onclick="boot()">Повторить</button></div></div>`;
    return;
  }
  if (!location.hash || location.hash === "#/") location.hash = state.me.role === "trainer" ? "#/today" : "#/home";
  route();
  setTimeout(prefetchMain, 1500);
}
window.boot = boot;
window.addEventListener("hashchange", () => { closeSheet(); route(); });

// Pull down from the top of any screen to refresh: loads the newest data and the newest version of the app.
// Only one gesture at a time, like Instagram: a sideways swipe between sections and pulling down to refresh
// never happen together. Whichever starts first owns the finger until it is lifted.
let gestureLock = null;
document.addEventListener("touchend", () => setTimeout(() => { gestureLock = null; }, 0));
document.addEventListener("touchstart", () => {
  if (!document.documentElement.classList.contains("paging")) document.querySelectorAll(".pg-peek").forEach((e) => e.remove());
}, { passive: true, capture: true });
document.addEventListener("touchcancel", () => setTimeout(() => { gestureLock = null; }, 0));
(function pullToRefresh() {
  // Like Instagram / iPhone: pull the page down, the grey spinner's spokes appear one by one as you pull;
  // let go past the mark and the page stays a little lowered while the spinner turns, then slides back up.
  const el = document.createElement("div");
  el.className = "ptr";
  el.innerHTML = `<svg viewBox="0 0 32 32" width="28" height="28" aria-hidden="true">${Array.from({ length: 8 }, (_, k) =>
    `<line x1="16" y1="4" x2="16" y2="10" stroke-width="3" stroke-linecap="round" transform="rotate(${k * 45} 16 16)"/>`).join("")}</svg>`;
  document.body.appendChild(el);
  const spokes = [...el.querySelectorAll("line")];
  const root = document.documentElement;
  let y0 = null, d = 0, busy = false;
  const HOLD = 56, TRIGGER = 72;
  const canStart = () => pageScrollY() <= 0 && !document.querySelector(".overlay") && !document.body.classList.contains("typing") && !root.classList.contains("paging");
  const setPull = (px, anim) => {
    root.classList.toggle("ptr-anim", !!anim);
    if (px > 0) root.classList.add("ptr-on"); else if (!anim) root.classList.remove("ptr-on");
    else setTimeout(() => { if (root.style.getPropertyValue("--ptr") === "0px") root.classList.remove("ptr-on", "ptr-anim"); }, 380);
    root.style.setProperty("--ptr", px + "px");
    el.style.transform = `translate(-50%, ${Math.max(0, (px - 28) / 2)}px)`;
    el.style.opacity = px > 6 ? "1" : "0";
  };
  const showSpokes = (p) => { const n = Math.round(p * 8); spokes.forEach((l, k) => { l.style.opacity = k < n ? "1" : "0"; }); };
  let x0p = 0;
  document.addEventListener("touchstart", (e) => { if (!busy && canStart()) { y0 = e.touches[0].clientY; x0p = e.touches[0].clientX; d = 0; } else y0 = null; }, { passive: true });
  document.addEventListener("touchmove", (e) => {
    if (y0 === null || root.classList.contains("paging") || gestureLock === "swipe") return;
    const dy = e.touches[0].clientY - y0, dx = e.touches[0].clientX - x0p;
    if (gestureLock !== "ptr") {
      if (Math.abs(dx) > 8 && Math.abs(dx) > dy) { y0 = null; return; } // sideways first: this is a swipe, not a pull
      if (dy > 8) gestureLock = "ptr"; else return;
    }
    if (dy <= 0 || pageScrollY() > 0) { if (d) { d = 0; setPull(0, false); } return; }
    d = Math.min(130, dy * 0.45); // resistance, like the iPhone rubber band
    setPull(d, false);
    showSpokes(Math.min(1, d / TRIGGER));
  }, { passive: true });
  document.addEventListener("touchend", () => {
    if (y0 === null) return;
    y0 = null;
    if (!d) return;
    if (d < TRIGGER) { d = 0; setPull(0, true); return; }
    busy = true;
    showSpokes(1);
    el.classList.add("spinning");
    setPull(HOLD, true);
    const t0 = Date.now();
    refreshAll().finally(() => {
      setTimeout(() => {
        setPull(0, true);
        setTimeout(() => { el.classList.remove("spinning"); busy = false; d = 0; }, 350);
      }, Math.max(0, 600 - (Date.now() - t0))); // let the spinner turn at least a moment
    });
  });
})();
// Fresh data (and the newest version of the app, if it was updated) without closing the app.
async function refreshAll() {
  try {
    const r = await fetch(location.pathname + "?t=" + Date.now(), { cache: "no-store" });
    const html = await r.text();
    const m = html.match(/app\.js\?v=(\d+)/);
    if (m && m[1] !== VERSION) { location.replace(location.pathname + "?v=" + m[1] + location.hash); return new Promise(() => {}); }
  } catch {}
  if (document.querySelector(".overlay") || document.body.classList.contains("typing")) return;
  if (!TG && !storeGet("session")) return boot();
  clearApiCache();
  try { state.me = await api("me"); state.today = state.me.today || state.today; }
  catch (e) { if (e.auth) return boot(); toast(e.message); return; }
  const y = pageScrollY();
  quiet = true; let pr;
  try { pr = route(); } finally { quiet = false; }
  await pr;
  if (y) { if (STANDALONE) $app.scrollTop = y; else window.scrollTo(0, y); }
}
// Keep the field being typed in visible above the keyboard.
document.addEventListener("focusin", (e) => {
  const el = e.target;
  if (!el.matches || !el.matches("input, textarea, select")) return;
  document.body.classList.add("typing");
  const show = () => { try { el.scrollIntoView({ block: "center", behavior: "smooth" }); } catch { el.scrollIntoView(); } };
  setTimeout(show, 300); setTimeout(show, 700);
});
document.addEventListener("focusout", () => setTimeout(() => {
  const a = document.activeElement;
  if (!a || !a.matches || !a.matches("input, textarea, select")) document.body.classList.remove("typing");
}, 100));
if (TG) { try { TG.onEvent("viewportChanged", () => { const a = document.activeElement; if (a && a.matches && a.matches("input, textarea")) a.scrollIntoView({ block: "center" }); }); } catch {} }

// Main sections stay alive like in Instagram: leaving one keeps its page (with everything on it) aside,
// coming back puts the very same page back instantly — no reload. Any change (save, mark, pay…) or
// pulling down to refresh clears them, so nothing stale is ever shown.
const liveTabs = new Map();
let shownHash = "", shownGen = -1;
function keepShownTab() {
  const sc = $app.querySelector(".screen");
  if (!shownHash || !sc || sc.querySelector(".spin") || shownGen !== cacheGen || !TAB_ORDER.includes(pageOfHashStr(shownHash))) return; // changed since: draw fresh next time
  liveTabs.set(shownHash, { node: sc, y: STANDALONE ? $app.scrollTop : window.scrollY, sch: pageOfHashStr(shownHash) === "schedule" ? { ...sched } : null });
}
function pageOfHashStr(h) { return h.replace(/^#\//, "").split(/[/?]/)[0]; }
function route() {
  if (!state.me) return boot();
  const [path, query] = location.hash.replace(/^#\//, "").split("?");
  const [page, a] = path.split("/");
  const qs = new URLSearchParams(query || "");
  document.body.dataset.page = page || "";
  // Safety: no leftover swipe preview or pull offset may stay behind a page (it showed as a blurry double image).
  if (!document.documentElement.classList.contains("paging")) document.querySelectorAll(".pg-peek").forEach((e) => e.remove());
  if (!quiet && document.documentElement.style.getPropertyValue("--ptr") === "0px") document.documentElement.classList.remove("ptr-on", "ptr-anim");
  if (!quiet && location.hash !== shownHash) keepShownTab();
  const keep = !quiet && state.me.role === "trainer" && liveTabs.get(location.hash);
  if (keep && (!keep.sch || keep.sch.day === localToday())) {
    liveTabs.delete(location.hash);
    if (keep.sch) Object.assign(sched, keep.sch);
    $app.replaceChildren(keep.node);
    $app.insertAdjacentHTML("beforeend", nav(page));
    shownHash = location.hash; shownGen = cacheGen;
    if (STANDALONE) $app.scrollTop = keep.y; else window.scrollTo(0, keep.y);
    return;
  }
  shownHash = location.hash; shownGen = cacheGen;
  if (!quiet) scrollToTop();
  if (state.me.role === "guest") return renderGuest();
  if (state.me.role === "client") {
    if (!state.me.form_done) return onboardingScreen();
    if (page === "reminders") return clientReminders();
    return clientHome();
  }
  switch (page) {
    case "clients": return clientsScreen();
    case "client": return clientCard(Number(a), ["schedule", "progress"].includes(qs.get("tab")) ? qs.get("tab") : "profile");
    case "schedule": return scheduleScreen();
    case "move": return moveScreen(Number(a));
    case "weights": return weightsScreen(a ? Number(a) : null);
    case "workout": return workoutScreen(Number(a));
    case "me": return trainerScreen(qs.get("tab") === "progress" ? "progress" : "program");
    case "trainer": location.replace("#/me" + (qs.get("tab") ? "?tab=" + qs.get("tab") : "")); return;
    case "payments": return paymentsScreen(a);
    case "notes": return notesScreen();
    case "broadcast": return broadcastScreen(a);
    case "settings": return settingsScreen();
    case "more": location.replace("#/me"); return;
    case "preview": return previewScreen(Number(a));
    default: return todayScreen();
  }
}
function renderGuest() {
  const bot = state.me.bot_username;
  $app.innerHTML = `<div class="screen no-nav center" style="flex-direction:column;gap:14px">
    <img src="${LOGO}" alt="" style="width:96px;height:96px;border-radius:24px"><h1 style="font-size:24px;font-weight:800">Почти готово</h1>
    <p class="muted" style="margin:0;line-height:1.5">Откройте бота в Telegram и нажмите «Старт».</p>
    ${bot ? `<a class="btn block" href="https://t.me/${esc(bot)}">Открыть бота</a>` : ""}
    <button class="btn soft block" onclick="state.me=null;boot()">Я нажал «Старт»</button></div>`;
}

// =====================================================================
// TRAINER: Today
// =====================================================================
async function todayScreen() {
  loading();
  const [d, cl, pm] = await Promise.all([run(() => api("today")), run(() => getClients(true)), api("payments").catch(() => null)]);
  if (!d || !cl) return;
  // Small line under the tiles: money for the month being collected (from the 20th it is already the next month).
  const eur = (n) => Number(n || 0).toLocaleString("ru-RU") + " €";
  const cap = (x) => (x || "").charAt(0).toUpperCase() + (x || "").slice(1);
  // Paid ahead = paid for this month before its collection started (the 20th of the month before).
  // They are left out of the line until their next real payment is due.
  if (pm && /^\d{4}-\d{2}$/.test(pm.period)) {
    const [y, m] = pm.period.split("-").map(Number);
    const from = new Date(y, m - 2, 20).getTime();
    const real = pm.paid.filter((x) => !x.date || new Date(x.date).getTime() >= from);
    pm.paid = real; pm.received = real.reduce((a, x) => a + (x.amount || 0), 0); pm.expected = pm.received + (pm.owed || 0);
  }
  const payLine = pm ? `<a href="#/payments" class="payline">
      <div class="pl1"><b>${esc(cap(pm.period_name || new Date(pm.period + "-15T12:00:00").toLocaleString("ru-RU", { month: "long" })))}</b><span><b class="green">${eur(pm.received)}</b> <span class="muted">из ${eur(pm.expected)}</span></span></div>
      <div class="progress"><div style="width:${pm.expected ? Math.round(pm.received / pm.expected * 100) : 0}%"></div></div>
      <div class="pl2 muted"><span>Оплатили ${plural(pm.paid.length, "человек", "человека", "человек")}</span><span>${pm.unpaid.length ? `осталось ${eur(pm.owed)} · ${plural(pm.unpaid.length, "человек", "человека", "человек")}` : "все оплатили"}</span></div></a>` : "";
  state.today = d.today;
  // Who trains with me, and who of them actually brings money.
  const g = groupPeople(cl.clients);
  const people = g.all, payingList = g.paying;
  const why = [g.ahead.length ? `${g.ahead.length} оплатили наперёд` : "", g.free.length ? `${g.free.length} бесплатно` : "", g.unpaid.length ? `${g.unpaid.length} не оплатили` : ""].filter(Boolean).join(", ");
  const renew = d.renew.map((c) => `<a class="row" href="#/client/${c.id}"><span class="grow"><span class="t">${esc(c.name)}</span><span class="s">${esc(c.tariff_text)}</span></span>
    <span class="badge ${c.state === "expired" ? "bad" : "warn"}">${esc(c.state === "expired" && c.label === "не оплачено" ? "истёк" : c.label)}</span></a>`).join("");
  const isToday = d.trainings_day === d.today;
  const tr = d.trainings.map((t) => `<div class="row" data-go="1" role="button" style="cursor:pointer"><span style="width:62px"><b style="font-size:18px">${t.time}</b><br><span class="dim" style="font-size:11px;font-weight:700">${isToday ? "СЕГОДНЯ" : "ЗАВТРА"}</span></span>
    <span class="grow">${t.people.map((p) => `<span class="t" style="display:flex;align-items:center;gap:8px"><span class="dot g"></span>${esc(p.name)}</span>${p.unpaid ? '<span class="s" style="margin:-2px 0 2px 16px;color:var(--red-text)">не оплачено</span>' : ""}`).join("")}</span></div>`).join("");
  $app.innerHTML = `<div class="screen">
    ${title("Главная", humanDay(d.today).toLowerCase())}
    <div class="stats"><button type="button" class="stat" data-st="all"><b>${people.length}</b><span>Всего тренируются</span></button><button type="button" class="stat" data-st="paying" style="background:var(--lime-soft)"><b class="green">${payingList.length}</b><span>Платят</span></button><button type="button" class="stat" data-st="today"><b>${d.stats.today}</b><span>Тренировок сегодня</span></button></div>
    ${payLine}
    ${d.newbies.length ? `<div class="sec"><h2>Новые клиенты <span class="count">${d.newbies.length}</span></h2></div><div class="list">${d.newbies.map((c) => `<a class="row" href="#/client/${c.id}"><span class="avatar">${esc(initials(c.name))}</span><span class="grow"><span class="t">${esc(c.name)}</span><span class="s">Заполнил анкету — укажите тариф и расписание</span></span><span class="chev">${I.right}</span></a>`).join("")}</div>` : ""}
    <div class="sec"><h2>Скоро продлевать ${d.renew.length ? `<span class="count">${d.renew.length}</span>` : ""}</h2></div>
    ${d.renew.length ? `<div class="list">${renew}</div>` : `<div class="card empty">Все оплатили</div>`}
    <div class="sec"><h2>Тренировки ${isToday ? "сегодня" : "завтра"}</h2></div>
    ${d.trainings.length ? `<div class="list">${tr}</div>` : `<div class="card empty">Тренировок нет</div>`}
  </div>${nav("today")}`;
  // Tiles: tap to see who is behind the number.
  const peopleSheet = (h, list, money) => {
    const total = list.reduce((a, c) => a + (c.price || 0), 0);
    const sh = openSheet(`<h2 style="font-size:20px">${esc(h)} · ${list.length}</h2>
      <div class="list" style="margin-top:12px;max-height:60vh;overflow:auto">${list.map((c) => `<a class="row" href="#/client/${c.id}"><span class="grow"><span class="t">${esc(c.name)}</span><span class="s">${esc(c.tariff_text || "")}</span></span>${money ? `<b>${c.price || 0} €</b>` : ""}</a>`).join("") || '<div class="row muted">Никого</div>'}</div>
      ${money ? `<div style="display:flex;justify-content:space-between;font-size:18px;font-weight:800;margin:14px 4px 0"><span>Итого</span><span class="green">${total} €</span></div>` : ""}`);
    sh.querySelectorAll("a.row").forEach((a) => a.addEventListener("click", closeSheet));
  };
  $app.querySelector('[data-st="all"]').onclick = () => peopleSheet("Всего тренируются", people, false);
  $app.querySelector('[data-st="paying"]').onclick = () => peopleSheet("Платят", payingList, true);
  // The «today» tile and any training below (any name in it) open the schedule list on that day.
  const goSched = (day) => {
    state.today = localToday();
    sched.view = "list"; storeSet("schedView", "list"); sched.day = day || state.today; sched.wd = null; sched.data = null; sched.jump = !day || day === state.today;
    location.hash = "#/schedule";
  };
  $app.querySelector('[data-st="today"]').onclick = () => goSched();
  $app.querySelectorAll("[data-go]").forEach((r) => r.onclick = () => goSched(d.trainings_day));
}

// =====================================================================
// TRAINER: Clients
// =====================================================================
let clientsCache = null;
// A person becomes a client only after registering through the bot (anketa filled), or when the trainer adds them by hand.
// A newbie added for one trial training, or someone who only pressed «Start», is not shown among clients.
const isRealClient = (c) => c.form_done || (c.status === "active" && c.tariff !== "trial");
async function getClients(force) {
  if (!clientsCache || force) { const r = await api("clients"); clientsCache = r ? { ...r, clients: (r.clients || []).filter(isRealClient) } : r; }
  return clientsCache;
}
const clientsUi = { filter: "all", q: "" };

function payBadge(c) {
  const p = c.pay || {};
  if (c.status === "new") return '<span class="badge dark">Новый</span>';
  if (p.state === "none") return `<span class="badge grey">${esc(p.label)}</span>`;
  if (isAhead(c)) return `<span class="badge dark">наперёд до ${MONTHS[Number(p.until.slice(5, 7)) - 1].slice(0, 3).toLowerCase()}</span>`;
  if (p.state === "ok") return `<span class="badge ok">✓ ${esc(p.label)}</span>`;
  if (p.state === "soon") return `<span class="badge warn">${esc(p.label)}</span>`;
  return `<span class="badge bad">${esc(p.label)}</span>`;
}
// Split everyone who trains into groups. Computed from payment dates every time,
// so a prepaid client returns to "paying" by himself when his last paid month comes.
function billingMonthOf(today) { return Number(today.slice(8, 10)) >= 20 ? shiftMonth(today.slice(0, 7), 1) : today.slice(0, 7); }
function isAhead(c) { return isMonthlyTariff(c) && c.pay && c.pay.state === "ok" && c.pay.until && c.pay.until > billingMonthOf(state.today); }
function isMonthlyTariff(c) { return c.tariff === "1x" || c.tariff === "2x" || c.tariff === "3x" || c.tariff === "online"; }
function groupPeople(list) {
  const all = list.filter((c) => c.status === "active" && c.tariff !== "trial");
  const free = all.filter((c) => c.tariff === "free" || c.tariff === "none");
  const unpaid = all.filter((c) => !free.includes(c) && c.pay && c.pay.state === "expired");
  const ahead = all.filter(isAhead);
  const paying = all.filter((c) => !free.includes(c) && !unpaid.includes(c) && !ahead.includes(c));
  return { all, free, unpaid, ahead, paying };
}
async function clientsScreen() {
  loading();
  const data = await run(() => getClients(true));
  if (!data) return;
  const cs = data.clients;
  const F = [
    ["all", "Все", () => true], ["paying", "Платят", (c) => groupPeople([c]).paying.length > 0], ["ahead", "Наперёд", isAhead], ["unpaid", "Не оплатили", (c) => c.pay && c.pay.state === "expired"], ["new", "Новые", (c) => c.status === "new" || (c.linked && !c.form_done)],
    ["3x", "3 р/нед", (c) => c.tariff === "3x"], ["2x", "2 р/нед", (c) => c.tariff === "2x"], ["1x", "1 р/нед", (c) => c.tariff === "1x"], ["online", "Онлайн", (c) => c.tariff === "online"],
    ["pack", "Пакет", (c) => c.tariff === "pack"], ["free", "Бесплатно", (c) => c.tariff === "free"], ["trial", "Новички", (c) => c.tariff === "trial"],
    ["nutrition", "Питание", (c) => c.nutrition], ["away", "Отсутствуют", (c) => c.away],
  ].filter(([k, , f], i) => i === 0 || cs.some(f) || k === clientsUi.filter);
  const draw = () => {
    const f = (F.find((x) => x[0] === clientsUi.filter) || F[0])[2];
    const q = clientsUi.q.toLowerCase();
    const list = cs.filter(f).filter((c) => !q || c.name.toLowerCase().includes(q) || String(c.tg_username || "").toLowerCase().includes(q));
    document.getElementById("clist").innerHTML = list.length ? list.map((c) => {
      const lines = [];
      if (c.tg_username) lines.push(`<span class="s">@${esc(c.tg_username)}</span>`);
      if (c.schedule_text) lines.push(`<span class="s" style="display:flex;gap:6px;align-items:center">${I.cal14} ${esc(c.schedule_text)}</span>`);
      lines.push(`<span class="s green">${esc(c.tariff_text)}${c.price ? " · " + c.price + " €" : ""}</span>`);
      if (c.linked) lines.push(`<span class="s" style="display:flex;gap:6px;align-items:center"><span class="dot"></span>${c.form_done ? lastSeen(c.last_seen_at) : "заполняет анкету"}</span>`);
      else lines.push(`<span class="s amber">не подключён к боту</span>`);
      if (c.away) lines.push(`<span class="s amber">${c.away_reason === "sick" ? "Болеет" : "Отсутствует"}${c.away_note ? " · " + esc(c.away_note) : ""}</span>`);
      return `<a class="row" href="#/client/${c.id}" style="align-items:flex-start;padding:14px 16px"><span class="avatar">${esc(initials(c.name))}</span>
        <span class="grow"><span class="t" style="font-size:17px;font-weight:700">${esc(c.name)}</span>${lines.join("")}</span>
        <span style="display:flex;flex-direction:column;align-items:flex-end;gap:10px">${payBadge(c)}<span class="chev">${I.right}</span></span></a>`;
    }).join("") : '<div class="empty">Никого не найдено</div>';
  };
  $app.innerHTML = `<div class="screen">
    ${title("Клиенты", `${groupPeople(cs).all.length} тренируются · ${groupPeople(cs).paying.length} платят`, IB("share", I.uplus, "Пригласить клиента: ссылка на бота"))}
    <label class="search">${I.search}<input type="search" id="q" placeholder="Поиск по имени или @нику" aria-label="Поиск" value="${esc(clientsUi.q)}"></label>
    <div class="chips" style="margin:12px 0">${F.map(([k, t, f]) => `<button class="chip ${k === clientsUi.filter ? "on" : ""}" data-f="${k}">${esc(t)}${k !== "all" ? ` <small>${cs.filter(f).length}</small>` : ""}</button>`).join("")}</div>
    <div class="list" id="clist"></div>
    <p class="muted" style="font-size:14px;line-height:1.5;margin:16px 4px">Клиенты появляются сами, когда нажимают «Старт» в боте <b>@${esc(state.me.bot_username || "")}</b> и заполняют анкету.</p>
  </div>${nav("clients")}`;
  draw();
  document.getElementById("q").oninput = (e) => { clientsUi.q = e.target.value; draw(); };
  document.getElementById("share").onclick = async () => {
    const url = `https://t.me/${state.me.bot_username || "ironcodefitness_bot"}`;
    if (navigator.share) { try { await navigator.share({ url }); return; } catch (e) { if (e && e.name === "AbortError") return; } }
    copyText(url, "Ссылка скопирована — вставьте её в любой чат");
  };
  $app.querySelectorAll("[data-f]").forEach((b) => b.onclick = () => { clientsUi.filter = b.dataset.f; $app.querySelectorAll("[data-f]").forEach((x) => x.classList.toggle("on", x === b)); draw(); });
}
function addClientSheet() {
  let tariff = "3x";
  const T = [["3x", "3 р/нед"], ["2x", "2 р/нед"], ["1x", "1 р/нед"], ["online", "Онлайн"], ["pack", "Пакет"], ["free", "Бесплатно"]];
  const sh = openSheet(`${sheetHead("Новый клиент")}<label class="field"><span>Имя и фамилия</span><input class="input" id="nm" placeholder="Например: Вася Петров"></label>
    <div class="field"><span>Тариф</span><div class="chips wrap" id="tr">${T.map(([k, t]) => `<button class="chip ${k === tariff ? "on" : ""}" data-t="${k}">${t}</button>`).join("")}</div></div>
    <button class="btn block" style="margin-top:16px" id="ok">Добавить</button>
    <p class="muted" style="font-size:13px;line-height:1.45;margin:10px 2px 0">После добавления в карточке будет личная ссылка — отправьте её клиенту, чтобы он подключился к боту.</p>`);
  sh.querySelectorAll("[data-t]").forEach((b) => b.onclick = () => { tariff = b.dataset.t; sh.querySelectorAll("[data-t]").forEach((x) => x.classList.toggle("on", x === b)); });
  sh.querySelector("#ok").onclick = async () => {
    const name = sh.querySelector("#nm").value.trim();
    if (!name) return toast("Введите имя");
    const r = await run(() => api("client_add", { name, tariff }), "Клиент добавлен");
    if (r) { closeSheet(); location.hash = `#/client/${r.id}`; }
  };
}

// ---------- client card ----------
async function clientCard(id, tab, quiet) {
  if (!quiet) loading();
  const d = await run(() => api("client_get", { id }));
  if (!d) return;
  const c = d.client, P = d.prices;
  const reload = async (t = tab) => {
    if (t !== tab) { location.hash = `#/client/${id}?tab=${t}`; return; }
    const y = pageScrollY();
    await clientCard(id, t, true);
    setScrollY(y);
  };
  const ps = d.pay_state || {};
  const untilText = c.tariff === "pack" ? `${c.pack_left} трен.` : ps.state === "none" ? ps.label : d.paid_until ? `до конца ${MONTHS_GEN[Number(d.paid_until.slice(5, 7)) - 1]}` : "не оплачено";
  const head = `<div class="card"><div style="display:flex;gap:14px;align-items:flex-start">
      <span class="avatar big">${esc(initials(c.name))}</span>
      <div style="flex:1;min-width:0"><div style="display:flex;align-items:center;gap:4px"><h2 style="font-size:22px;font-weight:800">${esc(c.name)}</h2><button class="icon" style="width:30px;height:30px;background:none" id="rename" aria-label="Изменить имя">${I.pen}</button></div>
        ${c.tg_username ? `<div class="muted">@${esc(c.tg_username)}</div>` : ""}<div class="muted" style="font-size:14px">${c.linked ? lastSeen(d.last_seen_at) : "не подключён к боту"}</div>
        <span class="badge ${ps.state === "expired" ? "bad" : ps.state === "soon" ? "warn" : ps.state === "none" ? "grey" : "ok"}" style="display:inline-block;margin-top:8px">Абонемент: ${esc(untilText)}</span></div></div>
    <div class="btns" style="margin-top:14px">${!c.linked && d.invite_link ? `<button class="btn soft sm" id="inv">${I.link} Ссылка для клиента</button>` : ""}
      ${chatLink(d.tg_username || c.tg_username, d.tg_id) ? `<a class="btn soft sm" href="${chatLink(d.tg_username || c.tg_username, d.tg_id)}" data-chat>${I.chat} Написать</a>` : ""}
      <a class="btn soft sm" href="#/preview/${c.id}">${I.eye} Превью</a></div></div>`;
  const status = `<div class="card" style="margin-top:10px"><b style="font-size:17px">Статус клиента</b>
    <div class="muted" style="font-size:14px;line-height:1.4;margin-top:4px">Болеет или уехал — его тренировки убираются из расписания. Когда вернётся, нажмите ещё раз.</div>
    <div class="status3" style="grid-template-columns:1fr 1fr"><button class="sbtn ${(c.away || d.away_until) && d.away_reason === "sick" ? "on" : ""}" data-away="sick">${I.thermo}Болеет</button>
      <button class="sbtn ${(c.away || d.away_until) && d.away_reason !== "sick" ? "on" : ""}" data-away="away">${I.plane}Отсутствует</button></div>
    ${(c.away || d.away_until) && c.away_note ? `<div class="amber" style="font-size:15px;font-weight:700;margin-top:10px">${d.away_reason === "sick" ? "Болеет" : "Отсутствует"} ${esc(c.away_note)}</div>` : ""}</div>`;
  const pin = d.note_pin ? `<div class="pin" style="margin-top:10px">${I.pin}<span class="txt"><b>${esc(d.note_pin)}</b>${d.note_pin_at ? `<br><span class="muted" style="font-size:13px">${dateShort(d.note_pin_at + "T12:00:00")}</span>` : ""}</span><button class="icon" style="background:none;width:30px;height:30px" id="pin-edit" aria-label="Изменить пометку">${I.pen}</button></div>`
    : `<button class="card" id="pin-edit" style="margin-top:10px;width:100%;border:none;display:flex;align-items:center;gap:10px;color:var(--amber-text);font-weight:700;font-size:16px">${I.pin} Добавить пометку</button>`;
  const tabs = `<div class="tabs"><button class="${tab === "profile" ? "on" : ""}" data-tab="profile">${I.user} Профиль</button><button class="${tab === "schedule" ? "on" : ""}" data-tab="schedule">${I.cal18} Расписание</button><button class="${tab === "progress" ? "on" : ""}" data-tab="progress">${I.trend} Прогресс</button></div>`;
  let body = "";
  if (tab === "profile") {
    const st = d.stats;
    const T = [["1x", "1 р/нед", (P["1x"] ?? 150) + " €"], ["2x", "2 р/нед", P["2x"] + " €"], ["3x", "3 р/нед", P["3x"] + " €"], ["online", "Онлайн", P.online + " €"], ["pack8", "Пакет 8 трен.", P.pack8 + " €"], ["pack12", "Пакет 12 трен.", P.pack12 + " €"], ["free", "Бесплатно", "0 €"]];
    const curT = c.tariff === "pack" ? "pack" + c.pack_size : c.tariff; // the two packs are two separate tariffs on screen
    body = `<div class="card"><b style="font-size:17px">Статистика</b><div class="kv" style="margin-top:12px">
        <div><b>${st.done}</b><span>провёл</span></div><div><b style="color:${st.missed ? "var(--red-text)" : "inherit"}">${st.missed}</b><span>не пришёл</span></div>
        <div><b>${st.ahead}</b><span>впереди</span></div><div><b class="green">${st.rate == null ? "—" : st.rate + "%"}</b><span>доходимость</span></div></div></div>
      <div class="sec"><h2>Тариф</h2>${c.tariff === "none" ? '<b class="muted" style="font-size:17px">Без абонемента</b>' : `<b class="green" style="font-size:20px">${c.price} €${c.tariff === "pack" ? " / пакет" : c.price ? " / мес" : ""}</b>`}</div>
      <div class="chips wrap">${T.map(([k, t, p]) => `<button class="chip ${curT === k ? "on" : ""}" data-tariff="${k}">${t} <small>${p}</small></button>`).join("")}${c.tariff === "trial" ? '<button class="chip on">Новичок</button>' : ""}</div>
      ${c.tariff !== "free" && c.tariff !== "trial" && c.tariff !== "none" ? `<div class="card" style="margin-top:10px"><button class="switch-row" id="food" role="switch" aria-checked="${c.nutrition}"><span class="grow"><b>Питание</b><span class="muted" style="font-size:14px">+${P.nutrition} € в месяц</span></span><span class="switch ${c.nutrition ? "on" : ""}"></span></button></div>` : ""}
      ${c.tariff !== "free" && c.tariff !== "trial" && c.tariff !== "none" ? `<div class="card" style="margin-top:10px"><button class="switch-row" id="cprice"><span class="grow"><b>Своя цена</b><span class="muted" style="font-size:14px">${c.custom_price != null ? `${c.custom_price} € — вместо цены тарифа${c.nutrition ? ", питание сверху" : ""}` : "По тарифу"}</span></span><span class="muted" style="display:inline-flex">${I.right}</span></button></div>` : ""}
      ${payBlock(c, d)}
      ${formHtml(d.form)}
      <div class="stack" style="margin-top:24px"><button class="btn danger block" id="archive">Убрать из клиентов</button></div>`;
  } else if (tab === "schedule") {
    body = c.tariff === "online" ? '<div class="card muted">Онлайн-клиент — без расписания.</div>' : `
      <div class="sec" style="margin-top:4px"><h2>Постоянное время</h2><button class="link" id="edit-rules">Изменить</button></div>
      <div class="list">${d.rules.length ? d.rules.map((r) => `<div class="row"><span class="grow"><span class="t">${DOW_LONG[r.weekday]}</span></span><b>${r.time}</b></div>`).join("") : '<div class="empty">Не задано</div>'}</div>
      <div class="sec"><h2>Ближайшие</h2></div>
      <div class="list">${d.next.length ? d.next.map((t) => `<div class="row"><span class="grow"><span class="t">${esc(relDay(t.day))}</span><span class="s">${t.attendance === "no" ? '<span class="red">не придёт</span>' : ""}</span></span><b>${t.time}</b></div>`).join("") : '<div class="empty">Нет тренировок</div>'}</div>
      <div class="sec"><h2>История</h2></div>
      <div class="list">${d.history.length ? d.history.map((t) => `<div class="row"><span class="grow"><span class="t">${esc(shortDay(t.day))}</span></span><span class="badge ${t.status === "done" ? "ok" : "bad"}">${t.status === "done" ? "Проведена" : "Не пришёл"}</span><b style="width:52px;text-align:right">${t.time}</b></div>`).join("") : '<div class="empty">Пока пусто</div>'}</div>`;
  } else {
    body = `<div id="pe"></div>`;
  }
  if (tab === "progress") body = '<div id="cprog"></div>';
  $app.innerHTML = `<div class="screen">${topbar("#/clients")}${head}${status}${pin}${tabs}${body}</div>${nav("clients")}`;
  if (tab === "progress") api("progress", { client_id: id }).then((pg) => {
    const el = document.getElementById("cprog");
    if (el) el.innerHTML = progressHtml(pg, "Прогресс появится после первой завершённой тренировки.<br><br>В «Расписании» откройте тренировку клиента, впишите веса и нажмите «Завершить тренировку».");
  }).catch((e) => toast(e.message || "Нет связи"));

  document.getElementById("rename").onclick = async () => { const v = await promptSheet("Имя клиента", c.name); if (v && await run(() => api("client_update", { id, fields: { name: v } }), "Сохранено")) reload(); };
  const inv = document.getElementById("inv"); if (inv) inv.onclick = () => copyText(d.invite_link, "Ссылка скопирована — отправьте её клиенту");
  $app.querySelectorAll("[data-tab]").forEach((b) => b.onclick = () => { location.hash = `#/client/${id}?tab=${b.dataset.tab}`; });
  $app.querySelectorAll("[data-away]").forEach((b) => b.onclick = async () => {
    const reason = b.dataset.away;
    const same = (c.away || d.away_until) && ((reason === "sick") === (d.away_reason === "sick"));
    if (same) { if (await run(() => api("away_set", { id, away: false }), "Клиент вернулся в расписание")) reload(); return; }
    const r = await awaySheet(reason === "sick" ? "Болеет" : "Отсутствует");
    if (!r) return;
    if (await run(() => api("away_set", { id, away: true, reason, from: r.from, until: r.until }), "Отмечено — клиент убран из расписания")) reload();
  });
  document.getElementById("pin-edit").onclick = () => {
    const sh = openSheet(`${sheetHead("Пометка")}<textarea class="input" id="pt" rows="3" placeholder="Например: колено болит, без приседа">${esc(d.note_pin || "")}</textarea>
      <label class="field"><span>Дата (необязательно)</span><input class="input" id="pd" type="date" value="${esc(d.note_pin_at || state.today)}"></label>
      <div class="btns" style="margin-top:14px">${d.note_pin ? '<button class="btn danger" id="pdel">Убрать</button>' : ""}<button class="btn" id="psave">Сохранить</button></div>`);
    sh.querySelector("#psave").onclick = async () => { const t = sh.querySelector("#pt").value.trim(); if (await run(() => api("client_update", { id, fields: { note_pin: t, note_pin_at: sh.querySelector("#pd").value || null } }), "Сохранено")) { closeSheet(); reload(); } };
    const del = sh.querySelector("#pdel"); if (del) del.onclick = async () => { if (await run(() => api("client_update", { id, fields: { note_pin: "" } }), "Пометка убрана")) { closeSheet(); reload(); } };
  };
  if (tab === "profile") {
    $app.querySelectorAll("[data-tariff]").forEach((b) => b.onclick = async () => {
      const k = b.dataset.tariff, name = b.childNodes[0].textContent.trim();
      const off = k === (c.tariff === "pack" ? "pack" + c.pack_size : c.tariff);
      const q = off ? `Убрать абонемент «${name}»?` : c.tariff === "none" || c.tariff === "trial" ? `Подключить абонемент «${name}»?` : `Сменить абонемент на «${name}»?`;
      if (!(await confirmSheet(q, off ? "Убрать" : c.tariff === "none" || c.tariff === "trial" ? "Подключить" : "Сменить", off))) return;
      const fields = off ? { tariff: "none" } : k.startsWith("pack") ? { tariff: "pack", pack_size: Number(k.slice(4)) } : { tariff: k };
      if (await run(() => api("client_update", { id, fields }), off ? "Абонемент убран" : "Сохранено")) reload();
    });
    // Personal price: what this client really pays (e.g. a discount). Income, payments and totals use it.
    const cp = document.getElementById("cprice");
    if (cp) cp.onclick = async () => {
      const v = await promptSheet("Своя цена за тренировки, € в месяц", c.custom_price != null ? String(c.custom_price) : "", "Пусто — цена по тарифу", "Сохранить");
      if (v === null || v === undefined) return;
      const t = String(v).trim();
      if (t && !/^\d+$/.test(t)) return toast("Введите сумму числом");
      if (await run(() => api("client_update", { id, fields: { custom_price: t === "" ? null : Number(t) } }), "Сохранено")) reload();
    };
    const food = document.getElementById("food"); if (food) food.onclick = async () => { if (await run(() => api("client_update", { id, fields: { nutrition: !c.nutrition } }), "Сохранено")) reload(); };
    bindPayBlock(c, d, reload);
    document.getElementById("archive").onclick = async () => { if (await confirmSheet(`Убрать ${c.name} из клиентов? Его тренировки пропадут из расписания.`, "Убрать") && await run(() => api("client_update", { id, fields: { status: "archived" } }), "Клиент убран")) location.hash = "#/clients"; };
  } else if (tab === "schedule") {
    const er = document.getElementById("edit-rules"); if (er) er.onclick = () => rulesSheet(id, d.rules, () => reload("schedule"));
  } else if (document.getElementById("pe")) {
    const w = await run(() => api("workout", { client_id: id }));
    if (w) mountEditor(document.getElementById("pe"), w.people[0], weekdayOf(state.today));
  }
}

function payBlock(c, d) {
  if (c.tariff === "free" || c.tariff === "trial" || c.tariff === "none") return "";
  if (c.tariff === "pack") {
    const lastPack = d.payments.find((p) => p.period.startsWith("pack:"));
    return `<div class="sec"><h2>Оплата</h2></div><div class="card"><div style="display:flex;align-items:center;justify-content:space-between"><span>Осталось тренировок</span>
      <span class="stepper"><button data-pl="-1" aria-label="Минус">−</button><b class="${c.pack_left <= 1 ? "amber" : "green"}">${c.pack_left}</b><button class="plus" data-pl="1" aria-label="Плюс">+</button></span></div>
      <button class="btn block" style="margin-top:12px;display:none" id="plsave">Сохранить</button>
      <div class="muted" style="font-size:13px;margin-top:8px">После каждой тренировки уменьшается само.${lastPack ? " Последняя оплата: " + dateShort(lastPack.paid_at) : ""}</div>
      <button class="btn dark block" style="margin-top:12px" id="paypack">Оплатил новый пакет · ${c.price} €</button></div>`;
  }
  const months = d.payments.filter((p) => !p.period.startsWith("pack:")).slice(0, 6);
  const ps = d.pay_state || {};
  return `<div class="sec"><h2>Оплата</h2></div><div class="card">
    <div style="display:flex;align-items:center;justify-content:space-between;gap:10px"><span><b>${d.paid_until ? "Оплачено до конца " + MONTHS_GEN[Number(d.paid_until.slice(5, 7)) - 1] : "Не оплачено"}</b><br>
      <span class="${ps.state === "expired" ? "red" : ps.state === "soon" ? "amber" : "muted"}" style="font-size:14px">${ps.state === "expired" ? "Нужно оплатить" : ps.state === "soon" ? "Скоро продление" : c.price + " € в месяц"}</span></span>
      <button class="btn dark sm" id="paymonth">Оплатил</button></div>
    ${months.length ? `<div style="margin-top:12px;border-top:1px solid var(--line);padding-top:8px">${months.map((p) => `<div style="display:flex;align-items:center;gap:8px;padding:6px 0"><span class="green">${I.check}</span><span style="flex:1">${monthTitle(p.period)}</span><b>${p.amount} €</b><button class="icon" style="width:32px;height:32px" data-unpay="${p.id}" aria-label="Отменить оплату">${I.x}</button></div>`).join("")}</div>` : ""}</div>`;
}
// Link to a private chat with the client in Telegram.
function chatLink(username, tgId) { return username ? `https://t.me/${username}` : tgId ? `tg://user?id=${tgId}` : ""; }
function openChat(url) {
  try { if (TG && url.startsWith("https://t.me/") && TG.openTelegramLink) return TG.openTelegramLink(url); } catch {}
  window.location.href = url;
}
document.addEventListener("click", (e) => {
  const a = e.target.closest && e.target.closest("a[data-chat]");
  if (!a) return;
  e.preventDefault(); openChat(a.getAttribute("href"));
});
function bindPayBlock(c, d, reload) {
  const pm = document.getElementById("paymonth"); if (pm) pm.onclick = () => payBlockSheet(c, d, reload);
  const pp = document.getElementById("paypack"); if (pp) pp.onclick = () => packPaySheet(c, reload);
  let left = c.pack_left;
  const plSave = document.getElementById("plsave");
  $app.querySelectorAll("[data-pl]").forEach((b) => b.onclick = () => {
    left = Math.max(0, left + Number(b.dataset.pl));
    const num = b.parentElement.querySelector("b");
    num.textContent = left; num.className = left <= 1 ? "amber" : "green";
    if (plSave) plSave.style.display = left === c.pack_left ? "none" : "";
  });
  if (plSave) plSave.onclick = async () => { plSave.disabled = true; if (await run(() => api("client_update", { id: c.id, fields: { pack_left: left } }), "Сохранено")) reload(); else plSave.disabled = false; };
  $app.querySelectorAll("[data-unpay]").forEach((b) => b.onclick = async () => { if (await confirmSheet("Отменить отметку об оплате?", "Отменить") && await run(() => api("unpay", { payment_id: Number(b.dataset.unpay) }), "Отменено")) reload(); });
}
// Pack payment: show what the counter will become before saving.
function packPaySheet(c, reload) {
  const sh = openSheet(`<h2 style="font-size:20px;line-height:1.3">Отметить оплату пакета ${c.price} €?</h2>
    <div class="muted" style="margin-top:8px;font-size:16px">Сейчас осталось ${c.pack_left} — станет ${c.pack_left + c.pack_size}.</div>
    <div class="btns" style="margin-top:18px"><button class="btn soft" data-a="no">Нет</button><button class="btn" data-a="yes">Отметить</button></div>`);
  sh.querySelector('[data-a="no"]').onclick = closeSheet;
  const yes = sh.querySelector('[data-a="yes"]');
  yes.onclick = async () => { yes.disabled = true; closeSheet(); if (await run(() => api("pay", { client_id: c.id }), "Пакет оплачен")) reload(); };
}
function payBlockSheet(c, d, reload) {
  if (c.tariff === "free" || c.tariff === "trial" || c.tariff === "none") return toast("Этому клиенту оплата не нужна");
  if (c.tariff === "pack") return packPaySheet(c, reload);
  const cur = state.today.slice(0, 7);
  const firstUnpaid = d.paid_until && d.paid_until >= cur ? shiftMonth(d.paid_until, 1) : cur;
  const start = firstUnpaid;
  let n = 1;
  const sh = openSheet("");
  const short = (m) => MONTHS[Number(m.slice(5, 7)) - 1].slice(0, 3);
  const draw = () => {
    const end = shiftMonth(start, n - 1);
    const cells = Array.from({ length: 12 }, (_, i) => shiftMonth(start, i));
    sh.innerHTML = `${sheetHead("Отметить оплату")}<div class="muted" style="font-size:14px;margin-top:-4px">${esc(c.name)} · ${c.price} € в месяц</div>
      <div class="field"><span>По какой месяц оплатил</span>
      <div class="mgrid">${cells.map((m, i) => `<button class="mcell ${i < n ? (i === n - 1 ? "end" : "in") : ""}" data-n="${i + 1}">${short(m)}${m.slice(5, 7) === "01" || i === 0 ? `<small>${m.slice(0, 4)}</small>` : ""}</button>`).join("")}</div></div>
      <div class="card flat" style="margin-top:14px;font-size:15px">${n === 1 ? monthTitle(start) : `${monthName(start)} — ${monthTitle(end)}`} · ${n} мес. · <b>${c.price * n} €</b></div>
      <button class="btn block" style="margin-top:14px" id="ok">Оплатил</button>`;
    sh.querySelector("[data-close]").onclick = closeSheet;
    sh.querySelectorAll("[data-n]").forEach((b) => b.onclick = () => { n = Number(b.dataset.n); draw(); });
    sh.querySelector("#ok").onclick = async () => { if (await run(() => api("pay", { client_id: c.id, period: start, months: n }), "Оплата отмечена")) { closeSheet(); reload(); } };
  };
  draw();
}

function formHtml(f) {
  if (!f) return "";
  if (!f.done) return `<div class="sec"><h2>Анкета</h2></div><div class="card muted">Клиент ещё не заполнил анкету.</div>`;
  const row = (k, v, cls = "") => `<div style="padding:8px 0;border-bottom:1px solid var(--line)"><div class="muted" style="font-size:13px">${k}</div><div class="${cls}" style="font-size:15px;line-height:1.45;white-space:pre-line">${esc(v || "—")}</div></div>`;
  return `<div class="sec"><h2>Анкета</h2></div><div class="card" style="padding-top:6px;padding-bottom:6px">
    ${f.phone ? `<div style="padding:8px 0;border-bottom:1px solid var(--line)"><div class="muted" style="font-size:13px">Телефон</div><a class="green" style="font-size:15px;font-weight:600" href="tel:${esc(f.phone.replace(/[^\d+]/g, ""))}">${esc(f.phone)}</a></div>` : ""}
    ${row("Возраст", f.age)}${row("Рост и вес", f.height_weight)}${row("Цель", f.goal)}${row("Опыт тренировок", f.experience)}
    ${row("Травмы, болезни, ограничения", f.health || "Нет", f.health ? "amber" : "")}${row("Лекарства и препараты", f.meds || "Не принимает", f.meds ? "amber" : "")}
    ${row("Ведение по питанию", f.nutrition_interest ? "Интересует" : "Не интересует")}
    <div style="padding:8px 0"><div class="muted" style="font-size:13px">Правила</div><div class="green" style="font-size:15px">${f.rules_accepted_at ? "Приняты " + dateTimeShort(f.rules_accepted_at) : "Не приняты"}</div></div></div>`;
}

function rulesSheet(id, rules, done) {
  const list = rules.map((r) => ({ weekday: r.weekday, time: r.time }));
  const sh = openSheet(`${sheetHead("Постоянное время")}<div class="muted" style="font-size:14px">Тренировки сами появляются в расписании каждую неделю</div>
    <div id="rl" class="stack" style="margin-top:12px"></div>
    <div style="display:flex;gap:8px;margin-top:12px"><select class="input" id="wd" style="flex:1">${DOW_LONG.slice(1).map((n, i) => `<option value="${i + 1}">${n}</option>`).join("")}</select><input class="input" id="tm" type="time" value="09:00" style="width:120px"></div>
    <button class="btn line block" style="margin-top:8px" id="addr">+ Добавить день</button><button class="btn block" style="margin-top:12px" id="saver">Сохранить</button>`);
  const draw = () => {
    list.sort((a, b) => a.weekday - b.weekday || a.time.localeCompare(b.time));
    sh.querySelector("#rl").innerHTML = list.length ? list.map((r, i) => `<div class="card flat" style="display:flex;align-items:center;gap:10px;padding:10px 14px"><span style="flex:1"><b>${DOW_LONG[r.weekday]}</b> · ${r.time}</span><button class="icon" data-rm="${i}" aria-label="Убрать">${I.x}</button></div>`).join("") : '<div class="muted">Пока пусто</div>';
    sh.querySelectorAll("[data-rm]").forEach((b) => b.onclick = () => { list.splice(Number(b.dataset.rm), 1); draw(); });
  };
  draw();
  sh.querySelector("#addr").onclick = () => { const weekday = Number(sh.querySelector("#wd").value), time = sh.querySelector("#tm").value; if (time && !list.some((r) => r.weekday === weekday && r.time === time)) list.push({ weekday, time }); draw(); };
  sh.querySelector("#saver").onclick = async () => { if (await run(() => api("rules_set", { id, rules: list }), "Расписание сохранено")) { closeSheet(); sched.data = null; done(); } };
}

// =====================================================================
// TRAINER: Schedule (list / graph)
// =====================================================================
const sched = { day: null, data: null, view: storeGet("schedView") || "graph", jump: true };
// Today's date on this phone (the app may stay open for days without reloading).
function localToday() { const d = new Date(), p = (n) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; }
// Bottom bar like Instagram: shrinks while you scroll down, grows back when you scroll up.
(function navShrink() {
  // Small while going down or sitting at the bottom; full size again only after a real move up
  // (not the bounce at the end of the page) or back at the very top.
  let last = 0, upRun = 0, raf = 0;
  const box = () => (STANDALONE ? $app : document.scrollingElement);
  const set = (small) => document.documentElement.classList.toggle("nav-small", small);
  const on = () => {
    raf = 0;
    const b = box(), y = b.scrollTop, max = b.scrollHeight - b.clientHeight;
    if (y <= 8) { set(false); last = Math.max(0, y); upRun = 0; return; }
    if (y >= max - 4 || y < 0) { if (max > 40) set(true); last = Math.min(Math.max(y, 0), max); upRun = 0; return; } // bottom or bounce
    const d = y - last;
    last = y;
    if (d > 0) { upRun = 0; if (d > 2) set(true); }
    else if (d < 0) { upRun += -d; if (upRun > 28) set(false); }
  };
  (STANDALONE ? $app : window).addEventListener("scroll", () => { if (!raf) raf = requestAnimationFrame(on); }, { passive: true });
  window.addEventListener("hashchange", () => { set(false); last = 0; upRun = 0; });
})();

// Swipe between the main sections like in Instagram: while the finger moves, the current section and the
// next one are both visible side by side, and you can drag back and forth. The neighbour is drawn from its
// last look (saved every time a section finishes drawing). Strips that scroll sideways keep their own swipe.
const TAB_ORDER = ["today", "clients", "schedule", "weights", "me"];
const TAB_NAMES = { today: "Главная", clients: "Клиенты", schedule: "Расписание", weights: "Веса", me: "Профиль" };
const tabSnap = {};
(function snapTabs() {
  let t = 0;
  new MutationObserver(() => {
    clearTimeout(t);
    t = setTimeout(() => {
      const pg = pageOfHash(), sc = $app.querySelector(".screen");
      if (!TAB_ORDER.includes(pg) || !sc || sc.querySelector(".spin") || document.documentElement.classList.contains("paging")) return;
      tabSnap[pg] = sc.outerHTML.replace(/ id="/g, ' data-sid="');
    }, 350);
  }).observe($app, { childList: true, subtree: true });
})();
(function tabSwipe() {
  // While dragging, the whole app layer (#app) is the card that slides, and the next section's last look
  // lies under it as a second full-screen card. The bottom bar is lifted out so it stays still on top.
  // Cards are trimmed to the content edges (no grey side margins), so the visible black gap is small.
  let GAP = 8;
  let x0 = 0, y0 = 0, dx = 0, drag = false, page = "", peek = null, next = null, W = 0, lastX = 0, lastT = 0, vel = 0, navEl = null;
  const scrollsX = (el) => {
    for (; el && el !== $app; el = el.parentElement) {
      if (/INPUT|TEXTAREA|SELECT/.test(el.tagName) && el === document.activeElement) return true;
      const ox = getComputedStyle(el).overflowX;
      if ((ox === "auto" || ox === "scroll") && el.scrollWidth > el.clientWidth + 2) return true;
    }
    return false;
  };
  const place = (x, anim) => {
    const tr = anim ? "transform .32s cubic-bezier(.22,.8,.3,1)" : "none";
    $app.style.transition = tr; $app.style.transform = `translate3d(${x}px,0,0)`;
    if (peek) { peek.style.transition = tr; peek.style.transform = `translate3d(${x + (x < 0 ? W + GAP : -(W + GAP))}px,0,0)`; }
    // Like Instagram: while the finger is down the highlight stays on its icon but stretches toward the swipe
    // (its far edge reaches out, the near edge holds). On release it flies over to the new icon, or shrinks back.
    const pill = navEl && navEl.querySelector(".pill");
    if (pill) {
      const i = TAB_ORDER.indexOf(page), prog = Math.max(-1, Math.min(1, -x / (W + GAP)));
      const reach = next ? prog * 0.45 : prog * 0.12;
      const cur = [Math.min(i, i + reach), Math.max(i, i + reach)];
      if (!anim) {
        if (!pill._drag && pill.getAnimations) pill.getAnimations().forEach((a) => a.finish());
        pill.style.transition = "none";
        pill.style.transformOrigin = reach >= 0 ? "0 50%" : "100% 50%";
        pill.style.transform = `scaleX(${1 + Math.abs(reach)})`;
        pill._drag = cur;
      } else {
        const to = Math.abs(x) > W / 2 ? i + (x < 0 ? 1 : -1) : i;
        const st = pill._drag || [i, i]; pill._drag = null;
        pill.style.transform = "";
        if (to !== i) pillMove(pill, to, i, st);
        else if (pill.animate) pill.animate([{ transform: `scaleX(${st[1] - st[0] + 1})`, transformOrigin: st[0] < i ? "100% 50%" : "0 50%" }, { transform: "scaleX(1)", transformOrigin: st[0] < i ? "100% 50%" : "0 50%" }],
          { duration: 320, easing: "cubic-bezier(.3,1.35,.5,1)" });
      }
    }
  };
  const start = () => {
    W = window.innerWidth;
    const sc = $app.querySelector(".screen");
    const side = sc ? Math.max(0, parseFloat(getComputedStyle(sc).paddingLeft) + Math.max(0, (W - sc.offsetWidth) / 2)) : 0;
    document.documentElement.style.setProperty("--pgpad", side + "px");
    GAP = 10 - 2 * side;
    next = null;
    navEl = $app.querySelector(".nav");
    if (navEl) document.body.appendChild(navEl);
    document.documentElement.classList.add("paging");
  };
  const ensurePeek = (dir) => {
    const n = TAB_ORDER[TAB_ORDER.indexOf(page) + dir] || null;
    if (n === next && (peek || !n)) return;
    next = n;
    if (peek) { peek.remove(); peek = null; }
    if (!n) return;
    peek = document.createElement("div");
    peek.className = "pg-peek";
    const live = liveTabs.get("#/" + n);
    if (live) { peek.appendChild(live.node); document.body.appendChild(peek); peek.scrollTop = live.y; }
    else {
      peek.innerHTML = tabSnap[n] || `<div class="screen">${title(TAB_NAMES[n])}<div class="pg-sk"></div><div class="pg-sk"></div><div class="pg-sk short"></div></div>`;
      document.body.appendChild(peek);
    }
  };
  const finish = (moved) => {
    document.documentElement.classList.remove("paging");
    $app.style.transition = $app.style.transform = "";
    if (navEl && navEl.parentNode === document.body) {
      if ($app.querySelector(".nav")) navEl.remove(); else $app.appendChild(navEl); // the section may have redrawn meanwhile
    }
    navEl = null;
    const p = peek; peek = null;
    if (p) requestAnimationFrame(() => p.remove());
  };
  document.addEventListener("touchstart", (e) => {
    drag = false;
    if (!state.me || state.me.role !== "trainer" || e.touches.length !== 1 || peek) return;
    page = pageOfHash();
    if (!TAB_ORDER.includes(page) || document.querySelector(".overlay") || scrollsX(e.target) || !$app.querySelector(".screen")) return;
    x0 = lastX = e.touches[0].clientX; y0 = e.touches[0].clientY; lastT = performance.now(); dx = 0; vel = 0; drag = null;
  }, { passive: true });
  document.addEventListener("touchmove", (e) => {
    if (drag === false) return;
    if (gestureLock === "ptr" && !drag) { drag = false; return; }
    const cx = e.touches[0].clientX, mx = cx - x0, my = e.touches[0].clientY - y0;
    if (drag === null) {
      if (Math.abs(mx) > 8 && Math.abs(mx) > Math.abs(my) * 1.3) { drag = true; gestureLock = "swipe"; start(); }
      else if (Math.abs(my) > 10) { drag = false; return; }
      else return;
    }
    e.preventDefault();
    const now = performance.now();
    vel = (cx - lastX) / Math.max(1, now - lastT); lastX = cx; lastT = now;
    ensurePeek(mx < 0 ? 1 : -1);
    dx = next ? mx : mx * 0.25; // first / last section: only a little give
    place(dx, false);
  }, { passive: false });
  const end = () => {
    if (!drag) { drag = false; return; }
    drag = false;
    const go = next && (Math.abs(dx) > W * 0.3 || (Math.abs(vel) > 0.35 && Math.sign(vel) === Math.sign(dx)));
    if (!go) { place(0, true); setTimeout(() => finish(false), 330); return; }
    const target = next, oldScreen = $app.querySelector(".screen");
    place(dx < 0 ? -(W + GAP) : W + GAP, true);
    setTimeout(() => {
      if (target === "schedule") { state.today = localToday(); sched.day = state.today; sched.wd = null; sched.data = null; sched.jump = true; }
      navLast = TAB_ORDER.indexOf(target); // the new bar starts with the highlight already in place
      location.hash = "#/" + target;
      // Keep the preview until the real section has drawn, then swap — no flash.
      let n = 0;
      const look = () => {
        const s2 = $app.querySelector(".screen");
        if ((s2 && s2 !== oldScreen && !s2.querySelector(".spin")) || ++n > 90) { finish(true); return; }
        requestAnimationFrame(look);
      };
      requestAnimationFrame(look);
    }, 320);
  };
  document.addEventListener("touchend", end);
  document.addEventListener("touchcancel", end);
})();

// The app can stay open in the background for days. When it comes back on a new day,
// the main screen and the schedule jump to today by themselves (no reload, no spinner).
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "visible" || !state.me || state.me.role !== "trainer") return;
  const t = localToday();
  if (t === state.today) return;
  state.today = t;
  sched.day = t; sched.wd = null; sched.data = null; sched.jump = true;
  if (["schedule", "today"].includes(pageOfHash()) && !document.querySelector(".overlay")) quietRoute();
});
// Opening «Расписание» from the bottom menu always starts at today and the current hour.
document.addEventListener("click", (e) => {
  const a = e.target.closest && e.target.closest('.nav a[href="#/schedule"]');
  if (!a) return;
  state.today = localToday();
  sched.day = state.today; sched.wd = null; sched.data = null; sched.jump = true;
  if (location.hash === "#/schedule") { e.preventDefault(); scheduleScreen(); }
});
// The dated schedule loads one wide window (4 weeks back, 12 weeks ahead) so the date ribbon scrolls freely.
function schedWindow(day) {
  let m = mondayOf(localToday());
  if (day < addDays(m, -28) || day > addDays(m, 83)) m = mondayOf(day);
  return { from: addDays(m, -28), to: addDays(m, 83) };
}
async function loadWeek(day) {
  const { from, to } = schedWindow(day);
  if (!sched.data || sched.data.from !== from || sched.data.to !== to) sched.data = await api("schedule", { from, to });
  return sched.data;
}
function awayCard(d) {
  return d.away && d.away.length ? `<div class="card warn" style="margin-top:14px;font-size:15px"><b class="amber">Нет в расписании:</b> ${d.away.map((c) => esc(c.name) + ` (${c.away_reason === "sick" ? "болеет" : "уехал"}${c.away_note ? ", " + esc(c.away_note) : ""})`).join(", ")}</div>` : "";
}
async function scheduleScreen() {
  if (!sched.day) { state.today = localToday(); sched.day = state.today; }
  loading();
  let d;
  // «График» — the permanent week (who comes on which weekday); «Список» — the real dates with moves and cancellations.
  if (sched.view !== "list" && sched.view !== "graph") sched.view = "graph";
  if (sched.view === "graph") d = await run(async () => { const [w, wk] = await Promise.all([api("week_rules"), loadWeek(sched.day)]); return { ...wk, week: w }; });
  else d = await run(() => loadWeek(sched.day));
  if (!d) return;
  const total = sched.view === "graph" ? d.week.rules.length : weekCount(d, sched.day);
  $app.innerHTML = `<div class="screen">${title("Расписание", sched.view === "graph" ? plural(total, "постоянная тренировка", "постоянные тренировки", "постоянных тренировок") + " в неделю" : plural(total, "тренировка", "тренировки", "тренировок") + " на неделе", IB("oneoff", I.user, "Разовая тренировка") + IB("newbie", I.plus, "Новичок", "amber"))}
    
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px"><div class="seg"><button class="${sched.view === "graph" ? "on" : ""}" data-view="graph">${I.cal18} График</button><button class="${sched.view === "list" ? "on" : ""}" data-view="list">${I.list} Расписание</button></div>
</div>
    <div id="sbody"></div>
    <div id="awaybox">${awayCard(d)}</div>
  </div>${nav("schedule")}`;
  if (sched.view === "list") renderGraph(d); else renderWeek(d);
  $app.querySelectorAll("[data-view]").forEach((b) => b.onclick = () => { sched.view = b.dataset.view; storeSet("schedView", sched.view); if (sched.view === "list") sched.day = state.today; sched.data = null; scheduleScreen(); });
  document.getElementById("oneoff").onclick = () => oneOffSheet(sched.day);
  document.getElementById("newbie").onclick = () => newbieSheet(sched.day, null);
}
function personRow(p) {
  const badge = p.status === "done" ? '<span class="badge ok">Проведена</span>' : p.status === "missed" ? '<span class="badge bad">Не пришёл</span>'
    : "";
  return `<div class="pers"><span class="dot ${p.status === "missed" ? "r" : "g"}"></span><span class="n"><span class="nm">${esc(p.name)}</span><span class="tags">${p.unpaid ? '<span class="badge bad">не оплачено</span>' : ""}${p.trial ? '<span class="badge warn">новичок</span>' : ""}${badge}</span></span>
    <button class="icon" style="width:34px;height:34px" data-pmenu="${p.pid}" aria-label="Действия">${I.more}</button></div>`;
}
function cancelRow(p) {
  return `<div class="pers cancel"><span class="n x"><span class="nm">${esc(p.name)}</span><span class="tags"><span class="badge bad">${p.by_client ? "Не придёт" : "Отменена"}</span></span></span>
    <button class="btn sm" style="height:34px;background:var(--lime-soft);color:var(--green-text)" data-restore="${p.pid}">${I.undo} Вернуть</button></div>`;
}
function slotCard(t, withTime = true) {
  const group = t.people.length > 1;
  return `<div class="slot ${group ? "group" : ""}">${group ? `<div class="gh">${I.bolt} Совместная тренировка</div>` : ""}
    ${withTime ? `<div class="sh">${t.time}</div>` : ""}
    ${t.people.map(personRow).join("")}${t.cancelled.map(cancelRow).join("")}
</div>`;
}
// Every day shows all hourly slots 9:00–20:00 (plus any training at another time).
const DAY_SLOTS = Array.from({ length: 12 }, (_, i) => `${String(9 + i).padStart(2, "0")}:00`);
// Permanent week: weekday tabs and hourly slots with the clients who come every week at that time.
function renderWeek(d) {
  const W = d.week;
  if (!sched.wd) sched.wd = weekdayOf(state.today);
  const wd = sched.wd;
  const tabs = [1, 2, 3, 4, 5, 6, 7].map((w) => {
    const n = W.rules.filter((r) => r.weekday === w).length;
    return `<button class="day ${w === wd ? "on" : ""}" data-wd="${w}">${DOW_SHORT[w]}<b>${n || "–"}</b><i style="background:transparent"></i></button>`;
  });
  const rules = W.rules.filter((r) => r.weekday === wd);
  const wh = DAY_SLOTS;
  const times = [...new Set([...wh, ...rules.map((r) => r.time)])].sort();
  let next = state.today; while (weekdayOf(next) !== wd) next = addDays(next, 1);
  document.getElementById("sbody").innerHTML = `<div class="days">${tabs.join("")}</div><div class="label h" style="margin:16px 2px 8px">${esc(DOW_LONG[wd])} · каждую неделю</div>
    <div class="tl">${times.length ? times.map((time) => {
      const ppl = rules.filter((r) => r.time === time).sort((a, z) => a.name.localeCompare(z.name));
      if (ppl.length) return `<div class="tm">${time}</div><div><div class="slot ${ppl.length > 1 ? "group" : ""}">${ppl.length > 1 ? `<div class="gh">${I.bolt} Совместная тренировка</div>` : ""}${ppl.map((r) => `<a class="pers" href="#/client/${r.client_id}"><span class="dot ${r.away ? "" : "g"}"></span><span class="n"><span class="nm">${esc(r.name)}</span>${r.away ? `<span class="tags"><span class="badge warn">${r.away_reason === "sick" ? "болеет" : "отсутствует"}</span></span>` : ""}</span></a>`).join("")}</div></div>`;
      return `<div class="tm">${time}</div><button class="free" data-wfree="${next}|${time}"><span>свободно</span></button>`;
    }).join("") : '<div></div><div class="card empty">В этот день нет рабочих часов — их можно добавить в Настройках.</div>'}</div>`;
  document.querySelectorAll("[data-wd]").forEach((b) => b.onclick = () => { sched.wd = Number(b.dataset.wd); renderWeek(d); });
  document.querySelectorAll("[data-wfree]").forEach((b) => b.onclick = () => { const [day, time] = b.dataset.wfree.split("|"); addToSlotSheet(day, time, true); });
}
function weekCount(d, day) {
  const m = mondayOf(day), e = addDays(m, 6);
  return d.trainings.filter((t) => t.day >= m && t.day <= e).reduce((a, t) => a + t.people.length, 0);
}
// Dated schedule: a date ribbon that scrolls sideways like on the iPhone, and the chosen day below it.
function renderGraph(d) {
  const chips = [];
  for (let dd = d.from; dd <= d.to; dd = addDays(dd, 1)) {
    // The green dot marks only today.
    chips.push(`<button class="day ${dd === sched.day ? "on" : ""} ${dd === state.today ? "today" : ""} ${weekdayOf(dd) === 1 ? "mon" : ""}" data-day="${dd}">${DOW_SHORT[weekdayOf(dd)]}<b>${dayNum(dd)}</b>${dd === state.today ? "<i></i>" : '<i style="background:transparent"></i>'}</button>`);
  }
  document.getElementById("sbody").innerHTML = `<div class="rib-m" id="ribm"></div><div class="ribbon" id="ribbon">${chips.join("")}</div><div id="dbody"></div>`;
  const rib = document.getElementById("ribbon"), ribm = document.getElementById("ribm");
  const monthAt = () => {
    const mid = rib.scrollLeft + rib.clientWidth / 2;
    const c = [...rib.children].find((b) => b.offsetLeft + b.offsetWidth >= mid) || rib.lastElementChild;
    const dd = c.dataset.day;
    ribm.textContent = `${MONTHS[Number(dd.slice(5, 7)) - 1]} ${dd.slice(0, 4)}`;
  };
  let raf = 0;
  rib.addEventListener("scroll", () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; monthAt(); }); }, { passive: true });
  rib.querySelectorAll("[data-day]").forEach((b) => b.onclick = () => {
    sched.day = b.dataset.day;
    rib.querySelectorAll(".day.on").forEach((x) => x.classList.remove("on"));
    b.classList.add("on");
    b.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
    renderDay(d);
  });
  // Start with the chosen day in the middle of the ribbon.
  const on = rib.querySelector(".day.on");
  if (on) rib.scrollLeft = on.offsetLeft - (rib.clientWidth - on.offsetWidth) / 2;
  monthAt();
  renderDay(d);
}
function renderDay(d) {
  const day = sched.day;
  const tr = d.trainings.filter((t) => t.day === day);
  const times = [...new Set([...DAY_SLOTS, ...tr.filter((t) => t.people.length || t.cancelled.length).map((t) => t.time)])].sort();
  const sub = $app.querySelector(".title .sub");
  if (sub) sub.textContent = plural(weekCount(d, day), "тренировка", "тренировки", "тренировок") + " на неделе";
  document.getElementById("dbody").innerHTML = `<div class="label h" style="margin:16px 2px 8px">${esc(humanDay(day))}</div>
    <div class="tl">${times.map((time) => {
      const t = tr.find((x) => x.time === time);
      const now = day === state.today && time.slice(0, 2) === String(new Date().getHours()).padStart(2, "0") ? ' id="nowslot"' : "";
      if (t && t.people.length) return `<div class="tm"${now}>${time}</div><div>${slotCard(t, false)}</div>`;
      if (t && t.cancelled.length) return `<div class="tm"${now}>${time}</div><div class="stack"><div class="slot">${t.cancelled.map(cancelRow).join("")}</div><div class="free"><span>свободно</span></div></div>`;
      return `<div class="tm"${now}>${time}</div><div class="free"><span>свободно</span></div>`;
    }).join("")}</div>`;
  if (sched.jump) { sched.jump = false; const n = document.getElementById("nowslot"); if (n) setTimeout(() => n.scrollIntoView({ block: "center" }), 50); }
  bindSlots();
}
function bindSlots() {
  document.querySelectorAll("[data-restore]").forEach((b) => b.onclick = async () => { if (await run(() => api("restore", { pid: Number(b.dataset.restore) }), "Вернул в расписание")) { sched.data = null; scheduleScreen(); } });
  document.querySelectorAll("[data-addto]").forEach((b) => b.onclick = () => { const [day, time] = b.dataset.addto.split("|"); addToSlotSheet(day, time); });
  document.querySelectorAll("[data-pmenu]").forEach((b) => b.onclick = () => personMenu(Number(b.dataset.pmenu)));
}
function findPerson(pid) {
  for (const t of (sched.data ? sched.data.trainings : [])) { const p = t.people.find((x) => x.pid === pid); if (p) return { t, p }; }
  return null;
}
// Has this training already started (device time, Madrid)?
function started(day, time) {
  const d = new Date(), pad = (n) => String(n).padStart(2, "0");
  const today = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, now = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  return day < today || (day === today && time <= now);
}
async function personMenu(pid) {
  const f = findPerson(pid);
  if (!f) return;
  const { p, t } = f;
  const sh = openSheet(`${sheetHead(p.name)}<div class="muted" style="margin:-6px 0 14px">${esc(humanDay(t.day))}, ${t.time}</div><div class="stack">
    <a class="btn soft block" href="#/client/${p.client_id}">${I.user} Карточка клиента</a>
    <a class="btn soft block" href="#/move/${pid}">Перенести</a>
    ${p.status === "planned" && started(t.day, t.time) ? '<button class="btn soft block" data-a="done">Проведена</button>' : ""}
    ${p.status === "missed" ? '<button class="btn soft block" data-a="unmiss">Отменить «не пришёл»</button>' : '<button class="btn soft block" data-a="miss">Не пришёл</button>'}
    <button class="btn danger block" data-a="del">Отменить тренировку</button></div>`);
  sh.querySelectorAll("a").forEach((a) => a.addEventListener("click", closeSheet));
  const dn = sh.querySelector('[data-a="done"]');
  if (dn) dn.onclick = async () => { closeSheet(); if (await run(() => api("mark_done", { pid }), "Сохранено")) { sched.data = null; scheduleScreen(); } };
  const m = sh.querySelector('[data-a="miss"],[data-a="unmiss"]');
  m.onclick = async () => { closeSheet(); if (await run(() => api("mark_missed", { pid, undo: m.dataset.a === "unmiss" }), "Сохранено")) { sched.data = null; scheduleScreen(); } };
  sh.querySelector('[data-a="del"]').onclick = async () => { closeSheet(); if (await confirmSheet(`Отменить тренировку: ${p.name}, ${shortDay(t.day)} в ${t.time}? Клиент получит уведомление.`, "Отменить") && await run(() => api("remove", { pid }), "Тренировка отменена")) { sched.data = null; scheduleScreen(); } };
}
function slotActionSheet(day, time) {
  const sh = openSheet(`${sheetHead(`${shortDay(day)}, ${time}`)}<div class="stack"><button class="btn block" data-a="client">Записать клиента</button><button class="btn line block" data-a="newbie" style="color:var(--amber-text)">Новичок (пробная)</button></div>`);
  sh.querySelector('[data-a="client"]').onclick = () => addToSlotSheet(day, time);
  sh.querySelector('[data-a="newbie"]').onclick = () => newbieSheet(day, time);
}
async function addToSlotSheet(day, time, weeklyDefault = false) {
  const data = await run(() => getClients(true));
  if (!data) return;
  const slot = sched.data && sched.data.trainings.find((t) => t.day === day && t.time === time);
  const inSlot = new Set(slot ? slot.people.map((p) => p.client_id) : []);
  const list = data.clients.filter((c) => c.tariff !== "online" && !c.away && !inSlot.has(c.id));
  let picked = null, weekly = weeklyDefault;
  const sh = openSheet(`${sheetHead(`${shortDay(day)}, ${time}`)}<div class="muted" style="font-size:14px">Выберите клиента</div>
    <div class="chips wrap" style="margin-top:10px" id="pick">${list.map((c) => `<button class="chip" data-id="${c.id}">${esc(c.name)}</button>`).join("") || '<span class="muted">Клиентов пока нет</span>'}</div>
    <div class="card flat" style="margin-top:14px"><button class="switch-row" id="weekly"><span class="grow"><b>Каждую неделю</b><span class="muted" style="font-size:13px">Постоянное время: ${esc(DOW_LONG[weekdayOf(day)].toLowerCase())}, ${time}</span></span><span class="switch ${weekly ? "on" : ""}" id="wsw"></span></button></div>
    <button class="btn block" style="margin-top:14px" id="save" disabled>Записать</button>`);
  sh.querySelectorAll("#pick [data-id]").forEach((b) => b.onclick = () => { picked = Number(b.dataset.id); sh.querySelectorAll("#pick .chip").forEach((x) => x.classList.toggle("on", x === b)); sh.querySelector("#save").disabled = false; });
  sh.querySelector("#weekly").onclick = () => { weekly = !weekly; sh.querySelector("#wsw").classList.toggle("on", weekly); };
  sh.querySelector("#save").onclick = async () => { if (await run(() => api("add_to_slot", { day, time, client_id: picked, weekly }), "Записано")) { closeSheet(); sched.data = null; scheduleScreen(); } };
}
function dayTimeFields(day, time) {
  return `<div style="display:flex;gap:8px;margin-top:12px"><input class="input" type="date" id="dd" value="${day}" aria-label="Дата" style="flex:1"><input class="input" type="time" id="tt" value="${time || "10:00"}" aria-label="Время" style="width:120px"></div>`;
}
async function oneOffSheet(day) {
  const data = await run(() => getClients(true));
  if (!data) return;
  let picked = null;
  const sh = openSheet(`${sheetHead("Разовая тренировка")}<div class="muted" style="font-size:14px">Одна тренировка вне постоянного расписания</div>${dayTimeFields(day)}
    <div class="chips wrap" style="margin-top:12px" id="pick">${data.clients.filter((c) => !c.away).map((c) => `<button class="chip" data-id="${c.id}">${esc(c.name)}</button>`).join("")}</div>
    <button class="btn block" style="margin-top:14px" id="save" disabled>Записать</button>`);
  sh.querySelectorAll("#pick [data-id]").forEach((b) => b.onclick = () => { picked = Number(b.dataset.id); sh.querySelectorAll("#pick .chip").forEach((x) => x.classList.toggle("on", x === b)); sh.querySelector("#save").disabled = false; });
  sh.querySelector("#save").onclick = async () => {
    const dd = sh.querySelector("#dd").value, tt = sh.querySelector("#tt").value;
    if (!dd || !tt) return toast("Укажите дату и время");
    if (await run(() => api("add_to_slot", { day: dd, time: tt, client_id: picked, weekly: false }), "Записано")) { closeSheet(); sched.data = null; sched.day = dd; scheduleScreen(); }
  };
}
function newbieSheet(day, time) {
  const sh = openSheet(`${sheetHead("Новичок")}<div class="muted" style="font-size:14px">Пробная тренировка для человека, которого ещё нет в приложении</div>
    <label class="field"><span>Имя</span><input class="input" id="nm" placeholder="Например: Ольга"></label>${dayTimeFields(day, time)}
    <button class="btn block" style="margin-top:14px" id="save">Записать</button>`);
  sh.querySelector("#save").onclick = async () => {
    const name = sh.querySelector("#nm").value.trim(), dd = sh.querySelector("#dd").value, tt = sh.querySelector("#tt").value;
    if (!name || !dd || !tt) return toast("Заполните имя, дату и время");
    const r = await run(() => api("newbie", { name, day: dd, time: tt }));
    if (!r) return;
    closeSheet(); sched.data = null; sched.day = dd; scheduleScreen();
    if (r.invite_link) {
      const s2 = openSheet(`${sheetHead("Новичок записан")}<p style="line-height:1.5;margin:0">Если он захочет получать напоминания — отправьте ему ссылку на бота.</p><button class="btn block" style="margin-top:14px" id="cp">${I.link} Скопировать ссылку</button>`);
      s2.querySelector("#cp").onclick = () => { copyText(r.invite_link, "Ссылка скопирована"); closeSheet(); };
    }
  };
}

// ---------- move ----------
async function moveScreen(pid) {
  let f = findPerson(pid);
  if (!f) { const d = await run(() => api("schedule", { from: addDays(state.today, -14), to: addDays(state.today, 27) })); if (!d) return; sched.data = d; f = findPerson(pid); }
  if (!f) { location.hash = "#/schedule"; return; }
  const src = f;
  loading();
  const st = { day: src.t.day, time: null, all: false, data: await run(() => api("schedule", { from: mondayOf(src.t.day), to: addDays(mondayOf(src.t.day), 6) })) };
  if (!st.data) return;
  const draw = () => {
    const monday = st.data.from;
    const days = [];
    for (let i = 0; i < 7; i++) { const dd = addDays(monday, i); days.push(`<button class="day ${dd === st.day ? "on" : ""}" data-day="${dd}">${DOW_SHORT[weekdayOf(dd)]}<b>${dayNum(dd)}</b><i style="background:transparent"></i></button>`); }
    const wh = st.data.work_hours[String(weekdayOf(st.day))] || [];
    const tr = st.data.trainings.filter((t) => t.day === st.day);
    const times = [...new Set([...wh, ...tr.filter((t) => t.people.length).map((t) => t.time)])].sort();
    const busy = tr.filter((t) => t.people.length && !(st.day === src.t.day && t.time === src.t.time && t.people.length === 1)).map((t) => t.time);
    const cells = times.map((time) => {
      const t = tr.find((x) => x.time === time);
      const n = t ? t.people.length : 0;
      const same = st.day === src.t.day && time === src.t.time;
      const overlap = n === 0 && clashes(time, busy);
      const full = same || overlap; // no limit on people in one time: the trainer decides
      const note = same ? "сейчас" : overlap ? "рядом другая" : n === 0 ? "свободно" : esc(t.people.map((p) => (p.name || "").split(" ")[0]).join(", "));
      const on = time === st.time;
      return `<button class="day ${on ? "on" : ""}" style="height:58px;${full && !on ? "opacity:.4" : ""}" ${full ? "disabled" : `data-time="${time}"`}><b>${time}</b><span style="font-size:12px;max-width:100%;padding:0 6px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${note}</span></button>`;
    }).join("");
    $app.innerHTML = `<div class="screen no-nav">${topbar("#/schedule")}${title("Перенос", `${src.p.name} · сейчас ${shortDay(src.t.day)}, ${src.t.time}`)}
      <div class="weeknav"><button class="back" data-week="-7" aria-label="Пред. неделя">${I.left}</button><b>Новый день</b><button class="back" data-week="7" aria-label="След. неделя">${I.right}</button></div>
      <div class="days">${days.join("")}</div><div class="label h" style="margin:16px 2px 8px">Время</div>
      <div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px">${cells || '<div class="muted" style="grid-column:1/-1">Нет рабочих часов</div>'}</div>
      ${(() => { const custom = st.time && !cells.includes(`data-time="${st.time}"`); return `<label class="btn ${custom ? "" : "soft"} block" style="margin-top:8px;position:relative;overflow:hidden">${custom ? `Другое время · ${st.time}` : "Другое время…"}<input type="time" id="other" value="${st.time || "10:00"}" aria-label="Другое время" style="position:absolute;inset:0;width:100%;height:100%;opacity:0;font-size:16px;border:0"></label>`; })()}
      <div class="label h" style="margin:18px 2px 8px">Что переносим</div>
      <div class="seg full"><button class="${st.all ? "" : "on"}" data-all="0">Только эту</button><button class="${st.all ? "on" : ""}" data-all="1">Все следующие</button></div>
      <p class="muted" style="font-size:14px;text-align:center;margin:16px 0 10px">Клиент получит уведомление в Telegram</p>
      <button class="btn block" id="go" ${st.time ? "" : "disabled"}>${st.time ? `Перенести на ${DOW_SHORT[weekdayOf(st.day)]}, ${dayNum(st.day)} в ${st.time}` : "Выберите время"}</button></div>`;
    $app.querySelectorAll("[data-day]").forEach((b) => b.onclick = () => { st.day = b.dataset.day; st.time = null; draw(); });
    $app.querySelectorAll("[data-time]").forEach((b) => b.onclick = () => { st.time = b.dataset.time; draw(); });
    $app.querySelectorAll("[data-all]").forEach((b) => b.onclick = () => { st.all = b.dataset.all === "1"; draw(); });
    $app.querySelectorAll("[data-week]").forEach((b) => b.onclick = async () => { const from = addDays(st.data.from, Number(b.dataset.week)); const r = await run(() => api("schedule", { from, to: addDays(from, 6) })); if (r) { st.data = r; st.day = from; st.time = null; draw(); } });
    // Opens the iPhone time wheel; the chosen time is taken when the wheel closes.
    const ot = document.getElementById("other");
    const takeTime = () => { const v = (ot.value || "").slice(0, 5); if (/^\d{2}:\d{2}$/.test(v) && v !== st.time) { st.time = v; draw(); } };
    ot.addEventListener("change", takeTime); ot.addEventListener("blur", takeTime);
    document.getElementById("go").onclick = async () => { if (await run(() => api("move", { pid, day: st.day, time: st.time, all: st.all }), "Перенесено")) { sched.data = null; sched.day = st.day; location.hash = "#/schedule"; } };
  };
  draw();
}

// =====================================================================
// Weights editor (systems → days → exercises)
// =====================================================================
const FEEL_NEXT = { null: "easy", easy: "mid", mid: "hard", hard: null };
const FEEL_TXT = { easy: "Л", mid: "С", hard: "Т" };
function mountEditor(el, person, dayHint) {
  const E = { el, person, program: null, day: null, timer: null };
  person.editor = E;
  const baseDays = person.days && person.days.length ? person.days : [1, 2, 3, 4, 5, 6, 7];
  // Day tabs: the client's training days plus every day the program has exercises on
  // (e.g. a Saturday workout given on alternate Thursdays stays its own tab).
  let days = baseDays;
  const setDays = () => { days = [...new Set([...baseDays, ...(E.program ? E.program.exercises.map((x) => x.day).filter(Boolean) : [])])].sort((a, b) => a - b); };
  const dayOf = (x) => (x.day && days.includes(x.day) ? x.day : days[0]);
  // While the app stays open, the system and day last opened for this person come back (not reset to the default).
  const memK = (k) => `w${k}:${person.client_id}`;
  const ss = { get: (k) => { try { return sessionStorage.getItem(memK(k)); } catch { return null; } }, set: (k, v) => { try { sessionStorage.setItem(memK(k), String(v)); } catch {} } };
  let restoreDay = Number(ss.get("Day")) || 0;
  const pick = () => person.programs.find((p) => p.id === Number(ss.get("Prog"))) || [...person.programs].sort((a, b) => String(b.last_used || "").localeCompare(String(a.last_used || "")))[0] || null;
  const load = async (pid) => {
    E.program = pid ? await run(() => api("program_get", { id: pid })) : null;
    setDays();
    const cnt = (d) => E.program ? E.program.exercises.filter((x) => dayOf(x) === d).length : 0;
    E.day = dayHint && days.includes(dayHint) && (!E.program || cnt(dayHint)) ? dayHint : (days.find((d) => cnt(d)) || (dayHint && days.includes(dayHint) ? dayHint : days[0]));
    if (restoreDay && days.includes(restoreDay)) E.day = restoreDay;
    restoreDay = 0;
    if (pid) ss.set("Prog", pid);
    ss.set("Day", E.day);
    draw();
    restoreWeightsScroll();
  };
  // Saves run one after another: two overlapping saves of one program used to clash on the server.
  E.queue = Promise.resolve();
  const send = () => { const prog = E.program; return (E.queue = E.queue.catch(() => {}).then(() => api("program_save", { id: prog.id, exercises: prog.exercises }))); };
  const save = () => { clearTimeout(E.timer); E.timer = setTimeout(() => { E.timer = null; send().catch((e) => toast("Не сохранилось: " + e.message)); }, 600); };
  E.flush = async () => { if (E.timer && E.program) { clearTimeout(E.timer); E.timer = null; await send(); } else await E.queue.catch(() => {}); };
  const exHtml = (x, i, exs) => {
    const pos = exs.findIndex((e) => e.i === i);
    const feels = x.sets.map((s) => s.feel).filter(Boolean);
    let hint = "";
    if (x.sets.length && feels.length === x.sets.length) {
      if (feels.every((f) => f === "easy")) hint = '<div class="hint g">Все подходы легко — можно повышать вес.</div>';
      else if (feels.includes("hard")) hint = '<div class="hint r">Есть тяжёлые подходы — вес не повышать.</div>';
      else hint = '<div class="hint o">Есть средние подходы — вес пока оставить.</div>';
    }
    return `<section class="ex" data-ex="${i}"><div class="ex-h"><span class="mv"><button data-mv="-1" aria-label="Выше" ${pos === 0 ? "disabled" : ""}>${I.up}</button><button data-mv="1" aria-label="Ниже" ${pos === exs.length - 1 ? "disabled" : ""}>${I.down}</button></span>
        <input class="ex-name" value="${esc(x.name)}" aria-label="Название упражнения" data-f="name"><button class="icon red" data-rmex aria-label="Удалить упражнение" style="width:34px;height:34px">${I.x}</button></div>
      ${x.sets.map((s, j) => `<div class="set" data-set="${j}"><span class="no">П${j + 1}</span><input inputmode="decimal" value="${esc(s.weight)}" aria-label="Вес" data-f="weight" placeholder="кг"><span class="x">×</span><input inputmode="numeric" value="${esc(s.reps)}" aria-label="Повторения" data-f="reps" placeholder="раз">
        <button class="feel ${s.feel || ""}" data-feel aria-label="Тяжесть: ${s.feel === "easy" ? "легко" : s.feel === "mid" ? "средне" : s.feel === "hard" ? "тяжело" : "не отмечено"}">${FEEL_TXT[s.feel] || "?"}</button></div>`).join("")}
      ${hint}
      <div class="ex-f"><span class="lbl">Подходов</span><span class="stepper"><button data-sets="-1" aria-label="Убрать подход">−</button><b>${x.sets.length}</b><button class="plus" data-sets="1" aria-label="Добавить подход">+</button></span>
        <span style="flex:1"></span>${days.length > 1 ? `<select class="mini-select" data-moveday aria-label="День упражнения">${days.map((d) => `<option value="${d}" ${d === dayOf(x) ? "selected" : ""}>${DOW_SHORT[d]}</option>`).join("")}</select>` : ""}</div></section>`;
  };
  const draw = () => {
    const pr = E.program;
    const exs = pr ? pr.exercises.map((x, i) => ({ x, i })).filter(({ x }) => dayOf(x) === E.day) : [];
    const cnt = (d) => pr ? pr.exercises.filter((x) => dayOf(x) === d).length : 0;
    el.innerHTML = `<div class="card"><div class="label h">Система тренировок</div>
      <div class="chips wrap">${person.programs.map((p) => `<button class="chip ${pr && p.id === pr.id ? "on" : ""}" data-prog="${p.id}">${esc(p.name)}</button>`).join("")}<button class="chip dashed" data-newprog>+ система</button></div>
      ${pr ? `<div class="label h" style="margin-top:16px">Дни</div><div style="display:flex;align-items:flex-start;gap:10px"><div class="chips wrap" style="flex:1">${days.map((d) => `<button class="daychip ${d === E.day ? "on" : ""}" data-d="${d}">${DOW_SHORT[d]} <small>${cnt(d)}</small></button>`).join("")}</div>
        <button class="icon" data-progmenu aria-label="Переименовать или удалить систему">${I.more}</button></div>
        ${days.length > 1 ? `<div style="display:flex;align-items:center;gap:8px;margin-top:12px;flex-wrap:wrap"><span class="muted" style="font-size:14px">Поменять дни:</span>
          <select class="mini-select" id="sw1" aria-label="Первый день">${days.map((d) => `<option value="${d}">${DOW_SHORT[d]}</option>`).join("")}</select><span class="dim">⇄</span>
          <select class="mini-select" id="sw2" aria-label="Второй день">${days.map((d, i) => `<option value="${d}" ${i === 1 ? "selected" : ""}>${DOW_SHORT[d]}</option>`).join("")}</select><button class="btn sm" id="swap">Поменять</button></div>` : ""}` : `<p class="muted" style="margin:12px 0 0;line-height:1.45">Создайте систему, например «Фуллбади» или «Верх / Низ». Внутри упражнения раскладываются по дням.</p>`}</div>
      ${pr ? `<div style="margin-top:12px">${exs.length ? exs.map(({ x, i }) => exHtml(x, i, exs)).join("") : `<div class="card flat muted" style="font-size:15px">В «${esc(pr.name)}» на ${DOW_SHORT[E.day]} пока пусто — добавьте упражнение ниже.</div>`}</div>
        <div class="newex"><input id="newex" placeholder="Новое упражнение · ${DOW_SHORT[E.day]}" aria-label="Новое упражнение"><button id="addex" aria-label="Добавить упражнение">+</button></div>` : ""}`;
    bind();
  };
  const bind = () => {
    const pr = E.program;
    el.querySelectorAll("[data-prog]").forEach((b) => b.onclick = async () => { await E.flush(); load(Number(b.dataset.prog)); });
    el.querySelector("[data-newprog]").onclick = async () => {
      const v = await promptSheet("Название системы", "", "Например: Фуллбади", "Создать");
      if (!v) return;
      await E.flush();
      const r = await run(() => api("program_add", { client_id: person.client_id, name: v }), "Система создана");
      if (r) { person.programs.push({ id: r.id, name: v, last_used: new Date().toISOString() }); load(r.id); }
    };
    if (!pr) return;
    el.querySelectorAll("[data-d]").forEach((b) => b.onclick = () => { E.day = Number(b.dataset.d); ss.set("Day", E.day); draw(); });
    el.querySelector("[data-progmenu]").onclick = () => {
      const sh = openSheet(`${sheetHead(pr.name)}<div class="stack"><button class="btn soft block" data-a="ren">Переименовать</button><button class="btn soft block" data-a="copy">Сделать копию</button><button class="btn danger block" data-a="del">Удалить систему</button></div>`);
      sh.querySelector('[data-a="ren"]').onclick = async () => { closeSheet(); const v = await promptSheet("Название системы", pr.name); if (v && await run(() => api("program_rename", { id: pr.id, name: v }), "Сохранено")) { pr.name = v; person.programs.find((p) => p.id === pr.id).name = v; draw(); } };
      sh.querySelector('[data-a="copy"]').onclick = async () => { closeSheet(); await E.flush(); const r = await run(() => api("program_copy", { id: pr.id }), "Копия создана"); if (r) { person.programs.push({ id: r.id, name: pr.name + " (копия)" }); load(r.id); } };
      sh.querySelector('[data-a="del"]').onclick = async () => { closeSheet(); if (!(await confirmSheet(`Удалить систему «${pr.name}» со всеми весами?`, "Удалить"))) return; clearTimeout(E.timer); E.timer = null; if (await run(() => api("program_delete", { id: pr.id }), "Удалено")) { person.programs = person.programs.filter((p) => p.id !== pr.id); const nx = pick(); load(nx && nx.id); } };
    };
    const swap = el.querySelector("#swap");
    if (swap) swap.onclick = async () => {
      const a = Number(el.querySelector("#sw1").value), b = Number(el.querySelector("#sw2").value);
      if (a === b) return toast("Выберите разные дни");
      if (!(await confirmSheet(`Поменять местами ${DOW_SHORT[a]} и ${DOW_SHORT[b]}?`, "Да, поменять", false))) return;
      pr.exercises.forEach((x) => { const d = dayOf(x); if (d === a) x.day = b; else if (d === b) x.day = a; });
      save(); draw(); toast(`${DOW_SHORT[a]} и ${DOW_SHORT[b]} поменялись местами`);
    };
    el.querySelectorAll("[data-ex]").forEach((sec) => {
      const i = Number(sec.dataset.ex), x = pr.exercises[i];
      sec.querySelector('[data-f="name"]').oninput = (e) => { x.name = e.target.value; save(); };
      sec.querySelectorAll("[data-mv]").forEach((b) => b.onclick = () => {
        const same = pr.exercises.map((e, k) => ({ e, k })).filter(({ e }) => dayOf(e) === dayOf(x));
        const pos = same.findIndex((s) => s.k === i), to = same[pos + Number(b.dataset.mv)];
        if (!to) return;
        [pr.exercises[i], pr.exercises[to.k]] = [pr.exercises[to.k], pr.exercises[i]]; save(); draw();
      });
      sec.querySelector("[data-rmex]").onclick = async () => { if (await confirmSheet(`Удалить «${x.name}»?`, "Удалить")) { pr.exercises.splice(i, 1); save(); draw(); } };
      sec.querySelectorAll("[data-sets]").forEach((b) => b.onclick = () => {
        if (Number(b.dataset.sets) > 0) { const last = x.sets[x.sets.length - 1]; x.sets.push({ weight: last ? last.weight : "", reps: last ? last.reps : "", feel: null }); }
        else if (x.sets.length) x.sets.pop();
        save(); draw();
      });
      const md = sec.querySelector("[data-moveday]"); if (md) md.onchange = () => { x.day = Number(md.value); save(); draw(); toast(`Перенесено на ${DOW_SHORT[x.day]}`); };
      sec.querySelectorAll("[data-set]").forEach((row) => {
        const s = x.sets[Number(row.dataset.set)];
        row.querySelector('[data-f="weight"]').oninput = (e) => { s.weight = e.target.value; save(); };
        row.querySelector('[data-f="reps"]').oninput = (e) => { s.reps = e.target.value; save(); };
        row.querySelector("[data-feel]").onclick = () => { s.feel = FEEL_NEXT[s.feel || null]; save(); draw(); };
      });
    });
    const add = () => {
      const v = el.querySelector("#newex").value.trim();
      if (!v) return;
      pr.exercises.push({ name: v, day: E.day, sets: [{ weight: "", reps: "", feel: null }, { weight: "", reps: "", feel: null }, { weight: "", reps: "", feel: null }] });
      save(); draw();
    };
    el.querySelector("#addex").onclick = add;
    el.querySelector("#newex").onkeydown = (e) => { if (e.key === "Enter") add(); };
  };
  const first = pick();
  load(first && first.id);
  return E;
}

// Weights page scroll is kept while the app is open, so coming back lands on the same exercise.
const scroller = () => (STANDALONE ? $app : document.scrollingElement || document.documentElement);
let wScrollWanted = null;
function restoreWeightsScroll() {
  if (wScrollWanted == null || document.body.dataset.page !== "weights") return;
  const y = wScrollWanted; wScrollWanted = null;
  requestAnimationFrame(() => { scroller().scrollTop = y; });
}
(STANDALONE ? $app : window).addEventListener("scroll", () => {
  if (document.body.dataset.page !== "weights" || wScrollWanted != null) return;
  const c = storeGet("wClient"); if (!c) return;
  try { sessionStorage.setItem("wScroll", c + ":" + Math.round(scroller().scrollTop)); } catch {}
}, { passive: true });
// Weights tab: pick a client, edit their system
async function weightsScreen(cid) {
  loading();
  const data = await run(() => getClients(!clientsCache));
  if (!data) return;
  const list = data.clients;
  let sel = cid || Number(storeGet("wClient")) || 0;
  if (!list.some((c) => c.id === sel)) sel = list[0] ? list[0].id : 0;
  if (sel) storeSet("wClient", sel);
  try { const m = (sessionStorage.getItem("wScroll") || "").split(":"); wScrollWanted = Number(m[0]) === sel && Number(m[1]) > 0 ? Number(m[1]) : null; } catch { wScrollWanted = null; }
  const cur = list.find((c) => c.id === sel);
  const wtab = storeGet("wTab") === "progress" ? "progress" : "program";
  const short = (n) => { const p = n.split(" "); return p[0] + (p[1] && /^[A-Za-zА-Яа-яЁё]/.test(p[1]) ? " " + p[1][0] + "." : ""); };
  // Training together today? Then everyone of that training is here; small buttons switch between them.
  let grp = null;
  if (cur) {
    const sch = await api("schedule", { from: state.today, to: state.today }).catch(() => null);
    const now = new Date(), nowMin = now.getHours() * 60 + now.getMinutes();
    const mins = (t) => { const [h, m] = String(t).split(":").map(Number); return h * 60 + (m || 0); };
    const t = ((sch && sch.trainings) || []).filter((x) => x.day === state.today && (x.people || []).length > 1 && x.people.some((p) => p.client_id === cur.id))
      .sort((a, b) => Math.abs(mins(a.time) - nowMin) - Math.abs(mins(b.time) - nowMin))[0];
    if (t) {
      const w = await api("workout", { training_id: t.id }).catch(() => null);
      if (w && w.people.length > 1 && w.people.some((p) => p.client_id === cur.id)) grp = w;
    }
  }
  const plate = (c) => `<a class="who" href="#/client/${c.id}">${I.user} ${esc(c.name)}${c.schedule_text ? `<span style="margin-left:auto;font-size:13px;font-weight:600;color:var(--green-text)">${esc(c.schedule_text)}</span>` : ""}</a>`;
  const gp = () => grp.people.find((p) => p.client_id === sel);
  const gBar = () => groupBar(grp.people, sel);
  const gHead = () => plate(list.find((c) => c.id === sel) || { id: sel, name: gp().name }) + withLine(`Сегодня в ${esc(grp.training.time)} тренируются вместе:`, grp.people, sel);
  $app.innerHTML = `<div class="screen">${cur ? (grp ? gBar() : whoBar(cur.name)) : ""}${title("Рабочие веса")}
    <label class="search">${I.search}<input type="search" id="wq" placeholder="Поиск клиента…" aria-label="Поиск клиента"></label>
    <div class="chips" id="wchips" style="margin:12px 0 2px">${list.map((c) => `<button class="chip ${c.id === sel ? "on" : ""}" data-c="${c.id}">${esc(short(c.name))}</button>`).join("")}</div>
    ${cur ? `${grp ? `<div id="ghead">${gHead()}</div>` : plate(cur)}
    <div class="seg full" style="margin:10px 0 12px"><button class="${wtab === "program" ? "on" : ""}" data-wt="program">Веса</button><button class="${wtab === "progress" ? "on" : ""}" data-wt="progress">Прогресс</button></div><div id="pe"></div>` : '<div class="card empty">Клиентов пока нет</div>'}</div>${nav("weights")}`;
  watchWho();
  document.getElementById("wq").oninput = (e) => { const q = e.target.value.toLowerCase(); $app.querySelectorAll("[data-c]").forEach((b) => { b.style.display = list.find((c) => c.id === Number(b.dataset.c)).name.toLowerCase().includes(q) ? "" : "none"; }); };
  $app.querySelectorAll("[data-c]").forEach((b) => b.onclick = () => { location.hash = `#/weights/${b.dataset.c}`; });
  const on = $app.querySelector("#wchips .chip.on"); if (on && on.scrollIntoView) on.scrollIntoView({ inline: "center", block: "nearest" });
  // «Веса» / «Прогресс» stays as chosen while switching between clients at the top.
  $app.querySelectorAll("[data-wt]").forEach((b) => b.onclick = () => { storeSet("wTab", b.dataset.wt); weightsScreen(sel); });
  if (!cur) return;
  let solo = null; // the person when training alone
  const person = () => (grp ? grp.people.find((p) => p.client_id === sel) : solo);
  // Shows the weights (or progress) of the selected person; in a group switching happens in place.
  const show = async () => {
    const el = document.getElementById("pe");
    if (!el) return;
    if (wtab === "progress") {
      el.innerHTML = "";
      const pg = await run(() => api("progress", { client_id: sel }));
      if (pg && el.isConnected) el.innerHTML = progressHtml(pg, "Прогресс появится после первой завершённой тренировки.<br><br>В «Расписании» откройте тренировку клиента, впишите веса и нажмите «Завершить тренировку».");
    } else mountEditor(el, person(), weekdayOf(state.today));
  };
  if (grp) {
    const bindSw = () => $app.querySelectorAll("[data-gp]").forEach((b) => b.onclick = async () => {
      const id = Number(b.dataset.gp);
      if (id === sel) return;
      const E = person() && person().editor; if (E) await E.flush();
      sel = id; storeSet("wClient", sel);
      history.replaceState(null, "", `#/weights/${sel}`);
      $app.querySelectorAll("[data-c]").forEach((c) => c.classList.toggle("on", Number(c.dataset.c) === sel));
      swapWho(gBar(), gHead()); bindSw();
      await show();
    });
    bindSw();
  } else if (wtab === "program") {
    const w = await run(() => api("workout", { client_id: cur.id }));
    if (!w) return;
    solo = w.people[0];
  }
  await show();
  if (wtab !== "program") return;
  // Saves today's weights of the shown day into «Прогресс»; the weights stay in the program.
  // In a group: everyone whose weights were opened, like «Завершить тренировку» in the schedule.
  const pe = document.getElementById("pe");
  if (!pe) return;
  pe.insertAdjacentHTML("afterend", '<button class="btn block" style="margin-top:16px" id="wlog">Записать в прогресс</button>');
  const btn = document.getElementById("wlog");
  btn.onclick = async () => {
    const ps = (grp ? grp.people : [solo]).filter((p) => p && p.editor && p.editor.program);
    if (!ps.length) return toast("Сначала создайте программу");
    btn.disabled = true;
    for (const p of ps) await p.editor.flush();
    await run(() => api("workout_finish", { entries: ps.map((p) => ({ client_id: p.client_id, program_id: p.editor.program.id, day: p.editor.day })) }), "Записано в прогресс");
    btn.disabled = false;
  };
}

// Group workout from the schedule
async function workoutScreen(tid) {
  loading();
  const w = await run(() => api("workout", { training_id: tid }));
  if (!w) return;
  let cur = 0;
  const people = w.people;
  const wd = weekdayOf(w.training.day);
  const bar = () => people.length > 1 ? groupBar(people, people[cur].client_id) : whoBar(people[0].name);
  const head = () => `<div class="who">${I.user} ${esc(people[cur].name)}</div>${people.length > 1 ? withLine("Тренируются вместе:", people, people[cur].client_id) : ""}`;
  const draw = () => {
    $app.innerHTML = `<div class="screen no-nav">${people.length ? bar() : ""}${topbar("#/schedule")}${title("Тренировка", `${shortDay(w.training.day)} · ${w.training.time}${people.length > 1 ? " · совместная" : ""}`)}
      ${people.length ? `<div id="ghead">${head()}</div><div id="pe"></div><button class="btn block" style="margin-top:16px" id="finish">Завершить тренировку</button>` : '<div class="card empty">На эту тренировку никто не придёт.</div>'}</div>`;
    // Switching to another person happens in place, so the page does not jump.
    const bindSw = () => $app.querySelectorAll("[data-gp]").forEach((b) => b.onclick = async () => {
      const i = people.findIndex((p) => p.client_id === Number(b.dataset.gp));
      if (i < 0 || i === cur) return;
      const E = people[cur].editor; if (E) await E.flush();
      cur = i; swapWho(bar(), head()); bindSw();
      mountEditor(document.getElementById("pe"), people[cur], wd);
    });
    bindSw();
    watchWho();
    if (people[cur]) mountEditor(document.getElementById("pe"), people[cur], wd);
    const fin = document.getElementById("finish");
    if (fin) fin.onclick = async () => {
      fin.disabled = true;
      for (const p of people) if (p.editor) await p.editor.flush();
      const entries = people.filter((p) => p.editor && p.editor.program).map((p) => ({ client_id: p.client_id, program_id: p.editor.program.id, day: p.editor.day }));
      if (await run(() => api("workout_finish", { entries }), "Тренировка сохранена")) location.hash = "#/schedule"; else fin.disabled = false;
    };
  };
  draw();
}

// Weight growth per exercise: one small chart each (used for the trainer and for clients).
function progressHtml(pg, empty) {
  return pg.exercises.length ? `<div class="stack">${pg.exercises.map((e) => {
      let best = -Infinity;
      const pts = e.points.filter((p) => (p.w > best ? ((best = p.w), true) : false)), ws = pts.map((p) => p.w), min = Math.min(...ws), max = Math.max(...ws), first = ws[0], last = ws[ws.length - 1];
      const W = 300, H = 60, xs = (i) => pts.length > 1 ? (i / (pts.length - 1)) * (W - 10) + 5 : W / 2, ys = (v) => max === min ? H / 2 : H - 6 - ((v - min) / (max - min)) * (H - 12);
      const path = pts.map((p, i) => `${i ? "L" : "M"}${xs(i).toFixed(1)},${ys(p.w).toFixed(1)}`).join(" ");
      const diff = Math.round((last - first) * 10) / 10;
      return `<div class="card"><div style="display:flex;justify-content:space-between;align-items:baseline;gap:8px"><b style="font-size:17px">${esc(e.name)}</b><span class="${diff >= 0 ? "green" : "red"}" style="font-weight:800;white-space:nowrap">${last} кг${diff ? ` (${diff > 0 ? "+" : ""}${diff})` : ""}</span></div>
        <svg class="spark" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Рекорды: ${esc(e.name)}"><path d="${path}" fill="none" stroke="#4A8414" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"/></svg>
        <div class="muted" style="font-size:13px;display:flex;justify-content:space-between"><span>${dateShort(pts[0].day + "T12:00:00")} · ${first} кг</span><span>рекорд · ${dateShort(pts[pts.length - 1].day + "T12:00:00")}</span></div></div>`;
    }).join("")}</div>` : `<div class="card empty" style="line-height:1.5">${empty}</div>`;
}

// =====================================================================
// TRAINER: own training
// =====================================================================
async function trainerScreen(tab) {
  loading();
  const me = await run(() => api("self"));
  if (!me) return;
  // «Профиль» (like the profile tab in Instagram): who I am, my tools, and my own program and progress.
  $app.innerHTML = `<div class="screen">
    <div class="prof"><img src="${LOGO}" alt=""><div><h1>${esc(state.me.name || "Тренер")}</h1><div class="sub">Тренер · Iron Code Fitness</div></div></div>
    <div class="grid2">
      <a class="tile" href="#/payments">${I.card}Абонементы</a><a class="tile" href="#/notes">${I.note}Заметки</a>
      <a class="tile" href="#/broadcast">${I.bell}Рассылка</a><a class="tile" href="#/settings">${I.gear}Настройки</a></div>
    <div class="label h" style="margin:20px 2px 8px">Мои тренировки</div>
    <div class="seg full" style="margin-bottom:12px"><button class="${tab === "program" ? "on" : ""}" data-t="program">Программа</button><button class="${tab === "progress" ? "on" : ""}" data-t="progress">Прогресс</button></div>
    <div id="pe"></div>${tab === "program" ? '<button class="btn block" style="margin-top:16px" id="log">Записать в прогресс</button>' : ""}</div>${nav("me")}`;
  $app.querySelectorAll("[data-t]").forEach((b) => b.onclick = () => { location.hash = `#/me?tab=${b.dataset.t}`; });
  if (tab === "program") {
    const w = await run(() => api("workout", { client_id: me.id }));
    if (!w) return;
    w.people[0].days = [1, 3, 5]; // trainer's own training days: Mon, Wed, Fri
    const E = mountEditor(document.getElementById("pe"), w.people[0], weekdayOf(state.today));
    document.getElementById("log").onclick = async () => { if (!E.program) return toast("Сначала создайте программу"); await E.flush(); if (await run(() => api("workout_finish", { entries: [{ client_id: me.id, program_id: E.program.id, day: E.day }] }), "Тренировка записана в прогресс")) location.hash = "#/me?tab=progress"; };
  } else {
    const pg = await run(() => api("progress", { client_id: me.id }));
    if (!pg) return;
    document.getElementById("pe").innerHTML = progressHtml(pg, "Прогресс появится после первой записанной тренировки.<br><br>Откройте «Программу», впишите веса и нажмите «Записать тренировку».");
  }
}

// =====================================================================
// TRAINER: payments, notes, broadcast, settings, preview
// =====================================================================
async function paymentsScreen(period) {
  loading();
  const d = await run(() => api("payments", period ? { period } : {}));
  if (!d) return;
  const pct = d.expected ? Math.round((d.received / d.expected) * 100) : 0;
  $app.innerHTML = `<div class="screen">${subTitle("Абонементы", "Кто оплатил и кто нет")}
    <div class="weeknav"><a class="back" href="#/payments/${shiftMonth(d.period, -1)}" aria-label="Пред. месяц">${I.left}</a><b>${esc(monthTitle(d.period))}</b><a class="back" href="#/payments/${shiftMonth(d.period, 1)}" aria-label="След. месяц">${I.right}</a></div>
    <div class="card"><div style="display:flex;justify-content:space-between" class="muted"><span>Получено</span><span>ожидается ${d.expected} €</span></div>
      <div style="font-size:32px;font-weight:800;margin:6px 0 10px" class="green">${d.received} €</div><div class="progress"><div style="width:${pct}%"></div></div>
      ${d.unpaid.length ? `<div class="red" style="font-size:14px;margin-top:10px">Не оплатили: ${d.unpaid.length} · ${d.owed} €</div>` : ""}</div>
    <div class="sec"><h2>Не оплатили ${d.unpaid.length ? `<span class="count">${d.unpaid.length}</span>` : ""}</h2></div>
    <div class="list">${d.unpaid.length ? d.unpaid.map((c) => `<div class="row"><a class="grow" href="#/client/${c.id}"><span class="t">${esc(c.name)}</span><span class="s">${esc(c.tariff_text)} · ${esc(c.due)}</span></a><b>${c.price} €</b><span class="chev">${I.right}</span></div>`).join("") : '<div class="empty">Все оплатили</div>'}</div>
    <div class="sec"><h2>Оплатили</h2></div>
    <div class="list">${d.paid.length ? d.paid.map((c) => `<div class="row"><span class="green">${I.check}</span><a class="grow" href="#/client/${c.id}"><span class="t">${esc(c.name)}</span><span class="s">${esc(c.tariff_text)} · ${dateShort(c.date)}</span></a><b>${c.amount} €</b><span class="chev">${I.right}</span></div>`).join("") : '<div class="empty">Пока никто</div>'}</div>
    <p class="muted" style="font-size:13px;line-height:1.45;margin:14px 4px">Чтобы отметить оплату, откройте клиента и нажмите «Оплатил».</p></div>${nav("payments")}`;
}

async function notesScreen() {
  loading();
  const d = await run(() => api("notes_all"));
  if (!d) return;
  $app.innerHTML = `<div class="screen">${subTitle("Заметки", "Видите только вы")}
    <textarea class="input" id="nt" rows="3" placeholder="Новая заметка…" aria-label="Новая заметка"></textarea><button class="btn block" style="margin-top:8px" id="add">Добавить</button>
    <div class="stack" style="margin-top:16px">${d.notes.map((n) => `<div class="card" style="display:flex;gap:10px"><span style="flex:1">${n.client_name ? `<a class="green" style="font-size:13px;font-weight:700" href="#/client/${n.client_id}">${esc(n.client_name)}</a><br>` : ""}<span style="font-size:15px;line-height:1.45;white-space:pre-line">${esc(n.text)}</span><br><span class="dim" style="font-size:12px">${dateTimeShort(n.created_at)}</span></span><button class="icon" data-del="${n.id}" aria-label="Удалить">${I.trash}</button></div>`).join("") || '<div class="card empty">Заметок пока нет</div>'}</div></div>${nav("notes")}`;
  document.getElementById("add").onclick = async () => { const t = document.getElementById("nt").value.trim(); if (t && await run(() => api("notes_add", { text: t }), "Добавлено")) notesScreen(); };
  $app.querySelectorAll("[data-del]").forEach((b) => b.onclick = async () => { if (await confirmSheet("Удалить заметку?", "Удалить") && await run(() => api("notes_delete", { id: Number(b.dataset.del) }))) notesScreen(); });
}

async function broadcastScreen(preset) {
  loading();
  const data = await run(() => getClients(true));
  if (!data) return;
  const list = data.clients.filter((c) => c.linked && (c.status !== "new" || String(c.id) === preset));
  const sel = new Set(preset ? [Number(preset)] : []);
  let all = !preset, msg = "";
  const templates = ["Завтра я не работаю, тренировок не будет.", "Изменение в расписании: ", "Напоминаю об оплате абонемента."];
  const draw = () => {
    const n = all ? list.length : sel.size;
    $app.innerHTML = `<div class="screen">${subTitle("Рассылка", "Придёт клиентам в Telegram")}
      <div class="seg full"><button class="${all ? "on" : ""}" data-all="1">Всем · ${list.length}</button><button class="${all ? "" : "on"}" data-all="0">Выбрать</button></div>
      ${all ? "" : `<div class="chips wrap" style="margin-top:12px">${list.map((c) => `<button class="chip ${sel.has(c.id) ? "on" : ""}" data-c="${c.id}">${esc(c.name)}</button>`).join("") || '<span class="muted">Нет подключённых клиентов</span>'}</div>`}
      <label class="field"><span>Сообщение</span><textarea class="input" id="msg" rows="5" placeholder="Напишите сообщение…">${esc(msg)}</textarea></label>
      <div class="chips wrap" style="margin-top:8px">${templates.map((t, i) => `<button class="chip" data-t="${i}">${esc(t.replace(/: $/, ""))}</button>`).join("")}</div>
      <p class="muted" style="font-size:13px;margin:14px 4px 6px">Клиент увидит: «Сообщение от тренера: …»</p>
      <button class="btn block" id="send" ${n ? "" : "disabled"}>${all ? `Отправить всем (${n})` : `Отправить выбранным (${n})`}</button></div>${nav("broadcast")}`;
    const ta = document.getElementById("msg"); ta.oninput = () => { msg = ta.value; };
    $app.querySelectorAll("[data-all]").forEach((b) => b.onclick = () => { all = b.dataset.all === "1"; draw(); });
    $app.querySelectorAll("[data-c]").forEach((b) => b.onclick = () => { const id = Number(b.dataset.c); sel.has(id) ? sel.delete(id) : sel.add(id); draw(); });
    $app.querySelectorAll("[data-t]").forEach((b) => b.onclick = () => { msg = templates[Number(b.dataset.t)]; draw(); });
    document.getElementById("send").onclick = async () => {
      if (!msg.trim()) return toast("Напишите сообщение");
      if (!(await confirmSheet(`Отправить ${all ? "всем клиентам" : "выбранным: " + sel.size}?`, "Отправить", false))) return;
      const r = await run(() => api("broadcast", { all, client_ids: [...sel], text: msg }));
      if (r) { toast(`Отправлено: ${r.sent}`); msg = ""; draw(); }
    };
  };
  draw();
}

async function settingsScreen() {
  loading();
  const st = await run(() => api("tariff_stats"));
  const me = st && await run(() => api("me"));
  if (!st || !me) return;
  const p = { ...st.prices }, wh = me.settings.work_hours;
  const inp = (k) => `<label style="display:flex;align-items:center;gap:4px;height:46px;padding:0 12px;border-radius:14px;border:1.5px solid var(--line);background:var(--card2)"><input inputmode="numeric" data-price="${k}" value="${p[k] ?? ""}" aria-label="Цена" style="width:56px;border:none;background:transparent;font-size:18px;font-weight:800;text-align:right;outline:none"><span class="muted">€</span></label>`;
  const rows = [["1x", "Зал · 1 раз в неделю", st.counts["1x"] || 0], ["2x", "Зал · 2 раза в неделю", st.counts["2x"]], ["3x", "Зал · 3 раза в неделю", st.counts["3x"]], ["online", "Онлайн-ведение", st.counts.online], ["nutrition", "Питание (доплата)", st.counts.nutrition]];
  const off = !!me.settings.notify_paused;
  $app.innerHTML = `<div class="screen">${subTitle("Настройки")}
    <div class="card"><button class="switch-row" id="notif" role="switch" aria-checked="${!off}"><span class="grow"><b>Уведомления бота</b><span class="muted" style="font-size:14px">${off ? "Выключены — бот молчит: ни клиентам, ни вам" : "Включены — напоминания клиентам и вам"}</span></span><span class="switch ${off ? "" : "on"}"></span></button></div>
    <div class="sec" style="margin-top:4px"><h2>Тарифы</h2><span class="muted">в месяц</span></div>
    <div class="list">${rows.map(([k, t, n]) => `<div class="row"><span class="grow"><span class="t">${t}</span><span class="s green">${plural(n, "клиент", "клиента", "клиентов")}</span></span>${inp(k)}</div>`).join("")}
      <div class="row"><span class="grow"><span class="t">Пакет · 8 тренировок</span><span class="s">${plural(st.counts.pack, "клиент", "клиента", "клиентов")}</span></span>${inp("pack8")}</div>
      <div class="row"><span class="grow"><span class="t">Пакет · 12 тренировок</span></span>${inp("pack12")}</div>
      <div class="row"><span class="grow"><span class="t">Бесплатно</span><span class="s">${plural(st.counts.free || 0, "клиент", "клиента", "клиентов")}</span></span><b class="muted">0 €</b></div></div>
    <div class="card flat" style="margin-top:10px;font-size:14px;line-height:1.5">Оплата за месяц — на последней тренировке месяца, на которую клиент придёт. Всего в месяц: <b class="green">${st.total} €</b></div>
    <div class="sec"><h2>Рабочий график</h2></div><div class="muted" style="font-size:14px;margin:-4px 2px 8px">Время через запятую — из него строятся свободные слоты.</div>
    <div class="list">${[1, 2, 3, 4, 5, 6, 7].map((w) => `<label class="row"><b style="width:30px">${DOW_SHORT[w]}</b><textarea class="input wh" data-wh="${w}" rows="${(wh[String(w)] || []).join(", ").length > 30 ? 2 : 1}" placeholder="выходной">${esc((wh[String(w)] || []).join(", "))}</textarea></label>`).join("")}</div>
    <div class="sec"><h2>Правила для клиентов</h2></div>
    <textarea class="input" id="rules" rows="7" aria-label="Правила для клиентов" style="font-size:14px">${esc(me.settings.rules || "")}</textarea>
    <button class="btn block" style="margin-top:16px" id="save">Сохранить</button></div>${nav("settings")}`;
  document.getElementById("save").onclick = async () => {
    const prices = { ...p };
    $app.querySelectorAll("[data-price]").forEach((i) => { prices[i.dataset.price] = Number(String(i.value).replace(/\D/g, "")) || 0; });
    const work_hours = {}; let bad = false;
    $app.querySelectorAll("[data-wh]").forEach((i) => {
      const times = i.value.split(/[,\s]+/).filter(Boolean).map((t) => t.replace(".", ":"));
      if (times.some((t) => !/^\d{1,2}:\d{2}$/.test(t))) bad = true;
      work_hours[i.dataset.wh] = [...new Set(times.map((t) => t.padStart(5, "0")))].sort();
    });
    if (bad) return toast("Время пишите так: 08:00, 09:30");
    if (await run(() => api("settings_save", { prices, work_hours, rules: document.getElementById("rules").value }), "Сохранено")) { sched.data = null; settingsScreen(); }
  };
  // One switch turns off everything the bot sends by itself, and back on.
  document.getElementById("notif").onclick = async () => {
    const q = off ? "Включить уведомления? Клиентам и вам снова будут приходить напоминания." : "Выключить все уведомления? Бот перестанет писать и клиентам, и вам, пока не включите.";
    if (!(await confirmSheet(q, off ? "Включить" : "Выключить", !off))) return;
    if (await run(() => api("settings_save", { notify_paused: !off }), off ? "Уведомления включены" : "Уведомления выключены")) settingsScreen();
  };
}

async function previewScreen(id) {
  loading();
  const d = await run(() => api("preview", { id }));
  if (!d) return;
  $app.innerHTML = `<div class="screen no-nav">${topbar(`#/client/${id}`)}<div class="card warn" style="margin-bottom:12px;font-size:14px">Так видит приложение клиент. Кнопки здесь не работают.</div><div id="ph" style="pointer-events:none"></div></div>`;
  document.getElementById("ph").innerHTML = clientHomeHtml(d, true);
}

// =====================================================================
// CLIENT
// =====================================================================
function clientHomeHtml(d, preview) {
  const n = d.next, P = d.pay;
  const rel = (day) => day === d.today ? "Сегодня" : day === addDays(d.today, 1) ? "Завтра" : shortDay(day);
  let hero;
  if (d.client.status === "new") hero = `<div class="card"><b>Добро пожаловать!</b><div class="muted" style="margin-top:6px;line-height:1.5">Тренер скоро добавит ваше расписание. Напоминания будут приходить сюда и в Telegram.</div></div>`;
  else if (P.tariff === "online") hero = `<div class="card"><b>Онлайн-ведение</b><div class="muted" style="margin-top:6px;line-height:1.5">Отправляйте видеоотчёты тренеру в личные сообщения.</div></div>`;
  else if (!n) hero = `<div class="card"><b>Ближайших тренировок нет</b><div class="muted" style="margin-top:6px">${d.client.away ? "Вы отмечены как отсутствующий." : "Тренер добавит их в расписание."}</div></div>`;
  else if (n.attendance === "no") hero = `<div class="card"><div class="label">Вы отметили: не приду</div><b style="font-size:18px">${esc(shortDay(n.day))} · ${n.time}</b><div class="muted" style="margin:6px 0 12px">Тренер получил уведомление.</div>${preview ? "" : `<button class="btn line block" data-chg="${n.id}">Передумал</button>`}</div>`;
  else hero = `<section class="hero"><div style="display:flex;justify-content:space-between;align-items:center"><span class="cap">Следующая тренировка</span><span class="badge" style="background:var(--lime);color:#121411">${esc(rel(n.day))}</span></div>
      <div><div class="big">${n.time}</div><div style="font-weight:600;margin-top:6px;color:#D7DBD2">${esc(humanDay(n.day))}</div></div>
      <button class="btn no" data-att="no" data-pid="${n.id}">Не приду</button></section>`;
  let pay = "";
  if (d.client.status !== "new" && P.tariff !== "free" && P.tariff !== "trial" && P.tariff !== "none") {
    if (P.tariff === "pack") pay = `<section class="card"><div class="label">Абонемент · ${P.pack_size} тренировок</div><div style="display:flex;align-items:baseline;gap:8px;margin:6px 0 10px"><b style="font-size:34px">${P.pack_left}</b><span class="muted">осталось</span></div><div class="progress"><div style="width:${Math.round(P.pack_left / P.pack_size * 100)}%"></div></div></section>`;
  }
  // Month calendar: the client's trainings this month (and next month near the end of it).
  const monthCal = (m) => {
    const first = m + "-01", startWd = weekdayOf(first);
    const days = Number(new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0)).getUTCDate());
    const cells = [];
    for (let i = 1; i < startWd; i++) cells.push('<span></span>');
    for (let k = 1; k <= days; k++) {
      const dd = `${m}-${String(k).padStart(2, "0")}`;
      const t = d.trainings.find((x) => x.day === dd);
      const past = dd < d.today;
      if (t && !past) cells.push(`<button class="cd tr ${t.attendance === "no" ? "no" : ""} ${dd === d.today ? "today" : ""}" ${preview ? "disabled" : `data-tday="${t.id}"`}>${k}</button>`);
      else cells.push(`<span class="cd ${past ? "past" : ""} ${dd === d.today ? "today" : ""}">${k}</span>`);
    }
    return `<div class="sec"><h2>Тренировки в ${MONTHS_PREP[Number(m.slice(5, 7)) - 1]}</h2></div><div class="card cal"><div class="cal-h">${DOW_SHORT.slice(1).map((x) => `<span>${x}</span>`).join("")}</div><div class="cal-g">${cells.join("")}</div></div>`;
  };
  const curM = d.today.slice(0, 7);
  const nextM = shiftMonth(curM, 1);
  const showNext = d.trainings.some((t) => t.day.startsWith(nextM) && t.day <= addDays(d.today, 13));
  const cal = monthCal(curM) + (showNext ? monthCal(nextM) : "");
  return `<div class="topbar"><img class="logo" src="${LOGO}" alt="Iron Code Fitness"><span class="brand">Iron Code</span></div>
    ${title("Привет, " + d.client.name.split(" ")[0])}
    <div class="stack">${hero}${pay}</div>
    ${P.tariff !== "online" && d.client.status !== "new" ? cal : ""}
    ${preview ? "" : `<div class="stack" style="margin-top:24px"><a class="btn soft block" href="#/reminders">${I.bell} Напоминания</a><a class="btn line block" href="${TRAINER_CHAT}" data-chat>${I.chat} Написать тренеру</a></div>`}`;
}
// «Точно не придёте?» — resolves true when the client confirms.
function confirmNo(t) {
  return new Promise((resolve) => {
    const sh = openSheet(`<h2 style="font-size:20px;line-height:1.3">Точно не придёте?</h2><div class="muted" style="margin-top:6px;font-size:16px">${esc(humanDay(t.day))}, ${t.time}</div>
      <div class="btns" style="margin-top:18px"><button class="btn soft" data-c="no">Нет</button><button class="btn danger" data-c="yes">Да, не приду</button></div>`);
    sh.querySelector('[data-c="no"]').onclick = () => { closeSheet(); resolve(false); };
    sh.querySelector('[data-c="yes"]').onclick = () => { closeSheet(); resolve(true); };
  });
}
async function clientHome() {
  loading();
  const d = await run(() => api("home"));
  if (!d) return;
  state.today = d.today;
  $app.innerHTML = `<div class="screen no-nav">${clientHomeHtml(d, false)}</div>`;

  $app.querySelectorAll("[data-tday]").forEach((b) => b.onclick = () => {
    const t = d.trainings.find((x) => x.id === Number(b.dataset.tday));
    if (!t) return;
    const no = t.attendance === "no";
    const sh = openSheet(`${sheetHead(`${humanDay(t.day)}, ${t.time}`)}
      ${no ? '<div class="muted" style="margin:-4px 0 14px">Вы отметили: не приду</div>' : ""}
      <button class="btn ${no ? "line" : "danger"} block" data-a="${no ? "chg" : "no"}">${no ? "Передумал" : "Не приду"}</button>`);
    sh.querySelector("[data-close]").onclick = closeSheet;
    sh.querySelector("[data-a]").onclick = async (e) => {
      const btn = e.currentTarget; btn.disabled = true;
      if (no) {
        const r = await run(() => api("changed_mind", { pid: t.id }));
        if (!r) { btn.disabled = false; return; }
        sh.innerHTML = `<h2 style="font-size:20px;line-height:1.35">${esc(r.message)}</h2><a class="btn block" style="margin-top:18px" href="${TRAINER_CHAT}" data-chat>${I.chat} Написать тренеру</a>`;
        sh.querySelector("[data-chat]").addEventListener("click", () => setTimeout(closeSheet, 0));
        return;
      }
      sh.innerHTML = `<h2 style="font-size:20px;line-height:1.3">Точно не придёте?</h2><div class="muted" style="margin-top:6px;font-size:16px">${esc(humanDay(t.day))}, ${t.time}</div>
        <div class="btns" style="margin-top:18px"><button class="btn soft" data-c="no">Нет</button><button class="btn danger" data-c="yes">Да, не приду</button></div>`;
      sh.querySelector('[data-c="no"]').onclick = closeSheet;
      const yes = sh.querySelector('[data-c="yes"]');
      yes.onclick = async () => { yes.disabled = true; const r = await run(() => api("attend", { pid: t.id, value: "no" })); if (r) { closeSheet(); toast("Тренер получил уведомление"); clientHome(); } else yes.disabled = false; };
    };
  });
  $app.querySelectorAll("[data-chg]").forEach((b) => b.onclick = async () => {
    b.disabled = true;
    const r = await run(() => api("changed_mind", { pid: Number(b.dataset.chg) }));
    b.disabled = false;
    if (!r) return;
    const sh = openSheet(`<h2 style="font-size:20px;line-height:1.35">${esc(r.message)}</h2>
      <a class="btn block" style="margin-top:18px" href="${TRAINER_CHAT}" data-chat>${I.chat} Написать тренеру</a>`);
    sh.querySelector("[data-chat]").addEventListener("click", () => setTimeout(closeSheet, 0));
  });
  $app.querySelectorAll("[data-att]").forEach((b) => b.onclick = async () => {
    const t = d.next;
    if (b.dataset.att === "no" && t && !(await confirmNo(t))) return;
    b.disabled = true;
    const r = await run(() => api("attend", { pid: Number(b.dataset.pid), value: b.dataset.att }));
    if (r) { toast(b.dataset.att === "yes" ? "Отлично, ждём!" : "Тренер получил уведомление"); clientHome(); } else b.disabled = false;
  });
}
async function clientReminders() {
  loading();
  const d = await run(() => api("home"));
  if (!d) return;
  const ic = (k) => k === "payment" ? `<span class="ic o">${I.card}</span>` : k === "training" ? `<span class="ic g">${I.dumbbell}</span>` : k === "message" ? `<span class="ic">${I.chat}</span>` : `<span class="ic">${I.check}</span>`;
  $app.innerHTML = `<div class="screen no-nav">${topbar("#/home")}${title("Напоминания")}
    <div class="stack">${d.notifications.length ? d.notifications.map((x) => `<div class="card notif">${ic(x.kind)}<span style="flex:1"><div class="txt">${esc(x.text)}</div><div class="when">${dateTimeShort(x.created_at)}</div></span></div>`).join("") : '<div class="card empty">Пока напоминаний нет</div>'}</div></div>`;
}
// ---------- client onboarding: questionnaire + rules ----------
const ob = { step: 1, f: { name: "", phone: "", age: "", height: "", weight: "", goals: [], goal_other: "", experience: "", health: "", meds_yes: false, meds: "", nutrition: false }, rules: null, accepted: false, sending: false, loaded: false };
const GOALS = ["Похудеть", "Набрать массу", "Сила", "Здоровье", "Другое"];
function obSave() { storeSet("obDraft", JSON.stringify({ step: ob.step, f: ob.f, accepted: ob.accepted })); }
function obLoad() {
  if (ob.loaded) return;
  ob.loaded = true;
  try { const d = JSON.parse(storeGet("obDraft") || "null"); if (d && d.f) { Object.assign(ob.f, d.f); if (typeof d.f.goal === "string" && !Array.isArray(d.f.goals)) { ob.f.goals = d.f.goal ? [GOALS.includes(d.f.goal) ? d.f.goal : "Другое"] : []; if (d.f.goal && !GOALS.includes(d.f.goal)) ob.f.goal_other = d.f.goal === "Другое" ? "" : d.f.goal; } delete ob.f.goal; ob.step = d.step === 2 ? 2 : 1; ob.accepted = !!d.accepted; } } catch {}
}
// When the client comes back to the app (it was minimised), check whether the questionnaire already went through.
document.addEventListener("visibilitychange", async () => {
  if (document.visibilityState !== "visible" || !state.me || state.me.role !== "client" || state.me.form_done) return;
  const me = await api("me").catch(() => null);
  if (me && me.form_done) obFinished();
});
function obFinished() {
  storeSet("obDraft", null);
  state.me.form_done = true;
  ob.sending = false;
  if (location.hash !== "#/home") location.hash = "#/home";
  clientHome();
}
function onboardingScreen() {
  obLoad();
  if (ob.step === 2) return obRules();
  const f = ob.f;
  const exps = ["Новичок", "Продвинутый", "Опытный"];
  if (!Array.isArray(f.goals)) f.goals = [];
  const other = f.goals.includes("Другое");
  $app.innerHTML = `<div class="screen no-nav"><div class="topbar"><img class="logo" src="${LOGO}" alt=""><span class="brand">Iron Code</span></div>
    ${title("Анкета", "Шаг 1 из 2 · ответы увидит только тренер")}
    <div class="card">
    <label class="field" style="margin-top:0"><span>Имя и фамилия (по-русски) *</span><input class="input" data-k="name" value="${esc(f.name)}" placeholder="Например: Иван Петров" autocomplete="off"></label>
    <label class="field"><span>Телефон *</span><input class="input" data-k="phone" value="${esc(f.phone)}" inputmode="tel" autocomplete="tel" placeholder="+34 …"></label>
    <div class="grid3"><label class="field"><span>Возраст *</span><input class="input" data-k="age" value="${esc(f.age)}" inputmode="numeric" placeholder="лет"></label><label class="field"><span>Рост</span><input class="input" data-k="height" value="${esc(f.height)}" inputmode="numeric" placeholder="см"></label><label class="field"><span>Вес</span><input class="input" data-k="weight" value="${esc(f.weight)}" inputmode="decimal" placeholder="кг"></label></div>
    <div class="field"><span>Цель * (можно выбрать несколько)</span><div class="chips wrap">${GOALS.map((g) => `<button class="chip ${f.goals.includes(g) ? "on" : ""}" data-goal="${g}">${g}</button>`).join("")}</div>${other ? `<input class="input" data-k="goal_other" value="${esc(f.goal_other)}" placeholder="Напишите свою цель">` : ""}</div>
    <div class="field"><span>Опыт тренировок *</span><div class="chips wrap">${exps.map((e) => `<button class="chip ${f.experience === e ? "on" : ""}" data-exp="${e}">${e}</button>`).join("")}</div></div>
    <label class="field"><span>Травмы, боли, болезни, ограничения</span><textarea class="input" data-k="health" rows="3" placeholder="Если нет — оставьте пустым">${esc(f.health)}</textarea></label>
    <div class="field"><span>Принимаете ли лекарства или препараты (гормональные, антидепрессанты и другие)?</span><div class="seg full"><button class="${f.meds_yes ? "" : "on"}" data-meds="0">Нет</button><button class="${f.meds_yes ? "on" : ""}" data-meds="1">Да</button></div>${f.meds_yes ? `<textarea class="input" data-k="meds" rows="2" placeholder="Какие именно?">${esc(f.meds)}</textarea>` : ""}</div>
    <div class="field"><span>Интересует ведение по питанию?</span><div class="seg full"><button class="${f.nutrition ? "" : "on"}" data-nut="0">Нет</button><button class="${f.nutrition ? "on" : ""}" data-nut="1">Да</button></div></div></div>
    <button class="btn block" style="margin-top:16px" id="next">Далее — правила</button><div class="dim" style="text-align:center;font-size:12px;margin-top:14px">версия ${VERSION}</div></div>`;
  $app.querySelectorAll("[data-k]").forEach((i) => i.oninput = () => { f[i.dataset.k] = i.value; obSave(); });
  $app.querySelectorAll("[data-goal]").forEach((b) => b.onclick = () => { const g = b.dataset.goal; f.goals = f.goals.includes(g) ? f.goals.filter((x) => x !== g) : [...f.goals, g]; obSave(); const y = pageScrollY(); onboardingScreen(); if (STANDALONE) $app.scrollTop = y; else window.scrollTo(0, y); });
  $app.querySelectorAll("[data-exp]").forEach((b) => b.onclick = () => { f.experience = b.dataset.exp; obSave(); onboardingScreen(); });
  $app.querySelectorAll("[data-meds]").forEach((b) => b.onclick = () => { f.meds_yes = b.dataset.meds === "1"; obSave(); onboardingScreen(); });
  $app.querySelectorAll("[data-nut]").forEach((b) => b.onclick = () => { f.nutrition = b.dataset.nut === "1"; obSave(); onboardingScreen(); });
  document.getElementById("next").onclick = () => {
    const m = [];
    const nm = f.name.trim().replace(/\s+/g, " ");
    if (!nm) m.push("имя и фамилию");
    else if (!/^[А-Яа-яЁё][А-Яа-яЁё\- ]*$/.test(nm)) return toast("Напишите имя и фамилию русскими буквами");
    else if (nm.split(" ").length < 2) return toast("Напишите и имя, и фамилию"); if (!f.phone.trim()) m.push("телефон"); if (!f.age.trim()) m.push("возраст");
    if (!f.goals.length || (f.goals.includes("Другое") && !f.goal_other.trim())) m.push("цель"); if (!f.experience) m.push("опыт"); if (f.meds_yes && !f.meds.trim()) m.push("какие препараты");
    if (m.length) return toast("Заполните: " + m.join(", "));
    ob.step = 2; obSave(); scrollToTop(); obRules();
  };
}
async function obRules() {
  if (ob.rules === null) { loading(); const r = await run(() => api("rules")); if (!r) return; ob.rules = r.rules; }
  let ok = ob.accepted;
  $app.innerHTML = `<div class="screen no-nav"><div class="topbar"><button class="back" id="back" aria-label="Назад к анкете">${I.back}</button><span class="muted" style="font-size:14px">Назад к анкете</span></div>${title("Правила", "Шаг 2 из 2")}
    <div class="card" style="font-size:15px;line-height:1.55;white-space:pre-line">${esc(ob.rules)}</div>
    <div class="card" style="margin-top:12px"><button class="switch-row" id="acc" role="checkbox" aria-checked="${ok}"><span class="grow"><b>Я прочитал и принимаю правила</b></span><span class="switch ${ok ? "on" : ""}" id="accsw"></span></button></div>
    <button class="btn block" style="margin-top:14px" id="done" ${ok && !ob.sending ? "" : "disabled"}>${ob.sending ? "Отправляем…" : "Готово"}</button></div>`;
  document.getElementById("back").onclick = () => { if (ob.sending) return; ob.step = 1; obSave(); scrollToTop(); onboardingScreen(); };
  document.getElementById("acc").onclick = () => { if (ob.sending) return; ok = !ok; ob.accepted = ok; obSave(); document.getElementById("accsw").classList.toggle("on", ok); document.getElementById("acc").setAttribute("aria-checked", String(ok)); document.getElementById("done").disabled = !ok; };
  document.getElementById("done").onclick = async () => {
    if (ob.sending) return;
    ob.sending = true;
    const btn = document.getElementById("done"); btn.disabled = true; btn.textContent = "Отправляем…";
    const goal = [...GOALS.filter((g) => g !== "Другое" && ob.f.goals.includes(g)), ...(ob.f.goals.includes("Другое") ? [ob.f.goal_other.trim()] : [])].join(", ");
    const form = { ...ob.f, goal, name: ob.f.name.trim().replace(/\s+/g, " ").split(" ").map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" "), height_weight: [ob.f.height.trim() ? ob.f.height.trim() + " см" : "", ob.f.weight.trim() ? ob.f.weight.trim() + " кг" : ""].filter(Boolean).join(", ") };
    try {
      await api("onboard", { form, accept: true });
      state.me.name = form.name;
      toast("Готово! Анкета отправлена тренеру");
      obFinished();
    } catch (e) {
      // The answer may have been lost on the way back (e.g. the app was minimised): check before asking to retry.
      const me = await api("me").catch(() => null);
      if (me && me.form_done) { state.me.name = form.name; toast("Готово! Анкета отправлена тренеру"); obFinished(); return; }
      ob.sending = false;
      const b2 = document.getElementById("done"); if (b2) { b2.disabled = false; b2.textContent = "Готово"; }
      toast(e.message || "Не получилось отправить. Нажмите «Готово» ещё раз.");
    }
  };
}

boot();
