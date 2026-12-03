/* واحة النور: عامل الخدمة. عند تغيير index.html ارفع رقم VERSION ليصل التحديث للمستخدمين */
const VERSION = "v9";
const SHELL = "kahf-shell-" + VERSION, FONTS = "kahf-fonts-v1", AUDIO = "kahf-audio-v1";
const FILES = ["./", "index.html", "manifest.webmanifest", "icon-192.png", "icon-512.png", "icon-maskable-512.png"];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(SHELL).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith("kahf-shell-") && k !== SHELL).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

/* تقديم جزء من الملف عند طلب Range (يحتاجه المشغّل، خصوصاً في سفاري) */
async function ranged(req, res) {
  const h = req.headers.get("range");
  if (!h || res.type === "opaque" || res.status !== 200) return res;
  const buf = await res.arrayBuffer(), m = /bytes=(\d*)-(\d*)/.exec(h);
  if (!m) return res;
  let start = m[1] === "" ? Math.max(0, buf.byteLength - +m[2]) : +m[1];
  let end = m[1] === "" || m[2] === "" ? buf.byteLength - 1 : Math.min(+m[2], buf.byteLength - 1);
  if (start > end || start >= buf.byteLength) return new Response(null, { status: 416, headers: { "Content-Range": "bytes */" + buf.byteLength } });
  return new Response(buf.slice(start, end + 1), { status: 206, statusText: "Partial Content", headers: {
    "Content-Type": res.headers.get("Content-Type") || "audio/mpeg",
    "Content-Range": "bytes " + start + "-" + end + "/" + buf.byteLength,
    "Content-Length": String(end - start + 1), "Accept-Ranges": "bytes" } });
}

self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  /* الصوت: من الحفظ على الجهاز إن وُجد، وإلا من الشبكة */
  if (/\.mp3$/i.test(url.pathname)) {
    e.respondWith((async () => {
      const c = await caches.open(AUDIO);
      const hit = await c.match(req.url);
      if (hit) return ranged(req, hit);
      if (url.origin === location.origin) {            // مجلد audio المحلي: يُحفظ عند أول تشغيل
        const net = await fetch(req.url);
        if (net.ok) { c.put(req.url, net.clone()); return ranged(req, net); }
        return net;
      }
      return fetch(req);
    })());
    return;
  }

  /* الخطوط: تُخزَّن بعد أول استعمال */
  if (url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com") {
    e.respondWith(caches.open(FONTS).then(async c => {
      const hit = await c.match(req);
      const net = fetch(req).then(r => { if (r.ok || r.type === "opaque") c.put(req, r.clone()); return r; }).catch(() => hit);
      return hit || net;
    }));
    return;
  }

  /* الصفحة وملفاتها: الشبكة أولاً (لوصول التحديثات) ثم الحفظ عند انقطاع الاتصال */
  if (url.origin === location.origin) {
    e.respondWith(fetch(req).then(r => {
      if (r.ok) { const copy = r.clone(); caches.open(SHELL).then(c => c.put(req, copy)); }
      return r;
    }).catch(() => caches.match(req, { ignoreSearch: true }).then(r => r || (req.mode === "navigate" ? caches.match("index.html") : Response.error()))));
  }
});
