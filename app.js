// Японский в дорогу — приложение для слов. Всё хранится на телефоне (localStorage), у каждого профиля своя память.
"use strict";

// ---------- данные ----------
const ALL = [], BY = {};
TOPICS.forEach(t => {
  t.items = [];
  t.words.forEach(w => {
    const o = { key: w[0], jp: w[0], kana: w[1] || w[0], ro: w[2], ru: w[3], em: w[4], topic: t.id };
    if (BY[o.key]) { console.warn("повтор слова", o.key); return; }
    ALL.push(o); BY[o.key] = o; t.items.push(o);
  });
});
const TOPIC = Object.fromEntries(TOPICS.map(t => [t.id, t]));
const IMG = typeof IMAGES !== "undefined" ? IMAGES : {};   // написание -> акварель
const AUD = typeof AUDIO !== "undefined" ? AUDIO : {};     // написание -> живая запись (появятся позже)
const EX = typeof EXTRAS !== "undefined" ? EXTRAS : {};    // написание -> [факт, пример, латиница, перевод]

// ---------- хранение ----------
const LS = {
  get(k, d) { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? d; } catch { return d; } },
  set(k, v) { localStorage.setItem(k, JSON.stringify(v)); },
  del(k) { localStorage.removeItem(k); }
};
const ALL_TYPES = ["listen", "ruJp", "read", "listenJp", "build", "cloze", "type", "dictation", "recall", "hear"];
const DEFAULTS = {
  romaji: "auto", optCount: 6, pictures: true, theme: "light", big: false, bg: "daily", bgLevel: 0.2, frame: true, splash: true,
  autoplay: true, sfx: true, mic: true, rate: 0.85,
  types: Object.fromEntries(ALL_TYPES.map(t => [t, true])), speedGrade: true, lessonRounds: 3, lessonSize: 6,
  newPerDay: 20, newOrder: "topics", smartLoad: true, starred: {}, hidden: {},
  sessionSize: 30, revPerDay: 200, steps: "1,10", maxInterval: 21, retention: 0.9,
  practiceSize: 20, blitzSec: 60,
};
let profiles = LS.get("jp:profiles", []);
let pid = LS.get("jp:current", null);
let P = null;
function loadProfile() {
  P = LS.get("jp:p:" + pid, null) || { cards: {}, settings: {}, daily: {}, created: Date.now() };
  P.settings = { ...DEFAULTS, ...P.settings };
  P.settings.types = { ...DEFAULTS.types, ...(P.settings.types || {}) };
  if (typeof P.settings.romaji === "boolean") P.settings.romaji = P.settings.romaji ? "auto" : "never";
  P.stats = P.stats || {};
  P.stats.days = P.stats.days || {}; P.stats.types = P.stats.types || {}; P.stats.conf = P.stats.conf || {};
}
function save() { if (pid) LS.set("jp:p:" + pid, P); if (typeof cloudSchedule === "function") cloudSchedule(); }
function dayKey(t) { const d = new Date((t || Date.now()) - 4 * 3600e3); return d.getFullYear() + "-" + (d.getMonth() + 1) + "-" + d.getDate(); }
function daily() { const k = dayKey(); if (P.daily.date !== k) P.daily = { date: k, new: 0, rev: 0 }; return P.daily; }
const S = () => P.settings;
const me = () => profiles.find(p => p.id === pid);
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

// ---------- звук ----------
let jaVoice = null;
function pickVoice() {
  if (!("speechSynthesis" in window)) return;
  const vs = speechSynthesis.getVoices().filter(v => /^ja/i.test(v.lang));
  const score = v => (/premium|enhanced|улучш|高品質|拡張/i.test(v.name) ? 10 : 0) + (/kyoko|o-ren|otoya|hattori/i.test(v.name) ? 2 : 0) + (v.localService ? 1 : 0);
  vs.sort((a, b) => score(b) - score(a));
  jaVoice = vs[0] || null;
}
if ("speechSynthesis" in window) { pickVoice(); speechSynthesis.onvoiceschanged = pickVoice; }
let audioEl = null;
function say(w) {
  if (!w) return;
  if (AUD[w.key]) {
    if (audioEl) audioEl.pause();
    audioEl = new Audio(AUD[w.key]); audioEl.playbackRate = P ? Math.max(0.7, S().rate + 0.15) : 1; audioEl.play().catch(() => {});
    return;
  }
  if (!("speechSynthesis" in window)) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(w.kana);
  u.lang = "ja-JP"; if (jaVoice) u.voice = jaVoice; u.rate = P ? S().rate : 0.85;
  speechSynthesis.speak(u);
}
const autoSay = w => { if (S().autoplay) say(w); };
// короткие звуки верно/неверно (без файлов, генерируются на лету)
let actx = null;
function sfx(ok) {
  if (!S().sfx) return;
  try {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    const notes = ok ? [880, 1320] : [220, 180];
    notes.forEach((f, i) => {
      const o = actx.createOscillator(), g = actx.createGain(), t = actx.currentTime + i * 0.09;
      o.type = ok ? "sine" : "triangle"; o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.12, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
      o.connect(g).connect(actx.destination); o.start(t); o.stop(t + 0.18);
    });
  } catch (e) {}
}

// ---------- запись своего голоса ----------
const MIC = { rec: null, chunks: [], url: null, on: false };
async function micStart() {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    MIC.chunks = []; MIC.rec = new MediaRecorder(stream);
    MIC.rec.ondataavailable = e => MIC.chunks.push(e.data);
    MIC.rec.onstop = () => {
      stream.getTracks().forEach(t => t.stop());
      if (MIC.url) URL.revokeObjectURL(MIC.url);
      MIC.url = URL.createObjectURL(new Blob(MIC.chunks, { type: MIC.rec.mimeType || "audio/mp4" }));
      MIC.on = false; paintMic(); micPlay();
    };
    MIC.rec.start(); MIC.on = true; paintMic();
  } catch (e) { toast("Нет доступа к микрофону"); }
}
function micStop() { if (MIC.rec && MIC.on) MIC.rec.stop(); }
function micPlay() { if (MIC.url) { const a = new Audio(MIC.url); a.play().catch(() => {}); } }
function micReset() { if (MIC.on) micStop(); if (MIC.url) URL.revokeObjectURL(MIC.url); MIC.url = null; }
function micHTML() { return !S().mic || !window.MediaRecorder ? "" : `<div class="mic" id="mic">${micInner()}</div>`; }
function micInner() {
  if (MIC.on) return `<button class="rec" data-act="micStop">⏹ Стоп</button>`;
  return `<button data-act="micStart">🎙 Повторить вслух</button>` + (MIC.url ? `<button data-act="micPlay">▶︎ Я</button>` : "");
}
function paintMic() { const m = document.getElementById("mic"); if (m) m.innerHTML = micInner(); }

// значок звука — красная печать ханко с иероглифом 音 «звук» (выбрал пользователь)
const BELL = `<svg class="bell" viewBox="0 0 48 48" aria-hidden="true"><rect x="5" y="5" width="38" height="38" rx="5" fill="#B8432F"/><rect x="8.5" y="8.5" width="31" height="31" rx="3" fill="none" stroke="#FFFDF8" stroke-width="1" opacity=".6"/><text x="24" y="33.5" text-anchor="middle" font-family="Hiragino Mincho ProN,Yu Mincho,Noto Serif JP,serif" font-size="25" fill="#FFFDF8">音</text></svg>`;
// ---------- помощники ----------
const $app = document.getElementById("app");
const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const pickRand = a => a[Math.floor(Math.random() * a.length)];
const card = w => P.cards[w.key];
const stage = w => SRS.stage(card(w));
const now = () => Date.now();
// латиница: «авто» — видна, пока слово на стадии «запоминаю», потом прячется (можно открыть касанием)
function showRo(w) { const m = S().romaji; if (m === "always") return true; if (m === "never") return false; return stage(w) <= 1 || V.reveal === w.key; }
const ro = w => showRo(w) ? `<div class="romaji">${w.ro}</div>` : `<button class="rohint" data-act="revealRo" data-arg="${w.key}">показать чтение</button>`;
const roList = () => S().romaji !== "never";
const pic = w => IMG[w.key] ? `<img src="${IMG[w.key]}" alt="">` : w.em;
const thumb = w => IMG[w.key] ? `<img class="th" src="${IMG[w.key]}" alt="" loading="lazy">` : w.em;
function toast(t) { const d = document.createElement("div"); d.className = "toast"; d.textContent = t; document.body.appendChild(d); setTimeout(() => d.remove(), 2400); }
function topicCounts(t) { const c = [0, 0, 0, 0]; t.items.forEach(w => c[stage(w)]++); return c; }
function opt() { return { retention: S().retention, maxInterval: S().maxInterval, steps: String(S().steps).split(",").map(m => +m * 60000) }; }
const isHard = w => { const c = card(w); if (!c) return false; const h = c.hist || []; const acc = h.length ? h.reduce((a, b) => a + b, 0) / h.length : 1; return c.lapses >= 2 || (h.length >= 3 && acc < 0.6); };

// К повторению: всё, что пора, плюс слова на заучивании, до которых меньше 20 минут.
// Порядок — по вероятности вспомнить: сначала то, что сильнее всего забыто.
function dueList() {
  const n = now();
  return ALL.filter(w => { const c = card(w); return c && (c.due <= n || (c.state === "learning" && c.due <= n + 20 * 60000)); })
    .sort((a, b) => SRS.recall(card(a), n) - SRS.recall(card(b), n) || card(a).due - card(b).due);
}
function nextLearnSoon() { const n = now(); let m = Infinity; ALL.forEach(w => { const c = card(w); if (c && c.due > n) m = Math.min(m, c.due); }); return m; }

