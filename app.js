// Японский в дорогу — приложение для слов. Всё хранится на телефоне (localStorage), у каждого профиля своя память.
"use strict";

// ---------- данные ----------
const ALL = [], BY = {};
TOPICS.forEach(t => {
  t.items = [];
  t.words.forEach(w => {
    const o = { key: w[0], jp: w[0], kana: w[1] || w[0], ro: w[2], ru: w[3], em: w[4], as: w[5] || "", topic: t.id };
    if (BY[o.key]) { console.warn("повтор слова", o.key); return; }
    ALL.push(o); BY[o.key] = o; t.items.push(o);
  });
});
const TOPIC = Object.fromEntries(TOPICS.map(t => [t.id, t]));
const IMG = typeof IMAGES !== "undefined" ? IMAGES : {};   // key -> путь к картинке (появятся позже)
const AUD = typeof AUDIO !== "undefined" ? AUDIO : {};     // key -> путь к живой записи (появятся позже)

// ---------- хранение ----------
const LS = {
  get(k, d) { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? d; } catch { return d; } },
  set(k, v) { localStorage.setItem(k, JSON.stringify(v)); },
  del(k) { localStorage.removeItem(k); }
};
const DEFAULTS = { romaji: "auto", optCount: 6, newPerDay: 20, revPerDay: 200, lessonSize: 6, mic: true, rate: 0.85, retention: 0.9, maxInterval: 21 };
let profiles = LS.get("jp:profiles", []);
let pid = LS.get("jp:current", null);
let P = null;
function loadProfile() {
  P = LS.get("jp:p:" + pid, null) || { cards: {}, settings: {}, daily: {}, created: Date.now() };
  P.settings = { ...DEFAULTS, ...P.settings };
  if (typeof P.settings.romaji === "boolean") P.settings.romaji = P.settings.romaji ? "auto" : "never";
}
function save() { if (pid) LS.set("jp:p:" + pid, P); }
function dayKey() { const d = new Date(Date.now() - 4 * 3600e3); return d.getFullYear() + "-" + (d.getMonth() + 1) + "-" + d.getDate(); }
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
function micHTML() {
  if (!S().mic || !window.MediaRecorder) return "";
  return `<div class="mic" id="mic">${micInner()}</div>`;
}
function micInner() {
  if (MIC.on) return `<button class="rec" data-act="micStop">⏹ Стоп</button>`;
  return `<button data-act="micStart">🎙 Повторить вслух</button>` + (MIC.url ? `<button data-act="micPlay">▶︎ Я</button>` : "");
}
function paintMic() { const m = document.getElementById("mic"); if (m) m.innerHTML = micInner(); }

// ---------- помощники ----------
const $app = document.getElementById("app");
const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const card = w => P.cards[w.key];
const stage = w => SRS.stage(card(w));
const now = () => Date.now();
// латиница: «авто» — видна, пока слово на стадии «запоминаю», потом прячется (можно открыть касанием)
function showRo(w) { const m = S().romaji; if (m === "always") return true; if (m === "never") return false; return stage(w) <= 1 || V.reveal === w.key; }
const ro = w => showRo(w) ? `<div class="romaji">${w.ro}</div>` : `<button class="rohint" data-act="revealRo" data-arg="${w.key}">показать чтение</button>`;
const roList = () => S().romaji !== "never";
const pic = w => IMG[w.key] ? `<img src="${IMG[w.key]}" alt="">` : w.em;
const thumb = w => IMG[w.key] ? `<img class="th" src="${IMG[w.key]}" alt="" loading="lazy">` : w.em;
function toast(t) { const d = document.createElement("div"); d.className = "toast"; d.textContent = t; document.body.appendChild(d); setTimeout(() => d.remove(), 2200); }
function topicCounts(t) { const c = [0, 0, 0, 0]; t.items.forEach(w => c[stage(w)]++); return c; }
// К повторению: всё, что пора, плюс слова на заучивании, до которых меньше 20 минут (их можно повторить сразу после урока)
function dueList() { const n = now(); return ALL.filter(w => { const c = card(w); return c && (c.due <= n || (c.state === "learning" && c.due <= n + 20 * 60000)); }).sort((a, b) => card(a).due - card(b).due); }
function nextLearnSoon() { const n = now(); let m = Infinity; ALL.forEach(w => { const c = card(w); if (c && c.due > n) m = Math.min(m, c.due); }); return m; }
function nextTopic() { return TOPICS.find(t => t.items.some(w => !card(w))); }
function opt() { return { retention: S().retention, maxInterval: S().maxInterval }; }
function pickOthers(w, pool, n, keyFn) {
  const used = new Set([keyFn(w)]), out = [];
  for (const c of shuffle(pool).concat(shuffle(ALL))) {
    if (out.length >= n) break;
    const k = keyFn(c); if (c.key === w.key || used.has(k)) continue;
    used.add(k); out.push(c);
  }
  return out;
}

