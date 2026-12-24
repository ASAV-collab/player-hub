// All in One: soft click sound on anything you click or tap, and a hover ping for apps.
// The App Sounds switch in Settings turns it on or off (saved on this device only).
(function () {
  "use strict";
  var KEY = "player_hub_ui_sound", ctx = null, lastClick = 0, lastHover = 0;
  function on() { try { return localStorage.getItem(KEY) !== "off"; } catch (e) { return true; } }
  function set(v) { try { localStorage.setItem(KEY, v ? "on" : "off"); } catch (e) {} }
  function audio() {
    if (ctx) { if (ctx.state === "suspended") ctx.resume().catch(function () {}); return ctx; }
    var AC = window.AudioContext || window.webkitAudioContext; if (!AC) return null;
    try { ctx = new AC(); } catch (e) { ctx = null; }
    return ctx;
  }
  function tone(type, f0, f1, dur, vol) {
    var c = ctx; if (!c || c.state !== "running") return;
    var t = c.currentTime, o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(c.destination); o.start(t); o.stop(t + dur + 0.02);
  }
  function click() {
    if (!on() || !audio()) return;
    var now = Date.now(); if (now - lastClick < 45) return; lastClick = now; // a label and its box count as one click
    tone("triangle", 620, 240, 0.09, 0.11); tone("sine", 1500, 900, 0.05, 0.04);
  }
  function hover() {
    if (!on() || !ctx) return;
    var now = Date.now(); if (now - lastHover < 70) return; lastHover = now;
    tone("sine", 1250, 1650, 0.07, 0.035); tone("sine", 2500, 3300, 0.05, 0.012);
  }
  // browsers only allow sound after the first tap, click or key press on the page
  ["pointerdown", "keydown"].forEach(function (ev) { document.addEventListener(ev, function () { if (on()) audio(); }, { capture: true, passive: true }); });
  var CLICKABLE = "button, a[href], [role=button], input[type=checkbox], input[type=radio], select, summary, label, .app";
  document.addEventListener("click", function (e) {
    var el = e.target && e.target.closest ? e.target.closest(CLICKABLE) : null;
    if (!el || el.disabled || el.getAttribute("aria-disabled") === "true") return;
    if (el.tagName === "LABEL" && !el.querySelector("input[type=checkbox], input[type=radio]")) return; // plain text labels
    if (window.PlayerHubUiSound.mute && window.PlayerHubUiSound.mute()) return;
    click();
  }, true);
  window.PlayerHubUiSound = { on: on, set: set, click: click, hover: hover, unlock: audio, mute: null };
})();