// Сколько новых слов можно сегодня. Умная нагрузка: при завале повторений и низкой точности — меньше новых.
function newAllowance() {
  const d = daily(), s = S();
  let n = Math.max(0, s.newPerDay - d.new), why = "";
  if (s.smartLoad) {
    const backlog = dueList().length;
    if (backlog > 30) { const cut = Math.max(0, s.newPerDay - Math.ceil((backlog - 30) / 2)) - d.new; if (cut < n) { n = Math.max(0, cut); why = `Накопилось ${backlog} повторений — сначала их, новых сегодня меньше`; } }
    const td = P.stats.days[dayKey()];
    if (td && td.n >= 20 && td.ok / td.n < 0.7) { n = Math.floor(n / 2); why = "Сегодня много ошибок — новых слов меньше, закрепим старые"; }
  }
  return { n, why };
}
// Какие новые слова учить: по настройке порядка; избранные темы — первыми, скрытые — пропускаем
function topicOrder() {
  const vis = TOPICS.filter(t => !S().hidden[t.id]);
  return [...vis.filter(t => S().starred[t.id]), ...vis.filter(t => !S().starred[t.id])];
}
function pickNewWords(n, tid) {
  if (tid) return TOPIC[tid].items.filter(w => !card(w)).slice(0, n);
  const ts = topicOrder().filter(t => t.items.some(w => !card(w)));
  if (!ts.length) return [];
  const mode = S().newOrder;
  if (mode === "topics") return ts[0].items.filter(w => !card(w)).slice(0, n);
  if (mode === "random") return shuffle(ts.flatMap(t => t.items.filter(w => !card(w)))).slice(0, n);
  // вперемешку: по кругу из тем, избранные — по два слова за круг
  const queues = ts.map(t => ({ t, q: t.items.filter(w => !card(w)) })), out = [];
  while (out.length < n && queues.some(x => x.q.length)) {
    for (const x of queues) {
      for (let k = 0; k < (S().starred[x.t.id] ? 2 : 1) && x.q.length && out.length < n; k++) out.push(x.q.shift());
    }
  }
  return out;
}
function streak() {
  let d = 0, t = now();
  if (!(P.stats.days[dayKey(t)] || {}).n) t -= 864e5;          // сегодня ещё не занимался — считаем от вчера
  while ((P.stats.days[dayKey(t)] || {}).n) { d++; t -= 864e5; }
  return d;
}

// ---------- умный подбор вариантов ответа ----------
// сначала слова, которые ты с этим путал, потом похожие (тот же первый слог / длина), потом из темы, потом любые
function pickOthers(w, pool, n, keyFn) {
  const used = new Set([keyFn(w)]), out = [];
  const conf = Object.entries(P.stats.conf[w.key] || {}).sort((a, b) => b[1] - a[1]).map(x => BY[x[0]]).filter(Boolean);
  const similar = shuffle(ALL.filter(o => o.key !== w.key && (o.kana[0] === w.kana[0] || Math.abs(o.kana.length - w.kana.length) === 0) && card(o)));
  const cands = [...conf.slice(0, 2), ...similar.slice(0, Math.ceil(n / 3)), ...shuffle(pool), ...shuffle(ALL)];
  for (const c of cands) {
    if (out.length >= n) break;
    const k = keyFn(c); if (!c || c.key === w.key || used.has(k)) continue;
    used.add(k); out.push(c);
  }
  return out;
}

// ---------- плитки-слоги для сборки слова (кана + латиница) ----------
const KANA = (() => {
  const m = {}, h = "あいうえおかきくけこさしすせそたちつてとなにぬねのはひふへほまみむめもやゆよらりるれろわをんがぎぐげござじずぜぞだぢづでどばびぶべぼぱぴぷぺぽゔ";
  const r = "a i u e o ka ki ku ke ko sa shi su se so ta chi tsu te to na ni nu ne no ha hi fu he ho ma mi mu me mo ya yu yo ra ri ru re ro wa o n ga gi gu ge go za ji zu ze zo da ji zu de do ba bi bu be bo pa pi pu pe po vu".split(" ");
  [...h].forEach((c, i) => { m[c] = r[i]; m[String.fromCharCode(c.charCodeAt(0) + 0x60)] = r[i]; });
  return m;
})();
const SMALL_Y = { "ゃ": "a", "ゅ": "u", "ょ": "o", "ャ": "a", "ュ": "u", "ョ": "o" };
const SMALL_V = { "ぁ": "a", "ぃ": "i", "ぅ": "u", "ぇ": "e", "ぉ": "o", "ァ": "a", "ィ": "i", "ゥ": "u", "ェ": "e", "ォ": "o" };
const MACRON = { a: "ā", i: "ī", u: "ū", e: "ē", o: "ō" };
function kanaTiles(kana) {
  const t = [];
  let gem = "";                                        // っ — удвоение следующей согласной, кладём в ту же плитку
  for (const ch of kana) {
    if (ch === "っ" || ch === "ッ") { gem = ch; continue; }
    const last = t[t.length - 1];
    if (SMALL_Y[ch] && last) { const b = last.r; last.r = (/(sh|ch|j)i$/.test(b) ? b.slice(0, -1) : b.slice(0, -1) + "y") + SMALL_Y[ch]; last.k += ch; continue; }
    if (SMALL_V[ch] && last) { const b = last.r; last.r = (b === "u" ? "w" : b.replace(/[aiueo]$/, "")) + SMALL_V[ch]; last.k += ch; continue; }
    if (ch === "ー" && last) { last.k += ch; last.r = last.r.replace(/[aiueo]$/, v => MACRON[v]); continue; }
    if (!KANA[ch]) return null;                         // иероглифы и прочее — не собираем
    let r = KANA[ch];
    if (gem) r = (r.startsWith("ch") ? "t" : r[0]) + r;
    t.push({ k: gem + ch, r }); gem = "";
  }
  return t;
}
const plain = s => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z]/g, "").replace(/ou/g, "o").replace(/([aeiou])\1+/g, "$1");   // ō = o = ou = oo, ā = aa и т. п.
function buildTiles(w) {
  const t = kanaTiles(w.kana);
  if (!t || t.length < 2 || t.length > 8) return null;
  if (plain(t.map(x => x.r).join("")) !== plain(w.ro)) return null;   // напр. こんにちは: は читается «ва» — такое не собираем
  return t;
}
const canBuild = w => !!buildTiles(w);
const canCloze = w => !!(EX[w.key] && EX[w.key][1].includes(w.jp) && EX[w.key][1] !== w.jp + "。" && EX[w.key][1].replace(w.jp, "").replace(/[。！、\s]/g, "").length >= 2);

// ---------- виды упражнений ----------
// lvl: на каких уровнях слова даётся упражнение (0 — только что из урока, 1 — запоминаю, 2 — знаю, 3 — выучено)
const TYPES = {
  listen:    { n: "Слушать → перевод", ic: "🎧", lvl: [0, 1, 2], choice: true },
  ruJp:      { n: "Русский → японский", ic: "🇯🇵", lvl: [0, 1, 2], choice: true },
  read:      { n: "Читать → перевод", ic: "👁️", lvl: [0, 1, 2, 3], choice: true },
  listenJp:  { n: "Слушать → написание", ic: "✍️", lvl: [1, 2], choice: true },
  build:     { n: "Собрать из слогов", ic: "🧩", lvl: [1, 2] },
  cloze:     { n: "Вставить в предложение", ic: "💬", lvl: [1, 2, 3], choice: true },
  type:      { n: "Написать латиницей", ic: "⌨️", lvl: [2, 3] },
  dictation: { n: "Диктант: услышать и написать", ic: "📝", lvl: [2, 3] },
  recall:    { n: "Карточки: вспомнить вслух", ic: "🗣️", lvl: [2, 3] },
  hear:      { n: "На слух: вспомнить значение", ic: "👂", lvl: [3] },
};
const feasible = (type, w) => type === "build" ? canBuild(w) : type === "cloze" ? canCloze(w) : true;
function wordLevel(w) { const c = card(w), st = stage(w); if (!c) return 0; if (st <= 1) return c.reps < 2 ? 0 : 1; return st; }
const typeAcc = t => { const s = P.stats.types[t] || [0, 0]; return (s[0] + 1) / (s[1] + 2); };
let lastType = null;
// подбор упражнения: по уровню слова, только включённые; чаще — те виды, где больше ошибок; без повтора одного вида подряд
function pickType(w, mode) {
  if (mode && TYPES[mode]) return feasible(mode, w) ? mode : (mode === "dictation" ? "listen" : "ruJp");
  const lv = wordLevel(w);
  let c = Object.keys(TYPES).filter(t => TYPES[t].lvl.includes(lv) && S().types[t] !== false && feasible(t, w));
  if (!c.length) c = ["ruJp"];
  const wt = c.map(t => (0.6 + (1 - typeAcc(t)) * 1.5) * (t === lastType ? 0.3 : 1));
  let r = Math.random() * wt.reduce((a, b) => a + b, 0);
  for (let i = 0; i < c.length; i++) { r -= wt[i]; if (r <= 0) return (lastType = c[i]); }
  return (lastType = c[c.length - 1]);
}
function makeTask(type, w, pool, nOpts) {
  const n = (nOpts || S().optCount || 6) - 1;
  const task = { type, w, done: false, g: 0, picked: null };
  if (type === "listen" || type === "read") task.opts = shuffle([w, ...pickOthers(w, pool, n, c => IMG[c.key] || c.em)]);
  if (type === "ruJp" || type === "listenJp" || type === "cloze") task.opts = shuffle([w, ...pickOthers(w, pool, n, c => c.jp)]);
  if (type === "build") {
    const tiles = buildTiles(w), extra = [];
    const seen = new Set(tiles.map(x => x.k));
    for (const o of shuffle(pool).concat(shuffle(ALL))) {
      if (extra.length >= 3) break;
      const ot = buildTiles(o); if (!ot) continue;
      const x = pickRand(ot); if (!seen.has(x.k)) { seen.add(x.k); extra.push(x); }
    }
    task.target = tiles; task.tiles = shuffle([...tiles, ...extra]).map((x, i) => ({ ...x, id: i })); task.built = [];
  }
  if (type === "recall" || type === "hear") task.revealed = false;
  return task;
}
function makeMatch(words) {
  return { type: "match", words, done: false, left: shuffle(words), right: shuffle(words), selL: null, selR: null, solved: [], miss: {}, bad: null };
}