// ---------- состояние экранов ----------
let view = "home", V = {};
function go(v, data) { view = v; V = data || {}; micReset(); render(); window.scrollTo(0, 0); }

function render() {
  if (!pid || !profiles.find(p => p.id === pid)) { view = "profiles"; }
  const f = VIEWS[view] || VIEWS.home;
  $app.innerHTML = f() + (["home", "dict", "settings"].includes(view) ? navHTML() : "");
  if (view === "dict") paintDict();
}
function navHTML() {
  const b = (v, i, t) => `<button class="${view === v ? "on" : ""}" data-act="go" data-arg="${v}"><span class="i">${i}</span>${t}</button>`;
  return `<nav class="nav"><div class="in">${b("home", "🏠", "Главная")}${b("dict", "📖", "Шпаргалка")}${b("settings", "⚙️", "Настройки")}</div></nav>`;
}

const VIEWS = {};

// ----- профили -----
const AVATARS = ["🦊", "🐼", "🦉", "🐱", "🐰", "🦌", "🐢", "🐧"];
VIEWS.profiles = () => `
  ${P && me() ? `<div class="top"><button class="iconbtn" data-act="go" data-arg="home">‹</button></div>` : ""}
  <h1 class="center" style="margin-top:${P && me() ? 0 : 40}px">日本語</h1>
  <p class="center muted">Японский в дорогу. Кто будет учиться?</p>
  <div class="list profiles" style="margin-top:22px;${profiles.length ? "" : "display:none"}">
    ${profiles.map(p => `<button class="item" data-act="pickProfile" data-arg="${p.id}"><span class="avatar">${p.av}</span><span class="w"><b>${p.name}</b><div class="t">${profStat(p.id)}</div></span><span class="muted">›</span></button>`).join("")}
  </div>
  <div class="card" style="margin-top:14px">
    <div class="small muted" style="margin-bottom:8px">${profiles.length ? "Добавить ещё одного ученика" : "Создай свой профиль — у каждого своя память и прогресс"}</div>
    <div class="row"><input id="pname" class="search" placeholder="Имя" maxlength="20" style="flex:2"><button class="btn small" data-act="addProfile" style="flex:1">Создать</button></div>
  </div>`;
function profStat(id) { const d = LS.get("jp:p:" + id, null); if (!d) return "новый профиль"; const n = Object.keys(d.cards).length; return n ? `слов в работе: ${n}` : "ещё не начинал(а)"; }

// ----- главная -----
VIEWS.home = () => {
  const d = daily(), due = dueList();
  const revLeft = Math.max(0, S().revPerDay - d.rev), dueN = Math.min(due.length, revLeft);
  const newLeft = Math.max(0, S().newPerDay - d.new);
  const known = ALL.filter(w => stage(w) >= 2).length, started = Object.keys(P.cards).length;
  const nt = nextTopic(), soon = nextLearnSoon();
  let msg = "";
  if (!dueN && soon !== Infinity) { const m = Math.ceil((soon - now()) / 60000); msg = m < 60 ? `Следующее повторение через ${m} мин` : m < 1440 ? `Следующее повторение через ${Math.round(m / 60)} ч` : `Следующее повторение через ${Math.round(m / 1440)} дн.`; }
  return `
  <div class="top"><button class="avatar" data-act="go" data-arg="profiles">${me().av}</button><div class="grow"><b>${me().name}</b><div class="small muted">${started ? `в работе ${started} из ${ALL.length} слов` : "начнём?"}</div></div></div>
  <div class="hero"><div class="sakura">🌸</div>
    <div class="prompt">На сегодня</div>
    <div class="stats">
      <div class="stat"><b>${dueN}</b><span>повторить</span></div>
      <div class="stat"><b>${newLeft}</b><span>новых можно</span></div>
      <div class="stat"><b>${known}</b><span>знаю</span></div>
    </div>
    <div class="stack">
      ${dueN ? `<button class="btn red" data-act="startReview">Повторить · ${dueN}</button>` : ""}
      ${nt ? `<button class="btn ${dueN ? "ghost" : ""}" data-act="startLesson" data-arg="${nt.id}">Новые слова: ${nt.icon} ${nt.name}</button>` : `<div class="center muted">Все слова начаты — молодец!</div>`}
      ${started ? `<button class="btn ghost" data-act="trainPick" data-arg="all">Тренировка: выбрать упражнение</button>` : ""}
      ${msg ? `<div class="center small muted">${msg}</div>` : ""}
    </div>
  </div>
  <h2>Темы</h2>
  <div class="topics">${TOPICS.map(t => { const c = topicCounts(t), n = t.items.length;
    return `<button class="topic" data-act="openTopic" data-arg="${t.id}"><span class="ic">${t.icon}</span><span class="nm">${t.name}</span><span class="cnt">${c[2] + c[3]} из ${n} знаю</span>
      <span class="bar"><i class="s3" style="width:${c[3] / n * 100}%"></i><i class="s2" style="width:${c[2] / n * 100}%"></i><i class="s1" style="width:${c[1] / n * 100}%"></i></span></button>`; }).join("")}</div>
  ${legend()}`;
};
const legend = () => `<div class="legend"><span><i class="dot s1"></i>запоминаю</span><span><i class="dot s2"></i>знаю</span><span><i class="dot s3"></i>выучено</span></div>`;

