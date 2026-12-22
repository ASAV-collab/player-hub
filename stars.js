// Moving star background for the space themes (Space, Nebula, Eclipse).
// It watches the page's data-theme and turns itself on or off; other themes get no canvas work at all.
(function () {
  "use strict";
  var MODES = {
    space:   { density: 1,    colors: ["#FFFFFF", "#FFFFFF", "#CFE3FF", "#BFD7FF", "#FFE9C4"], shoot: true,  drift: 1 },
    nebula:  { density: 1.1,  colors: ["#FFFFFF", "#F5D0FE", "#E9D5FF", "#C4B5FD", "#A5F3FC"], shoot: true,  drift: 0.8 },
    eclipse: { density: 0.55, colors: ["#FFFFFF", "#F4F4F5", "#FDE68A"],                       shoot: false, drift: 0.5 }
  };
  var root = document.documentElement;
  var reduce = window.matchMedia ? window.matchMedia("(prefers-reduced-motion: reduce)") : { matches: false };
  var cv = null, cx = null, stars = [], mode = null, cfg = null, raf = 0, last = 0, W = 0, H = 0, dpr = 1;
  var shot = null, nextShot = 0, t0 = 0;

  function rnd(a, b) { return a + Math.random() * (b - a); }
  function ensureCanvas() {
    if (cv) return;
    cv = document.createElement("canvas");
    cv.id = "starsBg";
    cv.setAttribute("aria-hidden", "true");
    document.body.insertBefore(cv, document.body.firstChild);
    cx = cv.getContext("2d");
  }
  function build() {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    W = window.innerWidth; H = window.innerHeight;
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    cx.setTransform(dpr, 0, 0, dpr, 0, 0);
    var n = Math.round(Math.min(420, Math.max(90, (W * H) / 5200)) * cfg.density);
    stars = [];
    for (var i = 0; i < n; i++) {
      var big = Math.random() < 0.06;
      stars.push({
        x: Math.random() * W, y: Math.random() * H,
        r: big ? rnd(1.3, 2.1) : Math.pow(Math.random(), 2.2) * 1.15 + 0.35,
        a: big ? rnd(0.8, 1) : rnd(0.35, 0.95),
        tw: Math.random() * Math.PI * 2, sp: rnd(0.6, 2.2),
        z: rnd(0.15, 1), c: cfg.colors[(Math.random() * cfg.colors.length) | 0], big: big
      });
    }
  }
  function drawStar(s, t) {
    var tw = reduce.matches ? 1 : 0.62 + 0.38 * Math.sin(t * 0.0012 * s.sp + s.tw);
    var y = reduce.matches ? s.y : (s.y - t * 0.0035 * s.z * cfg.drift) % H;
    if (y < 0) y += H;
    cx.globalAlpha = s.a * tw;
    cx.fillStyle = s.c;
    if (s.r < 0.9) { cx.fillRect(s.x, y, s.r * 1.6, s.r * 1.6); return; }
    cx.beginPath(); cx.arc(s.x, y, s.r, 0, 6.2832); cx.fill();
    if (s.big) {
      // soft glow and a small four-point sparkle on the brightest stars
      var g = cx.createRadialGradient(s.x, y, 0, s.x, y, s.r * 5);
      g.addColorStop(0, "rgba(255,255,255,.35)"); g.addColorStop(1, "rgba(255,255,255,0)");
      cx.fillStyle = g; cx.beginPath(); cx.arc(s.x, y, s.r * 5, 0, 6.2832); cx.fill();
      cx.globalAlpha = s.a * tw * 0.55; cx.fillStyle = s.c;
      cx.fillRect(s.x - s.r * 4, y - 0.4, s.r * 8, 0.8);
      cx.fillRect(s.x - 0.4, y - s.r * 4, 0.8, s.r * 8);
    }
  }
  function drawShot(t) {
    if (!cfg.shoot || reduce.matches) return;
    if (!shot) {
      if (t < nextShot) return;
      var fromLeft = Math.random() < 0.5;
      shot = { x: fromLeft ? rnd(-40, W * 0.4) : rnd(W * 0.6, W + 40), y: rnd(-20, H * 0.35), vx: (fromLeft ? 1 : -1) * rnd(0.9, 1.4), vy: rnd(0.35, 0.6), born: t, life: rnd(900, 1400) };
    }
    var k = (t - shot.born) / shot.life;
    if (k >= 1) { shot = null; nextShot = t + rnd(5000, 13000); return; }
    var hx = shot.x + shot.vx * (t - shot.born), hy = shot.y + shot.vy * (t - shot.born);
    var len = 120, tx = hx - shot.vx * len, ty = hy - shot.vy * len;
    var fade = k < 0.2 ? k / 0.2 : 1 - (k - 0.2) / 0.8;
    var g = cx.createLinearGradient(hx, hy, tx, ty);
    g.addColorStop(0, "rgba(255,255,255," + (0.95 * fade) + ")");
    g.addColorStop(1, "rgba(160,200,255,0)");
    cx.globalAlpha = 1; cx.strokeStyle = g; cx.lineWidth = 1.6; cx.lineCap = "round";
    cx.beginPath(); cx.moveTo(hx, hy); cx.lineTo(tx, ty); cx.stroke();
  }
  function draw(t) {
    cx.clearRect(0, 0, W, H);
    for (var i = 0; i < stars.length; i++) drawStar(stars[i], t);
    drawShot(t);
    cx.globalAlpha = 1;
  }
  function frame(now) {
    raf = 0;
    if (!mode || document.hidden) return;
    raf = requestAnimationFrame(frame);
    if (now - last < 33) return; // about 30 frames a second is plenty for stars
    last = now;
    draw(now - t0);
  }
  function start() {
    if (raf || !mode) return;
    if (reduce.matches) { draw(0); return; }
    raf = requestAnimationFrame(frame);
  }
  function stop() { if (raf) cancelAnimationFrame(raf); raf = 0; }
  function setMode() {
    var m = MODES[root.getAttribute("data-theme")] || null;
    if (m === cfg) return;
    stop();
    cfg = m; mode = m ? root.getAttribute("data-theme") : null;
    if (!m) { if (cv) cv.hidden = true; return; }
    ensureCanvas(); cv.hidden = false;
    t0 = performance.now(); nextShot = 2500; shot = null;
    build(); draw(0); start();
  }
  var rt;
  window.addEventListener("resize", function () { if (!cfg) return; clearTimeout(rt); rt = setTimeout(function () { build(); draw(performance.now() - t0); }, 150); });
  document.addEventListener("visibilitychange", function () { if (document.hidden) stop(); else start(); });
  if (window.MutationObserver) new MutationObserver(setMode).observe(root, { attributes: true, attributeFilter: ["data-theme"] });
  if (document.body) setMode(); else document.addEventListener("DOMContentLoaded", setMode);
})();
