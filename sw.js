var CACHE = "player-hub-v58";
var FILES = ["./", "index.html", "styles.css?v=43", "stars.js?v=2", "ui-sound.js?v=1", "app.js?v=41", "sync.js?v=12", "games.js?v=6", "friends.js?v=9", "pushups.js?v=1", "weather.js?v=5", "notify.js?v=2", "calc.js?v=2", "memos.js?v=2", "dj-table.js?v=1", "music.js?v=6", "manifest.json?v=2", "icon-192.png?v=2", "icon-512.png?v=2", "apple-touch-icon.png?v=2", "favicon.png?v=2"];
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
  // The page itself always comes from the network first (so updates show right away); the saved copy is only for offline.
  if (e.request.mode === "navigate" || url.pathname.slice(-1) === "/" || /\/index\.html$/.test(url.pathname)) {
    e.respondWith(fetch(url.href, { cache: "no-cache", credentials: "same-origin" }).then(function (r) {
      if (r && r.ok) { var copy = r.clone(); caches.open(CACHE).then(function (c) { c.put("index.html", copy); }); }
      return r;
    }).catch(function () { return caches.match("index.html").then(function (m) { return m || caches.match("./"); }); }));
    return;
  }
  e.respondWith(caches.match(e.request, { ignoreSearch: false }).then(function (m) {
    var net = fetch(e.request).then(function (r) { if (r && r.ok) { var copy = r.clone(); caches.open(CACHE).then(function (c) { c.put(e.request, copy); }); } return r; });
    if (m) { net.catch(function () {}); return m; }
    return net.catch(function () { return e.request.mode === "navigate" ? caches.match("index.html") : Response.error(); });
  }));
});
// Tapping a reminder opens All in One (or brings it to the front)
self.addEventListener("notificationclick", function (e) {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (list) {
    for (var i = 0; i < list.length; i++) { if ("focus" in list[i]) return list[i].focus(); }
    return self.clients.openWindow ? self.clients.openWindow("./") : null;
  }));
});