// ----- тема -----
VIEWS.topic = () => {
  const t = TOPIC[V.id], fresh = t.items.filter(w => !card(w)).length, seen = t.items.length - fresh;
  return `
  <div class="top"><button class="iconbtn" data-act="go" data-arg="home">‹</button><div class="grow"><b>${t.icon} ${t.name}</b></div></div>
  <div class="row" style="margin:10px 0 14px">
    ${fresh ? `<button class="btn red" data-act="startLesson" data-arg="${t.id}">Учить новые · ${fresh}</button>` : ""}
    ${seen ? `<button class="btn ghost" data-act="trainPick" data-arg="${t.id}">Тренировка</button>` : ""}
  </div>
  <div class="list">${t.items.map(w => wordRow(w)).join("")}</div>${legend()}`;
};
function wordRow(w) {
  return `<div class="item"><span class="em">${thumb(w)}</span><button class="w" data-act="show" data-arg="${w.key}" style="text-align:left"><div class="j">${w.jp}</div>${roList() ? `<div class="r">${w.ro}</div>` : ""}<div class="t">${w.ru}</div></button><i class="dot s${stage(w)}"></i><button class="speak" data-act="say" data-arg="${w.key}">🔊</button></div>`;
}

// ----- урок: обзор → знакомство → мини-проверка -----
function startLesson(tid, force) {
  const t = TOPIC[tid];
  const left = Math.max(0, S().newPerDay - daily().new);
  if (!left && !force) { go("limit", { tid }); return; }
  const n = force ? S().lessonSize : Math.min(S().lessonSize, left);
  const words = t.items.filter(w => !card(w)).slice(0, n);
  if (!words.length) { toast("В этой теме все слова уже начаты"); return; }
  go("lesson", { tid, words, phase: "overview", i: 0, sub: 0, res: {} });
}
VIEWS.limit = () => `
  <div class="top"><button class="iconbtn" data-act="go" data-arg="home">‹</button></div>
  <div class="stagecard"><div class="done">🌙</div><h2>Новых слов на сегодня хватит</h2>
  <p class="hint">Лимит — ${S().newPerDay} в день, его можно поменять в настройках. Лучше сейчас повторить уже начатое.</p></div>
  <div class="stack bottom"><button class="btn" data-act="go" data-arg="home">На главную</button><button class="btn ghost" data-act="forceLesson" data-arg="${V.tid}">Всё равно учить</button></div>`;

VIEWS.lesson = () => {
  const L = V, t = TOPIC[L.tid];
  if (L.phase === "overview") return `
    <div class="top"><button class="iconbtn" data-act="go" data-arg="home">✕</button><div class="grow"><b>${t.icon} ${t.name}</b><div class="small muted">${L.words.length} новых слов — сначала просто посмотри и послушай</div></div></div>
    <div class="list" style="margin-top:10px">${L.words.map(w => `<div class="item"><span class="em">${thumb(w)}</span><div class="w"><div class="j">${w.jp}</div>${roList() ? `<div class="r">${w.ro}</div>` : ""}<div class="t">${w.ru}</div></div><button class="speak" data-act="say" data-arg="${w.key}">🔊</button></div>`).join("")}</div>
    <div class="bottom"><button class="btn red" data-act="lessonIntro">Начать</button></div>`;
  if (L.phase === "intro") {
    const w = L.words[L.i];
    const head = exHead((L.i + (L.sub ? 0.5 : 0)) / (L.words.length * 3));
    if (!L.sub) return head + `
      <div class="ex"><div class="stagecard"><div class="prompt">Слово ${L.i + 1} из ${L.words.length} · послушай</div>
        <div class="pic">${pic(w)}</div><button class="speak" style="width:64px;height:64px;font-size:26px;margin-top:10px" data-act="say" data-arg="${w.key}">🔊</button></div>
        <div class="bottom"><button class="btn" data-act="introReveal">Показать слово</button></div></div>`;
    return head + `
      <div class="ex"><div class="stagecard"><div class="pic" style="width:120px;height:120px;font-size:70px">${pic(w)}</div>
        <div class="bigjp">${w.jp}</div>${ro(w)}<div class="ru">${w.ru}</div>
        <button class="speak" data-act="say" data-arg="${w.key}">🔊</button>
        ${extraHTML(w)}${micHTML()}</div>
        <div class="bottom"><button class="btn red" data-act="introNext">${L.i + 1 < L.words.length ? "Дальше" : "К проверке"}</button></div></div>`;
  }
  if (L.phase === "check") {
    const task = L.tasks[L.i];
    return exHead((L.words.length + L.i / L.tasks.length * L.words.length * 2) / (L.words.length * 3)) + taskHTML(task);
  }
  if (L.phase === "done") return `
    <div class="stagecard" style="min-height:70dvh"><div class="done">🎉</div><h2>Урок пройден</h2>
    <p class="hint">${L.words.length} слов добавлено в повторения. Первое — уже через 1–10 минут, потом всё реже.</p></div>
    <div class="stack bottom"><button class="btn red" data-act="startReview">Повторить сейчас</button><button class="btn ghost" data-act="go" data-arg="home">На главную</button></div>`;
};
function exHead(p) { return `<div class="top"><button class="iconbtn" data-act="quit">✕</button><div class="progress"><i style="width:${Math.min(100, p * 100)}%"></i></div></div>`; }