// ---------- состояние экранов ----------
let view = "home", V = {};
function go(v, data, fromHistory) {
  view = v; V = data || {}; micReset(); stopBlitz(); render(); window.scrollTo(0, 0);
  if (!fromHistory) history[v === "home" ? "replaceState" : "pushState"]({ v }, "");
}
// «назад» (смахивание на iPhone, кнопка Android): из упражнения — с вопросом, из остального — на шаг назад или домой
window.addEventListener("popstate", () => {
  if (!P) return;
  const busy = (view === "lesson" && V.phase !== "overview" && V.phase !== "done") || (view === "review" && V.task);
  if (busy && !confirm(view === "lesson" ? "Выйти из урока? Слова этого урока не сохранятся." : "Закончить занятие? Ответы уже сохранены.")) { history.pushState({ v: view }, ""); return; }
  if (["show", "trainPick", "login"].includes(view) && V.from) go(V.from, V.fromData, true);
  else go("home", {}, true);
});
// фоновые картины (свои, нарисованы локально в духе референсов); приглушены бумажной дымкой
const BGS = { ink_red: "Тушь и красный клён", pink_pagoda: "Розовая пагода", ink_pine: "Горы и сосна", bridge: "Мост и сакура" };
function applyBg() {
  const el = document.getElementById("bg"); if (!el) return;
  const keys = Object.keys(BGS), s = S();
  const name = s.bg === "off" ? null : s.bg === "daily" ? keys[Math.floor((Date.now() - 4 * 3600e3) / 864e5) % keys.length] : s.bg;
  el.style.backgroundImage = name ? `url(bg/${name}.webp)` : "none";
  document.documentElement.style.setProperty("--veil", name ? String(1 - s.bgLevel) : "1");
}
function applyLook() {
  applyBg();
  const s = S(), dark = s.theme === "dark" || (s.theme === "auto" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  document.body.classList.toggle("big", !!s.big);
  document.body.classList.toggle("nopics", !s.pictures);
  document.body.classList.toggle("noframe", !s.frame);
  const m = document.querySelector('meta[name="theme-color"]'); if (m) m.content = dark ? "#1C1B19" : "#F7F3EA";
}
function render() {
  if (!pid || !profiles.find(p => p.id === pid)) { view = "profiles"; }
  if (P) applyLook();
  const f = VIEWS[view] || VIEWS.home;
  $app.innerHTML = f() + (["home", "dict", "stats", "settings"].includes(view) ? navHTML() : "");
  if (view === "dict") paintDict();
}
function navHTML() {
  const b = (v, i, t) => `<button class="${view === v ? "on" : ""}" data-act="go" data-arg="${v}"><span class="i">${i}</span>${t}</button>`;
  return `<nav class="nav"><div class="in">${b("home", "🏠", "Главная")}${b("dict", "📖", "Шпаргалка")}${b("stats", "📈", "Прогресс")}${b("settings", "⚙️", "Настройки")}</div></nav>`;
}
const VIEWS = {};

// ----- где открыто приложение: память у каждого браузера своя -----
const UA = navigator.userAgent;
const IS_IOS = /iPhone|iPad|iPod/.test(UA);
const STANDALONE = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
const IN_APP = /FBAN|FBAV|Instagram|Line\/|Telegram|WhatsApp|VKClient|MicroMessenger|; wv\)/i.test(UA);
function whereNote() {
  if (STANDALONE) return "";
  if (IN_APP) return `<div class="note warn">⚠️ Приложение открыто внутри мессенджера — здесь прогресс может стираться при закрытии. Открой ссылку в ${IS_IOS ? "Safari (меню ⋯ → «Открыть в браузере»)" : "браузере"} и добавь на экран «Домой».</div>`;
  return `<div class="note">📲 Совет: ${IS_IOS ? "в Safari нажми «Поделиться» → «На экран Домой»" : "в меню браузера выбери «Добавить на главный экран»"} и открывай приложение с иконки. Прогресс хранится отдельно в каждом браузере и на иконке — лучше всегда заходить одним способом.</div>`;
}

// ----- профили -----
const AVATARS = ["🦊", "🐼", "🦉", "🐱", "🐰", "🦌", "🐢", "🐧"];
VIEWS.profiles = () => `
  ${P && me() ? `<div class="top"><button class="iconbtn" data-act="go" data-arg="home">‹</button></div>` : ""}
  <h1 class="center" style="margin-top:${P && me() ? 0 : 40}px">日本語</h1>
  <p class="center muted">Японский в дорогу. Кто будет учиться?</p>
  ${whereNote()}
  ${typeof cloudLoginHTML === "function" ? cloudLoginHTML() : ""}
  <div class="list profiles" style="margin-top:22px;${profiles.length ? "" : "display:none"}">
    ${profiles.map(p => `<button class="item" data-act="pickProfile" data-arg="${p.id}"><span class="avatar">${p.av}</span><span class="w"><b>${p.name}</b><div class="t">${profStat(p.id)}</div></span><span class="muted">›</span></button>`).join("")}
  </div>
  <div class="card" style="margin-top:14px">
    <div class="small muted" style="margin-bottom:8px">${profiles.length ? "Добавить ещё одного ученика" : "Создай свой профиль — у каждого своя память и прогресс"}</div>
    <div class="row"><input id="pname" class="search" placeholder="Имя" maxlength="20" style="flex:2"><button class="btn small" data-act="addProfile" style="flex:1">Создать</button></div>
  </div>
  <label class="btn ghost" style="margin-top:12px">📂 Восстановить прогресс из файла<input type="file" accept=".json,application/json" id="impNew" hidden></label>`;
function profStat(id) { const d = LS.get("jp:p:" + id, null); if (!d) return "новый профиль"; const n = Object.keys(d.cards).length; return n ? `слов в работе: ${n}` : "ещё не начинал(а)"; }

// ----- главная -----
VIEWS.home = () => {
  const d = daily(), due = dueList();
  const revLeft = Math.max(0, S().revPerDay - d.rev), dueN = Math.min(due.length, revLeft);
  const na = newAllowance(), next = pickNewWords(1)[0];
  const known = ALL.filter(w => stage(w) >= 2).length, started = Object.keys(P.cards).length, hard = ALL.filter(isHard).length;
  const soon = nextLearnSoon(), st = streak();
  let msg = "";
  if (!dueN && soon !== Infinity) { const m = Math.ceil((soon - now()) / 60000); msg = m < 60 ? `Следующее повторение через ${m} мин` : m < 1440 ? `Следующее повторение через ${Math.round(m / 60)} ч` : `Следующее повторение через ${Math.round(m / 1440)} дн.`; }
  const canStart = dueN || (na.n && next);
  return `
  <div class="top"><button class="avatar" data-act="go" data-arg="profiles">${me().av}</button><div class="grow"><b>${me().name}</b><div class="small muted">${started ? `в работе ${started} из ${ALL.length} слов` : "начнём?"}</div></div>${st ? `<div class="streak">🔥 ${st}</div>` : ""}</div>
  <div class="hero"><div class="sakura">🌸</div>
    <div class="prompt">На сегодня</div>
    <div class="stats">
      <div class="stat"><b>${dueN}</b><span>повторить</span></div>
      <div class="stat"><b>${na.n}</b><span>новых можно</span></div>
      <div class="stat"><b>${known}</b><span>знаю</span></div>
    </div>
    <div class="stack">
      ${canStart ? `<button class="btn red" data-act="smart">▶ Начать занятие</button><div class="small muted center">${dueN ? `сначала ${dueN} повторений` : ""}${dueN && na.n && next ? ", потом " : ""}${na.n && next ? `новые слова` : ""}</div>` : ""}
      ${next && na.n ? `<button class="btn ghost" data-act="startLesson">Только новые слова</button>` : ""}
      ${na.why ? `<div class="note">💡 ${na.why}</div>` : ""}
      ${started ? `<button class="btn ghost" data-act="trainPick" data-arg="all">Тренировка: выбрать упражнение</button>` : ""}
      ${hard ? `<button class="btn ghost" data-act="trainPick" data-arg="hard">Трудные слова · ${hard}</button>` : ""}
      ${msg ? `<div class="center small muted">${msg}</div>` : ""}
      ${!next ? `<div class="center muted">Все слова начаты — молодец!</div>` : ""}
    </div>
  </div>
  ${!STANDALONE && !LS.get("jp:hideWhere", false) ? whereNote().replace("</div>", ` <button class="rohint" data-act="hideWhere">скрыть</button></div>`) : ""}
  <h2>Темы</h2>
  <div class="topics">${TOPICS.map(t => { const c = topicCounts(t), n = t.items.length;
    return `<button class="topic ${S().hidden[t.id] ? "hid" : ""}" data-act="openTopic" data-arg="${t.id}"><span class="ic">${t.icon}${S().starred[t.id] ? `<span class="star">⭐</span>` : ""}</span><span class="nm">${t.name}</span><span class="cnt">${S().hidden[t.id] ? "скрыта" : `${c[2] + c[3]} из ${n} знаю`}</span>
      <span class="bar"><i class="s3" style="width:${c[3] / n * 100}%"></i><i class="s2" style="width:${c[2] / n * 100}%"></i><i class="s1" style="width:${c[1] / n * 100}%"></i></span></button>`; }).join("")}</div>
  ${legend()}`;
};
const legend = () => `<div class="legend"><span><i class="dot s1"></i>запоминаю</span><span><i class="dot s2"></i>знаю</span><span><i class="dot s3"></i>выучено</span></div>`;

// ----- тема -----
VIEWS.topic = () => {
  const t = TOPIC[V.id], fresh = t.items.filter(w => !card(w)).length, seen = t.items.length - fresh;
  return `
  <div class="top"><button class="iconbtn" data-act="go" data-arg="home">‹</button><div class="grow"><b>${t.icon} ${t.name}</b></div></div>
  <div class="chips"><button class="chip ${S().starred[t.id] ? "on" : ""}" data-act="star" data-arg="${t.id}">⭐ Приоритет</button><button class="chip ${S().hidden[t.id] ? "on" : ""}" data-act="hide" data-arg="${t.id}">🙈 Не учить новые</button></div>
  <div class="row" style="margin:10px 0 14px">
    ${fresh ? `<button class="btn red" data-act="startLesson" data-arg="${t.id}">Учить новые · ${fresh}</button>` : ""}
    ${seen ? `<button class="btn ghost" data-act="trainPick" data-arg="${t.id}">Тренировка</button>` : ""}
  </div>
  <div class="list">${t.items.map(w => wordRow(w)).join("")}</div>${legend()}`;
};
function wordRow(w) {
  return `<div class="item"><span class="em">${thumb(w)}</span><button class="w" data-act="show" data-arg="${w.key}" style="text-align:left"><div class="j">${w.jp}${isHard(w) ? ` <span class="hardtag">трудное</span>` : ""}</div>${roList() ? `<div class="r">${w.ro}</div>` : ""}<div class="t">${w.ru}</div></button><i class="dot s${stage(w)}"></i><button class="speak" data-act="say" data-arg="${w.key}">${BELL}</button></div>`;
}

