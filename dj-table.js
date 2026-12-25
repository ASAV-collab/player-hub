(function () {
  "use strict";
  // DJ table for Music > DJ On: two scratch turntables (Deck A, Deck B) and a center mixer.
  // Songs come from the Music library on this device (IndexedDB "aio-music"). Nothing is uploaded.
  function prefsDj() { try { return (JSON.parse(localStorage.getItem("aio-music-prefs")) || {}).dj.on; } catch (e) { return false; } }
  var SEC_PER_REV = 1.8; // 33 1/3 RPM vinyl
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function toast(t) { if (window.PlayerHub && window.PlayerHub.toast) window.PlayerHub.toast(t); }
  function fmt(sec) { sec = Math.max(0, Math.floor(sec || 0)); return Math.floor(sec / 60) + ":" + ("0" + sec % 60).slice(-2); }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

  var WORKLET = 'class DJScratch extends AudioWorkletProcessor{constructor(){super();this.ch=null;this.len=0;this.pos=0;this.rate=0;this.sm=0;this.k=0.2;this.loop=false;this.la=0;this.lb=0;this.n=0;this.alive=true;' +
    'this.port.onmessage=(e)=>{var d=e.data;if(d.t==="buf"){this.ch=d.ch;this.len=d.ch&&d.ch[0]?d.ch[0].length:0;this.pos=0;this.sm=0;this.rate=0;}' +
    'else if(d.t==="rate"){this.rate=d.v;if(d.k)this.k=d.k;}' +
    'else if(d.t==="pos"){this.pos=d.v;}' +
    'else if(d.t==="loop"){this.loop=!!d.on;this.la=d.a||0;this.lb=d.b||0;}' +
    'else if(d.t==="stop"){this.alive=false;}};}' +
    'process(i,o){var out=o[0],n=out[0].length,ch=this.ch,len=this.len;' +
    'if(!ch||!len){for(var c=0;c<out.length;c++)out[c].fill(0);return this.alive;}' +
    'for(var s=0;s<n;s++){this.sm+=(this.rate-this.sm)*this.k;var p=this.pos;' +
    'if(this.loop&&this.lb>this.la){var span=this.lb-this.la;if(p>=this.lb)p=this.la+((p-this.la)%span);else if(p<this.la)p=this.lb-((this.la-p)%span);}' +
    'if(p>=0&&p<len-1){var i0=Math.floor(p),f=p-i0;for(var c2=0;c2<out.length;c2++){var src=ch[c2<ch.length?c2:ch.length-1];out[c2][s]=src[i0]+(src[i0+1]-src[i0])*f;}}' +
    'else{for(var c3=0;c3<out.length;c3++)out[c3][s]=0;}' +
    'p+=this.sm;if(p<0)p=0;if(p>len)p=len;this.pos=p;}' +
    'this.n+=n;if(this.n>=1024){this.n=0;this.port.postMessage({pos:this.pos,rate:this.sm});}return this.alive;}}' +
    'registerProcessor("dj-scratch",DJScratch);';

  var ctx = null, workletReady = null, master = null;
  var S = { on: !!(prefsDj()), xf: 0.5, sens: 1, pick: null, built: false, raf: 0, dirty: false };
  function mkDeck(id) {
    return { id: id, song: null, buf: null, node: null, sp: null, low: null, mid: null, high: null, vol: null, xfg: null, an: null,
      pos: 0, rate: 0, playing: false, pitch: 0, volume: 1, cue: 0, loop: false, loopA: 0, loopB: 0, angle: 0,
      eq: { low: 0, mid: 0, high: 0 }, kill: { low: false, mid: false, high: false }, cut: false, status: "",
      scratch: null, peaks: null, loading: 0, fxUntil: 0 };
  }
  var D = { A: mkDeck("A"), B: mkDeck("B") };
  var bufCache = {};

  // ---------- storage (same library as Music) ----------
  function db() {
    return new Promise(function (res, rej) {
      var r = indexedDB.open("aio-music", 1);
      r.onupgradeneeded = function () { var d = r.result; if (!d.objectStoreNames.contains("meta")) d.createObjectStore("meta", { keyPath: "id" }); if (!d.objectStoreNames.contains("data")) d.createObjectStore("data", { keyPath: "id" }); };
      r.onsuccess = function () { res(r.result); }; r.onerror = function () { rej(r.error); };
    });
  }
  function idbGet(store, key) {
    return db().then(function (d) { return new Promise(function (res, rej) { var t = d.transaction([store], "readonly"), r = key == null ? t.objectStore(store).getAll() : t.objectStore(store).get(key); r.onsuccess = function () { res(r.result); }; r.onerror = function () { rej(r.error); }; }); });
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
    } else {
      // Fallback for browsers without AudioWorklet: same varispeed reader on the main thread.
      var sp = ctx.createScriptProcessor(1024, 0, 2), st = { ch: null, len: 0, pos: 0, rate: 0, sm: 0, k: 0.2, loop: false, la: 0, lb: 0 };
      sp._st = st;
      sp.onaudioprocess = function (ev) {
        var L = ev.outputBuffer.getChannelData(0), R = ev.outputBuffer.numberOfChannels > 1 ? ev.outputBuffer.getChannelData(1) : null, n = L.length;
        if (!st.ch || !st.len) { L.fill(0); if (R) R.fill(0); return; }
        var c0 = st.ch[0], c1 = st.ch[st.ch.length > 1 ? 1 : 0];
        for (var s = 0; s < n; s++) {
          st.sm += (st.rate - st.sm) * st.k; var p = st.pos;
          if (st.loop && st.lb > st.la) { var span = st.lb - st.la; if (p >= st.lb) p = st.la + ((p - st.la) % span); else if (p < st.la) p = st.lb - ((st.la - p) % span); }
          if (p >= 0 && p < st.len - 1) { var i0 = Math.floor(p), f = p - i0; L[s] = c0[i0] + (c0[i0 + 1] - c0[i0]) * f; if (R) R[s] = c1[i0] + (c1[i0 + 1] - c1[i0]) * f; }
          else { L[s] = 0; if (R) R[s] = 0; }
          p += st.sm; if (p < 0) p = 0; if (p > st.len) p = st.len; st.pos = p;
        }
        dk.pos = st.pos; dk.rate = st.sm;
      };
      sp.connect(dk.low); dk.sp = sp;
    }
  }
  function send(dk, msg) {
    if (dk.node) { try { dk.node.port.postMessage(msg); } catch (e) {} return; }
    if (dk.sp) {
      var st = dk.sp._st;
      if (msg.t === "buf") { st.ch = msg.ch; st.len = msg.ch && msg.ch[0] ? msg.ch[0].length : 0; st.pos = 0; st.sm = 0; st.rate = 0; }
      else if (msg.t === "rate") { st.rate = msg.v; if (msg.k) st.k = msg.k; }
      else if (msg.t === "pos") st.pos = msg.v;
      else if (msg.t === "loop") { st.loop = !!msg.on; st.la = msg.a || 0; st.lb = msg.b || 0; }
    }
  }
  function setRate(dk, v, k) { send(dk, { t: "rate", v: v, k: k || 0 }); }
  function setPos(dk, samples) { samples = clamp(samples, 0, dk.buf ? dk.buf.length : 0); dk.pos = samples; send(dk, { t: "pos", v: samples }); }
  function baseRate(dk) { return dk.playing ? 1 + dk.pitch / 100 : 0; }
  function applyBase(dk, k) { if (!dk.scratch && performance.now() > dk.fxUntil) setRate(dk, baseRate(dk), k || 0.08); }
  function applyEq(dk) {
    if (!dk.low) return;
    ["low", "mid", "high"].forEach(function (b) { var v = dk.kill[b] ? -40 : dk.eq[b]; try { dk[b].gain.setTargetAtTime(v, ctx.currentTime, 0.015); } catch (e) { dk[b].gain.value = v; } });
  }
  function applyVol(dk) { if (dk.vol) { var v = dk.cut ? 0 : dk.volume; try { dk.vol.gain.setTargetAtTime(v, ctx.currentTime, 0.008); } catch (e) { dk.vol.gain.value = v; } } }
  function applyXf() {
    var x = S.xf;
    if (D.A.xfg) D.A.xfg.gain.value = Math.cos(x * Math.PI / 2);
    if (D.B.xfg) D.B.xfg.gain.value = Math.sin(x * Math.PI / 2);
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
    var n = 240, ch = buf.getChannelData(0), step = Math.floor(ch.length / n) || 1, out = new Float32Array(n), max = 0.0001;
    for (var i = 0; i < n; i++) { var m = 0, s = i * step, e = Math.min(ch.length, s + step); for (var j = s; j < e; j += 4) { var a = Math.abs(ch[j]); if (a > m) m = a; } out[i] = m; if (m > max) max = m; }
    for (var k = 0; k < n; k++) out[k] /= max;
    return out;
  }
  function loadDeck(id, song) {
    var dk = D[id]; if (!dk || !song) return Promise.resolve(false);
    var my = ++dk.loading;
    dk.status = "Loading\u2026"; dk.song = song; paintDeck(dk);
    return ensureCtx().then(function () { return workletReady; }).then(function (ok) {
      buildChain(dk);
      if (!dk.node && !dk.sp) makeEngine(dk, ok);
      return decode(song.id);
    }).then(function (buf) {
      if (my !== dk.loading) return false;
      dk.buf = buf; dk.playing = false; dk.cue = 0; dk.loop = false; dk.scratch = null;
      var chans = []; for (var c = 0; c < Math.min(2, buf.numberOfChannels); c++) chans.push(buf.getChannelData(c).slice(0));
      send(dk, { t: "buf", ch: chans }); send(dk, { t: "loop", on: false }); setRate(dk, 0, 0.5);
      dk.peaks = peaksOf(buf); dk.status = ""; dk.angle = 0;
      paintDeck(dk); drawWave(dk); return true;
    }).catch(function () {
      if (my !== dk.loading) return false;
      dk.buf = null; dk.status = "Couldn't load this song for scratching"; paintDeck(dk); return false;
    });
  }

  // ---------- transport ----------
  function playPause(dk) {
    if (!dk.buf) { toast("Load a song onto Deck " + dk.id + " first"); return; }
    ensureCtx();
    dk.playing = !dk.playing;
    if (dk.playing && dk.pos >= dk.buf.length - 2) setPos(dk, dk.cue || 0);
    applyBase(dk, 0.06); paintDeck(dk);
  }
  function cuePress(dk) {
    if (!dk.buf) return;
    if (dk.playing) { dk.playing = false; setPos(dk, dk.cue); applyBase(dk, 0.5); }
    else dk.cue = dk.pos;
    paintDeck(dk);
  }
  function toggleLoop(dk) {
    if (!dk.buf) return;
    dk.loop = !dk.loop;
    if (dk.loop) { dk.loopA = dk.pos; dk.loopB = Math.min(dk.buf.length, dk.pos + 2 * dk.buf.sampleRate); }
    send(dk, { t: "loop", on: dk.loop, a: dk.loopA, b: dk.loopB });
    paintDeck(dk);
  }
  function fx(dk, kind) {
    if (kind === "horn") { airhorn(); return; }
    if (!dk.buf) return;
    var now = performance.now();
    if (kind === "brake") {
      dk.fxUntil = now + 1400; setRate(dk, 0, 0.012);
      setTimeout(function () { dk.fxUntil = 0; if (!dk.playing) dk.playing = false; applyBase(dk, 0.05); }, 1400);
    } else if (kind === "spin") {
      dk.fxUntil = now + 700; setRate(dk, -3, 0.3);
      setTimeout(function () { dk.fxUntil = 0; applyBase(dk, 0.08); }, 700);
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

  // ---------- scratching ----------
  function platterAngle(el, x, y) { var r = el.getBoundingClientRect(); return Math.atan2(y - (r.top + r.height / 2), x - (r.left + r.width / 2)); }
  function onDown(e) {
    var el = e.target.closest && e.target.closest("[data-platter]"); if (!el) return;
    var dk = D[el.dataset.platter]; if (!dk) return;
    if (dk.scratch) return; // one hand per platter
    e.preventDefault();
    try { el.setPointerCapture(e.pointerId); } catch (x) {}
    if (ctx && ctx.state !== "running") { try { ctx.resume().catch(function () {}); } catch (x) {} }
    dk.scratch = { pid: e.pointerId, last: platterAngle(el, e.clientX, e.clientY), t: performance.now(), v: 0, moved: false };
    dk.fxUntil = 0;
    setRate(dk, 0, 0.55); // hand on the record: it stops
    el.classList.add("held");
  }
  function onMove(e) {
    var dk = deckForPointer(e.pointerId); if (!dk) return;
    var el = platterEl(dk.id); if (!el) return;
    e.preventDefault();
    var sc = dk.scratch, a = platterAngle(el, e.clientX, e.clientY), d = a - sc.last;
    while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
    sc.last = a;
    var now = performance.now(), dt = Math.max(0.004, (now - sc.t) / 1000); sc.t = now;
    if (!dk.buf) { dk.angle += d; return; }
    var secs = d / (2 * Math.PI) * SEC_PER_REV * S.sens;
    var inst = secs / dt; // playback rate
    sc.v = sc.v * 0.35 + inst * 0.65;
    sc.moved = true;
    setPos(dk, dk.pos + secs * dk.buf.sampleRate);
    setRate(dk, clamp(sc.v, -8, 8), 0.5);
    dk.angle += d;
  }
  function deckForPointer(pid) { var r = null; ["A", "B"].forEach(function (k) { if (D[k].scratch && D[k].scratch.pid === pid) r = D[k]; }); return r; }
  function onUp(e) {
    var dk = deckForPointer(e.pointerId); if (!dk) return;
    dk.scratch = null;
    var el = platterEl(dk.id); if (el) el.classList.remove("held");
    var mu = window.PlayerHubMusic; if (mu && mu._m && mu._m.djDirty) { mu._m.djDirty = false; setTimeout(rerender, 0); }
    applyBase(dk, dk.playing ? 0.05 : 0.12); // spin back up, or brake if paused
  }
  // If the hand stops moving while holding, the record stops under it.
  setInterval(function () {
    ["A", "B"].forEach(function (k) { var dk = D[k], sc = dk.scratch; if (sc && performance.now() - sc.t > 70) { sc.v *= 0.5; setRate(dk, Math.abs(sc.v) < 0.05 ? 0 : sc.v, 0.5); } });
  }, 40);

  // ---------- drawing ----------
  function root() { return document.getElementById("musicRoot"); }
  function q(sel) { var r = root(); return r ? r.querySelector(sel) : null; }
  function platterEl(id) { return q('[data-platter="' + id + '"]'); }
  function deckHTML(dk) {
    var id = dk.id;
    return '<div class="djt-deck djt-' + id.toLowerCase() + '" data-deck="' + id + '">' +
      '<div class="djt-head"><span class="djt-badge">' + id + '</span><div class="djt-title"><b id="djtTitle' + id + '">' + esc(dk.song ? dk.song.title : "No song loaded") + '</b><small id="djtArtist' + id + '">' + esc(dk.song ? (dk.song.artist || "") : "Tap Load to pick a song") + '</small></div>' +
      '<div class="djt-time"><span id="djtEl' + id + '">0:00</span><small id="djtRem' + id + '">-0:00</small></div></div>' +
      '<canvas class="djt-wave" id="djtWave' + id + '" data-wave="' + id + '" height="44" aria-label="Deck ' + id + ' waveform"></canvas>' +
      '<div class="djt-plwrap"><div class="djt-platter" data-platter="' + id + '" role="slider" aria-label="Deck ' + id + ' scratch platter" tabindex="0">' +
        '<div class="djt-ring" id="djtRing' + id + '"></div>' +
        '<div class="djt-vinyl" id="djtVinyl' + id + '"><div class="djt-label"><span>' + id + '</span></div><div class="djt-marker"></div></div>' +
        '<div class="djt-strobe"></div></div>' +
        '<div class="djt-pitch"><span class="djt-lbl">Pitch</span><input type="range" class="djt-pf" data-pitch="' + id + '" min="-16" max="16" step="0.1" value="' + (-dk.pitch) + '" orient="vertical" aria-label="Deck ' + id + ' pitch"><span class="djt-pv" id="djtPitch' + id + '">' + pitchText(dk) + '</span><button type="button" class="djt-mini" data-dj="pitch0" data-d="' + id + '">0%</button></div></div>' +
      '<div class="djt-status" id="djtStatus' + id + '">' + esc(dk.status) + '</div>' +
      '<div class="djt-btns">' +
        '<button type="button" class="djt-btn play' + (dk.playing ? " on" : "") + '" id="djtPlay' + id + '" data-dj="play" data-d="' + id + '">' + (dk.playing ? "&#10074;&#10074; Pause" : "&#9654; Play") + '</button>' +
        '<button type="button" class="djt-btn cue" data-dj="cue" data-d="' + id + '">CUE</button>' +
        '<button type="button" class="djt-btn' + (dk.loop ? " on" : "") + '" id="djtLoop' + id + '" data-dj="loop" data-d="' + id + '">Loop</button>' +
        '<button type="button" class="djt-btn load" data-dj="pick" data-d="' + id + '">Load</button>' +
        '<label class="djt-btn up">&#11015; Add<input type="file" data-up="' + id + '" accept="audio/*,.mp3,.m4a,.aac,.wav,.flac,.ogg,.opus,.aif,.aiff" hidden></label>' +
      '</div>' +
      '<div class="djt-fx">' +
        '<button type="button" class="djt-mini" data-dj="brake" data-d="' + id + '">Brake</button>' +
        '<button type="button" class="djt-mini" data-dj="spin" data-d="' + id + '">Spinback</button>' +
        '<button type="button" class="djt-mini' + (dk.cut ? " on" : "") + '" id="djtCut' + id + '" data-dj="cut" data-d="' + id + '">Cut</button>' +
      '</div></div>';
  }
  function pitchText(dk) { return (dk.pitch > 0 ? "+" : "") + dk.pitch.toFixed(1) + "%"; }
  function eqHTML(id) {
    return '<div class="djt-eq">' + ["high", "mid", "low"].map(function (b) {
      return '<div class="djt-knobrow"><span>' + b[0].toUpperCase() + b.slice(1) + '</span><input type="range" class="djt-knob" data-eq="' + b + '" data-d="' + id + '" min="-26" max="6" step="1" value="' + D[id].eq[b] + '" aria-label="Deck ' + id + " " + b + '"><button type="button" class="djt-kill' + (D[id].kill[b] ? " on" : "") + '" data-dj="kill" data-b="' + b + '" data-d="' + id + '">Kill</button></div>';
    }).join("") + '<button type="button" class="djt-mini" data-dj="eqreset" data-d="' + id + '">Reset</button></div>';
  }
  function mixerHTML() {
    return '<div class="djt-mixer"><div class="djt-mlabel">MIXER</div>' +
      '<div class="djt-eqs">' + eqHTML("A") + eqHTML("B") + '</div>' +
      '<div class="djt-chans"><div class="djt-chan"><span>A</span><div class="djt-frow"><input type="range" class="djt-vf" data-vol="A" min="0" max="1" step="0.01" value="' + D.A.volume + '" orient="vertical" aria-label="Deck A volume"><div class="djt-vu"><i id="djtVuA"></i></div></div></div>' +
      '<div class="djt-chan"><span>B</span><div class="djt-frow"><input type="range" class="djt-vf" data-vol="B" min="0" max="1" step="0.01" value="' + D.B.volume + '" orient="vertical" aria-label="Deck B volume"><div class="djt-vu"><i id="djtVuB"></i></div></div></div></div>' +
      '<div class="djt-xfrow"><span>A</span><input type="range" class="djt-xf" id="djtXf" min="0" max="100" step="1" value="' + Math.round(S.xf * 100) + '" aria-label="Crossfader"><span>B</span></div>' +
      '<div class="djt-mfoot"><button type="button" class="djt-mini horn" data-dj="horn">&#128227; Airhorn</button>' +
      '<label class="djt-sens">Scratch feel <input type="range" id="djtSens" min="0.5" max="2" step="0.1" value="' + S.sens + '" aria-label="Scratch sensitivity"></label></div></div>';
  }
  function pickerHTML() {
    if (!S.pick) return "";
    var songs = (window.PlayerHubMusic && window.PlayerHubMusic._m && window.PlayerHubMusic._m.songs) || [];
    return '<div class="mu-scrim" data-dj="closepick"></div><div class="mu-sheet djt-sheet" role="dialog" aria-label="Load a song on Deck ' + S.pick + '"><b class="mu-sh-title">Load on Deck ' + S.pick + '</b>' +
      (songs.length ? '<div class="mu-list djt-picklist" tabindex="0" aria-label="Songs">' + songs.map(function (s) { return '<div class="mu-row"><button type="button" class="mu-main" data-dj="load" data-k="' + esc(s.id) + '"><span class="mu-art">&#9835;</span><span class="mu-txt"><b>' + esc(s.title) + '</b><small>' + esc(s.artist || "") + '</small></span></button></div>'; }).join("") + '</div>'
        : '<div class="mu-used">No songs yet. Import songs in Music, or tap Add on the deck.</div>') +
      '<button type="button" class="mu-sh-btn" data-dj="closepick">Cancel</button></div>';
  }
  function html() {
    if (!S.on) return "";
    return '<section class="djt" id="djTable" aria-label="DJ table"><div class="djt-top"><b>&#127911; DJ Table</b><span>Hold a record to stop it, spin it to scratch</span></div>' +
      '<div class="djt-grid">' + deckHTML(D.A) + mixerHTML() + deckHTML(D.B) + '</div>' +
      '<div class="djt-blend"><div class="djt-blendh">Song blend <small>your DJ crossfade for the music player</small></div>' + (window.PlayerHubMusic && window.PlayerHubMusic._djPanel ? window.PlayerHubMusic._djPanel() : "") + '</div>' +
      pickerHTML() + '</section>';
  }
  function paintDeck(dk) {
    var id = dk.id, t = document.getElementById("djtTitle" + id); if (!t) return;
    t.textContent = dk.song ? dk.song.title : "No song loaded";
    var a = document.getElementById("djtArtist" + id); if (a) a.textContent = dk.song ? (dk.song.artist || "") : "Tap Load to pick a song";
    var st = document.getElementById("djtStatus" + id); if (st) st.textContent = dk.status || "";
    var p = document.getElementById("djtPlay" + id); if (p) { p.innerHTML = dk.playing ? "&#10074;&#10074; Pause" : "&#9654; Play"; p.classList.toggle("on", dk.playing); }
    var l = document.getElementById("djtLoop" + id); if (l) l.classList.toggle("on", dk.loop);
    var c = document.getElementById("djtCut" + id); if (c) c.classList.toggle("on", dk.cut);
    var pv = document.getElementById("djtPitch" + id); if (pv) pv.textContent = pitchText(dk);
  }
  function drawWave(dk) {
    var cv = document.getElementById("djtWave" + dk.id); if (!cv) return;
    var w = cv.clientWidth || 300; if (cv.width !== w) cv.width = w;
    var h = cv.height, g = cv.getContext("2d"); g.clearRect(0, 0, w, h);
    var pk = dk.peaks, prog = dk.buf ? dk.pos / dk.buf.length : 0;
    if (!pk) { g.fillStyle = "rgba(255,255,255,.08)"; g.fillRect(0, h / 2 - 1, w, 2); return; }
    var n = pk.length, bw = w / n;
    for (var i = 0; i < n; i++) { var bh = Math.max(2, pk[i] * (h - 6)); g.fillStyle = i / n <= prog ? (dk.id === "A" ? "#22D3EE" : "#FB7185") : "rgba(255,255,255,.22)"; g.fillRect(i * bw, (h - bh) / 2, Math.max(1, bw - 1), bh); }
    if (dk.loop) { g.fillStyle = "rgba(250,204,21,.25)"; g.fillRect(dk.loopA / dk.buf.length * w, 0, (dk.loopB - dk.loopA) / dk.buf.length * w, h); }
    g.fillStyle = "#FACC15"; g.fillRect(dk.cue / (dk.buf ? dk.buf.length : 1) * w - 1, 0, 2, h);
    g.fillStyle = "#fff"; g.fillRect(prog * w - 1, 0, 2, h);
  }
  var lastT = 0, vuBuf = null;
  function frame(ts) {
    S.raf = 0; if (!S.on || !document.getElementById("djTable")) return;
    var dt = lastT ? Math.min(0.1, (ts - lastT) / 1000) : 0; lastT = ts;
    ["A", "B"].forEach(function (k) {
      var dk = D[k];
      if (dk.buf && dk.playing && !dk.scratch && dk.pos >= dk.buf.length - 1 && dk.rate >= 0) { dk.playing = false; setRate(dk, 0, 0.5); paintDeck(dk); }
      if (!dk.scratch) dk.angle += (dk.rate || 0) * dt / SEC_PER_REV * 2 * Math.PI;
      var v = document.getElementById("djtVinyl" + k); if (v) v.style.transform = "rotate(" + (dk.angle * 180 / Math.PI).toFixed(2) + "deg)";
      var ring = document.getElementById("djtRing" + k); if (ring) ring.style.setProperty("--p", (dk.buf ? dk.pos / dk.buf.length * 360 : 0).toFixed(1) + "deg");
      if (dk.buf) {
        var sr = dk.buf.sampleRate, c = dk.pos / sr, d = dk.buf.duration;
        var e = document.getElementById("djtEl" + k), r = document.getElementById("djtRem" + k);
        if (e) e.textContent = fmt(c); if (r) r.textContent = "-" + fmt(d - c);
      }
      drawWave(dk);
      var vu = document.getElementById("djtVu" + k);
      if (vu && dk.an) { if (!vuBuf) vuBuf = new Uint8Array(dk.an.fftSize); dk.an.getByteTimeDomainData(vuBuf); var m = 0; for (var i = 0; i < vuBuf.length; i++) { var x = Math.abs(vuBuf[i] - 128) / 128; if (x > m) m = x; } vu.style.height = Math.min(100, m * 130) + "%"; }
    });
    S.raf = requestAnimationFrame(frame);
  }
  function startFrames() { if (!S.raf && S.on) { lastT = 0; S.raf = requestAnimationFrame(frame); } }

  // ---------- events ----------
  function onClick(e) {
    var b = e.target.closest("[data-dj]"); if (!b) return;
    var u = b.dataset.dj, dk = b.dataset.d ? D[b.dataset.d] : null;
    if (u === "play") playPause(dk);
    else if (u === "cue") cuePress(dk);
    else if (u === "loop") toggleLoop(dk);
    else if (u === "pick") { S.pick = dk.id; rerender(); }
    else if (u === "closepick") { S.pick = null; rerender(); }
    else if (u === "load") {
      var songs = window.PlayerHubMusic._m.songs, s = songs.filter(function (x) { return x.id === b.dataset.k; })[0], id = S.pick;
      S.pick = null; rerender(); if (s && id) loadDeck(id, s);
    }
    else if (u === "pitch0") { dk.pitch = 0; var pf = q('[data-pitch="' + dk.id + '"]'); if (pf) pf.value = 0; applyBase(dk, 0.1); paintDeck(dk); }
    else if (u === "kill") { dk.kill[b.dataset.b] = !dk.kill[b.dataset.b]; b.classList.toggle("on", dk.kill[b.dataset.b]); applyEq(dk); }
    else if (u === "eqreset") { dk.eq = { low: 0, mid: 0, high: 0 }; dk.kill = { low: false, mid: false, high: false }; applyEq(dk); rerender(); }
    else if (u === "brake" || u === "spin" || u === "cut" || u === "horn") fx(dk || D.A, u);
  }
  function onInput(e) {
    var t = e.target;
    if (t.id === "djtXf") { S.xf = clamp(+t.value / 100, 0, 1); applyXf(); }
    else if (t.dataset && t.dataset.vol) { var dk = D[t.dataset.vol]; dk.volume = clamp(+t.value, 0, 1); applyVol(dk); }
    else if (t.dataset && t.dataset.pitch) { var d2 = D[t.dataset.pitch]; d2.pitch = clamp(-(+t.value), -16, 16); applyBase(d2, 0.2); paintDeck(d2); } // slider up = faster, like a real pitch fader
    else if (t.dataset && t.dataset.eq) { var d3 = D[t.dataset.d]; d3.eq[t.dataset.eq] = clamp(+t.value, -26, 6); applyEq(d3); }
    else if (t.id === "djtSens") S.sens = clamp(+t.value, 0.5, 2);
  }
  function onChange(e) {
    var t = e.target;
    if (t.dataset && t.dataset.up && t.files && t.files.length) {
      var id = t.dataset.up, f = t.files[0], key = String(f.name).trim().toLowerCase() + "|" + f.size;
      t.value = "";
      var mu = window.PlayerHubMusic;
      Promise.resolve(mu._import([f])).then(function () {
        var s = mu._m.songs.filter(function (x) { return x.id === key; })[0];
        if (s) loadDeck(id, s); else toast("Couldn't add that song");
      });
    }
  }
  function onWave(e) {
    var cv = e.target.closest && e.target.closest("[data-wave]"); if (!cv) return;
    var dk = D[cv.dataset.wave]; if (!dk.buf) return;
    var r = cv.getBoundingClientRect(); setPos(dk, (e.clientX - r.left) / r.width * dk.buf.length);
  }
  function rerender() { if (window.PlayerHubMusic && window.PlayerHubMusic._render) window.PlayerHubMusic._render(); }
  function bind() {
    var r = root(); if (!r || r._djtBound) return; r._djtBound = true;
    r.addEventListener("click", onClick);
    r.addEventListener("input", onInput);
    r.addEventListener("change", onChange);
    r.addEventListener("pointerdown", onDown);
    r.addEventListener("pointerdown", onWave);
    window.addEventListener("pointermove", onMove, { passive: false });
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  }
  function stopAll() {
    ["A", "B"].forEach(function (k) { var dk = D[k]; dk.playing = false; dk.scratch = null; setRate(dk, 0, 0.5); });
  }

  window.PlayerHubDJ = {
    html: html,
    setOn: function (on) { S.on = !!on; if (!on) { stopAll(); S.pick = null; } },
    mounted: function () { bind(); if (S.on) { ["A", "B"].forEach(function (k) { paintDeck(D[k]); }); startFrames(); } },
    busyPointer: function () { return !!(D.A.scratch || D.B.scratch); },
    picking: function () { return !!S.pick; },
    escape: function () { if (S.pick) { S.pick = null; rerender(); return true; } return false; },
    _d: D, _s: S, _load: loadDeck, _ctx: function () { return ctx; }
  };
})();
