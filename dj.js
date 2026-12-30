(function () {
  "use strict";
  // DJ app: two scratch turntables (Deck A, Deck B), a mixer, transition colors, beat tracking and keyboard shortcuts.
  // Songs come from the Music library on this device (IndexedDB "aio-music"), so anything imported in Music shows up here
  // and anything added here shows up in Music. Nothing is uploaded.
  var $ = function (id) { return document.getElementById(id); };
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function toast(t) { if (window.PlayerHub && window.PlayerHub.toast) window.PlayerHub.toast(t); }
  function fmt(sec) { sec = Math.max(0, Math.floor(sec || 0)); return Math.floor(sec / 60) + ":" + ("0" + sec % 60).slice(-2); }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function loadJSON(k) { try { return JSON.parse(localStorage.getItem(k)) || {}; } catch (e) { return {}; } }
  function saveJSON(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }

  var PREFS = "aio-dj-prefs", BEATS = "aio-dj-beats", CUES = "aio-dj-cues", SESS = "aio-dj-session";
  var SESSION_GAP = 6 * 3600 * 1000; // a new DJ session starts after 6 hours with nothing played, or when you tap New session
  var SEC_PER_REV = 1.8; // 33 1/3 RPM vinyl
  var READY_LEAD = 30, END_LEN = 8; // seconds: yellow starts this long before the mix point; red is the last 8 seconds
  var P = loadJSON(PREFS), beatStore = loadJSON(BEATS), cueStore = loadJSON(CUES);
  var S = {
    xf: 0.5, sens: clamp(+P.sens || 1, 0.5, 2), blend: clamp(Math.round(+P.blend || 12), 4, 32), hints: P.hints !== false,
    autoDJ: false, q: "", sel: 0, songs: [], loaded: false, noStore: false, pick: null, help: false, trans: null,
    raf: 0, dirty: false, shown: false, lightKey: ""
  };
  function savePrefs() { saveJSON(PREFS, { sens: S.sens, blend: S.blend, hints: S.hints, folder: S.folder, keylock: S.keylock }); }
  S.folder = typeof P.folder === "string" ? P.folder : "all";
  S.keylock = P.keylock !== false; // songs keep their pitch when the tempo changes
  // ---------- this session's played songs ----------
  var sess = (function () {
    var x = loadJSON(SESS);
    if (!Array.isArray(x.played) || !x.last || Date.now() - x.last > SESSION_GAP) x = { start: Date.now(), last: Date.now(), played: [], back: {} };
    if (!x.back || typeof x.back !== "object") x.back = {};
    return x;
  })();
  function saveSess() { sess.last = Date.now(); saveJSON(SESS, sess); }
  function playedEntry(id) { for (var i = 0; i < sess.played.length; i++) if (sess.played[i].id === id) return sess.played[i]; return null; }
  function isPlayed(id) { return !!playedEntry(id); }
  function isHidden(id) { return isPlayed(id) && !sess.back[id]; } // played songs leave the list until you bring them back
  function markPlayed(dk) {
    if (!dk.song) return;
    var e = playedEntry(dk.song.id);
    if (e) { if (sess.back[dk.song.id] || Date.now() - e.t > 60000) { e.n = (e.n || 1) + 1; e.t = Date.now(); } }
    else sess.played.push({ id: dk.song.id, title: String(dk.song.title || "").slice(0, 120), t: Date.now(), n: 1 });
    delete sess.back[dk.song.id];
    saveSess(); paintLib(); paintFolders();
  }
  function newSession() {
    sess = { start: Date.now(), last: Date.now(), played: [], back: {} }; saveJSON(SESS, sess);
    S.askNew = false; if (S.folder === "played") S.folder = "all";
    S.sel = 0; paintFolders(); paintLib(); toast("New DJ session: every song is back in the list");
  }
  function playlists() { try { return (window.PlayerHub && window.PlayerHub.playlists) ? window.PlayerHub.playlists() : []; } catch (e) { return []; } }
  function folderSongs(f) { // the songs a folder holds, in its order (played ones included)
    if (f && f.indexOf("pl:") === 0) {
      var p = playlists().filter(function (x) { return "pl:" + x.id === f; })[0];
      return p ? p.songs.map(function (x) { return songById(x.k); }).filter(Boolean) : [];
    }
    return S.songs;
  }

  var KEYS = {
    A: { play: "F", cue: "D", sync: "S", loop: "A", hot: ["1", "2", "3", "4"], pdown: "Q", pup: "W", nb: "Z", nf: "X", kill: "C", load: "[" },
    B: { play: "J", cue: "K", sync: "L", loop: ";", hot: ["7", "8", "9", "0"], pdown: "O", pup: "P", nb: "N", nf: "M", kill: ",", load: "]" }
  };
  var HOT_COLORS = ["#F43F5E", "#F59E0B", "#22C55E", "#3B82F6"];

  // The deck's sound engine. It reads the song at any speed: plain "varispeed" like vinyl for scratching, brakes and
  // spinbacks, and with key lock on it time-stretches instead (overlapping grains lined up by similarity), so a song
  // played faster or slower by Sync or the tempo fader keeps its normal pitch.
  function makeEngineClass() {
    function Eng() {
      this.ch = null; this.len = 0; this.pos = 0; this.rate = 0; this.sm = 0; this.k = 0.2;
      this.loop = false; this.la = 0; this.lb = 0; this.kl = true; this.vari = false;
      this.N = 2048; this.H = 1024; this.win = new Float32Array(this.N);
      for (var i = 0; i < this.N; i++) this.win[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / this.N);
      this.oL = new Float32Array(this.N); this.oR = new Float32Array(this.N);
      this.gi = this.H; this.prev = -1; this.grain = false; this.fade = 0;
    }
    Eng.prototype.msg = function (d) {
      if (d.t === "buf") { this.ch = d.ch; this.len = d.ch && d.ch[0] ? d.ch[0].length : 0; this.pos = 0; this.sm = 0; this.rate = 0; this.reset(); }
      else if (d.t === "rate") { this.rate = d.v; if (d.k) this.k = d.k; }
      else if (d.t === "pos") { this.pos = d.v; this.reset(); }
      else if (d.t === "loop") { this.loop = !!d.on; this.la = d.a || 0; this.lb = d.b || 0; }
      else if (d.t === "kl") this.kl = !!d.on;
      else if (d.t === "vari") this.vari = !!d.on;
    };
    Eng.prototype.reset = function () { this.oL.fill(0); this.oR.fill(0); this.gi = this.H; this.prev = -1; if (this.grain) this.fade = 256; };
    Eng.prototype.wrap = function (p) {
      if (this.loop && this.lb > this.la) { var span = this.lb - this.la; if (p >= this.lb) p = this.la + ((p - this.la) % span); else if (p < this.la && p >= this.la - span) p = this.lb - ((this.la - p) % span); }
      return p;
    };
    Eng.prototype.at = function (c, i) { i = this.wrap(i); return i >= 0 && i < this.len ? c[i] : 0; };
    Eng.prototype.newGrain = function () {
      var N = this.N, H = this.H, oL = this.oL, oR = this.oR, c0 = this.ch[0], c1 = this.ch[this.ch.length > 1 ? 1 : 0], i;
      oL.copyWithin(0, H); oR.copyWithin(0, H); oL.fill(0, N - H); oR.fill(0, N - H);
      var s0 = Math.round(this.pos), best = s0;
      if (this.prev >= 0) { // pick the start near s0 that best continues the previous grain
        var cont = this.prev + H, bs = -1e30;
        for (var d = -384; d <= 384; d += 8) {
          var st = s0 + d, sc = 0;
          for (var j = 0; j < 512; j += 4) sc += this.at(c0, cont + j) * this.at(c0, st + j);
          if (sc > bs) { bs = sc; best = st; }
        }
      }
      var w = this.win;
      for (i = 0; i < N; i++) { var q = best + i; oL[i] += w[i] * this.at(c0, q); oR[i] += w[i] * this.at(c1, q); }
      this.prev = best; this.gi = 0;
      this.pos = this.wrap(this.pos + H * this.sm); if (this.pos > this.len) this.pos = this.len;
    };
    Eng.prototype.render = function (L, R, n) {
      var ch = this.ch, len = this.len, s;
      if (!ch || !len) { L.fill(0); if (R) R.fill(0); return; }
      var c0 = ch[0], c1 = ch[ch.length > 1 ? 1 : 0];
      for (s = 0; s < n; s++) {
        this.sm += (this.rate - this.sm) * this.k;
        var g = this.kl && !this.vari && this.sm > 0.5 && this.sm < 2 && Math.abs(this.rate - this.sm) < 0.05;
        if (g !== this.grain) { this.grain = g; this.fade = 256; if (g) { this.oL.fill(0); this.oR.fill(0); this.gi = this.H; this.prev = -1; } }
        var l, r;
        if (g) {
          if (this.gi >= this.H) this.newGrain();
          l = this.oL[this.gi]; r = this.oR[this.gi]; this.gi++;
        } else {
          var p = this.wrap(this.pos);
          if (p >= 0 && p < len - 1) { var i0 = Math.floor(p), f = p - i0; l = c0[i0] + (c0[i0 + 1] - c0[i0]) * f; r = c1[i0] + (c1[i0 + 1] - c1[i0]) * f; }
          else { l = 0; r = 0; }
          p += this.sm; if (p < 0) p = 0; if (p > len) p = len; this.pos = p;
        }
        if (this.fade > 0) { var fg = 1 - this.fade / 256; l *= fg; r *= fg; this.fade--; }
        L[s] = l; if (R) R[s] = r;
      }
    };
    return Eng;
  }
  var WORKLET = "var Eng=(" + makeEngineClass.toString() + ")();" +
    'class DJScratch extends AudioWorkletProcessor{constructor(){super();this.e=new Eng();this.n=0;this.alive=true;' +
    'this.port.onmessage=(ev)=>{var d=ev.data;if(d.t==="stop")this.alive=false;else this.e.msg(d);};}' +
    'process(i,o){var out=o[0],L=out[0],R=out.length>1?out[1]:null;this.e.render(L,R,L.length);' +
    'this.n+=L.length;if(this.n>=1024){this.n=0;this.port.postMessage({pos:this.e.pos,rate:this.e.sm});}return this.alive;}}' +
    'registerProcessor("dj-scratch",DJScratch);';

  var ctx = null, workletReady = null, master = null;
  function mkDeck(id) {
    return { id: id, song: null, buf: null, node: null, sp: null, low: null, mid: null, high: null, vol: null, xfg: null, an: null,
      pos: 0, rate: 0, playing: false, pitch: 0, nudge: 0, volume: 1, cue: 0, loop: false, loopA: 0, loopB: 0, angle: 0,
      eq: { low: 0, mid: 0, high: 0 }, kill: { low: false, mid: false, high: false }, cut: false, status: "",
      scratch: null, peaks: null, loading: 0, fxUntil: 0, bpm: 0, off: 0, hot: [null, null, null, null], done: false };
  }
  var D = { A: mkDeck("A"), B: mkDeck("B") };
  function otherOf(dk) { return dk === D.A ? D.B : D.A; }
  var bufCache = {};

  // ---------- song library (shared with Music) ----------
  var dbp = null;
  function db() {
    if (dbp) return dbp;
    dbp = new Promise(function (res, rej) {
      if (!window.indexedDB) { rej(new Error("no-idb")); return; }
      var r = indexedDB.open("aio-music", 1);
      r.onupgradeneeded = function () { var d = r.result; if (!d.objectStoreNames.contains("meta")) d.createObjectStore("meta", { keyPath: "id" }); if (!d.objectStoreNames.contains("data")) d.createObjectStore("data", { keyPath: "id" }); };
      r.onsuccess = function () { res(r.result); }; r.onerror = function () { rej(r.error); };
    });
    dbp.catch(function () { dbp = null; });
    return dbp;
  }
  function idbGet(store, key) {
    return db().then(function (d) { return new Promise(function (res, rej) { var t = d.transaction([store], "readonly"), r = key == null ? t.objectStore(store).getAll() : t.objectStore(store).get(key); r.onsuccess = function () { res(r.result); }; r.onerror = function () { rej(r.error); }; }); });
  }
  function sortSongs(list) { return list.slice().sort(function (a, b) { return String(a.title).localeCompare(String(b.title), undefined, { sensitivity: "base" }); }); }
  function loadLibrary() {
    return idbGet("meta").then(function (list) { setSongs(list || []); }).catch(function () { S.loaded = true; S.noStore = true; render(); });
  }
  function setSongs(list) {
    var selId = shownSongs()[S.sel] ? shownSongs()[S.sel].id : null;
    S.songs = sortSongs(list); S.loaded = true;
    var sh = shownSongs(), i = selId ? sh.map(function (s) { return s.id; }).indexOf(selId) : -1;
    S.sel = i >= 0 ? i : clamp(S.sel, 0, Math.max(0, sh.length - 1));
    if (!$("djTable")) render(); else { paintFolders(); paintLib(); paintPicker(); }
  }
  window.addEventListener("playerhub-music-library", function () {
    var mu = window.PlayerHubMusic;
    if (mu && mu.songs) setSongs(mu.songs()); else loadLibrary();
  });
  function shownSongs() {
    var q = S.q.trim().toLowerCase(), list;
    if (S.folder === "played") list = sess.played.slice().reverse().map(function (e) { return songById(e.id); }).filter(Boolean);
    else {
      if (S.folder.indexOf("pl:") === 0 && !playlists().some(function (p) { return "pl:" + p.id === S.folder; })) S.folder = "all";
      list = folderSongs(S.folder).filter(function (s) { return !isHidden(s.id); });
    }
    return q ? list.filter(function (s) { return (s.title + " " + (s.artist || "")).toLowerCase().indexOf(q) >= 0; }) : list;
  }
  function songById(id) { for (var i = 0; i < S.songs.length; i++) if (S.songs[i].id === id) return S.songs[i]; return null; }
  function importFiles(files, then) {
    var mu = window.PlayerHubMusic;
    if (!mu || !mu._import) { toast("Couldn't add songs right now"); return; }
    Promise.resolve(mu._import(files)).then(function () { if (then) then(); });
  }

  // ---------- audio ----------
  function ensureCtx() {
    if (ctx) { if (ctx.state !== "running") { try { ctx.resume().catch(function () {}); } catch (e) {} } return Promise.resolve(ctx); }
    var AC = window.AudioContext || window.webkitAudioContext; if (!AC) return Promise.reject(new Error("no-audio"));
    ctx = new AC();
    master = ctx.createGain(); master.connect(ctx.destination);
    if (ctx.audioWorklet && window.AudioWorkletNode && window.Blob && window.URL) {
      var url = URL.createObjectURL(new Blob([WORKLET], { type: "application/javascript" }));
      workletReady = ctx.audioWorklet.addModule(url).then(function () { return true; }, function () { return false; });
    } else workletReady = Promise.resolve(false);
    try { if (navigator.audioSession) navigator.audioSession.type = "playback"; } catch (e) {}
    return Promise.resolve(ctx);
  }
  function buildChain(dk) {
    if (dk.vol) return;
    dk.low = ctx.createBiquadFilter(); dk.low.type = "lowshelf"; dk.low.frequency.value = 220;
    dk.mid = ctx.createBiquadFilter(); dk.mid.type = "peaking"; dk.mid.frequency.value = 1000; dk.mid.Q.value = 0.9;
    dk.high = ctx.createBiquadFilter(); dk.high.type = "highshelf"; dk.high.frequency.value = 4000;
    dk.vol = ctx.createGain(); dk.xfg = ctx.createGain();
    dk.an = ctx.createAnalyser(); dk.an.fftSize = 512;
    dk.low.connect(dk.mid); dk.mid.connect(dk.high); dk.high.connect(dk.vol); dk.vol.connect(dk.xfg); dk.xfg.connect(master); dk.vol.connect(dk.an);
    applyEq(dk); applyVol(dk); applyXf();
  }
  function makeEngine(dk, useWorklet) {
    if (dk.node) { try { dk.node.port.postMessage({ t: "stop" }); dk.node.disconnect(); } catch (e) {} dk.node = null; }
    if (dk.sp) { try { dk.sp.disconnect(); } catch (e) {} dk.sp.onaudioprocess = null; dk.sp = null; }
    if (useWorklet) {
      var n = new AudioWorkletNode(ctx, "dj-scratch", { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2] });
      n.port.onmessage = function (e) { if (e.data && typeof e.data.pos === "number") { dk.pos = e.data.pos; dk.rate = e.data.rate; } };
      n.connect(dk.low); dk.node = n;
      n.port.postMessage({ t: "kl", on: S.keylock });
    } else {
      // Fallback for browsers without AudioWorklet: the same engine on the main thread.
      var sp = ctx.createScriptProcessor(1024, 0, 2), Eng = makeEngineClass(), st = new Eng();
      st.kl = S.keylock; sp._st = st;
      sp.onaudioprocess = function (ev) {
        var L = ev.outputBuffer.getChannelData(0), R = ev.outputBuffer.numberOfChannels > 1 ? ev.outputBuffer.getChannelData(1) : null;
        st.render(L, R, L.length); dk.pos = st.pos; dk.rate = st.sm;
      };
      sp.connect(dk.low); dk.sp = sp;
    }
  }
  function send(dk, msg) {
    if (dk.node) { try { dk.node.port.postMessage(msg); } catch (e) {} return; }
    if (dk.sp) dk.sp._st.msg(msg);
  }
  function setRate(dk, v, k) { send(dk, { t: "rate", v: v, k: k || 0 }); }
  function setPos(dk, samples) { samples = clamp(samples, 0, dk.buf ? dk.buf.length : 0); dk.pos = samples; send(dk, { t: "pos", v: samples }); }
  function tempo(dk) { return 1 + dk.pitch / 100; }
  function baseRate(dk) { return dk.playing ? tempo(dk) * (1 + dk.nudge) : 0; }
  function applyBase(dk, k) { if (!dk.scratch && performance.now() > dk.fxUntil) setRate(dk, baseRate(dk), k || 0.08); }
  function applyEq(dk) {
    if (!dk.low) return;
    ["low", "mid", "high"].forEach(function (b) { var v = dk.kill[b] ? -40 : dk.eq[b]; try { dk[b].gain.setTargetAtTime(v, ctx.currentTime, 0.015); } catch (e) { dk[b].gain.value = v; } });
  }
  function applyVol(dk) { if (dk.vol) { var v = dk.cut ? 0 : dk.volume; try { dk.vol.gain.setTargetAtTime(v, ctx.currentTime, 0.008); } catch (e) { dk.vol.gain.value = v; } } }
  function setGainNow(g, v) { try { g.cancelScheduledValues(0); } catch (e) {} g.value = v; }
  function applyXf() {
    var x = S.xf;
    if (D.A.xfg) setGainNow(D.A.xfg.gain, Math.cos(x * Math.PI / 2));
    if (D.B.xfg) setGainNow(D.B.xfg.gain, Math.sin(x * Math.PI / 2));
  }
  function decode(id) {
    if (bufCache[id]) return Promise.resolve(bufCache[id]);
    return idbGet("data", id).then(function (d) {
      if (!d || !d.buf) throw new Error("missing");
      var raw = d.buf instanceof ArrayBuffer ? d.buf.slice(0) : d.buf;
      return new Promise(function (res, rej) { var p = ctx.decodeAudioData(raw, res, rej); if (p && p.then) p.then(res, rej); });
    }).then(function (b) { bufCache[id] = b; var keys = Object.keys(bufCache); if (keys.length > 6) delete bufCache[keys[0]]; return b; });
  }
  function peaksOf(buf) {
    var n = 300, ch = buf.getChannelData(0), step = Math.floor(ch.length / n) || 1, out = new Float32Array(n), max = 0.0001;
    for (var i = 0; i < n; i++) { var m = 0, s = i * step, e = Math.min(ch.length, s + step); for (var j = s; j < e; j += 4) { var a = Math.abs(ch[j]); if (a > m) m = a; } out[i] = m; if (m > max) max = m; }
    for (var k = 0; k < n; k++) out[k] /= max;
    return out;
  }

  // ---------- beat tracking ----------
  // Finds the tempo (BPM) and where the beats fall, from the decoded song. It's an estimate: most dance, hip-hop and pop
  // songs come out right; songs with no steady drum may be off, and some read at half or double speed.
  function analyze(buf) {
    var sr = buf.sampleRate, c0 = buf.getChannelData(0), c1 = buf.numberOfChannels > 1 ? buf.getChannelData(1) : c0;
    var hop = Math.max(64, Math.round(sr / 172)), fps = sr / hop, n = Math.floor(c0.length / hop);
    if (n < fps * 8) return null;
    var lowE = new Float32Array(n), allE = new Float32Array(n), lp = 0, a = 1 - Math.exp(-2 * Math.PI * 150 / sr), i, j;
    for (i = 0; i < n; i++) {
      var el = 0, ea = 0, s0 = i * hop, s1 = s0 + hop;
      for (j = s0; j < s1; j += 2) { var x = (c0[j] + c1[j]) * 0.5; lp += (x - lp) * a * 2; el += lp * lp; ea += x * x; }
      lowE[i] = Math.log(1 + 1000 * el / hop); allE[i] = Math.log(1 + 1000 * ea / hop);
    }
    var on = new Float32Array(n);
    for (i = 1; i < n; i++) { var dl = lowE[i] - lowE[i - 1], da = allE[i] - allE[i - 1]; on[i] = (dl > 0 ? dl : 0) + 0.5 * (da > 0 ? da : 0); }
    // rough tempo by autocorrelation on up to 60 s from the middle of the song
    var st = Math.floor(n * 0.2), len = Math.min(n - st, Math.floor(fps * 60));
    if (len < fps * 8) { st = 0; len = n; }
    var minLag = Math.floor(fps * 60 / 180), maxLag = Math.ceil(fps * 60 / 70), ac = [];
    for (var lag = minLag; lag <= maxLag * 2 && lag < len; lag++) { var sum = 0; for (i = st; i < st + len - lag; i++) sum += on[i] * on[i + lag]; ac[lag] = sum / (len - lag); }
    var best = 0, bl = 0;
    for (lag = minLag; lag <= maxLag; lag++) { var sc = (ac[lag] || 0) + 0.5 * (ac[lag * 2] || 0); if (sc > best) { best = sc; bl = lag; } }
    if (!bl) return null;
    var bpm = 60 * fps / bl;
    while (bpm < 80) bpm *= 2; while (bpm >= 170) bpm /= 2;
    // fine tempo and beat position: line a click track up with the whole song
    var a0 = Math.floor(n * 0.1), a1 = Math.floor(n * 0.9), bestScore = -1, bestBpm = bpm, bestPh = 0;
    function scan(lo, hi, step) {
      for (var cand = lo; cand <= hi + 1e-9; cand += step) {
        var per = fps * 60 / cand, phases = Math.ceil(per);
        for (var ph = 0; ph < phases; ph++) {
          var tot = 0, cnt = 0;
          for (var f = a0 + ph; f < a1; f += per) { var k = Math.round(f); tot += on[k] + 0.5 * (on[k + 1] || 0) + 0.5 * (on[k - 1] || 0); cnt++; }
          if (cnt && tot / cnt > bestScore) { bestScore = tot / cnt; bestBpm = cand; bestPh = a0 + ph; }
        }
      }
    }
    scan(bpm - 1.5, bpm + 1.5, 0.1);
    var mid = bestBpm; scan(mid - 0.1, mid + 0.1, 0.01);
    var period = 60 / bestBpm, off = (bestPh / fps) % period;
    return { bpm: Math.round(bestBpm * 100) / 100, off: Math.round(off * 1000) / 1000 };
  }
  function beatInfo(dk) {
    if (!dk.song) return;
    var c = beatStore[dk.song.id];
    if (c && c.bpm) { dk.bpm = c.bpm; dk.off = c.off || 0; return; }
    dk.bpm = 0; dk.off = 0;
    var buf = dk.buf, song = dk.song;
    setTimeout(function () {
      var r = null; try { r = analyze(buf); } catch (e) { r = null; }
      if (dk.song !== song) return;
      if (r) { dk.bpm = r.bpm; dk.off = r.off; beatStore[song.id] = r; trimStore(beatStore, 400); saveJSON(BEATS, beatStore); }
      else dk.bpm = -1;
      paintDeck(dk); paintLib();
    }, 30);
  }
  function trimStore(o, max) { var k = Object.keys(o); while (k.length > max) delete o[k.shift()]; }
  function liveBpm(dk) { return dk.bpm > 0 ? dk.bpm * tempo(dk) : 0; }
  function beatPhase(dk) { // 0..1 through the current beat
    if (!(dk.bpm > 0) || !dk.buf) return -1;
    var per = 60 / dk.bpm, t = dk.pos / dk.buf.sampleRate - dk.off, ph = (t / per) % 1;
    return ph < 0 ? ph + 1 : ph;
  }
  function sync(dk, quiet) {
    var o = otherOf(dk);
    if (!dk.buf || !o.buf) { if (!quiet) toast("Load songs on both decks to sync"); return false; }
    if (!(dk.bpm > 0) || !(o.bpm > 0)) { if (!quiet) toast(dk.bpm === 0 || o.bpm === 0 ? "Still finding the beat, try again in a second" : "Couldn't find a steady beat in one of these songs"); return false; }
    var target = liveBpm(o), ratio = target / dk.bpm, mult = 1;
    [0.5, 2].forEach(function (m) { if (Math.abs(ratio * m - 1) < Math.abs(ratio * mult - 1)) mult = m; });
    var pitch = (ratio * mult - 1) * 100;
    if (Math.abs(pitch) > 16) { if (!quiet) toast("Tempos are too far apart (" + Math.round(dk.bpm) + " vs " + Math.round(target) + " BPM)"); return false; }
    dk.pitch = Math.round(pitch * 100) / 100; applyBase(dk, 0.2);
    var pf = q('[data-pitch="' + dk.id + '"]'); if (pf) pf.value = -dk.pitch;
    // line the beats up with the other deck
    if (o.playing && mult === 1) {
      var po = beatPhase(o), pd = beatPhase(dk);
      if (po >= 0 && pd >= 0) { var d = po - pd; if (d > 0.5) d -= 1; if (d < -0.5) d += 1; setPos(dk, dk.pos + d * (60 / dk.bpm) * dk.buf.sampleRate); }
    }
    paintDeck(dk); return true;
  }

  // ---------- loading ----------
  function loadDeck(id, song) {
    var dk = D[id]; if (!dk || !song) return Promise.resolve(false);
    if (dk.playing && S.trans) { toast("Deck " + id + " is in a mix right now"); return Promise.resolve(false); }
    var heard = id === "A" ? Math.cos(S.xf * Math.PI / 2) : Math.sin(S.xf * Math.PI / 2);
    if (dk.playing && heard > 0.2 && dk.volume > 0.05) { toast("Deck " + id + " is playing out loud. Pause it or slide the crossfader away first"); return Promise.resolve(false); }
    var my = ++dk.loading;
    if (isPlayed(song.id)) toast("Heads up: you already played \u201c" + song.title + "\u201d this session");
    dk.playing = false; if (dk.buf) setRate(dk, 0, 0.5);
    dk.status = "Loading\u2026"; dk.song = song; dk.bpm = 0; dk.done = false;
    dk.pitch = 0; var pf0 = q('[data-pitch="' + id + '"]'); if (pf0) pf0.value = 0; // a new song starts at its own speed
    paintDeck(dk);
    return ensureCtx().then(function () { return workletReady; }).then(function (ok) {
      buildChain(dk);
      if (!dk.node && !dk.sp) makeEngine(dk, ok);
      return decode(song.id);
    }).then(function (buf) {
      if (my !== dk.loading) return false;
      dk.buf = buf; dk.playing = false; dk.loop = false; dk.scratch = null; dk.nudge = 0;
      var chans = []; for (var c = 0; c < Math.min(2, buf.numberOfChannels); c++) chans.push(buf.getChannelData(c).slice(0));
      send(dk, { t: "buf", ch: chans }); send(dk, { t: "loop", on: false }); setRate(dk, 0, 0.5);
      var sc = cueStore[song.id] || {};
      dk.cue = (sc.cue || 0) * buf.sampleRate; dk.hot = [0, 1, 2, 3].map(function (i) { return sc.hot && sc.hot[i] != null ? sc.hot[i] : null; });
      if (dk.cue) setPos(dk, dk.cue); else dk.pos = 0;
      dk.peaks = peaksOf(buf); dk.status = ""; dk.angle = 0;
      beatInfo(dk);
      renderDeckHot(dk); paintDeck(dk); drawWave(dk); paintLib(); return true;
    }).catch(function () {
      if (my !== dk.loading) return false;
      dk.buf = null; dk.status = "Couldn't load this song"; paintDeck(dk); return false;
    });
  }
  function loadSelected(id) {
    var s = shownSongs()[S.sel];
    if (!s) { toast("Pick a song in the list first"); return; }
    loadDeck(id, s);
  }
  function saveCues(dk) {
    if (!dk.song || !dk.buf) return;
    var sr = dk.buf.sampleRate;
    cueStore[dk.song.id] = { cue: Math.round(dk.cue / sr * 1000) / 1000, hot: dk.hot };
    trimStore(cueStore, 400); saveJSON(CUES, cueStore);
  }

  // ---------- transport ----------
  function playPause(dk) {
    if (!dk.buf) { toast("Load a song onto Deck " + dk.id + " first"); return; }
    ensureCtx();
    dk.playing = !dk.playing;
    if (dk.playing) {
      if (dk.pos >= dk.buf.length - 2) setPos(dk, dk.cue || 0);
      dk.done = false; markPlayed(dk);
      if (window.PlayerHubMusic && window.PlayerHubMusic.pause) window.PlayerHubMusic.pause();
    }
    applyBase(dk, 0.06); paintDeck(dk); paintMini();
  }
  function cuePress(dk) {
    if (!dk.buf) return;
    if (dk.playing) { dk.playing = false; setPos(dk, dk.cue); applyBase(dk, 0.5); }
    else { dk.cue = dk.pos; saveCues(dk); }
    paintDeck(dk);
  }
  function hotCue(dk, i, clear) {
    if (!dk.buf) { toast("Load a song onto Deck " + dk.id + " first"); return; }
    if (clear) { dk.hot[i] = null; saveCues(dk); renderDeckHot(dk); return; }
    var sr = dk.buf.sampleRate;
    if (dk.hot[i] == null) { dk.hot[i] = Math.round(dk.pos / sr * 1000) / 1000; saveCues(dk); renderDeckHot(dk); toast("Hot cue " + (i + 1) + " set on Deck " + dk.id); return; }
    setPos(dk, dk.hot[i] * sr);
    if (!dk.playing) playPause(dk);
  }
  function toggleLoop(dk) {
    if (!dk.buf) return;
    dk.loop = !dk.loop;
    if (dk.loop) {
      var len = dk.bpm > 0 ? 4 * 60 / dk.bpm : 2; // 4 beats when the beat is known
      dk.loopA = dk.pos; dk.loopB = Math.min(dk.buf.length, dk.pos + len * dk.buf.sampleRate);
    }
    send(dk, { t: "loop", on: dk.loop, a: dk.loopA, b: dk.loopB });
    paintDeck(dk);
  }
  function pitchStep(dk, d) {
    dk.pitch = clamp(Math.round((dk.pitch + d) * 10) / 10, -16, 16); applyBase(dk, 0.2);
    var pf = q('[data-pitch="' + dk.id + '"]'); if (pf) pf.value = -dk.pitch;
    paintDeck(dk);
  }
  function setNudge(dk, v) { if (dk.nudge === v) return; dk.nudge = v; applyBase(dk, 0.25); }
  function toggleKill(dk, b) { dk.kill[b] = !dk.kill[b]; applyEq(dk); var el = q('[data-dj="kill"][data-b="' + b + '"][data-d="' + dk.id + '"]'); if (el) el.classList.toggle("on", dk.kill[b]); }
  function fx(dk, kind) {
    if (kind === "horn") { airhorn(); return; }
    if (!dk.buf) return;
    var now = performance.now();
    if (kind === "brake") {
      dk.fxUntil = now + 1400; send(dk, { t: "vari", on: true }); setRate(dk, 0, 0.012);
      setTimeout(function () { dk.fxUntil = 0; dk.playing = false; applyBase(dk, 0.05); send(dk, { t: "vari", on: false }); paintDeck(dk); }, 1400);
    } else if (kind === "spin") {
      dk.fxUntil = now + 700; send(dk, { t: "vari", on: true }); setRate(dk, -3, 0.3);
      setTimeout(function () { dk.fxUntil = 0; applyBase(dk, 0.08); send(dk, { t: "vari", on: false }); }, 700);
    } else if (kind === "cut") { dk.cut = !dk.cut; applyVol(dk); paintDeck(dk); }
  }
  function airhorn() {
    ensureCtx().then(function () {
      var t0 = ctx.currentTime, g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.35, t0 + 0.03);
      [0, 0.22, 0.44].forEach(function (off, i) {
        var s = t0 + off, e = s + (i === 2 ? 0.5 : 0.16);
        [233, 277, 349].forEach(function (f) {
          var o = ctx.createOscillator(); o.type = "sawtooth"; o.frequency.setValueAtTime(f, s); o.frequency.linearRampToValueAtTime(f * 0.97, e);
          var og = ctx.createGain(); og.gain.setValueAtTime(0.0001, s); og.gain.linearRampToValueAtTime(0.25, s + 0.01); og.gain.setValueAtTime(0.25, e - 0.03); og.gain.linearRampToValueAtTime(0.0001, e);
          o.connect(og); og.connect(g); o.start(s); o.stop(e + 0.02);
        });
      });
      g.connect(master);
    }).catch(function () {});
  }
  function setXf(v) {
    if (S.trans) cancelTrans();
    S.xf = clamp(v, 0, 1); applyXf();
    var x = $("djtXf"); if (x) x.value = Math.round(S.xf * 100);
  }

  // ---------- transitions ----------
  // The deck you're hearing: the one playing, or (both or neither playing) the side the crossfader leans to.
  function liveDeck() {
    if (S.trans) return D[S.trans.from];
    var pa = D.A.playing && D.A.buf, pb = D.B.playing && D.B.buf;
    if (pa && !pb) return D.A; if (pb && !pa) return D.B;
    return S.xf <= 0.5 ? D.A : D.B;
  }
  function remaining(dk) { if (!dk.buf) return 0; return (dk.buf.length - dk.pos) / dk.buf.sampleRate / Math.max(0.5, tempo(dk)); }
  function mixLead() { return S.blend + END_LEN; } // the mix should start this long before the end, so it's done before the last 8 s
  function zoneOf(dk) {
    if (!dk.buf) return "empty";
    if (!dk.playing) return dk.pos > 0 && dk.pos < dk.buf.length - 2 || dk.cue ? "cued" : "loaded";
    var r = remaining(dk);
    if (r <= END_LEN) return "end";
    if (r <= mixLead()) return "mix";
    if (r <= mixLead() + READY_LEAD) return "ready";
    return "play";
  }
  function transition() {
    var from = liveDeck(), to = otherOf(from);
    if (S.trans) { finishTrans(); return; }
    if (!to.buf) { toast("Load a song on Deck " + to.id + " first"); return; }
    ensureCtx();
    if (!to.playing) {
      // no auto Sync: each song comes in at its own normal speed (press Sync yourself to match tempos)
      to.playing = true; to.done = false; applyBase(to, 0.06); markPlayed(to);
      if (window.PlayerHubMusic && window.PlayerHubMusic.pause) window.PlayerHubMusic.pause();
    }
    var x1 = to.id === "B" ? 1 : 0, x0 = S.xf, len = S.blend;
    if (Math.abs(x1 - x0) < 0.01) { paintDeck(to); return; }
    S.trans = { from: from.id, to: to.id, x0: x0, x1: x1, start: performance.now(), len: len * 1000 };
    if (ctx && D.A.xfg && D.B.xfg) {
      var N = 64, ca = new Float32Array(N), cb = new Float32Array(N);
      for (var i = 0; i < N; i++) { var p = i / (N - 1), x = x0 + (x1 - x0) * p; ca[i] = Math.cos(x * Math.PI / 2); cb[i] = Math.sin(x * Math.PI / 2); }
      try {
        var t0 = ctx.currentTime + 0.02;
        D.A.xfg.gain.cancelScheduledValues(0); D.B.xfg.gain.cancelScheduledValues(0);
        D.A.xfg.gain.setValueCurveAtTime(ca, t0, len); D.B.xfg.gain.setValueCurveAtTime(cb, t0, len);
      } catch (e) { S.trans.manual = true; }
    }
    paintDeck(from); paintDeck(to); paintMixer();
  }
  function transProgress() { return S.trans ? clamp((performance.now() - S.trans.start) / S.trans.len, 0, 1) : 0; }
  function finishTrans() {
    var t = S.trans; if (!t) return;
    S.trans = null; S.xf = t.x1; applyXf();
    var from = D[t.from];
    from.done = true;
    if (S.autoDJ && from.playing) { from.playing = false; applyBase(from, 0.12); }
    var x = $("djtXf"); if (x) x.value = Math.round(S.xf * 100);
    paintDeck(D.A); paintDeck(D.B); paintMixer();
  }
  function cancelTrans() {
    var t = S.trans; if (!t) return;
    S.xf = t.x0 + (t.x1 - t.x0) * transProgress(); S.trans = null; applyXf(); paintMixer();
  }
  function shuffled(ids) { var a = ids.slice(); for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)), t = a[i]; a[i] = a[j]; a[j] = t; } return a; }
  function autoList() {
    var a = S.autoSrc;
    if (a && a.type === "pick") return a.ids.map(songById).filter(Boolean);
    if (a && a.order) { // a folder plays in shuffled order; songs added to it later join at the end
      var inOrder = {}; a.order.forEach(function (id) { inOrder[id] = 1; });
      folderSongs(a.f).forEach(function (x) { if (!inOrder[x.id]) a.order.push(x.id); });
      return a.order.map(songById).filter(Boolean);
    }
    if (a && a.f) return folderSongs(a.f);
    return folderSongs(S.folder === "played" ? "all" : S.folder);
  }
  function nextSongAfter(song, avoid) {
    // the next song in Auto DJ's list (or the folder you're in) that you haven't played this session
    var all = autoList(); if (!all.length) return null;
    var i = song ? all.map(function (s) { return s.id; }).indexOf(song.id) : -1;
    for (var n = 1; n <= all.length; n++) { var s = all[(i + n + all.length) % all.length]; if (isHidden(s.id)) continue; if (avoid && s.id === avoid.id) continue; if (D.A.song && D.A.song.id === s.id && D.A.playing) continue; if (D.B.song && D.B.song.id === s.id && D.B.playing) continue; return s; }
    return null;
  }
  function setAutoDJ(on, src) {
    if (on && !src) { // ask what to play first
      if (!S.songs.length) { toast("Import songs in Music first"); return; }
      S.autoAsk = true; S.autoPickSel = {}; paintAutoSheet(); return;
    }
    S.autoDJ = !!on; S.autoAsk = false; paintAutoSheet();
    if (on) {
      S.autoSrc = src;
      var live = liveDeck();
      if (!D.A.playing && !D.B.playing) {
        var first = nextSongAfter(null);
      if (!live.buf && !first) { S.autoDJ = false; toast("Every song in this list has been played this session"); paintTop(); return; }
      var keep = live.buf && (!first || (live.song && live.song.id === first.id && !isHidden(first.id)));
      var start = keep ? Promise.resolve(true) : loadDeck(live.id, first);
        start.then(function (ok) { if (ok && S.autoDJ && !live.playing) { setXf(live.id === "A" ? 0 : 1); playPause(live); } });
      }
      toast("Auto DJ on: playing " + autoLabel());
    } else toast("Auto DJ off");
    paintTop();
  }
  var autoBusy = false;
  function tick() {
    ["A", "B"].forEach(function (k) {
      var dk = D[k];
      if (dk.buf && dk.playing && !dk.scratch && !dk.loop && dk.pos >= dk.buf.length - 1 && dk.rate >= 0) { dk.playing = false; dk.done = true; setRate(dk, 0, 0.5); paintDeck(dk); }
    });
    if (S.trans && S.trans.manual && D.A.xfg) { var x = S.trans.x0 + (S.trans.x1 - S.trans.x0) * transProgress(); D.A.xfg.gain.value = Math.cos(x * Math.PI / 2); D.B.xfg.gain.value = Math.sin(x * Math.PI / 2); }
    if (S.trans && transProgress() >= 1) finishTrans();
    if (!S.autoDJ || autoBusy) return;
    var live = liveDeck(), o = otherOf(live);
    if (!live.playing) return;
    var r = remaining(live);
    if ((!o.buf || o.done) && !o.playing && r <= mixLead() + READY_LEAD + 10) {
      var nx = nextSongAfter(live.song, live.song);
      if (nx) { autoBusy = true; loadDeck(o.id, nx).then(function () { autoBusy = false; }); }
      else if (!S.autoOut) { S.autoOut = true; toast("Auto DJ: every song in this list has been played. Bring one back or pick another folder"); }
      return;
    }
    if (o.buf && !o.done && !o.playing && !S.trans && r <= mixLead()) transition();
    S.autoOut = false;
  }
  setInterval(function () { tick(); paintMini(); }, 200);

  // ---------- scratching ----------
  function platterAngle(el, x, y) { var r = el.getBoundingClientRect(); return Math.atan2(y - (r.top + r.height / 2), x - (r.left + r.width / 2)); }
  function onDown(e) {
    var el = e.target.closest && e.target.closest("[data-platter]"); if (!el) return;
    var dk = D[el.dataset.platter]; if (!dk || dk.scratch) return;
    e.preventDefault();
    try { el.setPointerCapture(e.pointerId); } catch (x) {}
    if (ctx && ctx.state !== "running") { try { ctx.resume().catch(function () {}); } catch (x) {} }
    dk.scratch = { pid: e.pointerId, last: platterAngle(el, e.clientX, e.clientY), t: performance.now(), v: 0 };
    send(dk, { t: "vari", on: true });
    dk.fxUntil = 0;
    setRate(dk, 0, 0.55); // hand on the record: it stops
    el.classList.add("held");
  }
  function deckForPointer(pid) { var r = null; ["A", "B"].forEach(function (k) { if (D[k].scratch && D[k].scratch.pid === pid) r = D[k]; }); return r; }
  function onMove(e) {
    var dk = deckForPointer(e.pointerId); if (!dk) return;
    var el = platterEl(dk.id); if (!el) return;
    e.preventDefault();
    var sc = dk.scratch, a = platterAngle(el, e.clientX, e.clientY), d = a - sc.last;
    while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
    sc.last = a;
    var now = performance.now(), dt = Math.max(0.004, (now - sc.t) / 1000); sc.t = now;
    dk.angle += d;
    if (!dk.buf) return;
    var secs = d / (2 * Math.PI) * SEC_PER_REV * S.sens;
    sc.v = sc.v * 0.35 + secs / dt * 0.65;
    setPos(dk, dk.pos + secs * dk.buf.sampleRate);
    setRate(dk, clamp(sc.v, -8, 8), 0.5);
  }
  function onUp(e) {
    var dk = deckForPointer(e.pointerId); if (!dk) return;
    dk.scratch = null; send(dk, { t: "vari", on: false });
    var el = platterEl(dk.id); if (el) el.classList.remove("held");
    if (S.dirty) { S.dirty = false; setTimeout(render, 0); }
    applyBase(dk, dk.playing ? 0.05 : 0.12); // spin back up, or stop if paused
  }
  setInterval(function () { // if the hand stops moving while holding, the record stops under it
    ["A", "B"].forEach(function (k) { var dk = D[k], sc = dk.scratch; if (sc && performance.now() - sc.t > 70) { sc.v *= 0.5; setRate(dk, Math.abs(sc.v) < 0.05 ? 0 : sc.v, 0.5); } });
  }, 40);

  // ---------- drawing ----------
  function root() { return $("djRoot"); }
  function q(sel) { var r = root(); return r ? r.querySelector(sel) : null; }
  function platterEl(id) { return q('[data-platter="' + id + '"]'); }
  function kb(k) { return S.hints ? '<kbd class="djt-kbd">' + esc(k) + "</kbd>" : ""; }
  function hotHTML(dk) {
    return dk.hot.map(function (h, i) {
      return '<button type="button" class="djt-hot' + (h != null ? " set" : "") + '" style="--hc:' + HOT_COLORS[i] + '" data-dj="hot" data-i="' + i + '" data-d="' + dk.id + '" title="Hot cue ' + (i + 1) + (h != null ? " at " + fmt(h) + " (Shift+click to clear)" : " (click to set)") + '">' + (i + 1) + (KEYS[dk.id].hot[i] !== String(i + 1) ? kb(KEYS[dk.id].hot[i]) : "") + "</button>";
    }).join("");
  }
  function deckHTML(dk) {
    var id = dk.id, K = KEYS[id];
    return '<div class="djt-deck djt-' + id.toLowerCase() + '" id="djtDeck' + id + '" data-deck="' + id + '" data-zone="' + zoneOf(dk) + '">' +
      '<div class="djt-head"><span class="djt-badge">' + id + '</span><div class="djt-title"><b id="djtTitle' + id + '">' + esc(dk.song ? dk.song.title : "No song loaded") + '</b><small id="djtArtist' + id + '">' + esc(dk.song ? (dk.song.artist || "") : "Pick a song in the list below") + '</small></div>' +
      '<div class="djt-time"><span id="djtEl' + id + '">0:00</span><small id="djtRem' + id + '">-0:00</small></div></div>' +
      '<div class="djt-info"><span class="djt-zone" id="djtZone' + id + '"></span><span class="djt-bpm" id="djtBpm' + id + '">-- BPM</span><i class="djt-beat" id="djtBeat' + id + '"></i></div>' +
      '<canvas class="djt-wave" id="djtWave' + id + '" data-wave="' + id + '" height="54" aria-label="Deck ' + id + ' waveform. Click to jump"></canvas>' +
      '<div class="djt-plwrap"><div class="djt-platter" data-platter="' + id + '" role="slider" aria-label="Deck ' + id + ' scratch platter" tabindex="-1">' +
        '<div class="djt-ring" id="djtRing' + id + '"></div>' +
        '<div class="djt-vinyl" id="djtVinyl' + id + '"><div class="djt-label"><span>' + id + '</span></div><div class="djt-marker"></div></div>' +
        '<div class="djt-strobe"></div></div>' +
        '<div class="djt-pitch"><span class="djt-lbl">Tempo</span><input type="range" class="djt-pf" data-pitch="' + id + '" min="-16" max="16" step="0.1" value="' + (-dk.pitch) + '" aria-label="Deck ' + id + ' tempo"><span class="djt-pv" id="djtPitch' + id + '">' + pitchText(dk) + '</span>' +
        '<div class="djt-pbtns"><button type="button" class="djt-mini" data-dj="pdown" data-d="' + id + '" aria-label="Tempo down">&minus;' + kb(K.pdown) + '</button><button type="button" class="djt-mini" data-dj="pup" data-d="' + id + '" aria-label="Tempo up">+' + kb(K.pup) + '</button></div>' +
        '<button type="button" class="djt-mini" data-dj="pitch0" data-d="' + id + '">0%</button></div></div>' +
      '<div class="djt-status" id="djtStatus' + id + '">' + esc(dk.status) + '</div>' +
      '<div class="djt-btns">' +
        '<button type="button" class="djt-btn play' + (dk.playing ? " on" : "") + '" id="djtPlay' + id + '" data-dj="play" data-d="' + id + '"><span>' + (dk.playing ? "&#10074;&#10074; Pause" : "&#9654; Play") + "</span>" + kb(K.play) + '</button>' +
        '<button type="button" class="djt-btn cue" data-dj="cue" data-d="' + id + '">CUE' + kb(K.cue) + '</button>' +
        '<button type="button" class="djt-btn sync" data-dj="sync" data-d="' + id + '">SYNC' + kb(K.sync) + '</button>' +
        '<button type="button" class="djt-btn' + (dk.loop ? " on" : "") + '" id="djtLoop' + id + '" data-dj="loop" data-d="' + id + '">Loop' + kb(K.loop) + '</button>' +
      '</div>' +
      '<div class="djt-hots" id="djtHots' + id + '">' + hotHTML(dk) + '</div>' +
      '<div class="djt-fx">' +
        '<button type="button" class="djt-mini" data-nudge="-1" data-d="' + id + '" title="Hold to slow down a little, to line up the beats">&#8249;&#8249; Slow' + kb(K.nb) + '</button>' +
        '<button type="button" class="djt-mini" data-nudge="1" data-d="' + id + '" title="Hold to speed up a little, to line up the beats">Fast &#8250;&#8250;' + kb(K.nf) + '</button>' +
        '<button type="button" class="djt-mini" data-dj="brake" data-d="' + id + '">Brake</button>' +
        '<button type="button" class="djt-mini" data-dj="spin" data-d="' + id + '">Spinback</button>' +
        '<button type="button" class="djt-mini' + (dk.cut ? " on" : "") + '" id="djtCut' + id + '" data-dj="cut" data-d="' + id + '">Cut</button>' +
        '<button type="button" class="djt-mini load" data-dj="pick" data-d="' + id + '">Load' + kb(K.load) + '</button>' +
        '<label class="djt-mini up">&#11015; Add<input type="file" data-up="' + id + '" accept="audio/*,.mp3,.m4a,.aac,.wav,.flac,.ogg,.opus,.aif,.aiff" hidden></label>' +
      '</div></div>';
  }
  function pitchText(dk) { return (dk.pitch > 0 ? "+" : "") + dk.pitch.toFixed(1) + "%"; }
  function eqHTML(id) {
    return '<div class="djt-eq">' + ["high", "mid", "low"].map(function (b) {
      return '<div class="djt-knobrow"><span>' + b[0].toUpperCase() + b.slice(1) + '</span><input type="range" class="djt-knob" data-eq="' + b + '" data-d="' + id + '" min="-26" max="6" step="1" value="' + D[id].eq[b] + '" aria-label="Deck ' + id + " " + b + '"><button type="button" class="djt-kill' + (D[id].kill[b] ? " on" : "") + '" data-dj="kill" data-b="' + b + '" data-d="' + id + '">Kill' + (b === "low" ? kb(KEYS[id].kill) : "") + '</button></div>';
    }).join("") + '<button type="button" class="djt-mini" data-dj="eqreset" data-d="' + id + '">Reset</button></div>';
  }
  function mixerHTML() {
    return '<div class="djt-mixer"><div class="djt-mlabel">MIXER</div>' +
      '<div class="djt-beats"><span>A</span><i id="djtBeatMA"></i><i id="djtBeatMB"></i><span>B</span><small>Beats flash together when they line up</small></div>' +
      '<div class="djt-eqs">' + eqHTML("A") + eqHTML("B") + '</div>' +
      '<div class="djt-chans"><div class="djt-chan"><span>A</span><div class="djt-frow"><input type="range" class="djt-vf" data-vol="A" min="0" max="1" step="0.01" value="' + D.A.volume + '" aria-label="Deck A volume"><div class="djt-vu"><i id="djtVuA"></i></div></div></div>' +
      '<div class="djt-chan"><span>B</span><div class="djt-frow"><input type="range" class="djt-vf" data-vol="B" min="0" max="1" step="0.01" value="' + D.B.volume + '" aria-label="Deck B volume"><div class="djt-vu"><i id="djtVuB"></i></div></div></div></div>' +
      '<div class="djt-xfrow"><span>A</span><input type="range" class="djt-xf" id="djtXf" min="0" max="100" step="1" value="' + Math.round(S.xf * 100) + '" aria-label="Crossfader"><span>B</span></div>' +
      '<div class="djt-xfkeys">' + (S.hints ? "<kbd class=\"djt-kbd\">&larr;</kbd> <kbd class=\"djt-kbd\">&rarr;</kbd> crossfader" : "") + '</div>' +
      '<button type="button" class="djt-btn trans" id="djtTrans" data-dj="trans"><span id="djtTransT">&#8644; Auto mix</span>' + kb("T") + '</button>' +
      '<button type="button" class="djt-btn keylock' + (S.keylock ? " on" : "") + '" id="djtKeylock" data-dj="keylock" aria-pressed="' + S.keylock + '" title="Keeps each song at its normal pitch when Sync or the tempo fader speeds it up or slows it down">&#128274; Key lock ' + (S.keylock ? "on" : "off") + '</button>' +
      '<label class="djt-sens">Mix length <b id="djtBlendV">' + S.blend + ' s</b><input type="range" id="djtBlend" min="4" max="32" step="1" value="' + S.blend + '" aria-label="Mix length in seconds"></label>' +
      '<div class="djt-mfoot"><button type="button" class="djt-mini horn" data-dj="horn">&#128227; Airhorn' + kb("H") + '</button>' +
      '<label class="djt-sens">Scratch feel <input type="range" id="djtSens" min="0.5" max="2" step="0.1" value="' + S.sens + '" aria-label="Scratch sensitivity"></label></div></div>';
  }
  function libRowsHTML() {
    var list = shownSongs();
    if (S.noStore) return '<div class="mu-used">This browser can\'t keep songs on the device.</div>';
    if (!S.loaded) return '<div class="mu-used">Loading songs\u2026</div>';
    if (!S.songs.length) return '<div class="empty">No songs yet.<br>Tap <b>Import songs</b>. They go into your Music library too.</div>';
    if (!list.length) {
      if (S.q.trim()) return '<div class="empty">No songs match "' + esc(S.q) + '".</div>';
      if (S.folder === "played") return '<div class="empty">Nothing played yet this session.<br>Songs you play show up here.</div>';
      var all = folderSongs(S.folder);
      if (all.length) return '<div class="empty">You\u2019ve played every song here this session.<br>Open <b>Played</b> to bring one back, or start a <b>New session</b>.</div>';
      return '<div class="empty">' + (S.folder === "all" ? "No songs yet." : "This playlist has no songs on this device.") + "</div>";
    }
    return list.map(function (s, i) {
      var b = beatStore[s.id], onA = D.A.song && D.A.song.id === s.id, onB = D.B.song && D.B.song.id === s.id, pe = playedEntry(s.id), pv = S.folder === "played";
      var info = [s.artist, s.dur ? fmt(s.dur) : "", b && b.bpm ? Math.round(b.bpm) + " BPM" : ""];
      if (pv && pe) info.unshift("Played " + clock(pe.t) + (pe.n > 1 ? " \u00b7 " + pe.n + " times" : ""));
      return '<div class="djt-lrow' + (i === S.sel ? " sel" : "") + (pe ? " played" : "") + '" data-row="' + i + '"><button type="button" class="djt-lmain" data-dj="sel" data-i="' + i + '"><b>' + (pe && !pv ? '<span class="djt-ptag">Played</span>' : "") + esc(s.title) + '</b><small>' + esc(info.filter(Boolean).join(" \u00b7 ")) + "</small></button>" +
        (onA ? '<span class="djt-on a">A</span>' : "") + (onB ? '<span class="djt-on b">B</span>' : "") +
        (pv ? (sess.back[s.id] ? '<span class="djt-backon">Back in list</span>' : '<button type="button" class="djt-mini djt-backbtn" data-dj="back" data-k="' + esc(s.id) + '">&#8617; Bring back</button>') : "") +
        '<button type="button" class="djt-lbtn a" data-dj="loadto" data-to="A" data-k="' + esc(s.id) + '" aria-label="Load on Deck A">A</button><button type="button" class="djt-lbtn b" data-dj="loadto" data-to="B" data-k="' + esc(s.id) + '" aria-label="Load on Deck B">B</button></div>';
    }).join("");
  }
  function clock(t) { try { return new Date(t).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }); } catch (e) { return ""; } }
  function foldersHTML() {
    var pls = playlists(), unplayed = function (f) { return folderSongs(f).filter(function (x) { return !isHidden(x.id); }).length; };
    var chip = function (f, label, n, extra) { return '<button type="button" class="djt-folder' + (S.folder === f ? " on" : "") + (extra || "") + '" data-dj="folder" data-f="' + esc(f) + '"><span>' + label + '</span><small>' + n + "</small></button>"; };
    return '<div class="djt-folders" id="djtFolders"><div class="djt-fhead"><b>Playlists &amp; folders</b><small>Session started ' + esc(clock(sess.start)) + "</small>" +
      (S.askNew ? '<span class="djt-ask">Clear the Played list? <button type="button" class="djt-mini" data-dj="newsessno">Keep</button><button type="button" class="djt-mini on" data-dj="newsessyes">New session</button></span>'
        : '<button type="button" class="djt-mini" data-dj="newsess">&#8635; New session</button>') + "</div>" +
      '<div class="djt-fchips">' + chip("all", "&#9835; All songs", unplayed("all")) +
      pls.map(function (p) { return chip("pl:" + p.id, "&#128193; " + esc(p.name), unplayed("pl:" + p.id)); }).join("") +
      chip("played", "&#10003; Played", sess.played.length, " played") + "</div>" +
      (pls.length ? "" : '<div class="djt-libhint">Playlists you make in Music show up here as folders.</div>') + "</div>";
  }
  function paintFolders() { var f = $("djtFolders"); if (f) f.outerHTML = foldersHTML(); }
  function libTitle() {
    if (S.folder === "played") return "Played this session";
    if (S.folder.indexOf("pl:") === 0) { var p = playlists().filter(function (x) { return "pl:" + x.id === S.folder; })[0]; if (p) return p.name; }
    return "All songs";
  }
  function libHTML() {
    return '<div class="djt-lib">' + foldersHTML() + '<div class="djt-libhead"><div><b id="djtLibTitle">' + esc(libTitle()) + '</b> <small id="djtLibCount">' + S.songs.length + " in your Music library</small></div>" +
      '<label class="djt-btn up">&#11015; Import songs<input type="file" id="djtImport" accept="audio/*,.mp3,.m4a,.aac,.wav,.flac,.ogg,.opus,.aif,.aiff" multiple hidden></label></div>' +
      '<input id="djtSearch" class="memo-search" type="search" autocomplete="off" placeholder="&#128269; Search songs  ( / )" value="' + esc(S.q) + '">' +
      '<div class="djt-libhint">' + (S.hints ? "<kbd class=\"djt-kbd\">&uarr;</kbd><kbd class=\"djt-kbd\">&darr;</kbd> pick a song, <kbd class=\"djt-kbd\">[</kbd> load on A, <kbd class=\"djt-kbd\">]</kbd> load on B" : "Tap A or B to load a song on that deck") + '</div>' +
      '<div class="djt-list" id="djtLibList">' + libRowsHTML() + "</div></div>";
  }
  function folderName(f) {
    if (f === "played") return "Played this session";
    if (f && f.indexOf("pl:") === 0) { var p = playlists().filter(function (x) { return "pl:" + x.id === f; })[0]; return p ? p.name : "Playlist"; }
    return "All songs";
  }
  function pickSongs(f) { // songs for the Load picker: played ones leave the list (except in Played, or brought back)
    if (f === "played") return sess.played.slice().reverse().map(function (e) { return songById(e.id); }).filter(Boolean);
    return folderSongs(f || "all").filter(function (x) { return !isHidden(x.id); });
  }
  function folderRow(f, label, n, act) {
    return '<div class="mu-row djt-frow2"><button type="button" class="mu-main" data-dj="' + act + '" data-f="' + esc(f) + '"><span class="mu-art mu-pl">' + (f === "played" ? "&#10003;" : "&#128193;") + '</span><span class="mu-txt"><b>' + esc(label) + "</b><small>" + n + (f === "played" ? " played" : " to play") + '</small></span></button><span class="mu-chev">&#8250;</span></div>';
  }
  function folderRowsHTML(act) {
    return playlists().map(function (p) { return folderRow("pl:" + p.id, p.name, pickSongs("pl:" + p.id).length, act); }).join("") + folderRow("played", "Played this session", sess.played.length, act);
  }
  function pickerHTML() {
    if (!S.pick) return "";
    var f = S.pickFolder, body;
    if (!f) body = '<div class="mu-sh-lbl">Playlists &amp; folders</div><div class="mu-list djt-fold">' + folderRowsHTML("pickfolder") + "</div>" +
      (playlists().length ? "" : '<div class="mu-used">Playlists you make in Music show up here.</div>') +
      '<div class="mu-sh-lbl">Songs</div><div class="mu-list djt-songs">' + pickRows(pickSongs("all"), "all") + "</div>";
    else body = '<button type="button" class="linkbtn mu-link djt-pback" data-dj="pickfolder" data-f="">&#8249; Playlists &amp; songs</button><div class="mu-sh-lbl">' + esc(folderName(f)) + '</div><div class="mu-list djt-songs">' + pickRows(pickSongs(f), f) + "</div>";
    return '<div class="mu-scrim" data-dj="closepick"></div><div class="mu-sheet djt-sheet" role="dialog" aria-label="Load a song on Deck ' + S.pick + '"><b class="mu-sh-title">Load on Deck ' + S.pick + '</b>' +
      '<div class="djt-picklist" id="djtPickList" tabindex="0" aria-label="Playlists and songs">' + body + "</div>" +
      '<button type="button" class="mu-sh-btn" data-dj="closepick">Cancel</button></div>';
  }
  function pickRows(songs, f) {
    if (!songs.length) {
      if (f === "played") return '<div class="mu-used">Nothing played yet this session.</div>';
      if (!S.songs.length) return '<div class="mu-used">No songs yet. Import songs in Music, or tap Add on the deck.</div>';
      return '<div class="mu-used">You\u2019ve played every song here this session. Open Played to bring one back.</div>';
    }
    return songs.map(function (s) { var pe = playedEntry(s.id); return '<div class="mu-row"><button type="button" class="mu-main" data-dj="load" data-k="' + esc(s.id) + '"><span class="mu-art">&#9835;</span><span class="mu-txt"><b>' + (pe && f !== "played" ? '<span class="djt-ptag">Played</span>' : "") + esc(s.title) + '</b><small>' + esc((f === "played" && pe ? "Played " + clock(pe.t) + (s.artist ? " \u00b7 " : "") : "") + (s.artist || "")) + '</small></span></button></div>'; }).join("");
  }
  // ---------- Auto DJ: choose what it plays ----------
  function autoSheetHTML() {
    if (!S.autoAsk) return "";
    var pick = S.autoPickSel || {}, n = Object.keys(pick).length, songs = pickSongs("all");
    return '<div class="mu-scrim" data-dj="autoclose"></div><div class="mu-sheet djt-sheet djt-autosheet" role="dialog" aria-label="Auto DJ"><b class="mu-sh-title">Auto DJ: what should it play?</b>' +
      '<div class="djt-picklist"><div class="mu-sh-lbl">Play a playlist or folder (shuffled)</div><div class="mu-list djt-fold">' +
      folderRow("all", "All songs", songs.length, "autofolder") +
      playlists().map(function (p) { return folderRow("pl:" + p.id, p.name, pickSongs("pl:" + p.id).length, "autofolder"); }).join("") + "</div>" +
      '<div class="mu-sh-lbl">Or pick songs (it plays them in the order you tick them)</div>' +
      (songs.length ? '<div class="mu-picks">' + songs.map(function (x) { return '<label class="mu-pick"><input type="checkbox" class="djt-apick" value="' + esc(x.id) + '"' + (pick[x.id] ? " checked" : "") + '> <span>' + esc(x.title) + (x.artist ? " <small>" + esc(x.artist) + "</small>" : "") + "</span></label>"; }).join("") + "</div>" : '<div class="mu-used">No unplayed songs left this session.</div>') +
      "</div>" +
      '<button type="button" class="btn primary" data-dj="autopicked" id="djtAutoGo"' + (n ? "" : " disabled") + '>Start Auto DJ with ' + n + " song" + (n === 1 ? "" : "s") + "</button>" +
      '<button type="button" class="mu-sh-btn" data-dj="autoclose">Cancel</button></div>';
  }
  function paintAutoSheet() { var h = $("djtAutoHost"); if (h) h.innerHTML = autoSheetHTML(); }
  function autoLabel() {
    var a = S.autoSrc; if (!a) return "";
    if (a.type === "pick") return a.ids.length + " picked song" + (a.ids.length === 1 ? "" : "s");
    return folderName(a.f) + (a.order ? " (shuffled)" : "");
  }
  var HELP = [
    ["Deck A", [["F", "Play / pause"], ["D", "Cue (paused: set cue point, playing: jump back to it)"], ["S", "Sync to Deck B (tempo and beats)"], ["A", "Loop 4 beats on / off"], ["1 2 3 4", "Hot cues (empty: set, set: jump). Shift + number clears"], ["Q / W", "Tempo down / up 0.5% (key lock keeps the pitch)"], ["Z / X (hold)", "Nudge slower / faster to line up beats"], ["C", "Bass kill"], ["[", "Load the picked song"]]],
    ["Deck B", [["J", "Play / pause"], ["K", "Cue"], ["L", "Sync to Deck A"], [";", "Loop 4 beats on / off"], ["7 8 9 0", "Hot cues. Shift + number clears"], ["O / P", "Tempo down / up 0.5%"], ["N / M (hold)", "Nudge slower / faster"], [",", "Bass kill"], ["]", "Load the picked song"]]],
    ["Mixer", [["\u2190 / \u2192", "Crossfader (Shift: all the way)"], ["T", "Auto mix into the other deck over your mix length (press again to finish now)"], ["H", "Airhorn"]]],
    ["Songs", [["\u2191 / \u2193", "Pick a song in the list"], ["/", "Search songs"], ["Enter (in search)", "Load the picked song on the deck that isn't playing"]]],
    ["App", [["?", "Show or hide this list"], ["Esc", "Close this list, or go back Home"]]]
  ];
  function helpHTML() {
    if (!S.help) return "";
    return '<div class="mu-scrim" data-dj="closehelp"></div><div class="mu-sheet djt-help" role="dialog" aria-label="Keyboard shortcuts"><b class="mu-sh-title">&#9000; Keyboard shortcuts</b>' +
      HELP.map(function (g) { return '<div class="djt-hgroup"><div class="mu-sh-lbl">' + esc(g[0]) + "</div>" + g[1].map(function (r) { return '<div class="djt-hrow"><kbd class="djt-kbd">' + esc(r[0]) + "</kbd><span>" + esc(r[1]) + "</span></div>"; }).join("") + "</div>"; }).join("") +
      '<div class="mu-sh-lbl">Transition colors</div>' +
      '<div class="djt-hrow"><i class="djt-dot" data-zone="play"></i><span>Green: song is playing, plenty of time left</span></div>' +
      '<div class="djt-hrow"><i class="djt-dot" data-zone="ready"></i><span>Yellow: get ready. Load the next song and cue it</span></div>' +
      '<div class="djt-hrow"><i class="djt-dot" data-zone="mix"></i><span>Orange: mix now. Start the next song and move the crossfader (or press T)</span></div>' +
      '<div class="djt-hrow"><i class="djt-dot" data-zone="end"></i><span>Red: the song is about to end</span></div>' +
      '<div class="djt-hrow"><i class="djt-dot" data-zone="cued"></i><span>Blue: loaded and waiting</span></div>' +
      '<label class="djt-hintsw"><input type="checkbox" id="djtHints"' + (S.hints ? " checked" : "") + '> Show key letters on the buttons</label>' +
      '<button type="button" class="mu-sh-btn" data-dj="closehelp">Close</button></div>';
  }
  function topHTML() {
    return '<div class="djt-top" id="djtTop"><b>&#127911; DJ</b><div class="djt-topbtns">' +
      '<button type="button" class="djt-mini' + (S.autoDJ ? " on auto" : "") + '" id="djtAuto" data-dj="auto" aria-pressed="' + S.autoDJ + '">Auto DJ ' + (S.autoDJ ? "On \u00b7 " + esc(autoLabel()) : "Off") + '</button>' +
      '<button type="button" class="djt-mini" data-dj="help">&#9000; Keys' + kb("?") + "</button></div></div>";
  }
  function html() {
    return '<section class="djt" id="djTable" aria-label="DJ">' + topHTML() +
      '<div class="djt-light" id="djtLight" data-zone="empty"><i class="djt-dot"></i><span id="djtLightText">Load a song on Deck A to start</span><b id="djtLightTime"></b><div class="djt-lightbar"><i id="djtLightFill"></i></div></div>' +
      '<div class="djt-grid">' + deckHTML(D.A) + mixerHTML() + deckHTML(D.B) + "</div>" + libHTML() +
      '<div id="djtPickHost">' + pickerHTML() + '</div><div id="djtAutoHost">' + autoSheetHTML() + "</div>" + helpHTML() + "</section>";
  }
  function render() {
    var r = root(); if (!r) return;
    if (D.A.scratch || D.B.scratch) { S.dirty = true; return; }
    var focus = document.activeElement && document.activeElement.id, pos = focus === "djtSearch" ? document.activeElement.selectionStart : 0;
    r.innerHTML = html(); S.lightKey = "";
    if (focus === "djtSearch") { var s = $("djtSearch"); if (s) { s.focus(); try { s.setSelectionRange(pos, pos); } catch (e) {} } }
    bind();
    paintDeck(D.A); paintDeck(D.B); paintMixer(); startFrames();
  }
  function paintTop() { var t = $("djtTop"); if (t) t.outerHTML = topHTML(); }
  function paintLib() {
    var l = $("djtLibList"); if (!l) return;
    var top = l.scrollTop; l.innerHTML = libRowsHTML(); l.scrollTop = top;
    var tt = $("djtLibTitle"); if (tt) tt.textContent = libTitle();
    var c = $("djtLibCount"); if (c) c.textContent = S.songs.length + " in your Music library";
  }
  function paintPicker() { if (S.pick) paintPickHost(); if (S.autoAsk) paintAutoSheet(); }
  function renderDeckHot(dk) { var h = $("djtHots" + dk.id); if (h) h.innerHTML = hotHTML(dk); }
  function paintSel(scroll) {
    var l = $("djtLibList"); if (!l) return;
    Array.prototype.forEach.call(l.querySelectorAll(".djt-lrow"), function (r) { r.classList.toggle("sel", +r.dataset.row === S.sel); });
    if (scroll) { var el = l.querySelector('.djt-lrow[data-row="' + S.sel + '"]'); if (el) { var lt = l.scrollTop, lh = l.clientHeight, et = el.offsetTop - l.offsetTop; if (et < lt) l.scrollTop = et; else if (et + el.offsetHeight > lt + lh) l.scrollTop = et + el.offsetHeight - lh; } }
  }
  var ZONE_TEXT = { empty: "Empty", loaded: "Loaded", cued: "Cued", play: "Playing", ready: "Get ready", mix: "Mix now", end: "Ending" };
  function paintDeck(dk) {
    var id = dk.id, t = $("djtTitle" + id); if (!t) return;
    t.textContent = dk.song ? dk.song.title : "No song loaded";
    var a = $("djtArtist" + id); if (a) a.textContent = dk.song ? (dk.song.artist || "") : "Pick a song in the list below";
    var st = $("djtStatus" + id); if (st) st.textContent = dk.status || "";
    var p = $("djtPlay" + id); if (p && p.firstChild) { p.firstChild.innerHTML = dk.playing ? "&#10074;&#10074; Pause" : "&#9654; Play"; p.classList.toggle("on", dk.playing); }
    var l = $("djtLoop" + id); if (l) l.classList.toggle("on", dk.loop);
    var c = $("djtCut" + id); if (c) c.classList.toggle("on", dk.cut);
    var pv = $("djtPitch" + id); if (pv) pv.textContent = pitchText(dk);
    var b = $("djtBpm" + id); if (b) b.textContent = !dk.buf ? "-- BPM" : dk.bpm > 0 ? liveBpm(dk).toFixed(1) + " BPM" : dk.bpm < 0 ? "No steady beat" : "Finding beat\u2026";
    paintZone(dk);
  }
  function paintZone(dk) {
    var z = zoneOf(dk), el = $("djtDeck" + dk.id); if (!el) return;
    if (el.dataset.zone !== z) el.dataset.zone = z;
    var zt = $("djtZone" + dk.id); if (zt && zt.textContent !== ZONE_TEXT[z]) zt.textContent = ZONE_TEXT[z];
  }
  function paintMixer() {
    var tb = $("djtTrans"), tt = $("djtTransT");
    if (tt) { var lv = liveDeck(); tt.innerHTML = S.trans ? "Mixing " + S.trans.from + " &rarr; " + S.trans.to + "\u2026 (finish now)" : "&#8644; Auto mix " + lv.id + " &rarr; " + otherOf(lv).id; }
    if (tb) tb.classList.toggle("on", !!S.trans);
  }
  function bars(sec, dk) { return dk.bpm > 0 ? Math.max(0, Math.round(sec * liveBpm(dk) / 60 / 4)) : 0; }
  function paintLight() {
    var box = $("djtLight"); if (!box) return;
    var live = liveDeck(), o = otherOf(live), z = zoneOf(live), text, time = "", fill = 0;
    if (S.trans) {
      z = "trans"; var pr = transProgress();
      text = "Mixing Deck " + S.trans.from + " into Deck " + S.trans.to; time = Math.ceil((1 - pr) * S.trans.len / 1000) + " s"; fill = pr;
    } else if (!live.buf && !o.buf) { z = "empty"; text = "Load a song on Deck A to start"; }
    else if (!live.playing) { z = live.buf ? "cued" : "empty"; text = live.buf ? "Deck " + live.id + " is loaded. Press Play (" + KEYS[live.id].play + ") to start" : "Load a song on Deck " + live.id; }
    else {
      var r = remaining(live), toMix = r - mixLead(), oReady = o.buf && !o.done;
      if (z === "play") { text = "Deck " + live.id + " playing" + (oReady ? ". Deck " + o.id + " is loaded" : ". Load the next song on Deck " + o.id + " any time"); time = "Mix in " + fmt(toMix) + (bars(toMix, live) ? " \u00b7 " + bars(toMix, live) + " bars" : ""); fill = 0; }
      else if (z === "ready") { var synced = o.bpm > 0 && live.bpm > 0 && Math.abs(liveBpm(o) - liveBpm(live)) < 0.15;
        text = oReady ? (o.playing ? "Get ready: Deck " + o.id + " is running, bring it in soon" : synced ? "Get ready: Deck " + o.id + " is synced. Start it when the light turns orange" : "Get ready: cue Deck " + o.id + " to come in next") : "Get ready: load the next song on Deck " + o.id + " (" + KEYS[o.id].load + ")"; time = "Mix in " + fmt(toMix); fill = 1 - toMix / READY_LEAD; }
      else if (z === "mix") { text = oReady ? "Mix now: start Deck " + o.id + " and move the crossfader, or press T" : "Mix now: load a song on Deck " + o.id + " fast!"; time = fmt(r) + " left"; fill = 1 - (r - END_LEN) / S.blend; }
      else { text = "Deck " + live.id + " is ending: move the crossfader to " + o.id + " now"; time = fmt(r) + " left"; fill = 1; }
    }
    var key = z + "|" + text + "|" + time;
    if (key !== S.lightKey) {
      S.lightKey = key; box.dataset.zone = z;
      $("djtLightText").textContent = text; $("djtLightTime").textContent = time;
    }
    var f = $("djtLightFill"); if (f) f.style.width = Math.round(clamp(fill, 0, 1) * 100) + "%";
  }
  var ZONE_FILL = { ready: "rgba(250,204,21,.20)", mix: "rgba(249,115,22,.30)", end: "rgba(239,68,68,.38)" };
  function drawWave(dk) {
    var cv = $("djtWave" + dk.id); if (!cv) return;
    var w = cv.clientWidth || 300; if (cv.width !== w) cv.width = w;
    var h = cv.height, g = cv.getContext("2d"); g.clearRect(0, 0, w, h);
    var pk = dk.peaks, prog = dk.buf ? dk.pos / dk.buf.length : 0;
    if (!pk || !dk.buf) { g.fillStyle = "rgba(255,255,255,.08)"; g.fillRect(0, h / 2 - 1, w, 2); return; }
    var dur = dk.buf.duration, tf = Math.max(0.5, tempo(dk));
    // transition zones near the end of the song (song seconds = real seconds x tempo)
    var zEnd = dur - END_LEN * tf, zMix = dur - mixLead() * tf, zReady = zMix - READY_LEAD * tf;
    [[zReady, zMix, "ready"], [zMix, zEnd, "mix"], [zEnd, dur, "end"]].forEach(function (z) { var a = Math.max(0, z[0]) / dur * w, b = Math.max(0, z[1]) / dur * w; if (b > a) { g.fillStyle = ZONE_FILL[z[2]]; g.fillRect(a, 0, b - a, h); } });
    var n = pk.length, bw = w / n, col = dk.id === "A" ? "#22D3EE" : "#FB7185";
    for (var i = 0; i < n; i++) { var bh = Math.max(2, pk[i] * (h - 8)); g.fillStyle = i / n <= prog ? col : "rgba(255,255,255,.30)"; g.fillRect(i * bw, (h - bh) / 2, Math.max(1, bw - 1), bh); }
    if (dk.loop) { g.fillStyle = "rgba(250,204,21,.28)"; g.fillRect(dk.loopA / dk.buf.length * w, 0, (dk.loopB - dk.loopA) / dk.buf.length * w, h); }
    dk.hot.forEach(function (t, i) { if (t == null) return; var x = t / dur * w; g.fillStyle = HOT_COLORS[i]; g.fillRect(x - 1, 0, 2, h); g.fillRect(x - 1, 0, 9, 9); g.fillStyle = "#000"; g.font = "bold 8px sans-serif"; g.fillText(String(i + 1), x + 1, 8); });
    g.fillStyle = "#FACC15"; g.fillRect(dk.cue / dk.buf.length * w - 1, h - 8, 2, 8);
    g.fillStyle = "#fff"; g.fillRect(prog * w - 1, 0, 2, h);
  }
  var lastT = 0, vuBuf = null;
  function frame(ts) {
    S.raf = 0; if (!$("djTable") || !S.shown) return;
    var dt = lastT ? Math.min(0.1, (ts - lastT) / 1000) : 0; lastT = ts;
    ["A", "B"].forEach(function (k) {
      var dk = D[k];
      if (!dk.scratch) dk.angle += (dk.rate || 0) * dt / SEC_PER_REV * 2 * Math.PI;
      var v = $("djtVinyl" + k); if (v) v.style.transform = "rotate(" + (dk.angle * 180 / Math.PI).toFixed(2) + "deg)";
      var ring = $("djtRing" + k); if (ring) ring.style.setProperty("--p", (dk.buf ? dk.pos / dk.buf.length * 360 : 0).toFixed(1) + "deg");
      if (dk.buf) {
        var c = dk.pos / dk.buf.sampleRate, d = dk.buf.duration;
        var e = $("djtEl" + k), r = $("djtRem" + k);
        if (e) e.textContent = fmt(c); if (r) r.textContent = "-" + fmt(d - c);
      }
      drawWave(dk); paintZone(dk);
      var ph = beatPhase(dk), on = ph >= 0 && ph < 0.14 && dk.playing && Math.abs(dk.rate) > 0.2;
      var b1 = $("djtBeat" + k), b2 = $("djtBeatM" + k); if (b1) b1.classList.toggle("on", on); if (b2) b2.classList.toggle("on", on);
      var vu = $("djtVu" + k);
      if (vu && dk.an) { if (!vuBuf) vuBuf = new Uint8Array(dk.an.fftSize); dk.an.getByteTimeDomainData(vuBuf); var m = 0; for (var i = 0; i < vuBuf.length; i++) { var x = Math.abs(vuBuf[i] - 128) / 128; if (x > m) m = x; } vu.style.height = Math.min(100, m * 130) + "%"; }
    });
    if (S.trans) { var xs = $("djtXf"); if (xs) xs.value = Math.round((S.trans.x0 + (S.trans.x1 - S.trans.x0) * transProgress()) * 100); }
    paintLight(); paintMixer();
    S.raf = requestAnimationFrame(frame);
  }
  function startFrames() { if (!S.raf && S.shown) { lastT = 0; S.raf = requestAnimationFrame(frame); } }

  // ---------- taps ----------
  function onClick(e) {
    var b = e.target.closest("[data-dj]"); if (!b) return;
    var u = b.dataset.dj, dk = b.dataset.d ? D[b.dataset.d] : null;
    if (u === "play") playPause(dk);
    else if (u === "cue") cuePress(dk);
    else if (u === "sync") { if (sync(dk)) toast("Deck " + dk.id + " synced to " + otherOf(dk).id); }
    else if (u === "loop") toggleLoop(dk);
    else if (u === "hot") hotCue(dk, +b.dataset.i, e.shiftKey);
    else if (u === "pdown") pitchStep(dk, -0.5);
    else if (u === "pup") pitchStep(dk, 0.5);
    else if (u === "pick") { S.pick = dk.id; S.pickFolder = null; paintPickHost(); }
    else if (u === "pickfolder") { S.pickFolder = b.dataset.f || null; paintPickHost(); var pl = $("djtPickList"); if (pl) pl.scrollTop = 0; }
    else if (u === "closepick") { S.pick = null; paintPickHost(); }
    else if (u === "autofolder") setAutoDJ(true, { type: "f", f: b.dataset.f, order: shuffled(folderSongs(b.dataset.f).map(function (x) { return x.id; })) });
    else if (u === "autopicked") { var ps = S.autoPickSel || {}, sel = Object.keys(ps).sort(function (a, c) { return ps[a] - ps[c]; }); if (sel.length) setAutoDJ(true, { type: "pick", ids: sel }); }
    else if (u === "autoclose") { S.autoAsk = false; paintAutoSheet(); }
    else if (u === "load") { var s = songById(b.dataset.k), id = S.pick; S.pick = null; paintPickHost(); if (s && id) loadDeck(id, s); }
    else if (u === "loadto") { var s2 = songById(b.dataset.k); if (s2) loadDeck(b.dataset.to, s2); }
    else if (u === "sel") { S.sel = +b.dataset.i; paintSel(false); }
    else if (u === "folder") { S.folder = b.dataset.f; S.sel = 0; P.folder = S.folder; savePrefs(); paintFolders(); paintLib(); var ll = $("djtLibList"); if (ll) ll.scrollTop = 0; }
    else if (u === "back") { sess.back[b.dataset.k] = true; saveSess(); paintLib(); paintFolders(); var bs = songById(b.dataset.k); toast("\u201c" + (bs ? bs.title : "Song") + "\u201d is back in the list (it stays in Played too)"); }
    else if (u === "newsess") { S.askNew = true; paintFolders(); }
    else if (u === "newsessno") { S.askNew = false; paintFolders(); }
    else if (u === "newsessyes") newSession();
    else if (u === "pitch0") { dk.pitch = 0; var pf = q('[data-pitch="' + dk.id + '"]'); if (pf) pf.value = 0; applyBase(dk, 0.1); paintDeck(dk); }
    else if (u === "kill") toggleKill(dk, b.dataset.b);
    else if (u === "eqreset") { dk.eq = { low: 0, mid: 0, high: 0 }; dk.kill = { low: false, mid: false, high: false }; applyEq(dk); render(); }
    else if (u === "brake" || u === "spin" || u === "cut" || u === "horn") fx(dk || D.A, u);
    else if (u === "trans") transition();
    else if (u === "keylock") {
      S.keylock = !S.keylock; savePrefs(); send(D.A, { t: "kl", on: S.keylock }); send(D.B, { t: "kl", on: S.keylock });
      b.classList.toggle("on", S.keylock); b.setAttribute("aria-pressed", S.keylock); b.innerHTML = "&#128274; Key lock " + (S.keylock ? "on" : "off");
      toast(S.keylock ? "Key lock on: songs keep their normal pitch when the tempo changes" : "Key lock off: tempo changes move the pitch, like vinyl");
    }
    else if (u === "auto") setAutoDJ(!S.autoDJ);
    else if (u === "help") { S.help = true; render(); }
    else if (u === "closehelp") { S.help = false; render(); }
  }
  function paintPickHost() { var h = $("djtPickHost"); if (h) h.innerHTML = pickerHTML(); }
  function onInput(e) {
    var t = e.target;
    if (t.id === "djtXf") { if (S.trans) cancelTrans(); S.xf = clamp(+t.value / 100, 0, 1); applyXf(); }
    else if (t.id === "djtSearch") { S.q = t.value; S.sel = 0; paintLib(); }
    else if (t.id === "djtBlend") { S.blend = clamp(Math.round(+t.value), 4, 32); var bv = $("djtBlendV"); if (bv) bv.textContent = S.blend + " s"; }
    else if (t.dataset && t.dataset.vol) { var dk = D[t.dataset.vol]; dk.volume = clamp(+t.value, 0, 1); applyVol(dk); }
    else if (t.dataset && t.dataset.pitch) { var d2 = D[t.dataset.pitch]; d2.pitch = clamp(-(+t.value), -16, 16); applyBase(d2, 0.2); paintDeck(d2); } // slider up = faster, like a real pitch fader
    else if (t.dataset && t.dataset.eq) { var d3 = D[t.dataset.d]; d3.eq[t.dataset.eq] = clamp(+t.value, -26, 6); applyEq(d3); }
    else if (t.id === "djtSens") S.sens = clamp(+t.value, 0.5, 2);
  }
  function onChange(e) {
    var t = e.target;
    if (t.classList && t.classList.contains("djt-apick")) {
      if (!S.autoPickSel) S.autoPickSel = {};
      if (t.checked) S.autoPickSel[t.value] = Date.now(); else delete S.autoPickSel[t.value];
      var go = $("djtAutoGo"), n = Object.keys(S.autoPickSel).length; if (go) { go.disabled = !n; go.textContent = "Start Auto DJ with " + n + " song" + (n === 1 ? "" : "s"); }
      return;
    }
    if (t.id === "djtSens" || t.id === "djtBlend") savePrefs();
    if (t.id === "djtHints") { S.hints = t.checked; savePrefs(); render(); return; }
    if (t.id === "djtImport" && t.files && t.files.length) { var fs = t.files; importFiles(fs); t.value = ""; return; }
    if (t.dataset && t.dataset.up && t.files && t.files.length) {
      var id = t.dataset.up, f = t.files[0], key = String(f.name).trim().toLowerCase() + "|" + f.size;
      t.value = "";
      importFiles([f], function () {
        var mu = window.PlayerHubMusic, list = mu && mu.songs ? mu.songs() : S.songs, s = list.filter(function (x) { return x.id === key; })[0];
        if (s) loadDeck(id, s); else toast("Couldn't add that song");
      });
    }
  }
  function onWave(e) {
    var cv = e.target.closest && e.target.closest("[data-wave]"); if (!cv) return;
    var dk = D[cv.dataset.wave]; if (!dk.buf) return;
    var r = cv.getBoundingClientRect(); setPos(dk, (e.clientX - r.left) / r.width * dk.buf.length);
  }
  var nudgePtr = null;
  function onNudgeDown(e) {
    var b = e.target.closest && e.target.closest("[data-nudge]"); if (!b) return;
    e.preventDefault(); var dk = D[b.dataset.d]; nudgePtr = dk; setNudge(dk, 0.04 * +b.dataset.nudge); b.classList.add("on");
  }
  function onNudgeUp() { if (!nudgePtr) return; setNudge(nudgePtr, 0); nudgePtr = null; Array.prototype.forEach.call(document.querySelectorAll("[data-nudge].on"), function (b) { b.classList.remove("on"); }); }
  function bind() {
    var r = root(); if (!r || r._djBound) return; r._djBound = true;
    r.addEventListener("click", onClick);
    r.addEventListener("input", onInput);
    r.addEventListener("change", onChange);
    r.addEventListener("pointerdown", onDown);
    r.addEventListener("pointerdown", onWave);
    r.addEventListener("pointerdown", onNudgeDown);
    r.addEventListener("keydown", function (e) { if (e.target.id === "djtSearch") searchKey(e); });
    r.addEventListener("dblclick", function (e) { var row = e.target.closest && e.target.closest(".djt-lrow"); if (row) { S.sel = +row.dataset.row; loadSelected(idleDeck().id); } });
    window.addEventListener("pointermove", onMove, { passive: false });
    window.addEventListener("pointerup", function (e) {
      onUp(e); onNudgeUp();
      // after dragging a slider with the mouse or a finger, hand the keyboard back to the shortcuts
      var a = document.activeElement; if (a && a.type === "range" && r.contains(a)) setTimeout(function () { a.blur(); }, 0);
    });
    window.addEventListener("pointercancel", function (e) { onUp(e); onNudgeUp(); });
  }
  function idleDeck() { var a = D.A, b = D.B; if (a.playing && !b.playing) return b; if (b.playing && !a.playing) return a; if (!a.buf) return a; if (!b.buf) return b; return otherOf(liveDeck()); }

  // ---------- keyboard ----------
  var held = {};
  function viewOn() { var v = $("view-dj"); var m = $("modal"); return v && !v.hidden && (!m || m.hidden); }
  function moveSel(d) { var n = shownSongs().length; if (!n) return; S.sel = clamp(S.sel + d, 0, n - 1); paintSel(true); }
  function searchKey(e) {
    if (e.key === "ArrowDown") { e.preventDefault(); moveSel(1); }
    else if (e.key === "ArrowUp") { e.preventDefault(); moveSel(-1); }
    else if (e.key === "Enter") { e.preventDefault(); loadSelected(idleDeck().id); }
  }
  var CODE_MAP = {
    KeyF: ["play", "A"], KeyD: ["cue", "A"], KeyS: ["sync", "A"], KeyA: ["loop", "A"], KeyQ: ["pdown", "A"], KeyW: ["pup", "A"], KeyZ: ["nb", "A"], KeyX: ["nf", "A"], KeyC: ["kill", "A"], BracketLeft: ["load", "A"],
    Digit1: ["hot", "A", 0], Digit2: ["hot", "A", 1], Digit3: ["hot", "A", 2], Digit4: ["hot", "A", 3],
    KeyJ: ["play", "B"], KeyK: ["cue", "B"], KeyL: ["sync", "B"], Semicolon: ["loop", "B"], KeyO: ["pdown", "B"], KeyP: ["pup", "B"], KeyN: ["nb", "B"], KeyM: ["nf", "B"], Comma: ["kill", "B"], BracketRight: ["load", "B"],
    Digit7: ["hot", "B", 0], Digit8: ["hot", "B", 1], Digit9: ["hot", "B", 2], Digit0: ["hot", "B", 3],
    KeyT: ["trans"], KeyH: ["horn"], ArrowLeft: ["xl"], ArrowRight: ["xr"], ArrowUp: ["up"], ArrowDown: ["down"]
  };
  function flash(sel) { var el = q(sel); if (!el) return; el.classList.add("kpress"); setTimeout(function () { el.classList.remove("kpress"); }, 140); }
  document.addEventListener("keydown", function (e) {
    if (!viewOn() || e.ctrlKey || e.metaKey || e.altKey) return;
    var t = e.target, tag = t && t.tagName;
    if (tag === "TEXTAREA" || (tag === "INPUT" && t.type !== "range" && t.type !== "checkbox")) return; // typing in search
    if ((S.pick || S.autoAsk) && e.key !== "Escape") return;
    if (e.key === "?") { e.preventDefault(); S.help = !S.help; render(); return; }
    if (S.help) return;
    if (e.key === "/") { e.preventDefault(); var s = $("djtSearch"); if (s) { s.focus(); s.select(); } return; }
    var m = CODE_MAP[e.code]; if (!m) return;
    if (tag === "INPUT" && t.type === "range" && /^Arrow/.test(e.code)) return; // let the focused slider use the arrows
    var act = m[0], dk = m[1] ? D[m[1]] : null;
    e.preventDefault();
    if (act === "nb" || act === "nf") { if (!held[e.code]) { held[e.code] = true; setNudge(dk, act === "nb" ? -0.04 : 0.04); } return; }
    if (act === "xl" || act === "xr") { var dir = act === "xl" ? -1 : 1; setXf(e.shiftKey ? (dir < 0 ? 0 : 1) : Math.round((S.xf + dir * 0.1) * 10) / 10); return; }
    if (act === "up" || act === "down") { moveSel(act === "up" ? -1 : 1); return; }
    if (act === "pdown" || act === "pup") { pitchStep(dk, act === "pup" ? 0.5 : -0.5); return; }
    if (e.repeat) return;
    if (act === "play") { playPause(dk); flash("#djtPlay" + dk.id); }
    else if (act === "cue") { cuePress(dk); flash('[data-dj="cue"][data-d="' + dk.id + '"]'); }
    else if (act === "sync") { if (sync(dk)) toast("Deck " + dk.id + " synced to " + otherOf(dk).id); flash('[data-dj="sync"][data-d="' + dk.id + '"]'); }
    else if (act === "loop") toggleLoop(dk);
    else if (act === "kill") toggleKill(dk, "low");
    else if (act === "load") loadSelected(dk.id);
    else if (act === "hot") { hotCue(dk, m[2], e.shiftKey); flash('[data-dj="hot"][data-i="' + m[2] + '"][data-d="' + dk.id + '"]'); }
    else if (act === "trans") transition();
    else if (act === "horn") airhorn();
  });
  document.addEventListener("keyup", function (e) {
    if (!held[e.code]) return; delete held[e.code];
    var m = CODE_MAP[e.code]; if (m && m[1]) setNudge(D[m[1]], 0);
  });
  window.addEventListener("blur", function () { held = {}; setNudge(D.A, 0); setNudge(D.B, 0); });

  // ---------- small DJ bar while you're in another app ----------
  function anyLoaded() { return !!(D.A.buf || D.B.buf); }
  function paintMini() {
    var show = anyLoaded() && !S.shown && (D.A.playing || D.B.playing || S.miniKeep);
    var m = $("djMini");
    if (!show) { if (m) m.hidden = true; return; }
    if (!m) {
      m = document.createElement("div"); m.id = "djMini"; m.className = "dj-mini"; m.setAttribute("role", "region"); m.setAttribute("aria-label", "DJ");
      m.innerHTML = '<button type="button" class="dj-mini-main" data-djm="open"><span class="dj-mini-ic">&#127911;</span><span class="dj-mini-txt"><b id="djMiniT"></b><small id="djMiniS"></small></span></button><button type="button" class="dj-mini-btn" id="djMiniP" data-djm="play" aria-label="Play or pause"></button><button type="button" class="dj-mini-btn open" data-djm="open">Open DJ</button>';
      m.addEventListener("click", function (e) {
        var b = e.target.closest("[data-djm]"); if (!b) return;
        if (b.dataset.djm === "play") { var lv = liveDeck(); if (D.A.playing || D.B.playing) { S.miniKeep = true; stopAll(); } else if (lv.buf) playPause(lv); paintMini(); }
        else { var H = window.PlayerHub; if (H && H.closeSub) H.closeSub(); if (H && H.showTab) H.showTab("dj"); }
      });
      document.body.appendChild(m);
    }
    m.hidden = false;
    var lv = liveDeck(), playing = D.A.playing || D.B.playing;
    var t = (lv.song ? lv.song.title : "DJ") , sub = S.trans ? "Mixing " + S.trans.from + " \u2192 " + S.trans.to : playing ? "Deck " + lv.id + " \u00b7 " + fmt(remaining(lv)) + " left" + (S.autoDJ ? " \u00b7 Auto DJ" : "") : "Paused";
    var z = playing ? (S.trans ? "trans" : zoneOf(lv)) : "cued";
    if (m.dataset.zone !== z) m.dataset.zone = z;
    var te = $("djMiniT"), se = $("djMiniS"), pe = $("djMiniP");
    if (te && te.textContent !== t) te.textContent = t; if (se && se.textContent !== sub) se.textContent = sub;
    if (pe) { var g = playing ? "\u275a\u275a" : "\u25b6"; if (pe.textContent !== g) pe.textContent = g; }
  }

  function stopAll() {
    if (S.trans) finishTrans();
    ["A", "B"].forEach(function (k) { var dk = D[k]; if (dk.playing) { dk.playing = false; dk.scratch = null; setRate(dk, 0, 0.3); paintDeck(dk); } });
  }

  window.PlayerHubDJ = {
    show: function () {
      S.shown = true; paintMini();
      if (!$("djTable")) render(); else { paintDeck(D.A); paintDeck(D.B); startFrames(); }
      var mu = window.PlayerHubMusic;
      if (mu && mu.loaded && mu.loaded()) setSongs(mu.songs()); else loadLibrary();
    },
    leave: function () { S.shown = false; S.miniKeep = false; held = {}; setNudge(D.A, 0); setNudge(D.B, 0); if (S.help || S.pick || S.autoAsk) { S.help = false; S.pick = null; S.autoAsk = false; render(); } },
    pauseAll: function () { if (D.A.playing || D.B.playing) { stopAll(); S.autoDJ = false; paintTop(); } },
    escape: function () { if (S.help) { S.help = false; render(); return true; } if (S.autoAsk) { S.autoAsk = false; paintAutoSheet(); return true; } if (S.pick) { if (S.pickFolder) { S.pickFolder = null; } else S.pick = null; paintPickHost(); return true; } return false; },
    busy: function () { return !!(D.A.playing || D.B.playing || S.trans); },
    active: function () { return anyLoaded() || !!(D.A.playing || D.B.playing); },
    refresh: function () { if ($("djTable") && !(D.A.scratch || D.B.scratch)) { paintFolders(); paintLib(); } },
    _d: D, _s: S, _load: loadDeck, _ctx: function () { return ctx; }, _analyze: analyze, _sync: sync, _trans: transition, _zone: zoneOf
  };
})();