// ----- урок: обзор → знакомство → проверка в несколько кругов -----
function startLesson(tid, force, then) {
  const na = newAllowance();
  if (!na.n && !force) { go("limit", { tid, why: na.why }); return; }
  const words = pickNewWords(force ? S().lessonSize : Math.min(S().lessonSize, na.n), tid);
  if (!words.length) { toast(tid ? "В этой теме все слова уже начаты" : "Новых слов не осталось"); go("home"); return; }
  const tids = [...new Set(words.map(w => w.topic))];
  go("lesson", { tid: tids.length === 1 ? tids[0] : null, words, phase: "overview", i: 0, sub: 0, res: {}, then });
}
VIEWS.limit = () => `
  <div class="top"><button class="iconbtn" data-act="go" data-arg="home">‹</button></div>
  <div class="stagecard"><div class="done">🌙</div><h2>Новых слов на сегодня хватит</h2>
  <p class="hint">${V.why || `Лимит — ${S().newPerDay} в день, его можно поменять в настройках.`} Лучше сейчас повторить уже начатое.</p></div>
  <div class="stack bottom"><button class="btn" data-act="go" data-arg="home">На главную</button><button class="btn ghost" data-act="forceLesson" data-arg="${V.tid || ""}">Всё равно учить</button></div>`;
const lessonTitle = L => L.tid ? `${TOPIC[L.tid].icon} ${TOPIC[L.tid].name}` : "🎲 Смешанный урок";
VIEWS.lesson = () => {
  const L = V;
  if (L.phase === "overview") return `
    <div class="top"><button class="iconbtn" data-act="go" data-arg="home">✕</button><div class="grow"><b>${lessonTitle(L)}</b><div class="small muted">${L.words.length} новых слов — сначала просто посмотри и послушай</div></div></div>
    <div class="list" style="margin-top:10px">${L.words.map(w => `<div class="item"><span class="em">${thumb(w)}</span><div class="w"><div class="j">${w.jp}</div>${roList() ? `<div class="r">${w.ro}</div>` : ""}<div class="t">${w.ru}</div></div><button class="speak" data-act="say" data-arg="${w.key}">${BELL}</button></div>`).join("")}</div>
    <div class="bottom"><button class="btn red" data-act="lessonIntro">Начать</button></div>`;
  const total = L.words.length * (1 + (L.tasks ? L.tasks.length / L.words.length : S().lessonRounds));
  if (L.phase === "intro") {
    const w = L.words[L.i];
    const head = exHead((L.i + (L.sub ? 0.5 : 0)) / total);
    if (!L.sub) return head + `
      <div class="ex"><div class="stagecard"><div class="prompt">Слово ${L.i + 1} из ${L.words.length} · послушай</div>
        <div class="pic">${pic(w)}</div><button class="speak" style="width:64px;height:64px;font-size:26px;margin-top:10px" data-act="say" data-arg="${w.key}">${BELL}</button></div>
        <div class="bottom"><button class="btn" data-act="introReveal">Показать слово</button></div></div>`;
    return head + `
      <div class="ex"><div class="stagecard"><div class="pic small">${pic(w)}</div>
        <div class="bigjp">${w.jp}</div>${ro(w)}<div class="ru">${w.ru}</div>
        <button class="speak" data-act="say" data-arg="${w.key}">${BELL}</button>
        ${extraHTML(w)}${micHTML()}</div>
        <div class="bottom"><button class="btn red" data-act="introNext">${L.i + 1 < L.words.length ? "Дальше" : "К проверке"}</button></div></div>`;
  }
  if (L.phase === "check") return exHead((L.words.length + L.i) / total) + taskHTML(L.tasks[L.i]);
  if (L.phase === "done") {
    const ok = L.words.filter(w => { const r = L.res[w.key]; return r && r.ok === r.n; }).length;
    return `
    <div class="stagecard" style="min-height:70dvh"><div class="done">🎉</div><h2>Урок пройден</h2>
    <p class="hint">${L.words.length} слов добавлено в повторения, без ошибок — ${ok}. Первое повторение — уже через несколько минут, потом всё реже.</p></div>
    <div class="stack bottom"><button class="btn red" data-act="startReview">Закрепить сейчас</button>${newAllowance().n && pickNewWords(1)[0] ? `<button class="btn ghost" data-act="startLesson">Ещё урок</button>` : ""}<button class="btn ghost" data-act="go" data-arg="home">На главную</button></div>`;
  }
};
function exHead(p, extra) { return `<div class="top"><button class="iconbtn" data-act="quit">✕</button><div class="progress"><i style="width:${Math.min(100, p * 100)}%"></i></div>${extra || ""}</div>`; }

// ---------- факт и пример (по кнопкам, чтобы не перегружать карточку) ----------
function extraHTML(w) {
  const e = EX[w.key]; if (!e) return "";
  const k = V.open && V.open.key === w.key ? V.open.kind : null;
  const b = (kind, t) => `<button class="assocbtn ${k === kind ? "on" : ""}" data-act="extra" data-arg="${w.key}|${kind}">${t}</button>`;
  let body = "";
  if (k === "fact") body = `<div class="assoc">✨ ${e[0]}</div>`;
  if (k === "ex") body = `<div class="exbox"><div class="exjp jp">${e[1]}</div><div class="romaji">${e[2]}</div><div class="exru">${e[3]}</div><button class="speak" data-act="sayEx" data-arg="${w.key}">${BELL}</button></div>`;
  return `<div class="extras"><div class="row2">${b("fact", "✨ Факт")}${b("ex", "💬 Пример")}</div>${body}</div>`;
}

