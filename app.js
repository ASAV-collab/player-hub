(function () {
  "use strict";
  var KEY = "player_hub_v1";
  var $ = function (id) { return document.getElementById(id); };
  var UN = "\u2610", CK = "\u2705";
  var COLORS = [
    { name: "Yellow", dot: "#FFD84D", body: "#FFF7B2", head: "#F2E274", ink: "#222222" },
    { name: "Blue",   dot: "#60A5FA", body: "#CFE8FF", head: "#9ECDF7", ink: "#1B2A3A" },
    { name: "Green",  dot: "#4ADE80", body: "#D4F5C9", head: "#AEE39E", ink: "#1B2E1B" },
    { name: "Pink",   dot: "#F472B6", body: "#FFD6E7", head: "#F7B0CE", ink: "#3A1B2A" },
    { name: "Purple", dot: "#C084FC", body: "#E5D4FF", head: "#CAAEF7", ink: "#261B3A" },
    { name: "Orange", dot: "#FB923C", body: "#FFE0C2", head: "#FDBA74", ink: "#3A2410" }
  ];
  var MONTHS = ["January","February","March","April","May","June","July","August","September","October","November","December"];
  var DAYS = ["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"];

  // ---------- state ----------
  function fresh() {
    return { v: 1, theme: "space", themeV: 2, profile: { name: "", subtitle: "" }, banks: [], goals: [], tasks: [], folders: seedFolders(), links: [], places: [], memos: [], playlists: [], done: {}, days: {}, sound: true, chips: { balance: 500, updatedAt: 0, settled: "", lastDaily: "" }, homeOrder: { order: [], folders: {}, updatedAt: 0 }, homeSides: { left: [], right: [], updatedAt: 0 } };
  }
  // starter task folders (fixed ids so every device creates the same ones; updatedAt 1 so a deletion always wins)
  function seedFolders() {
    return [
      { id: "f-points", name: "Points", updatedAt: 1 },
      { id: "f-workout", name: "Workout", updatedAt: 1 },
      { id: "f-outdoors", name: "Outdoors", updatedAt: 1 }
    ];
  }
  var THEMES = [
    { id: "space",   name: "Space",   sub: "Stars + glass icons",   icons: "glass",   color: "#04050D" },
    { id: "nebula",  name: "Nebula",  sub: "Galaxy + neon icons",   icons: "neon",    color: "#08040F" },
    { id: "eclipse", name: "Eclipse", sub: "Black + dark icons",    icons: "dark",    color: "#000000" },
    { id: "dark",    name: "Classic", sub: "The original look",     icons: "classic", color: "#0B0F17" },
    { id: "light",   name: "Light",   sub: "Bright + classic icons", icons: "classic", color: "#F2F4F8" }
  ];
  var THEME_IDS = THEMES.map(function (t) { return t.id; });
  function themeOf(id) { return THEMES.filter(function (t) { return t.id === id; })[0] || THEMES[0]; }
  function iconStyle() { return document.documentElement.getAttribute("data-icons") || "classic"; }
  var state = fresh();
  function normalize(d) {
    var s = fresh();
    if (!d || typeof d !== "object") return s;
    if (THEME_IDS.indexOf(d.theme) >= 0) s.theme = d.theme;
    // themes update: the old dark look moves to the new Space theme once; picking Classic later sticks
    if (d.themeV !== 2 && s.theme === "dark") s.theme = "space";
    if (d.profile && typeof d.profile === "object") { s.profile.name = String(d.profile.name || ""); s.profile.subtitle = String(d.profile.subtitle || ""); }
    if (d.profile && typeof d.profile.updatedAt === "number") s.profile.updatedAt = d.profile.updatedAt;
    ["banks", "goals", "tasks", "folders", "links", "places", "memos", "playlists"].forEach(function (k) { if (Array.isArray(d[k])) s[k] = d[k]; });
    if (d.homeOrder && typeof d.homeOrder === "object" && Array.isArray(d.homeOrder.order)) {
      var hf = {};
      if (d.homeOrder.folders && typeof d.homeOrder.folders === "object") Object.keys(d.homeOrder.folders).slice(0, 60).forEach(function (fid) { var f = d.homeOrder.folders[fid]; if (f && Array.isArray(f.items)) hf[fid] = { name: String(f.name || "Folder").slice(0, 20), items: f.items.map(String).slice(0, 100) }; });
      s.homeOrder = { order: d.homeOrder.order.map(String).slice(0, 200), folders: hf, updatedAt: typeof d.homeOrder.updatedAt === "number" ? d.homeOrder.updatedAt : 0 };
    }
    if (d.homeSides && typeof d.homeSides === "object") {
      var sideList = function (l) { return Array.isArray(l) ? l.map(String).slice(0, 60) : []; };
      s.homeSides = { left: sideList(d.homeSides.left), right: sideList(d.homeSides.right), updatedAt: typeof d.homeSides.updatedAt === "number" ? d.homeSides.updatedAt : 0 };
    }
    if (d.chips && typeof d.chips === "object") {
      var cb = Number(d.chips.balance);
      s.chips = { balance: isFinite(cb) ? Math.max(0, Math.floor(cb)) : 500, updatedAt: typeof d.chips.updatedAt === "number" ? d.chips.updatedAt : 0, settled: String(d.chips.settled || ""), lastDaily: String(d.chips.lastDaily || "") };
    }
    if (d.done && typeof d.done === "object") s.done = d.done;
    if (d.days && typeof d.days === "object") s.days = d.days;
    if (typeof d.sound === "boolean") s.sound = d.sound;
    if (d.doneAt && typeof d.doneAt === "object") s.doneAt = d.doneAt;
    return s;
  }
  var justSeeded = false;
  function load() {
    try {
      var raw = localStorage.getItem(KEY);
      if (raw) { var d = JSON.parse(raw); justSeeded = !!d && !Array.isArray(d.folders); state = normalize(d); }
    } catch (e) {}
  }
  // ---------- sync metadata (timestamps + deletion markers so cloud sync can merge safely) ----------
  var META_KEY = "player_hub_v1_meta";
  var metaCache = null;
  function getMeta() {
    if (metaCache) return metaCache;
    var m = {};
    try { m = JSON.parse(localStorage.getItem(META_KEY) || "{}") || {}; } catch (e) { m = {}; }
    ["tombs", "merged", "stash", "shadow"].forEach(function (k) { m[k] = m[k] && typeof m[k] === "object" ? m[k] : {}; });
    metaCache = m;
    return m;
  }
  function saveMeta() { try { localStorage.setItem(META_KEY, JSON.stringify(getMeta())); } catch (e) {} }
  function addTomb(key, t) {
    var m = getMeta();
    m.tombs[key] = Math.max(m.tombs[key] || 0, t || Date.now());
    var ks = Object.keys(m.tombs);
    if (ks.length > 1500) { ks.sort(function (a, b) { return m.tombs[a] - m.tombs[b]; }); ks.slice(0, ks.length - 1500).forEach(function (k) { delete m.tombs[k]; }); }
  }
  function recordMap(st) {
    var map = {};
    map["profile"] = JSON.stringify([st.profile.name || "", st.profile.subtitle || ""]);
    (st.banks || []).forEach(function (b) { map["bank:" + b.id] = JSON.stringify([b.name, b.balance]); });
    (st.goals || []).forEach(function (g, i) { map["goal:" + g.id] = JSON.stringify([g.text, !!g.done, i]); });
    (st.tasks || []).forEach(function (x, i) { var sig = [x.title, x.type, x.duration, i, x.folder || "", x.remindAt || ""]; if ((x.days && x.days.length) || x.date) sig.push((x.days || []).join(","), x.date || ""); map["task:" + x.id] = JSON.stringify(sig); });
    (st.folders || []).forEach(function (f, i) { map["folder:" + f.id] = JSON.stringify([f.name, i]); });
    (st.memos || []).forEach(function (n) { map["memo:" + n.id] = JSON.stringify([n.text, n.color || 0]); });
    (st.playlists || []).forEach(function (p) { map["playlist:" + p.id] = JSON.stringify([p.name, p.songs]); });
    (st.places || []).forEach(function (p, i) { map["place:" + p.id] = JSON.stringify([p.name, p.lat, p.lon, i]); });
    (st.links || []).forEach(function (l, i) { map["link:" + l.id] = JSON.stringify([l.name, l.url, l.color || 0, l.icon || "", i, l.where || ""]); });
    Object.keys(st.done || {}).forEach(function (k) { (st.done[k] || []).forEach(function (id) { map["done:" + k + ":" + id] = "1"; }); });
    Object.keys(st.days || {}).forEach(function (k) { (st.days[k] || []).forEach(function (n, i) { map["note:" + n.id] = JSON.stringify([k, n.text, n.color || 0, !!n.starred, i]); }); });
    return map;
  }
  function eachRecord(st, fn) {
    fn(st.profile, "profile");
    ["banks", "goals", "tasks", "folders", "links", "places", "memos", "playlists"].forEach(function (c) { (st[c] || []).forEach(function (x) { fn(x, c.slice(0, -1) + ":" + x.id); }); });
    Object.keys(st.days || {}).forEach(function (k) { (st.days[k] || []).forEach(function (n) { fn(n, "note:" + n.id); }); });
  }
  // stamp updatedAt on new/changed records and remember deletions, by diffing against the last saved snapshot
  function stampChanges() {
    var m = getMeta(), now = Date.now();
    var cur = recordMap(state), prev = m.shadow || {};
    var byKey = {};
    eachRecord(state, function (obj, key) { byKey[key] = obj; if (!obj.updatedAt) obj.updatedAt = now; });
    if (!state.doneAt || typeof state.doneAt !== "object") state.doneAt = {};
    Object.keys(cur).forEach(function (k) {
      if (prev[k] !== cur[k]) {
        if (byKey[k]) byKey[k].updatedAt = now;
        else if (k.indexOf("done:") === 0) state.doneAt[k] = now;
      }
    });
    Object.keys(prev).forEach(function (k) { if (!(k in cur)) addTomb(k, now); });
    Object.keys(state.doneAt).forEach(function (k) { if (!(k in cur)) delete state.doneAt[k]; });
    m.shadow = cur;
    saveMeta();
  }
  function stampInit() { var m = getMeta(); if (!Object.keys(m.shadow).length) { m.shadow = recordMap(state); saveMeta(); } }
  function save() {
    stampChanges();
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { toast("Could not save (storage full?)"); }
    if (window.PlayerHubSync) { try { window.PlayerHubSync.onLocalChange(); } catch (e) {} }
  }
  load();
  // first run with folders: put existing pushups tasks in Workout, and don't count the starter folders as new edits
  if (justSeeded) {
    var moved = false;
    state.tasks.forEach(function (x) { if (!x.folder && /push[\s-]?ups?/i.test(x.title || "")) { x.folder = "f-workout"; moved = true; } });
    var sm = getMeta();
    if (Object.keys(sm.shadow).length) { state.folders.forEach(function (f, i) { sm.shadow["folder:" + f.id] = JSON.stringify([f.name, i]); }); saveMeta(); }
    if (moved) save(); else { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) {} }
  }

  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function keyOf(d) { return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
  function dateOf(k) { var p = k.split("-"); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function todayKey() { return keyOf(new Date()); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function money(n) {
    n = Number(n) || 0;
    var s = Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return (n < 0 ? "-$" : "$") + s;
  }
  function parseMoney(str) {
    if (str == null) return NaN;
    var t = String(str).replace(/[$,\s]/g, "");
    if (t === "" || t === "-" || t === ".") return NaN;
    var n = Number(t);
    return isFinite(n) ? Math.round(n * 100) / 100 : NaN;
  }
  var toastT;
  function toast(msg) {
    var t = $("toast"); t.textContent = msg; t.hidden = false;
    clearTimeout(toastT); toastT = setTimeout(function () { t.hidden = true; }, 2600);
  }

  // ---------- app sounds: the click on everything lives in ui-sound.js; the hover ping on apps is wired here ----------
  var UIS = window.PlayerHubUiSound || { on: function () { return false; }, set: function () {}, click: function () {}, hover: function () {}, unlock: function () {} };
  function uiSoundOn() { return UIS.on(); }
  function setUiSound(on) { UIS.set(on); }
  function uiAudio() { return UIS.unlock(); }
  function clickSound() { UIS.click(); }
  function homeDraggingNow() { try { return !!homeDragging; } catch (e) { return false; } }
  UIS.mute = homeDraggingNow; // no click when an app drag ends
  document.addEventListener("pointerover", function (e) {
    if (e.pointerType === "touch" || homeDraggingNow()) return;
    var a = e.target && e.target.closest ? e.target.closest(".app") : null;
    if (!a || !a.closest("#homeGrid, #folderGrid")) return;
    if (e.relatedTarget && a.contains(e.relatedTarget)) return; // still on the same app
    UIS.hover();
  });

  // ---------- theme ----------
  function applyTheme() {
    var t = themeOf(state.theme), root = document.documentElement, before = root.getAttribute("data-icons");
    root.setAttribute("data-theme", t.id);
    root.setAttribute("data-icons", t.icons);
    $("themeBtn").innerHTML = "&#127912;";
    $("themeBtn").setAttribute("aria-label", "Themes");
    var m = document.querySelector('meta[name="theme-color"]'); if (m) m.setAttribute("content", t.color);
    // link logos are drawn differently per icon style, so rebuild the home icons when it changes
    if (before !== t.icons && typeof BUILTIN === "object" && BUILTIN && Object.keys(BUILTIN).length && currentTab === "home") renderHome();
  }
  function setTheme(id) { if (THEME_IDS.indexOf(id) < 0) return; state.theme = id; state.themeV = 2; save(); applyTheme(); renderSettingsIfOpen(); renderThemesIfOpen(); }
  function themeGridHTML() {
    return '<div class="themes">' + THEMES.map(function (t) {
      return '<button type="button" class="thm' + (t.id === state.theme ? " on" : "") + '" data-theme-id="' + t.id + '" aria-pressed="' + (t.id === state.theme) + '">' +
        '<span class="thm-prev tp-' + t.id + '"><i></i><i></i><i></i></span><b>' + esc(t.name) + '</b><small>' + esc(t.sub) + "</small></button>";
    }).join("") + "</div>";
  }
  function wireThemeGrid(m) {
    Array.prototype.forEach.call(m.querySelectorAll(".thm"), function (b) { b.onclick = function () { setTheme(b.dataset.themeId); }; });
  }
  function renderThemesIfOpen() { if (modalOpen === "Themes") themesModal(); }
  function themesModal() {
    openModal("Themes", '<p class="modalsub" style="margin:0 0 12px">Each theme changes the background and the style of your app icons. Saved on this device.</p>' + themeGridHTML(), wireThemeGrid);
  }

  // ---------- tabs ----------
  var currentTab = "card";
  function showTab(tab) {
    currentTab = tab;
    ["home", "card", "tasks", "workout", "cal", "weather", "calc", "notes", "music", "dj", "games", "friends"].forEach(function (t) { var v = $("view-" + t); if (v) v.hidden = t !== tab; });

    document.body.classList.toggle("at-home", tab === "home");
    if (tab !== "home") homeEditOff();
    var TITLES = { card: "Money", tasks: "Daily Task", workout: "Workout", cal: "Calendar", weather: "Weather", calc: "Calculator", notes: "Notes", music: "Music", dj: "DJ", games: "Games", friends: "Friends" };
    if (tab === "weather" && window.PlayerHubWeather) window.PlayerHubWeather.show();
    if (tab === "notes" && window.PlayerHubNotes) window.PlayerHubNotes.show();
    if (tab !== "notes" && window.PlayerHubNotes) window.PlayerHubNotes.leave();
    if (tab === "music" && window.PlayerHubMusic) window.PlayerHubMusic.show();
    if (tab === "dj" && window.PlayerHubDJ) window.PlayerHubDJ.show();
    if (tab !== "dj" && window.PlayerHubDJ && window.PlayerHubDJ.leave) window.PlayerHubDJ.leave();
    $("brandHome").hidden = tab !== "home"; $("backHome").hidden = tab === "home";
    $("appTitle").hidden = tab === "home"; $("appTitle").textContent = TITLES[tab] || "";
    if (tab === "home") renderHome();
    Array.prototype.forEach.call(document.querySelectorAll(".tabbtn"), function (b) { b.classList.toggle("on", b.dataset.tab === tab); });
    window.scrollTo(0, 0);
    if (tab === "card") renderCard();
    if (tab === "tasks") renderTasks();
    if (tab === "cal") { renderCalendar(); renderDay(); }
    if (tab === "games" && window.PlayerHubGames) window.PlayerHubGames.show();
    if (tab === "friends" && window.PlayerHubFriends) window.PlayerHubFriends.show();
  }
  Array.prototype.forEach.call(document.querySelectorAll(".tabbtn"), function (b) { b.addEventListener("click", function () { showTab(b.dataset.tab); }); });

  // ---------- Points, Health and Recipes ----------
  // They are their own pages. While DJ (or Music) is playing, open them inside the hub instead, so the music keeps going.
  var SUB_TITLES = { points: "Points", health: "Health", recipes: "Recipes" };
  function soundOn() {
    var dj = window.PlayerHubDJ, mu = window.PlayerHubMusic;
    return !!((dj && dj.active && dj.active()) || (mu && mu.busy && mu.busy()));
  }
  function subOpen() { var w = $("subFrame"); return !!(w && !w.hidden); }
  function openSub(go) {
    if (!soundOn()) { location.href = go + "/"; return; }
    var w = $("subFrame");
    if (!w) {
      w = document.createElement("div"); w.id = "subFrame"; w.className = "subframe";
      w.innerHTML = '<iframe id="subFrameIf" title=""></iframe>';
      document.body.appendChild(w);
    }
    var f = $("subFrameIf");
    f.title = SUB_TITLES[go] || "";
    f.onload = function () {
      try {
        var d = f.contentDocument, hub = new URL("./", location.href);
        d.addEventListener("click", function (e) { // the page's own Home link comes back to the hub
          var a = e.target.closest && e.target.closest("a[href]"); if (!a) return;
          var u = new URL(a.getAttribute("href"), d.baseURI);
          if (u.origin === hub.origin && (u.pathname === hub.pathname || u.pathname === hub.pathname + "index.html")) { e.preventDefault(); closeSub(); }
        }, true);
        d.addEventListener("keydown", function (e) { if (e.key === "Escape") closeSub(); });
      } catch (e) {}
    };
    f.src = go + "/";
    w.hidden = false; document.body.classList.add("sub-open");
    try { history.pushState({ sub: go }, ""); } catch (e) {}
  }
  function closeSub(fromHistory) {
    var w = $("subFrame"); if (!w || w.hidden) return;
    w.hidden = true; document.body.classList.remove("sub-open");
    var f = $("subFrameIf"); if (f) { f.onload = null; f.removeAttribute("src"); try { f.contentWindow.location.replace("about:blank"); } catch (e) {} }
    if (!fromHistory && history.state && history.state.sub) { try { history.back(); } catch (e) {} }
    showTab(currentTab === "dj" ? "dj" : "home");
  }
  window.addEventListener("popstate", function () { if (subOpen()) closeSub(true); });

  // ---------- modal ----------
  var modalOpen = null;
  function openModal(title, html, onMount) {
    $("modalTitle").textContent = title;
    $("modalBody").innerHTML = html;
    $("modal").hidden = false; $("scrim").hidden = false;
    modalOpen = title;
    if (onMount) onMount($("modalBody"));
    var first = $("modalBody").querySelector("input");
    if (first && window.matchMedia("(min-width: 800px)").matches) first.focus();
  }
  function closeModal() { $("modal").hidden = true; $("scrim").hidden = true; $("modalBody").innerHTML = ""; modalOpen = null; }
  $("modalClose").addEventListener("click", closeModal);
  $("scrim").addEventListener("click", closeModal);
  // Escape: close the top thing (window, folder, music player), then leave the open app for Home (handy on a laptop)
  document.addEventListener("keydown", function (e) {
    if (e.key !== "Escape") return;
    if (subOpen()) { closeSub(); return; }
    if (modalOpen) { closeModal(); return; }
    if ($("folderSheet") && !$("folderSheet").hidden) { if (typeof closeFolder === "function") closeFolder(); return; }
    if (window.PlayerHubMusic && window.PlayerHubMusic.escape && window.PlayerHubMusic.escape()) return;
    if (currentTab === "dj" && window.PlayerHubDJ && window.PlayerHubDJ.escape && window.PlayerHubDJ.escape()) return;
    var ae = document.activeElement;
    if (ae && (ae.tagName === "INPUT" || ae.tagName === "TEXTAREA" || ae.tagName === "SELECT")) { ae.blur(); return; }
    if (homeEditing) { setHomeEditing(false); return; }
    if (currentTab !== "home") showTab("home");
  });

  // ---------- completions / streak ----------
  function doneList(k) { return Array.isArray(state.done[k]) ? state.done[k] : []; }
  function isDone(taskId, k) { return doneList(k).indexOf(taskId) >= 0; }
  function setDone(taskId, k, val) {
    var l = doneList(k).slice();
    var i = l.indexOf(taskId);
    if (val && i < 0) l.push(taskId);
    if (!val && i >= 0) l.splice(i, 1);
    if (l.length) state.done[k] = l; else delete state.done[k];
    save();
  }
  function dayHasDone(k) { return doneList(k).length > 0; }
  // a day is finished when every task on it is ticked (tasks added later don't count for earlier days)
  function tasksDueOn(k) { return tasksOn(k).filter(function (x) { return !x.since || x.since <= k; }); }
  function dayFinished(k) {
    var l = tasksDueOn(k);
    return l.length > 0 && l.every(function (x) { return isDone(x.id, k); });
  }
  // hot streak: finished days in a row (days with no tasks on them are skipped)
  function streak() {
    var d = new Date(), first = Object.keys(state.done).sort()[0];
    if (!first) return 0;
    if (!dayFinished(keyOf(d))) d.setDate(d.getDate() - 1);
    var n = 0;
    for (var i = 0; i < 3660; i++) {
      var k = keyOf(d);
      if (k < first) break;
      if (dayFinished(k)) n++;
      else if (tasksDueOn(k).length) break;
      d.setDate(d.getDate() - 1);
    }
    return n;
  }
  // which tasks belong on a day: every-day tasks, tasks set to that weekday, and one-day tasks for that date
  var WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  function taskDays(x) { return Array.isArray(x.days) ? x.days.filter(function (n) { return n >= 0 && n <= 6; }) : []; }
  function taskOnDay(x, k) {
    if (x.date) return x.date === k;
    var d = taskDays(x);
    return !d.length || d.indexOf(dateOf(k).getDay()) >= 0;
  }
  function tasksOn(k) { return state.tasks.filter(function (x) { return taskOnDay(x, k); }); }
  function todaysTasks() { return tasksOn(todayKey()); }
  function repeatLabel(x) {
    if (x.date) return x.date === todayKey() ? "Today only" : "Only " + dayLabel(x.date);
    var d = taskDays(x).slice().sort();
    if (!d.length || d.length === 7) return "";
    if (d.join() === "1,2,3,4,5") return "Weekdays";
    if (d.join() === "0,6") return "Weekends";
    return d.map(function (n) { return WD[n]; }).join(", ");
  }
  function doneTodayCount() {
    var t = todayKey();
    return todaysTasks().filter(function (x) { return isDone(x.id, t); }).length;
  }

  // ---------- CARD & MONEY ----------
  function renderCard() {
    $("pName").textContent = state.profile.name || "Your Name";
    $("pSub").textContent = state.profile.subtitle || "Tap Edit to add a title";
    $("statTasks").textContent = doneTodayCount() + "/" + todaysTasks().length;
    $("statStreak").innerHTML = "&#128293; " + streak();
    var gd = state.goals.filter(function (g) { return g.done; }).length;
    $("statGoals").textContent = gd + "/" + state.goals.length;
    renderBanks(); renderGoals();
  }
  function totalBalance() { return state.banks.reduce(function (a, b) { return a + (Number(b.balance) || 0); }, 0); }
  function fitTotal() {
    var el = $("totalAmt");
    el.style.fontSize = "";
    var base = parseFloat(getComputedStyle(el).fontSize);
    var size = base, guard = 0;
    while (el.scrollWidth > el.clientWidth + 1 && size > 14 && guard++ < 40) { size -= 1; el.style.fontSize = size + "px"; }
  }
  function renderBanks() {
    var box = $("banks");
    $("totalAmt").textContent = money(totalBalance());
    $("totalSub").textContent = state.banks.length + (state.banks.length === 1 ? " account" : " accounts");
    fitTotal();
    box.innerHTML = state.banks.map(function (b) {
      var bal = Number(b.balance) || 0;
      return '<button class="bank" type="button" data-id="' + esc(b.id) + '"><span class="bico">&#127974;</span>' +
        '<span class="bbody"><span class="bname" style="display:block">' + esc(b.name || "Account") + '</span><span class="bhint">Tap to edit</span></span>' +
        '<span class="bamt' + (bal < 0 ? " neg" : "") + '">' + money(bal) + '</span></button>';
    }).join("");
    $("banksEmpty").hidden = state.banks.length > 0;
  }
  $("banks").addEventListener("click", function (e) { var b = e.target.closest(".bank"); if (b) bankModal(b.dataset.id); });
  $("addBank").addEventListener("click", function () { bankModal(null); });

  function bankModal(id) {
    var bank = id ? state.banks.filter(function (b) { return b.id === id; })[0] : null;
    var html = '<label class="fld"><span>Bank / Account Name</span><input id="bName" type="text" maxlength="40" autocomplete="off" placeholder="e.g. Checking, Savings, Cash" value="' + esc(bank ? bank.name : "") + '"></label>' +
      '<label class="fld"><span>Balance</span><div class="money-in"><b>$</b><input id="bBal" type="text" inputmode="decimal" autocomplete="off" placeholder="0.00" value="' + (bank ? (Number(bank.balance) || 0).toFixed(2) : "") + '"></div></label>' +
      (bank ? '<div class="adjust"><button type="button" data-adj="add">+ Add $</button><button type="button" data-adj="sub">- Subtract $</button></div>' : "") +
      '<p class="err" id="bErr" hidden></p>' +
      '<div class="m-actions"><button class="btn" id="bCancel" type="button">Cancel</button><button class="btn primary" id="bSave" type="button">Save</button></div>' +
      (bank ? '<div class="danger-zone"><button class="btn danger wide" id="bDel" type="button">Delete Account</button><div class="m-actions" id="bDelAsk" hidden><button class="btn" id="bDelNo" type="button">Keep</button><button class="btn danger-solid" id="bDelYes" type="button">Yes, Delete</button></div></div>' : "");
    openModal(bank ? "Edit Account" : "Add Bank / Account", html, function (m) {
      var err = function (t) { m.querySelector("#bErr").textContent = t; m.querySelector("#bErr").hidden = !t; };
      m.querySelector("#bCancel").onclick = closeModal;
      m.querySelector("#bSave").onclick = function () {
        var name = m.querySelector("#bName").value.trim();
        var raw = m.querySelector("#bBal").value;
        var bal = raw.trim() === "" ? 0 : parseMoney(raw);
        if (!name) return err("Please enter a bank or account name.");
        if (isNaN(bal)) return err("Please enter a number for the balance.");
        if (bank) { bank.name = name; bank.balance = bal; } else state.banks.push({ id: uid(), name: name, balance: bal });
        save(); closeModal(); renderCard(); toast("Saved " + name);
      };
      m.querySelector("#bBal").addEventListener("keydown", function (e) { if (e.key === "Enter") m.querySelector("#bSave").click(); });
      if (bank) {
        Array.prototype.forEach.call(m.querySelectorAll("[data-adj]"), function (btn) {
          btn.onclick = function () {
            var add = btn.dataset.adj === "add";
            var v = prompt((add ? "Add how much to " : "Subtract how much from ") + bank.name + "? (e.g. 25.50)");
            if (v == null) return;
            var n = parseMoney(v);
            if (isNaN(n)) return toast("Please enter a number");
            var cur = parseMoney(m.querySelector("#bBal").value); if (isNaN(cur)) cur = Number(bank.balance) || 0;
            m.querySelector("#bBal").value = (Math.round((cur + (add ? n : -n)) * 100) / 100).toFixed(2);
          };
        });
        m.querySelector("#bDel").onclick = function () { m.querySelector("#bDel").hidden = true; m.querySelector("#bDelAsk").hidden = false; };
        m.querySelector("#bDelNo").onclick = function () { m.querySelector("#bDel").hidden = false; m.querySelector("#bDelAsk").hidden = true; };
        m.querySelector("#bDelYes").onclick = function () {
          state.banks = state.banks.filter(function (b) { return b.id !== bank.id; });
          save(); closeModal(); renderCard(); toast("Deleted " + bank.name);
        };
      }
    });
  }

  $("editProfile").addEventListener("click", function () {
    openModal("Edit Player Card", '<label class="fld"><span>Name</span><input id="pfName" type="text" maxlength="30" autocomplete="off" placeholder="Your Name" value="' + esc(state.profile.name) + '"></label>' +
      '<label class="fld"><span>Title / Subtitle</span><input id="pfSub" type="text" maxlength="40" autocomplete="off" placeholder="e.g. Level 1" value="' + esc(state.profile.subtitle) + '"></label>' +
      '<div class="m-actions"><button class="btn" id="pfCancel" type="button">Cancel</button><button class="btn primary" id="pfSave" type="button">Save</button></div>', function (m) {
      m.querySelector("#pfCancel").onclick = closeModal;
      m.querySelector("#pfSave").onclick = function () {
        state.profile.name = m.querySelector("#pfName").value.trim();
        state.profile.subtitle = m.querySelector("#pfSub").value.trim();
        save(); closeModal(); renderCard();
      };
    });
  });

  function renderGoals() {
    var box = $("goals");
    box.innerHTML = state.goals.map(function (g) {
      return '<div class="row' + (g.done ? " done" : "") + '" data-id="' + esc(g.id) + '">' +
        '<button class="cbox" type="button" data-act="toggle" aria-label="' + (g.done ? "Mark not done" : "Mark done") + '">' + (g.done ? CK : UN) + '</button>' +
        '<div class="rtext"><span class="rtitle">' + esc(g.text) + '</span></div>' +
        '<button class="rbtn" type="button" data-act="edit" aria-label="Edit goal">&#9998;&#65039;</button>' +
        '<button class="rbtn" type="button" data-act="del" aria-label="Delete goal">&#128465;&#65039;</button></div>';
    }).join("");
    $("goalsEmpty").hidden = state.goals.length > 0;
    var gd = state.goals.filter(function (g) { return g.done; }).length;
    $("goalBar").style.width = (state.goals.length ? Math.round(gd / state.goals.length * 100) : 0) + "%";
  }
  $("goals").addEventListener("click", function (e) {
    var btn = e.target.closest("[data-act]"); if (!btn) return;
    var row = btn.closest(".row"), g = state.goals.filter(function (x) { return x.id === row.dataset.id; })[0]; if (!g) return;
    if (btn.dataset.act === "toggle") { g.done = !g.done; save(); renderCard(); }
    if (btn.dataset.act === "edit") goalModal(g.id);
    if (btn.dataset.act === "del") {
      if (row.dataset.confirm) { state.goals = state.goals.filter(function (x) { return x.id !== g.id; }); save(); renderCard(); }
      else { row.dataset.confirm = "1"; btn.textContent = "Delete?"; setTimeout(function () { delete row.dataset.confirm; btn.innerHTML = "&#128465;&#65039;"; }, 2500); }
    }
  });
  $("addGoal").addEventListener("click", function () { goalModal(null); });
  function goalModal(id) {
    var g = id ? state.goals.filter(function (x) { return x.id === id; })[0] : null;
    openModal(g ? "Edit Goal" : "Add Goal", '<label class="fld"><span>Goal</span><input id="gText" type="text" maxlength="80" autocomplete="off" placeholder="e.g. Save for a new goal" value="' + esc(g ? g.text : "") + '"></label>' +
      '<p class="err" id="gErr" hidden>Please enter a goal.</p><div class="m-actions"><button class="btn" id="gCancel" type="button">Cancel</button><button class="btn primary" id="gSave" type="button">Save</button></div>', function (m) {
      m.querySelector("#gCancel").onclick = closeModal;
      m.querySelector("#gSave").onclick = function () {
        var t = m.querySelector("#gText").value.trim();
        if (!t) { m.querySelector("#gErr").hidden = false; return; }
        if (g) g.text = t; else state.goals.push({ id: uid(), text: t, done: false });
        save(); closeModal(); renderCard();
      };
      m.querySelector("#gText").addEventListener("keydown", function (e) { if (e.key === "Enter") m.querySelector("#gSave").click(); });
    });
  }

  // ---------- DAILY TASKS ----------
  function fmtTime12(hm) { var p = String(hm).split(":"), h = +p[0], mi = p[1] || "00"; return (h % 12 || 12) + ":" + mi + (h < 12 ? " AM" : " PM"); }
  function fmtDur(sec) { sec = Math.max(0, Math.round(sec)); return Math.floor(sec / 60) + ":" + pad(sec % 60); }
  var FOLDERS_CLOSED_KEY = "player_hub_folders_closed";
  function closedFolders() { try { return JSON.parse(localStorage.getItem(FOLDERS_CLOSED_KEY) || "{}") || {}; } catch (e) { return {}; } }
  function setFolderClosed(id, closed) { var c = closedFolders(); if (closed) c[id] = 1; else delete c[id]; try { localStorage.setItem(FOLDERS_CLOSED_KEY, JSON.stringify(c)); } catch (e) {} }
  function folderOf(x) { var f = x.folder || ""; return state.folders.some(function (g) { return g.id === f; }) ? f : ""; }
  function renderTasks() {
    var t = todayKey(), closed = closedFolders();
    var groups = state.folders.map(function (f) { return { id: f.id, name: f.name, real: true }; });
    groups.push({ id: "", name: "Unsorted", real: false });
    var todayList = todaysTasks();
    // tasks for other weekdays or a later date (past one-day tasks stay hidden)
    var later = state.tasks.filter(function (x) { return !taskOnDay(x, t) && !(x.date && x.date < t); });
    var otherOpen = !!closed["_otherdays_open"];
    var otherHTML = later.length ? '<div class="folder other-days" data-fid="_otherdays">' +
      '<div class="fhead"><button class="ftoggle" type="button" data-fact="toggle" aria-expanded="' + otherOpen + '">' +
      '<span class="fname">&#128197; Other days</span><span class="fcount">' + later.length + '</span><span class="td-caret" aria-hidden="true">&#9662;</span></button></div>' +
      '<div class="fbody"' + (otherOpen ? "" : " hidden") + ">" + '<p class="fempty">Not on today\u2019s list. They show up on their days.</p>' + later.map(laterRow).join("") + "</div></div>" : "";
    $("tasks").innerHTML = groups.map(function (g) {
      var items = todayList.filter(function (x) { return folderOf(x) === g.id; });
      if (!g.real && !items.length) return "";
      var dn = items.filter(function (x) { return isDone(x.id, t); }).length;
      var open = !closed[g.id || "_unsorted"];
      return '<div class="folder" data-fid="' + esc(g.id) + '">' +
        '<div class="fhead"><button class="ftoggle" type="button" data-fact="toggle" aria-expanded="' + open + '">' +
        '<span class="fname">&#128193; ' + esc(g.name) + '</span><span class="fcount">' + dn + "/" + items.length + '</span><span class="td-caret" aria-hidden="true">&#9662;</span></button>' +
        (g.real ? '<button class="rbtn" type="button" data-fact="edit" aria-label="Rename or delete folder">&#9998;&#65039;</button>' : "") + "</div>" +
        '<div class="fbody"' + (open ? "" : " hidden") + ">" +
        (items.length ? items.map(taskRow).join("") : '<div class="fempty">No tasks in this folder today.</div>') + "</div></div>";
    }).join("") + otherHTML;
    $("tasksEmpty").hidden = state.tasks.length > 0;
    $("taskSummary").textContent = doneTodayCount() + " of " + todayList.length + " done today  \u00B7  " + streak() + "-day streak";
    renderTaskWeek();
  }
  // ---------- week: Sunday to Saturday ----------
  var twkOff = 0;
  function weekKeys(off) {
    var d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - d.getDay() + off * 7);
    var out = [];
    for (var i = 0; i < 7; i++) { out.push(keyOf(d)); d.setDate(d.getDate() + 1); }
    return out;
  }
  function renderTaskWeek() {
    var ks = weekKeys(twkOff), t = todayKey(), n = 0;
    var md = function (k) { return dateOf(k).toLocaleDateString(undefined, { month: "short", day: "numeric" }); };
    $("twkRow").innerHTML = ks.map(function (k, i) {
      var on = dayFinished(k), fut = k > t, l = tasksDueOn(k), dn = l.filter(function (x) { return isDone(x.id, k); }).length;
      if (on) n++;
      var lab = dateOf(k).toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" });
      return '<div class="twk-day' + (on ? " on" : "") + (k === t ? " today" : "") + (fut ? " off" : "") + '" role="img" aria-label="' + esc(lab + (on ? ", all done" : l.length ? ", " + dn + " of " + l.length + " done" : ", no tasks")) + '">' +
        '<span class="wd">' + WD[i] + '</span><span class="bx">&#10003;</span><span>' + dateOf(k).getDate() + "</span><small>" + (l.length && !fut ? dn + "/" + l.length : "&nbsp;") + "</small></div>";
    }).join("");
    $("twkTitle").textContent = twkOff === 0 ? "This week" : twkOff === -1 ? "Last week" : md(ks[0]) + " \u2013 " + md(ks[6]);
    $("twkScore").textContent = n + " out of 7 days";
    $("twkNext").disabled = twkOff >= 0;
    $("twkPrev").disabled = twkOff <= -52;
    var s = streak();
    $("twkSub").innerHTML = (s ? '<span class="hot">&#128293; ' + s + "-day hot streak</span> &middot; " : "") + "A day checks itself off once you finish all of its tasks.";
  }
  $("twkPrev").addEventListener("click", function () { twkOff--; renderTaskWeek(); });
  $("twkNext").addEventListener("click", function () { if (twkOff < 0) { twkOff++; renderTaskWeek(); } });
  function laterRow(x) {
    return '<div class="row task later" data-id="' + esc(x.id) + '"><span class="cbox later-ic" aria-hidden="true">&#128197;</span>' +
      '<div class="rtext"><span class="rtitle">' + esc(x.title) + '</span><div class="rmeta">' + esc(repeatLabel(x)) + "</div></div>" +
      '<button class="rbtn" type="button" data-act="edit" aria-label="Edit task">&#9998;&#65039;</button>' +
      '<button class="rbtn" type="button" data-act="del" aria-label="Delete task">&#128465;&#65039;</button></div>';
  }
  function taskRow(x) {
    var t = todayKey();
    var done = isDone(x.id, t);
    var timed = x.type === "timed";
      return '<div class="row task' + (done ? " done" : "") + '" data-id="' + esc(x.id) + '">' +
        '<button class="cbox" type="button" data-act="toggle" aria-label="' + (done ? "Uncheck for today" : "Check off for today") + '">' + (done ? CK : UN) + '</button>' +
        '<div class="rtext"><span class="rtitle">' + esc(x.title) + '</span><div class="rmeta">' + (timed ? "&#9201;&#65039; Timed &middot; " + fmtDur(x.duration) : "&#9745; Check-off") + (x.remindAt ? " &middot; &#9200; " + fmtTime12(x.remindAt) : "") + (repeatLabel(x) ? " &middot; &#128197; " + repeatLabel(x) : "") + (done ? " &middot; Done today" : "") + '</div></div>' +
        (timed ? '<button class="tbtn-start" type="button" data-act="timer">&#9654; Timer</button>' : "") +
        '<button class="rbtn" type="button" data-act="edit" aria-label="Edit task">&#9998;&#65039;</button>' +
        '<button class="rbtn" type="button" data-act="del" aria-label="Delete task">&#128465;&#65039;</button></div>';
  }
  $("tasks").addEventListener("click", function (e) {
    var fb = e.target.closest("[data-fact]");
    if (fb) {
      var fid = fb.closest(".folder").dataset.fid;
      if (fb.dataset.fact === "toggle") { var body = fb.closest(".folder").querySelector(".fbody"); var willOpen = body.hidden; body.hidden = !willOpen; fb.setAttribute("aria-expanded", String(willOpen)); if (fid === "_otherdays") setFolderClosed("_otherdays_open", willOpen); else setFolderClosed(fid || "_unsorted", !willOpen); }
      if (fb.dataset.fact === "edit" && fid !== "_otherdays") folderModal(fid);
      return;
    }
    var btn = e.target.closest("[data-act]"); if (!btn) return;
    var row = btn.closest(".row"), x = state.tasks.filter(function (y) { return y.id === row.dataset.id; })[0]; if (!x) return;
    var act = btn.dataset.act, t = todayKey();
    if (act === "toggle") { setDone(x.id, t, !isDone(x.id, t)); renderTasks(); }
    if (act === "timer") startTaskTimer(x);
    if (act === "edit") taskModal(x.id);
    if (act === "del") {
      if (row.dataset.confirm) {
        state.tasks = state.tasks.filter(function (y) { return y.id !== x.id; });
        Object.keys(state.done).forEach(function (k) { state.done[k] = state.done[k].filter(function (id) { return id !== x.id; }); if (!state.done[k].length) delete state.done[k]; });
        save(); renderTasks();
      } else { row.dataset.confirm = "1"; btn.textContent = "Delete?"; setTimeout(function () { delete row.dataset.confirm; btn.innerHTML = "&#128465;&#65039;"; }, 2500); }
    }
  });
  $("addTask").addEventListener("click", function () { taskModal(null); });
  $("addToday").addEventListener("click", function () { taskModal(null, "", true); });
  $("addFolder").addEventListener("click", function () { folderModal(null); });
  function folderModal(id) {
    var f = id ? state.folders.filter(function (g) { return g.id === id; })[0] : null;
    var count = f ? state.tasks.filter(function (x) { return folderOf(x) === f.id; }).length : 0;
    openModal(f ? "Edit Folder" : "New Folder",
      '<label class="fld"><span>Folder name</span><input id="fName" type="text" maxlength="30" autocomplete="off" placeholder="e.g. Workout" value="' + esc(f ? f.name : "") + '"></label>' +
      '<p class="err" id="fErr" hidden>Please enter a folder name.</p>' +
      '<div class="m-actions"><button class="btn" id="fCancel" type="button">Cancel</button><button class="btn primary" id="fSave" type="button">Save</button></div>' +
      (f ? '<div class="danger-zone"><button class="btn danger wide" id="fDel" type="button">Delete Folder</button>' +
        '<div id="fDelAsk" hidden><p class="modalsub" style="margin-top:10px">Delete "' + esc(f.name) + '"? Its ' + count + " task" + (count === 1 ? "" : "s") + ' will move to Unsorted. No tasks are deleted.</p>' +
        '<div class="m-actions"><button class="btn" id="fDelNo" type="button">Keep</button><button class="btn danger-solid" id="fDelYes" type="button">Delete Folder</button></div></div></div>' : ""), function (m) {
      m.querySelector("#fCancel").onclick = closeModal;
      m.querySelector("#fSave").onclick = function () {
        var name = m.querySelector("#fName").value.trim();
        if (!name) { m.querySelector("#fErr").hidden = false; return; }
        if (f) f.name = name; else state.folders.push({ id: "f-" + uid(), name: name });
        save(); closeModal(); renderTasks();
      };
      m.querySelector("#fName").addEventListener("keydown", function (e) { if (e.key === "Enter") m.querySelector("#fSave").click(); });
      if (f) {
        m.querySelector("#fDel").onclick = function () { m.querySelector("#fDel").hidden = true; m.querySelector("#fDelAsk").hidden = false; };
        m.querySelector("#fDelNo").onclick = function () { m.querySelector("#fDel").hidden = false; m.querySelector("#fDelAsk").hidden = true; };
        m.querySelector("#fDelYes").onclick = function () {
          state.tasks.forEach(function (x) { if (x.folder === f.id) x.folder = ""; });
          state.folders = state.folders.filter(function (g) { return g.id !== f.id; });
          save(); closeModal(); renderTasks(); toast("Folder deleted \u2014 its tasks are in Unsorted");
        };
      }
    });
  }
  function taskModal(id, presetFolder, presetOnce, presetDate) {
    var x = id ? state.tasks.filter(function (y) { return y.id === id; })[0] : null;
    var rpt = x ? (x.date ? "once" : (taskDays(x).length && taskDays(x).length < 7 ? "days" : "daily")) : (presetOnce ? "once" : "daily");
    var pickDays = x && !x.date ? taskDays(x) : [];
    if (!pickDays.length) pickDays = [new Date().getDay()];
    var onceDate = x && x.date ? x.date : (presetDate || todayKey());
    var type = x ? x.type : "check";
    var dm = x && x.type === "timed" ? Math.floor(x.duration / 60) : 1, ds = x && x.type === "timed" ? x.duration % 60 : 0;
    var curFolder = x ? folderOf(x) : (presetFolder || "");
    var folderOpts = '<option value="">Unsorted</option>' + state.folders.map(function (f) { return '<option value="' + esc(f.id) + '"' + (f.id === curFolder ? " selected" : "") + ">" + esc(f.name) + "</option>"; }).join("");
    openModal(x ? "Edit Task" : (presetOnce ? (presetDate && presetDate !== todayKey() ? "Add Task for " + dayLabel(presetDate) : "Add Task for Today") : "Add Daily Task"),
      '<label class="fld"><span>Task</span><input id="tTitle" type="text" maxlength="60" autocomplete="off" placeholder="e.g. 25 Pushups or Mountain Climbers" value="' + esc(x ? x.title : "") + '"></label>' +
      '<label class="fld"><span>Folder</span><select id="tFolder" class="sel">' + folderOpts + "</select></label>" +
      '<div class="fld"><span>Type</span><div class="opts"><button type="button" class="opt' + (type === "check" ? " on" : "") + '" data-type="check">&#9745; Check-off<small>Reps / habit</small></button>' +
      '<button type="button" class="opt' + (type === "timed" ? " on" : "") + '" data-type="timed">&#9201;&#65039; Timed<small>Has a timer</small></button></div></div>' +
      '<div class="fld" id="tDurWrap"' + (type === "timed" ? "" : " hidden") + '><span>Duration</span><div class="dur"><label>Minutes<input id="tMin" type="number" inputmode="numeric" min="0" max="999" value="' + dm + '"></label><label>Seconds<input id="tSec" type="number" inputmode="numeric" min="0" max="59" value="' + ds + '"></label></div></div>' +
      '<div class="fld"><span>Repeats</span><div class="rpts">' +
        [["daily", "Every day"], ["days", "Some days"], ["once", "One day"]].map(function (r) { return '<button type="button" class="rpt' + (r[0] === rpt ? " on" : "") + '" data-rpt="' + r[0] + '">' + r[1] + "</button>"; }).join("") + "</div></div>" +
      '<div class="fld" id="tDaysWrap"' + (rpt === "days" ? "" : " hidden") + '><span>On these days</span><div class="wdays">' +
        [1, 2, 3, 4, 5, 6, 0].map(function (n) { return '<button type="button" class="wday' + (pickDays.indexOf(n) >= 0 ? " on" : "") + '" data-wd="' + n + '" aria-pressed="' + (pickDays.indexOf(n) >= 0) + '">' + WD[n] + "</button>"; }).join("") + "</div></div>" +
      '<label class="fld" id="tOnceWrap"' + (rpt === "once" ? "" : " hidden") + '><span>Day</span><input id="tOnce" type="date" value="' + esc(onceDate) + '" min="' + todayKey() + '"></label>' +
      '<label class="fld"><span>Reminder time (optional)</span><input id="tRemind" type="time" value="' + esc(x && x.remindAt ? x.remindAt : "") + '"></label>' +
      '<p class="err" id="tErr" hidden></p><div class="m-actions"><button class="btn" id="tCancel" type="button">Cancel</button><button class="btn primary" id="tSave" type="button">Save</button></div>', function (m) {
      Array.prototype.forEach.call(m.querySelectorAll(".opt"), function (o) { o.onclick = function () {
        type = o.dataset.type;
        Array.prototype.forEach.call(m.querySelectorAll(".opt"), function (p) { p.classList.toggle("on", p === o); });
        m.querySelector("#tDurWrap").hidden = type !== "timed";
      }; });
      Array.prototype.forEach.call(m.querySelectorAll(".rpt"), function (o) { o.onclick = function () {
        rpt = o.dataset.rpt;
        Array.prototype.forEach.call(m.querySelectorAll(".rpt"), function (p) { p.classList.toggle("on", p === o); });
        m.querySelector("#tDaysWrap").hidden = rpt !== "days";
        m.querySelector("#tOnceWrap").hidden = rpt !== "once";
      }; });
      Array.prototype.forEach.call(m.querySelectorAll(".wday"), function (o) { o.onclick = function () {
        var n = +o.dataset.wd, i = pickDays.indexOf(n);
        if (i >= 0) pickDays.splice(i, 1); else pickDays.push(n);
        o.classList.toggle("on", i < 0); o.setAttribute("aria-pressed", String(i < 0));
      }; });
      var err = function (t) { m.querySelector("#tErr").textContent = t; m.querySelector("#tErr").hidden = !t; };
      m.querySelector("#tCancel").onclick = closeModal;
      m.querySelector("#tSave").onclick = function () {
        var title = m.querySelector("#tTitle").value.trim();
        if (!title) return err("Please enter a task.");
        var dur = 0;
        if (type === "timed") {
          dur = (parseInt(m.querySelector("#tMin").value, 10) || 0) * 60 + (parseInt(m.querySelector("#tSec").value, 10) || 0);
          if (dur <= 0) return err("Please set a duration longer than 0 seconds.");
        }
        var folder = m.querySelector("#tFolder").value;
        var remindAt = /^\d{2}:\d{2}$/.test(m.querySelector("#tRemind").value) ? m.querySelector("#tRemind").value : "";
        var days = [], date = "";
        if (rpt === "days") { days = pickDays.slice().sort(); if (!days.length) return err("Pick at least one day."); if (days.length === 7) days = []; }
        if (rpt === "once") { date = m.querySelector("#tOnce").value; if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return err("Please pick a day."); }
        var rec = x || { id: uid(), since: todayKey() };
        rec.title = title; rec.type = type; rec.duration = dur; rec.folder = folder; rec.remindAt = remindAt;
        if (days.length) rec.days = days; else delete rec.days;
        if (date) rec.date = date; else delete rec.date;
        if (!x) state.tasks.push(rec);
        save(); closeModal(); renderTasks(); renderDay(); renderCalendar(); if (currentTab === "home") renderHomeToday();
      };
    });
  }

  // ---------- TIMER ----------
  var T = { mode: "countdown", duration: 0, remaining: 0, elapsed: 0, running: false, endAt: 0, startedAt: 0, linked: null, linkedTitle: "" };
  var tickIv = null;
  var RING = 2 * Math.PI * 98;
  function fmtClock(ms, ceil) {
    var s = ceil ? Math.ceil(ms / 1000) : Math.floor(ms / 1000);
    s = Math.max(0, s);
    var h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), ss = s % 60;
    return (h ? h + ":" + pad(m) : pad(m)) + ":" + pad(ss);
  }
  var audioCtx = null;
  function unlockAudio() {
    try {
      var AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
      if (!audioCtx) audioCtx = new AC();
      if (audioCtx.state === "suspended") audioCtx.resume();
    } catch (e) {}
  }
  // Alarm clock ring: repeating "beep-beep-beep-beep" bursts until stopped (auto-stops after 2 minutes)
  var alarmIv = null, alarmOut = null, alarmStopAt = 0;
  function alarmBurst() {
    if (!audioCtx || !alarmOut) return;
    var t = audioCtx.currentTime + 0.02;
    for (var i = 0; i < 4; i++) {
      var o = audioCtx.createOscillator(), g = audioCtx.createGain();
      o.type = "square"; o.frequency.value = 2048;
      var t0 = t + i * 0.14;
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(0.18, t0 + 0.005);
      g.gain.setValueAtTime(0.18, t0 + 0.075);
      g.gain.linearRampToValueAtTime(0.0001, t0 + 0.085);
      o.connect(g); g.connect(alarmOut);
      o.start(t0); o.stop(t0 + 0.09);
    }
  }
  function alarmRinging() { return !!alarmIv; }
  function startAlarm() {
    stopAlarm();
    $("alarmStop").hidden = false;
    alarmStopAt = Date.now() + 120000;
    try {
      unlockAudio();
      if (audioCtx) { alarmOut = audioCtx.createGain(); alarmOut.gain.value = 1; alarmOut.connect(audioCtx.destination); }
    } catch (e) { alarmOut = null; }
    var ring = function () {
      if (Date.now() >= alarmStopAt) { stopAlarm(); return; }
      try { alarmBurst(); } catch (e) {}
      try { if (navigator.vibrate) navigator.vibrate([400, 200, 400]); } catch (e) {}
    };
    ring();
    alarmIv = setInterval(ring, 1000);
  }
  function stopAlarm() {
    if (alarmIv) { clearInterval(alarmIv); alarmIv = null; }
    if (alarmOut) { try { alarmOut.disconnect(); } catch (e) {} alarmOut = null; }
    try { if (navigator.vibrate) navigator.vibrate(0); } catch (e) {}
    var b = $("alarmStop"); if (b) b.hidden = true;
  }
  function chime() {
    if (!state.sound) return;
    startAlarm();
  }
  function setTimerOpen(open) {
    $("timerBody").hidden = !open;
    $("timerDrop").setAttribute("aria-expanded", String(open));
  }
  function renderTimer() {
    var disp = $("timerDisp"), fg = $("ringFg");
    if (T.mode === "countdown") {
      disp.textContent = fmtClock(T.remaining, true);
      var p = T.duration > 0 ? Math.max(0, Math.min(1, T.remaining / T.duration)) : 0;
      fg.style.strokeDashoffset = String(RING * (1 - p));
      fg.classList.remove("blue");
      $("timerLabel").textContent = T.linkedTitle ? T.linkedTitle : (T.duration ? (T.running ? "Running" : (T.remaining <= 0 ? "Done!" : "Ready")) : "Pick a time");
    } else {
      disp.textContent = fmtClock(T.elapsed, false);
      var q = (T.elapsed / 1000 % 60) / 60;
      fg.style.strokeDashoffset = String(RING * (1 - q));
      fg.classList.add("blue");
      $("timerLabel").textContent = T.running ? "Stopwatch running" : "Stopwatch";
    }
    $("timerToggle").textContent = T.running ? "Pause" : ((T.mode === "countdown" ? T.remaining < T.duration && T.remaining > 0 : T.elapsed > 0) ? "Resume" : "Start");
    $("presets").hidden = T.mode !== "countdown";
    $("customRow").hidden = T.mode !== "countdown";
    $("modeCount").classList.toggle("on", T.mode === "countdown");
    $("modeStop").classList.toggle("on", T.mode === "countdown" ? false : true);
    $("soundToggle").classList.toggle("off", !state.sound);
    $("soundToggle").setAttribute("aria-pressed", String(state.sound));
    Array.prototype.forEach.call(document.querySelectorAll(".preset"), function (b) { b.classList.toggle("on", T.mode === "countdown" && +b.dataset.sec * 1000 === T.duration); });
    $("timerPeek").textContent = disp.textContent;
    $("timerPeek").classList.toggle("live", T.running);
  }
  function startTick() { stopTick(); tickIv = setInterval(tick, 200); }
  function stopTick() { if (tickIv) { clearInterval(tickIv); tickIv = null; } }
  function tick() {
    var now = Date.now();
    if (!T.running) return;
    if (T.mode === "countdown") {
      T.remaining = Math.max(0, T.endAt - now);
      if (T.remaining <= 0) { finishCountdown(); return; }
    } else {
      T.elapsed = T.elapsedBase + (now - T.startedAt);
    }
    renderTimer();
  }
  function finishCountdown() {
    T.running = false; T.remaining = 0; stopTick();
    var linked = T.linked, title = T.linkedTitle;
    T.linked = null;
    if (linked) {
      var exists = state.tasks.some(function (x) { return x.id === linked; });
      if (exists) { setDone(linked, todayKey(), true); renderTasks(); }
    }
    chime();
    renderTimer();
    $("timerLabel").textContent = title ? title + " done! \u2705" : "Time's up!";
    toast(title ? "\u23F0 " + title + " done \u2014 checked off for today!" : "\u23F0 Time's up!");
  }
  function timerStart() {
    stopAlarm();
    unlockAudio();
    if (T.mode === "countdown") {
      if (T.duration <= 0) { toast("Pick a time first"); return; }
      if (T.remaining <= 0) T.remaining = T.duration;
      T.endAt = Date.now() + T.remaining;
    } else {
      T.elapsedBase = T.elapsed; T.startedAt = Date.now();
    }
    T.running = true; startTick(); renderTimer();
  }
  function timerPause() {
    tick();
    if (T.mode === "countdown") T.remaining = Math.max(0, T.endAt - Date.now());
    else T.elapsed = T.elapsedBase + (Date.now() - T.startedAt);
    T.running = false; stopTick(); renderTimer();
  }
  function timerReset() {
    stopAlarm();
    T.running = false; stopTick();
    T.remaining = T.duration; T.elapsed = 0; T.linked = null; T.linkedTitle = "";
    renderTimer();
  }
  function setDuration(sec) {
    T.mode = "countdown"; T.running = false; stopTick();
    T.duration = Math.max(0, Math.round(sec)) * 1000; T.remaining = T.duration;
    T.linked = null; T.linkedTitle = "";
    renderTimer();
  }
  function startTaskTimer(x) {
    T.mode = "countdown"; T.running = false; stopTick();
    T.duration = Math.max(1, Math.round(x.duration || 0)) * 1000; T.remaining = T.duration;
    T.linked = x.id; T.linkedTitle = x.title;
    showTab("workout");
    setTimerOpen(true);
    timerStart();
    if ($("timerPanel").scrollIntoView) $("timerPanel").scrollIntoView({ behavior: "smooth", block: "start" });
  }
  $("timerDrop").addEventListener("click", function () { setTimerOpen($("timerBody").hidden); });
  $("alarmStop").addEventListener("click", stopAlarm);
  $("timerToggle").addEventListener("click", function () { if (T.running) timerPause(); else timerStart(); });
  $("timerReset").addEventListener("click", timerReset);
  $("soundToggle").addEventListener("click", function () { state.sound = !state.sound; save(); if (state.sound) { unlockAudio(); } else { stopAlarm(); } renderTimer(); toast(state.sound ? "Sound on" : "Sound off"); });
  $("modeCount").addEventListener("click", function () { if (T.mode !== "countdown") { timerPause(); T.mode = "countdown"; } renderTimer(); });
  $("modeStop").addEventListener("click", function () { if (T.mode !== "stopwatch") { if (T.running) timerPause(); T.mode = "stopwatch"; T.linked = null; T.linkedTitle = ""; } renderTimer(); });
  $("presets").addEventListener("click", function (e) { var b = e.target.closest(".preset"); if (b) setDuration(+b.dataset.sec); });
  $("setCustom").addEventListener("click", function () {
    var m = parseInt($("custMin").value, 10) || 0, s = parseInt($("custSec").value, 10) || 0;
    if (m * 60 + s <= 0) { toast("Enter minutes or seconds"); return; }
    setDuration(m * 60 + s);
  });
  document.addEventListener("visibilitychange", function () { if (!document.hidden) tick(); checkDayChange(); });

  // ---------- CALENDAR ----------
  var holCache = {};
  function nthWeekday(y, m, wd, n) { var first = new Date(y, m, 1).getDay(); return 1 + ((wd - first + 7) % 7) + (n - 1) * 7; }
  function lastWeekday(y, m, wd) { var last = new Date(y, m + 1, 0); return last.getDate() - ((last.getDay() - wd + 7) % 7); }
  function easterSunday(y) {
    var a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4;
    var f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
    var h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
    var l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
    var month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
    return [month - 1, day];
  }
  function holidaysFor(y) {
    if (holCache[y]) return holCache[y];
    var map = {};
    function add(m, d, name, icon) { var k = y + "-" + pad(m + 1) + "-" + pad(d); (map[k] = map[k] || []).push({ name: name, icon: icon }); }
    add(0, 1, "New Year's Day", "\uD83C\uDF89");
    add(0, nthWeekday(y, 0, 1, 3), "MLK Jr. Day", "\u270A");
    add(1, 14, "Valentine's Day", "\u2764\uFE0F");
    add(1, nthWeekday(y, 1, 1, 3), "Presidents' Day", "\uD83C\uDFDB\uFE0F");
    add(2, 17, "St. Patrick's Day", "\u2618\uFE0F");
    var ea = easterSunday(y); add(ea[0], ea[1], "Easter Sunday", "\uD83D\uDC30");
    add(4, nthWeekday(y, 4, 0, 2), "Mother's Day", "\uD83D\uDC90");
    add(4, lastWeekday(y, 4, 1), "Memorial Day", "\uD83C\uDDFA\uD83C\uDDF8");
    add(5, 19, "Juneteenth", "\u270A");
    add(5, nthWeekday(y, 5, 0, 3), "Father's Day", "\uD83D\uDC54");
    add(6, 4, "Independence Day", "\uD83C\uDF86");
    add(8, nthWeekday(y, 8, 1, 1), "Labor Day", "\uD83D\uDEE0\uFE0F");
    add(9, nthWeekday(y, 9, 1, 2), "Columbus / Indigenous Peoples' Day", "\uD83C\uDF42");
    add(9, 31, "Halloween", "\uD83C\uDF83");
    add(10, 11, "Veterans Day", "\uD83C\uDF96\uFE0F");
    var tg = nthWeekday(y, 10, 4, 4);
    add(10, tg, "Thanksgiving", "\uD83E\uDD83");
    var bf = new Date(y, 10, tg + 1); add(bf.getMonth(), bf.getDate(), "Black Friday", "\uD83D\uDECD\uFE0F");
    add(11, 24, "Christmas Eve", "\uD83C\uDF84");
    add(11, 25, "Christmas Day", "\uD83C\uDF81");
    add(11, 31, "New Year's Eve", "\uD83E\uDD42");
    holCache[y] = map;
    return map;
  }
  function holidaysOn(k) { return holidaysFor(+k.slice(0, 4))[k] || []; }

  var now0 = new Date();
  var viewY = now0.getFullYear(), viewM = now0.getMonth();
  var selected = todayKey();
  function notesOn(k) { return Array.isArray(state.days[k]) ? state.days[k] : []; }

  function renderCalendar() {
    $("monthTitle").textContent = MONTHS[viewM] + " " + viewY;
    var first = new Date(viewY, viewM, 1);
    var start = new Date(viewY, viewM, 1 - first.getDay());
    var today = todayKey();
    var html = "";
    for (var i = 0; i < 42; i++) {
      var d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
      var k = keyOf(d);
      if (i === 35 && d.getMonth() !== viewM) break;
      var cls = "cell" + (d.getMonth() !== viewM ? " other" : "") + (k === today ? " today" : "") + (k === selected ? " selected" : "");
      var hol = holidaysOn(k);
      if (hol.length) cls += " holiday";
      var dots = "";
      if (notesOn(k).length) dots += '<i class="dot note"></i>';
      if (dayHasDone(k)) dots += '<i class="dot task"></i>';
      html += '<button class="' + cls + '" type="button" data-k="' + k + '" aria-label="' + DAYS[d.getDay()] + ", " + MONTHS[d.getMonth()] + " " + d.getDate() + '"><span class="num">' + d.getDate() + '</span><span class="dots">' + dots + "</span>" + (hol.length ? '<span class="holmark-hide" hidden></span>' : "") + "</button>";
    }
    $("grid").innerHTML = html;
  }
  $("grid").addEventListener("click", function (e) {
    var c = e.target.closest(".cell"); if (!c) return;
    selected = c.dataset.k;
    var d = dateOf(selected);
    if (d.getMonth() !== viewM || d.getFullYear() !== viewY) { viewY = d.getFullYear(); viewM = d.getMonth(); }
    renderCalendar(); renderDay();
  });
  function moveMonth(n) { var d = new Date(viewY, viewM + n, 1); viewY = d.getFullYear(); viewM = d.getMonth(); renderCalendar(); }
  $("prevMonth").addEventListener("click", function () { moveMonth(-1); });
  $("nextMonth").addEventListener("click", function () { moveMonth(1); });
  $("todayBtn").addEventListener("click", function () { var d = new Date(); viewY = d.getFullYear(); viewM = d.getMonth(); selected = todayKey(); renderCalendar(); renderDay(); });

  function colorOf(i) { return COLORS[((i % 6) + 6) % 6]; }
  function findNote(id) {
    var ks = Object.keys(state.days);
    for (var i = 0; i < ks.length; i++) { var l = state.days[ks[i]] || []; for (var j = 0; j < l.length; j++) if (l[j].id === id) return { k: ks[i], n: l[j] }; }
    return null;
  }
  function autoGrow(ta) { ta.style.height = "auto"; ta.style.height = Math.max(84, ta.scrollHeight) + "px"; }
  function noteHtml(n, k, showDate) {
    var c = colorOf(n.color || 0);
    var d = dateOf(k);
    return '<div class="note" data-id="' + esc(n.id) + '" style="--body:' + c.body + ";--head:" + c.head + ";--ink:" + c.ink + ";--dot:" + c.dot + '">' +
      '<div class="nbar">' + (showDate ? '<button class="ndate" type="button" data-act="goto">' + DAYS[d.getDay()].slice(0, 3) + ", " + MONTHS[d.getMonth()].slice(0, 3) + " " + d.getDate() + ", " + d.getFullYear() + "</button>" : '<span class="nsp"></span>') +
      '<button class="tbtn color" type="button" data-act="color" aria-label="Change color">&#9679;</button>' +
      '<button class="tbtn star' + (n.starred ? " on" : "") + '" type="button" data-act="star" aria-label="' + (n.starred ? "Unsave note" : "Save note") + '">' + (n.starred ? "&#9733;" : "&#9734;") + "</button>" +
      '<button class="tbtn" type="button" data-act="del" aria-label="Delete note">&#128465;&#65039;</button></div>' +
      '<div class="palette" hidden>' + COLORS.map(function (cc, i) { return '<button type="button" class="swatch' + (i === (n.color || 0) ? " on" : "") + '" data-c="' + i + '" style="--sw:' + cc.dot + '" aria-label="' + cc.name + '"></button>'; }).join("") + "</div>" +
      '<textarea class="ntext" placeholder="Write a note\u2026" rows="3">' + esc(n.text) + "</textarea>" +
      '<div class="confirm" hidden><span>Delete this note?</span><button type="button" data-act="delno">Keep</button><button type="button" class="yes" data-act="delyes">Delete</button></div></div>';
  }
  function dayLabel(k) { var d = dateOf(k); return DAYS[d.getDay()].slice(0, 3) + ", " + MONTHS[d.getMonth()].slice(0, 3) + " " + d.getDate(); }
  function renderDay() {
    var d = dateOf(selected);
    $("dayTitle").textContent = (selected === todayKey() ? "Today \u00B7 " : "") + dayLabel(selected);
    var hol = holidaysOn(selected), hp = $("holidayPills");
    hp.hidden = !hol.length;
    hp.innerHTML = hol.map(function (h) { return '<span class="holpill"><span>' + h.icon + "</span>" + esc(h.name) + "</span>"; }).join("");
    // the same daily tasks as the Daily Task list, checkable for today and past days
    var done = doneList(selected), future = selected > todayKey(), dayList = tasksOn(selected);
    var rows = dayList.map(function (x) {
      var dn = done.indexOf(x.id) >= 0;
      return '<div class="row task' + (dn ? " done" : "") + '" data-id="' + esc(x.id) + '">' +
        '<button class="cbox" type="button" data-cal="toggle"' + (future ? " disabled" : "") + ' aria-label="' + (dn ? "Uncheck" : "Check off") + '">' + (dn ? CK : UN) + "</button>" +
        '<div class="rtext"><span class="rtitle">' + esc(x.title) + '</span><div class="rmeta">' + (future ? "Coming up" : dn ? "Done" : selected === todayKey() ? "Not done yet" : "Not done") + (x.remindAt ? " &middot; &#9200; " + fmtTime12(x.remindAt) : "") + "</div></div></div>";
    });
    done.forEach(function (id) { if (!state.tasks.some(function (x) { return x.id === id; })) rows.push('<div class="row task done"><span class="cbox">' + CK + '</span><div class="rtext"><span class="rtitle">(deleted task)</span></div></div>'); });
    done.forEach(function (id) { var dx = state.tasks.filter(function (x) { return x.id === id; })[0]; if (dx && dayList.indexOf(dx) < 0) rows.push('<div class="row task done" data-id="' + esc(dx.id) + '"><button class="cbox" type="button" data-cal="toggle" aria-label="Uncheck">' + CK + '</button><div class="rtext"><span class="rtitle">' + esc(dx.title) + '</span><div class="rmeta">Done</div></div></div>'); });
    var dn2 = dayList.filter(function (x) { return done.indexOf(x.id) >= 0; }).length;
    var canAdd = selected >= todayKey();
    $("dayTasks").innerHTML = '<div class="daytasks-head">Daily Task \u00B7 ' + dn2 + " of " + dayList.length + " done</div>" +
      (rows.length ? rows.join("") : '<div class="empty">No tasks on this day.</div>') +
      (canAdd ? '<button class="btn sm day-add" type="button" data-cal="add">+ Add task for ' + (selected === todayKey() ? "today" : esc(dayLabel(selected))) + "</button>" : "");
    var list = notesOn(selected);
    $("notesSummary").innerHTML = "&#128221; Notes" + (list.length ? " (" + list.length + ")" : "");
    if (list.length && !$("notesBox").dataset.touched) $("notesBox").open = true;
    $("notes").innerHTML = list.map(function (n) { return noteHtml(n, selected, false); }).join("");
    $("notesEmpty").hidden = list.length > 0;
    Array.prototype.forEach.call($("notes").querySelectorAll(".ntext"), autoGrow);
    renderSaved();
  }
  function renderSaved() {
    var out = [];
    Object.keys(state.days).sort().reverse().forEach(function (k) { (state.days[k] || []).forEach(function (n) { if (n.starred) out.push(noteHtml(n, k, true)); }); });
    $("savedList").innerHTML = out.join("");
    $("savedEmpty").hidden = out.length > 0;
    Array.prototype.forEach.call($("savedList").querySelectorAll(".ntext"), autoGrow);
  }
  $("dayTasks").addEventListener("click", function (e) {
    if (e.target.closest('[data-cal="add"]')) { taskModal(null, "", true, selected); return; }
    var b = e.target.closest('[data-cal="toggle"]'); if (!b || b.disabled) return;
    var id = b.closest(".row").dataset.id;
    setDone(id, selected, !isDone(id, selected));
    renderDay(); renderCalendar(); renderTasks();
  });
  $("calAddTask").addEventListener("click", function () { taskModal(null); });
  $("notesBox").addEventListener("toggle", function () { $("notesBox").dataset.touched = "1"; });
  $("newNote").addEventListener("click", function () {
    if (!state.days[selected]) state.days[selected] = [];
    var n = { id: uid(), text: "", color: state.days[selected].length % 6, starred: false };
    state.days[selected].push(n); save(); renderDay(); renderCalendar();
    var ta = $("notes").querySelector('.note[data-id="' + n.id + '"] .ntext'); if (ta) ta.focus();
  });
  function noteEvents(container) {
    container.addEventListener("input", function (e) {
      if (!e.target.classList.contains("ntext")) return;
      var id = e.target.closest(".note").dataset.id, f = findNote(id); if (!f) return;
      f.n.text = e.target.value; save(); autoGrow(e.target);
      if (!notesOn(selected).length) {}
      renderCalendar();
    });
    container.addEventListener("click", function (e) {
      var sw = e.target.closest(".swatch");
      var card = e.target.closest(".note"); if (!card) return;
      var f = findNote(card.dataset.id); if (!f) return;
      if (sw) { f.n.color = +sw.dataset.c; save(); renderDay(); return; }
      var btn = e.target.closest("[data-act]"); if (!btn) return;
      var act = btn.dataset.act;
      if (act === "color") { var p = card.querySelector(".palette"); p.hidden = !p.hidden; }
      if (act === "star") { f.n.starred = !f.n.starred; save(); renderDay(); toast(f.n.starred ? "\u2605 Note saved" : "Note unsaved"); }
      if (act === "del") card.querySelector(".confirm").hidden = false;
      if (act === "delno") card.querySelector(".confirm").hidden = true;
      if (act === "delyes") {
        state.days[f.k] = (state.days[f.k] || []).filter(function (n) { return n.id !== f.n.id; });
        if (!state.days[f.k].length) delete state.days[f.k];
        save(); renderDay(); renderCalendar(); toast("Note deleted");
      }
      if (act === "goto") { selected = f.k; var d = dateOf(f.k); viewY = d.getFullYear(); viewM = d.getMonth(); showCalTab("month"); renderCalendar(); renderDay(); }
    });
  }
  noteEvents($("notes")); noteEvents($("savedList"));
  function showCalTab(which) {
    $("calMonthView").hidden = which !== "month"; $("calSavedView").hidden = which !== "saved";
    $("calTabMonth").classList.toggle("on", which === "month"); $("calTabSaved").classList.toggle("on", which !== "month");
    if (which === "saved") renderSaved();
  }
  $("calTabMonth").addEventListener("click", function () { showCalTab("month"); });
  $("calTabSaved").addEventListener("click", function () { showCalTab("saved"); });

  // ---------- SETTINGS / BACKUP ----------
  function renderSettingsIfOpen() { if (modalOpen === "Settings & Backup") settingsModal(); }
  var APP_VERSION = 59; // shown in Settings so you can tell your phone has the newest version
  function settingsModal() {
    openModal("Settings & Backup",
      '<div class="set-lbl">Theme</div>' + themeGridHTML() +
      '<div class="setrow">' +
      '<button class="btn" id="sNotify" type="button">&#128276; Task Reminders: ' + (window.PlayerHubNotify && window.PlayerHubNotify.isOn() ? "On" : "Off") + "</button>" +
      '<button class="btn" id="sUiSound" type="button">' + (uiSoundOn() ? "&#128266; App Sounds: On" : "&#128263; App Sounds: Off") + "</button>" +
      '<button class="btn" id="sExport" type="button">&#11015;&#65039; Export Backup (JSON)</button>' +
      '<button class="btn" id="sImport" type="button">&#11014;&#65039; Import Backup (JSON)</button>' +
      '<input id="sFile" type="file" accept="application/json,.json" hidden>' +
      '<p class="modalsub" style="margin-top:10px;text-align:center">App version ' + APP_VERSION + '</p>' +
      "</div>" +
      '<div class="danger-zone"><button class="btn danger wide" id="sReset" type="button">Reset All Data</button>' +
      '<div id="sResetAsk" hidden><p class="modalsub" style="margin-top:10px">This deletes all banks, tasks, goals, and notes on this device. Export a backup first if you want to keep them.</p><div class="m-actions"><button class="btn" id="sResetNo" type="button">Cancel</button><button class="btn danger-solid" id="sResetYes" type="button">Yes, Reset Everything</button></div></div></div>' +
      '<p class="modalsub" style="margin-top:12px">Everything is saved privately on this device only.</p>', function (m) {
      wireThemeGrid(m);
      m.querySelector("#sUiSound").onclick = function () {
        var on = !uiSoundOn(); setUiSound(on); this.innerHTML = on ? "&#128266; App Sounds: On" : "&#128263; App Sounds: Off";
        if (on) uiAudio();
      };
      m.querySelector("#sNotify").onclick = function () { if (window.PlayerHubNotify) window.PlayerHubNotify.openSettings(); };
      m.querySelector("#sExport").onclick = function () {
        var blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
        var a = document.createElement("a"); a.href = URL.createObjectURL(blob);
        a.download = "player-hub-backup-" + todayKey() + ".json"; document.body.appendChild(a); a.click();
        setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
        toast("Backup exported");
      };
      m.querySelector("#sImport").onclick = function () { m.querySelector("#sFile").click(); };
      m.querySelector("#sFile").onchange = function (e) {
        var f = e.target.files && e.target.files[0]; if (!f) return;
        var r = new FileReader();
        r.onload = function () {
          try {
            var d = JSON.parse(String(r.result));
            if (!d || typeof d !== "object") throw new Error("bad");
            state = normalize(d); save(); applyTheme(); closeModal(); renderAll(); toast("Backup imported");
          } catch (err) { toast("That file is not a valid backup"); }
        };
        r.readAsText(f);
      };
      m.querySelector("#sReset").onclick = function () { m.querySelector("#sReset").hidden = true; m.querySelector("#sResetAsk").hidden = false; };
      m.querySelector("#sResetNo").onclick = function () { m.querySelector("#sReset").hidden = false; m.querySelector("#sResetAsk").hidden = true; };
      m.querySelector("#sResetYes").onclick = function () {
        var theme = state.theme; state = fresh(); state.theme = theme; state.themeV = 2; save(); closeModal(); renderAll(); toast("All data reset");
      };
    });
  }
  $("settingsBtn").addEventListener("click", settingsModal);
  $("themeBtn").addEventListener("click", themesModal);

  // ---------- day change (fresh check-offs each new day) ----------
  var lastToday = todayKey();
  function checkDayChange() {
    var t = todayKey();
    if (t !== lastToday) { lastToday = t; selected = t; var d = new Date(); viewY = d.getFullYear(); viewM = d.getMonth(); renderAll(); }
  }
  setInterval(checkDayChange, 30000);

  function renderAll() { renderCard(); renderTasks(); renderCalendar(); renderDay(); renderTimer(); if (currentTab === "home") renderHome(); }

  // ---------- hooks for sync.js ----------
  window.PlayerHub = {
    getState: function () { return state; },
    getMeta: getMeta,
    saveMeta: saveMeta,
    applyState: function (next) {
      var theme = state.theme, sound = state.sound;
      if (next && typeof next === "object" && !Array.isArray(next.folders)) next.folders = [];
      if (next && typeof next === "object" && !Array.isArray(next.links)) next.links = [];
      if (next && typeof next === "object" && !Array.isArray(next.places)) next.places = [];
      if (next && typeof next === "object" && !Array.isArray(next.memos)) next.memos = [];
      if (next && typeof next === "object" && !Array.isArray(next.playlists)) next.playlists = [];
      state = normalize(next);
      state.theme = theme; state.themeV = 2; state.sound = sound;
      state.doneAt = next && next.doneAt && typeof next.doneAt === "object" ? next.doneAt : {};
      var m = getMeta();
      m.shadow = recordMap(state);
      saveMeta();
      try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) {}
    },
    refresh: function () {
      var ae = document.activeElement;
      if (ae && ae.classList && ae.classList.contains("ntext")) {
        // typing in a note: refresh the rest but leave the note being edited alone
        var card = ae.closest(".note");
        renderCard(); renderTasks(); renderCalendar();
        var id = card && card.dataset.id;
        if (!id || !findNote(id)) { renderDay(); return; }
        var lists = [$("notes"), $("savedList")];
        lists.forEach(function (lst) {
          Array.prototype.forEach.call(lst.querySelectorAll(".note"), function (c) {
            if (c.dataset.id === id) return;
            var g = findNote(c.dataset.id);
            var ta = c.querySelector(".ntext");
            if (!g) { if (lst === $("savedList") || c.parentNode === $("notes")) c.remove(); return; }
            if (ta && ta.value !== g.n.text) { ta.value = g.n.text; autoGrow(ta); }
          });
        });
        return;
      }
      renderAll();
      if (window.PlayerHubGames) { try { window.PlayerHubGames.refresh(); } catch (e) {} }
      if (window.PlayerHubWeather && window.PlayerHubWeather.refresh) { try { window.PlayerHubWeather.refresh(); } catch (e) {} }
      if (window.PlayerHubNotes && window.PlayerHubNotes.refresh) { try { window.PlayerHubNotes.refresh(); } catch (e) {} }
      if (window.PlayerHubMusic && window.PlayerHubMusic.refresh) { try { window.PlayerHubMusic.refresh(); } catch (e) {} }
      if (window.PlayerHubDJ && window.PlayerHubDJ.refresh) { try { window.PlayerHubDJ.refresh(); } catch (e) {} }
    },
    closeSub: function () { closeSub(); },
    toast: toast,
    esc: esc,
    showTab: showTab,
    refreshHome: function () { if (currentTab === "home") renderHome(); },
    profileName: function () { return state.profile.name || ""; },
    getChips: function () { return state.chips.balance; },
    chipsSettled: function () { return state.chips.settled || ""; },
    // saved weather cities (your own account only)
    // for task reminders
    todayTasks: function () { var t = todayKey(); return todaysTasks().map(function (x) { return { id: x.id, title: x.title, remindAt: x.remindAt || "", done: isDone(x.id, t) }; }); },
    todayKey: todayKey,
    // Notes app (your own account only)
    memos: function () { return (state.memos || []).slice(); },
    newMemo: function () { var n = { id: uid(), text: "", createdAt: Date.now() }; state.memos.push(n); return n.id; },
    setMemo: function (id, text) { var n = state.memos.filter(function (x) { return x.id === id; })[0]; if (!n || n.text === text) return; n.text = String(text).slice(0, 20000); save(); },
    colorMemo: function (id, c) { var n = state.memos.filter(function (x) { return x.id === id; })[0]; c = Math.max(0, Math.min(5, c | 0)); if (!n || (n.color || 0) === c) return; n.color = c; save(); },
    noteColors: function () { return COLORS.map(function (c) { return { name: c.name, dot: c.dot, body: c.body, head: c.head, ink: c.ink }; }); },
    deleteMemo: function (id) { state.memos = state.memos.filter(function (x) { return x.id !== id; }); save(); },
    // Music playlists (names + song order only; the songs stay on each device)
    playlists: function () { return JSON.parse(JSON.stringify(state.playlists || [])); },
    newPlaylist: function (name) { var p = { id: uid(), name: String(name || "Playlist").slice(0, 60), songs: [], createdAt: Date.now() }; state.playlists.push(p); save(); return p.id; },
    setPlaylist: function (id, patch) {
      var p = (state.playlists || []).filter(function (x) { return x.id === id; })[0]; if (!p) return;
      if (patch.name != null) p.name = String(patch.name).slice(0, 60) || p.name;
      if (Array.isArray(patch.songs)) p.songs = patch.songs.slice(0, 2000).map(function (x) { return { k: String(x.k).slice(0, 300), t: String(x.t || "").slice(0, 200) }; });
      save();
    },
    deletePlaylist: function (id) { state.playlists = (state.playlists || []).filter(function (x) { return x.id !== id; }); save(); },
    places: function () { return (state.places || []).slice(); },
    addPlace: function (p) {
      var key = function (x) { return Number(x.lat).toFixed(2) + "," + Number(x.lon).toFixed(2); };
      if ((state.places || []).some(function (x) { return key(x) === key(p); })) return false;
      state.places.push({ id: uid(), name: String(p.name || "City").slice(0, 60), lat: Number(p.lat), lon: Number(p.lon) });
      save(); return true;
    },
    removePlace: function (id) { state.places = (state.places || []).filter(function (x) { return x.id !== id; }); save(); },
    chipsLastDaily: function () { return state.chips.lastDaily || ""; },
    // play chips only (never real money); the latest change wins when syncing
    setChips: function (balance, settled, lastDaily) {
      state.chips.balance = Math.max(0, Math.floor(Number(balance) || 0));
      if (settled != null) state.chips.settled = String(settled);
      if (lastDaily != null) state.chips.lastDaily = String(lastDaily);
      state.chips.updatedAt = Date.now();
      save();
      if (window.PlayerHubFriends && window.PlayerHubFriends.chipsChanged) window.PlayerHubFriends.chipsChanged();
    }
  };
  window.addEventListener("resize", fitTotal);
  applyTheme();
  stampInit();
  renderAll();
  // ---------- HOME (app icons) ----------
  function tickClock() {
    var now = new Date();
    $("homeTime").textContent = now.toLocaleTimeString([], { hour: "numeric", minute: "2-digit", second: "2-digit" });
    $("homeDate").textContent = DAYS[now.getDay()] + ", " + MONTHS[now.getMonth()] + " " + now.getDate() + ", " + now.getFullYear();
  }
  setInterval(function () { if (currentTab === "home" && !document.hidden) tickClock(); }, 1000);
  function renderHome() {
    var now = new Date();
    tickClock();
    var calIc = (BUILTIN || {})["b:cal"]; // may be inside a folder, so look it up on the icon itself
    if (calIc) { calIc.querySelector(".cal-mon").textContent = DAYS[now.getDay()].slice(0, 3).toUpperCase(); calIc.querySelector(".cal-day").textContent = String(now.getDate()); }
    var dn = doneTodayCount(), tot = todaysTasks().length;
    // three small widgets: Money total, Weather, Weekly Task (tap each to open its app)
    var wkDone = 0, wkDots = weekKeys(0).map(function (k) { var on = dayFinished(k); if (on) wkDone++; return '<i class="' + (on ? "on" : "") + (k === todayKey() ? " now" : "") + '"></i>'; }).join("");
    var wx = window.PlayerHubWeather && window.PlayerHubWeather.summary ? window.PlayerHubWeather.summary() : null;
    var left = tot - dn;
    // Money: the total, then every account with its balance
    var accts = state.banks.map(function (b) { var v = Number(b.balance) || 0; return '<span class="hwd-acct"><span>' + esc(b.name || "Account") + '</span><b' + (v < 0 ? ' class="neg"' : "") + ">" + money(v) + "</b></span>"; }).join("");
    var pt = pointsSummary();
    $("homeWidget").innerHTML =
      '<button type="button" class="hwd hwd-money" data-hw="card"><span class="hwd-lbl">&#128176; Money &middot; ' + state.banks.length + " account" + (state.banks.length === 1 ? "" : "s") + '</span><b class="hwd-big" id="hwMoney">' + money(totalBalance()) + "</b>" +
        (accts ? '<span class="hwd-accts">' + accts + "</span>" : '<span class="hwd-sub">Tap to add an account</span>') + "</button>" +
      '<button type="button" class="hwd hwd-points" data-hw="points" aria-label="Points: gift cards ' + (pt ? money(pt.money.gift.total) : "$0.00") + ", cash " + (pt ? money(pt.money.cash.total) : "$0.00") + '"><span class="hwd-lbl">&#127942; Points</span>' + (pt && pt.apps ? '<span class="hwd-pm"><span><small>&#127873; Gift cards</small><b>' + money(pt.money.gift.total) + '</b></span><span><small>&#128181; Cash</small><b>' + money(pt.money.cash.total) + '</b></span></span><span class="hwd-sub">' + pt.done + "/" + pt.apps + " done today &middot; tap to edit</span>" : '<span class="hwd-sub">' + (pt ? "Tap to add an app" : "Tap to set up") + "</span>") + "</button>" +
      '<button type="button" class="hwd hwd-wx" data-hw="weather"><span class="hwd-lbl">' + (wx ? esc(wx.name) : "&#9925; Weather") + '</span><b class="hwd-big">' + (wx ? wx.icon + " " + wx.temp : "&#9925;") + '</b><span class="hwd-sub">' + (wx ? esc(wx.text) : "Tap to set up") + "</span></button>" +
      '<button type="button" class="hwd hwd-task" data-hw="tasks" aria-label="Weekly Task, ' + wkDone + ' out of 7 days this week"><span class="hwd-lbl">&#9989; Weekly Task</span><b class="hwd-big">' + wkDone + '/7 days</b><span class="hwd-sub hwd-wk">' + wkDots + " &#128293; " + streak() + "</span></button>";
    if (window.PlayerHubWeather && window.PlayerHubWeather.prefetch) window.PlayerHubWeather.prefetch();
    renderHomeToday();
    renderCustomApps();
  }
  // ---------- PC: left and right side bars on the home screen (empty until you drag apps there) ----------
  function homeSides() { if (!state.homeSides || typeof state.homeSides !== "object") state.homeSides = { left: [], right: [], updatedAt: 0 }; ["left", "right"].forEach(function (k) { if (!Array.isArray(state.homeSides[k])) state.homeSides[k] = []; }); return state.homeSides; }
  function renderSides() {
    var S = homeSides(), grid = $("homeGrid"), used = {};
    ["left", "right"].forEach(function (side) {
      var rail = $(side === "left" ? "sideLeft" : "sideRight"); if (!rail) return;
      var html = S[side].map(function (k) {
        var node = grid.querySelector('.app[data-key="' + k.replace(/"/g, "") + '"]'); if (!node) return "";
        used[k] = true;
        var ic = node.querySelector(".app-ic"), nm = node.querySelector(".app-nm");
        return '<div class="side-app" data-key="' + esc(k) + '"><button type="button" class="side-open" title="' + esc(nm ? nm.textContent : "") + '">' + (ic ? ic.outerHTML : "") + '<span class="side-nm">' + esc(nm ? nm.textContent : "") + '</span></button><button type="button" class="side-x" aria-label="Take ' + esc(nm ? nm.textContent : "app") + ' off the side" title="Take off the side">&times;</button></div>';
      }).join("");
      rail.innerHTML = html + '<div class="side-empty">' + (html ? "Drag more apps here" : "Drag apps here") + "</div>";
    });
    Array.prototype.forEach.call(grid.querySelectorAll(".app[data-key]"), function (b) { b.classList.toggle("on-side", !!used[b.dataset.key]); });
  }
  function addToSide(key, side) {
    var S = homeSides();
    S.left = S.left.filter(function (k) { return k !== key; }); S.right = S.right.filter(function (k) { return k !== key; });
    S[side].push(key); S.updatedAt = Date.now(); save(); renderSides();
  }
  function takeOffSide(key) {
    var S = homeSides();
    S.left = S.left.filter(function (k) { return k !== key; }); S.right = S.right.filter(function (k) { return k !== key; });
    S.updatedAt = Date.now(); save(); renderSides();
  }
  function launchKey(key) {
    if (key.indexOf("f:") === 0) { openFolder(key.slice(2)); return; }
    if (key.indexOf("l:") === 0) { var l = state.links.filter(function (x) { return x.id === key.slice(2); })[0]; if (l && cleanUrl(l.url)) openSavedLink(cleanUrl(l.url)); return; }
    var go = key.slice(2);
    if (go === "points" || go === "health" || go === "recipes") { openSub(go); return; }
    if (go === "settings") { settingsModal(); return; }
    showTab(go);
  }
  ["sideLeft", "sideRight"].forEach(function (id) {
    $(id).addEventListener("click", function (e) {
      var it = e.target.closest(".side-app"); if (!it) return;
      if (e.target.closest(".side-x")) { takeOffSide(it.dataset.key); return; }
      launchKey(it.dataset.key);
    });
  });
  function railAt(x, y) {
    var list = document.elementsFromPoint ? document.elementsFromPoint(x, y) : [];
    for (var i = 0; i < list.length; i++) if (list[i].classList && list[i].classList.contains("side-rail")) return list[i];
    return null;
  }
  // ---------- home: Points widget (reads what the Points page saved; changes are made in Points) ----------
  function fmtPts(n) { return Math.round(n).toLocaleString(); }
  function pointsData() {
    var d = null;
    try { d = window.PlayerHubSync && window.PlayerHubSync.points ? window.PlayerHubSync.points() : null; } catch (e) {}
    if (!d) { try { d = JSON.parse(localStorage.getItem("pointsTracker.v1") || "null"); } catch (e) { d = null; } }
    return d && Array.isArray(d.apps) ? d : null;
  }
  function pointsApps(d) { return d.apps.filter(function (a) { return a && typeof a.name === "string"; }); }
  // gift card and cash money: what you have (entries you added in Points) + goal worth x progress (gift card apps with no worth: 1,000 points = $1)
  function pointsMoney(d) {
    var apps = pointsApps(d), out = { gift: { have: 0, up: 0 }, cash: { have: 0, up: 0 } };
    var payOf = function (id) { for (var i = 0; i < apps.length; i++) if (String(apps[i].id) === String(id)) return apps[i].pay === "cash" ? "cash" : "gift"; return null; };
    (Array.isArray(d.balances) ? d.balances : []).forEach(function (b) { var t = b && payOf(b.app); if (t && isFinite(+b.amt)) out[t].have += +b.amt; });
    apps.forEach(function (a) {
      var p = Math.max(0, +a.points || 0), w = Math.max(0, +a.worth || 0), g = Math.max(1, +a.goal || 1), t = a.pay === "cash" ? "cash" : "gift";
      // the app's own rate when its goal has a worth set (worth x progress, like cash apps);
      // a gift card app with no worth set counts every 1,000 points as $1
      if (w) out[t].up += w * Math.min(1, p / g);
      else if (t === "gift") out.gift.up += p / 1000;
    });
    out.gift.total = out.gift.have + out.gift.up; out.cash.total = out.cash.have + out.cash.up;
    return out;
  }
  function pointsSummary() {
    var d = pointsData(); if (!d) return null;
    var t = todayKey(), out = { total: 0, apps: 0, done: 0, today: 0, money: pointsMoney(d) };
    pointsApps(d).forEach(function (a) {
      out.apps++; out.total += Number(a.points) || 0;
      var e = a.log && a.log[t];
      if (e && e.done) { out.done++; out.today += Number(e.amt) || 0; }
    });
    return out;
  }
  // edit points right from the widget
  function savePoints(appId, val) {
    val = Math.round(Number(val)); if (!isFinite(val)) return;
    var uid = null; try { uid = window.PlayerHubSync && window.PlayerHubSync._state ? window.PlayerHubSync._state().uid : null; } catch (e) {}
    // this device's saved Points list, when it belongs to the same account (or nobody is signed in)
    try {
      var raw = JSON.parse(localStorage.getItem("pointsTracker.v1") || "null");
      if (raw && Array.isArray(raw.apps) && (uid ? raw.owner === uid : !raw.owner)) {
        raw.apps.forEach(function (a) { if (a && String(a.id) === String(appId)) { a.points = val; a.u = Math.max(Date.now(), (Number(a.u) || 0) + 1); } });
        localStorage.setItem("pointsTracker.v1", JSON.stringify(raw));
      }
    } catch (e) {}
    var done = function () { if (--ptPending > 0) return; renderHome(); if ($("ptSheet")) paintPointsSheet(); };
    ptPending++;
    // one save at a time, in the order you tapped
    if (uid && window.PlayerHubSync.setPoints) ptChain = ptChain.then(function () { return window.PlayerHubSync.setPoints(appId, val); }).then(done, function (err) { console.warn("Points save failed:", err && err.code ? err.code : err); toast("Couldn't save to your account just now. Try again or open Points."); done(); });
    else done();
  }
  var ptChain = Promise.resolve(), ptPending = 0;
  function paintPointsSheet() {
    var box = $("ptSheet"); if (!box) return;
    var d = pointsData();
    if (!d || !pointsApps(d).length) { box.innerHTML = '<p class="modalsub">No Points apps yet. Open Points to add one.</p><div class="m-actions"><button class="btn primary" type="button" data-pt="open">Open Points</button></div>'; return; }
    var devs = (Array.isArray(d.devices) ? d.devices : []).filter(function (x) { return x && pointsApps(d).some(function (a) { return a.device === x.id; }); }), multi = devs.length > 1;
    var devName = function (id) { for (var i = 0; i < devs.length; i++) if (devs[i].id === id) return devs[i].name; return ""; };
    // pick a device first; the last one you picked is remembered on this device
    var sel = "*"; try { sel = localStorage.getItem("aio-points-dev") || ""; } catch (e) {}
    if (sel !== "*" && !devs.some(function (x) { return x.id === sel; })) sel = devs.length ? devs[0].id : "*";
    if (!multi) sel = "*";
    var shown = sel === "*" ? d : { apps: pointsApps(d).filter(function (a) { return a.device === sel; }), balances: d.balances, devices: d.devices };
    var m = pointsMoney(shown);
    box.innerHTML =
      (multi ? '<div class="pt-devs" role="group" aria-label="Device">' + devs.map(function (x) { return '<button type="button" data-ptdev="' + esc(x.id) + '" aria-pressed="' + (sel === x.id) + '">' + esc(x.name) + "</button>"; }).join("") + '<button type="button" data-ptdev="*" aria-pressed="' + (sel === "*") + '">All</button></div>' : "") +
      '<div class="pt-money"><div><span>&#127873; Gift cards</span><b>' + money(m.gift.total) + '</b><small>Have ' + money(m.gift.have) + " &middot; From points " + money(m.gift.up) + '</small></div>' +
      '<div><span>&#128181; Cash</span><b>' + money(m.cash.total) + '</b><small>Have ' + money(m.cash.have) + " &middot; Upcoming " + money(m.cash.up) + "</small></div></div>" +
      pointsApps(shown).map(function (a) {
        var p = +a.points || 0, g = Math.max(1, +a.goal || 1), pct = Math.min(100, Math.max(0, Math.round(p / g * 100)));
        return '<div class="pt-app" data-id="' + esc(a.id) + '"><div class="pt-top"><b>' + esc(a.name) + (multi && sel === "*" ? ' <small>(' + esc(devName(a.device)) + ")</small>" : "") + '</b><span class="pt-tag' + (a.pay === "cash" ? " cash" : "") + '">' + (a.pay === "cash" ? "Cash" : "Gift card") + "</span></div>" +
          '<div class="pt-bar"><i style="width:' + pct + '%"></i></div>' +
          '<div class="pt-row"><label class="pt-num"><input type="number" inputmode="numeric" value="' + p + '" aria-label="Points for ' + esc(a.name) + '"><span>of ' + g.toLocaleString() + "</span></label>" +
          '<span class="pt-q"><button type="button" class="btn sm" data-pt="-10">&minus;10</button><button type="button" class="btn sm" data-pt="10">+10</button><button type="button" class="btn sm" data-pt="50">+50</button><button type="button" class="btn sm" data-pt="100">+100</button></span></div></div>';
      }).join("") +
      '<div class="m-actions"><button class="btn" type="button" data-pt="open">Open Points</button><button class="btn primary" type="button" data-pt="close">Done</button></div>';
  }
  function pointsSheet() {
    openModal("Points", '<div id="ptSheet"></div>', function (m) {
      paintPointsSheet();
      var box = m.querySelector("#ptSheet");
      box.addEventListener("click", function (e) {
        var dv = e.target.closest("[data-ptdev]");
        if (dv) { try { localStorage.setItem("aio-points-dev", dv.dataset.ptdev); } catch (er) {} paintPointsSheet(); return; }
        var b = e.target.closest("[data-pt]"); if (!b) return;
        var act = b.dataset.pt;
        if (act === "open") { closeModal(); openSub("points"); return; }
        if (act === "close") { closeModal(); return; }
        var row = b.closest(".pt-app"); if (!row) return;
        var inp = row.querySelector("input"), v = (Number(inp.value) || 0) + Number(act);
        inp.value = v; savePoints(row.dataset.id, v);
      });
      box.addEventListener("change", function (e) {
        var inp = e.target.closest(".pt-num input"); if (!inp || inp.value === "") return;
        savePoints(inp.closest(".pt-app").dataset.id, inp.value);
      });
      box.addEventListener("keydown", function (e) { if (e.key === "Enter" && e.target.closest(".pt-num input")) e.target.blur(); });
    });
  }
  // ---------- home: small calendar + today's tasks, right under the clock ----------
  var htOff = 0; // months away from this month in the small calendar
  function renderHomeToday() {
    var now = new Date(), t = todayKey();
    var base = new Date(now.getFullYear(), now.getMonth() + htOff, 1), y = base.getFullYear(), m = base.getMonth();
    $("htMonth").textContent = MONTHS[m] + (y !== now.getFullYear() ? " " + y : "");
    var start = new Date(y, m, 1 - base.getDay()), cells = "";
    for (var i = 0; i < 42; i++) {
      var d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i), k = keyOf(d);
      if (i === 35 && d.getMonth() !== m) break;
      var cls = "ht-day" + (d.getMonth() !== m ? " other" : "") + (k === t ? " today" : "") + (holidaysOn(k).length ? " hol" : "") + (dayFinished(k) ? " fin" : "");
      var dot = notesOn(k).length ? '<i class="ht-dot"></i>' : "";
      cells += '<button type="button" class="' + cls + '" data-k="' + k + '" aria-label="' + DAYS[d.getDay()] + ", " + MONTHS[d.getMonth()] + " " + d.getDate() + '">' + d.getDate() + dot + "</button>";
    }
    $("htGrid").innerHTML = cells;
    var list = todaysTasks(), dn = list.filter(function (x) { return isDone(x.id, t); }).length;
    $("htTaskTitle").innerHTML = "Today's tasks <span>" + dn + "/" + list.length + "</span>";
    // not-done first, then done, so what's left is on top
    var sorted = list.filter(function (x) { return !isDone(x.id, t); }).concat(list.filter(function (x) { return isDone(x.id, t); }));
    var MAX = 7, rows = sorted.slice(0, MAX).map(function (x) {
      var on = isDone(x.id, t);
      return '<div class="ht-row' + (on ? " done" : "") + '" data-id="' + esc(x.id) + '"><button type="button" class="ht-ck" data-ht-ck aria-label="' + (on ? "Uncheck " : "Check off ") + esc(x.title) + '">' + (on ? CK : UN) + '</button><button type="button" class="ht-tt" data-ht="tasks">' + esc(x.title) + (x.remindAt ? ' <small>&#9200; ' + fmtTime12(x.remindAt) + "</small>" : "") + "</button></div>";
    });
    if (sorted.length > MAX) rows.push('<button type="button" class="ht-more" data-ht="tasks">+' + (sorted.length - MAX) + " more</button>");
    $("htList").innerHTML = rows.length ? rows.join("") : '<div class="ht-empty">No tasks today. Tap <b>+ Add</b> to add one.</div>';
  }
  $("htPrev").addEventListener("click", function () { htOff--; renderHomeToday(); });
  $("htNext").addEventListener("click", function () { htOff++; renderHomeToday(); });
  $("htAdd").addEventListener("click", function () { taskModal(null, "", true, todayKey()); });
  $("htGrid").addEventListener("click", function (e) {
    var c = e.target.closest(".ht-day"); if (!c) return;
    selected = c.dataset.k; var d = dateOf(selected); viewY = d.getFullYear(); viewM = d.getMonth();
    showTab("cal");
  });
  $("homeToday").addEventListener("click", function (e) {
    var ck = e.target.closest("[data-ht-ck]");
    if (ck) { var id = ck.closest(".ht-row").dataset.id, t = todayKey(); setDone(id, t, !isDone(id, t)); renderAll(); return; }
    var g = e.target.closest("[data-ht]"); if (!g) return;
    if (g.dataset.ht === "cal") { htOff = 0; selected = todayKey(); var n = new Date(); viewY = n.getFullYear(); viewM = n.getMonth(); }
    showTab(g.dataset.ht);
  });
  // ---------- custom link apps ("+ Add App"), saved only in your own account ----------
  var APP_COLORS = ["#3B82F6", "#10B981", "#F59E0B", "#EF4444", "#8B5CF6", "#EC4899", "#14B8A6", "#64748B"];
  // Open a saved home-screen link. In the Windows "All in One" app (Edge), hand it to Opera GX
  // through the allinoneopera:// helper installed on the laptop; phones and other devices keep window.open.
  function openSavedLink(url) {
    var ua = navigator.userAgent || "";
    var mobile = /iPhone|iPad|iPod|Android/i.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    if (!mobile && /Windows NT/i.test(ua) && /^https:\/\//i.test(url)) {
      try {
        var a = document.createElement("a");
        a.href = "allinoneopera://open?url=" + encodeURIComponent(url);
        a.style.display = "none";
        document.body.appendChild(a);
        a.click();
        setTimeout(function () { try { a.remove(); } catch (e2) {} }, 1000);
        return;
      } catch (e) {}
    }
    if (mobile && openNativeApp(url)) return;
    window.open(url, "_blank", "noopener,noreferrer");
  }
  // Phones: open well-known services in their own installed app instead of a browser inside the hub.
  // Android: an intent link opens the app, and Chrome goes to the website by itself when the app isn't installed.
  // iPhone/iPad: try the app's own link; if the app doesn't open, offer the website and remember that for a week.
  var NATIVE_APPS = [
    { d: ["discord.com", "discord.gg"], ios: "discord://", pkg: "com.discord", and: "discord" },
    { d: ["roblox.com"], ios: "roblox://", pkg: "com.roblox.client", and: "robloxmobile" },
    { d: ["ebay.com"], ios: "ebay://", pkg: "com.ebay.mobile", and: "ebay" },
    { d: ["amazon.com"], ios: "com.amazon.mobile.shopping.web://", pkg: "com.amazon.mShop.android.shopping", and: "com.amazon.mobile.shopping" },
    { d: ["spotify.com"], ios: "spotify://", pkg: "com.spotify.music", and: "spotify" },
    { d: ["youtube.com", "youtu.be"], ios: "youtube://", pkg: "com.google.android.youtube", and: "vnd.youtube" },
    { d: ["netflix.com"], ios: "nflx://", pkg: "com.netflix.mediaclient", and: "nflx" },
    { d: ["drive.google.com"], ios: "googledrive://", pkg: "com.google.android.apps.docs" },
    { d: ["mail.google.com", "gmail.com"], ios: "googlegmail://", pkg: "com.google.android.gm" },
    { d: ["paypal.com"], ios: "paypal://", pkg: "com.paypal.android.p2pmobile", and: "paypal" },
    { d: ["cash.app"], ios: "cashme://", pkg: "com.squareup.cash", and: "cashme" },
    { d: ["chime.com"], ios: "", pkg: "com.onedebit.chime" },
    { d: ["capcut.com"], ios: "capcut://", pkg: "com.lemon.lvoverseas" }
  ];
  function nativeAppFor(url) {
    var h; try { h = new URL(url).hostname.toLowerCase(); } catch (e) { return null; }
    for (var i = 0; i < NATIVE_APPS.length; i++) for (var j = 0; j < NATIVE_APPS[i].d.length; j++) { var d = NATIVE_APPS[i].d[j]; if (h === d || h.slice(-(d.length + 1)) === "." + d) return NATIVE_APPS[i]; }
    return null;
  }
  // Android: open the app through its own link type (like discord:// or vnd.youtube://), which Chrome hands straight to the app.
  // Apps without one use their web address tied to the app. Either way Chrome opens the website if the app isn't installed.
  function androidIntent(url, app) {
    var u = new URL(url), fb = ";S.browser_fallback_url=" + encodeURIComponent(url) + ";end";
    if (app.and) return "intent://#Intent;scheme=" + app.and + ";package=" + app.pkg + fb;
    return "intent://" + u.host + u.pathname + u.search + "#Intent;scheme=https;package=" + app.pkg + fb;
  }
  // leave the hub completely (top window, same tab) so Android hands the link to the app instead of an in-app browser
  function goTop(href) { try { (window.top || window).location.href = href; } catch (e) { location.href = href; } }
  function openNativeApp(url) {
    var app = nativeAppFor(url); if (!app) return false;
    var ua = navigator.userAgent || "";
    if (/Android/i.test(ua)) { goTop(androidIntent(url, app)); return true; }
    if (!app.ios) return false;
    var key = "aio-noapp-" + app.pkg, seen = 0;
    try { seen = +localStorage.getItem(key) || 0; } catch (e) {}
    if (seen && Date.now() - seen < 7 * 86400000) return false; // this phone didn't have the app lately: open the website
    var left = false;
    var onHide = function () { if (document.hidden) { left = true; try { localStorage.removeItem(key); } catch (e) {} } };
    document.addEventListener("visibilitychange", onHide);
    goTop(app.ios);
    setTimeout(function () {
      document.removeEventListener("visibilitychange", onHide);
      if (left || document.hidden) return;
      try { localStorage.setItem(key, String(Date.now())); } catch (e) {}
      openModal("Open the website?", '<p class="modalsub">The app didn\'t open, so it may not be on this phone. You can use the website instead.</p><div class="m-actions"><button class="btn" type="button" id="naNo">Cancel</button><button class="btn primary" type="button" id="naWeb">Open website</button></div>', function (m) {
        m.querySelector("#naNo").onclick = closeModal;
        m.querySelector("#naWeb").onclick = function () { closeModal(); window.open(url, "_blank", "noopener,noreferrer"); };
      });
    }, 1600);
    return true;
  }
  function cleanUrl(raw) {
    var s = String(raw || "").trim(); if (!s) return null;
    if (!/^[a-z][a-z0-9+.-]*:/i.test(s)) s = "https://" + s;
    try { var u = new URL(s); if (u.protocol !== "https:" || !u.hostname || u.hostname.indexOf(".") < 0) return null; return u.href; } catch (e) { return null; }
  }
  // logo look-up services, used when the site's own files don't give a logo (or only a tiny one)
  function serviceIcons(u) {
    return [
      "https://t3.gstatic.com/faviconV2?client=SOCIAL&type=FAVICON&fallback_opts=TYPE,SIZE,URL&url=" + encodeURIComponent(u.origin) + "&size=128",
      "https://icons.duckduckgo.com/ip3/" + u.hostname + ".ico"
    ];
  }
  function isService(url) { return /^https:\/\/(t3\.gstatic\.com\/faviconV2|icons\.duckduckgo\.com\/)/.test(url); }
  function iconCandidates(l) {
    var out = [];
    if (l.icon) out.push(l.icon);
    try {
      var u = new URL(l.url), dir = u.href.replace(/[?#].*$/, "").replace(/[^/]*$/, ""), svc = serviceIcons(u);
      // big app-style icons first, then a look-up service, then the small favicon files
      out.push(dir + "apple-touch-icon.png", u.origin + "/apple-touch-icon.png", svc[0]);
      ["icon-192.png", "favicon.png", "favicon.ico", "images/favicon.ico"].forEach(function (f) { out.push(dir + f); });
      out.push(u.origin + "/favicon.ico", svc[1]);
    } catch (e) {}
    return out.filter(function (x, i, a) { return a.indexOf(x) === i; });
  }
  // look at the site's own page for its logo (works when the site allows it, like GitHub Pages)
  function findSiteIcon(l) {
    if (!window.fetch || l.icon) return;
    fetch(l.url, { mode: "cors", credentials: "omit" }).then(function (r) { return r.ok ? r.text() : ""; }).then(function (html) {
      if (!html) return;
      var doc = new DOMParser().parseFromString(html, "text/html"), best = null;
      Array.prototype.forEach.call(doc.querySelectorAll('link[rel~="icon"],link[rel="apple-touch-icon"],link[rel="shortcut icon"]'), function (el) {
        var href = el.getAttribute("href"); if (!href) return;
        var rel = (el.getAttribute("rel") || "").toLowerCase();
        if (!best || rel.indexOf("apple-touch") >= 0 || (/\.svg$/i.test(href) && best.rel.indexOf("apple") < 0)) best = { href: href, rel: rel };
      });
      if (!best) return;
      var abs; try { abs = new URL(best.href, l.url).href; } catch (e) { return; }
      if (!/^https:/.test(abs)) return;
      var cur = state.links.filter(function (x) { return x.id === l.id; })[0];
      if (cur && !cur.icon) { cur.icon = abs; save(); renderHome(); }
    }).catch(function () {});
  }
  function linkIconHTML(l) {
    var letter = esc((l.name || "?").trim().charAt(0).toUpperCase() || "?");
    return '<span class="app-ic ic-link" style="--tint:' + APP_COLORS[(l.color || 0) % APP_COLORS.length] + '"><span class="lk-letter">' + letter + '</span>' +
      '<img class="lk-img" alt="" referrerpolicy="no-referrer" data-i="0"></span>';
  }
  // In the space themes a logo should sit right on its tile, not on a white square.
  // When a site lets us read its logo (CORS), we take the white plate off and lighten black logos;
  // otherwise big app icons fill the whole tile and small ones sit on it with a soft glow.
  var logoCache = {}; // url -> { k: "full" | "fit", src } or "x" when the site does not allow reading it
  function processLogo(im, url) {
    var S = 128, cv = document.createElement("canvas"); cv.width = cv.height = S;
    var cx = cv.getContext("2d", { willReadFrequently: true });
    var w = im.naturalWidth, h = im.naturalHeight, sc = Math.min(S / w, S / h);
    var dw = Math.max(1, Math.round(w * sc)), dh = Math.max(1, Math.round(h * sc)), ox = (S - dw) >> 1, oy = (S - dh) >> 1;
    cx.imageSmoothingQuality = "high";
    cx.drawImage(im, ox, oy, dw, dh);
    var data = cx.getImageData(0, 0, S, S), p = data.data; // throws when the site does not allow reading
    var n = 0, clear = 0, white = 0, edge = [];
    function look(x, y) {
      var k = (y * S + x) * 4; n++; edge.push(y * S + x);
      if (p[k + 3] < 40) clear++; else if (p[k] > 230 && p[k + 1] > 230 && p[k + 2] > 230) white++;
    }
    for (var x = ox; x < ox + dw; x++) { look(x, oy); look(x, oy + dh - 1); }
    for (var y = oy + 1; y < oy + dh - 1; y++) { look(ox, y); look(ox + dw - 1, y); }
    var solid = n - clear;
    if (clear / n < 0.55 && !(solid && white / solid > 0.6)) return { k: "full", src: url }; // a complete app icon with its own colour
    if (clear / n >= 0.55) { /* already see-through */ } else {
      // flood out the white plate from the edges, softening the rim
      var seen = new Uint8Array(S * S), q = edge.slice();
      while (q.length) {
        var i = q.pop(); if (seen[i]) continue; seen[i] = 1;
        var k = i * 4, mn = Math.min(p[k], p[k + 1], p[k + 2]), mx = Math.max(p[k], p[k + 1], p[k + 2]);
        if (p[k + 3] < 40) { p[k + 3] = 0; } else if (mn > 214 && mx - mn < 28) { p[k + 3] = 0; } else { if (mn > 175 && mx - mn < 34) p[k + 3] = Math.round(p[k + 3] * (214 - mn) / 39); continue; }
        var ix = i % S, iy = (i / S) | 0;
        if (ix > 0) q.push(i - 1); if (ix < S - 1) q.push(i + 1); if (iy > 0) q.push(i - S); if (iy < S - 1) q.push(i + S);
      }
    }
    // a mostly black, colourless logo would vanish on a dark tile: turn it light
    var dark = 0, vis = 0;
    for (var j = 0; j < p.length; j += 4) { if (p[j + 3] < 60) continue; vis++; var a = Math.max(p[j], p[j + 1], p[j + 2]), b = Math.min(p[j], p[j + 1], p[j + 2]); if (a < 90 && a - b < 40) dark++; }
    if (!vis) return null;
    if (dark / vis > 0.55) for (var j2 = 0; j2 < p.length; j2 += 4) { var a2 = Math.max(p[j2], p[j2 + 1], p[j2 + 2]), b2 = Math.min(p[j2], p[j2 + 1], p[j2 + 2]); if (a2 - b2 < 40) { p[j2] = 255 - p[j2]; p[j2 + 1] = 255 - p[j2 + 1]; p[j2 + 2] = 255 - p[j2 + 2]; } }
    cx.putImageData(data, 0, 0);
    // trim to the logo and centre it
    var x0 = S, y0 = S, x1 = -1, y1 = -1;
    for (var yy = 0; yy < S; yy++) for (var xx = 0; xx < S; xx++) if (p[(yy * S + xx) * 4 + 3] > 24) { if (xx < x0) x0 = xx; if (xx > x1) x1 = xx; if (yy < y0) y0 = yy; if (yy > y1) y1 = yy; }
    if (x1 < 0) return null;
    var bw = x1 - x0 + 1, bh = y1 - y0 + 1, out = document.createElement("canvas"); out.width = out.height = S;
    var oc = out.getContext("2d"), f = Math.min(S / bw, S / bh); oc.imageSmoothingQuality = "high";
    oc.drawImage(cv, x0, y0, bw, bh, (S - bw * f) / 2, (S - bh * f) / 2, bw * f, bh * f);
    return { k: "fit", src: out.toDataURL("image/png") };
  }
  function wireIcon(btn, l) {
    var img = btn.querySelector(".lk-img"), ic = btn.querySelector(".app-ic"), list = iconCandidates(l), i = 0;
    if (!img || !list.length) { if (img) img.remove(); return; }
    var fancy = iconStyle() !== "classic";
    function shown(kind) { ic.classList.add("has-img"); if (kind) ic.classList.add("lk-" + kind); if (btn.dataset.key) refreshMinis(btn.dataset.key); }
    function next() { i++; if (i < list.length) tryOne(); else img.remove(); }
    function plain(url) {
      img.onload = function () {
        if (img.naturalWidth <= (isService(url) ? 20 : 8)) return next(); // a service's tiny stand-in globe is not a logo
        if (fancy) { if (!logoCache[url]) logoCache[url] = "x"; shown(img.naturalWidth >= 96 ? "full" : "fit"); } else shown("");
      };
      img.onerror = next;
      img.src = url;
    }
    function use(r, url) { img.onload = function () { shown(r.k); }; img.onerror = function () { plain(url); }; img.src = r.src; }
    function tryOne() {
      var url = list[i], c = logoCache[url];
      if (!fancy || c === "x") return plain(url);
      if (c) return use(c, url);
      var probe = new Image();
      probe.crossOrigin = "anonymous"; probe.referrerPolicy = "no-referrer";
      probe.onload = function () {
        if (probe.naturalWidth <= (isService(url) ? 20 : 8)) return next();
        var r = null; try { r = processLogo(probe, url); } catch (e) { r = null; }
        if (!r) { logoCache[url] = "x"; return plain(url); }
        logoCache[url] = r; use(r, url);
      };
      probe.onerror = function () { plain(url); }; // missing, or the site does not allow reading it
      probe.src = url;
    }
    tryOne();
  }
  // ---------- home grid: order, wiggle mode and dragging ----------
  var BUILTIN = {};
  Array.prototype.forEach.call($("homeGrid").querySelectorAll(".app[data-go]"), function (b) { b.dataset.key = "b:" + b.dataset.go; BUILTIN[b.dataset.key] = b; });
  var homeEditing = false, homeDragging = false;
  var homeNodes = {}, linkNodes = {};
  function homeFolders() { if (!state.homeOrder) state.homeOrder = { order: [], folders: {}, updatedAt: 0 }; if (!state.homeOrder.folders || typeof state.homeOrder.folders !== "object") state.homeOrder.folders = {}; return state.homeOrder.folders; }
  function miniIcon(k) {
    var n = homeNodes[k], ic = n && n.querySelector(".app-ic"); if (!ic) return "";
    var c = ic.cloneNode(true);
    Array.prototype.forEach.call(c.querySelectorAll(".app-badge,.app-del,.fout"), function (x) { x.remove(); });
    c.removeAttribute("id"); Array.prototype.forEach.call(c.querySelectorAll("[id]"), function (x) { x.removeAttribute("id"); });
    return c.outerHTML;
  }
  function folderTileHTML(fid, f) {
    var minis = (f.items || []).slice(0, 9).map(function (k) { return '<span class="fmini" data-k="' + esc(k) + '">' + miniIcon(k) + "</span>"; }).join("");
    var longWord = String(f.name || "").split(/\s+/).some(function (w) { return w.length >= 10; });
    return '<span class="app-ic ic-folder"><span class="fgrid">' + minis + '</span></span><span class="app-nm' + (longWord ? " nm-long" : "") + '">' + esc(f.name || "Folder") + "</span>";
  }
  function refreshMinis(k) {
    Array.prototype.forEach.call(document.querySelectorAll('.fmini[data-k="' + k + '"]'), function (m) { m.innerHTML = miniIcon(k); });
  }
  // where an app shows: what you picked in Edit App, or laptop only for links that open a program on the laptop (local.app links)
  function linkWhere(l) {
    if (l.where === "pc" || l.where === "all") return l.where;
    try { return new URL(l.url).hostname === "local.app" ? "pc" : "all"; } catch (e) { return "all"; }
  }
  // phones and tablets: apps set to "Laptop only" are hidden (they show faded while you edit the home screen, so you can change them back)
  (function () { var ua = navigator.userAgent || ""; if (/iPhone|iPad|iPod|Android/i.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1) || /[?&]phone=1/.test(location.search)) document.documentElement.classList.add("is-phone"); })();
  function renderCustomApps() {
    if (homeDragging) return;
    var grid = $("homeGrid");
    while (grid.firstChild) grid.removeChild(grid.firstChild);
    Object.keys(BUILTIN).forEach(function (k) { if (BUILTIN[k].parentNode) BUILTIN[k].parentNode.removeChild(BUILTIN[k]); });
    var nodes = {}, keys = Object.keys(BUILTIN);
    keys.forEach(function (k) { nodes[k] = BUILTIN[k]; });
    var fresh = [];
    (state.links || []).forEach(function (l) {
      var sig = JSON.stringify([l.name, l.url, l.color, l.icon, iconStyle(), linkWhere(l)]), cached = linkNodes[l.id];
      if (cached && cached.sig === sig) { var cb = cached.node; cb.classList.remove("dragging", "merge-target"); cb.style.transform = ""; nodes[cb.dataset.key] = cb; keys.push(cb.dataset.key); return; }
      var b = document.createElement("button");
      b.type = "button"; b.className = "app" + (linkWhere(l) === "pc" ? " pc-only" : ""); b.dataset.link = l.id; b.dataset.key = "l:" + l.id; b.title = l.name;
      var longWord = String(l.name || "").split(/\s+/).some(function (w) { return w.length >= 10; });
      b.innerHTML = linkIconHTML(l) + '<span class="app-nm' + (longWord ? " nm-long" : "") + '">' + esc(l.name) + '</span><span class="app-del" role="button" aria-label="Remove ' + esc(l.name) + '">&#8722;</span>';
      nodes[b.dataset.key] = b; keys.push(b.dataset.key); fresh.push([b, l]);
      linkNodes[l.id] = { sig: sig, node: b };
    });
    homeNodes = nodes;
    // folders: drop missing apps, and remove folders that end up empty
    var F = homeFolders(), inFolder = {};
    Object.keys(F).forEach(function (fid) {
      F[fid].items = (F[fid].items || []).filter(function (k) { return nodes[k] && !inFolder[k] && (inFolder[k] = fid); });
      if (!F[fid].items.length) delete F[fid];
    });
    var saved = (state.homeOrder && Array.isArray(state.homeOrder.order)) ? state.homeOrder.order : [];
    var order = saved.filter(function (k) { return k.indexOf("f:") === 0 ? !!F[k.slice(2)] : (nodes[k] && !inFolder[k]); });
    Object.keys(F).forEach(function (fid) { if (order.indexOf("f:" + fid) < 0) order.push("f:" + fid); });
    keys.forEach(function (k) { if (!inFolder[k] && order.indexOf(k) < 0) order.push(k); });
    fresh.forEach(function (p) { wireIcon(p[0], p[1]); if (!p[1].icon && !p[1].iconTried) { p[1].iconTried = true; findSiteIcon(p[1]); } });
    order.forEach(function (k) {
      if (k.indexOf("f:") === 0) {
        var fid = k.slice(2), t = document.createElement("button");
        t.type = "button"; t.className = "app"; t.dataset.folder = fid; t.dataset.key = k; t.title = F[fid].name || "Folder";
        t.innerHTML = folderTileHTML(fid, F[fid]);
        grid.appendChild(t);
      } else grid.appendChild(nodes[k]);
    });
    var add = document.createElement("button");
    add.type = "button"; add.className = "app"; add.id = "addAppBtn";
    add.innerHTML = '<span class="app-ic ic-add">+</span><span class="app-nm">Add App</span>';
    grid.appendChild(add);
    var nf = document.createElement("button");
    nf.type = "button"; nf.className = "app"; nf.id = "newFolderBtn";
    nf.innerHTML = '<span class="app-ic ic-add ic-newf"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7.5A2.5 2.5 0 0 1 5.5 5h3.6l2 2.2h7.4A2.5 2.5 0 0 1 21 9.7v7.8a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5z"/><path d="M12 10.8v5.4M9.3 13.5h5.4"/></svg></span><span class="app-nm">New Folder</span>';
    grid.appendChild(nf);
    renderSides();
    if ($("folderSheet") && !$("folderSheet").hidden) renderFolderSheet();
  }
  function saveHomeOrder() {
    var keys = Array.prototype.map.call($("homeGrid").querySelectorAll(".app[data-key]"), function (b) { return b.dataset.key; });
    state.homeOrder = { order: keys, folders: homeFolders(), updatedAt: Date.now() };
    save();
  }
  // drop one app onto another app or a folder: makes or fills a folder
  function mergeIntoFolder(dragKey, targetKey) {
    if (dragKey.indexOf("f:") === 0 || dragKey === targetKey) return false;
    var F = homeFolders(), fid;
    if (targetKey.indexOf("f:") === 0) { fid = targetKey.slice(2); if (!F[fid]) return false; F[fid].items.push(dragKey); }
    else {
      fid = uid();
      F[fid] = { name: "Folder", items: [targetKey, dragKey] };
      var t = $("homeGrid").querySelector('.app[data-key="' + targetKey + '"]');
      if (t) { var ph = document.createElement("span"); ph.className = "app"; ph.dataset.key = "f:" + fid; $("homeGrid").insertBefore(ph, t); }
    }
    var d = $("homeGrid").querySelector('.app[data-key="' + dragKey + '"]'); if (d) d.remove();
    var t2 = $("homeGrid").querySelector('.app[data-key="' + targetKey + '"]'); if (t2 && targetKey.indexOf("f:") !== 0) t2.remove();
    saveHomeOrder(); renderHome();
    return fid;
  }
  // ---------- make a folder by ticking apps (New Folder tile, or "Add or remove apps" in an open folder) ----------
  function homeKeysInOrder() {
    var F = homeFolders(), out = [], seen = {};
    var push = function (k) { if (homeNodes[k] && !seen[k]) { seen[k] = 1; out.push(k); } };
    Array.prototype.forEach.call($("homeGrid").querySelectorAll(".app[data-key]"), function (b) {
      var k = b.dataset.key;
      if (k.indexOf("f:") === 0) { var f = F[k.slice(2)]; if (f) f.items.forEach(push); } else push(k);
    });
    Object.keys(homeNodes).forEach(push);
    return out;
  }
  function folderPicker(fid) {
    var F = homeFolders(), f = fid ? F[fid] : null;
    if (fid && !f) return;
    var inF = {};
    Object.keys(F).forEach(function (id) { (F[id].items || []).forEach(function (k) { inF[k] = id; }); });
    var keys = homeKeysInOrder(), picked = {};
    if (f) f.items.forEach(function (k) { picked[k] = 1; });
    var tiles = keys.map(function (k) {
      var nmEl = homeNodes[k].querySelector(".app-nm"), nm = nmEl ? nmEl.textContent : "";
      var where = inF[k] && inF[k] !== fid ? (F[inF[k]].name || "Folder") : "";
      return '<button type="button" class="pk' + (picked[k] ? " on" : "") + '" data-k="' + esc(k) + '" aria-pressed="' + (picked[k] ? "true" : "false") + '">' +
        '<span class="pk-ic">' + miniIcon(k) + '<span class="pk-tick">&#10003;</span></span><span class="pk-nm">' + esc(nm) + "</span>" +
        (where ? '<span class="pk-in">in ' + esc(where) + "</span>" : "") + "</button>";
    }).join("");
    openModal(f ? "Add or Remove Apps" : "New Folder",
      '<label class="fld"><span>Folder name</span><input id="nfName" type="text" maxlength="20" autocomplete="off" placeholder="e.g. Games" value="' + esc(f ? (f.name || "Folder") : "") + '"></label>' +
      '<p class="modalsub">Tap the apps you want in this folder.' + (f ? " Tap a ticked app to take it out." : "") + ' <b id="nfCount"></b></p>' +
      '<div class="pk-grid">' + tiles + "</div>" +
      '<p class="err" id="nfErr" hidden></p>' +
      '<div class="m-actions"><button class="btn" id="nfCancel" type="button">Cancel</button><button class="btn primary" id="nfSave" type="button">' + (f ? "Save" : "Make Folder") + "</button></div>", function (m) {
      var count = function () { var n = Object.keys(picked).length; m.querySelector("#nfCount").textContent = n ? n + (n === 1 ? " app picked" : " apps picked") : ""; };
      count();
      m.querySelector(".pk-grid").addEventListener("click", function (e) {
        var b = e.target.closest(".pk"); if (!b) return;
        var k = b.dataset.k;
        if (picked[k]) delete picked[k]; else picked[k] = 1;
        b.classList.toggle("on", !!picked[k]); b.setAttribute("aria-pressed", picked[k] ? "true" : "false");
        m.querySelector("#nfErr").hidden = true; count();
      });
      m.querySelector("#nfCancel").onclick = closeModal;
      m.querySelector("#nfSave").onclick = function () {
        var sel = keys.filter(function (k) { return picked[k]; });
        if (!sel.length) { var er = m.querySelector("#nfErr"); er.textContent = "Tap at least one app to put in the folder."; er.hidden = false; return; }
        var name = m.querySelector("#nfName").value.trim().slice(0, 20) || "Folder";
        var F2 = homeFolders(), id = fid;
        var order = Array.prototype.map.call($("homeGrid").querySelectorAll(".app[data-key]"), function (b) { return b.dataset.key; });
        if (!id || !F2[id]) {
          id = uid(); F2[id] = { name: name, items: [] };
          // put the new folder where the first picked app was (or where its old folder is), else at the end
          var at = -1;
          sel.some(function (k) { var i = order.indexOf(k); if (i < 0 && inF[k]) i = order.indexOf("f:" + inF[k]); if (i >= 0) { at = i; return true; } return false; });
          order.splice(at < 0 ? order.length : at, 0, "f:" + id);
        }
        var tgt = F2[id];
        // take picked apps out of any other folder, and drop folders left empty
        Object.keys(F2).forEach(function (oid) {
          if (oid === id) return;
          F2[oid].items = (F2[oid].items || []).filter(function (k) { return !picked[k]; });
          if (!F2[oid].items.length) { delete F2[oid]; order = order.filter(function (k) { return k !== "f:" + oid; }); }
        });
        var removed = (tgt.items || []).filter(function (k) { return !picked[k]; });
        var kept = (tgt.items || []).filter(function (k) { return picked[k]; });
        tgt.items = kept.concat(sel.filter(function (k) { return kept.indexOf(k) < 0; }));
        tgt.name = name;
        order = order.filter(function (k) { return !picked[k]; });
        var fat = order.indexOf("f:" + id);
        Array.prototype.splice.apply(order, [fat < 0 ? order.length : fat + 1, 0].concat(removed));
        state.homeOrder = { order: order, folders: F2, updatedAt: Date.now() };
        save(); closeModal(); renderHome();
        if (openFolderId === id) renderFolderSheet();
        toast(f ? "Folder updated" : 'Folder "' + name + '" made with ' + sel.length + (sel.length === 1 ? " app" : " apps"));
      };
    });
  }
  // ---------- open folder ----------
  var openFolderId = null;
  function openFolder(fid) {
    openFolderId = fid;
    $("folderSheet").hidden = false; $("folderScrim").hidden = false;
    renderFolderSheet();
  }
  function closeFolder() {
    if (!openFolderId) return;
    openFolderId = null;
    $("folderSheet").hidden = true; $("folderScrim").hidden = true;
    renderHome();
  }
  function renderFolderSheet() {
    var F = homeFolders(), f = F[openFolderId];
    if (!f) { openFolderId = null; $("folderSheet").hidden = true; $("folderScrim").hidden = true; return; }
    var nm = $("folderName");
    if (document.activeElement !== nm) nm.value = f.name || "Folder";
    var g = $("folderGrid"); g.innerHTML = "";
    f.items.forEach(function (k) {
      var n = homeNodes[k]; if (!n) return;
      n.classList.remove("dragging", "merge-target"); n.style.transform = ""; // no leftovers from a drag, so apps never stack
      // small "take out" badge, shown only while the icons wiggle inside an open folder
      if (!n.querySelector(".fout")) { var o = document.createElement("span"); o.className = "fout"; o.setAttribute("role", "button"); o.setAttribute("aria-label", "Take out of folder"); o.innerHTML = "&#8599;"; n.appendChild(o); }
      g.appendChild(n);
    });
    $("folderSheet").classList.toggle("editing", homeEditing);
  }
  function takeOutOfFolder(key, close) {
    var F = homeFolders(), f = F[openFolderId]; if (!f) return;
    f.items = f.items.filter(function (k) { return k !== key; });
    var order = Array.prototype.map.call($("homeGrid").querySelectorAll(".app[data-key]"), function (b) { return b.dataset.key; });
    var at = order.indexOf("f:" + openFolderId);
    order.splice(at < 0 ? order.length : at + 1, 0, key);
    var gone = !f.items.length;
    if (gone) { delete F[openFolderId]; order = order.filter(function (k) { return k !== "f:" + openFolderId; }); }
    state.homeOrder = { order: order, folders: F, updatedAt: Date.now() };
    save();
    if (gone || close) { closeFolder(); renderHome(); } else { renderHome(); renderFolderSheet(); }
  }
  function setHomeEditing(on) {
    homeEditing = !!on;
    $("homeGrid").classList.toggle("editing", homeEditing);
    document.body.classList.toggle("home-editing", homeEditing);
    if ($("homeHint")) $("homeHint").textContent = "Drag one app onto another to make a folder, or tap New Folder at the end." + (getComputedStyle($("sideLeft")).display !== "none" ? " Drag an app to the left or right side to keep it there." : "");
    $("homeDone").hidden = !homeEditing;
    if ($("homeHint")) $("homeHint").hidden = !homeEditing;
    if ($("folderSheet")) $("folderSheet").classList.toggle("editing", homeEditing);
  }
  function homeEditOff() { if (homeEditing) setHomeEditing(false); if (openFolderId) closeFolder(); }
  function linkModal(id) {
    var l = id ? state.links.filter(function (x) { return x.id === id; })[0] : null, color = l ? (l.color || 0) : Math.floor(Math.random() * APP_COLORS.length);
    openModal(l ? "Edit App" : "Add App",
      '<p class="modalsub">Add a link to any website. It shows up as its own icon, saved only to your account.</p>' +
      '<label class="fld"><span>Name</span><input id="lkName" type="text" maxlength="20" autocomplete="off" placeholder="e.g. My Site" value="' + esc(l ? l.name : "") + '"></label>' +
      '<label class="fld"><span>Link</span><input id="lkUrl" type="url" inputmode="url" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="https://example.com" value="' + esc(l ? l.url : "") + '"></label>' +
      '<label class="fld"><span>Logo link (optional)</span><input id="lkIcon" type="url" inputmode="url" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="Leave empty to use the site\'s own logo" value="' + esc(l && l.iconManual ? l.icon : "") + '"></label>' +
      '<div class="fld"><span>Show on</span><div class="seg lk-where"><button type="button" class="seg-btn' + (l && linkWhere(l) === "pc" ? "" : " on") + '" data-w="all">Phone and laptop</button><button type="button" class="seg-btn' + (l && linkWhere(l) === "pc" ? " on" : "") + '" data-w="pc">Laptop only</button></div></div>' +
      '<div class="fld"><span>Color (if no logo)</span><div class="lk-colors">' + APP_COLORS.map(function (c, i) { return '<button type="button" class="lk-col' + (i === color ? " on" : "") + '" data-c="' + i + '" style="background:' + c + '" aria-label="Color ' + (i + 1) + '"></button>'; }).join("") + "</div></div>" +
      '<p class="err" id="lkErr" hidden></p>' +
      '<div class="m-actions"><button class="btn" id="lkCancel" type="button">Cancel</button><button class="btn primary" id="lkSave" type="button">Save</button></div>' +
      (l ? '<div class="danger-zone"><button class="btn danger wide" id="lkDel" type="button">Remove App</button><div id="lkAsk" hidden><p class="modalsub" style="margin-top:10px">Remove "' + esc(l.name) + '" from your home screen?</p><div class="m-actions"><button class="btn" id="lkNo" type="button">Keep</button><button class="btn danger-solid" id="lkYes" type="button">Remove</button></div></div></div>' : ""), function (m) {
      Array.prototype.forEach.call(m.querySelectorAll(".lk-col"), function (b) { b.onclick = function () { color = +b.dataset.c; Array.prototype.forEach.call(m.querySelectorAll(".lk-col"), function (x) { x.classList.toggle("on", x === b); }); }; });
      var where = l ? linkWhere(l) : "all", whereTouched = false;
      Array.prototype.forEach.call(m.querySelectorAll(".lk-where .seg-btn"), function (b) { b.onclick = function () { where = b.dataset.w; whereTouched = true; Array.prototype.forEach.call(m.querySelectorAll(".lk-where .seg-btn"), function (x) { x.classList.toggle("on", x === b); }); }; });
      var err = function (t) { m.querySelector("#lkErr").textContent = t; m.querySelector("#lkErr").hidden = !t; };
      m.querySelector("#lkCancel").onclick = closeModal;
      m.querySelector("#lkSave").onclick = function () {
        var name = m.querySelector("#lkName").value.trim().slice(0, 20), url = cleanUrl(m.querySelector("#lkUrl").value);
        var iconRaw = m.querySelector("#lkIcon").value.trim(), icon = iconRaw ? cleanUrl(iconRaw) : "";
        if (!name) return err("Please enter a name.");
        if (!url) return err("Please enter a website link that starts with https://");
        if (iconRaw && !icon) return err("The logo link needs to start with https://");
        if (l) {
          var urlChanged = l.url !== url;
          l.name = name; l.url = url; l.color = color;
          if (whereTouched || l.where) l.where = where;
          if (icon) { l.icon = icon; l.iconManual = true; } else if (l.iconManual || urlChanged) { l.icon = ""; l.iconManual = false; l.iconTried = false; }
        } else { var nl = { id: uid(), name: name, url: url, color: color, icon: icon || "", iconManual: !!icon }; if (whereTouched) nl.where = where; state.links.push(nl); }
        save(); closeModal(); renderHome(); toast(l ? "App updated" : name + " added to your home screen");
      };
      if (l) {
        m.querySelector("#lkDel").onclick = function () { m.querySelector("#lkDel").hidden = true; m.querySelector("#lkAsk").hidden = false; };
        m.querySelector("#lkNo").onclick = function () { m.querySelector("#lkDel").hidden = false; m.querySelector("#lkAsk").hidden = true; };
        m.querySelector("#lkYes").onclick = function () { state.links = state.links.filter(function (x) { return x.id !== l.id; }); save(); closeModal(); renderHome(); toast("App removed"); };
      }
    });
  }
  // tap opens; press and hold makes icons wiggle; while wiggling, drag to move, tap your own link icons to edit, − to remove
  (function () {
    var grid = $("homeGrid"), press = null, suppressUntil = 0;
    var done = document.createElement("button");
    done.type = "button"; done.id = "homeDone"; done.className = "home-done"; done.textContent = "Done"; done.hidden = true;
    grid.parentNode.insertBefore(done, grid);
    done.addEventListener("click", function () { setHomeEditing(false); });
    var hint = document.createElement("p");
    hint.id = "homeHint"; hint.className = "home-hint"; hint.hidden = true;
    hint.textContent = "Drag one app onto another to make a folder, or tap New Folder at the end.";
    grid.parentNode.insertBefore(hint, grid);
    function place(el, e) {
      el.style.transform = "none";
      var r = el.getBoundingClientRect();
      el.style.transform = "translate(" + (e.clientX - press.offX - r.left) + "px," + (e.clientY - press.offY - r.top) + "px) scale(1.12)";
    }
    function startDrag(e) {
      press.drag = true; homeDragging = true;
      var r = press.el.getBoundingClientRect();
      press.offX = press.x - r.left; press.offY = press.y - r.top;
      press.el.classList.add("dragging");
      try { grid.setPointerCapture(e.pointerId); } catch (er) {}
      place(press.el, e);
    }
    function clearMerge() { if (press && press.mergeEl) press.mergeEl.classList.remove("merge-target"); if (press) { press.mergeEl = null; press.mergeKey = null; clearTimeout(press.mergeTimer); clearTimeout(press.moveTimer); press.hoverEl = null; press.hoverZone = null; } }
    // Like iPhone: rest on the middle of an icon to make a folder; rest near its side to slide it over.
    // Nothing moves the instant the finger touches another icon, so you can reach its middle.
    function moveDrag(e) {
      var el = press.el;
      var rail = getComputedStyle($("sideLeft")).display !== "none" ? railAt(e.clientX, e.clientY) : null;
      if (press.railEl !== rail) { if (press.railEl) press.railEl.classList.remove("drop-on"); press.railEl = rail; if (rail) rail.classList.add("drop-on"); }
      if (rail) { clearMerge(); place(el, e); return; }
      var hit = document.elementFromPoint(e.clientX, e.clientY);
      var t = hit && hit.closest ? hit.closest(".app[data-key]") : null;
      if (t && t !== el && t.parentNode === grid) {
        var ic = t.querySelector(".app-ic") || t, r = ic.getBoundingClientRect();
        var cx = r.left + r.width / 2, cy = r.top + r.height / 2;
        var centered = r.width ? (Math.abs(e.clientX - cx) < r.width * 0.5 && Math.abs(e.clientY - cy) < r.height * 0.7) : true;
        var canMerge = el.dataset.key.indexOf("f:") !== 0;
        var zone = centered && canMerge ? "merge" : "move";
        if (press.hoverEl !== t || press.hoverZone !== zone) {
          clearMerge(); press.hoverEl = t; press.hoverZone = zone;
          if (zone === "merge") {
            press.mergeTimer = setTimeout(function () { if (press && press.hoverEl === t && press.hoverZone === "merge") { press.mergeEl = t; press.mergeKey = t.dataset.key; t.classList.add("merge-target"); try { if (navigator.vibrate) navigator.vibrate(10); } catch (er) {} } }, 250);
          } else {
            press.moveTimer = setTimeout(function () {
              if (!press || press.hoverEl !== t || press.hoverZone !== "move" || t.parentNode !== grid) return;
              var items = Array.prototype.slice.call(grid.querySelectorAll(".app[data-key]"));
              if (items.indexOf(t) > items.indexOf(el)) grid.insertBefore(el, t.nextSibling); else grid.insertBefore(el, t);
              press.hoverEl = null; press.hoverZone = null;
              if (lastPos) place(el, lastPos);
            }, 260);
          }
        }
      } else if (!t || t === el) clearMerge();
      place(el, e);
    }
    // auto-scroll while dragging near the top or bottom of the screen
    var lastPos = null, scrollRAF = null;
    function autoScroll() {
      scrollRAF = null;
      if (!press || !press.drag || !lastPos) return;
      var edge = 90, vh = window.innerHeight || document.documentElement.clientHeight, dy = 0;
      if (lastPos.clientY < edge) dy = -Math.ceil((edge - lastPos.clientY) / 6);
      else if (lastPos.clientY > vh - edge) dy = Math.ceil((lastPos.clientY - (vh - edge)) / 6);
      if (dy) { window.scrollBy(0, dy); moveDrag(lastPos); }
      scrollRAF = requestAnimationFrame(autoScroll);
    }
    function endPress(cancelled) {
      if (!press) return;
      clearTimeout(press.timer); clearTimeout(press.armTimer);
      if (scrollRAF) { cancelAnimationFrame(scrollRAF); scrollRAF = null; }
      if (press.drag) {
        var mk = press.mergeKey, dk = press.el.dataset.key; // a highlighted folder target still counts if iPhone cancels the touch
        var toRail = press.railEl; if (toRail) { toRail.classList.remove("drop-on"); mk = null; }
        if (press.mergeEl) press.mergeEl.classList.remove("merge-target");
        clearTimeout(press.mergeTimer); clearTimeout(press.moveTimer);
        press.el.classList.remove("dragging"); press.el.style.transform = "";
        homeDragging = false; suppressUntil = Date.now() + 450;
        press = null;
        if (toRail) { saveHomeOrder(); addToSide(dk, toRail.dataset.side); toast("Added to the " + toRail.dataset.side + " side"); return; }
        if (mk) {
          var made = mergeIntoFolder(dk, mk);
          if (made && mk.indexOf("f:") !== 0) {
            toast("Folder made. Type a name for it.");
            setTimeout(function () { openFolder(made); var nm = $("folderName"); if (nm) { nm.focus(); nm.select(); } }, 120);
          }
          return;
        }
        saveHomeOrder();
      }
      press = null;
    }
    grid.addEventListener("pointerdown", function (e) {
      if (e.button && e.button !== 0) return;
      var el = e.target.closest(".app[data-key]"); if (!el || e.target.closest(".app-del")) return;
      press = { el: el, id: e.pointerId, x: e.clientX, y: e.clientY, drag: false, armed: false, timer: null, armTimer: null };
      // while wiggling, a quick swipe scrolls; touch and hold for a moment, then move, to drag
      if (homeEditing && e.pointerType === "mouse") press.armed = true; // a mouse can drag right away
      else if (homeEditing) press.armTimer = setTimeout(function () { if (press) press.armed = true; }, 150);
      else press.timer = setTimeout(function () {
        if (!press) return;
        setHomeEditing(true); press.armed = true; suppressUntil = Date.now() + 450;
        try { if (navigator.vibrate) navigator.vibrate(15); } catch (er) {}
      }, 500);
    });
    grid.addEventListener("pointermove", function (e) {
      if (!press || e.pointerId !== press.id) return;
      if (!press.drag) {
        if (Math.abs(e.clientX - press.x) + Math.abs(e.clientY - press.y) > 8) {
          if (press.armed) { startDrag(e); lastPos = { clientX: e.clientX, clientY: e.clientY }; moveDrag(lastPos); } else { clearTimeout(press.timer); press = null; }
        }
        return;
      }
      e.preventDefault();
      lastPos = { clientX: e.clientX, clientY: e.clientY };
      moveDrag(lastPos);
      if (!scrollRAF) scrollRAF = requestAnimationFrame(autoScroll);
    });
    // stop the page from scrolling only while an icon is being dragged
    grid.addEventListener("touchmove", function (e) { if (press && (press.armed || press.drag)) e.preventDefault(); }, { passive: false });
    grid.addEventListener("pointerup", function () { endPress(false); });
    grid.addEventListener("pointercancel", function () { endPress(true); });
    grid.addEventListener("contextmenu", function (e) { if (e.target.closest(".app")) { e.preventDefault(); if (press) clearTimeout(press.timer); setHomeEditing(true); suppressUntil = Date.now() + 450; } });
    grid.addEventListener("click", function (e) {
      if (Date.now() < suppressUntil) { suppressUntil = 0; return; }
      var del = e.target.closest(".app-del");
      if (del) {
        var lk = state.links.filter(function (x) { return x.id === del.closest(".app").dataset.link; })[0]; if (!lk) return;
        openModal("Remove App", '<p class="modalsub">Remove "' + esc(lk.name) + '" from your home screen?</p><div class="m-actions"><button class="btn" id="rmNo" type="button">Cancel</button><button class="btn danger-solid" id="rmYes" type="button">Remove</button></div>', function (m) {
          m.querySelector("#rmNo").onclick = closeModal;
          m.querySelector("#rmYes").onclick = function () { state.links = state.links.filter(function (x) { return x.id !== lk.id; }); save(); closeModal(); renderHome(); toast("App removed"); };
        });
        return;
      }
      if (e.target.closest("#addAppBtn")) { setHomeEditing(false); linkModal(null); return; }
      if (e.target.closest("#newFolderBtn")) { setHomeEditing(false); folderPicker(null); return; }
      var b = e.target.closest(".app[data-key]"); if (!b) return;
      if (b.dataset.folder) { openFolder(b.dataset.folder); return; }
      if (homeEditing) { if (b.dataset.link) linkModal(b.dataset.link); return; }
      if (b.dataset.link) {
        var l = state.links.filter(function (x) { return x.id === b.dataset.link; })[0];
        if (l && cleanUrl(l.url)) openSavedLink(cleanUrl(l.url));
        return;
      }
      var go = b.dataset.go;
      if (go === "points" || go === "health" || go === "recipes") { openSub(go); return; }
      if (go === "settings") { settingsModal(); return; }
      showTab(go);
    });
  })();
  // folder sheet: tap an app to open it; while wiggling, drag it out (or tap Take out), rename at the top
  (function () {
    var sheet = $("folderSheet"), g = $("folderGrid"), fp = null, tapEl = null;
    $("folderScrim").addEventListener("click", closeFolder);
    $("folderClose").addEventListener("click", closeFolder);
    $("folderAdd").addEventListener("click", function () { if (openFolderId) folderPicker(openFolderId); });
    $("folderName").addEventListener("change", function () { var f = homeFolders()[openFolderId]; if (!f) return; f.name = this.value.trim().slice(0, 20) || "Folder"; saveHomeOrder(); renderHome(); });
    $("folderName").addEventListener("keydown", function (e) { if (e.key === "Enter") this.blur(); });
    g.addEventListener("pointerdown", function (e) {
      delete g.dataset.skip;
      var el = e.target.closest(".app[data-key]"); if (!el || e.target.closest(".fout")) return;
      fp = { el: el, id: e.pointerId, x: e.clientX, y: e.clientY, t: null, armed: homeEditing };
      tapEl = el; // remember the app pressed, so the tap still opens it even if the click lands on the grid
      if (!homeEditing) fp.t = setTimeout(function () { setHomeEditing(true); if (fp) fp.armed = true; fp && (fp.long = true); }, 500);
    });
    g.addEventListener("pointermove", function (e) {
      if (!fp) return;
      if (!fp.armed) { if (Math.abs(e.clientX - fp.x) + Math.abs(e.clientY - fp.y) > 8) { clearTimeout(fp.t); fp = null; } return; }
      var r = sheet.querySelector(".fsheet-panel").getBoundingClientRect();
      var outside = r.width && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom);
      if (!fp.captured) { fp.captured = true; try { g.setPointerCapture(e.pointerId); } catch (er) {} } // capture only once a drag really starts
      fp.el.classList.add("dragging"); fp.el.style.transform = "translate(" + (e.clientX - fp.x) + "px," + (e.clientY - fp.y) + "px) scale(1.1)";
      if (outside) { var k = fp.el.dataset.key; fp.el.classList.remove("dragging"); fp.el.style.transform = ""; fp = null; takeOutOfFolder(k, true); toast("Moved out of the folder"); }
    });
    // on iPhone, keep the finger's drag from turning into a page scroll (which cancels the drag)
    g.addEventListener("touchmove", function (e) { if (fp && fp.armed) e.preventDefault(); }, { passive: false });
    ["pointerup", "pointercancel"].forEach(function (ev) { g.addEventListener(ev, function () { if (!fp) return; clearTimeout(fp.t); fp.el.classList.remove("dragging"); fp.el.style.transform = ""; if (fp.long) fp.skipClick = true; var s2 = fp.skipClick; fp = null; if (s2) g.dataset.skip = "1"; }); });
    g.addEventListener("click", function (e) {
      if (g.dataset.skip) { delete g.dataset.skip; return; }
      var out = e.target.closest(".fout"); if (out) { takeOutOfFolder(out.closest(".app").dataset.key); toast("Moved out of the folder"); return; }
      var b = e.target.closest(".app[data-key]") || (tapEl && g.contains(tapEl) ? tapEl : null); tapEl = null; if (!b) return;
      if (homeEditing) { if (b.dataset.link) linkModal(b.dataset.link); return; }
      if (b.dataset.link) { var l = state.links.filter(function (x) { return x.id === b.dataset.link; })[0]; if (l && cleanUrl(l.url)) openSavedLink(cleanUrl(l.url)); return; }
      var go = b.dataset.go;
      if (go === "points" || go === "health" || go === "recipes") { closeFolder(); openSub(go); return; }
      closeFolder();
      if (go === "settings") settingsModal(); else showTab(go);
    });
  })();
  $("homeWidget").addEventListener("click", function (e) { var b = e.target.closest("[data-hw]"); if (!b) return; if (b.dataset.hw === "points") { if (pointsData()) pointsSheet(); else openSub("points"); } else showTab(b.dataset.hw); });
  $("brandHome").addEventListener("click", function () { showTab("home"); });
  $("backHome").addEventListener("click", function () { showTab("home"); });
  setInterval(function () { if (currentTab === "home" && !document.hidden) renderHome(); }, 20000);
  document.addEventListener("visibilitychange", function () { if (!document.hidden && currentTab === "home") renderHome(); });
  showTab("home");

  // Updates: check for a new version whenever the app comes back to the screen, and reload once it's installed
  // (but never in the middle of a blackjack hand, while typing, or while music plays).
  if ("serviceWorker" in navigator) {
    var hadController = !!navigator.serviceWorker.controller, needReload = false, reloaded = false;
    var safeToReload = function () {
      var ae = document.activeElement;
      if (ae && (ae.tagName === "TEXTAREA" || ae.tagName === "INPUT")) return false;
      if (window.PlayerHubMusic && window.PlayerHubMusic.busy && window.PlayerHubMusic.busy()) return false; // a song is playing or importing
      if (window.PlayerHubDJ && window.PlayerHubDJ.busy && window.PlayerHubDJ.busy()) return false; // a DJ deck is playing
      return !(window.PlayerHubGames && window.PlayerHubGames.busy && window.PlayerHubGames.busy());
    };
    var tryReload = function () { if (needReload && !reloaded && safeToReload()) { reloaded = true; location.reload(); } };
    navigator.serviceWorker.addEventListener("controllerchange", function () { if (!hadController) { hadController = true; return; } needReload = true; tryReload(); });
    window.addEventListener("load", function () {
      navigator.serviceWorker.register("sw.js", { updateViaCache: "none" }).then(function (reg) {
        document.addEventListener("visibilitychange", function () { if (!document.hidden) { reg.update().catch(function () {}); tryReload(); } });
        setInterval(function () { reg.update().catch(function () {}); }, 30 * 60 * 1000);
      }).catch(function () {});
    });
  }
})();
