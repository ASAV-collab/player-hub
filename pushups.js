(function () {
  "use strict";
  // Pushup clock: counts "Down 1, Down 2 ... " out loud at a steady pace.
  var $ = function (id) { return document.getElementById(id); };
  var KEY = "player_hub_pushups";
  var cfg = { reps: 25, pace: 2.5 };
  try { var c = JSON.parse(localStorage.getItem(KEY) || "{}"); if (c.reps) cfg.reps = c.reps; if (c.pace) cfg.pace = c.pace; } catch (e) {}
  var P = { count: 0, running: false, timer: null, done: false };
  var audioCtx = null;

  function saveCfg() { try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch (e) {} }
  function soundOn() { var H = window.PlayerHub; return !H || H.getState().sound !== false; }
  function canSpeak() { return "speechSynthesis" in window && typeof window.SpeechSynthesisUtterance === "function"; }
  function say(text) {
    if (!soundOn()) return;
    if (canSpeak()) {
      try {
        window.speechSynthesis.cancel();
        var u = new SpeechSynthesisUtterance(text);
        u.rate = 1.15; u.pitch = 1; u.lang = "en-US";
        window.speechSynthesis.speak(u);
        return;
      } catch (e) {}
    }
    beep(text.indexOf("Done") === 0 ? 3 : 1);
  }
  function unlock() {
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (AC && !audioCtx) audioCtx = new AC();
      if (audioCtx && audioCtx.state === "suspended") audioCtx.resume();
      // iPhone only allows speech after a tap: speak something short right away
      if (canSpeak() && soundOn()) { var u = new SpeechSynthesisUtterance(P.count ? "Go" : "Get ready"); u.lang = "en-US"; window.speechSynthesis.cancel(); window.speechSynthesis.speak(u); }
    } catch (e) {}
  }
  function beep(n) {
    if (!audioCtx) return;
    try {
      for (var i = 0; i < n; i++) {
        var o = audioCtx.createOscillator(), g = audioCtx.createGain(), t0 = audioCtx.currentTime + i * 0.22;
        o.type = "sine"; o.frequency.value = 1046;
        g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.3, t0 + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.15);
        o.connect(g); g.connect(audioCtx.destination); o.start(t0); o.stop(t0 + 0.18);
      }
    } catch (e) {}
  }
  function render() {
    $("pushCount").textContent = String(P.count);
    $("pushCount").classList.toggle("done", P.done);
    $("pushLabel").textContent = P.done ? "Done! " + cfg.reps + " pushups \u2705" : P.running ? "Down " + P.count + " of " + cfg.reps : P.count ? "Paused at " + P.count + " of " + cfg.reps : "Tap Start and get in position";
    $("pushReps").textContent = String(cfg.reps);
    $("pushPace").textContent = cfg.pace.toFixed(1) + "s";
    $("pushToggle").textContent = P.running ? "Pause" : P.done ? "Again" : P.count ? "Resume" : "Start";
    $("pushPeek").textContent = P.count + "/" + cfg.reps;
    $("pushPeek").classList.toggle("live", P.running);
  }
  function step() {
    if (!P.running) return;
    P.count++;
    if (P.count >= cfg.reps) {
      P.count = cfg.reps; P.running = false; P.done = true;
      say("Down " + P.count + ". Done! " + cfg.reps + " pushups.");
      try { if (navigator.vibrate) navigator.vibrate([200, 100, 200]); } catch (e) {}
      render(); return;
    }
    say("Down " + P.count);
    render();
    P.timer = setTimeout(step, cfg.pace * 1000);
  }
  function start() {
    if (P.done) reset();
    unlock();
    P.running = true; render();
    P.timer = setTimeout(step, Math.max(1500, cfg.pace * 1000));
  }
  function pause() { P.running = false; clearTimeout(P.timer); P.timer = null; render(); }
  function reset() { pause(); P.count = 0; P.done = false; try { if (canSpeak()) window.speechSynthesis.cancel(); } catch (e) {} render(); }

  function init() {
    if (!$("pushPanel")) return;
    $("pushDrop").addEventListener("click", function () {
      var open = $("pushBody").hidden;
      $("pushBody").hidden = !open; $("pushDrop").setAttribute("aria-expanded", String(open));
    });
    $("pushToggle").addEventListener("click", function () { if (P.running) pause(); else start(); });
    $("pushReset").addEventListener("click", reset);
    $("pushBody").addEventListener("click", function (e) {
      var b = e.target.closest("[data-p]"); if (!b) return;
      var a = b.dataset.p;
      if (a === "reps-") cfg.reps = Math.max(1, cfg.reps - (cfg.reps > 10 ? 5 : 1));
      if (a === "reps+") cfg.reps = Math.min(200, cfg.reps + (cfg.reps >= 10 ? 5 : 1));
      if (a === "pace-") cfg.pace = Math.max(1, Math.round((cfg.pace - 0.5) * 10) / 10);
      if (a === "pace+") cfg.pace = Math.min(6, Math.round((cfg.pace + 0.5) * 10) / 10);
      if (P.count > cfg.reps) P.count = cfg.reps;
      saveCfg(); render();
    });
    document.addEventListener("visibilitychange", function () { if (document.hidden && P.running) pause(); });
    render();
  }
  window.PlayerHubPushups = { _p: P, _cfg: cfg, start: start, pause: pause, reset: reset };
  if ($("pushPanel")) init(); else document.addEventListener("DOMContentLoaded", init);
})();