// ---------- экран задания ----------
function taskHTML(t) {
  if (!t.t0) t.t0 = now();
  if (t.type === "match") return matchHTML(t);
  const w = t.w;
  const big = () => `<button class="speak" style="width:84px;height:84px;font-size:34px" data-act="say" data-arg="${w.key}">${BELL}</button>`;
  const answerBlock = () => `<div class="bigjp">${w.jp}</div>${ro(w)}<div class="ru">${w.ru}</div><button class="speak" data-act="say" data-arg="${w.key}" aria-label="Послушать">${BELL}</button>${extraHTML(w)}`;
  const next = `<div class="bottom"><button class="btn ${t.g >= 3 ? "teal" : ""}" data-act="taskNext">Дальше</button></div>`;
  const verdict = () => t.g >= 4 ? `<div class="verdict ok">Верно и быстро ⚡</div>` : t.g === 3 ? `<div class="verdict ok">Верно!</div>`
    : t.g === 2 ? `<div class="verdict mid">${t.slow ? "Верно, но долго — повторим пораньше" : "Засчитано"}</div>` : `<div class="verdict bad">Правильный ответ:</div>`;

  if (TYPES[t.type] && TYPES[t.type].choice) {
    const cls = o => !t.done ? "" : o.key === w.key ? "ok" : o.key === t.picked ? "bad" : "";
    let top;
    if (t.type === "listen") top = `<div class="prompt">Что это значит?</div>${big()}`;
    if (t.type === "listenJp") top = `<div class="prompt">Как это пишется?</div>${big()}`;
    if (t.type === "read") top = `<div class="prompt">Прочитай и выбери перевод</div><div class="bigjp">${w.jp}</div>${ro(w)}<button class="speak" style="margin-top:6px" data-act="say" data-arg="${w.key}" aria-label="Послушать">${BELL}</button>`;
    if (t.type === "ruJp") top = `<div class="prompt">Как это по-японски?</div><div class="pic small">${pic(w)}</div><div class="ru">${w.ru}</div>`;
    if (t.type === "cloze") { const e = EX[w.key]; top = `<div class="prompt">Какое слово пропущено?</div><div class="exjp jp cloze">${e[1].replace(w.jp, `<span class="gap">＿＿</span>`)}</div><div class="exru">${e[3]}</div><button class="speak" style="margin-top:6px" data-act="sayEx" data-arg="${w.key}" aria-label="Послушать предложение">${BELL}</button>`; }
    const showR = showRo(w);
    if (t.done && !t.auto) {
      // разбор ответа: ошибка — крупно красным, верный — крупно зелёным, остальные — мелко и бледно; ждём «Дальше»
      const wrong = t.picked && t.picked !== w.key ? BY[t.picked] : null;
      const bigCard = (o, cls, label) => `<div class="ans ${cls}"><div class="anslabel">${label}</div>
        <div class="ansrow"><span class="ansimg">${thumb(o)}</span><div class="answ"><div class="ansjp">${o.jp}</div><div class="romaji">${o.ro}</div><div class="ansru">${o.ru}</div></div>
        <button class="speak" data-act="say" data-arg="${o.key}">${BELL}</button></div></div>`;
      const rest = t.opts.filter(o => o.key !== w.key && o.key !== t.picked);
      return `<div class="ex"><div class="stagecard review">${verdict().replace("Правильный ответ:", "Ошибка")}${top.replace(/<div class="prompt">[^<]*<\/div>/, "")}</div>
        <div class="answers">${wrong ? bigCard(wrong, "bad", "Ты выбрал(а)") : ""}${bigCard(w, "ok", wrong ? "Верно" : "Верно!")}</div>
        <div class="extras-wrap">${extraHTML(w)}</div>
        <div class="opts dim">${rest.map(o => `<div class="opt mini">${jpOptSmall(o, t)}</div>`).join("")}</div>
        ${next}</div>`;
    }
    if (t.done) top = `${verdict()}<div class="pic small">${pic(w)}</div>${answerBlock()}`;
    const jpOpt = t.type === "ruJp" || t.type === "listenJp" || t.type === "cloze";
    const opts = t.opts.map(o => jpOpt
      ? `<button class="opt ${cls(o)}" data-act="pick" data-arg="${o.key}"><span class="j">${o.jp}</span>${showR ? `<span class="r">${o.ro}</span>` : ""}</button>`
      : `<button class="opt ${cls(o)}" data-act="pick" data-arg="${o.key}"><span class="e">${thumb(o)}</span><span class="small">${o.ru}</span></button>`).join("");
    return `<div class="ex"><div class="stagecard">${top}</div>${t.done ? "" : `<div class="opts n${t.opts.length}">${opts}</div>`}${t.done && !t.auto ? next : ""}</div>`;
  }

  if (t.type === "build") {
    const showR = showRo(w);
    const tile = (x, act, cls) => `<button class="tile ${cls || ""}" data-act="${act}" data-arg="${x.id}"><span class="jp">${x.k}</span>${showR ? `<span class="r">${x.r}</span>` : ""}</button>`;
    if (t.done) return `<div class="ex"><div class="stagecard">${verdict()}<div class="pic small">${pic(w)}</div>${answerBlock()}
      ${t.g < 2 ? `<div class="small muted">Ты собрал(а): ${t.built.map(x => x.k).join("")}</div>` : ""}</div>${next}</div>`;
    const used = new Set(t.built.map(x => x.id));
    return `<div class="ex"><div class="stagecard"><div class="prompt">Собери слово из слогов</div><div class="pic small">${pic(w)}</div><div class="ru">${w.ru}</div>
      <div class="built">${t.built.length ? t.built.map(x => tile(x, "unbuild", "in")).join("") : `<span class="small muted">нажимай на слоги по порядку</span>`}</div></div>
      <div class="tiles">${t.tiles.map(x => used.has(x.id) ? `<span class="tile ghost"></span>` : tile(x, "tile")).join("")}</div>
      <div class="bottom row"><button class="btn ghost" data-act="say" data-arg="${w.key}">${BELL} Подсказка</button><button class="btn" data-act="buildCheck">Проверить</button></div></div>`;
  }

  if (t.type === "type" || t.type === "dictation") {
    if (t.done) return `<div class="ex"><div class="stagecard">${verdict()}<div class="pic small">${pic(w)}</div><div class="bigjp">${w.jp}</div><div class="romaji">${w.ro}</div><div class="ru">${w.ru}</div><button class="speak" data-act="say" data-arg="${w.key}" aria-label="Послушать">${BELL}</button>${extraHTML(w)}
      ${t.g < 2 ? `<div class="small muted">Ты написал(а): ${t.input || "—"}</div>` : ""}</div>
      <div class="bottom stack">${t.g === 1 && t.input ? `<button class="btn ghost" data-act="typoOk">Я опечатался — засчитать</button>` : ""}<button class="btn ${t.g >= 3 ? "teal" : ""}" data-act="taskNext">Дальше</button></div></div>`;
    const q = t.type === "type" ? `<div class="prompt">Напиши по-японски латиницей</div><div class="pic small">${pic(w)}</div><div class="ru">${w.ru}</div>`
      : `<div class="prompt">Диктант: напиши, что слышишь</div>${big()}`;
    return `<div class="ex"><div class="stagecard">${q}
      <input id="typein" class="search center" enterkeyhint="done" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="латиницей, например: mizu" style="margin-top:10px"></div>
      <div class="bottom row"><button class="btn ghost" data-act="typeGiveUp">Не помню</button><button class="btn" data-act="typeCheck">Проверить</button></div></div>`;
  }

  // карточки: recall — по-русски вспомнить японское; hear — по звуку вспомнить значение
  const q = t.type === "recall"
    ? `<div class="prompt">Скажи по-японски</div><div class="pic">${pic(w)}</div><div class="ru">${w.ru}</div>`
    : `<div class="prompt">Что это значит?</div>${big()}`;
  if (!t.revealed) return `<div class="ex"><div class="stagecard">${q}${t.type === "recall" ? micHTML() : ""}</div>
    <div class="bottom"><button class="btn" data-act="reveal">Показать ответ</button></div></div>`;
  return `<div class="ex"><div class="stagecard"><div class="pic small">${pic(w)}</div><div class="bigjp">${w.jp}</div><div class="romaji">${w.ro}</div><div class="ru">${w.ru}</div>
      <button class="speak" data-act="say" data-arg="${w.key}">${BELL}</button>${extraHTML(w)}${t.type === "recall" && MIC.url ? `<div class="mic"><button data-act="micPlay">▶︎ Я</button></div>` : ""}</div>
    <div class="bottom"><div class="small muted center" style="margin-bottom:8px">Как вспомнилось?</div>
    <div class="grades g4"><button class="g1" data-act="grade" data-arg="1">Не вспомнил</button><button class="g2" data-act="grade" data-arg="2">С трудом</button><button class="g3" data-act="grade" data-arg="3">Хорошо</button><button class="g4b" data-act="grade" data-arg="4">Легко</button></div></div></div>`;
}
function jpOptSmall(o, t) {
  return ["ruJp", "listenJp", "cloze"].includes(t.type) ? `<span class="j">${o.jp}</span><span class="small">${o.ru}</span>` : `<span class="small">${o.ru}</span><span class="j">${o.jp}</span>`;
}
function matchHTML(t) {
  const cell = (w, side) => {
    const solved = t.solved.includes(w.key), sel = side === "L" ? t.selL === w.key : t.selR === w.key;
    const bad = t.bad && (side === "L" ? t.bad.l === w.key : t.bad.r === w.key);
    const inner = side === "L" ? `<span class="j">${w.jp}</span>${showRo(w) ? `<span class="r">${w.ro}</span>` : ""}` : `<span class="small">${w.ru}</span>`;
    return `<button class="opt m ${solved ? "ok gone" : ""} ${sel ? "sel" : ""} ${bad ? "bad" : ""}" data-act="m${side}" data-arg="${w.key}" ${solved ? "disabled" : ""}>${inner}</button>`;
  };
  return `<div class="ex"><div class="stagecard" style="flex:0;padding-bottom:0"><div class="prompt">Соедини пары</div></div>
    <div class="match"><div>${t.left.map(w => cell(w, "L")).join("")}</div><div>${t.right.map(w => cell(w, "R")).join("")}</div></div>
    ${t.done ? `<div class="bottom"><div class="verdict ok center" style="margin-bottom:8px">${Object.keys(t.miss).length ? `Готово, ошибок: ${Object.values(t.miss).reduce((a, b) => a + b, 0)}` : "Все пары без ошибок!"}</div><button class="btn teal" data-act="taskNext">Дальше</button></div>` : ""}</div>`;
}
const curTask = () => view === "lesson" ? (V.tasks && V.tasks[V.i]) : V.task;

// оценка ответа с учётом скорости: быстро и верно по знакомому слову — «легко», долго — «с трудом»
function speedGrade(t, ok) {
  if (!ok) return 1;
  if (!S().speedGrade || V.practice) return 3;
  const ms = now() - (t.t0 || now()), typing = t.type === "type" || t.type === "dictation" || t.type === "build";
  const c = card(t.w);
  if (!typing && ms < 1800 && c && c.state === "review") return 4;
  if (ms > (typing ? 25000 : 9000)) { t.slow = true; return 2; }
  return 3;
}
// статистика: точность по видам, дни, путаница слов
function record(t, g, picked) {
  const st = P.stats, d = st.days[dayKey()] = st.days[dayKey()] || { n: 0, ok: 0, nw: 0 };
  d.n++; if (g >= 3) d.ok++;
  const ty = st.types[t.type] = st.types[t.type] || [0, 0]; ty[1]++; if (g >= 3) ty[0]++;
  if (picked && picked !== t.w.key && BY[picked]) {
    const a = st.conf[t.w.key] = st.conf[t.w.key] || {}; a[picked] = (a[picked] || 0) + 1;
    const b = st.conf[picked] = st.conf[picked] || {}; b[t.w.key] = (b[t.w.key] || 0) + 1;
  }
}
function settle(t, g, picked) {
  t.done = true; t.g = g; V.open = null;
  record(t, g, picked); sfx(g >= 2); save();
  if (V.blitz) { V.blitz.score += g >= 2 ? 1 : 0; t.auto = true; render(); setTimeout(() => { if (V.blitz && V.task === t) blitzNext(); }, g >= 2 ? 350 : 1100); return; }
  render(); say(t.w);
}

