// Облако: вход через Google или почту и синхронизация прогресса (Firebase Auth + Firestore).
// Данные пользователя — документ users/{uid}: { json: весь прогресс профиля, name, av, updated }.
// Без интернета приложение работает как обычно; синхронизация догоняет, когда связь появится.
"use strict";
const CLOUD = { ready: false, user: null, fb: null, syncedAt: 0, busy: false, err: "", timer: null };
const FBV = "10.12.2";
const cloudOn = () => typeof FIREBASE_CONFIG !== "undefined" && !!FIREBASE_CONFIG;

async function cloudInit() {
  if (!cloudOn()) return;
  try {
    const [app, auth, fs] = await Promise.all([
      import(`https://www.gstatic.com/firebasejs/${FBV}/firebase-app.js`),
      import(`https://www.gstatic.com/firebasejs/${FBV}/firebase-auth.js`),
      import(`https://www.gstatic.com/firebasejs/${FBV}/firebase-firestore.js`),
    ]);
    const a = app.initializeApp(FIREBASE_CONFIG);
    const au = auth.getAuth(a);
    CLOUD.fb = { auth, fs, au, db: fs.getFirestore(a) };
    CLOUD.ready = true; CLOUD.err = "";
    auth.onAuthStateChanged(au, async u => {
      CLOUD.user = u;
      if (u) await cloudPull();
      render();
    });
    render();
  } catch (e) { CLOUD.err = "Нет связи с облаком — работаем без синхронизации"; }
}

// ----- слияние: по каждому слову берём более свежую запись, статистику — по максимуму -----
function mergeData(a, b) {
  if (!a) return b; if (!b) return a;
  const out = JSON.parse(JSON.stringify(a));
  for (const [k, cb] of Object.entries(b.cards || {})) {
    const ca = out.cards[k];
    if (!ca || (cb.last || 0) > (ca.last || 0) || ((cb.last || 0) === (ca.last || 0) && (cb.reps || 0) > (ca.reps || 0))) out.cards[k] = cb;
  }
  if (b.daily && b.daily.date === (out.daily || {}).date) { out.daily.new = Math.max(out.daily.new || 0, b.daily.new || 0); out.daily.rev = Math.max(out.daily.rev || 0, b.daily.rev || 0); }
  else if (b.daily && (!out.daily || !out.daily.date)) out.daily = b.daily;
  const sa = out.stats = out.stats || {}, sb = b.stats || {};
  sa.days = sa.days || {}; for (const [d, v] of Object.entries(sb.days || {})) { const x = sa.days[d] || { n: 0, ok: 0, nw: 0 }; sa.days[d] = { n: Math.max(x.n, v.n || 0), ok: Math.max(x.ok, v.ok || 0), nw: Math.max(x.nw || 0, v.nw || 0) }; }
  sa.types = sa.types || {}; for (const [t, v] of Object.entries(sb.types || {})) { if (!sa.types[t] || v[1] > sa.types[t][1]) sa.types[t] = v; }
  sa.conf = sa.conf || {}; for (const [k, m] of Object.entries(sb.conf || {})) { sa.conf[k] = sa.conf[k] || {}; for (const [o, n] of Object.entries(m)) sa.conf[k][o] = Math.max(sa.conf[k][o] || 0, n); }
  sa.blitzBest = Math.max(sa.blitzBest || 0, sb.blitzBest || 0);
  if ((b.settingsAt || 0) > (out.settingsAt || 0)) { out.settings = b.settings; out.settingsAt = b.settingsAt; }
  out.created = Math.min(out.created || Date.now(), b.created || Date.now());
  return out;
}

