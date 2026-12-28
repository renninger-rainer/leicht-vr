/* LEICHT Ankleide App: entschlüsselt die Dateien aus enc/ und hält sie für den Betrieb ohne Netz bereit.
   Immer zuerst das Netz, so kommt jede neue Fassung beim nächsten Start an. */
const BASE = new URL('./', self.registration.scope).pathname, LAGER = 'leicht-ankleide-app';
const OFFEN = new Set(['', 'index.html', 'sw.js', 'schluessel.json', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'apple-touch-icon.png']);
const CDN = ['cdnjs.cloudflare.com', 'cdn.jsdelivr.net'];
const TYP = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', json: 'application/json', webp: 'image/webp', png: 'image/png', jpg: 'image/jpeg', svg: 'image/svg+xml' };
let sitz = null;
const idb = () => new Promise((res, rej) => { const r = indexedDB.open('leicht-app', 1); r.onupgradeneeded = () => r.result.createObjectStore('k'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
async function sitzung() {
  if (sitz && sitz.bis > Date.now()) return sitz;
  sitz = null;
  try { const db = await idb(); const s = await new Promise(res => { const t = db.transaction('k').objectStore('k').get('sitzung'); t.onsuccess = () => res(t.result || null); t.onerror = () => res(null); });
    if (s && s.bis > Date.now() && s.K) sitz = s; } catch (e) { }
  return sitz;
}
/* Netz zuerst, sonst der zuletzt geladene Stand */
async function holen(url, opt) {
  const c = await caches.open(LAGER);
  try { const r = await fetch(url, opt); if (r.ok || r.type === 'opaque') c.put(url, r.clone()); return r; }
  catch (e) { const alt = await c.match(url); if (alt) return alt; throw e; }
}
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(LAGER).then(c => c.addAll([BASE, BASE + 'manifest.webmanifest', BASE + 'icon-192.png'])).catch(() => { })); });
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('message', e => { if (e.data === 'neu') sitz = null; });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (CDN.includes(u.hostname)) { e.respondWith(caches.match(e.request.url).then(r => r || holen(e.request.url, { mode: 'cors' }))); return; }
  if (u.origin !== location.origin || !u.pathname.startsWith(BASE)) return;
  const rel = decodeURIComponent(u.pathname.slice(BASE.length));
  if (rel.startsWith('enc/')) return;
  if (OFFEN.has(rel)) { e.respondWith(holen(BASE + rel, { cache: 'no-cache' })); return; }
  e.respondWith(liefern(e.request, u, rel));
});
async function liefern(req, u, rel) {
  const s = await sitzung();
  const anmelden = () => Response.redirect(BASE + '?weiter=' + encodeURIComponent(u.pathname + u.search), 302);
  if (!s) return req.mode === 'navigate' ? anmelden() : new Response('Nicht angemeldet', { status: 403 });
  let p = rel;
  if (p.endsWith('/')) p += 'index.html';
  else if (!/\.[a-z0-9]+$/i.test(p)) return Response.redirect(u.pathname + '/' + u.search, 301);
  const ext = (p.match(/\.([a-z0-9]+)$/i) || [, ''])[1].toLowerCase(), kopf = { 'Content-Type': TYP[ext] || 'application/octet-stream', 'Cache-Control': 'no-cache' };
  const preise = p === 'ankleide/preise.js', key = preise ? s.P : s.K;
  if (preise && !key) return new Response('', { headers: kopf });   // Kunden bekommen die Werte nicht
  const url = BASE + 'enc/' + p.split('/').map(encodeURIComponent).join('/');
  const klar = async r => { const buf = await r.arrayBuffer(); return crypto.subtle.decrypt({ name: 'AES-GCM', iv: buf.slice(0, 12) }, key, buf.slice(12)); };
  try {
    const r = await holen(url, { cache: 'no-cache' });
    if (!r.ok) return new Response('Nicht gefunden', { status: 404 });
    return new Response(await klar(r), { headers: kopf });
  } catch (e) { return req.mode === 'navigate' ? anmelden() : new Response('Nicht lesbar', { status: 403 }); }
}