// ----- повторение и тренировка -----
// scope: id темы | all | hard | ahead (повторить заранее — с учётом в расписании)
function scopeWords(scope) {
  if (scope === "hard") return ALL.filter(isHard);
  if (scope === "ahead") { const n = now(); return ALL.filter(w => { const c = card(w); return c && c.due > n && c.due < n + 864e5; }).sort((a, b) => SRS.recall(card(a), n) - SRS.recall(card(b), n)); }
  return (scope === "all" ? ALL : TOPIC[scope].items).filter(w => card(w));
}
const scopeName = s => s === "all" ? "все начатые слова" : s === "hard" ? "трудные слова" : s === "ahead" ? "то, что скоро пора повторять" : `${TOPIC[s].icon} ${TOPIC[s].name}`;
function startReview(practice, mode, then) {
  let q;
  if (practice === "ahead") {
    q = scopeWords("ahead").slice(0, S().sessionSize || 999).map(w => w.key); practice = null;
  } else if (practice) {
    const pool = scopeWords(practice);
    // слабые слова — чаще: сортировка по вероятности вспомнить, плюс немного случайности
    const n = now();
    q = pool.map(w => ({ w, r: SRS.recall(card(w), n) - (isHard(w) ? 0.3 : 0) + Math.random() * 0.25 })).sort((a, b) => a.r - b.r).slice(0, S().practiceSize).map(x => x.w.key);
    q = shuffle(q);
  } else {
    const left = Math.max(0, S().revPerDay - daily().rev);
    q = dueList().slice(0, Math.min(left, S().sessionSize || 9999)).map(w => w.key);
  }
  if (!q.length) { toast(practice ? "Пока нет подходящих слов" : "Сейчас повторять нечего"); if (then) then(); else go("home"); return; }
  if (mode === "blitz") { startBlitz(practice); return; }
  go("review", { q, i: 0, practice: practice || null, mode: mode || "mix", ok: 0, total: 0, task: null, then });
  nextTask();
}
function nextTask() {
  const R = V;
  if (R.i >= R.q.length) { R.task = null; render(); return; }
  if (R.mode === "match") {
    const words = R.q.slice(R.i, R.i + 5).map(k => BY[k]);
    if (words.length < 3) words.push(...pickOthers(words[0], scopeWords(R.practice || "all"), 3 - words.length, c => c.ru));
    R.task = makeMatch(words.slice(0, 5));
  } else {
    const w = BY[R.q[R.i]];
    R.task = makeTask(pickType(w, R.mode), w, TOPIC[w.topic].items);
  }
  V.open = null; V.reveal = null; micReset();
  render();
  if (R.task.type === "listen" || R.task.type === "hear" || R.task.type === "listenJp" || R.task.type === "dictation") say(R.task.w);
  focusType();
}
function focusType() { const el = document.getElementById("typein"); if (el) setTimeout(() => el.focus(), 50); }
VIEWS.trainPick = () => {
  const scope = V.scope, n = scopeWords(scope).length;
  const it = (mode, ic, t, sub) => `<button class="item" data-act="train" data-arg="${scope}|${mode}"><span class="em">${ic}</span><span class="w"><b>${t}</b>${sub ? `<div class="t">${sub}</div>` : ""}</span></button>`;
  return `<div class="top"><button class="iconbtn" data-act="back">‹</button><div class="grow"><b>Тренировка</b><div class="small muted">${scopeName(scope)} · ${n} слов · на расписание не влияет</div></div></div>
  <div class="list" style="margin-top:12px">
    ${it("mix", "🎲", "Смешанная", "упражнения подбираются по уровню слова и твоим ошибкам")}
    ${it("match", "🔗", "Пары", "соедини японские слова с переводом")}
    ${it("blitz", "⚡", `Блиц ${S().blitzSec} секунд`, `сколько успеешь? рекорд: ${P.stats.blitzBest || 0}`)}
    ${Object.entries(TYPES).map(([k, t]) => it(k, t.ic, t.n)).join("")}
  </div>
  ${scope === "all" ? `<div class="list" style="margin-top:12px">${`<button class="item" data-act="aheadReview"><span class="em">⏩</span><span class="w"><b>Повторить заранее</b><div class="t">то, что пора повторять в ближайшие сутки (${scopeWords("ahead").length}) — засчитается в расписание</div></span></button>`}</div>` : ""}`;
};
VIEWS.review = () => {
  const R = V;
  if (!R.task) {
    const na = newAllowance(), canNew = !R.practice && na.n && pickNewWords(1)[0];
    return `
    <div class="stagecard" style="min-height:70dvh"><div class="done">${R.practice ? "💪" : "✨"}</div><h2>${R.practice ? "Тренировка окончена" : "Повторение окончено"}</h2>
    <p class="hint">Ответов: ${R.total}, верно — ${R.ok}${R.total ? ` (${Math.round(R.ok / R.total * 100)}%)` : ""}.</p></div>
    <div class="stack bottom">${R.then ? `<button class="btn red" data-act="thenGo">Дальше: новые слова</button>` : canNew ? `<button class="btn red" data-act="startLesson">Учить новые слова</button>` : ""}
      ${R.practice ? `<button class="btn ${R.then || canNew ? "ghost" : "red"}" data-act="trainPick" data-arg="${R.practice}">Ещё тренировка</button>` : ""}<button class="btn ghost" data-act="go" data-arg="home">На главную</button></div>`;
  }
  return exHead(R.i / R.q.length) + taskHTML(R.task);
};
// записать результат по слову в расписание (не в тренировке)
function schedule(w, g) {
  const c = SRS.review(card(w), g, now(), opt());
  c.hist = [...(c.hist || []), g >= 3 ? 1 : 0].slice(-8);
  const wasLeech = card(w) && card(w).leech;
  if (c.lapses >= 4 && !wasLeech) { c.leech = true; toast(`«${w.ru}» — трудное слово, добавлено в «Трудные»`); }
  P.cards[w.key] = c;
}
function answer(g) {
  const R = V, t = R.task;
  if (t.type === "match") {
    t.words.forEach(w => { const m = t.miss[w.key] || 0; R.total++; if (!m) R.ok++; if (!R.practice && card(w)) { schedule(w, m ? 2 : 3); daily().rev++; } });
    save(); R.i += t.words.length; nextTask(); return;
  }
  const w = t.w;
  R.total++; if (g >= 3) R.ok++;
  if (!R.practice) {
    schedule(w, g); daily().rev++; save();
    if (P.cards[w.key].due - now() < 20 * 60000) R.q.splice(Math.min(R.q.length, R.i + 4), 0, w.key);
  } else if (g === 1) R.q.splice(Math.min(R.q.length, R.i + 4), 0, w.key);
  R.i++; nextTask();
}
// закончить текущее задание (урок или повторение)
function finishTask() {
  const t = curTask(); if (!t) return;
  if (view === "lesson") {
    const res = (w, ok) => { const r = V.res[w.key] = V.res[w.key] || { ok: 0, n: 0 }; r.n++; if (ok) r.ok++; };
    if (t.type === "match") t.words.forEach(w => res(w, !t.miss[w.key])); else res(t.w, t.g >= 2);
    V.open = null; V.reveal = null;
    if (V.i + 1 < V.tasks.length) {
      V.i++; render(); const nt = V.tasks[V.i];
      if (["listen", "listenJp", "dictation"].includes(nt.type)) autoSay(nt.w); focusType(); return;
    }
    const n = now();
    V.words.forEach(w => { const r = V.res[w.key] || { ok: 0, n: 1 }; const g = r.ok === r.n ? 3 : r.ok ? 2 : 1; const c = SRS.review(null, g, n, opt()); c.hist = [g >= 3 ? 1 : 0]; P.cards[w.key] = c; });
    daily().new += V.words.length; const d = P.stats.days[dayKey()] = P.stats.days[dayKey()] || { n: 0, ok: 0, nw: 0 }; d.nw += V.words.length;
    save(); V.phase = "done"; render();
  } else answer(t.g);
}

// ----- блиц: на время, автопереход -----
let blitzTimer = null;
function stopBlitz() { if (blitzTimer) { clearInterval(blitzTimer); blitzTimer = null; } }
function startBlitz(scope) {
  const pool = scopeWords(scope || "all");
  if (pool.length < 4) { toast("Для блица нужно хотя бы 4 начатых слова"); return; }
  go("review", { practice: scope || "all", mode: "blitz", q: [], i: 0, ok: 0, total: 0, blitz: { end: now() + S().blitzSec * 1000, score: 0, pool }, task: null });
  blitzNext();
  blitzTimer = setInterval(() => {
    const el = document.getElementById("btime"), left = Math.max(0, Math.ceil((V.blitz.end - now()) / 1000));
    if (el) el.textContent = left;
    if (left <= 0) { stopBlitz(); V.blitzDone = true; const b = P.stats.blitzBest || 0; V.record = V.blitz.score > b; if (V.record) P.stats.blitzBest = V.blitz.score; save(); render(); }
  }, 250);
}
function blitzNext() {
  if (!V.blitz || V.blitzDone) return;
  const w = pickRand(V.blitz.pool), type = pickRand(["listen", "ruJp", "read"]);
  V.task = makeTask(type, w, V.blitz.pool, 4); V.total++;
  render(); if (type === "listen") say(w);
}
const _review = VIEWS.review;
VIEWS.review = () => {
  if (!V.blitz) return _review();
  if (V.blitzDone) return `<div class="stagecard" style="min-height:70dvh"><div class="done">⚡</div><h2>${V.blitz.score} ${V.record ? "— новый рекорд!" : ""}</h2>
    <p class="hint">Верных ответов за ${S().blitzSec} секунд. Рекорд: ${P.stats.blitzBest || 0}.</p></div>
    <div class="stack bottom"><button class="btn red" data-act="train" data-arg="${V.practice}|blitz">Ещё раз</button><button class="btn ghost" data-act="go" data-arg="home">На главную</button></div>`;
  return exHead((V.blitz.end - now()) / (S().blitzSec * 1000), `<div class="btime"><span id="btime">${Math.ceil((V.blitz.end - now()) / 1000)}</span> с · ${V.blitz.score}</div>`) + (V.task ? taskHTML(V.task) : "");
};

// ----- шпаргалка -----
const norm = s => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/ё/g, "е");
VIEWS.dict = () => `
  <h1>Шпаргалка</h1><p class="muted small" style="margin-top:0">Найди слово и покажи японцу крупно</p>
  <input id="q" class="search" placeholder="Поиск: вода, mizu, 水" value="${V.q || ""}" autocomplete="off">
  <div id="res" style="margin-top:12px"></div>`;
function paintDict() {
  const q = norm(V.q || "").trim(), res = document.getElementById("res");
  if (!q) { res.innerHTML = TOPICS.map(t => `<h2>${t.icon} ${t.name}</h2><div class="list">${t.items.map(wordRow).join("")}</div>`).join(""); return; }
  const found = ALL.filter(w => norm(w.ru).includes(q) || norm(w.ro).includes(q) || w.jp.includes(V.q.trim()) || w.kana.includes(V.q.trim()));
  res.innerHTML = found.length ? `<div class="list">${found.map(wordRow).join("")}</div>` : `<p class="center muted">Ничего не нашлось</p>`;
}
VIEWS.show = () => { const w = BY[V.key], c = card(w); return `
  <div class="show"><button class="iconbtn" style="position:absolute;top:calc(10px + var(--safe-t));left:10px" data-act="back">✕</button>
    <div class="pic small">${pic(w)}</div>
    <div class="huge" style="font-size:${Math.min(120, Math.floor(320 / [...w.jp].length))}px">${w.jp}</div>${w.kana !== w.jp ? `<div class="jp" style="font-size:22px;color:var(--ink2)">${w.kana}</div>` : ""}<div class="romaji">${w.ro}</div><div class="ru">${w.ru}</div>
    <button class="speak" style="width:64px;height:64px;font-size:26px" data-act="say" data-arg="${w.key}">${BELL}</button>${extraHTML(w)}
    <div class="small muted">${SRS.STAGES[stage(w)]}${c ? ` · повторений ${c.reps}, забывал(а) ${c.lapses}` : ""}</div></div>`; };

