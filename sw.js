var CACHE = "player-hub-v5";
var FILES = ["./", "index.html", "styles.css?v=3", "app.js?v=4", "sync.js?v=3", "games.js?v=1", "friends.js?v=1", "manifest.json", "icon-192.png", "icon-512.png", "apple-touch-icon.png", "favicon.png"];
self.addEventListener("install", function (e) { e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(FILES.concat(["https://www.gstatic.com/firebasejs/12.6.0/firebase-app-compat.js", "https://www.gstatic.com/firebasejs/12.6.0/firebase-auth-compat.js", "https://www.gstatic.com/firebasejs/12.6.0/firebase-firestore-compat.js"].map(function (u) { return new Request(u, { mode: "no-cors" }); }))).catch(function () { return c.addAll(FILES); }); }).then(function () { return self.skipWaiting(); })); });
self.addEventListener("activate", function (e) { e.waitUntil(caches.keys().then(function (ks) { return Promise.all(ks.filter(function (k) { return k.indexOf("player-hub-") === 0 && k !== CACHE; }).map(function (k) { return caches.delete(k); })); }).then(function () { return self.clients.claim(); })); });
self.addEventListener("fetch", function (e) {
  if (e.request.method !== "GET") return;
  var url = new URL(e.request.url);
  if (url.origin !== location.origin) {
    if (url.hostname === "www.gstatic.com") {
      e.respondWith(caches.match(e.request).then(function (m) { return m || fetch(e.request).then(function (r) { var copy = r.clone(); caches.open(CACHE).then(function (c) { c.put(e.request, copy); }); return r; }); }));
    }
    return;
  }
  e.respondWith(caches.match(e.request, { ignoreSearch: false }).then(function (m) {
    var net = fetch(e.request).then(function (r) { if (r && r.ok) { var copy = r.clone(); caches.open(CACHE).then(function (c) { c.put(e.request, copy); }); } return r; });
    if (m) { net.catch(function () {}); return m; }
    return net.catch(function () { return e.request.mode === "navigate" ? caches.match("index.html") : Response.error(); });
  }));
});
