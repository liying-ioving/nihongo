// Офлайн: всё приложение кэшируется на телефоне. При изменении файлов поднимать VERSION.
const VERSION = "jp-v21";
const MEDIA = "jp-media";   // картинки и звук — отдельный кэш, не стирается при обновлении версии
const FILES = ["./", "index.html", "style.css", "words.js", "images.js", "extras.js", "srs.js", "config.js", "app.js", "cloud.js", "manifest.webmanifest",
  "icons/icon-180.png", "splash/sun.webp", "splash/fuji.webp", "splash/pine.webp", "bg/ink_red.webp", "bg/pink_pagoda.webp", "bg/ink_pine.webp", "bg/bridge.webp", "icons/icon-192.png", "icons/icon-512.png"];
try { importScripts("images.js"); } catch (e) {}
const IMAGE_LIST = () => (typeof IMAGES !== "undefined" ? Object.values(IMAGES) : []);
// докачать все картинки заранее, чтобы без интернета были все; по одной, ошибки не мешают установке
async function warmMedia() {
  const c = await caches.open(MEDIA);
  const want = new Set(IMAGE_LIST().map(p => new URL(p, self.registration.scope).href));
  for (const req of await c.keys()) if (/\/img\//.test(req.url) && !want.has(req.url)) await c.delete(req);  // старые версии картинок
  for (const p of IMAGE_LIST()) {
    if (!(await c.match(p))) { try { await c.add(p); } catch (e) {} }
  }
}
self.addEventListener("install", e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION && k !== MEDIA).map(k => caches.delete(k))))
    .then(() => self.clients.claim()).then(warmMedia));
});
// Сначала сеть (чтобы обновления приходили сразу), без сети — из кэша. Картинки и звук — сначала из кэша.
self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  // сначала из памяти — только то, что не меняется под тем же именем (акварели слов с отпечатком, звук);
  // фоны, заставка, иконки — из сети, без сети — из кэша
  const media = /\/img\/.+\.webp$|\.(mp3|m4a)$/i.test(url.pathname);
  if (media) {
    e.respondWith(caches.match(e.request).then(r => r || fetch(e.request).then(res => {
      const copy = res.clone(); caches.open(MEDIA).then(c => c.put(e.request, copy)); return res;
    })));
    return;
  }
  // сверяемся с сервером каждый раз (без 10-минутного кэша GitHub), без сети — из кэша
  e.respondWith(fetch(e.request, { cache: "no-cache" }).then(res => {
    const copy = res.clone(); caches.open(VERSION).then(c => c.put(e.request, copy)); return res;
  }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
