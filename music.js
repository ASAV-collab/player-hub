(function () {
  "use strict";
  // Music app. Songs are imported from Files and kept on this device only (IndexedDB).
  // Playlists (names and song order, never the audio) are saved to your account so they sync.
  var $ = function (id) { return document.getElementById(id); };
  function H() { return window.PlayerHub; }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function toast(t) { if (H() && H().toast) H().toast(t); }

  var PREFS_KEY = "aio-music-prefs";
  var prefs = (function () { try { return JSON.parse(localStorage.getItem(PREFS_KEY)) || {}; } catch (e) { return {}; } })();
  var M = {
    tab: "songs", openList: null, q: "", songs: [], loaded: false,
    queue: [], qi: -1, queueName: "", cur: null, playing: false,
    shuffle: !!prefs.shuffle, repeat: prefs.repeat === "all" || prefs.repeat === "one" ? prefs.repeat : "off",
    full: false, sheet: null, edit: false, newList: false, rename: false, askDel: false, busy: "", used: 0
  };
  // Equalizer: 8 bands, saved on this device with the other player settings.
  var EQ_BANDS = [60, 150, 400, 1000, 2400, 6000, 10000, 16000];
  var EQ_PRESETS = [
    { id: "flat", name: "Flat", g: [0, 0, 0, 0, 0, 0, 0, 0] },
    { id: "bass", name: "Bass Boost", g: [6, 5, 3, 1, 0, 0, 0, 0] },
    { id: "treble", name: "Treble Boost", g: [0, 0, 0, 0, 2, 4, 5, 6] },
    { id: "vocal", name: "Vocal", g: [-2, -1, 1, 4, 4, 2, 0, -1] },
    { id: "rock", name: "Rock", g: [4, 3, -1, -2, 0, 2, 3, 4] },
    { id: "pop", name: "Pop", g: [-1, 1, 3, 4, 3, 0, -1, -1] },
    { id: "acoustic", name: "Acoustic", g: [3, 2, 1, 1, 2, 2, 3, 2] },
    { id: "electronic", name: "Electronic", g: [5, 4, 0, -2, 1, 2, 4, 5] },
    { id: "night", name: "Late Night", g: [3, 2, 0, 0, 0, 1, 2, 3] }
  ];
  M.eq = (function () {
    var e = prefs.eq || {}, g = Array.isArray(e.gains) && e.gains.length === EQ_BANDS.length ? e.gains.map(function (x) { x = Math.round(+x || 0); return Math.max(-12, Math.min(12, x)); }) : [0, 0, 0, 0, 0, 0, 0, 0];
    return { on: !!e.on, preset: typeof e.preset === "string" ? e.preset : "flat", gains: g };
  })();
  M.dj = (function () { var d = prefs.dj || {}, f = d.fade == null ? 6 : Math.round(+d.fade || 0); return { on: !!d.on, fade: Math.max(0, Math.min(12, f)) }; })();
  function savePrefs() { try { localStorage.setItem(PREFS_KEY, JSON.stringify({ shuffle: M.shuffle, repeat: M.repeat, eq: { on: M.eq.on, preset: M.eq.preset, gains: M.eq.gains }, dj: { on: M.dj.on, fade: M.dj.fade } })); } catch (e) {} }

  // ---------- storage on this device ----------
  var dbp = null;
  function db() {
    if (dbp) return dbp;
    dbp = new Promise(function (res, rej) {
      if (!window.indexedDB) { rej(new Error("no-idb")); return; }
      var r = indexedDB.open("aio-music", 1);
      r.onupgradeneeded = function () { var d = r.result; if (!d.objectStoreNames.contains("meta")) d.createObjectStore("meta", { keyPath: "id" }); if (!d.objectStoreNames.contains("data")) d.createObjectStore("data", { keyPath: "id" }); };
      r.onsuccess = function () { res(r.result); };
      r.onerror = function () { rej(r.error); };
    });
    dbp.catch(function () { dbp = null; });
    return dbp;
  }
  function tx(stores, mode, fn) {
    return db().then(function (d) {
      return new Promise(function (res, rej) {
        var t = d.transaction(stores, mode), out;
        t.oncomplete = function () { res(out); };
        t.onerror = function () { rej(t.error); };
        t.onabort = function () { rej(t.error || new Error("aborted")); };
        out = fn(t);
      });
    });
  }
  function getAll(store) { return tx([store], "readonly", function (t) { var r = t.objectStore(store).getAll(), box = {}; r.onsuccess = function () { box.v = r.result; }; return box; }).then(function (b) { return b.v || []; }); }
  function getOne(store, id) { return tx([store], "readonly", function (t) { var r = t.objectStore(store).get(id), box = {}; r.onsuccess = function () { box.v = r.result; }; return box; }).then(function (b) { return b.v; }); }
  function loadSongs() {
    return getAll("meta").then(function (list) {
      M.songs = list.sort(function (a, b) { return a.title.localeCompare(b.title, undefined, { sensitivity: "base" }); });
      M.loaded = true; usage(); render();
    }).catch(function () { M.loaded = true; M.noStore = true; render(); });
  }
  function usage() {
    if (navigator.storage && navigator.storage.estimate) navigator.storage.estimate().then(function (e) { M.used = e.usage || 0; var el = $("muUsed"); if (el) el.textContent = usedText(); }).catch(function () {});
  }
  function mb(n) { return n >= 1e9 ? (n / 1e9).toFixed(1) + " GB" : Math.max(0.1, n / 1e6).toFixed(n < 1e7 ? 1 : 0) + " MB"; }
  function usedText() {
    var total = M.songs.reduce(function (s, x) { return s + (x.size || 0); }, 0);
    return M.songs.length + " song" + (M.songs.length === 1 ? "" : "s") + " \u00b7 " + mb(total) + " on this device";
  }
  function byKey(k) { for (var i = 0; i < M.songs.length; i++) if (M.songs[i].id === k) return M.songs[i]; return null; }

  // ---------- importing from Files ----------
  var AUDIO_EXT = /\.(mp3|m4a|aac|wav|flac|ogg|oga|opus|aiff?|caf|mp4)$/i;
  function parseName(name) {
    var base = String(name).replace(/\.[^.]+$/, "").replace(/_/g, " ").replace(/\s+/g, " ").trim() || "Untitled";
    var m = base.match(/^(.+?)\s+-\s+(.+)$/);
    return m ? { artist: m[1].trim(), title: m[2].trim() } : { artist: "", title: base };
  }
  function songKey(file) { return String(file.name).trim().toLowerCase() + "|" + file.size; }
  function durationOf(file) {
    return new Promise(function (res) {
      var url, a, done = false;
      function fin(v) { if (done) return; done = true; try { URL.revokeObjectURL(url); } catch (e) {} res(v); }
      try { url = URL.createObjectURL(file); a = new Audio(); a.preload = "metadata"; a.onloadedmetadata = function () { fin(isFinite(a.duration) ? a.duration : 0); }; a.onerror = function () { fin(0); }; a.src = url; } catch (e) { fin(0); }
      setTimeout(function () { fin(0); }, 3000);
    });
  }
  function importFiles(files) {
    files = Array.prototype.slice.call(files || []);
    if (!files.length) return Promise.resolve();
    var added = 0, dup = 0, bad = 0, full = false, i = 0;
    function step(done) {
      if (i >= files.length || full) {
        M.busy = "";
        if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(function () {});
        loadSongs();
        var msg = added ? "Added " + added + " song" + (added === 1 ? "" : "s") : "No new songs added";
        if (dup) msg += " \u00b7 " + dup + " already here";
        if (bad) msg += " \u00b7 " + bad + " not a music file";
        if (full) msg = "Your phone ran out of space for songs" + (added ? " (added " + added + ")" : "");
        toast(msg);
        if (done) done();
        return;
      }
      var f = files[i++];
      M.busy = "Importing " + i + " of " + files.length + "\u2026"; var b = $("muBusy"); if (b) b.textContent = M.busy;
      if (!(/^audio\//.test(f.type) || AUDIO_EXT.test(f.name))) { bad++; step(); return; }
      var k = songKey(f);
      if (byKey(k)) { dup++; step(); return; }
      var nm = parseName(f.name), buf;
      Promise.all([f.arrayBuffer(), durationOf(f)]).then(function (r) {
        buf = r[0];
        var meta = { id: k, title: nm.title.slice(0, 200), artist: nm.artist.slice(0, 120), size: f.size, type: f.type || "audio/mpeg", dur: r[1] || 0, addedAt: Date.now() };
        return tx(["meta", "data"], "readwrite", function (t) { t.objectStore("data").put({ id: k, buf: buf, type: meta.type }); t.objectStore("meta").put(meta); }).then(function () { M.songs.push(meta); added++; });
      }).catch(function (e) {
        if (e && (e.name === "QuotaExceededError" || /quota/i.test(String(e.message)))) full = true; else bad++;
      }).then(function () { step(done); });
    }
    render();
    return new Promise(function (done) { step(done); });
  }
  function deleteSong(k) {
    if (M.cur && M.cur.id === k) stop();
    M.queue = M.queue.filter(function (x) { return x !== k; });
    tx(["meta", "data"], "readwrite", function (t) { t.objectStore("meta").delete(k); t.objectStore("data").delete(k); }).then(function () { toast("Song removed from this device"); loadSongs(); }).catch(function () { toast("Couldn't remove that song"); });
  }

  // ---------- player ----------
  // "audio" is the deck you hear and see. In DJ mode a second deck ("other") plays the next song so the two can be blended.
  var audio = new Audio(); audio.preload = "auto";
  var other = null, otherUrl = null;
  var curUrl = null, unlocked = false, loadSeq = 0;
  var SILENT = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=";
  function unlockEl(el) { if (!el || el._unlocked) return; el._unlocked = true; try { if (!el.getAttribute("src")) { el.src = SILENT; var p = el.play(); if (p && p.catch) p.catch(function () {}); } } catch (e) {} }
  function unlock() { if (!unlocked) { unlocked = true; unlockEl(audio); } if (M.dj.on) unlockEl(otherDeck()); }
  function playEl(el) { try { var p = el.play(); if (p && p.catch) p.catch(function () { if (el === audio) { M.playing = false; paintNow(); } }); } catch (e) {} }
  function songUrl(d, s) { return URL.createObjectURL(new Blob([d.buf], { type: d.type || s.type || "audio/mpeg" })); }
  function order(list, startK) {
    if (!M.shuffle) return list.slice();
    var rest = list.filter(function (k) { return k !== startK; });
    for (var i = rest.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var t = rest[i]; rest[i] = rest[j]; rest[j] = t; }
    return startK ? [startK].concat(rest) : rest;
  }
  function playList(keys, startK, name) {
    keys = keys.filter(function (k) { return byKey(k); });
    if (!keys.length) { toast("None of these songs are on this device yet"); return; }
    unlock();
    if (needRoute() && !routeOn()) { M.eq.on = false; M.dj.on = false; savePrefs(); }
    var mixIt = canMix();
    M.base = keys.slice(); M.queueName = name || "";
    M.queue = order(keys, startK || (M.shuffle ? null : keys[0]));
    var at = M.shuffle ? 0 : Math.max(0, M.queue.indexOf(startK));
    if (mixIt) startMix(at); else loadAt(at, true);
  }
  function loadAt(i, autoplay) {
    var k = M.queue[i], s = byKey(k); if (!s) return;
    endMix(true);
    M.qi = i; M.cur = s; var my = ++loadSeq;
    getOne("data", k).then(function (d) {
      if (my !== loadSeq) return;
      if (!d) { toast("That song is missing on this device"); return; }
      if (curUrl) { try { URL.revokeObjectURL(curUrl); } catch (e) {} }
      curUrl = songUrl(d, s);
      audio.src = curUrl; setGain(audio, 1);
      if (autoplay) playEl(audio);
      setSession(); render();
    }).catch(function () { toast("Couldn't play that song"); });
    render();
  }
  function stop() {
    loadSeq++; endMix(true);
    try { audio.pause(); } catch (e) {} M.cur = null; M.qi = -1; M.playing = false; M.full = false;
    if (curUrl) { try { URL.revokeObjectURL(curUrl); } catch (e) {} curUrl = null; } audio.removeAttribute("src"); render();
  }
  function toggle() {
    if (!M.cur) return;
    if (audio.paused) {
      if (needRoute()) routeOn();
      playEl(audio);
      if (M.mix && M.mix.manual && M.mix.el) playEl(M.mix.el);
    } else {
      if (M.mix && !M.mix.manual) endMix(true);
      audio.pause();
      if (M.mix && M.mix.manual && M.mix.el) try { M.mix.el.pause(); } catch (e) {}
    }
  }
  // Where "next" goes (and reshuffles at the end of the list); -1 means stop.
  function nextIndex(auto) {
    var i = M.qi + 1;
    if (i >= M.queue.length) {
      if (M.repeat === "off" && auto) return -1;
      if (M.shuffle) M.queue = order(M.base || M.queue, null);
      i = 0;
    }
    return i;
  }
  function go(i) { if (canMix()) startMix(i); else loadAt(i, true); }
  function next(auto) {
    if (!M.queue.length) return;
    if (auto && M.repeat === "one") { audio.currentTime = 0; playEl(audio); return; }
    var i = nextIndex(auto);
    if (i < 0) { audio.pause(); audio.currentTime = 0; M.playing = false; paintNow(); return; }
    go(i);
  }
  function prev() {
    if (!M.queue.length) return;
    if (audio.currentTime > 3 || M.qi <= 0 && M.repeat !== "all") { endMix(true); audio.currentTime = 0; return; }
    go(M.qi - 1 < 0 ? M.queue.length - 1 : M.qi - 1);
  }
  function setShuffle(on) {
    M.shuffle = on; savePrefs();
    if (M.cur && M.base) { M.queue = on ? order(M.base, M.cur.id) : M.base.slice(); M.qi = Math.max(0, M.queue.indexOf(M.cur.id)); }
    render();
  }
  function cycleRepeat() { M.repeat = M.repeat === "off" ? "all" : M.repeat === "all" ? "one" : "off"; savePrefs(); render(); }
  function setSession() {
    if (!("mediaSession" in navigator) || !M.cur) return;
    try {
      if (window.MediaMetadata) navigator.mediaSession.metadata = new MediaMetadata({ title: M.cur.title, artist: M.cur.artist || "", album: M.queueName || "All in One" });
      var ms = navigator.mediaSession;
      ms.setActionHandler("play", function () { playEl(audio); });
      ms.setActionHandler("pause", function () { audio.pause(); });
      ms.setActionHandler("previoustrack", prev);
      ms.setActionHandler("nexttrack", function () { next(false); });
      try { ms.setActionHandler("seekto", function (d) { if (d && d.seekTime != null) audio.currentTime = d.seekTime; }); } catch (e) {}
    } catch (e) {}
  }
  function onPlay() { if (this !== audio || audio.src === SILENT) return; M.playing = true; routeWake(); paintNow(); }
  function onPause() { if (this !== audio) return; M.playing = false; paintNow(); }
  function onEnded() {
    if (this !== audio || audio.src === SILENT || !M.cur) return;
    if (M.mix && M.mix.manual) { if (M.mix.el && M.mix.ready) finishManual(); else { endMix(true); next(true); } return; }
    next(true);
  }
  function onTime() {
    if (this !== audio) return;
    paintTime();
    // DJ mode: start blending into the next song before this one ends.
    if (!M.dj.on || M.mix || M.mixWait || !M.cur || audio.paused || !eqSrcOf(audio)) return;
    var d = audio.duration, f = fadeLen();
    if (!f || !d || !isFinite(d) || d < f * 2 + 2) return;
    if (d - audio.currentTime > f) return;
    if (M.repeat === "one") return;
    if (M.qi + 1 >= M.queue.length && M.repeat === "off") return;
    next(false);
  }
  var AUDIO_EVENTS = { play: onPlay, pause: onPause, ended: onEnded, timeupdate: onTime, loadedmetadata: onTime };
  function bindAudio(a, on) { for (var ev in AUDIO_EVENTS) { if (on) a.addEventListener(ev, AUDIO_EVENTS[ev]); else a.removeEventListener(ev, AUDIO_EVENTS[ev]); } }
  bindAudio(audio, true);

  // ---------- sound routing (equalizer + DJ) ----------
  // Songs go through Web Audio only while the equalizer or DJ mode is on. With both off, the song is handed back
  // to a plain player (same spot, same play/pause), so nothing changes when you don't use them.
  var eqCtx = null, eqPre = null, eqFilters = [];
  function needRoute() { return M.eq.on || M.dj.on; }
  function eqSrcOf(el) { return el && el._src; }
  function dbToGain(db) { return Math.pow(10, db / 20); }
  function eqBuild() {
    if (eqCtx) return true;
    var AC = window.AudioContext || window.webkitAudioContext; if (!AC) return false;
    try {
      eqCtx = new AC();
      eqPre = eqCtx.createGain();
      var last = eqPre;
      eqFilters = EQ_BANDS.map(function (f, i) {
        var n = eqCtx.createBiquadFilter();
        n.type = i === 0 ? "lowshelf" : i === EQ_BANDS.length - 1 ? "highshelf" : "peaking";
        n.frequency.value = f; n.Q.value = 1.1; n.gain.value = 0;
        last.connect(n); last = n; return n;
      });
      last.connect(eqCtx.destination);
      return true;
    } catch (e) { eqCtx = null; eqFilters = []; return false; }
  }
  function eqApply() {
    if (!eqCtx) return;
    var g = M.eq.gains, top = 0;
    eqFilters.forEach(function (n, i) { var v = M.eq.on ? g[i] : 0; if (v > top) top = v; try { n.gain.setTargetAtTime(v, eqCtx.currentTime, 0.02); } catch (e) { n.gain.value = v; } });
    var pre = dbToGain(-top * 0.75); // a little headroom so boosts don't distort
    try { eqPre.gain.setTargetAtTime(pre, eqCtx.currentTime, 0.02); } catch (e) { eqPre.gain.value = pre; }
  }
  function routeEl(el) {
    if (el._src) return true;
    if (!eqBuild()) return false;
    try { el._src = eqCtx.createMediaElementSource(el); el._g = eqCtx.createGain(); el._g.gain.value = 1; el._src.connect(el._g); el._g.connect(eqPre); return true; }
    catch (e) { el._src = null; el._g = null; return false; }
  }
  function setGain(el, v) { if (!el || !el._g) return; var g = el._g.gain; try { g.cancelScheduledValues(0); } catch (e) {} g.value = v; }
  function fadeGain(el, from, to, sec) {
    if (!el || !el._g) return;
    var g = el._g.gain, n = 32, c = new Float32Array(n);
    for (var i = 0; i < n; i++) { var x = i / (n - 1); c[i] = to > from ? Math.sin(x * Math.PI / 2) : Math.cos(x * Math.PI / 2); }
    try { g.cancelScheduledValues(0); g.value = from; g.setValueCurveAtTime(c, eqCtx.currentTime + 0.02, sec); }
    catch (e) { g.value = to; }
  }
  function routeWake() { if (eqCtx && eqSrcOf(audio) && eqCtx.state !== "running") { try { var p = eqCtx.resume(); if (p && p.catch) p.catch(function () {}); } catch (e) {} } }
  function otherDeck() {
    if (!other) { other = new Audio(); other.preload = "auto"; bindAudio(other, true); } // its events count once it becomes the deck you hear
    return other;
  }
  function routeOn() { // call from a tap, so the browser lets the sound start
    if (!routeEl(audio)) return false;
    if (M.dj.on && !routeEl(otherDeck())) return false;
    try { if (navigator.audioSession) navigator.audioSession.type = "playback"; } catch (e) {}
    eqApply(); routeWake(); return true;
  }
  function routeOff() {
    endMix(true);
    if (other) { bindAudio(other, false); try { other.pause(); } catch (e) {} other.removeAttribute("src"); other = null; }
    if (otherUrl) { try { URL.revokeObjectURL(otherUrl); } catch (e) {} otherUrl = null; }
    if (!audio._src) return;
    try { audio._src.disconnect(); } catch (e) {}
    // A player that has been routed through Web Audio can't go back, so swap in a fresh one at the same spot.
    var old = audio, at = old.currentTime || 0, wasPlaying = !old.paused && old.src !== SILENT, src = curUrl;
    var a = new Audio(); a.preload = "auto"; a._unlocked = true;
    bindAudio(old, false); try { old.pause(); } catch (e) {} old.removeAttribute("src"); try { old.load(); } catch (e) {}
    audio = a; bindAudio(a, true);
    if (src) {
      var seek = function () { a.removeEventListener("loadedmetadata", seek); try { a.currentTime = at; } catch (e) {} paintTime(); };
      a.addEventListener("loadedmetadata", seek);
      a.src = src;
      if (wasPlaying) playEl(a); else M.playing = false;
    }
    try { if (eqCtx && eqCtx.suspend) eqCtx.suspend().catch(function () {}); } catch (e) {}
    paintNow();
  }
  function routeAfterChange() {
    if (needRoute()) {
      if (!routeOn()) { M.eq.on = false; M.dj.on = false; savePrefs(); toast("This browser can't run the equalizer or DJ mode"); routeOff(); render(); return false; }
      eqApply();
    } else { eqApply(); routeOff(); }
    return true;
  }
  function eqSetOn(on) { M.eq.on = !!on; if (routeAfterChange()) savePrefs(); render(); }
  function eqPreset(id) {
    var p = EQ_PRESETS.filter(function (x) { return x.id === id; })[0]; if (!p) return;
    M.eq.preset = id; M.eq.gains = p.g.slice();
    if (!M.eq.on) { eqSetOn(true); return; }
    eqApply(); savePrefs(); render();
  }
  function eqPresetName() {
    if (!M.eq.on) return "Off";
    var p = EQ_PRESETS.filter(function (x) { return x.id === M.eq.preset; })[0];
    return p ? p.name : "Custom";
  }
  function bandLabel(f) { return f >= 1000 ? (f / 1000) + "k" : String(f); }
  function dbText(v) { return (v > 0 ? "+" : "") + v + " dB"; }

  // ---------- DJ mode ----------
  // Two decks. Skipping, picking a song, or reaching the end of a song blends into the next one over the crossfade
  // time (equal-power curve, so the volume doesn't dip). The crossfader lets you blend by hand.
  var mixSeq = 0, mixTick = null;
  function fadeLen() { return Math.max(0, Math.min(12, M.dj.fade | 0)); }
  function canMix() { return M.dj.on && fadeLen() > 0 && !!M.cur && !audio.paused && audio.src !== SILENT && !!eqSrcOf(audio); }
  function djSetOn(on) {
    M.dj.on = !!on;
    if (!on) endMix(true);
    if (window.PlayerHubDJ) window.PlayerHubDJ.setOn(M.dj.on);
    if (routeAfterChange()) { if (M.dj.on) unlockEl(otherDeck()); savePrefs(); }
    render();
  }
  // Load song i on the spare deck; calls back with the deck when it's ready.
  function cue(i, cb) {
    var k = M.queue[i], s = byKey(k), my = ++mixSeq; if (!s) { cb(null); return; }
    var el = otherDeck();
    if (!routeEl(el)) { cb(null); return; }
    getOne("data", k).then(function (d) {
      if (my !== mixSeq) return;
      if (!d) { toast("That song is missing on this device"); cb(null); return; }
      if (otherUrl) { try { URL.revokeObjectURL(otherUrl); } catch (e) {} }
      otherUrl = songUrl(d, s); setGain(el, 0); el.src = otherUrl;
      cb(el, s);
    }).catch(function () { toast("Couldn't play that song"); cb(null); });
  }
  function swapDecks(el, i, s) {
    var old = audio, oldUrl = curUrl;
    audio = el; curUrl = otherUrl; other = old; otherUrl = oldUrl;
    M.qi = i; M.cur = s; M.playing = !audio.paused;
    setSession();
    return old;
  }
  // Automatic blend into song i (skip, pick a song, or the end of the current song).
  function startMix(i) {
    var f = fadeLen();
    endMix(true);
    if (!canMix()) { loadAt(i, true); return; }
    M.mixWait = true; loadSeq++;
    var fromSong = M.cur;
    cue(i, function (el, s) {
      M.mixWait = false;
      if (!el) { loadAt(i, true); return; }
      playEl(el);
      var old = swapDecks(el, i, s);
      fadeGain(el, 0, 1, f); fadeGain(old, 1, 0, f);
      var started = eqCtx.currentTime;
      M.mix = { manual: false, old: old, from: fromSong, start: started, len: f };
      M.mix.timer = setTimeout(function () { endMix(false); }, f * 1000 + 150);
      startTick(); render();
    });
    render();
  }
  // Finish (or, for a hand blend, cancel) whatever blend is going on. snap=true jumps straight to the end.
  function endMix(snap) {
    var m = M.mix; M.mixWait = false;
    if (!m) { mixSeq++; return; }
    M.mix = null; mixSeq++; stopTick();
    if (m.timer) clearTimeout(m.timer);
    if (m.manual) {
      setGain(audio, 1);
      if (m.el) { try { m.el.pause(); } catch (e) {} setGain(m.el, 0); }
    } else {
      setGain(audio, 1);
      if (m.old) { try { m.old.pause(); } catch (e) {} setGain(m.old, 0); }
    }
    if (!snap) render(); else paintMix();
  }
  // Crossfader by hand: 0 = the song playing now, 100 = the next song.
  function xfInput(v) {
    v = Math.max(0, Math.min(1, v));
    if (M.mix && !M.mix.manual) return;
    if (!M.mix) {
      if (v <= 0) return;
      if (!M.dj.on || !M.cur || !eqSrcOf(audio)) return;
      var i = peekNext();
      if (i < 0) { toast("There's no next song in this list"); paintMix(); return; }
      var m = M.mix = { manual: true, idx: i, pos: v, el: null, song: byKey(M.queue[i]), ready: false };
      cue(i, function (el, s) {
        if (M.mix !== m) return;
        if (!el) { M.mix = null; setGain(audio, 1); paintMix(); return; }
        m.el = el; m.song = s; m.ready = true;
        xfGains(m.pos);
        if (!audio.paused) playEl(el);
        if (m.pos >= 1 && !M.xfHeld) finishManual();
      });
      paintMix(); return;
    }
    M.mix.pos = v; xfGains(v);
  }
  function xfGains(v) { var m = M.mix; setGain(audio, Math.cos(v * Math.PI / 2)); if (m && m.el) setGain(m.el, Math.sin(v * Math.PI / 2)); }
  function xfRelease(v) {
    var m = M.mix; if (!m || !m.manual) return;
    if (v >= 1) { if (m.ready) finishManual(); }
    else if (v <= 0) endMix(true);
  }
  function finishManual() {
    var m = M.mix; if (!m || !m.manual || !m.el) return;
    M.mix = null; mixSeq++;
    if (m.el.paused && (!audio.paused || audio.ended)) playEl(m.el);
    var old = swapDecks(m.el, m.idx, m.song);
    setGain(audio, 1); try { old.pause(); } catch (e) {} setGain(old, 0);
    render();
  }
  function peekNext() {
    if (M.qi + 1 < M.queue.length) return M.qi + 1;
    return M.repeat === "off" || !M.queue.length ? -1 : 0;
  }
  function startTick() { stopTick(); mixTick = setInterval(paintMix, 120); }
  function stopTick() { if (mixTick) { clearInterval(mixTick); mixTick = null; } }
  function mixPos() {
    var m = M.mix; if (!m) return 0;
    if (m.manual) return m.pos;
    return eqCtx ? Math.max(0, Math.min(1, (eqCtx.currentTime - m.start) / (m.len || 1))) : 1;
  }
  function paintMix() {
    var x = $("muXfade"); if (!x) return;
    if (M.mix && M.mix.manual && document.activeElement === x) return;
    x.value = Math.round(mixPos() * 100);
    x.disabled = !!(M.mix && !M.mix.manual);
  }

  // ---------- drawing ----------
  function t(sec) { sec = Math.max(0, Math.floor(sec || 0)); return Math.floor(sec / 60) + ":" + ("0" + sec % 60).slice(-2); }
  function songRow(s, attrs, extra) {
    var on = M.cur && M.cur.id === s.id;
    return '<div class="mu-row' + (on ? " on" : "") + '"><button type="button" class="mu-main" ' + attrs + '><span class="mu-art">' + (on && M.playing ? "&#9654;" : "&#9835;") + '</span><span class="mu-txt"><b>' + esc(s.title) + "</b><small>" + esc([s.artist, s.dur ? t(s.dur) : ""].filter(Boolean).join(" \u00b7 ")) + "</small></span></button>" + (extra || "") + "</div>";
  }
  function djBtnHTML() { return '<button type="button" class="btn mu-djbtn' + (M.dj.on ? " on" : "") + '" data-u="dj" aria-pressed="' + (M.dj.on ? "true" : "false") + '">&#127911; DJ ' + (M.dj.on ? "On" : "Off") + "</button>"; }
  function djPanelHTML() {
    if (!M.dj.on) return "";
    var m = M.mix, left, right, li, ri;
    if (m && !m.manual) { li = "Fading out"; left = m.from; ri = "Fading in"; right = M.cur; }
    else { li = "Now"; left = M.cur; ri = "Next"; var ni = m && m.manual ? m.idx : peekNext(); right = m && m.manual ? m.song : ni >= 0 ? byKey(M.queue[ni]) : null; }
    var f = fadeLen();
    return '<div class="mu-dj"><div class="mu-djdecks"><div class="mu-deck"><small>' + li + "</small><b>" + esc(left ? left.title : "") + '</b></div><div class="mu-deck b"><small>' + ri + "</small><b>" + esc(right ? right.title : "End of list") + "</b></div></div>" +
      '<input id="muXfade" class="mu-xf" type="range" min="0" max="100" step="1" value="' + Math.round(mixPos() * 100) + '" aria-label="Crossfader"' + (m && !m.manual ? " disabled" : "") + ">" +
      '<div class="mu-djrow"><span>Crossfade</span><input id="muFade" class="mu-fade" type="range" min="0" max="12" step="1" value="' + f + '" aria-label="Crossfade length"><span id="muFadeV">' + (f ? f + " s" : "Off") + "</span></div>" +
      '<button type="button" class="btn primary sm mu-mixnow" data-u="mixnow"' + (right && !(m && !m.manual) ? "" : " disabled") + ">Mix into next song</button></div>";
  }
  function songsHTML() {
    var h = '<div class="mu-actions"><label class="btn primary mu-import">&#11015; Import from Files<input id="muFile" type="file" accept="audio/*,.mp3,.m4a,.aac,.wav,.flac,.ogg,.opus,.aif,.aiff" multiple hidden></label>' + djBtnHTML() + "</div>";
    h += '<div class="mu-used" id="muUsed">' + esc(usedText()) + "</div>";
    if (M.busy) h += '<div class="mu-busy" id="muBusy">' + esc(M.busy) + "</div>";
    if (M.noStore) return h + '<div class="empty">This browser can\'t save songs on the device.</div>';
    if (!M.songs.length) return h + '<div class="empty">No songs yet.<br>Tap <b>Import from Files</b> and pick songs saved in your Files app. They stay on this device.</div>';
    h += '<input id="muSearch" class="memo-search" type="search" autocomplete="off" placeholder="&#128269; Search songs" value="' + esc(M.q) + '">';
    var list = shownSongs();
    if (!list.length) return h + '<div class="empty">No songs match "' + esc(M.q) + '".</div>';
    h += '<div class="mu-list">' + list.map(function (s) { return songRow(s, 'data-u="play" data-k="' + esc(s.id) + '"', '<button type="button" class="mu-more" data-u="more" data-k="' + esc(s.id) + '" aria-label="More">&#8943;</button>'); }).join("") + "</div>";
    return h;
  }
  function shownSongs() {
    var q = M.q.trim().toLowerCase();
    return q ? M.songs.filter(function (s) { return (s.title + " " + s.artist).toLowerCase().indexOf(q) >= 0; }) : M.songs;
  }
  function listsHTML() {
    var lists = H().playlists();
    var h = M.newList
      ? '<form class="mu-form" data-form="new"><input id="muListName" maxlength="60" placeholder="Playlist name" autocomplete="off"><button class="btn primary sm" type="submit">Create</button><button class="btn sm" type="button" data-u="cancelnew">Cancel</button></form>'
      : '<div class="mu-actions"><button type="button" class="btn primary" data-u="newlist">&#65291; New Playlist</button></div>';
    h += '<div class="mu-used">Playlists sync to your account. Songs stay on each device.</div>';
    if (!lists.length) return h + '<div class="empty">No playlists yet.</div>';
    return h + '<div class="mu-list">' + lists.map(function (p) {
      var have = p.songs.filter(function (x) { return byKey(x.k); }).length;
      return '<div class="mu-row"><button type="button" class="mu-main" data-u="openlist" data-id="' + esc(p.id) + '"><span class="mu-art mu-pl">&#9776;</span><span class="mu-txt"><b>' + esc(p.name) + "</b><small>" + p.songs.length + " song" + (p.songs.length === 1 ? "" : "s") + (have < p.songs.length ? " \u00b7 " + (p.songs.length - have) + " not on this device" : "") + '</small></span></button><span class="mu-chev">&#8250;</span></div>';
    }).join("") + "</div>";
  }
  function playlistHTML(p) {
    var h = '<div class="mu-plhead"><button type="button" class="linkbtn mu-link" data-u="closelist">&#8249; Playlists</button><button type="button" class="linkbtn mu-link" data-u="edit">' + (M.edit ? "Done" : "Edit") + "</button></div>";
    h += M.rename
      ? '<form class="mu-form" data-form="rename"><input id="muListName" maxlength="60" value="' + esc(p.name) + '" autocomplete="off"><button class="btn primary sm" type="submit">Save</button><button class="btn sm" type="button" data-u="cancelrename">Cancel</button></form>'
      : '<h2 class="mu-pltitle">' + esc(p.name) + "</h2>";
    h += '<div class="mu-plbtns"><button type="button" class="btn sm" data-u="plplay">&#9654; Play</button><button type="button" class="btn sm" data-u="plshuffle">&#8644; Shuffle</button><button type="button" class="btn sm" data-u="addsongs">&#65291; Add Songs</button></div>';
    if (M.edit) h += '<div class="mu-plbtns"><button type="button" class="btn sm" data-u="rename">Rename</button><button type="button" class="btn sm danger" data-u="dellist">Delete Playlist</button></div>' +
      (M.askDel ? '<div class="confirm memo-ask"><span>Delete "' + esc(p.name) + '"?</span><button type="button" data-u="delno">Keep</button><button type="button" class="yes" data-u="delyes">Delete</button></div>' : "");
    if (!p.songs.length) return h + '<div class="empty">This playlist is empty.<br>Tap <b>Add Songs</b>.</div>';
    return h + '<div class="mu-list">' + p.songs.map(function (x, i) {
      var s = byKey(x.k);
      var tools = M.edit ? '<span class="mu-tools"><button type="button" data-u="up" data-i="' + i + '" aria-label="Move up"' + (i ? "" : " disabled") + '>&#8593;</button><button type="button" data-u="down" data-i="' + i + '" aria-label="Move down"' + (i < p.songs.length - 1 ? "" : " disabled") + '>&#8595;</button><button type="button" data-u="rm" data-i="' + i + '" aria-label="Remove">&#10005;</button></span>' : "";
      if (s) return songRow(s, 'data-u="plsong" data-k="' + esc(s.id) + '"', tools);
      return '<div class="mu-row off"><span class="mu-main"><span class="mu-art">&#9835;</span><span class="mu-txt"><b>' + esc(x.t || "Song") + "</b><small>Not on this device. Import it here to play.</small></span></span>" + tools + "</div>";
    }).join("") + "</div>";
  }
  function eqSheetHTML() {
    var e = M.eq, custom = !EQ_PRESETS.some(function (x) { return x.id === e.preset; });
    return '<div class="mu-scrim mu-eqscrim" data-u="closesheet"></div><div class="mu-sheet mu-eqsheet' + (e.on ? "" : " off") + '" role="dialog" aria-label="Equalizer">' +
      '<div class="mu-eqhead"><b class="mu-sh-title">Equalizer</b><label class="mu-switch"><input type="checkbox" id="muEqOn"' + (e.on ? " checked" : "") + '><span></span><em>' + (e.on ? "On" : "Off") + "</em></label></div>" +
      '<div class="mu-sh-lbl">Presets</div><div class="mu-eqchips" id="muEqChips">' +
      EQ_PRESETS.map(function (p) { return '<button type="button" class="mu-eqchip' + (e.on && e.preset === p.id ? " on" : "") + '" data-u="eqpreset" data-id="' + p.id + '">' + esc(p.name) + "</button>"; }).join("") +
      '<span class="mu-eqchip ghost' + (e.on && custom ? " on" : "") + '" id="muEqCustom">Custom</span></div>' +
      '<div class="mu-sh-lbl">Bands</div><div class="mu-eqbands">' +
      EQ_BANDS.map(function (f, i) {
        return '<div class="mu-eqrow"><span class="mu-eqhz">' + bandLabel(f) + ' Hz</span><input type="range" class="mu-eq-sl" data-b="' + i + '" min="-12" max="12" step="1" value="' + e.gains[i] + '" aria-label="' + bandLabel(f) + ' hertz"' + (e.on ? "" : " disabled") + '><span class="mu-eqdb" id="muEqDb' + i + '">' + dbText(e.gains[i]) + "</span></div>";
      }).join("") + "</div>" +
      '<div class="mu-used">' + (e.on ? "Saved on this device." : "Turn it on to shape the sound. Your settings are saved on this device.") + "</div>" +
      '<div class="mu-plbtns"><button type="button" class="btn sm" data-u="eqreset">Reset to Flat</button><button type="button" class="btn primary sm" data-u="closesheet">Done</button></div></div>';
  }
  function sheetHTML() {
    if (!M.sheet) return "";
    if (M.sheet.type === "eq") return eqSheetHTML();
    if (M.sheet.type === "song") {
      var s = byKey(M.sheet.k); if (!s) return "";
      var lists = H().playlists();
      return '<div class="mu-scrim" data-u="closesheet"></div><div class="mu-sheet"><b class="mu-sh-title">' + esc(s.title) + '</b><div class="mu-sh-lbl">Add to Playlist</div>' +
        (lists.length ? lists.map(function (p) { return '<button type="button" class="mu-sh-btn" data-u="addto" data-id="' + esc(p.id) + '">' + esc(p.name) + "</button>"; }).join("") : '<div class="mu-used">No playlists yet. Make one in Playlists.</div>') +
        (M.sheet.ask ? '<div class="confirm memo-ask"><span>Remove from this device?</span><button type="button" data-u="songdelno">Keep</button><button type="button" class="yes" data-u="songdelyes">Remove</button></div>'
          : '<button type="button" class="mu-sh-btn danger" data-u="songdel">Remove from this device</button>') +
        '<button type="button" class="mu-sh-btn" data-u="closesheet">Cancel</button></div>';
    }
    if (M.sheet.type === "add") {
      var p = H().playlists().filter(function (x) { return x.id === M.openList; })[0]; if (!p) return "";
      var inList = {}; p.songs.forEach(function (x) { inList[x.k] = 1; });
      var cands = M.songs.filter(function (s) { return !inList[s.id]; });
      return '<div class="mu-scrim" data-u="closesheet"></div><div class="mu-sheet"><b class="mu-sh-title">Add to ' + esc(p.name) + "</b>" +
        (cands.length ? '<div class="mu-picks">' + cands.map(function (s) { return '<label class="mu-pick"><input type="checkbox" value="' + esc(s.id) + '"> <span>' + esc(s.title) + (s.artist ? " <small>" + esc(s.artist) + "</small>" : "") + "</span></label>"; }).join("") + '</div><button type="button" class="btn primary" data-u="addpicked">Add</button>'
          : '<div class="mu-used">' + (M.songs.length ? "Every song on this device is already in this playlist." : "Import songs first, then add them here.") + "</div>") +
        '<button type="button" class="mu-sh-btn" data-u="closesheet">Cancel</button></div>';
    }
    return "";
  }
  function miniHTML() {
    if (!M.cur) return "";
    return '<div class="mu-mini"><button type="button" class="mu-mini-main" data-u="openfull"><span class="mu-art">&#9835;</span><span class="mu-txt"><b>' + esc(M.cur.title) + "</b><small>" + esc(M.cur.artist || M.queueName || "") + '</small></span></button>' +
      '<button type="button" class="mu-btn" data-u="toggle" id="muMiniPlay" aria-label="Play or pause">' + (M.playing ? "&#10074;&#10074;" : "&#9654;") + '</button><button type="button" class="mu-btn" data-u="next" aria-label="Next">&#9197;</button>' +
      '<div class="mu-mini-bar"><i id="muMiniFill"></i></div></div>';
  }
  function fullHTML() {
    if (!M.full || !M.cur) return "";
    var d = audio.duration && isFinite(audio.duration) ? audio.duration : (M.cur.dur || 0);
    return '<div class="mu-full' + (M.dj.on ? " dj" : "") + '"><button type="button" class="mu-down" data-u="closefull" aria-label="Close player">&#8964;</button>' +
      '<div class="mu-bigart">&#9835;</div><div class="mu-fulltitle"><b>' + esc(M.cur.title) + "</b><small>" + esc(M.cur.artist || M.queueName || "") + "</small></div>" +
      '<input id="muSeek" class="mu-seek" type="range" min="0" max="' + Math.max(1, Math.floor(d)) + '" step="1" value="' + Math.floor(audio.currentTime || 0) + '" aria-label="Seek">' +
      '<div class="mu-times"><span id="muCurT">' + t(audio.currentTime) + '</span><span id="muDurT">-' + t(d - (audio.currentTime || 0)) + "</span></div>" +
      '<div class="mu-ctrls"><button type="button" class="mu-btn sm' + (M.shuffle ? " on" : "") + '" data-u="shuffle" aria-label="Shuffle">&#8644;</button>' +
      '<button type="button" class="mu-btn big" data-u="prev" aria-label="Previous">&#9198;</button>' +
      '<button type="button" class="mu-btn huge" data-u="toggle" id="muBigPlay" aria-label="Play or pause">' + (M.playing ? "&#10074;&#10074;" : "&#9654;") + "</button>" +
      '<button type="button" class="mu-btn big" data-u="next" aria-label="Next">&#9197;</button>' +
      '<button type="button" class="mu-btn sm' + (M.repeat !== "off" ? " on" : "") + '" data-u="repeat" aria-label="Repeat">' + (M.repeat === "one" ? "&#128258;" : "&#128257;") + "</button></div>" +
      '<div class="mu-pills"><button type="button" class="mu-eqbtn' + (M.eq.on ? " on" : "") + '" data-u="eq" aria-label="Equalizer"><span class="mu-eqic" aria-hidden="true"><i></i><i></i><i></i></span>Equalizer<small>' + esc(eqPresetName()) + "</small></button>" +
      '<button type="button" class="mu-eqbtn' + (M.dj.on ? " on" : "") + '" data-u="dj" aria-pressed="' + (M.dj.on ? "true" : "false") + '">&#127911; DJ<small>' + (M.dj.on ? "On" : "Off") + "</small></button></div>" + (M.dj.on && window.PlayerHubDJ ? window.PlayerHubDJ.html() : djPanelHTML()) +
      '<div class="mu-used">' + esc(M.repeat === "one" ? "Repeating this song" : M.repeat === "all" ? "Repeating all" : "") + (M.shuffle ? (M.repeat !== "off" ? " \u00b7 " : "") + "Shuffle on" : "") + "</div></div>";
  }
  function render() {
    var root = $("musicRoot"); if (!root || !H()) return;
    if (window.PlayerHubDJ && window.PlayerHubDJ.busyPointer()) { M.djDirty = true; return; }
    var focus = document.activeElement && document.activeElement.id, pos = focus === "muSearch" ? document.activeElement.selectionStart : 0;
    var body;
    if (M.tab === "lists" && M.openList) {
      var p = H().playlists().filter(function (x) { return x.id === M.openList; })[0];
      if (!p) { M.openList = null; M.edit = false; body = listsHTML(); } else body = playlistHTML(p);
    } else body = M.tab === "lists" ? listsHTML() : songsHTML();
    root.innerHTML = '<div class="seg mu-seg"><button type="button" class="seg-btn' + (M.tab === "songs" ? " on" : "") + '" data-u="tab" data-t="songs">Songs</button><button type="button" class="seg-btn' + (M.tab === "lists" ? " on" : "") + '" data-u="tab" data-t="lists">Playlists</button></div>' +
      body + (M.dj.on && !M.full && window.PlayerHubDJ ? window.PlayerHubDJ.html() : "") + miniHTML() + sheetHTML() + fullHTML();
    root.classList.toggle("has-mini", !!M.cur);
    if (focus === "muSearch") { var s = $("muSearch"); if (s) { s.focus(); try { s.setSelectionRange(pos, pos); } catch (e) {} } }
    var n = $("muListName"); if (n && (M.newList || M.rename)) n.focus();
    paintTime();
    if (window.PlayerHubDJ) window.PlayerHubDJ.mounted();
  }
  function paintNow() {
    var a = $("muMiniPlay"), b = $("muBigPlay"), g = M.playing ? "\u275a\u275a" : "\u25b6";
    if (a) a.textContent = g; if (b) b.textContent = g;
    var on = document.querySelector("#musicRoot .mu-row.on .mu-art"); if (on) on.textContent = M.playing ? "\u25b6" : "\u266b";
  }
  function paintTime() {
    var d = audio.duration && isFinite(audio.duration) ? audio.duration : (M.cur ? M.cur.dur || 0 : 0), c = audio.currentTime || 0;
    var f = $("muMiniFill"); if (f) f.style.width = (d ? Math.min(100, c / d * 100) : 0) + "%";
    var s = $("muSeek"); if (s && !M.seeking) { s.max = Math.max(1, Math.floor(d)); s.value = Math.floor(c); }
    var ct = $("muCurT"), dt = $("muDurT"); if (ct) ct.textContent = t(c); if (dt) dt.textContent = "-" + t(d - c);
  }

  // ---------- taps ----------
  function curList() { return H().playlists().filter(function (x) { return x.id === M.openList; })[0]; }
  function onClick(e) {
    var b = e.target.closest("[data-u]"); if (!b) return;
    var u = b.dataset.u, p;
    if (u === "tab") { M.tab = b.dataset.t; M.openList = null; M.edit = false; M.newList = false; M.rename = false; M.askDel = false; render(); return; }
    if (u === "play") { unlock(); playList(shownSongs().map(function (s) { return s.id; }), b.dataset.k, "Songs"); return; }
    if (u === "more") { M.sheet = { type: "song", k: b.dataset.k }; render(); return; }
    if (u === "closesheet") { M.sheet = null; render(); return; }
    if (u === "addto") {
      p = H().playlists().filter(function (x) { return x.id === b.dataset.id; })[0]; var s = byKey(M.sheet.k);
      if (p && s) { if (p.songs.some(function (x) { return x.k === s.id; })) toast("Already in " + p.name); else { p.songs.push({ k: s.id, t: s.title }); H().setPlaylist(p.id, { songs: p.songs }); toast("Added to " + p.name); } }
      M.sheet = null; render(); return;
    }
    if (u === "songdel") { M.sheet.ask = true; render(); return; }
    if (u === "songdelno") { M.sheet.ask = false; render(); return; }
    if (u === "songdelyes") { var k = M.sheet.k; M.sheet = null; deleteSong(k); return; }
    if (u === "newlist") { M.newList = true; render(); return; }
    if (u === "cancelnew") { M.newList = false; render(); return; }
    if (u === "openlist") { M.openList = b.dataset.id; M.edit = false; M.askDel = false; M.rename = false; render(); window.scrollTo(0, 0); return; }
    if (u === "closelist") { M.openList = null; M.edit = false; M.askDel = false; M.rename = false; render(); return; }
    if (u === "edit") { M.edit = !M.edit; M.askDel = false; M.rename = false; render(); return; }
    if (u === "rename") { M.rename = true; render(); return; }
    if (u === "cancelrename") { M.rename = false; render(); return; }
    if (u === "dellist") { M.askDel = true; render(); return; }
    if (u === "delno") { M.askDel = false; render(); return; }
    if (u === "delyes") { p = curList(); if (p) { H().deletePlaylist(p.id); toast("Playlist deleted"); } M.openList = null; M.edit = false; M.askDel = false; render(); return; }
    if (u === "plplay" || u === "plshuffle" || u === "plsong") {
      p = curList(); if (!p) return; unlock();
      if (u === "plshuffle") { M.shuffle = true; savePrefs(); }
      if (u === "plplay" && M.shuffle) { M.shuffle = false; savePrefs(); }
      playList(p.songs.map(function (x) { return x.k; }), u === "plsong" ? b.dataset.k : null, p.name); return;
    }
    if (u === "addsongs") { M.sheet = { type: "add" }; render(); return; }
    if (u === "addpicked") {
      p = curList(); if (!p) return;
      var picked = Array.prototype.map.call(document.querySelectorAll(".mu-pick input:checked"), function (x) { return x.value; });
      picked.forEach(function (k) { var s = byKey(k); if (s) p.songs.push({ k: s.id, t: s.title }); });
      if (picked.length) { H().setPlaylist(p.id, { songs: p.songs }); toast("Added " + picked.length + " song" + (picked.length === 1 ? "" : "s")); }
      M.sheet = null; render(); return;
    }
    if (u === "up" || u === "down" || u === "rm") {
      p = curList(); if (!p) return; var i = +b.dataset.i, j = u === "up" ? i - 1 : i + 1;
      if (u === "rm") p.songs.splice(i, 1);
      else if (j >= 0 && j < p.songs.length) { var tmp = p.songs[i]; p.songs[i] = p.songs[j]; p.songs[j] = tmp; }
      H().setPlaylist(p.id, { songs: p.songs }); render(); return;
    }
    if (u === "toggle") { toggle(); return; }
    if (u === "next") { unlock(); next(false); return; }
    if (u === "prev") { unlock(); prev(); return; }
    if (u === "shuffle") { setShuffle(!M.shuffle); return; }
    if (u === "repeat") { cycleRepeat(); return; }
    if (u === "eq") { M.sheet = { type: "eq" }; render(); return; }
    if (u === "dj") { var was = M.dj.on; djSetOn(!was); if (M.dj.on !== was) toast(M.dj.on ? "DJ mode on: songs blend into each other" : "DJ mode off"); return; }
    if (u === "mixnow") { if (!M.cur) return; unlock(); if (needRoute()) routeOn(); next(false); return; }
    if (u === "eqpreset") { eqPreset(b.dataset.id); return; }
    if (u === "eqreset") { eqPreset("flat"); return; }
    if (u === "openfull") { M.full = true; render(); return; }
    if (u === "closefull") { M.full = false; render(); return; }
  }
  function init() {
    var root = $("musicRoot"); if (!root) return;
    root.addEventListener("click", onClick);
    root.addEventListener("change", function (e) { if (e.target.id === "muFile") { var f = e.target.files; importFiles(f); e.target.value = ""; } });
    root.addEventListener("input", function (e) {
      if (e.target.id === "muSearch") { M.q = e.target.value; render(); }
      if (e.target.id === "muSeek") { M.seeking = true; var c = $("muCurT"); if (c) c.textContent = t(+e.target.value); }
      if (e.target.id === "muXfade") { M.xfHeld = true; xfInput(+e.target.value / 100); }
      if (e.target.id === "muFade") { M.dj.fade = Math.max(0, Math.min(12, Math.round(+e.target.value || 0))); var fv = $("muFadeV"); if (fv) fv.textContent = M.dj.fade ? M.dj.fade + " s" : "Off"; }
      if (e.target.classList && e.target.classList.contains("mu-eq-sl")) {
        var bi = +e.target.dataset.b, v = Math.max(-12, Math.min(12, Math.round(+e.target.value || 0)));
        M.eq.gains[bi] = v; M.eq.preset = "custom"; eqApply();
        var lbl = $("muEqDb" + bi); if (lbl) lbl.textContent = dbText(v);
        var chips = document.querySelectorAll("#muEqChips .mu-eqchip"); for (var ci = 0; ci < chips.length; ci++) chips[ci].classList.toggle("on", chips[ci].id === "muEqCustom");
      }
    });
    root.addEventListener("change", function (e) {
      if (e.target.id === "muEqOn") { eqSetOn(e.target.checked); return; }
      if (e.target.classList && e.target.classList.contains("mu-eq-sl")) savePrefs();
      if (e.target.id === "muFade") savePrefs();
      if (e.target.id === "muXfade") { M.xfHeld = false; xfRelease(+e.target.value / 100); }
    });
    document.addEventListener("visibilitychange", function () { if (!document.hidden && needRoute() && !audio.paused) routeWake(); });
    root.addEventListener("change", function (e) { if (e.target.id === "muSeek") { audio.currentTime = +e.target.value; M.seeking = false; } });
    root.addEventListener("submit", function (e) {
      var f = e.target.closest("[data-form]"); if (!f) return; e.preventDefault();
      var name = ($("muListName").value || "").trim(); if (!name) { toast("Give the playlist a name"); return; }
      if (f.dataset.form === "new") { var id = H().newPlaylist(name); M.newList = false; M.openList = id; M.edit = false; toast("Playlist created"); }
      else { H().setPlaylist(M.openList, { name: name }); M.rename = false; }
      render();
    });
    loadSongs();
  }
  window.PlayerHubMusic = {
    show: function () { if (!M.loaded) loadSongs(); else render(); },
    refresh: function () {
      var v = $("view-music"); if (!v || v.hidden) return;
      if (window.PlayerHubDJ && (window.PlayerHubDJ.busyPointer() || window.PlayerHubDJ.picking())) return;
      var a = document.activeElement; if (a && (a.id === "muListName" || a.id === "muSearch" || a.id === "muSeek" || a.id === "muXfade" || a.id === "muFade" || (a.classList && /^(djt-)/.test(a.className)) || (a.classList && a.classList.contains("mu-eq-sl")))) return;
      if (M.sheet && (M.sheet.type === "add" || M.sheet.type === "eq")) return;
      render();
    },
    escape: function () { if (window.PlayerHubDJ && window.PlayerHubDJ.escape()) return true; if (M.sheet) { M.sheet = null; render(); return true; } if (M.full) { M.full = false; render(); return true; } return false; },
    busy: function () { return !!M.busy || !!M.mix || (!!M.cur && !audio.paused); },
    _m: M, get _audio() { return audio; }, _eq: function () { return { ctx: eqCtx ? eqCtx.state : null, routed: !!audio._src, gain: audio._g ? audio._g.gain.value : null, other: other ? { routed: !!other._src, paused: other.paused, gain: other._g ? other._g.gain.value : null } : null, mix: M.mix ? (M.mix.manual ? "manual" : "auto") : null, filters: eqFilters.map(function (n) { return n.gain.value; }) }; }, _import: importFiles, _render: render, _djPanel: function () { return djPanelHTML(); }, _ready: function () { return db(); }
  };
  if ($("musicRoot")) init(); else document.addEventListener("DOMContentLoaded", init);
})();