// ----- прогресс -----
VIEWS.stats = () => {
  const n = now(), st = streak(), counts = [0, 0, 0, 0]; ALL.forEach(w => counts[stage(w)]++);
  const days = [...Array(14)].map((_, i) => { const k = dayKey(n - (13 - i) * 864e5); return P.stats.days[k] || { n: 0, ok: 0, nw: 0 }; });
  const maxN = Math.max(10, ...days.map(d => d.n));
  const fc = [...Array(7)].map((_, i) => ALL.filter(w => { const c = card(w); if (!c) return false; const dd = Math.floor((c.due - n) / 864e5); return i === 0 ? dd <= 0 : dd === i; }).length);
  const maxF = Math.max(5, ...fc);
  const hard = ALL.filter(isHard).sort((a, b) => card(b).lapses - card(a).lapses).slice(0, 10);
  const total = Object.values(P.stats.days).reduce((a, d) => a + d.n, 0), okAll = Object.values(P.stats.days).reduce((a, d) => a + d.ok, 0);
  const wd = ["вс", "пн", "вт", "ср", "чт", "пт", "сб"];
  return `<h1>Прогресс</h1>
  <div class="stats"><div class="stat"><b>🔥 ${st}</b><span>дней подряд</span></div><div class="stat"><b>${counts[2] + counts[3]}</b><span>слов знаю</span></div><div class="stat"><b>${total ? Math.round(okAll / total * 100) : 0}%</b><span>точность</span></div></div>
  <h2>Слова</h2>
  <div class="card"><div class="bar big"><i class="s3" style="width:${counts[3] / ALL.length * 100}%"></i><i class="s2" style="width:${counts[2] / ALL.length * 100}%"></i><i class="s1" style="width:${counts[1] / ALL.length * 100}%"></i></div>
    <div class="legend"><span><i class="dot s3"></i>выучено ${counts[3]}</span><span><i class="dot s2"></i>знаю ${counts[2]}</span><span><i class="dot s1"></i>запоминаю ${counts[1]}</span><span><i class="dot"></i>новые ${counts[0]}</span></div></div>
  <h2>Последние 2 недели</h2>
  <div class="card"><div class="chart">${days.map((d, i) => `<div class="col"><div class="barv" style="height:${d.n / maxN * 100}%"><i style="height:${d.n ? d.ok / d.n * 100 : 0}%"></i></div><span>${new Date(n - (13 - i) * 864e5 - 4 * 3600e3).getDate()}</span></div>`).join("")}</div>
    <div class="small muted">высота — сколько ответов, бирюзовое — верные</div></div>
  <h2>Прогноз повторений</h2>
  <div class="card"><div class="chart">${fc.map((v, i) => `<div class="col"><div class="barv f" style="height:${v / maxF * 100}%"></div><b class="small">${v}</b><span>${i === 0 ? "сег" : wd[new Date(n + i * 864e5).getDay()]}</span></div>`).join("")}</div></div>
  <h2>Точность по упражнениям</h2>
  <div class="list">${Object.entries(TYPES).map(([k, t]) => { const s = P.stats.types[k]; return s && s[1] ? `<div class="set"><label>${t.ic} ${t.n}</label><span class="muted">${Math.round(s[0] / s[1] * 100)}% · ${s[1]}</span></div>` : ""; }).join("") || `<div class="set"><label class="muted">Пока нет данных</label></div>`}</div>
  ${hard.length ? `<h2>Трудные слова</h2><div class="list">${hard.map(wordRow).join("")}</div><div class="bottom"><button class="btn red" data-act="trainPick" data-arg="hard">Потренировать трудные</button></div>` : ""}
  ${P.stats.blitzBest ? `<p class="center muted small" style="margin-top:16px">Рекорд блица: ⚡ ${P.stats.blitzBest}</p>` : ""}`;
};

// ----- настройки -----
VIEWS.settings = () => {
  const s = S();
  const sub = t => t ? `<div class="small muted">${t}</div>` : "";
  const sw = (k, t, d) => `<div class="set"><label>${t}${sub(d)}</label><button class="switch ${s[k] ? "on" : ""}" data-act="toggle" data-arg="${k}"></button></div>`;
  const num = (k, t, opts, d) => `<div class="set"><label>${t}${sub(d)}</label><select data-set="${k}">${opts.map(o => `<option value="${o[0]}" ${String(s[k]) === String(o[0]) ? "selected" : ""}>${o[1]}</option>`).join("")}</select></div>`;
  const n = a => a.map(x => [x, x]);
  return `
  <h1>Настройки</h1>
  <h2>Профиль</h2>
  <div class="list"><button class="item" data-act="go" data-arg="profiles"><span class="avatar">${me().av}</span><span class="w"><b>${me().name}</b><div class="t">сменить или добавить ученика</div></span><span class="muted">›</span></button></div>
  ${typeof cloudSettingsHTML === "function" ? cloudSettingsHTML() : ""}
  <h2>Вид</h2>
  <div class="list">${num("theme", "Тема", [["light", "светлая"], ["dark", "тёмная"], ["auto", "как в телефоне"]])}${sw("big", "Крупный шрифт")}
    ${sw("frame", "Японская рамка по краям")}
    ${sw("splash", "Заставка при запуске", "солнце встаёт из-за Фудзи")}
    ${num("bg", "Фон", [["daily", "меняется каждый день"], ...Object.entries(BGS), ["off", "без фона"]])}
    ${num("bgLevel", "Насыщенность фона", [[0.12, "едва заметно"], [0.2, "мягко"], [0.3, "заметнее"], [0.42, "ярко"]], "текст в карточках читается при любой")}
    ${sw("pictures", "Картинки", "без них сложнее — только слова")}
    ${num("romaji", "Латиница (ромадзи)", [["auto", "авто: пока слово новое"], ["always", "всегда"], ["never", "никогда"]], "в «авто» чтение пропадает, когда слово запомнилось")}</div>
  <h2>Звук</h2>
  <div class="list">${sw("autoplay", "Автоозвучка слов", "слово звучит само, когда появляется")}${sw("sfx", "Звуки «верно / неверно»")}
    ${sw("mic", "Повторять вслух в микрофон", "можно выключить, если неудобно говорить")}
    ${num("rate", "Скорость голоса", [[0.6, "медленно"], [0.75, "спокойно"], [0.85, "обычно"], [1, "быстро"]])}
    <div class="set"><label>Проверить голос</label><button class="speak" data-act="sayTest">${BELL}</button></div></div>
  <h2>Упражнения</h2>
  <div class="small muted" style="margin:-4px 2px 8px">Какие виды попадают в повторения и смешанную тренировку</div>
  <div class="list">${Object.entries(TYPES).map(([k, t]) => `<div class="set"><label>${t.ic} ${t.n}</label><button class="switch ${s.types[k] !== false ? "on" : ""}" data-act="toggleType" data-arg="${k}"></button></div>`).join("")}</div>
  <div class="list" style="margin-top:10px">${num("optCount", "Вариантов ответа", [[4, "4"], [6, "6"], [8, "8"]], "больше вариантов — сильнее думаешь")}
    ${sw("speedGrade", "Учитывать скорость ответа", "быстрый верный ответ — повтор позже, долгий — раньше")}
    ${num("lessonRounds", "Кругов проверки в уроке", [[2, "2: слушать, рус→яп"], [3, "3: + собрать слово"], [4, "4: + пары"]])}
    ${num("practiceSize", "Слов в тренировке", n([10, 20, 30, 50]))}${num("blitzSec", "Длительность блица", [[30, "30 с"], [60, "60 с"], [90, "90 с"], [120, "2 мин"]])}</div>
  <h2>Новые слова</h2>
  <div class="list">${num("newPerDay", "Новых слов в день", n([5, 10, 15, 20, 30, 40, 60]))}${num("lessonSize", "Слов в одном уроке", n([3, 4, 5, 6, 8, 10]))}
    ${num("newOrder", "Порядок новых слов", [["topics", "по темам, по очереди"], ["mixed", "вперемешку из всех тем"], ["random", "случайно"]], "⭐ избранные темы — первыми; скрытые — пропускаются (в самой теме)")}
    ${sw("smartLoad", "Умная нагрузка", "при завале повторений или многих ошибках новых слов меньше")}</div>
  <h2>Повторения</h2>
  <div class="list">${num("sessionSize", "Слов за одно занятие", [[10, "10"], [20, "20"], [30, "30"], [50, "50"], [0, "все, что пора"]])}
    ${num("revPerDay", "Повторений в день, максимум", n([50, 100, 150, 200, 300, 500]))}
    ${num("steps", "Шаги заучивания нового слова", [["1", "1 мин"], ["1,10", "1 мин → 10 мин"], ["1,10,60", "1 мин → 10 мин → 1 ч"], ["5,30", "5 мин → 30 мин"], ["10,60,240", "10 мин → 1 ч → 4 ч"]], "потом — дни")}
    ${num("maxInterval", "Самый длинный перерыв", [[7, "неделя"], [14, "2 недели"], [21, "3 недели"], [30, "месяц"], [90, "3 месяца"], [365, "год"]], "пока путешествуешь, лучше короче")}
    ${num("retention", "Цель запоминания", [[0.85, "85% — меньше повторений"], [0.9, "90% — баланс"], [0.95, "95% — надёжнее"]])}</div>
  <h2>Данные</h2>
  <div class="list"><button class="item" data-act="export">💾 <span class="w">Сохранить прогресс в файл</span></button>
    <label class="item">📂 <span class="w">Восстановить из файла</span><input type="file" accept=".json,application/json" id="imp" hidden></label>
    <button class="item" data-act="resetSettings">⚙️ <span class="w">Вернуть настройки по умолчанию</span></button>
    <button class="item" data-act="resetProgress" style="color:var(--red)">↺ <span class="w">Сбросить прогресс профиля</span></button>
    <button class="item" data-act="deleteProfile" style="color:var(--red)">🗑 <span class="w">Удалить профиль</span></button></div>
  <p class="small muted center" style="margin-top:18px">Прогресс хранится только на этом телефоне. Время от времени сохраняй его в файл.</p>`;
};

