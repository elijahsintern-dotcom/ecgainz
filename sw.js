/* Offline use: keeps one complete copy of the app's own files on this device and serves the app from it.
   It never sees packs (IndexedDB) or progress (localStorage), and it leaves every other request alone.

   FILES is written by "npm run offline". Run that after changing, adding or removing any app file: a test fails until
   you do. Each file is stored under its own hash and is refused if its contents don't match, so a copy is always one
   whole version, never a mix of old and new.

   NEVER DELETE THIS FILE: browsers that already have it would stay on their old copy for good.
   To retire offline use, set OFF to true and publish. Every device then drops its copy and goes back to the website. */
const OFF = false;
const FILES = {
  "backup.js": "sha256-2cKXIBIxT9XFsiQ8kCCL8vqxf/pA913ZymV/qfn1eBs=",
  "calipers.js": "sha256-1SKg/IucZh+M8hhzeFuqzJEx0xdtIBszLuZfYpr4l+k=",
  "combos.js": "sha256-XZnag3tiblfNevMAvPXfAW+y+m+UJStxS7VBwxapAXA=",
  "fflate.min.js": "sha256-lzuCopW7KUbEwowIkRo+aKiCiJ0ZqyQlOLDNVdXD6Z4=",
  "findings.js": "sha256-lJCqpVdjZX6b7QtiGipXp+/iRtJncmp3ZqfnmvwMZqk=",
  "grid.js": "sha256-tU6X516V9PmobwxXaY8ryLvCWxDnc/G9VdChzcM2Udk=",
  "icons/apple-touch-icon.png": "sha256-KDiTsj0RZcftCpXwfcN2IOhuP7H54VZ5wMYuKsiz0e0=",
  "icons/icon-192.png": "sha256-5lq+4gln1wqCTlpMJObO1nWJBnrMJ0rl/4/oQKlrEOc=",
  "icons/icon-512.png": "sha256-0IdkpDK4yQ1vrgmmFhfABdAYeXEJNyqMKWTmkqj1ME0=",
  "icons/icon-maskable-512.png": "sha256-tsI8iQ9XppEGISPg38GlEAoRZQsYXtfDUvVF8HCRb3g=",
  "index.html": "sha256-sksgGDxtTsNnvbeNS6RbV4JqCBY6p+0O+1zby6/Qm6A=",
  "manifest.webmanifest": "sha256-ndtTJYc6SQrC2/5qyug1h+VmrHdEeSregJEkxpC/+VM=",
  "matcher.js": "sha256-TnaqxHCUjShAYm5Vc1+JsoBSJ3piI3lAnrkPwGa03ho=",
  "offline.js": "sha256-snZbenZGpQDhPEOIi/BU9+nFlrkn4PH2BRz6cGOJyzk=",
  "pack.js": "sha256-0VBbXFOpGXZBSvvVJXCIHwgOxHwNQ0DfIxGwWcJ+vf8=",
  "practice.js": "sha256-Sd72H9e3H/c+drZ22hCgTsxsThx/SkPd2yOW64+Plec=",
  "results.js": "sha256-m8UMj9CVonOoz5jKZhEkRAcJuCbDSTv1o37J84dYy8Y=",
  "roboto.woff2": "sha256-FATKNIvXXvg29N2LbyzHGUWGQtEjfDaClrL8ZS3KR9w=",
  "vendor/pdf.min.js": "sha256-W1eZ5vjGgGYyB6xbQu4U7tKkBvp69I9QwVTwwLFWaUY=",
  "vendor/pdf.worker.min.js": "sha256-/qvfMJdw7SS7oxpUZ4Ns3Iz2OccFryfVK1hbBBu4Uns=",
};
const CACHE = "ecgainz-app", HERE = new URL("./", self.location).href;
const keyFor = name => HERE + name + "?sha=" + encodeURIComponent(FILES[name]);

// Fetch only what this device doesn't already hold. If anything is missing or doesn't match, the install fails, the
// version in use stays as it was, and the page tries again later.
async function fill() {
  const cache = await caches.open(CACHE);
  await Promise.all(Object.keys(FILES).map(async name => {
    if (await cache.match(keyFor(name))) return;
    const r = await fetch(HERE + name, { cache: "no-cache", integrity: FILES[name], credentials: "same-origin" });
    if (!r.ok) throw new Error(name + ": " + r.status);
    await cache.put(keyFor(name), r);
  }));
}
// The new version is now the only one in use, so files that only older versions needed can go.
async function tidy() {
  const cache = await caches.open(CACHE), keep = new Set(Object.keys(FILES).map(keyFor));
  await Promise.all((await cache.keys()).filter(q => !keep.has(q.url)).map(q => cache.delete(q)));
}

self.addEventListener("install", e => { e.waitUntil(OFF ? self.skipWaiting() : fill()); });
self.addEventListener("activate", e => { e.waitUntil(OFF ? caches.delete(CACHE).then(() => self.registration.unregister()) : tidy()); });

self.addEventListener("fetch", e => {
  const q = e.request;
  if (OFF || q.method !== "GET" || !q.url.startsWith(HERE)) return;
  let name = q.url.slice(HERE.length).replace(/[?#].*$/, "");
  if (name === "" && q.mode === "navigate") name = "index.html";
  if (!Object.hasOwn(FILES, name)) return;
  // caches.match, not caches.open: opening would bring back an empty copy just after offline use is switched off.
  e.respondWith(caches.match(keyFor(name), { cacheName: CACHE }).catch(() => null).then(r => r || fetch(q)));
});

// The page asks for the new version to take over. That only happens when no other ECGainz tab is open, so two versions
// never run side by side on the same progress.
self.addEventListener("message", e => {
  if (!e.data || e.data.type !== "use-new-version") return;
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(all => {
    const others = all.filter(c => c.url.startsWith(HERE) && c.id !== (e.source && e.source.id)).length;
    if (e.ports[0]) e.ports[0].postMessage({ others });
    if (!others) return self.skipWaiting();
  }));
});