// профиль, привязанный к аккаунту: уже связанный или текущий (если ещё ни к кому не привязан)
function linkedProfile(u) {
  let p = profiles.find(x => x.uid === u.uid);
  if (!p) {
    const cur = profiles.find(x => x.id === pid);
    if (cur && !cur.uid) { cur.uid = u.uid; p = cur; }
    else { p = { id: "g" + u.uid.slice(0, 10), name: (u.displayName || u.email || "Я").split(" ")[0], av: AVATARS[profiles.length % AVATARS.length], uid: u.uid }; profiles.push(p); }
    LS.set("jp:profiles", profiles);
  }
  return p;
}
async function cloudPull() {
  const { fs, db } = CLOUD.fb, u = CLOUD.user;
  CLOUD.busy = true;
  try {
    const p = linkedProfile(u);
    const snap = await fs.getDoc(fs.doc(db, "users", u.uid));
    const local = LS.get("jp:p:" + p.id, null);
    const remote = snap.exists() ? JSON.parse(snap.data().json || "null") : null;
    const merged = mergeData(local, remote) || { cards: {}, settings: {}, daily: {}, created: Date.now() };
    LS.set("jp:p:" + p.id, merged);
    pid = p.id; LS.set("jp:current", pid); loadProfile();
    if (view === "profiles" || view === "login") view = "home";
    await cloudPush(true);
    CLOUD.err = "";
  } catch (e) { CLOUD.err = "Не удалось синхронизировать: " + (e.code || e.message); }
  CLOUD.busy = false;
}
async function cloudPush(now) {
  if (!CLOUD.ready || !CLOUD.user || !P) return;
  const p = me(); if (!p || p.uid !== CLOUD.user.uid) return;
  const go = async () => {
    try {
      const { fs, db } = CLOUD.fb;
      await fs.setDoc(fs.doc(db, "users", CLOUD.user.uid), { json: JSON.stringify(P), name: p.name, av: p.av, updated: Date.now() });
      CLOUD.syncedAt = Date.now(); CLOUD.err = "";
      const el = document.getElementById("syncstate"); if (el) el.textContent = syncText();
    } catch (e) { CLOUD.err = "Синхронизация отложена — нет связи"; }
  };
  clearTimeout(CLOUD.timer);
  if (now) return go();
  CLOUD.timer = setTimeout(go, 2500);                // не дёргаем облако на каждом ответе
}
function cloudSchedule() { cloudPush(false); }
document.addEventListener("visibilitychange", () => {
  if (!CLOUD.user) return;
  if (document.visibilityState === "hidden") cloudPush(true);   // свернул приложение — сразу сохранить в облако
  else cloudPull().then(render);                                // вернулся — подтянуть, вдруг занимался в другом месте
});
window.addEventListener("online", () => { if (CLOUD.user) cloudPull().then(render); });

const syncText = () => CLOUD.err ? CLOUD.err : CLOUD.syncedAt ? `Синхронизировано в ${new Date(CLOUD.syncedAt).toLocaleTimeString("ru", { hour: "2-digit", minute: "2-digit" })}` : "Синхронизация…";
const googleIcon = `<svg viewBox="0 0 48 48" width="20" height="20" style="vertical-align:-4px;margin-right:8px"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>`;

// блок на экране входа (профили)
function cloudLoginHTML() {
  if (!cloudOn()) return "";
  if (CLOUD.user) return `<div class="note">☁️ Вход выполнен: ${CLOUD.user.email || ""}</div>`;
  return `<div class="card center" style="margin-top:14px">
    <div class="small muted" style="margin-bottom:10px">Войди — и прогресс будет с тобой в любом браузере и на любом телефоне</div>
    <button class="btn ghost" data-act="googleIn">${googleIcon}Войти через Google</button>
    <button class="rohint" style="margin-top:8px" data-act="go" data-arg="login">или по почте и паролю</button>
    ${CLOUD.err ? `<div class="small muted" style="margin-top:6px">${CLOUD.err}</div>` : ""}</div>`;
}
// раздел в настройках
function cloudSettingsHTML() {
  if (!cloudOn()) return "";
  const u = CLOUD.user;
  return `<h2>Аккаунт и облако</h2><div class="list">
    ${u ? `<div class="set"><label>☁️ ${u.email || u.displayName}<div class="small muted" id="syncstate">${syncText()}</div></label></div>
      <button class="item" data-act="syncNow">🔄 <span class="w">Синхронизировать сейчас</span></button>
      <button class="item" data-act="signOut">🚪 <span class="w">Выйти из аккаунта</span><span class="small muted">прогресс останется и в облаке</span></button>`
    : `<button class="item" data-act="googleIn">${googleIcon}<span class="w">Войти через Google</span></button>
      <button class="item" data-act="go" data-arg="login">✉️ <span class="w">Войти по почте и паролю</span></button>
      ${CLOUD.err ? `<div class="set"><label class="small muted">${CLOUD.err}</label></div>` : ""}`}
  </div>`;
}
VIEWS.login = () => `
  <div class="top"><button class="iconbtn" data-act="go" data-arg="${P ? "settings" : "profiles"}">‹</button><div class="grow"><b>Вход по почте</b></div></div>
  <div class="card" style="margin-top:10px">
    <div class="small muted" style="margin-bottom:10px">Подходит, если вход через Google не открывается (бывает в приложении с иконки на iPhone). Аккаунт — тот же для всех браузеров.</div>
    <input id="lemail" class="search" type="email" autocomplete="email" placeholder="почта" style="margin-bottom:8px">
    <input id="lpass" class="search" type="password" autocomplete="current-password" placeholder="пароль (от 6 символов)">
    <div class="stack" style="margin-top:12px"><button class="btn red" data-act="emailIn">Войти</button><button class="btn ghost" data-act="emailUp">Создать аккаунт</button>
    <button class="rohint" data-act="emailReset">забыл пароль</button></div>
    ${V.err ? `<div class="note warn">${V.err}</div>` : ""}</div>`;

