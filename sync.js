(function () {
  "use strict";

  // Public Firebase web config for the separate player-hub-live project (safe to be public; data is protected by Firestore rules)
  var firebaseConfig = {
    apiKey: "AIzaSyDSQyxjX_AIIOHQvIKE5lJ9UwA8OvKqAGc",
    authDomain: "player-hub-live.firebaseapp.com",
    projectId: "player-hub-live",
    storageBucket: "player-hub-live.firebasestorage.app",
    messagingSenderId: "452604113439",
    appId: "1:452604113439:web:cb00e2c2b7bffe11465b2a"
  };

  var $ = function (id) { return document.getElementById(id); };
  var app = null;
  var auth = null, db = null;
  var user = null;
  var unsub = null;
  var ready = false;
  var applying = false;
  var pushTimer = null, pushing = false, pushAgain = false;
  var lastPushed = "";
  var started = false;
  var mode = "signin";
  var userFns = [];

  function clone(o) { return JSON.parse(JSON.stringify(o == null ? null : o)); }
  function num(x) { return typeof x === "number" && isFinite(x) ? x : 0; }
  function canon(o) {
    if (Array.isArray(o)) return "[" + o.map(canon).join(",") + "]";
    if (o && typeof o === "object") return "{" + Object.keys(o).sort().map(function (k) { return JSON.stringify(k) + ":" + canon(o[k]); }).join(",") + "}";
    return JSON.stringify(o === undefined ? null : o);
  }

  // ---------------- data <-> records ----------------
  // A "bundle" = { data: {...synced fields...}, tombs: {...} }
  function syncedPart(st) {
    st = st || {};
    return {
      profile: { name: (st.profile && st.profile.name) || "", subtitle: (st.profile && st.profile.subtitle) || "", updatedAt: num(st.profile && st.profile.updatedAt) },
      banks: Array.isArray(st.banks) ? clone(st.banks) : [],
      goals: Array.isArray(st.goals) ? clone(st.goals) : [],
      tasks: Array.isArray(st.tasks) ? clone(st.tasks) : [],
      folders: Array.isArray(st.folders) ? clone(st.folders) : [],
      homeOrder: { order: st.homeOrder && Array.isArray(st.homeOrder.order) ? st.homeOrder.order.slice() : [], folders: st.homeOrder && st.homeOrder.folders && typeof st.homeOrder.folders === "object" ? clone(st.homeOrder.folders) : {}, updatedAt: num(st.homeOrder && st.homeOrder.updatedAt) },
      homeSides: { left: st.homeSides && Array.isArray(st.homeSides.left) ? st.homeSides.left.slice() : [], right: st.homeSides && Array.isArray(st.homeSides.right) ? st.homeSides.right.slice() : [], updatedAt: num(st.homeSides && st.homeSides.updatedAt) },
      places: Array.isArray(st.places) ? clone(st.places) : [],
      memos: Array.isArray(st.memos) ? clone(st.memos) : [],
      playlists: Array.isArray(st.playlists) ? clone(st.playlists) : [],
      links: Array.isArray(st.links) ? clone(st.links).map(function (l) { delete l.iconTried; return l; }) : [],
      chips: { balance: st.chips && isFinite(Number(st.chips.balance)) ? Number(st.chips.balance) : 500, updatedAt: num(st.chips && st.chips.updatedAt), settled: (st.chips && st.chips.settled) || "", lastDaily: (st.chips && st.chips.lastDaily) || "" },
      done: st.done && typeof st.done === "object" ? clone(st.done) : {},
      doneAt: st.doneAt && typeof st.doneAt === "object" ? clone(st.doneAt) : {},
      days: st.days && typeof st.days === "object" ? clone(st.days) : {}
    };
  }
  function localBundle() {
    var m = app.getMeta();
    return { data: syncedPart(app.getState()), tombs: clone(m.tombs || {}) };
  }
  function cloudBundle(snap) {
    if (!snap || !snap.exists) return { exists: false, data: syncedPart({}), tombs: {} };
    var d = snap.data() || {};
    return { exists: true, data: syncedPart(d.data || {}), tombs: d.tombs && typeof d.tombs === "object" ? clone(d.tombs) : {} };
  }
  function bundleCanon(b) { return canon({ data: b.data, tombs: b.tombs }); }

  function mergeTombs(a, b) {
    var out = {};
    [a || {}, b || {}].forEach(function (t) { Object.keys(t).forEach(function (k) { if (num(t[k]) > num(out[k])) out[k] = num(t[k]); }); });
    return out;
  }
  // merge a list of records with ids; returns merged list (order: primary side first, then extras from the other side)
  function mergeList(L, C, prefix, tombs, primaryIsCloud) {
    var lm = {}, cm = {};
    (L || []).forEach(function (x, i) { if (x && x.id) lm[x.id] = { x: x, i: i }; });
    (C || []).forEach(function (x, i) { if (x && x.id) cm[x.id] = { x: x, i: i }; });
    var first = primaryIsCloud ? C : L, second = primaryIsCloud ? L : C;
    var order = [], seen = {};
    (first || []).forEach(function (x) { if (x && x.id && !seen[x.id]) { seen[x.id] = 1; order.push(x.id); } });
    (second || []).forEach(function (x) { if (x && x.id && !seen[x.id]) { seen[x.id] = 1; order.push(x.id); } });
    var out = [];
    order.forEach(function (id) {
      var l = lm[id], c = cm[id], win;
      if (l && c) win = num(c.x.updatedAt) > num(l.x.updatedAt) ? c.x : l.x;
      else win = l ? l.x : c.x;
      var t = num(tombs[prefix + id]);
      if (t && t >= num(win.updatedAt)) return;
      out.push(win);
    });
    return out;
  }
  function flattenDays(days) {
    var map = {};
    Object.keys(days || {}).forEach(function (k) {
      (Array.isArray(days[k]) ? days[k] : []).forEach(function (n, i) { if (n && n.id) map[n.id] = { date: k, n: n, i: i }; });
    });
    return map;
  }
  function mergeDays(L, C, tombs, primaryIsCloud) {
    var lm = flattenDays(L), cm = flattenDays(C);
    var out = [];
    var ids = {};
    Object.keys(lm).forEach(function (id) { ids[id] = 1; });
    Object.keys(cm).forEach(function (id) { ids[id] = 1; });
    Object.keys(ids).forEach(function (id) {
      var l = lm[id], c = cm[id], win;
      if (l && c) win = num(c.n.updatedAt) > num(l.n.updatedAt) ? c : l;
      else win = l || c;
      var t = num(tombs["note:" + id]);
      if (t && t >= num(win.n.updatedAt)) return;
      var side = (win === l) === !primaryIsCloud ? 0 : 1; // 0 = primary side
      out.push({ id: id, date: win.date, n: win.n, side: side, i: win.i });
    });
    out.sort(function (a, b) { if (a.date !== b.date) return a.date < b.date ? -1 : 1; if (a.side !== b.side) return a.side - b.side; return a.i - b.i; });
    var days = {};
    out.forEach(function (p) { (days[p.date] = days[p.date] || []).push(p.n); });
    return days;
  }
  function doneKeys(d) {
    var out = {};
    Object.keys(d.done || {}).forEach(function (k) { (Array.isArray(d.done[k]) ? d.done[k] : []).forEach(function (id) { out["done:" + k + ":" + id] = num((d.doneAt || {})["done:" + k + ":" + id]); }); });
    return out;
  }
  function mergeDone(L, C, tombs) {
    var l = doneKeys(L), c = doneKeys(C);
    var keys = {}, done = {}, doneAt = {};
    Object.keys(l).forEach(function (k) { keys[k] = 1; });
    Object.keys(c).forEach(function (k) { keys[k] = 1; });
    Object.keys(keys).forEach(function (k) {
      var checkedAt = Math.max(k in l ? l[k] : -1, k in c ? c[k] : -1);
      var t = num(tombs[k]);
      if (t && t > checkedAt) return; // unchecked later
      var parts = k.split(":"); // done:YYYY-MM-DD:taskId
      var date = parts[1], id = parts.slice(2).join(":");
      (done[date] = done[date] || []).push(id);
      if (checkedAt > 0) doneAt[k] = checkedAt;
    });
    Object.keys(done).forEach(function (d) { done[d].sort(); });
    return { done: done, doneAt: doneAt };
  }
  // Newer updatedAt wins for the same record; records only on one side are kept; deletions win if newer than the record.
  function mergeBundles(local, cloud, primaryIsCloud) {
    var tombs = mergeTombs(local.tombs, cloud.tombs);
    var lp = local.data.profile, cp = cloud.data.profile;
    var profile = num(cp.updatedAt) > num(lp.updatedAt) ? cp : lp;
    var dd = mergeDone(local.data, cloud.data, tombs);
    return {
      data: {
        profile: profile,
        banks: mergeList(local.data.banks, cloud.data.banks, "bank:", tombs, primaryIsCloud),
        goals: mergeList(local.data.goals, cloud.data.goals, "goal:", tombs, primaryIsCloud),
        tasks: mergeList(local.data.tasks, cloud.data.tasks, "task:", tombs, primaryIsCloud),
        folders: mergeList(local.data.folders, cloud.data.folders, "folder:", tombs, primaryIsCloud),
        homeOrder: num(cloud.data.homeOrder.updatedAt) > num(local.data.homeOrder.updatedAt) ? cloud.data.homeOrder : local.data.homeOrder,
        homeSides: num(cloud.data.homeSides.updatedAt) > num(local.data.homeSides.updatedAt) ? cloud.data.homeSides : local.data.homeSides,
        links: mergeList(local.data.links, cloud.data.links, "link:", tombs, primaryIsCloud),
        places: mergeList(local.data.places, cloud.data.places, "place:", tombs, primaryIsCloud),
        memos: mergeList(local.data.memos, cloud.data.memos, "memo:", tombs, primaryIsCloud),
        playlists: mergeList(local.data.playlists, cloud.data.playlists, "playlist:", tombs, primaryIsCloud),
        chips: num(cloud.data.chips.updatedAt) > num(local.data.chips.updatedAt) ? cloud.data.chips : local.data.chips,
        done: dd.done, doneAt: dd.doneAt,
        days: mergeDays(local.data.days, cloud.data.days, tombs, primaryIsCloud)
      },
      tombs: tombs
    };
  }

  function applyBundle(b) {
    applying = true;
    try {
      app.applyState(b.data);
      var m = app.getMeta();
      m.tombs = b.tombs;
      app.saveMeta();
      app.refresh();
    } finally { applying = false; }
  }
  function docRef() { return db.collection("users").doc(user.uid); }

  // ---------------- status pill ----------------
  function setStatus(kind) {
    var pill = $("syncPill");
    if (!pill) return;
    if (!user) { pill.hidden = true; return; }
    pill.hidden = false;
    pill.className = "syncpill " + kind;
    pill.textContent = kind === "synced" ? "Synced" : kind === "saving" ? "Saving\u2026" : kind === "offline" ? "Offline" : "Sync error";
  }

  // ---------------- upload ----------------
  function schedulePush(delay) {
    if (!user || !ready) return;
    clearTimeout(pushTimer);
    setStatus("saving");
    pushTimer = setTimeout(push, delay == null ? 600 : delay);
  }
  function push() {
    if (!user || !ready) return;
    if (pushing) { pushAgain = true; return; }
    if (bundleCanon(localBundle()) === lastPushed) { setStatus(navigator.onLine === false ? "offline" : "synced"); return; }
    pushing = true;
    var ref = docRef(), uidAtStart = user.uid;
    db.runTransaction(function (tx) {
      return tx.get(ref).then(function (snap) {
        var cloud = cloudBundle(snap);
        var mg = mergeBundles(localBundle(), cloud, false);
        var out = { email: user.email || "", data: mg.data, tombs: mg.tombs, updatedAt: Date.now() };
        // keep what the Points page saves in the same account record
        var prev = snap.exists ? snap.data() : null;
        if (prev && prev.points !== undefined) out.points = prev.points;
        tx.set(ref, out);
        return mg;
      });
    }).then(function (mg) {
      pushing = false;
      if (!user || user.uid !== uidAtStart) return;
      var mc = bundleCanon(mg);
      if (mc !== bundleCanon(localBundle())) applyBundle(mg);
      lastPushed = mc;
      setStatus("synced");
      if (pushAgain) { pushAgain = false; schedulePush(300); }
    }).catch(function (err) {
      pushing = false;
      console.warn("All in One sync upload failed:", err && err.code ? err.code : err);
      setStatus(navigator.onLine === false || (err && err.code === "unavailable") ? "offline" : "error");
    });
  }

  // ---------------- download (realtime) ----------------
  var cloudPoints = null; // what the Points page saved in this account, for the home Points widget
  function handleSnapshot(snap) {
    if (!user) return;
    try {
      var pd = snap.exists ? snap.data().points : null;
      if (pd && typeof pd === "object" && JSON.stringify(pd) !== JSON.stringify(cloudPoints)) {
        cloudPoints = pd;
        if (window.PlayerHub && window.PlayerHub.refreshHome) window.PlayerHub.refreshHome();
      }
    } catch (e) {}
    if (snap.metadata && snap.metadata.hasPendingWrites) return;
    var cloud = cloudBundle(snap);
    var m = app.getMeta();
    if (!ready) {
      // first snapshot for this sign-in: merge local + cloud so nothing saved on this device is lost
      var mg = mergeBundles(localBundle(), cloud, false);
      applyBundle(mg);
      m = app.getMeta();
      m.merged[user.uid] = true;
      app.saveMeta();
      ready = true;
      lastPushed = cloud.exists ? bundleCanon(cloud) : "";
      if (bundleCanon(localBundle()) !== lastPushed) schedulePush(50); else setStatus("synced");
      return;
    }
    var mg2 = mergeBundles(localBundle(), cloud, true);
    applyBundle(mg2);
    if (cloud.exists) lastPushed = bundleCanon(cloud);
    if (bundleCanon(localBundle()) !== lastPushed) schedulePush(300);
    else setStatus(snap.metadata && snap.metadata.fromCache && navigator.onLine === false ? "offline" : "synced");
  }
  function listen() {
    stopListen();
    ready = false;
    setStatus("saving");
    unsub = docRef().onSnapshot({ includeMetadataChanges: true }, handleSnapshot, function (err) {
      console.warn("All in One sync listen failed:", err && err.code ? err.code : err);
      setStatus("error");
    });
  }
  function stopListen() { if (unsub) { try { unsub(); } catch (e) {} unsub = null; } }

  // ---------------- account switching on one device ----------------
  function prepareForUser(u) {
    var m = app.getMeta();
    if (m.owner && m.owner !== u.uid) {
      // another account used this device: keep its data aside, never upload it to this account
      m.stash[m.owner] = { state: clone(app.getState()), tombs: clone(m.tombs) };
      var mine = m.stash[u.uid];
      m.tombs = {};
      applying = true;
      if (mine) { app.applyState(mine.state || {}); m.tombs = mine.tombs || {}; delete m.stash[u.uid]; }
      else app.applyState({});
      applying = false;
      app.refresh();
    } else if (!m.owner && m.stash[u.uid]) {
      var s2 = m.stash[u.uid];
      applying = true; app.applyState(s2.state || {}); applying = false;
      m.tombs = s2.tombs || {};
      delete m.stash[u.uid];
      app.refresh();
    }
    m.owner = u.uid;
    app.saveMeta();
  }

  // ---------------- UI ----------------
  function renderAuthUI() {
    var signInBtn = $("syncBtn"), acct = $("acctBtn");
    if (!signInBtn) return;
    signInBtn.hidden = !!user;
    acct.hidden = !user;
    if (!user) $("syncPill").hidden = true;
    if (user) $("acctEmail").textContent = user.email || "";
  }
  function openAuth(which) {
    $("authScrim").hidden = false;
    if (which === "account") { $("authModal").hidden = true; $("acctModal").hidden = false; }
    else {
      setMode(which === "create" ? "create" : "signin");
      $("acctModal").hidden = true; $("authModal").hidden = false;
      setTimeout(function () { $("authEmail").focus({ preventScroll: true }); }, 80);
    }
  }
  function closeModals() {
    $("authScrim").hidden = true; $("authModal").hidden = true; $("acctModal").hidden = true;
    showErr("");
  }
  function setMode(md) {
    mode = md;
    $("authTitle").textContent = md === "create" ? "Create Account" : "Sign In";
    $("authSub").textContent = md === "create"
      ? "Create an account once, then sign in on your laptop and phone to keep everything in sync."
      : "Sign in to sync All in One between your laptop and phone.";
    $("authSubmit").textContent = md === "create" ? "Create Account" : "Sign In";
    $("authSwitchText").textContent = md === "create" ? "Already have an account?" : "New here?";
    $("authSwitch").textContent = md === "create" ? "Sign In" : "Create Account";
    $("authPassword").setAttribute("autocomplete", md === "create" ? "new-password" : "current-password");
    showErr("");
  }
  function showErr(msg) { var e = $("authErr"); e.textContent = msg || ""; e.hidden = !msg; }
  function friendlyError(err) {
    var c = (err && err.code) || "";
    if (c.indexOf("invalid-email") >= 0) return "Please enter a valid email address.";
    if (c.indexOf("missing-password") >= 0) return "Please enter your password.";
    if (c.indexOf("weak-password") >= 0) return "Password should be at least 6 characters.";
    if (c.indexOf("email-already-in-use") >= 0) return "That email already has an account. Try signing in instead.";
    if (c.indexOf("wrong-password") >= 0 || c.indexOf("user-not-found") >= 0 || c.indexOf("invalid-credential") >= 0 || c.indexOf("invalid-login") >= 0) return "Email or password is incorrect.";
    if (c.indexOf("too-many-requests") >= 0) return "Too many tries. Please wait a bit and try again.";
    if (c.indexOf("network") >= 0) return "Network problem. Check your connection and try again.";
    if (c.indexOf("operation-not-allowed") >= 0) return "Email sign-in is not enabled yet.";
    return (err && err.message) || "Something went wrong. Please try again.";
  }
  function bindUI() {
    $("syncBtn").addEventListener("click", function () {
      if (!auth) { app.toast("Sync is unavailable right now (offline?). Your data is still saved on this device."); return; }
      openAuth("signin");
    });
    $("acctBtn").addEventListener("click", function () { openAuth("account"); });
    $("authClose").addEventListener("click", closeModals);
    $("acctClose").addEventListener("click", closeModals);
    $("authScrim").addEventListener("click", closeModals);
    $("authSwitch").addEventListener("click", function () { setMode(mode === "create" ? "signin" : "create"); });
    $("authForm").addEventListener("submit", function (e) {
      e.preventDefault();
      if (!auth) return;
      var email = $("authEmail").value.trim(), pw = $("authPassword").value;
      if (!email) return showErr("Please enter your email address.");
      if (!pw) return showErr("Please enter your password.");
      var btn = $("authSubmit"); btn.disabled = true; showErr("");
      var p = mode === "create" ? auth.createUserWithEmailAndPassword(email, pw) : auth.signInWithEmailAndPassword(email, pw);
      p.then(function () {
        btn.disabled = false; $("authPassword").value = ""; closeModals();
        app.toast(mode === "create" ? "Account created \u2014 syncing" : "Signed in \u2014 syncing");
      }).catch(function (err) { btn.disabled = false; showErr(friendlyError(err)); });
    });
    $("signOutBtn").addEventListener("click", function () {
      if (!auth) return;
      clearTimeout(pushTimer);
      var fin = function () {
        var m = app.getMeta();
        // after sign out, keep a local copy on this device; remember which account it belongs to
        auth.signOut().then(function () { closeModals(); app.toast("Signed out \u2014 data stays on this device"); });
        void m;
      };
      if (user && ready && bundleCanon(localBundle()) !== lastPushed) { push(); setTimeout(fin, 900); } else fin();
    });
    window.addEventListener("online", function () { if (user && ready) schedulePush(200); });
    window.addEventListener("offline", function () { if (user) setStatus("offline"); });
  }

  function start() {
    if (started) return;
    app = window.PlayerHub;
    if (!app) return;
    started = true;
    bindUI();
    renderAuthUI();
    if (!window.firebase || !firebase.auth || !firebase.firestore) return; // SDK unavailable: app still works locally
    try {
      if (!firebase.apps.length) firebase.initializeApp(firebaseConfig);
      auth = firebase.auth();
      db = firebase.firestore();
    } catch (e) { console.warn("Firebase init failed", e); return; }
    auth.onAuthStateChanged(function (u) {
      stopListen();
      user = u || null;
      ready = false;
      lastPushed = "";
      if (user) { prepareForUser(user); renderAuthUI(); listen(); }
      else renderAuthUI();
      userFns.forEach(function (fn) { try { fn(user); } catch (e) { console.warn(e); } });
    });
  }

  window.PlayerHubSync = {
    start: start,
    points: function () { return user ? cloudPoints : null; },
    // change one Points app's points from the home widget; saved the same way the Points page saves (newest change wins)
    setPoints: function (appId, newPoints) {
      if (!user || !db) return Promise.reject({ code: "signed-out" });
      var ref = docRef();
      return db.runTransaction(function (tx) {
        return tx.get(ref).then(function (snap) {
          var pd = snap.exists ? snap.data().points : null;
          if (!pd || !Array.isArray(pd.apps)) throw { code: "no-points" };
          var a = null;
          for (var i = 0; i < pd.apps.length; i++) if (pd.apps[i] && String(pd.apps[i].id) === String(appId)) a = pd.apps[i];
          if (!a) throw { code: "no-app" };
          a.points = newPoints;
          a.u = Math.max(Date.now(), (Number(a.u) || 0) + 1);
          pd.updatedAt = Date.now();
          tx.update(ref, { points: pd });
          return JSON.parse(JSON.stringify(pd));
        });
      }).then(function (pd) { cloudPoints = pd; return pd; });
    },
    onLocalChange: function () { if (applying) return; if (user && ready) schedulePush(); },
    _state: function () { return { uid: user && user.uid, ready: ready }; },
    // shared Firebase handles for the Games and Friends sections
    fb: function () { return { db: db, user: user }; },
    onUser: function (fn) { userFns.push(fn); if (auth) fn(user); },
    openSignIn: function () { if (!auth) { app.toast("Sign in is unavailable right now (offline?)."); return; } openAuth("signin"); }
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", function () { start(); });
  else start();
})();