// ---------- действия ----------
const ACT = {
  go: v => go(v),
  back: () => go(V.from || "home", V.fromData),
  say: k => say(BY[k]),
  sayTest: () => say({ key: "_", kana: "こんにちは、よろしくお願いします" }),
  show: k => go("show", { key: k, from: view, fromData: V }),
  extra: a => { const [key, kind] = a.split("|"); V.open = V.open && V.open.key === key && V.open.kind === kind ? null : { key, kind }; render(); if (V.open && kind === "ex") ACT.sayEx(key); },
  sayEx: k => say({ key: "_ex", kana: EX[k][1] }),
  revealRo: k => { V.reveal = k; render(); },
  hideWhere: () => { LS.set("jp:hideWhere", true); render(); },
  openTopic: id => go("topic", { id }),
  star: id => { S().starred[id] = !S().starred[id]; save(); render(); },
  hide: id => { S().hidden[id] = !S().hidden[id]; save(); render(); },
  pickProfile: id => { pid = id; LS.set("jp:current", pid); loadProfile(); go("home"); },
  addProfile: () => {
    const name = (document.getElementById("pname").value || "").trim();
    if (!name) { toast("Впиши имя"); return; }
    const p = { id: "p" + Date.now().toString(36), name, av: AVATARS[profiles.length % AVATARS.length] };
    profiles.push(p); LS.set("jp:profiles", profiles); ACT.pickProfile(p.id);
  },
  // умное занятие: сначала повторения, потом урок новых слов
  smart: () => {
    const hasDue = dueList().length && S().revPerDay - daily().rev > 0;
    const lesson = () => { if (newAllowance().n && pickNewWords(1)[0]) startLesson(); else go("home"); };
    if (hasDue) startReview(null, "mix", newAllowance().n && pickNewWords(1)[0] ? lesson : null); else lesson();
  },
  thenGo: () => { const f = V.then; if (f) f(); },
  startLesson: id => startLesson(id || null),
  forceLesson: id => startLesson(id || null, true),
  lessonIntro: () => { V.phase = "intro"; V.i = 0; V.sub = 0; render(); autoSay(V.words[0]); },
  introReveal: () => { V.sub = 1; render(); autoSay(V.words[V.i]); },
  introNext: () => {
    micReset(); V.open = null;
    if (V.i + 1 < V.words.length) { V.i++; V.sub = 0; render(); autoSay(V.words[V.i]); return; }
    // проверка кругами: услышать → понять, русский → японский, собрать из слогов (или прочитать), пары
    const pool = V.words.length >= S().optCount ? V.words : V.words.concat(...[...new Set(V.words.map(w => w.topic))].map(t => TOPIC[t].items));
    const r = S().lessonRounds, W = () => shuffle(V.words);
    V.tasks = [...W().map(w => makeTask("listen", w, pool)), ...W().map(w => makeTask("ruJp", w, pool))];
    if (r >= 3) V.tasks.push(...W().map(w => makeTask(canBuild(w) ? "build" : "read", w, pool)));
    if (r >= 4) for (let i = 0; i < V.words.length; i += 5) { const ch = V.words.slice(i, i + 5); if (ch.length >= 3) V.tasks.push(makeMatch(ch)); }
    V.phase = "check"; V.i = 0; render(); autoSay(V.tasks[0].w);
  },
  pick: k => { const t = curTask(); if (!t || t.done) return; t.picked = k; settle(t, speedGrade(t, k === t.w.key), k); },
  tile: id => { const t = curTask(); const x = t.tiles.find(x => x.id === +id); if (x && !t.built.includes(x)) { t.built.push(x); render(); } },
  unbuild: id => { const t = curTask(); t.built = t.built.filter(x => x.id !== +id); render(); },
  buildCheck: () => { const t = curTask(); if (!t.built.length) { toast("Собери слово из слогов"); return; } settle(t, speedGrade(t, t.built.map(x => x.k).join("") === t.target.map(x => x.k).join(""))); },
  typeCheck: () => {
    const t = curTask(), v = (document.getElementById("typein") || {}).value || "";
    if (!v.trim()) { toast("Напиши слово или нажми «Не помню»"); return; }
    t.input = v.trim(); settle(t, speedGrade(t, plain(v) === plain(t.w.ro)));
  },
  typeGiveUp: () => { const t = curTask(); t.input = ""; settle(t, 1); },
  typoOk: () => { const t = curTask(); t.g = 2; ACT.taskNext(); },
  mL: k => matchTap("L", k), mR: k => matchTap("R", k),
  taskNext: () => finishTask(),
  trainPick: scope => go("trainPick", { scope, from: view === "trainPick" ? "home" : view, fromData: V }),
  train: a => { const [scope, mode] = a.split("|"); startReview(scope, mode); },
  aheadReview: () => startReview("ahead"),
  startReview: () => startReview(),
  reveal: () => { micStop(); const t = curTask(); t.revealed = true; V.open = null; render(); say(t.w); },
  grade: g => { const t = curTask(); t.g = +g; record(t, +g); save(); finishTask(); },
  quit: () => { if (view === "lesson" && V.phase !== "overview" && V.phase !== "done" && !confirm("Выйти из урока? Слова этого урока не сохранятся.")) return; go("home"); },
  micStart: () => micStart(), micStop: () => micStop(), micPlay: () => micPlay(),
  toggle: k => { S()[k] = !S()[k]; P.settingsAt = Date.now(); save(); render(); },
  toggleType: k => {
    const on = Object.values(S().types).filter(x => x !== false).length;
    if (S().types[k] !== false && on <= 1) { toast("Должно остаться хотя бы одно упражнение"); return; }
    S().types[k] = S().types[k] === false; save(); render();
  },
  export: () => {
    const data = { app: "jp-words", v: 2, profile: me(), data: P, at: new Date().toISOString() };
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: "application/json" }));
    a.download = `японский-${me().name}-${dayKey()}.json`; document.body.appendChild(a); a.click(); a.remove();
  },
  resetSettings: () => { if (!confirm("Вернуть все настройки по умолчанию? Прогресс не изменится.")) return; P.settings = JSON.parse(JSON.stringify(DEFAULTS)); save(); toast("Настройки сброшены"); render(); },
  resetProgress: () => { if (!confirm(`Сбросить весь прогресс профиля «${me().name}»? Это нельзя отменить.`)) return; P.cards = {}; P.daily = {}; P.stats = { days: {}, types: {}, conf: {} }; save(); toast("Прогресс сброшен"); go("home"); },
  deleteProfile: () => {
    if (!confirm(`Удалить профиль «${me().name}» со всем прогрессом? Это нельзя отменить.`)) return;
    LS.del("jp:p:" + pid); profiles = profiles.filter(p => p.id !== pid); LS.set("jp:profiles", profiles);
    pid = null; P = null; LS.del("jp:current"); go("profiles");
  },
};
// пары: выбрать японское и перевод (в любом порядке)
function matchTap(side, k) {
  const t = curTask(); if (!t || t.done || t.solved.includes(k)) return;
  if (side === "L") t.selL = k; else t.selR = k;
  t.bad = null;
  if (t.selL && t.selR) {
    if (t.selL === t.selR) { t.solved.push(t.selL); sfx(true); say(BY[t.selL]); }
    else { t.miss[t.selL] = (t.miss[t.selL] || 0) + 1; t.bad = { l: t.selL, r: t.selR }; sfx(false); record({ type: "match", w: BY[t.selL] }, 1, t.selR); }
    t.selL = t.selR = null;
    if (t.solved.length === t.words.length) {
      t.done = true; t.g = 3;
      t.words.forEach(w => { if (!t.miss[w.key]) record({ type: "match", w }, 3); }); save();
    }
  }
  render();
}
document.addEventListener("click", e => {
  const b = e.target.closest("[data-act]"); if (!b) return;
  const f = ACT[b.dataset.act]; if (f) f(b.dataset.arg, b);
});
document.addEventListener("change", e => {
  const el = e.target;
  if (el.dataset.set) { const v = el.value; S()[el.dataset.set] = isNaN(+v) || el.dataset.set === "steps" ? v : +v; P.settingsAt = Date.now(); save(); toast("Сохранено"); render(); }
  if (el.id === "impNew" && el.files[0]) {
    el.files[0].text().then(txt => {
      const d = JSON.parse(txt);
      if (d.app !== "jp-words" || !d.data || !d.data.cards) throw new Error();
      const pr = d.profile && d.profile.id ? d.profile : { id: "p" + Date.now().toString(36), name: "Я", av: AVATARS[0] };
      if (!profiles.find(p => p.id === pr.id)) profiles.push(pr);
      LS.set("jp:profiles", profiles); LS.set("jp:p:" + pr.id, d.data);
      pid = pr.id; LS.set("jp:current", pid); loadProfile(); toast(`Прогресс «${pr.name}» восстановлен`); go("home");
    }).catch(() => toast("Это не файл прогресса"));
  }
  if (el.id === "imp" && el.files[0]) {
    el.files[0].text().then(txt => {
      const d = JSON.parse(txt);
      if (d.app !== "jp-words" || !d.data || !d.data.cards) throw new Error();
      if (!confirm(`Заменить прогресс профиля «${me().name}» данными из файла (${Object.keys(d.data.cards).length} слов)?`)) return;
      LS.set("jp:p:" + pid, d.data); loadProfile(); toast("Прогресс восстановлен"); go("home");
    }).catch(() => toast("Это не файл прогресса"));
  }
});
document.addEventListener("input", e => { if (e.target.id === "q") { V.q = e.target.value; paintDict(); } });
document.addEventListener("keydown", e => { if (e.key !== "Enter") return; if (e.target.id === "pname") ACT.addProfile(); if (e.target.id === "typein") ACT.typeCheck(); });
matchMedia("(prefers-color-scheme: dark)").addEventListener?.("change", () => { if (P && S().theme === "auto") applyLook(); });

// ---------- старт ----------
if (pid && profiles.find(p => p.id === pid)) loadProfile();
render();
if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost")) navigator.serviceWorker.register("sw.js").catch(() => {});