// ---------- факт и пример (по кнопкам, чтобы не перегружать карточку) ----------
function extraHTML(w) {
  const e = typeof EXTRAS !== "undefined" ? EXTRAS[w.key] : null; if (!e) return "";
  const k = V.open && V.open.key === w.key ? V.open.kind : null;
  const b = (kind, t) => `<button class="assocbtn ${k === kind ? "on" : ""}" data-act="extra" data-arg="${w.key}|${kind}">${t}</button>`;
  let body = "";
  if (k === "fact") body = `<div class="assoc">✨ ${e[0]}</div>`;
  if (k === "ex") body = `<div class="exbox"><div class="exjp jp">${e[1]}</div><div class="romaji">${e[2]}</div><div class="exru">${e[3]}</div><button class="speak" data-act="sayEx" data-arg="${w.key}">🔊</button></div>`;
  return `<div class="extras"><div class="row2">${b("fact", "✨ Факт")}${b("ex", "💬 Пример")}</div>${body}</div>`;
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
const plain = s => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z]/g, "").replace(/ou/g, "o").replace(/oo/g, "o").replace(/uu/g, "u");
function buildTiles(w) {
  const t = kanaTiles(w.kana);
  if (!t || t.length < 2 || t.length > 8) return null;
  if (plain(t.map(x => x.r).join("")) !== plain(w.ro)) return null;   // напр. こんにちは: は читается «ва» — такое не собираем
  return t;
}
function canBuild(w) { return !!buildTiles(w); }