const authErr = e => ({
  "auth/invalid-credential": "Неверная почта или пароль", "auth/wrong-password": "Неверный пароль", "auth/user-not-found": "Такого аккаунта нет — нажми «Создать аккаунт»",
  "auth/email-already-in-use": "Такой аккаунт уже есть — нажми «Войти»", "auth/weak-password": "Пароль слишком короткий (нужно от 6 символов)",
  "auth/invalid-email": "Почта написана с ошибкой", "auth/popup-blocked": "Окно входа заблокировано — попробуй вход по почте",
  "auth/popup-closed-by-user": "Окно входа закрыто", "auth/network-request-failed": "Нет интернета", "auth/unauthorized-domain": "Домен не добавлен в Firebase (Authorized domains)",
}[e.code] || ("Ошибка входа: " + (e.code || e.message)));
const loginFields = () => [(document.getElementById("lemail") || {}).value || "", (document.getElementById("lpass") || {}).value || ""];
Object.assign(ACT, {
  googleIn: async () => {
    if (!CLOUD.ready) { toast(CLOUD.err || "Облако ещё загружается…"); return; }
    const { auth, au } = CLOUD.fb;
    try { await auth.signInWithPopup(au, new auth.GoogleAuthProvider()); toast("Вход выполнен"); }
    catch (e) { toast(authErr(e)); if (e.code !== "auth/popup-closed-by-user") go("login", { err: authErr(e) + ". Можно войти по почте." }); }
  },
  emailIn: async () => {
    if (!CLOUD.ready) { toast("Облако ещё загружается…"); return; }
    const [m, p] = loginFields(); const { auth, au } = CLOUD.fb;
    try { await auth.signInWithEmailAndPassword(au, m.trim(), p); toast("Вход выполнен"); } catch (e) { V.err = authErr(e); render(); }
  },
  emailUp: async () => {
    if (!CLOUD.ready) { toast("Облако ещё загружается…"); return; }
    const [m, p] = loginFields(); const { auth, au } = CLOUD.fb;
    try { await auth.createUserWithEmailAndPassword(au, m.trim(), p); toast("Аккаунт создан"); } catch (e) { V.err = authErr(e); render(); }
  },
  emailReset: async () => {
    const [m] = loginFields(); if (!m.trim()) { V.err = "Впиши почту — пришлём ссылку для нового пароля"; render(); return; }
    const { auth, au } = CLOUD.fb;
    try { await auth.sendPasswordResetEmail(au, m.trim()); V.err = "Письмо со ссылкой отправлено"; } catch (e) { V.err = authErr(e); } render();
  },
  syncNow: async () => { await cloudPull(); toast(CLOUD.err || "Синхронизировано"); render(); },
  signOut: async () => {
    if (!confirm("Выйти из аккаунта? Прогресс сохранится в облаке, при следующем входе вернётся.")) return;
    await cloudPush(true); await CLOUD.fb.auth.signOut(CLOUD.fb.au); toast("Вы вышли из аккаунта"); render();
  },
});
cloudInit();
