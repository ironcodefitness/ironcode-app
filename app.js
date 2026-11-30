// Iron Code Fitness — app (trainer and client screens).
"use strict";

const API = "https://csrxzonnwzdwvfldomkp.supabase.co/functions/v1/app";
const TG = window.Telegram && window.Telegram.WebApp && window.Telegram.WebApp.initData ? window.Telegram.WebApp : null;
const LOGO = "icons/icon-192.png";

const DOW_SHORT = ["", "Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];
const DOW_LONG = ["", "Понедельник", "Вторник", "Среда", "Четверг", "Пятница", "Суббота", "Воскресенье"];
const MONTHS_GEN = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"];
const MONTHS = ["Январь", "Февраль", "Март", "Апрель", "Май", "Июнь", "Июль", "Август", "Сентябрь", "Октябрь", "Ноябрь", "Декабрь"];

const state = { me: null, today: null };
const $app = document.getElementById("app");

// ---------- helpers ----------
function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
function storeGet(k) { try { return localStorage.getItem(k); } catch { return null; } }
function storeSet(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch {} }

// ---------- theme (light by default) ----------
function themeName() { return storeGet("theme") || "light"; }
function applyTheme() {
  const light = themeName() === "light";
  document.documentElement.classList.toggle("light", light);
  const bg = light ? "#EFF1EA" : "#0A0A0A";
  const m = document.querySelector('meta[name="theme-color"]');
  if (m) m.setAttribute("content", bg);
  if (TG) { try { TG.setHeaderColor(bg); TG.setBackgroundColor(bg); } catch {} }
}
function setTheme(t) { storeSet("theme", t); applyTheme(); }
function themeSwitch() {
  const t = themeName();
  return `<div class="seg" role="radiogroup" aria-label="Тема"><button class="${t === "light" ? "on" : ""}" data-theme="light">Светлая тема</button><button class="${t === "dark" ? "on" : ""}" data-theme="dark">Тёмная тема</button></div>`;
}
function bindThemeSwitch(rerender) {
  document.querySelectorAll("[data-theme]").forEach((b) => b.onclick = () => { setTheme(b.dataset.theme); rerender(); });
}
applyTheme();

async function api(action, data = {}) {
  const headers = { "Content-Type": "application/json" };
  const sess = storeGet("session");
  if (sess) headers["x-session"] = sess;
  if (TG) headers["x-init-data"] = TG.initData;
  const res = await fetch(API, { method: "POST", headers, body: JSON.stringify({ action, ...data }) });
  const json = await res.json().catch(() => ({}));
  if (json.session) storeSet("session", json.session);
  if (res.status === 401) { storeSet("session", null); const e = new Error(json.error || "Нужно войти"); e.auth = true; throw e; }
  if (!res.ok) throw new Error(json.error || "Ошибка. Попробуйте ещё раз.");
  return json;
}

let toastTimer;
function toast(msg) {
  const t = document.getElementById("toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), 2600);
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
function monthTitle(p) { return `${MONTHS[Number(p.slice(5, 7)) - 1]} ${p.slice(0, 4)}`; }
function shiftMonth(p, n) { let y = Number(p.slice(0, 4)), m = Number(p.slice(5, 7)) + n; while (m > 12) { m -= 12; y++; } while (m < 1) { m += 12; y--; } return `${y}-${String(m).padStart(2, "0")}`; }
function initials(n) { return String(n || "?").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join(""); }
function relDay(d) {
  if (d === state.today) return "Сегодня";
  if (d === addDays(state.today, 1)) return "Завтра";
  return shortDay(d);
}
function dateTimeShort(iso) {
  const d = new Date(iso);
  return `${d.getDate()} ${MONTHS_GEN[d.getMonth()]}, ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

const I = {
  back: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6"/></svg>',
  plus: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
  bell: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg>',
  cal: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/></svg>',
  users: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="7" r="4"/><path d="M3 21v-2a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v2M16 3.1a4 4 0 0 1 0 7.8M21 21v-2a4 4 0 0 0-3-3.9"/></svg>',
  card: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20"/></svg>',
  send: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 2L11 13M22 2l-7 20-4-9-9-4 20-7z"/></svg>',
  up: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 15l-6-6-6 6"/></svg>',
  down: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>',
  x: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12"/></svg>',
  trash: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/></svg>',
  check: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6L9 17l-5-5"/></svg>',
  dumbbell: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6.5 6.5v11M17.5 6.5v11M3 9v6M21 9v6M6.5 12h11"/></svg>',
  chat: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>',
  left: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6"/></svg>',
  right: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 18l6-6-6-6"/></svg>',
};

function nav(active) {
  const items = [["schedule", "Расписание", I.cal], ["clients", "Клиенты", I.users], ["payments", "Оплаты", I.card], ["broadcast", "Рассылка", I.send]];
  return `<nav class="nav" aria-label="Разделы"><div class="in">${items.map(([k, t, ic]) =>
    `<a href="#/${k}" class="${k === active ? "on" : ""}">${ic}<span>${t}</span></a>`).join("")}</div></nav>`;
}
function backHead(title, sub, href, right = "") {
  return `<div class="head"><a class="icon-btn" href="${href}" aria-label="Назад">${I.back}</a>
    <div class="grow"><h1>${esc(title)}</h1>${sub ? `<div class="sub">${esc(sub)}</div>` : ""}</div>${right}</div>`;
}
function loading() { $app.innerHTML = '<div class="spin" aria-label="Загрузка"></div>'; }

// Bottom sheet. html is the content; returns the sheet element; close with closeSheet().
function openSheet(html) {
  const root = document.getElementById("sheet-root");
  root.innerHTML = `<div class="overlay"><div class="sheet" role="dialog" aria-modal="true"><div class="grab"></div>${html}</div></div>`;
  const ov = root.firstElementChild;
  ov.addEventListener("click", (e) => { if (e.target === ov) closeSheet(); });
  return ov.querySelector(".sheet");
}
function closeSheet() { document.getElementById("sheet-root").innerHTML = ""; }
function confirmSheet(text, yes = "Да", danger = true) {
  return new Promise((resolve) => {
    const sh = openSheet(`<h2>${esc(text)}</h2><div class="btns" style="margin-top:16px">
      <button class="btn ghost" data-a="no">Нет</button><button class="btn ${danger ? "danger" : ""}" data-a="yes">${esc(yes)}</button></div>`);
    sh.querySelector('[data-a="no"]').onclick = () => { closeSheet(); resolve(false); };
    sh.querySelector('[data-a="yes"]').onclick = () => { closeSheet(); resolve(true); };
  });
}
function promptSheet(title, value = "", placeholder = "", okText = "Сохранить") {
  return new Promise((resolve) => {
    const sh = openSheet(`<h2>${esc(title)}</h2><input class="input" style="margin-top:12px" value="${esc(value)}" placeholder="${esc(placeholder)}">
      <div class="btns" style="margin-top:14px"><button class="btn ghost" data-a="no">Отмена</button><button class="btn" data-a="yes">${esc(okText)}</button></div>`);
    const inp = sh.querySelector("input");
    setTimeout(() => inp.focus(), 50);
    sh.querySelector('[data-a="no"]').onclick = () => { closeSheet(); resolve(null); };
    sh.querySelector('[data-a="yes"]').onclick = () => { const v = inp.value.trim(); closeSheet(); resolve(v || null); };
  });
}

// ---------- login ----------
function isStandalone() { return window.navigator.standalone === true || window.matchMedia("(display-mode: standalone)").matches; }
function renderLogin(msg) {
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  $app.innerHTML = `<div class="screen no-nav" style="display:flex;flex-direction:column;gap:16px;align-items:center;text-align:center;padding-top:calc(60px + var(--safe-top))">
    <img src="${LOGO}" alt="Iron Code Fitness" style="width:120px;height:120px;border-radius:28px">
    <h1 style="font-size:26px">Iron Code Fitness</h1>
    <p class="muted" style="margin:0;line-height:1.5">${esc(msg || "Вход через Telegram: нажмите кнопку, в Telegram нажмите «Старт», потом вернитесь сюда.")}</p>
    <button class="btn block" id="login">Войти через Telegram</button>
    <div id="login-status" class="muted" style="font-size:13px"></div>
    ${ios && !isStandalone() ? `<div class="card" style="text-align:left;font-size:14px;line-height:1.5"><b>Иконка на экране телефона</b><br>Нажмите внизу Safari кнопку «Поделиться» (квадрат со стрелкой) → «На экран „Домой“». После этого откройте приложение с иконки и войдите.</div>` : ""}
  </div>`;
  document.getElementById("login").onclick = startLogin;
}
let pollTimer;
async function startLogin() {
  const st = document.getElementById("login-status");
  const r = await run(() => api("login_start"));
  if (!r) return;
  st.textContent = "Ждём подтверждения в Telegram…";
  window.location.href = r.link;
  clearInterval(pollTimer);
  let tries = 0;
  pollTimer = setInterval(async () => {
    tries++;
    if (tries > 150) { clearInterval(pollTimer); st.textContent = "Время вышло. Нажмите «Войти» ещё раз."; return; }
    const p = await api("login_poll", { code: r.code }).catch(() => null);
    if (p && p.token) { clearInterval(pollTimer); storeSet("session", p.token); boot(); }
  }, 2000);
}

// ---------- router ----------
async function boot() {
  if (TG) { try { TG.ready(); TG.expand(); } catch {} }
  applyTheme();
  if (!TG && !storeGet("session")) return renderLogin();
  loading();
  try {
    state.me = await api("me");
    state.today = state.me.today || new Date().toISOString().slice(0, 10);
  } catch (e) {
    if (e.auth) return renderLogin(TG ? "Не получилось войти. Закройте и откройте приложение ещё раз." : null);
    $app.innerHTML = `<div class="center"><div><p>${esc(e.message)}</p><button class="btn" onclick="boot()">Повторить</button></div></div>`;
    return;
  }
  if (!location.hash || location.hash === "#/") location.hash = state.me.role === "trainer" ? "#/schedule" : "#/home";
  route();
}
window.addEventListener("hashchange", () => { closeSheet(); route(); });

function route() {
  if (!state.me) return boot();
  const parts = location.hash.replace(/^#\//, "").split("/");
  const [page, a, b] = parts;
  window.scrollTo(0, 0);
  if (state.me.role === "guest") return renderGuest();
  if (state.me.role === "client") {
    if (!state.me.form_done) return onboardingScreen();
    if (page === "reminders") return clientReminders();
    if (page === "rules") return rulesScreen();
    return clientHome();
  }
  switch (page) {
    case "move": return moveScreen(Number(a));
    case "workout": return workoutScreen(a, Number(b));
    case "clients": return clientsScreen();
    case "client": return clientCard(Number(a));
    case "payments": return paymentsScreen(a);
    case "broadcast": return broadcastScreen(a);
    case "tariffs": return tariffsScreen();
    default: return scheduleScreen(a);
  }
}

function renderGuest() {
  const bot = state.me.bot_username;
  $app.innerHTML = `<div class="screen no-nav center" style="flex-direction:column;gap:14px">
    <img src="${LOGO}" alt="" style="width:96px;height:96px;border-radius:24px">
    <h1 style="font-size:22px">Почти готово</h1>
    <p class="muted" style="margin:0;line-height:1.5">Откройте бота в Telegram и нажмите «Старт», чтобы тренер увидел вас в списке клиентов.</p>
    ${bot ? `<a class="btn block" href="https://t.me/${esc(bot)}">Открыть бота</a>` : ""}
    <button class="btn ghost block" onclick="state.me=null;boot()">Я нажал «Старт»</button></div>`;
}

// =====================================================================
// TRAINER: schedule
// =====================================================================
const sched = { day: null, data: null, open: null };

async function scheduleScreen(dayParam) {
  if (dayParam) sched.day = dayParam;
  if (!sched.day) sched.day = state.today;
  const monday = mondayOf(sched.day);
  if (!sched.data || sched.data.from !== monday) {
    loading();
    const r = await run(() => api("schedule", { from: monday, to: addDays(monday, 6) }));
    if (!r) return;
    sched.data = r;
  }
  renderSchedule();
}

function slotsForDay(day) {
  const d = sched.data;
  const wh = (d.work_hours && d.work_hours[String(weekdayOf(day))]) || [];
  const trainings = d.trainings.filter((t) => t.day === day);
  const times = [...new Set([...wh, ...trainings.map((t) => t.time)])].sort();
  return times.map((time) => {
    const t = trainings.find((x) => x.time === time);
    const people = t ? t.people.filter((p) => p.attendance !== "no") : [];
    const absent = t ? [...t.people.filter((p) => p.attendance === "no").map((p) => p.name), ...t.cancelled.map((c) => c.name)] : [];
    return { time, training: t, people, absent: [...new Set(absent)] };
  });
}

function renderSchedule() {
  const d = sched.data, day = sched.day, monday = d.from;
  const days = [];
  for (let i = 0; i < 7; i++) {
    const dd = addDays(monday, i);
    const busy = d.trainings.filter((t) => t.day === dd && t.people.some((p) => p.attendance !== "no")).length;
    const total = ((d.work_hours && d.work_hours[String(weekdayOf(dd))]) || []).length;
    days.push(`<button class="day ${dd === day ? "on" : ""} ${dd === state.today ? "today" : ""}" data-day="${dd}">
      <span style="font-size: 12px">${DOW_SHORT[weekdayOf(dd)]}</span><b>${dayNum(dd)}</b><small>${busy}${total ? "/" + Math.max(total, busy) : ""}</small></button>`);
  }
  const slots = slotsForDay(day);
  const busyCount = slots.filter((s) => s.people.length).length;
  const awayLine = d.away && d.away.length ? `<div class="card warn" style="margin-top:10px;font-size:13px"><span class="amber">Отсутствуют:</span> ${d.away.map((c) => esc(c.name) + (c.away_note ? ` (${esc(c.away_note)})` : "")).join(", ")}</div>` : "";
  $app.innerHTML = `<div class="screen">
    <div class="head"><img class="logo" src="${LOGO}" alt=""><div class="grow"><div class="sub">${esc(humanDay(day))}</div><h1>Расписание</h1></div>
      <a class="icon-btn" href="#/tariffs" aria-label="Тарифы и рабочий график"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg></a></div>
    <div class="weeknav"><button data-week="-7">${I.left} Пред. неделя</button><button data-week="0">Сегодня</button><button data-week="7">След. неделя ${I.right}</button></div>
    <div class="days">${days.join("")}</div>
    <div style="display:flex;gap:14px;padding:12px 4px 4px;font-size: 13px;color:var(--muted)">
      <span>Занято: ${busyCount}</span><span>Свободно: ${slots.length - busyCount}</span></div>
    ${awayLine}
    <div class="stack" style="margin-top:10px">${slots.length ? slots.map(slotHtml).join("") : `<div class="empty">В этот день нет рабочих часов. Их можно добавить в настройках (шестерёнка вверху).</div>`}</div>
  </div>${nav("schedule")}`;

  $app.querySelectorAll("[data-day]").forEach((b) => b.onclick = () => { sched.day = b.dataset.day; sched.open = null; renderSchedule(); });
  $app.querySelectorAll("[data-week]").forEach((b) => b.onclick = () => {
    const n = Number(b.dataset.week);
    sched.day = n === 0 ? state.today : addDays(sched.day, n);
    sched.open = null;
    scheduleScreen();
  });
  $app.querySelectorAll("[data-slot]").forEach((b) => b.onclick = () => {
    const s = slots.find((x) => x.time === b.dataset.slot);
    if (!s.people.length) return addToSlotSheet(day, s.time);
    sched.open = sched.open === s.time ? null : s.time;
    renderSchedule();
  });
  $app.querySelectorAll("[data-add]").forEach((b) => b.onclick = () => addToSlotSheet(day, b.dataset.add));
  $app.querySelectorAll("[data-del]").forEach((b) => b.onclick = async () => {
    if (!(await confirmSheet(`Удалить тренировку ${b.dataset.name}? Клиент получит уведомление.`, "Удалить"))) return;
    if (await run(() => api("remove", { pid: Number(b.dataset.del) }), "Тренировка удалена")) { sched.data = null; scheduleScreen(); }
  });
}

function slotHtml(s) {
  if (!s.people.length) {
    return `<div class="slot free"><button class="slot-head" data-slot="${s.time}">
      <span class="slot-time">${s.time}</span>
      <span class="names"><span class="t">Свободно</span><span class="s ${s.absent.length ? "red" : ""}">${s.absent.length ? esc(s.absent.join(", ")) + " — не придёт" : "Нажмите, чтобы записать клиента"}</span></span>
      <span class="plus">+</span></button></div>`;
  }
  const open = sched.open === s.time;
  const group = s.people.length > 1;
  const title = group ? `Группа · ${s.people.length} чел.` : esc(s.people[0].name);
  const sub = group ? esc(s.people.map((p) => p.name).join(", ")) : (s.people[0].attendance === "yes" ? '<span class="lime">Придёт</span>' : s.people[0].status === "done" ? "Прошла" : "Не ответил");
  let body = "";
  if (open) {
    const max = (sched.data.group_max || 3);
    body = `<div style="margin-top:10px">${s.people.map((p) => `<div class="person">
        <span class="n">${esc(p.name)} <span class="att ${p.attendance === "yes" ? "lime" : "muted"}">${p.attendance === "yes" ? "· придёт" : p.status === "done" ? "· прошла" : "· не ответил"}</span></span>
        <a class="mini" href="#/move/${p.pid}">Перенести</a>
        <button class="mini red" data-del="${p.pid}" data-name="${esc(p.name)}">Удалить</button></div>`).join("")}
      ${s.absent.length ? `<div class="s red" style="font-size: 13px;padding:6px 0">Не придёт: ${esc(s.absent.join(", "))}</div>` : ""}
      <div class="btns" style="margin-top:10px">
        <a class="btn sm" href="#/workout/t/${s.training.id}">Начать тренировку</a>
        ${s.people.length < max ? `<button class="btn sm ghost" data-add="${s.time}">+ Клиент</button>` : ""}
      </div></div>`;
  }
  return `<div class="slot busy ${open ? "open" : ""}"><button class="slot-head" data-slot="${s.time}">
    <span class="slot-time">${s.time}</span>
    <span class="names"><span class="t">${title}</span><span class="s">${sub}</span></span>
    ${group ? `<span class="badge solid">${s.people.length} чел.</span>` : ""}</button>${body}</div>`;
}

let clientsCache = null;
async function getClients(force) {
  if (!clientsCache || force) clientsCache = await api("clients");
  return clientsCache;
}

async function addToSlotSheet(day, time) {
  const data = await run(() => getClients(true));
  if (!data) return;
  const list = data.clients.filter((c) => c.tariff !== "online" && !c.away);
  let picked = null, weekly = false;
  const sh = openSheet(`<h2>Записать на ${esc(shortDay(day))}, ${time}</h2>
    <div class="muted" style="font-size:13px">Выберите клиента</div>
    <div class="chips wrap" style="margin-top:12px" id="pick">${list.map((c) => `<button class="chip wrap" data-id="${c.id}">${esc(c.name)}</button>`).join("") || '<span class="muted">Клиентов пока нет</span>'}</div>
    <button class="switch-row" style="margin-top:16px" id="weekly"><span class="grow"><b>Каждую неделю</b><span class="muted" style="font-size: 13px">Постоянное время: каждый ${esc(DOW_LONG[weekdayOf(day)].toLowerCase())} в ${time}</span></span><span class="switch" id="wsw"></span></button>
    <button class="btn block" style="margin-top:16px" id="save" disabled>Записать</button>`);
  sh.querySelectorAll("#pick [data-id]").forEach((b) => b.onclick = () => {
    picked = Number(b.dataset.id);
    sh.querySelectorAll("#pick .chip").forEach((x) => x.classList.toggle("on", x === b));
    sh.querySelector("#save").disabled = false;
  });
  sh.querySelector("#weekly").onclick = () => { weekly = !weekly; sh.querySelector("#wsw").classList.toggle("on", weekly); };
  sh.querySelector("#save").onclick = async () => {
    sh.querySelector("#save").disabled = true;
    if (await run(() => api("add_to_slot", { day, time, client_id: picked, weekly }), "Записано")) { closeSheet(); sched.data = null; scheduleScreen(); }
    else sh.querySelector("#save").disabled = false;
  };
}

// ---------- move ----------
async function moveScreen(pid) {
  if (!sched.data) { const r = await run(() => api("schedule", { from: mondayOf(sched.day || state.today), to: addDays(mondayOf(sched.day || state.today), 6) })); if (!r) return; sched.data = r; }
  let src = null;
  for (const t of sched.data.trainings) { const p = t.people.find((x) => x.pid === pid); if (p) src = { t, p }; }
  if (!src) { location.hash = "#/schedule"; return; }
  const st = { day: src.t.day, time: null, all: false, data: sched.data };
  const draw = () => {
    const monday = st.data.from;
    const days = [];
    for (let i = 0; i < 7; i++) {
      const dd = addDays(monday, i);
      days.push(`<button class="day ${dd === st.day ? "on" : ""}" data-day="${dd}"><span style="font-size: 12px">${DOW_SHORT[weekdayOf(dd)]}</span><b>${dayNum(dd)}</b></button>`);
    }
    const wh = (st.data.work_hours[String(weekdayOf(st.day))] || []);
    const trainings = st.data.trainings.filter((t) => t.day === st.day);
    const times = [...new Set([...wh, ...trainings.map((t) => t.time)])].sort();
    const max = st.data.group_max || 3;
    const cells = times.map((time) => {
      const t = trainings.find((x) => x.time === time);
      const n = t ? t.people.filter((p) => p.attendance !== "no").length : 0;
      const same = st.day === src.t.day && time === src.t.time;
      const full = n >= max || same;
      const note = same ? "сейчас" : n === 0 ? "свободно" : full ? "занято" : `группа ${n}/${max}`;
      return `<button class="day" style="height:56px;${time === st.time ? "background:var(--lime);color: var(--on-accent);border-color: var(--accent-text)" : full ? "opacity:.35;text-decoration:line-through" : ""}" ${full ? "disabled" : `data-time="${time}"`}>
        <b style="font-size:15px">${time}</b><small style="font-size: 12px">${note}</small></button>`;
    }).join("");
    $app.innerHTML = `<div class="screen no-nav">${backHead("Перенос тренировки", `${src.p.name} · сейчас: ${shortDay(src.t.day)}, ${src.t.time}`, "#/schedule")}
      <div class="label">Новый день</div>
      <div class="weeknav" style="margin:0 0 8px"><button data-week="-7">${I.left} Пред.</button><button data-week="7">След. ${I.right}</button></div>
      <div class="days">${days.join("")}</div>
      <div class="label">Время</div>
      <div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px">${cells || '<div class="muted">Нет рабочих часов в этот день</div>'}</div>
      <button class="btn ghost block" style="margin-top:8px" id="other">Другое время…</button>
      <div class="label">Что переносим</div>
      <div class="seg"><button class="${st.all ? "" : "on"}" data-all="0">Только эту</button><button class="${st.all ? "on" : ""}" data-all="1">Все следующие</button></div>
      <p class="muted" style="font-size:13px;text-align:center;margin:16px 0 10px">Клиент получит уведомление в Telegram</p>
      <button class="btn block" id="go" ${st.time ? "" : "disabled"}>${st.time ? `Перенести на ${DOW_SHORT[weekdayOf(st.day)]}, ${dayNum(st.day)} в ${st.time}` : "Выберите время"}</button>
      <button class="btn danger block" style="margin-top:10px" id="del">Удалить тренировку</button></div>`;
    $app.querySelectorAll("[data-day]").forEach((b) => b.onclick = () => { st.day = b.dataset.day; st.time = null; draw(); });
    $app.querySelectorAll("[data-time]").forEach((b) => b.onclick = () => { st.time = b.dataset.time; draw(); });
    $app.querySelectorAll("[data-all]").forEach((b) => b.onclick = () => { st.all = b.dataset.all === "1"; draw(); });
    $app.querySelectorAll("[data-week]").forEach((b) => b.onclick = async () => {
      const from = addDays(st.data.from, Number(b.dataset.week));
      const r = await run(() => api("schedule", { from, to: addDays(from, 6) }));
      if (r) { st.data = r; st.day = from; st.time = null; draw(); }
    });
    document.getElementById("other").onclick = async () => {
      const v = await promptSheet("Другое время (например 07:30)", "", "ЧЧ:ММ");
      if (v && /^\d{1,2}:\d{2}$/.test(v)) { st.time = v.padStart(5, "0"); draw(); } else if (v) toast("Напишите время так: 07:30");
    };
    document.getElementById("go").onclick = async () => {
      if (await run(() => api("move", { pid, day: st.day, time: st.time, all: st.all }), "Перенесено")) { sched.data = null; sched.day = st.day; location.hash = "#/schedule"; }
    };
    document.getElementById("del").onclick = async () => {
      if (!(await confirmSheet("Удалить эту тренировку? Клиент получит уведомление.", "Удалить"))) return;
      if (await run(() => api("remove", { pid }), "Тренировка удалена")) { sched.data = null; location.hash = "#/schedule"; }
    };
  };
  draw();
}

// =====================================================================
// TRAINER: workout (working weights)
// =====================================================================
const wk = { people: [], cur: 0, training: null, timers: {} };

async function workoutScreen(kind, id) {
  loading();
  const params = new URLSearchParams(location.hash.split("?")[1] || "");
  const r = await run(() => api("workout", kind === "t" ? { training_id: id } : { client_id: id }));
  if (!r) return;
  wk.training = r.training;
  wk.people = r.people.map((p) => ({ ...p, program: null, program_id: null }));
  wk.cur = 0;
  wk.back = kind === "t" ? "#/schedule" : `#/client/${id}`;
  for (const p of wk.people) {
    const want = Number(params.get("p")) || null;
    const pick = (want && p.programs.find((x) => x.id === want)) || [...p.programs].sort((a, b) => String(a.last_used || "").localeCompare(String(b.last_used || "")))[0] || null;
    if (pick) { p.program_id = pick.id; p.program = await api("program_get", { id: pick.id }).catch(() => null); }
  }
  renderWorkout();
}

function progOf(p) { return p && p.program ? p.program : null; }
function saveSoon(p) {
  clearTimeout(wk.timers[p.client_id]);
  wk.timers[p.client_id] = setTimeout(() => api("program_save", { id: p.program_id, exercises: p.program.exercises }).catch((e) => toast("Не сохранилось: " + e.message)), 700);
}
async function flushSaves() {
  for (const p of wk.people) {
    if (wk.timers[p.client_id]) { clearTimeout(wk.timers[p.client_id]); delete wk.timers[p.client_id]; if (p.program) await api("program_save", { id: p.program_id, exercises: p.program.exercises }); }
  }
}

function renderWorkout() {
  const p = wk.people[wk.cur];
  if (!p) {
    $app.innerHTML = `<div class="screen no-nav">${backHead("Тренировка", "", wk.back)}<div class="empty">На эту тренировку никто не придёт.</div></div>`;
    return;
  }
  const tabs = wk.people.length > 1 ? `<div class="tabs" role="tablist" style="margin-bottom:12px">${wk.people.map((x, i) => {
    const pr = progOf(x);
    const done = pr ? pr.exercises.filter((e) => e.sets.length && e.sets.every((s) => s.feel)).length : 0;
    return `<button class="tab ${i === wk.cur ? "on" : ""}" role="tab" aria-selected="${i === wk.cur}" data-tab="${i}"><b>${esc(x.name)}</b><small>${pr ? `сделано ${done} из ${pr.exercises.length}` : "нет программы"}</small></button>`;
  }).join("")}</div>` : "";
  const sub = wk.training ? `${shortDay(wk.training.day)} · ${wk.training.time}${wk.people.length > 1 ? " · группа" : ""}` : "Рабочие веса";
  const pr = progOf(p);
  const progSelect = `<div style="display:flex;gap:8px;align-items:center;margin:4px 0 12px">
    <select class="input" id="prog" style="flex:1;height:42px;font-weight:600">${p.programs.map((x) => `<option value="${x.id}" ${x.id === p.program_id ? "selected" : ""}>${esc(x.name)}</option>`).join("")}<option value="new">+ Новая программа</option></select>
    ${pr ? `<button class="sq" id="prog-menu" aria-label="Переименовать или удалить программу" style="width:42px;height:42px">⋯</button>` : ""}</div>`;
  let body;
  if (!pr) {
    body = `<div class="empty">У ${esc(p.name)} пока нет программы.<br><br><button class="btn" id="new-prog">Создать программу</button></div>`;
  } else {
    body = `<div class="legend" style="margin:0 4px 10px"><span class="lime">Л — легко</span><span class="amber">С — средне</span><span class="red">Т — тяжело</span></div>
      ${pr.exercises.map((e, i) => exHtml(e, i, pr.exercises.length)).join("")}
      <button class="btn dashed block" style="margin-top:12px" id="add-ex">+ Добавить упражнение</button>
      ${wk.training ? `<button class="btn block" style="margin-top:12px" id="finish">Завершить тренировку</button>` : ""}`;
  }
  $app.innerHTML = `<div class="screen no-nav">${backHead(wk.people.length > 1 ? "Тренировка" : p.name, sub, wk.back)}${tabs}${p.programs.length || pr ? progSelect : ""}${body}</div>`;
  bindWorkout(p);
}

function exHtml(e, i, n) {
  const canRaise = e.sets.length > 0 && e.sets.every((s) => s.feel === "easy");
  return `<section class="ex" data-ex="${i}">
    <div class="ex-head"><span class="ex-num">${i + 1}</span>
      <input class="ex-name" value="${esc(e.name)}" aria-label="Название упражнения" data-f="name">
      <button class="sq" data-mv="-1" aria-label="Поднять выше" ${i === 0 ? "disabled" : ""}>${I.up}</button>
      <button class="sq" data-mv="1" aria-label="Опустить ниже" ${i === n - 1 ? "disabled" : ""}>${I.down}</button>
      <button class="sq" data-rmex aria-label="Удалить упражнение">${I.trash}</button></div>
    ${canRaise ? '<span class="hint">Все подходы легко — можно повышать вес</span>' : ""}
    <div class="sets-head"><span>№</span><span>Вес, кг</span><span>Повт.</span><span>Тяжесть</span><span></span></div>
    ${e.sets.map((s, j) => `<div class="set-row" data-set="${j}"><span class="no">${j + 1}</span>
      <input inputmode="decimal" value="${esc(s.weight)}" aria-label="Вес" data-f="weight">
      <input inputmode="numeric" value="${esc(s.reps)}" aria-label="Повторения" data-f="reps">
      <span class="feel"><button class="easy ${s.feel === "easy" ? "on" : ""}" data-feel="easy" aria-label="Легко">Л</button><button class="mid ${s.feel === "mid" ? "on" : ""}" data-feel="mid" aria-label="Средне">С</button><button class="hard ${s.feel === "hard" ? "on" : ""}" data-feel="hard" aria-label="Тяжело">Т</button></span>
      <button class="x" data-rmset aria-label="Удалить подход">${I.x}</button></div>`).join("")}
    <button class="btn dashed sm block" data-addset>+ Подход</button></section>`;
}

function bindWorkout(p) {
  const pr = progOf(p);
  $app.querySelectorAll("[data-tab]").forEach((b) => b.onclick = () => { wk.cur = Number(b.dataset.tab); renderWorkout(); });
  const sel = document.getElementById("prog");
  if (sel) sel.onchange = async () => {
    if (sel.value === "new") return newProgram(p);
    await flushSaves();
    p.program_id = Number(sel.value);
    p.program = await run(() => api("program_get", { id: p.program_id }));
    renderWorkout();
  };
  const np = document.getElementById("new-prog");
  if (np) np.onclick = () => newProgram(p);
  const pm = document.getElementById("prog-menu");
  if (pm) pm.onclick = () => {
    const sh = openSheet(`<h2>${esc(pr.name)}</h2><div class="stack" style="margin-top:14px">
      <button class="btn ghost block" data-a="ren">Переименовать</button>
      <button class="btn ghost block" data-a="copy">Сделать копию</button>
      <button class="btn danger block" data-a="del">Удалить программу</button></div>`);
    sh.querySelector('[data-a="ren"]').onclick = async () => {
      closeSheet();
      const v = await promptSheet("Название программы", pr.name);
      if (v && await run(() => api("program_rename", { id: p.program_id, name: v }), "Сохранено")) { pr.name = v; const x = p.programs.find((q) => q.id === p.program_id); if (x) x.name = v; renderWorkout(); }
    };
    sh.querySelector('[data-a="copy"]').onclick = async () => {
      closeSheet(); await flushSaves();
      const r = await run(() => api("program_copy", { id: p.program_id }), "Копия создана");
      if (r) { p.programs.push({ id: r.id, name: pr.name + " (копия)" }); p.program_id = r.id; p.program = await api("program_get", { id: r.id }); renderWorkout(); }
    };
    sh.querySelector('[data-a="del"]').onclick = async () => {
      closeSheet();
      if (!(await confirmSheet(`Удалить программу «${pr.name}» со всеми весами?`, "Удалить"))) return;
      clearTimeout(wk.timers[p.client_id]); delete wk.timers[p.client_id];
      if (await run(() => api("program_delete", { id: p.program_id }), "Программа удалена")) {
        p.programs = p.programs.filter((x) => x.id !== p.program_id);
        p.program_id = p.programs[0] ? p.programs[0].id : null;
        p.program = p.program_id ? await api("program_get", { id: p.program_id }) : null;
        renderWorkout();
      }
    };
  };
  if (!pr) return;
  const ex = pr.exercises;
  $app.querySelectorAll("[data-ex]").forEach((sec) => {
    const i = Number(sec.dataset.ex);
    sec.querySelector('[data-f="name"]').oninput = (e) => { ex[i].name = e.target.value; saveSoon(p); };
    sec.querySelectorAll("[data-mv]").forEach((b) => b.onclick = () => {
      const j = i + Number(b.dataset.mv);
      if (j < 0 || j >= ex.length) return;
      [ex[i], ex[j]] = [ex[j], ex[i]]; saveSoon(p); renderWorkout();
    });
    sec.querySelector("[data-rmex]").onclick = async () => {
      if (!(await confirmSheet(`Удалить упражнение «${ex[i].name}»?`, "Удалить"))) return;
      ex.splice(i, 1); saveSoon(p); renderWorkout();
    };
    sec.querySelector("[data-addset]").onclick = () => {
      const last = ex[i].sets[ex[i].sets.length - 1];
      ex[i].sets.push({ weight: last ? last.weight : "", reps: last ? last.reps : "", feel: null });
      saveSoon(p); renderWorkout();
    };
    sec.querySelectorAll("[data-set]").forEach((row) => {
      const j = Number(row.dataset.set);
      row.querySelector('[data-f="weight"]').oninput = (e) => { ex[i].sets[j].weight = e.target.value; saveSoon(p); };
      row.querySelector('[data-f="reps"]').oninput = (e) => { ex[i].sets[j].reps = e.target.value; saveSoon(p); };
      row.querySelectorAll("[data-feel]").forEach((b) => b.onclick = () => {
        ex[i].sets[j].feel = ex[i].sets[j].feel === b.dataset.feel ? null : b.dataset.feel; saveSoon(p); renderWorkout();
      });
      row.querySelector("[data-rmset]").onclick = () => { ex[i].sets.splice(j, 1); saveSoon(p); renderWorkout(); };
    });
  });
  document.getElementById("add-ex").onclick = async () => {
    const v = await promptSheet("Название упражнения", "", "Например: Присед со штангой", "Добавить");
    if (!v) return;
    ex.push({ name: v, sets: [{ weight: "", reps: "", feel: null }, { weight: "", reps: "", feel: null }, { weight: "", reps: "", feel: null }] });
    saveSoon(p); renderWorkout();
  };
  const fin = document.getElementById("finish");
  if (fin) fin.onclick = async () => {
    fin.disabled = true;
    await flushSaves();
    const entries = wk.people.filter((x) => x.program_id).map((x) => ({ client_id: x.client_id, program_id: x.program_id }));
    if (await run(() => api("workout_finish", { entries }), "Тренировка сохранена")) location.hash = wk.back;
    else fin.disabled = false;
  };
}

async function newProgram(p) {
  const v = await promptSheet("Название новой программы", "", "Например: Программа A — Ноги", "Создать");
  if (!v) { renderWorkout(); return; }
  await flushSaves();
  const r = await run(() => api("program_add", { client_id: p.client_id, name: v }), "Программа создана");
  if (!r) return renderWorkout();
  p.programs.push({ id: r.id, name: v });
  p.program_id = r.id;
  p.program = { id: r.id, name: v, exercises: [] };
  renderWorkout();
}

// =====================================================================
// TRAINER: clients
// =====================================================================
const clientsUi = { filter: "all", q: "" };
async function clientsScreen() {
  loading();
  const data = await run(() => getClients(true));
  if (!data) return;
  const cs = data.clients;
  const filters = [
    ["all", `Все ${cs.length}`, () => true],
    ["new", "Новые", (c) => c.status === "new"],
    ["3x", "3 р/нед", (c) => c.tariff === "3x"],
    ["2x", "2 р/нед", (c) => c.tariff === "2x"],
    ["online", "Онлайн", (c) => c.tariff === "online"],
    ["pack", "Пакет", (c) => c.tariff === "pack"],
    ["nutrition", "Питание", (c) => c.nutrition],
    ["unpaid", "Не оплатили", (c) => !c.paid && c.status !== "new" && !c.away],
    ["away", "Отсутствуют", (c) => c.away],
  ].map(([k, t, f]) => [k, t + (k === "all" ? "" : ` ${cs.filter(f).length}`), f]).filter(([k, t], i) => i === 0 || !t.endsWith(" 0") || k === clientsUi.filter);
  const draw = () => {
    const f = (filters.find((x) => x[0] === clientsUi.filter) || filters[0])[2];
    const q = clientsUi.q.toLowerCase();
    const list = cs.filter(f).filter((c) => !q || c.name.toLowerCase().includes(q));
    document.getElementById("clist").innerHTML = list.length ? list.map((c) => {
      const badge = c.linked && !c.form_done ? '<span class="badge grey">Анкета</span>'
        : c.status === "new" ? '<span class="badge solid">Новый</span>'
        : c.away ? '<span class="badge grey">Отсутствует</span>'
        : c.tariff === "pack" ? `<span class="badge ${c.pack_left <= 1 ? "warn" : "ok"}">Осталось ${c.pack_left}</span>`
        : c.paid ? '<span class="badge ok">Оплачено</span>' : '<span class="badge warn">Не оплачено</span>';
      const sub = c.linked && !c.form_done ? "Ещё заполняет анкету" : c.status === "new" ? "Укажите тариф и расписание" : `${c.tariff_text} · ${c.price} €${c.schedule_text ? " · " + c.schedule_text : ""}`;
      return `<a class="row" href="#/client/${c.id}"><span class="avatar ${c.away ? "off" : ""}">${esc(initials(c.name))}</span>
        <span class="grow"><span class="t">${esc(c.name)}</span><span class="s">${esc(sub)}</span></span>${badge}</a>`;
    }).join("") : '<div class="empty">Никого не найдено</div>';
  };
  $app.innerHTML = `<div class="screen">
    <div class="head"><div class="grow"><div class="sub">Оплата за ${esc(data.period_name)}</div><h1>Клиенты</h1></div>
      <button class="icon-btn lime" id="add" aria-label="Добавить клиента">${I.plus}</button></div>
    <input class="input" type="search" id="q" placeholder="Поиск по имени" aria-label="Поиск по имени" value="${esc(clientsUi.q)}">
    <div class="chips" style="margin:12px 0">${filters.map(([k, t]) => `<button class="chip ${k === clientsUi.filter ? "on" : ""}" data-f="${k}">${esc(t)}</button>`).join("")}</div>
    <div class="list" id="clist"></div>
    <p class="muted" style="font-size:13px;line-height:1.5;margin:16px 4px">Клиенты сами появляются здесь, когда нажимают «Старт» в боте <b>@${esc(state.me.bot_username || "")}</b>. Можно добавить клиента вручную кнопкой «+» и отправить ему личную ссылку из карточки.</p>
  </div>${nav("clients")}`;
  draw();
  document.getElementById("q").oninput = (e) => { clientsUi.q = e.target.value; draw(); };
  $app.querySelectorAll("[data-f]").forEach((b) => b.onclick = () => {
    clientsUi.filter = b.dataset.f;
    $app.querySelectorAll("[data-f]").forEach((x) => x.classList.toggle("on", x === b));
    draw();
  });
  document.getElementById("add").onclick = async () => {
    const name = await promptSheet("Имя клиента", "", "Например: Вася Петров", "Добавить");
    if (!name) return;
    const r = await run(() => api("client_add", { name }), "Клиент добавлен");
    if (r) location.hash = `#/client/${r.id}`;
  };
}

async function clientCard(id) {
  loading();
  const d = await run(() => api("client_get", { id }));
  if (!d) return;
  const c = d.client;
  const prices = d.prices;
  const tariffs = [["2x", "2 р/нед", prices["2x"] + " €"], ["3x", "3 р/нед", prices["3x"] + " €"], ["online", "Онлайн", prices.online + " €"], ["pack", "Пакет", "по кол-ву"]];
  const periodPaid = d.payments.find((p) => p.period === d.period);
  let payBlock;
  if (c.tariff === "pack") {
    const lastPack = d.payments.find((p) => p.period.startsWith("pack:"));
    payBlock = `<div class="sum" style="margin-top:4px"><span>Осталось тренировок</span>
        <span style="display:flex;align-items:center;gap:8px"><button class="sq" data-pl="-1" aria-label="Минус одна">−</button><b class="display" style="font-size:20px;color:${c.pack_left <= 1 ? "var(--amber-text)" : "var(--accent-text)"}">${c.pack_left}</b><button class="sq" data-pl="1" aria-label="Плюс одна">+</button></span></div>
      <div class="muted" style="font-size: 13px;margin-top:6px">После каждой тренировки число уменьшается само. ${lastPack ? "Последняя оплата: " + dateTimeShort(lastPack.paid_at) : ""}</div>
      <button class="btn white block" style="margin-top:12px" id="pay">Оплатил новый пакет (${c.price} €)</button>`;
  } else {
    payBlock = periodPaid
      ? `<div class="sum"><span><b>${esc(d.period_name[0].toUpperCase() + d.period_name.slice(1))} — оплачено</b><br><span class="muted" style="font-size: 13px">${dateTimeShort(periodPaid.paid_at)} · ${periodPaid.amount} €</span></span><button class="mini" id="unpay" data-p="${periodPaid.id}">Отменить</button></div>`
      : `<div class="sum"><span><b>${esc(d.period_name[0].toUpperCase() + d.period_name.slice(1))} — не оплачено</b><br><span class="amber" style="font-size: 13px">${c.price} € ${c.tariff === "online" ? "· в конце месяца" : "· на последней тренировке месяца"}</span></span><button class="btn white sm" id="pay">Оплатил</button></div>`;
  }
  const rules = d.rules;
  $app.innerHTML = `<div class="screen no-nav">
    ${backHead(c.name, c.status === "new" ? "Новый клиент — укажите тариф и расписание" : `${c.tariff_text}${c.tg_username ? " · @" + c.tg_username : ""}`, "#/clients",
      c.linked ? `<a class="icon-btn" href="#/broadcast/${c.id}" aria-label="Написать клиенту">${I.send}</a>` : "")}
    ${!c.linked ? `<div class="card warn"><b>Клиент ещё не подключён к боту</b><div class="muted" style="font-size:13px;margin:6px 0 10px;line-height:1.45">Отправьте ему личную ссылку. Когда он нажмёт «Старт», он подключится к этой карточке.</div>
      ${d.invite_link ? `<button class="btn sm" id="copy-inv">Скопировать ссылку</button>` : '<span class="muted">Ссылка появится после подключения бота</span>'}</div>` : ""}

    <button class="card switch-row" style="width:100%;margin-top:10px;${c.away ? "background:var(--warn-bg);border-color:var(--warn-line)" : ""}" id="away" role="switch" aria-checked="${c.away}">
      <span class="grow"><b>${c.away ? "Отсутствует" : "Ходит по расписанию"}</b><span class="muted" style="font-size: 13px">${c.away ? "Скрыт из расписания, его время свободно. Нажмите, когда вернётся." + (c.away_note ? " (" + esc(c.away_note) + ")" : "") : "Нажмите, если клиент уезжает или на паузе"}</span></span>
      <span class="switch amber ${c.away ? "on" : ""}"></span></button>

    ${formHtml(d.form)}

    <div class="label">Тариф <span class="total" style="letter-spacing:0">${c.price} €<span class="muted" style="font-family:Inter;font-size: 13px"> / ${c.tariff === "pack" ? "пакет" : "мес"}</span></span></div>
    <div class="seg" role="radiogroup" aria-label="Тариф">${tariffs.map(([k, t, p]) => `<button role="radio" aria-checked="${c.tariff === k}" class="${c.tariff === k && c.status !== "new" ? "on" : ""}" data-tariff="${k}">${t}<small>${p}</small></button>`).join("")}</div>
    ${c.tariff === "pack" ? `<div class="seg" style="margin-top:8px"><button class="${c.pack_size === 8 ? "on" : ""}" data-pack="8">8 трен. · ${prices.pack8} €</button><button class="${c.pack_size === 12 ? "on" : ""}" data-pack="12">12 трен. · ${prices.pack12} €</button></div>` : ""}
    <div class="card" style="margin-top:8px"><button class="switch-row" id="food" role="switch" aria-checked="${c.nutrition}"><span class="grow"><b>Питание</b><span class="muted" style="font-size: 13px">+${prices.nutrition} € в месяц</span></span><span class="switch ${c.nutrition ? "on" : ""}"></span></button></div>

    <div class="label">Оплата</div>
    <div class="card">${payBlock}</div>

    ${c.tariff !== "online" ? `<div class="label">Расписание <button id="edit-rules">Изменить</button></div>
    <div class="card">${rules.length ? rules.map((r) => `<div style="padding:4px 0"><b>${DOW_LONG[r.weekday]}</b> · ${r.time}</div>`).join("") : '<span class="muted">Постоянное время не задано</span>'}
      ${d.next.length ? `<div class="muted" style="font-size: 13px;margin-top:10px">Ближайшие: ${d.next.slice(0, 4).map((t) => `${shortDay(t.day)} ${t.time}${t.attendance === "no" ? " (не придёт)" : ""}`).join(" · ")}</div>` : ""}</div>` : ""}

    <div class="label">Программы <button id="add-prog">+ Добавить</button></div>
    <div class="list">${d.programs.length ? d.programs.map((p) => `<a class="row" href="#/workout/c/${c.id}?p=${p.id}"><span class="grow"><span class="t">${esc(p.name)}</span><span class="s">${p.count} упр.${p.last_used ? " · последняя: " + shortDay(p.last_used) : ""}</span></span>${I.right}</a>`).join("") : '<div class="empty">Программ пока нет</div>'}</div>
    <a class="btn block" style="margin-top:10px" href="#/workout/c/${c.id}">Рабочие веса</a>

    <div class="label">Заметки</div>
    <div class="stack">${d.notes.map((n) => `<div class="card" style="display:flex;gap:10px"><span style="flex:1"><span style="font-size:14px;line-height:1.45;white-space:pre-line">${esc(n.text)}</span><br><span class="dim" style="font-size: 12px">${dateTimeShort(n.created_at)}</span></span><button class="x" data-note="${n.id}" aria-label="Удалить заметку">${I.trash}</button></div>`).join("")}</div>
    <div style="display:flex;gap:8px;margin-top:10px"><input class="input" id="note" placeholder="Новая заметка…" aria-label="Новая заметка" style="min-width:0"><button class="btn" id="add-note">Добавить</button></div>

    <div class="label">Ещё</div>
    <div class="stack"><button class="btn ghost block" id="rename">Изменить имя</button>
    <button class="btn danger block" id="archive">Убрать из клиентов</button></div>
  </div>`;

  const reload = () => clientCard(id);
  const upd = (fields, msg) => run(() => api("client_update", { id, fields }), msg).then((r) => r && reload());
  const inv = document.getElementById("copy-inv");
  if (inv) inv.onclick = async () => {
    try { await navigator.clipboard.writeText(d.invite_link); toast("Ссылка скопирована — отправьте её клиенту"); }
    catch { await promptSheet("Скопируйте ссылку", d.invite_link, "", "Готово"); }
  };
  document.getElementById("away").onclick = async () => {
    let note = null;
    if (!c.away) note = await promptSheet("До какого числа отсутствует? (можно пусто)", "", "Например: до 14 декабря", "Отметить");
    if (!c.away && note === null && !(await confirmSheet("Отметить, что клиент отсутствует?", "Да", false))) return;
    if (await run(() => api("away_set", { id, away: !c.away, note }), c.away ? "Клиент вернулся в расписание" : "Клиент отмечен как отсутствующий")) { sched.data = null; reload(); }
  };
  $app.querySelectorAll("[data-tariff]").forEach((b) => b.onclick = () => upd({ tariff: b.dataset.tariff }, "Тариф сохранён"));
  $app.querySelectorAll("[data-pack]").forEach((b) => b.onclick = () => upd({ pack_size: Number(b.dataset.pack) }, "Сохранено"));
  $app.querySelectorAll("[data-pl]").forEach((b) => b.onclick = () => upd({ pack_left: Math.max(0, c.pack_left + Number(b.dataset.pl)) }));
  document.getElementById("food").onclick = () => upd({ nutrition: !c.nutrition }, "Сохранено");
  const pay = document.getElementById("pay");
  if (pay) pay.onclick = async () => { if (await run(() => api("pay", { client_id: id, period: d.period }), "Оплата отмечена")) reload(); };
  const unpay = document.getElementById("unpay");
  if (unpay) unpay.onclick = async () => {
    if (!(await confirmSheet("Отменить отметку об оплате?", "Отменить"))) return;
    if (await run(() => api("unpay", { payment_id: Number(unpay.dataset.p) }), "Отменено")) reload();
  };
  const er = document.getElementById("edit-rules");
  if (er) er.onclick = () => rulesSheet(id, rules);
  document.getElementById("add-prog").onclick = async () => {
    const v = await promptSheet("Название программы", "", "Например: Программа A — Ноги", "Создать");
    if (v && await run(() => api("program_add", { client_id: id, name: v }), "Программа создана")) reload();
  };
  $app.querySelectorAll("[data-note]").forEach((b) => b.onclick = async () => {
    if (!(await confirmSheet("Удалить заметку?", "Удалить"))) return;
    if (await run(() => api("notes_delete", { id: Number(b.dataset.note) }))) reload();
  });
  document.getElementById("add-note").onclick = async () => {
    const t = document.getElementById("note").value.trim();
    if (t && await run(() => api("notes_add", { client_id: id, text: t }), "Заметка добавлена")) reload();
  };
  document.getElementById("rename").onclick = async () => {
    const v = await promptSheet("Имя клиента", c.name);
    if (v) upd({ name: v }, "Сохранено");
  };
  document.getElementById("archive").onclick = async () => {
    if (!(await confirmSheet(`Убрать ${c.name} из клиентов? Его тренировки пропадут из расписания.`, "Убрать"))) return;
    if (await run(() => api("client_update", { id, fields: { status: "archived" } }), "Клиент убран")) { sched.data = null; location.hash = "#/clients"; }
  };
}

function rulesSheet(id, rules) {
  const list = rules.map((r) => ({ weekday: r.weekday, time: r.time }));
  const sh = openSheet(`<h2>Постоянное расписание</h2><div class="muted" style="font-size:13px">Тренировки будут сами появляться в расписании каждую неделю</div>
    <div id="rl" class="stack" style="margin-top:12px"></div>
    <div style="display:flex;gap:8px;margin-top:12px"><select class="input" id="wd" style="flex:1">${DOW_LONG.slice(1).map((n, i) => `<option value="${i + 1}">${n}</option>`).join("")}</select>
      <input class="input" id="tm" type="time" value="09:00" style="width:120px"></div>
    <button class="btn dashed block" style="margin-top:8px" id="addr">+ Добавить день</button>
    <button class="btn block" style="margin-top:14px" id="saver">Сохранить</button>`);
  const draw = () => {
    list.sort((a, b) => a.weekday - b.weekday || a.time.localeCompare(b.time));
    sh.querySelector("#rl").innerHTML = list.length ? list.map((r, i) => `<div class="card" style="display:flex;align-items:center;gap:10px;padding:10px 14px"><span style="flex:1"><b>${DOW_LONG[r.weekday]}</b> · ${r.time}</span><button class="x" data-rm="${i}" aria-label="Убрать">${I.x}</button></div>`).join("") : '<div class="muted">Пока пусто</div>';
    sh.querySelectorAll("[data-rm]").forEach((b) => b.onclick = () => { list.splice(Number(b.dataset.rm), 1); draw(); });
  };
  draw();
  sh.querySelector("#addr").onclick = () => {
    const weekday = Number(sh.querySelector("#wd").value), time = sh.querySelector("#tm").value;
    if (!time) return;
    if (!list.some((r) => r.weekday === weekday && r.time === time)) list.push({ weekday, time });
    draw();
  };
  sh.querySelector("#saver").onclick = async () => {
    if (await run(() => api("rules_set", { id, rules: list }), "Расписание сохранено")) { closeSheet(); sched.data = null; clientCard(id); }
  };
}

// =====================================================================
// TRAINER: payments
// =====================================================================
async function paymentsScreen(period) {
  loading();
  const d = await run(() => api("payments", period ? { period } : {}));
  if (!d) return;
  const pct = d.expected ? Math.round((d.received / d.expected) * 100) : 0;
  $app.innerHTML = `<div class="screen">
    <div class="head"><div class="grow"><div class="sub">Оплата за месяц</div><h1>Оплаты</h1></div><a class="btn ghost sm" href="#/tariffs">Тарифы</a></div>
    <div class="weeknav"><a href="#/payments/${shiftMonth(d.period, -1)}" class="muted" style="display:flex;align-items:center;gap:4px;font-size:13px;padding:8px 4px">${I.left} Пред.</a>
      <b>${esc(monthTitle(d.period))}</b><a href="#/payments/${shiftMonth(d.period, 1)}" class="muted" style="display:flex;align-items:center;gap:4px;font-size:13px;padding:8px 4px">След. ${I.right}</a></div>
    <div class="card"><div class="sum"><span class="muted" style="font-size:13px">Получено</span><span class="muted" style="font-size:13px">ожидается ${d.expected} €</span></div>
      <div class="display lime" style="font-size:30px;margin:6px 0 10px">${d.received} €</div>
      <div class="progress"><div style="width:${pct}%;background:var(--lime)"></div></div>
      <div class="amber" style="font-size: 13px;margin-top:10px">Не оплатили: ${d.unpaid.length} · ${d.owed} €</div></div>
    <div class="label" style="color: var(--amber-text)">Не оплатили</div>
    <div class="list">${d.unpaid.length ? d.unpaid.map((c) => `<div class="row"><a class="grow" href="#/client/${c.id}"><span class="t">${esc(c.name)}</span><span class="s amber">${esc(c.tariff_text)} · ${esc(c.due)}</span></a>
      <b>${c.price} €</b><button class="btn white sm" data-pay="${c.id}">Оплатил</button></div>`).join("") : '<div class="empty">Все оплатили</div>'}</div>
    <div class="label" style="color: var(--accent-text)">Оплатили</div>
    <div class="list">${d.paid.length ? d.paid.map((c) => `<div class="row"><span class="lime">${I.check}</span><a class="grow" href="#/client/${c.id}"><span class="t">${esc(c.name)}</span><span class="s">${esc(c.tariff_text)} · ${dateTimeShort(c.date)}</span></a>
      <b>${c.amount} €</b><button class="x" data-unpay="${c.payment_id}" aria-label="Отменить оплату">${I.x}</button></div>`).join("") : '<div class="empty">Пока никто</div>'}</div>
  </div>${nav("payments")}`;
  $app.querySelectorAll("[data-pay]").forEach((b) => b.onclick = async () => {
    b.disabled = true;
    if (await run(() => api("pay", { client_id: Number(b.dataset.pay), period: d.period }), "Оплата отмечена")) paymentsScreen(d.period); else b.disabled = false;
  });
  $app.querySelectorAll("[data-unpay]").forEach((b) => b.onclick = async () => {
    if (!(await confirmSheet("Отменить отметку об оплате?", "Отменить"))) return;
    if (await run(() => api("unpay", { payment_id: Number(b.dataset.unpay) }), "Отменено")) paymentsScreen(d.period);
  });
}

// =====================================================================
// TRAINER: broadcast
// =====================================================================
async function broadcastScreen(preset) {
  loading();
  const data = await run(() => getClients(true));
  if (!data) return;
  const list = data.clients.filter((c) => c.linked && c.status !== "new" || (c.linked && String(c.id) === preset));
  const sel = new Set(preset ? [Number(preset)] : []);
  let all = !preset;
  const templates = ["Завтра я не работаю, тренировок не будет.", "Изменение в расписании: ", "Напоминаю об оплате абонемента."];
  const draw = () => {
    const n = all ? list.length : sel.size;
    $app.innerHTML = `<div class="screen">
      <div class="head"><div class="grow"><div class="sub">Придёт клиентам в Telegram</div><h1>Рассылка</h1></div></div>
      <div class="seg"><button class="${all ? "on" : ""}" data-all="1">Всем · ${list.length}</button><button class="${all ? "" : "on"}" data-all="0">Выбрать клиентов</button></div>
      ${all ? "" : `<div class="chips wrap" style="margin-top:12px">${list.map((c) => `<button class="chip wrap ${sel.has(c.id) ? "on" : ""}" data-c="${c.id}">${esc(c.name)}</button>`).join("") || '<span class="muted">Нет подключённых клиентов</span>'}</div>`}
      <label class="field"><span>Сообщение</span><textarea class="input" id="msg" rows="5" placeholder="Напишите сообщение…">${esc(window.__bmsg || "")}</textarea></label>
      <div class="chips wrap" style="margin-top:8px">${templates.map((t, i) => `<button class="chip wrap" data-t="${i}">${esc(t.replace(/: $/, ""))}</button>`).join("")}</div>
      <p class="muted" style="font-size: 13px;margin:14px 4px 6px">Клиент увидит: «Сообщение от тренера: …»</p>
      <button class="btn block" id="send" ${n ? "" : "disabled"}>${all ? `Отправить всем (${n})` : `Отправить выбранным (${n})`}</button>
    </div>${nav("broadcast")}`;
    const ta = document.getElementById("msg");
    ta.oninput = () => { window.__bmsg = ta.value; };
    $app.querySelectorAll("[data-all]").forEach((b) => b.onclick = () => { all = b.dataset.all === "1"; draw(); });
    $app.querySelectorAll("[data-c]").forEach((b) => b.onclick = () => { const id = Number(b.dataset.c); sel.has(id) ? sel.delete(id) : sel.add(id); draw(); });
    $app.querySelectorAll("[data-t]").forEach((b) => b.onclick = () => { window.__bmsg = templates[Number(b.dataset.t)]; draw(); document.getElementById("msg").focus(); });
    document.getElementById("send").onclick = async () => {
      const text = ta.value.trim();
      if (!text) return toast("Напишите сообщение");
      if (!(await confirmSheet(`Отправить сообщение ${all ? "всем клиентам" : "выбранным: " + sel.size}?`, "Отправить", false))) return;
      const r = await run(() => api("broadcast", { all, client_ids: [...sel], text }));
      if (r) { toast(`Отправлено: ${r.sent}`); window.__bmsg = ""; draw(); }
    };
  };
  draw();
}

// =====================================================================
// TRAINER: tariffs & work hours
// =====================================================================
async function tariffsScreen() {
  loading();
  const st = await run(() => api("tariff_stats"));
  const me = await run(() => api("me"));
  if (!st || !me) return;
  const p = { ...st.prices };
  const wh = me.settings.work_hours;
  const rows = [["2x", "Зал · 2 раза в неделю", st.counts["2x"]], ["3x", "Зал · 3 раза в неделю", st.counts["3x"]], ["online", "Онлайн-ведение", st.counts.online]];
  const inp = (k) => `<label style="display:flex;align-items:center;gap:4px;height:44px;padding:0 12px;border-radius:12px;border:1px solid var(--line2);background:var(--card2)">
    <input inputmode="numeric" data-price="${k}" value="${p[k]}" aria-label="Цена" style="width:52px;border:none;background:transparent;color:var(--text);font-size:17px;font-weight:700;text-align:right;outline:none"><span class="muted">€</span></label>`;
  $app.innerHTML = `<div class="screen no-nav">${backHead("Настройки", "Тарифы и рабочий график", "#/schedule")}
    <div class="label">Оформление</div>${themeSwitch()}
    <div class="label">Тарифы (цена в месяц)</div>
    <div class="stack">${rows.map(([k, t, n]) => `<div class="card" style="display:flex;align-items:center;gap:12px"><span style="flex:1"><b>${t}</b><br><span class="lime" style="font-size: 13px">${n} клиентов</span></span>${inp(k)}</div>`).join("")}
    <div class="card" style="display:flex;align-items:center;gap:12px"><span style="flex:1"><b>Питание</b> (доплата)<br><span class="lime" style="font-size: 13px">${st.counts.nutrition} клиентов</span></span>${inp("nutrition")}</div>
    <div class="card"><b>Пакет тренировок</b> <span class="muted" style="font-size: 13px">— исключение, ${st.counts.pack} кл.</span>
      <div style="display:flex;gap:8px;margin-top:10px;align-items:center"><span style="flex:1">8 трен.</span>${inp("pack8")}</div>
      <div style="display:flex;gap:8px;margin-top:8px;align-items:center"><span style="flex:1">12 трен.</span>${inp("pack12")}</div></div></div>
    <div class="card" style="margin-top:10px;font-size:13px;line-height:1.5;color: var(--soft)">Оплата за месяц — на последней тренировке месяца, на которую клиент придёт. Если он отметил «не приду», бот попросит оплатить на ближайшей тренировке.</div>
    <div class="label">Рабочий график</div>
    <div class="muted" style="font-size:13px;margin:0 4px 8px">Время через запятую. Из этого строятся свободные слоты.</div>
    <div class="stack">${[1, 2, 3, 4, 5, 6, 7].map((w) => `<label class="card" style="display:flex;align-items:center;gap:10px;padding:10px 14px"><b style="width:28px">${DOW_SHORT[w]}</b>
      <input class="input" data-wh="${w}" value="${esc((wh[String(w)] || []).join(", "))}" placeholder="выходной" style="height:40px;font-size:14px"></label>`).join("")}</div>
    <label class="field"><span>Максимум человек в группе</span><input class="input" id="gmax" inputmode="numeric" value="${me.settings.group_max}"></label>
    <div class="label">Правила для клиентов</div>
    <textarea class="input" id="rules" rows="12" aria-label="Правила для клиентов" style="font-size:14px">${esc(me.settings.rules || "")}</textarea>
    <div class="muted" style="font-size: 13px;margin:6px 4px 0">Новые клиенты принимают эти правила при регистрации.</div>
    <button class="btn block" style="margin-top:16px" id="save">Сохранить</button>
    <div class="card" style="margin-top:16px;display:flex;justify-content:space-between;align-items:baseline"><span class="muted">Всего в месяц</span><span class="total">${st.total} €</span></div>
  </div>`;
  bindThemeSwitch(tariffsScreen);
  document.getElementById("save").onclick = async () => {
    const prices = { ...p };
    $app.querySelectorAll("[data-price]").forEach((i) => { prices[i.dataset.price] = Number(String(i.value).replace(/\D/g, "")) || 0; });
    const work_hours = {};
    let bad = false;
    $app.querySelectorAll("[data-wh]").forEach((i) => {
      const times = i.value.split(/[,\s]+/).filter(Boolean).map((t) => t.replace(".", ":"));
      if (times.some((t) => !/^\d{1,2}:\d{2}$/.test(t))) bad = true;
      work_hours[i.dataset.wh] = [...new Set(times.map((t) => t.padStart(5, "0")))].sort();
    });
    if (bad) return toast("Время пишите так: 08:00, 09:30");
    if (await run(() => api("settings_save", { prices, work_hours, group_max: Number(document.getElementById("gmax").value) || 3, rules: document.getElementById("rules").value }), "Сохранено")) { sched.data = null; tariffsScreen(); }
  };
}

// =====================================================================
// CLIENT
// =====================================================================
async function clientHome() {
  loading();
  const d = await run(() => api("home"));
  if (!d) return;
  state.today = d.today;
  const n = d.next;
  let hero;
  if (d.client.status === "new") {
    hero = `<div class="card"><b>Добро пожаловать!</b><div class="muted" style="margin-top:6px;line-height:1.5">Тренер скоро добавит ваше расписание. Напоминания о тренировках будут приходить сюда и в Telegram.</div></div>`;
  } else if (d.pay.tariff === "online") {
    hero = `<div class="card"><b>Онлайн-ведение</b><div class="muted" style="margin-top:6px;line-height:1.5">Отправляйте видеоотчёты тренеру в личные сообщения.</div></div>`;
  } else if (!n) {
    hero = `<div class="card"><b>Ближайших тренировок нет</b><div class="muted" style="margin-top:6px">${d.client.away ? "Вы отмечены как отсутствующий." : "Тренер добавит их в расписание."}</div></div>`;
  } else if (n.attendance === "no") {
    hero = `<div class="card"><div class="label" style="margin:0 0 8px">Вы отметили: не приду</div><b>${esc(shortDay(n.day))} · ${n.time}</b>
      <div class="muted" style="font-size:14px;margin:6px 0 12px">Тренер получил уведомление.</div>
      <button class="btn ghost block" style="border-color: var(--accent-text);color: var(--accent-text)" data-att="yes" data-pid="${n.id}">Всё-таки приду</button></div>`;
  } else {
    hero = `<section class="hero"><div class="top"><span class="cap">Следующая тренировка</span><span class="pill">${esc(relDay(n.day))}</span></div>
      <div><div class="big">${n.time}</div><div style="font-weight:600;margin-top:4px">${esc(humanDay(n.day))}</div></div>
      ${n.attendance === "yes" ? `<div style="font-weight:700">Вы отметили: приду ✓</div><button class="btn outline" data-att="no" data-pid="${n.id}">Не приду</button>`
        : `<div class="btns"><button class="btn" data-att="yes" data-pid="${n.id}">Приду</button><button class="btn outline" data-att="no" data-pid="${n.id}">Не приду</button></div>`}</section>`;
  }
  let pay = "";
  const P = d.pay;
  if (d.client.status !== "new") {
    if (P.tariff === "pack") {
      const pct = Math.round((P.pack_left / P.pack_size) * 100);
      pay = `<section class="card ${P.due ? "warn" : ""}"><div class="sum"><span class="label" style="margin:0">Абонемент · ${P.pack_size} трен.</span>${P.due ? '<span class="amber" style="font-size: 13px;font-weight:600">Скоро оплата</span>' : ""}</div>
        <div style="display:flex;align-items:baseline;gap:6px;margin:10px 0"><span class="display" style="font-size:32px">${P.pack_left}</span><span style="color: var(--soft)">из ${P.pack_size} тренировок осталось</span></div>
        <div class="progress"><div style="width:${pct}%;${P.due ? "" : "background:var(--lime)"}"></div></div></section>`;
    } else {
      const title = P.paid ? `${P.period_name[0].toUpperCase() + P.period_name.slice(1)} — оплачено` : P.due_today ? "Оплата сегодня" : `${P.text}`;
      const text = P.paid ? `Спасибо! Абонемент: ${esc(P.text)}.` : P.due_today ? `Сегодня оплата абонемента за ${esc(P.period_name)}: ${P.price} €.` : `Оплата за следующий месяц — на последней тренировке месяца.`;
      pay = `<section class="card ${P.due_today && !P.paid ? "warn" : ""}"><div class="sum"><span class="label" style="margin:0">Абонемент</span>${P.due_today && !P.paid ? '<span class="amber" style="font-size: 13px;font-weight:600">Оплата сегодня</span>' : P.paid ? '<span class="lime" style="font-size: 13px;font-weight:600">Оплачено</span>' : ""}</div>
        <div class="display" style="font-size:22px;margin:10px 0 4px">${esc(title)}</div><div style="color: var(--soft);font-size:14px;line-height:1.4">${text}</div></section>`;
    }
  }
  const week = [];
  for (let i = 0; i < 7; i++) {
    const dd = addDays(d.today, i);
    const t = d.trainings.find((x) => x.day === dd);
    const cls = t ? (t.attendance === "no" ? "" : (n && t.id === n.id ? "on" : "train")) : "";
    week.push(`<div class="day ${cls}" style="height:58px${t && t.attendance === "no" ? ";text-decoration:line-through;opacity:.5" : ""}"><span style="font-size: 12px">${DOW_SHORT[weekdayOf(dd)]}</span><b style="font-size:15px">${dayNum(dd)}</b></div>`);
  }
  const unread = d.notifications.length;
  $app.innerHTML = `<div class="screen no-nav">
    <div class="head"><img class="logo" src="${LOGO}" alt="Iron Code Fitness"><div class="grow"><div class="display" style="font-size:15px">IRON CODE</div><div class="lime" style="font-size: 13px;font-weight:600;letter-spacing:1.5px">FITNESS</div></div>
      <a class="icon-btn" href="#/reminders" aria-label="Напоминания">${I.bell}${unread ? '<span class="dot"></span>' : ""}</a></div>
    <p class="muted" style="margin:14px 0 0">Привет,</p><h1 style="font-size:28px;margin-bottom:16px">${esc(d.client.name)}</h1>
    <div class="stack">${hero}${pay}</div>
    ${d.pay.tariff !== "online" && d.client.status !== "new" ? `<div class="label">Ближайшие 7 дней</div><div class="days">${week.join("")}</div>` : ""}
    <a class="btn ghost block" style="margin-top:24px" href="#/rules">Правила тренировок</a>
    <div style="margin-top:12px">${themeSwitch()}</div>
  </div>`;
  bindThemeSwitch(clientHome);
  $app.querySelectorAll("[data-att]").forEach((b) => b.onclick = async () => {
    b.disabled = true;
    const r = await run(() => api("attend", { pid: Number(b.dataset.pid), value: b.dataset.att }));
    if (r) { toast(b.dataset.att === "yes" ? "Отлично, ждём!" : "Тренер получил уведомление"); clientHome(); } else b.disabled = false;
  });
}

async function clientReminders() {
  loading();
  const d = await run(() => api("home"));
  if (!d) return;
  const icon = (k) => k === "payment" ? `<span class="ic amber">${I.card.replace('width="22" height="22"', 'width="20" height="20"')}</span>`
    : k === "training" ? `<span class="ic lime">${I.dumbbell}</span>` : k === "message" ? `<span class="ic">${I.chat}</span>` : `<span class="ic">${I.check}</span>`;
  $app.innerHTML = `<div class="screen no-nav">${backHead("Напоминания", "", "#/home")}
    <div class="stack">${d.notifications.length ? d.notifications.map((x) => `<div class="card notif">${icon(x.kind)}<span class="body"><span class="txt">${esc(x.text)}</span><span class="when">${dateTimeShort(x.created_at)}</span></span></div>`).join("") : '<div class="empty">Пока напоминаний нет</div>'}</div>
  </div>`;
}

function formHtml(f) {
  if (!f) return "";
  if (!f.done) return `<div class="label">Анкета</div><div class="card muted" style="font-size:14px">Клиент ещё не заполнил анкету.</div>`;
  const row = (k, v, cls = "") => `<div style="padding:6px 0;border-bottom:1px solid var(--div)"><div class="muted" style="font-size: 13px">${k}</div><div class="${cls}" style="font-size:14px;line-height:1.45;white-space:pre-line">${esc(v || "—")}</div></div>`;
  return `<div class="label">Анкета</div><div class="card" style="padding-top:6px;padding-bottom:6px">
    ${f.phone ? `<div style="padding:6px 0;border-bottom:1px solid var(--div)"><div class="muted" style="font-size: 13px">Телефон</div><a class="lime" style="font-size:14px" href="tel:${esc(f.phone.replace(/[^\d+]/g, ""))}">${esc(f.phone)}</a></div>` : ""}
    ${row("Возраст", f.age)}${row("Рост и вес", f.height_weight)}${row("Цель", f.goal)}${row("Опыт тренировок", f.experience)}
    ${row("Травмы, болезни, ограничения", f.health || "Нет", f.health ? "amber" : "")}
    ${row("Лекарства и препараты", f.meds || "Не принимает", f.meds ? "amber" : "")}
    ${row("Ведение по питанию", f.nutrition_interest ? "Интересует" : "Не интересует")}
    <div style="padding:6px 0"><div class="muted" style="font-size: 13px">Правила</div><div class="lime" style="font-size:14px">${f.rules_accepted_at ? "Приняты " + dateTimeShort(f.rules_accepted_at) : "Не приняты"}</div></div></div>`;
}

// ---------- client onboarding: questionnaire + rules ----------
const ob = { step: 1, f: { name: "", phone: "", age: "", height_weight: "", goal: "", experience: "", health: "", meds_yes: false, meds: "", nutrition: false }, rules: null };
async function onboardingScreen() {
  if (!ob.f.name && state.me.name) ob.f.name = state.me.name;
  if (ob.step === 2) return obRules();
  const f = ob.f;
  const goals = ["Похудеть", "Набрать массу", "Сила", "Здоровье", "Другое"];
  const exps = ["Новичок", "Меньше года", "Больше года"];
  const goalIsOther = f.goal && !goals.slice(0, 4).includes(f.goal);
  $app.innerHTML = `<div class="screen no-nav">
    <div class="head"><img class="logo" src="${LOGO}" alt=""><div class="grow"><div class="sub">Шаг 1 из 2</div><h1>Анкета</h1></div></div>
    <p class="muted" style="margin:0 4px 8px;line-height:1.5;font-size:14px">Ответы увидит только тренер.</p>
    <label class="field"><span>Имя и фамилия *</span><input class="input" data-k="name" value="${esc(f.name)}" autocomplete="name"></label>
    <label class="field"><span>Телефон *</span><input class="input" data-k="phone" value="${esc(f.phone)}" inputmode="tel" autocomplete="tel" placeholder="+34 …"></label>
    <div style="display:grid;grid-template-columns:1fr 1.4fr;gap:10px">
      <label class="field"><span>Возраст *</span><input class="input" data-k="age" value="${esc(f.age)}" inputmode="numeric"></label>
      <label class="field"><span>Рост и вес</span><input class="input" data-k="height_weight" value="${esc(f.height_weight)}" placeholder="180 см, 80 кг"></label></div>
    <div class="field"><span>Цель *</span><div class="chips wrap">${goals.map((g) => `<button class="chip wrap ${(g === "Другое" ? goalIsOther : f.goal === g) ? "on" : ""}" data-goal="${g}">${g}</button>`).join("")}</div>
      ${goalIsOther ? `<input class="input" data-k="goal" value="${esc(f.goal === "Другое" ? "" : f.goal)}" placeholder="Напишите свою цель">` : ""}</div>
    <div class="field"><span>Опыт тренировок *</span><div class="chips wrap">${exps.map((e) => `<button class="chip wrap ${f.experience === e ? "on" : ""}" data-exp="${e}">${e}</button>`).join("")}</div></div>
    <label class="field"><span>Травмы, боли, болезни, ограничения по здоровью</span><textarea class="input" data-k="health" rows="3" placeholder="Если нет — оставьте пустым">${esc(f.health)}</textarea></label>
    <div class="field"><span>Принимаете ли лекарства или препараты (гормональные, антидепрессанты и другие)?</span>
      <div class="seg"><button class="${f.meds_yes ? "" : "on"}" data-meds="0">Нет</button><button class="${f.meds_yes ? "on" : ""}" data-meds="1">Да</button></div>
      ${f.meds_yes ? `<textarea class="input" data-k="meds" rows="2" placeholder="Какие именно?">${esc(f.meds)}</textarea>` : ""}</div>
    <div class="field"><span>Интересует ведение по питанию?</span>
      <div class="seg"><button class="${f.nutrition ? "" : "on"}" data-nut="0">Нет</button><button class="${f.nutrition ? "on" : ""}" data-nut="1">Да</button></div></div>
    <button class="btn block" style="margin-top:20px" id="next">Далее — правила</button>
  </div>`;
  $app.querySelectorAll("[data-k]").forEach((i) => i.oninput = () => { f[i.dataset.k] = i.value; });
  $app.querySelectorAll("[data-goal]").forEach((b) => b.onclick = () => { f.goal = b.dataset.goal; onboardingScreen(); });
  $app.querySelectorAll("[data-exp]").forEach((b) => b.onclick = () => { f.experience = b.dataset.exp; onboardingScreen(); });
  $app.querySelectorAll("[data-meds]").forEach((b) => b.onclick = () => { f.meds_yes = b.dataset.meds === "1"; onboardingScreen(); });
  $app.querySelectorAll("[data-nut]").forEach((b) => b.onclick = () => { f.nutrition = b.dataset.nut === "1"; onboardingScreen(); });
  document.getElementById("next").onclick = () => {
    const missing = [];
    if (!f.name.trim()) missing.push("имя");
    if (!f.phone.trim()) missing.push("телефон");
    if (!f.age.trim()) missing.push("возраст");
    if (!f.goal.trim() || f.goal === "Другое") missing.push("цель");
    if (!f.experience) missing.push("опыт");
    if (f.meds_yes && !f.meds.trim()) missing.push("какие препараты");
    if (missing.length) return toast("Заполните: " + missing.join(", "));
    ob.step = 2; window.scrollTo(0, 0); obRules();
  };
}

async function obRules() {
  if (ob.rules === null) {
    loading();
    const r = await run(() => api("rules"));
    if (!r) return;
    ob.rules = r.rules;
  }
  let ok = false;
  $app.innerHTML = `<div class="screen no-nav">
    <div class="head"><button class="icon-btn" id="back" aria-label="Назад к анкете">${I.back}</button><div class="grow"><div class="sub">Шаг 2 из 2</div><h1>Правила</h1></div></div>
    <div class="card" style="font-size:14px;line-height:1.55;white-space:pre-line">${esc(ob.rules)}</div>
    <button class="card switch-row" style="width:100%;margin-top:12px" id="acc" role="checkbox" aria-checked="false">
      <span class="grow"><b>Я прочитал и принимаю правила</b></span><span class="switch" id="accsw"></span></button>
    <button class="btn block" style="margin-top:14px" id="done" disabled>Готово</button>
  </div>`;
  document.getElementById("back").onclick = () => { ob.step = 1; onboardingScreen(); };
  document.getElementById("acc").onclick = () => {
    ok = !ok;
    document.getElementById("accsw").classList.toggle("on", ok);
    document.getElementById("acc").setAttribute("aria-checked", String(ok));
    document.getElementById("done").disabled = !ok;
  };
  document.getElementById("done").onclick = async () => {
    const btn = document.getElementById("done");
    btn.disabled = true;
    const f = { ...ob.f, goal: ob.f.goal };
    if (await run(() => api("onboard", { form: f, accept: true }), "Готово! Тренер получил анкету")) {
      state.me.form_done = true; state.me.name = f.name; location.hash = "#/home"; route();
    } else btn.disabled = false;
  };
}

async function rulesScreen() {
  loading();
  const r = await run(() => api("rules"));
  if (!r) return;
  $app.innerHTML = `<div class="screen no-nav">${backHead("Правила", r.accepted_at ? "Вы приняли правила " + dateTimeShort(r.accepted_at) : "", "#/home")}
    <div class="card" style="font-size:14px;line-height:1.55;white-space:pre-line">${esc(r.rules)}</div></div>`;
}

boot();