// ---------- виды упражнений ----------
const TYPES = {
  listen: "Слушать: 🔊 → перевод",
  ruJp: "Русский → японский",
  read: "Читать: японский → перевод",
  build: "Собрать из слогов",
  type: "Написать латиницей",
  recall: "Карточки: вспомнить вслух",
};
const pickRand = a => a[Math.floor(Math.random() * a.length)];
// от узнавания к вспоминанию: новое слово — выбор из вариантов, знакомое — сборка и письмо, хорошо знакомое — вспомнить самому
function pickType(w, mode) {
  if (mode && mode !== "mix") return mode === "build" && !canBuild(w) ? "ruJp" : mode;
  const st = stage(w), reps = card(w) ? card(w).reps : 0;
  let c;
  if (st <= 1) c = reps < 2 ? ["listen", "ruJp", "read"] : ["listen", "ruJp", "read", "build"];
  else if (st === 2) c = ["ruJp", "read", "build", "type", "recall"];
  else c = ["type", "recall", "hear", "read"];
  if (!canBuild(w)) c = c.filter(x => x !== "build");
  return pickRand(c);
}
function makeTask(type, w, pool) {
  const n = (S().optCount || 6) - 1;
  const task = { type, w, done: false, g: 0, picked: null };
  if (type === "listen" || type === "read") task.opts = shuffle([w, ...pickOthers(w, pool, n, c => c.ru)]);
  if (type === "ruJp") task.opts = shuffle([w, ...pickOthers(w, pool, n, c => c.jp)]);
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

function taskHTML(t) {
  const w = t.w;
  const big = s => `<button class="speak" style="width:84px;height:84px;font-size:34px" data-act="say" data-arg="${w.key}">${s || "🔊"}</button>`;
  const answerBlock = () => `<div class="bigjp">${w.jp}</div>${ro(w)}<div class="ru">${w.ru}</div>${extraHTML(w)}`;
  const next = `<div class="bottom"><button class="btn ${t.g >= 3 ? "teal" : ""}" data-act="taskNext">Дальше</button></div>`;
  const verdict = () => t.g >= 3 ? `<div class="verdict ok">Верно!</div>` : t.g === 2 ? `<div class="verdict mid">Засчитано</div>` : `<div class="verdict bad">Правильный ответ:</div>`;

  if (t.type === "listen" || t.type === "read" || t.type === "ruJp") {
    const cls = o => !t.done ? "" : o.key === w.key ? "ok" : o.key === t.picked ? "bad" : "";
    let top;
    if (t.type === "listen") top = `<div class="prompt">Что это значит?</div>${big()}`;
    if (t.type === "read") top = `<div class="prompt">Прочитай и выбери перевод</div><div class="bigjp">${w.jp}</div>${t.done ? "" : ro(w)}`;
    if (t.type === "ruJp") top = `<div class="prompt">Как это по-японски?</div><div class="pic small">${pic(w)}</div><div class="ru">${w.ru}</div>`;
    if (t.done) top = `${verdict()}<div class="pic small">${pic(w)}</div>${answerBlock()}`;
    const showR = showRo(w);
    const opts = t.opts.map(o => t.type === "ruJp"
      ? `<button class="opt ${cls(o)}" data-act="pick" data-arg="${o.key}"><span class="j">${o.jp}</span>${showR || t.done ? `<span class="r">${o.ro}</span>` : ""}</button>`
      : `<button class="opt ${cls(o)}" data-act="pick" data-arg="${o.key}"><span class="e">${thumb(o)}</span><span class="small">${o.ru}</span></button>`).join("");
    return `<div class="ex"><div class="stagecard">${top}</div>${t.done ? "" : `<div class="opts n${t.opts.length}">${opts}</div>`}${t.done ? next : ""}</div>`;
  }

  if (t.type === "build") {
    const showR = showRo(w);
    const tile = (x, act, cls) => `<button class="tile ${cls || ""}" data-act="${act}" data-arg="${x.id}"><span class="jp">${x.k}</span>${showR ? `<span class="r">${x.r}</span>` : ""}</button>`;
    if (t.done) return `<div class="ex"><div class="stagecard">${verdict()}<div class="pic small">${pic(w)}</div>${answerBlock()}
      ${t.g < 3 ? `<div class="small muted">Ты собрал(а): ${t.built.map(x => x.k).join("")}</div>` : ""}</div>${next}</div>`;
    const used = new Set(t.built.map(x => x.id));
    return `<div class="ex"><div class="stagecard"><div class="prompt">Собери слово из слогов</div><div class="pic small">${pic(w)}</div><div class="ru">${w.ru}</div>
      <div class="built">${t.built.length ? t.built.map(x => tile(x, "unbuild", "in")).join("") : `<span class="small muted">нажимай на слоги по порядку</span>`}</div></div>
      <div class="tiles">${t.tiles.map(x => used.has(x.id) ? `<span class="tile ghost"></span>` : tile(x, "tile")).join("")}</div>
      <div class="bottom row"><button class="btn ghost" data-act="say" data-arg="${w.key}">🔊 Подсказка</button><button class="btn" data-act="buildCheck">Проверить</button></div></div>`;
  }

  if (t.type === "type") {
    if (t.done) return `<div class="ex"><div class="stagecard">${verdict()}<div class="pic small">${pic(w)}</div><div class="bigjp">${w.jp}</div><div class="romaji">${w.ro}</div><div class="ru">${w.ru}</div>${extraHTML(w)}
      ${t.g < 3 ? `<div class="small muted">Ты написал(а): ${t.input || "—"}</div>` : ""}</div>
      <div class="bottom stack">${t.g === 1 && t.input ? `<button class="btn ghost" data-act="typoOk">Я опечатался — засчитать</button>` : ""}<button class="btn ${t.g >= 3 ? "teal" : ""}" data-act="taskNext">Дальше</button></div></div>`;
    return `<div class="ex"><div class="stagecard"><div class="prompt">Напиши по-японски латиницей</div><div class="pic small">${pic(w)}</div><div class="ru">${w.ru}</div>
      <input id="typein" class="search center" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="например: mizu" style="margin-top:10px"></div>
      <div class="bottom row"><button class="btn ghost" data-act="typeGiveUp">Не помню</button><button class="btn" data-act="typeCheck">Проверить</button></div></div>`;
  }

  // карточки: recall — по-русски вспомнить японское; hear — по звуку вспомнить значение
  const q = t.type === "recall"
    ? `<div class="prompt">Скажи по-японски</div><div class="pic">${pic(w)}</div><div class="ru">${w.ru}</div>`
    : `<div class="prompt">Что это значит?</div>${big()}`;
  if (!t.revealed) return `<div class="ex"><div class="stagecard">${q}${t.type === "recall" ? micHTML() : ""}</div>
    <div class="bottom"><button class="btn" data-act="reveal">Показать ответ</button></div></div>`;
  return `<div class="ex"><div class="stagecard"><div class="pic small">${pic(w)}</div><div class="bigjp">${w.jp}</div><div class="romaji">${w.ro}</div><div class="ru">${w.ru}</div>
      <button class="speak" data-act="say" data-arg="${w.key}">🔊</button>${extraHTML(w)}${t.type === "recall" && MIC.url ? `<div class="mic"><button data-act="micPlay">▶︎ Я</button></div>` : ""}</div>
    <div class="bottom"><div class="small muted center" style="margin-bottom:8px">Как вспомнилось?</div>
    <div class="grades"><button class="g1" data-act="grade" data-arg="1">Не вспомнил</button><button class="g2" data-act="grade" data-arg="2">С трудом</button><button class="g3" data-act="grade" data-arg="3">Легко</button></div></div></div>`;
}
const curTask = () => view === "lesson" ? (V.tasks && V.tasks[V.i]) : V.task;
function settle(t, g) { t.done = true; t.g = g; V.open = null; render(); say(t.w); }

// ----- повторение и тренировка -----
function startReview(practice, mode) {
  let q;
  if (practice) {
    const pool = (practice === "all" ? ALL : TOPIC[practice].items).filter(w => card(w));
    q = shuffle(pool).sort((a, b) => stage(a) - stage(b)).slice(0, 20);
    q = shuffle(q).map(w => w.key);
  } else { const left = Math.max(0, S().revPerDay - daily().rev); q = dueList().slice(0, left).map(w => w.key); }
  if (!q.length) { toast(practice ? "Пока нет начатых слов" : "Сейчас повторять нечего"); go("home"); return; }
  go("review", { q, i: 0, practice: practice || null, mode: mode || "mix", ok: 0, total: 0, task: null });
  nextTask();
}
function nextTask() {
  const R = V;
  if (R.i >= R.q.length) { R.task = null; render(); return; }
  const w = BY[R.q[R.i]];
  R.task = makeTask(pickType(w, R.mode), w, TOPIC[w.topic].items);
  V.open = null; V.reveal = null; micReset();
  render();
  if (R.task.type === "listen" || R.task.type === "hear") say(w);
  focusType();
}
function focusType() { const el = document.getElementById("typein"); if (el) setTimeout(() => el.focus(), 50); }
VIEWS.trainPick = () => {
  const scope = V.scope, name = scope === "all" ? "все начатые слова" : `${TOPIC[scope].icon} ${TOPIC[scope].name}`;
  const n = (scope === "all" ? ALL : TOPIC[scope].items).filter(w => card(w)).length;
  return `<div class="top"><button class="iconbtn" data-act="back">‹</button><div class="grow"><b>Тренировка</b><div class="small muted">${name} · ${n} слов · на расписание повторений не влияет</div></div></div>
  <div class="list" style="margin-top:12px">
    <button class="item" data-act="train" data-arg="${scope}|mix"><span class="em">🎲</span><span class="w"><b>Смешанная</b><div class="t">упражнения подбираются по уровню каждого слова</div></span></button>
    ${Object.entries(TYPES).map(([k, t]) => `<button class="item" data-act="train" data-arg="${scope}|${k}"><span class="em">${{ listen: "🎧", ruJp: "🇯🇵", read: "👁️", build: "🧩", type: "⌨️", recall: "🗣️" }[k]}</span><span class="w"><b>${t}</b></span></button>`).join("")}
  </div>`;
};
VIEWS.review = () => {
  const R = V;
  if (!R.task) return `
    <div class="stagecard" style="min-height:70dvh"><div class="done">${R.practice ? "💪" : "✨"}</div><h2>${R.practice ? "Тренировка окончена" : "Повторение окончено"}</h2>
    <p class="hint">Ответов: ${R.total}, сразу верно — ${R.ok}.</p></div>
    <div class="stack bottom">${R.practice ? `<button class="btn red" data-act="trainPick" data-arg="${R.practice}">Ещё тренировка</button>` : ""}<button class="btn ${R.practice ? "ghost" : ""}" data-act="go" data-arg="home">На главную</button></div>`;
  return exHead(R.i / R.q.length) + taskHTML(R.task);
};
function answer(g) {
  const R = V, w = R.task.w;
  R.total++; if (g >= 3) R.ok++;
  if (!R.practice) {
    P.cards[w.key] = SRS.review(card(w), g, now(), opt());
    daily().rev++; save();
    if (P.cards[w.key].due - now() < 20 * 60000) R.q.splice(Math.min(R.q.length, R.i + 4), 0, w.key);
  } else if (g === 1) R.q.splice(Math.min(R.q.length, R.i + 4), 0, w.key);
  R.i++; nextTask();
}
// закончить текущее задание (урок или повторение)
function finishTask() {
  const t = curTask(); if (!t) return;
  if (view === "lesson") {
    const r = V.res[t.w.key] = V.res[t.w.key] || { ok: 0, n: 0 }; r.n++; if (t.g >= 3) r.ok++;
    V.open = null; V.reveal = null;
    if (V.i + 1 < V.tasks.length) { V.i++; render(); const nt = V.tasks[V.i]; if (nt.type === "listen") say(nt.w); focusType(); return; }
    const n = now();
    V.words.forEach(w => { const r = V.res[w.key] || { ok: 0, n: 1 }; const g = r.ok === r.n ? 3 : r.ok ? 2 : 1; P.cards[w.key] = SRS.review(null, g, n, opt()); });
    daily().new += V.words.length; save();
    V.phase = "done"; render();
  } else answer(t.g);
}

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
VIEWS.show = () => { const w = BY[V.key]; return `
  <div class="show"><button class="iconbtn" style="position:absolute;top:calc(10px + var(--safe-t));left:10px" data-act="back">✕</button>
    <div class="pic" style="width:110px;height:110px;font-size:64px">${pic(w)}</div>
    <div class="huge">${w.jp}</div>${w.kana !== w.jp ? `<div class="jp" style="font-size:22px;color:var(--ink2)">${w.kana}</div>` : ""}${ro(w)}<div class="ru">${w.ru}</div>
    <button class="speak" style="width:64px;height:64px;font-size:26px" data-act="say" data-arg="${w.key}">🔊</button>${extraHTML(w)}
    <div class="small muted">${SRS.STAGES[stage(w)]}</div></div>`; };

// ----- настройки -----
VIEWS.settings = () => {
  const s = S();
  const sw = (k, t, sub) => `<div class="set"><label>${t}${sub ? `<div class="small muted">${sub}</div>` : ""}</label><button class="switch ${s[k] ? "on" : ""}" data-act="toggle" data-arg="${k}"></button></div>`;
  const num = (k, t, opts, sub) => `<div class="set"><label>${t}${sub ? `<div class="small muted">${sub}</div>` : ""}</label><select data-set="${k}">${opts.map(o => `<option value="${o[0]}" ${String(s[k]) === String(o[0]) ? "selected" : ""}>${o[1]}</option>`).join("")}</select></div>`;
  const n = a => a.map(x => [x, x]);
  return `
  <h1>Настройки</h1>
  <h2>Профиль</h2>
  <div class="list"><button class="item" data-act="go" data-arg="profiles"><span class="avatar">${me().av}</span><span class="w"><b>${me().name}</b><div class="t">сменить или добавить ученика</div></span><span class="muted">›</span></button></div>
  <h2>Показ слов</h2>
  <div class="list">${num("romaji", "Латиница (ромадзи)", [["auto", "авто: пока слово новое"], ["always", "всегда"], ["never", "никогда"]], "в «авто» чтение пропадает, когда слово запомнилось")}
    ${num("optCount", "Вариантов ответа", [[4, "4"], [6, "6"], [8, "8"]], "больше вариантов — сильнее думаешь")}${sw("mic", "Повторять вслух в микрофон", "можно выключить, если неудобно говорить")}
    ${num("rate", "Скорость голоса", [[0.6, "медленно"], [0.75, "спокойно"], [0.85, "обычно"], [1, "быстро"]])}
    <div class="set"><label>Проверить голос</label><button class="speak" data-act="sayTest">🔊</button></div></div>
  <h2>Нагрузка</h2>
  <div class="list">${num("newPerDay", "Новых слов в день", n([5, 10, 15, 20, 30, 40, 60]))}${num("lessonSize", "Слов в одном уроке", n([4, 5, 6, 8, 10]))}
    ${num("revPerDay", "Повторений в день, максимум", n([50, 100, 150, 200, 300, 500]))}
    ${num("maxInterval", "Самый длинный перерыв", [[7, "неделя"], [14, "2 недели"], [21, "3 недели"], [30, "месяц"], [90, "3 месяца"]], "пока путешествуешь, лучше короче")}
    ${num("retention", "Цель запоминания", [[0.85, "85% — меньше повторений"], [0.9, "90% — баланс"], [0.95, "95% — надёжнее"]])}</div>
  <h2>Данные</h2>
  <div class="list"><button class="item" data-act="export">💾 <span class="w">Сохранить прогресс в файл</span></button>
    <label class="item">📂 <span class="w">Восстановить из файла</span><input type="file" accept=".json,application/json" id="imp" hidden></label>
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
  sayEx: k => say({ key: "_ex", kana: EXTRAS[k][1] }),
  revealRo: k => { V.reveal = k; render(); },
  openTopic: id => go("topic", { id }),
  pickProfile: id => { pid = id; LS.set("jp:current", pid); loadProfile(); go("home"); },
  addProfile: () => {
    const name = (document.getElementById("pname").value || "").trim();
    if (!name) { toast("Впиши имя"); return; }
    const p = { id: "p" + Date.now().toString(36), name, av: AVATARS[profiles.length % AVATARS.length] };
    profiles.push(p); LS.set("jp:profiles", profiles); ACT.pickProfile(p.id);
  },
  startLesson: id => startLesson(id),
  forceLesson: id => startLesson(id, true),
  lessonIntro: () => { V.phase = "intro"; V.i = 0; V.sub = 0; render(); say(V.words[0]); },
  introReveal: () => { V.sub = 1; render(); say(V.words[V.i]); },
  introNext: () => {
    micReset(); V.open = null;
    if (V.i + 1 < V.words.length) { V.i++; V.sub = 0; render(); say(V.words[V.i]); return; }
    // проверка в три круга: услышать → понять, русский → японский, собрать из слогов (или прочитать)
    const pool = V.words.length >= 6 ? V.words : V.words.concat(TOPIC[V.tid].items);
    V.tasks = [...shuffle(V.words).map(w => makeTask("listen", w, pool)), ...shuffle(V.words).map(w => makeTask("ruJp", w, pool)),
      ...shuffle(V.words).map(w => makeTask(canBuild(w) ? "build" : "read", w, pool))];
    V.phase = "check"; V.i = 0; render(); say(V.tasks[0].w);
  },
  pick: k => { const t = curTask(); if (!t || t.done) return; t.picked = k; settle(t, k === t.w.key ? 3 : 1); },
  tile: id => { const t = curTask(); const x = t.tiles.find(x => x.id === +id); if (x && !t.built.includes(x)) { t.built.push(x); render(); } },
  unbuild: id => { const t = curTask(); t.built = t.built.filter(x => x.id !== +id); render(); },
  buildCheck: () => { const t = curTask(); if (!t.built.length) { toast("Собери слово из слогов"); return; } settle(t, t.built.map(x => x.k).join("") === t.target.map(x => x.k).join("") ? 3 : 1); },
  typeCheck: () => {
    const t = curTask(), v = (document.getElementById("typein") || {}).value || "";
    if (!v.trim()) { toast("Напиши слово или нажми «Не помню»"); return; }
    t.input = v.trim(); settle(t, plain(v) === plain(t.w.ro) ? 3 : 1);
  },
  typeGiveUp: () => { const t = curTask(); t.input = ""; settle(t, 1); },
  typoOk: () => { const t = curTask(); t.g = 2; ACT.taskNext(); },
  taskNext: () => finishTask(),
  trainPick: scope => go("trainPick", { scope, from: view, fromData: V }),
  train: a => { const [scope, mode] = a.split("|"); startReview(scope, mode); },
  startReview: () => startReview(),
  reveal: () => { micStop(); const t = curTask(); t.revealed = true; V.open = null; render(); say(t.w); },
  grade: g => { const t = curTask(); t.g = +g; finishTask(); },
  quit: () => { if (view === "lesson" && V.phase !== "overview" && V.phase !== "done" && !confirm("Выйти из урока? Слова этого урока не сохранятся.")) return; go("home"); },
  micStart: () => micStart(), micStop: () => micStop(), micPlay: () => micPlay(),
  toggle: k => { S()[k] = !S()[k]; save(); render(); },
  export: () => {
    const data = { app: "jp-words", v: 1, profile: me(), data: P, at: new Date().toISOString() };
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: "application/json" }));
    a.download = `японский-${me().name}-${dayKey()}.json`; document.body.appendChild(a); a.click(); a.remove();
  },
  resetProgress: () => { if (!confirm(`Сбросить весь прогресс профиля «${me().name}»? Это нельзя отменить.`)) return; P.cards = {}; P.daily = {}; save(); toast("Прогресс сброшен"); go("home"); },
  deleteProfile: () => {
    if (!confirm(`Удалить профиль «${me().name}» со всем прогрессом? Это нельзя отменить.`)) return;
    LS.del("jp:p:" + pid); profiles = profiles.filter(p => p.id !== pid); LS.set("jp:profiles", profiles);
    pid = null; LS.del("jp:current"); go("profiles");
  },
};
document.addEventListener("click", e => {
  const b = e.target.closest("[data-act]"); if (!b) return;
  const f = ACT[b.dataset.act]; if (f) f(b.dataset.arg, b);
});
document.addEventListener("change", e => {
  const el = e.target;
  if (el.dataset.set) { const v = el.value; S()[el.dataset.set] = isNaN(+v) ? v : +v; save(); toast("Сохранено"); }
  if (el.id === "imp" && el.files[0]) {
    el.files[0].text().then(txt => {
      const d = JSON.parse(txt);
      if (d.app !== "jp-words" || !d.data || !d.data.cards) throw new Error();
      if (!confirm(`Заменить прогресс профиля «${me().name}» данными из файла (${Object.keys(d.data.cards).length} слов)?`)) return;
      P = d.data; P.settings = { ...DEFAULTS, ...P.settings }; save(); toast("Прогресс восстановлен"); go("home");
    }).catch(() => toast("Это не файл прогресса"));
  }
});
document.addEventListener("input", e => { if (e.target.id === "q") { V.q = e.target.value; paintDict(); } });
document.addEventListener("keydown", e => { if (e.key !== "Enter") return; if (e.target.id === "pname") ACT.addProfile(); if (e.target.id === "typein") ACT.typeCheck(); });

// ---------- старт ----------
if (pid && profiles.find(p => p.id === pid)) loadProfile();
render();
if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost")) navigator.serviceWorker.register("sw.js").catch(() => {});
