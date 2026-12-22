(function () {
  "use strict";
  // Weather app, iPhone style: swipe between your saved cities (and your current location), list to add or remove.
  // Free, keyless data from Open-Meteo. Saved cities live in your own account; your current location stays on this device.
  var $ = function (id) { return document.getElementById(id); };
  var KEY = "player_hub_weather";
  var W = { gps: null, unit: "F", cache: {}, page: 0, mode: "pages", editing: false, results: [], error: "", loading: {}, askedOnce: false };
  try {
    var sv = JSON.parse(localStorage.getItem(KEY) || "{}");
    if (sv.unit) W.unit = sv.unit;
    if (sv.gps) W.gps = sv.gps;
    if (sv.cache) W.cache = sv.cache;
    if (sv.loc && !sv.migrated) W.migrateLoc = sv.loc; // from the first version: one saved location
  } catch (e) {}
  function H() { return window.PlayerHub; }
  function save() {
    var c = {}; Object.keys(W.cache).slice(-12).forEach(function (k) { c[k] = W.cache[k]; });
    try { localStorage.setItem(KEY, JSON.stringify({ unit: W.unit, gps: W.gps, cache: c, migrated: true })); } catch (e) {}
  }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (ch) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]; }); }

  var CODES = {
    0: ["Clear", "\u2600\uFE0F", "\uD83C\uDF19"], 1: ["Mostly clear", "\uD83C\uDF24\uFE0F", "\uD83C\uDF19"], 2: ["Partly cloudy", "\u26C5", "\u2601\uFE0F"], 3: ["Cloudy", "\u2601\uFE0F", "\u2601\uFE0F"],
    45: ["Fog", "\uD83C\uDF2B\uFE0F"], 48: ["Fog", "\uD83C\uDF2B\uFE0F"],
    51: ["Light drizzle", "\uD83C\uDF26\uFE0F"], 53: ["Drizzle", "\uD83C\uDF26\uFE0F"], 55: ["Heavy drizzle", "\uD83C\uDF27\uFE0F"], 56: ["Freezing drizzle", "\uD83C\uDF27\uFE0F"], 57: ["Freezing drizzle", "\uD83C\uDF27\uFE0F"],
    61: ["Light rain", "\uD83C\uDF26\uFE0F"], 63: ["Rain", "\uD83C\uDF27\uFE0F"], 65: ["Heavy rain", "\uD83C\uDF27\uFE0F"], 66: ["Freezing rain", "\uD83C\uDF27\uFE0F"], 67: ["Freezing rain", "\uD83C\uDF27\uFE0F"],
    71: ["Light snow", "\uD83C\uDF28\uFE0F"], 73: ["Snow", "\uD83C\uDF28\uFE0F"], 75: ["Heavy snow", "\u2744\uFE0F"], 77: ["Snow grains", "\uD83C\uDF28\uFE0F"],
    80: ["Showers", "\uD83C\uDF26\uFE0F"], 81: ["Showers", "\uD83C\uDF27\uFE0F"], 82: ["Heavy showers", "\uD83C\uDF27\uFE0F"], 85: ["Snow showers", "\uD83C\uDF28\uFE0F"], 86: ["Snow showers", "\uD83C\uDF28\uFE0F"],
    95: ["Thunderstorm", "\u26C8\uFE0F"], 96: ["Thunderstorm", "\u26C8\uFE0F"], 99: ["Thunderstorm", "\u26C8\uFE0F"]
  };
  function cond(code, isDay) { var c = CODES[code] || ["\u2014", "\uD83C\uDF21\uFE0F"]; return { text: c[0], icon: isDay === 0 && c[2] ? c[2] : c[1] }; }
  function temp(f) { if (typeof f !== "number") return "\u2014"; return Math.round(W.unit === "C" ? (f - 32) * 5 / 9 : f) + "\u00B0"; }
  function hourLabel(iso) { var h = +iso.slice(11, 13); return h === 0 ? "12AM" : h < 12 ? h + "AM" : h === 12 ? "12PM" : (h - 12) + "PM"; }
  var DAYN = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  function dayLabel(iso, i) { if (i === 0) return "Today"; var p = iso.split("-"); return DAYN[new Date(+p[0], +p[1] - 1, +p[2]).getDay()]; }
  function lkey(p) { return Number(p.lat).toFixed(2) + "," + Number(p.lon).toFixed(2); }

  // pages: current location first (if allowed), then saved cities
  function pages() {
    var out = [];
    if (W.gps) out.push({ id: "gps", name: "My Location", lat: W.gps.lat, lon: W.gps.lon, gps: true });
    (H() ? H().places() : []).forEach(function (p) { out.push(p); });
    return out;
  }
  function clampPage() { var n = pages().length; if (W.page >= n) W.page = Math.max(0, n - 1); if (W.page < 0) W.page = 0; }

  // ---------- data ----------
  function fetchFor(p, force) {
    var k = lkey(p), c = W.cache[k];
    if (W.loading[k]) return;
    if (!force && c && Date.now() - c.at < 30 * 60 * 1000) return;
    W.loading[k] = true;
    var url = "https://api.open-meteo.com/v1/forecast?latitude=" + Number(p.lat).toFixed(3) + "&longitude=" + Number(p.lon).toFixed(3) +
      "&current=temperature_2m,apparent_temperature,weather_code,is_day&hourly=temperature_2m,weather_code,precipitation_probability,is_day" +
      "&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&temperature_unit=fahrenheit&timezone=auto&forecast_days=7";
    fetch(url).then(function (r) { if (!r.ok) throw new Error("http " + r.status); return r.json(); }).then(function (d) {
      W.loading[k] = false; W.cache[k] = { data: d, at: Date.now() }; W.error = ""; save(); render();
      if (H() && H().refreshHome) H().refreshHome();
    }).catch(function () { W.loading[k] = false; W.error = "Couldn't load the weather. Check your internet and try again."; render(); });
  }
  function fetchVisible(force) {
    var ps = pages(); if (!ps.length) return;
    if (W.mode === "list") ps.forEach(function (p) { fetchFor(p, force); });
    else { clampPage(); fetchFor(ps[W.page], force); }
  }
  function useMyLocation() {
    if (!navigator.geolocation) { W.error = "This device can't share its location. Search for a city instead."; W.mode = "list"; render(); return; }
    W.error = ""; render();
    navigator.geolocation.getCurrentPosition(function (pos) {
      W.gps = { lat: pos.coords.latitude, lon: pos.coords.longitude };
      save(); W.page = 0; W.mode = "pages"; render(); fetchVisible(true);
    }, function () {
      W.error = "Location is off for All in One. Search for your city below to add it.";
      W.mode = "list"; render();
      var c = $("wxCity"); if (c) c.focus();
    }, { enableHighAccuracy: false, timeout: 15000, maximumAge: 30 * 60 * 1000 });
  }
  function searchCity(q) {
    q = String(q || "").trim(); if (!q) return;
    fetch("https://geocoding-api.open-meteo.com/v1/search?count=6&language=en&format=json&name=" + encodeURIComponent(q))
      .then(function (r) { return r.json(); })
      .then(function (d) { W.results = (d && d.results) || []; W.error = W.results.length ? "" : "No city found with that name."; render(); })
      .catch(function () { W.error = "Couldn't search right now. Check your internet."; render(); });
  }
  function addResult(i) {
    var c = W.results[i]; if (!c || !H()) return;
    var name = c.name + (c.admin1 ? ", " + c.admin1 : c.country ? ", " + c.country : "");
    var added = H().addPlace({ name: name, lat: c.latitude, lon: c.longitude });
    W.results = [];
    var ps = pages();
    for (var j = 0; j < ps.length; j++) if (!ps[j].gps && lkey(ps[j]) === lkey({ lat: c.latitude, lon: c.longitude })) W.page = j;
    W.mode = "pages"; render(); fetchVisible(false);
    if (H().toast) H().toast(added ? c.name + " added" : c.name + " is already in your list");
  }

  // ---------- views ----------
  function pageHTML(p) {
    var c = W.cache[lkey(p)], d = c && c.data;
    var head = '<div class="wx-loc">' + esc(p.gps ? "My Location" : p.name) + (p.gps ? ' <span class="wx-gps">&#10148;</span>' : "") + "</div>";
    if (!d || !d.current) return '<section class="wx-hero">' + head + '<div class="wx-temp">\u2014</div><div class="wx-cond">' + (W.error ? "Couldn't load" : "Loading\u2026") + "</div></section>";
    var cc = cond(d.current.weather_code, d.current.is_day), dl = d.daily || {};
    var h = '<section class="wx-hero">' + head + '<div class="wx-temp">' + temp(d.current.temperature_2m) + '</div><div class="wx-cond">' + cc.icon + " " + esc(cc.text) + "</div>" +
      '<div class="wx-hl">H:' + temp((dl.temperature_2m_max || [])[0]) + "  L:" + temp((dl.temperature_2m_min || [])[0]) + "  &middot;  Feels like " + temp(d.current.apparent_temperature) + "</div></section>";
    var hr = d.hourly || {}, times = hr.time || [], nowIso = (d.current.time || "").slice(0, 13), start = 0;
    for (var i = 0; i < times.length; i++) { if (times[i].slice(0, 13) >= nowIso) { start = i; break; } }
    var cells = "";
    for (var j = start; j < Math.min(times.length, start + 24); j++) {
      var hc = cond(hr.weather_code[j], hr.is_day ? hr.is_day[j] : 1), pp = hr.precipitation_probability ? hr.precipitation_probability[j] : null;
      cells += '<div class="wx-h"><span>' + (j === start ? "Now" : hourLabel(times[j])) + '</span><span class="wx-hi">' + hc.icon + "</span>" + (pp >= 20 ? '<small class="wx-pp">' + pp + "%</small>" : '<small class="wx-pp">&nbsp;</small>') + "<b>" + temp(hr.temperature_2m[j]) + "</b></div>";
    }
    h += '<section class="panel wx-panel"><div class="wx-sub">HOURLY FORECAST</div><div class="wx-hours">' + cells + "</div></section>";
    var days = "", lo = Math.min.apply(null, dl.temperature_2m_min), hi = Math.max.apply(null, dl.temperature_2m_max);
    (dl.time || []).forEach(function (t, k) {
      var dc = cond(dl.weather_code[k], 1), mn = dl.temperature_2m_min[k], mx = dl.temperature_2m_max[k];
      var left = ((mn - lo) / Math.max(1, hi - lo)) * 100, width = ((mx - mn) / Math.max(1, hi - lo)) * 100;
      var pp = dl.precipitation_probability_max ? dl.precipitation_probability_max[k] : null;
      days += '<div class="wx-d"><span class="wx-dn">' + dayLabel(t, k) + '</span><span class="wx-di">' + dc.icon + (pp >= 30 ? "<small>" + pp + "%</small>" : "") + '</span><span class="wx-lo">' + temp(mn) + '</span><span class="wx-bar"><i style="left:' + left.toFixed(0) + "%;width:" + Math.max(6, width).toFixed(0) + '%"></i></span><span class="wx-hi2">' + temp(mx) + "</span></div>";
    });
    h += '<section class="panel wx-panel"><div class="wx-sub">7-DAY FORECAST</div>' + days + "</section>";
    h += '<div class="wx-foot">Updated ' + new Date(c.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) + ' &middot; <button class="linkbtn" type="button" data-w="refresh">Refresh</button> &middot; Weather data by Open-Meteo</div>';
    return h;
  }
  function pagesHTML() {
    var ps = pages(); clampPage();
    if (!ps.length) return '<section class="panel"><p class="modalsub">See the weather for your location and any city you add.</p><button class="btn primary wide" type="button" data-w="gps">&#10148; Use My Location</button><button class="btn wide mt8" type="button" data-w="list">Search for a City</button></section>';
    var dots = ps.map(function (p, i) { return '<button type="button" class="wx-dot' + (i === W.page ? " on" : "") + (p.gps ? " gps" : "") + '" data-w="dot" data-i="' + i + '" aria-label="' + esc(p.gps ? "My Location" : p.name) + '">' + (p.gps ? "&#10148;" : "") + "</button>"; }).join("");
    return '<div class="wx-pages" id="wxPages">' + pageHTML(ps[W.page]) + "</div>" +
      '<div class="wx-nav">' + (ps.length > 1 ? '<button type="button" class="wx-arrow" data-w="prev" aria-label="Previous city">&#8249;</button>' : '<span></span>') +
      '<div class="wx-dots">' + dots + "</div>" +
      (ps.length > 1 ? '<button type="button" class="wx-arrow" data-w="next" aria-label="Next city">&#8250;</button>' : '<span></span>') +
      '<button type="button" class="wx-listbtn" data-w="list" aria-label="All cities">&#9776;</button></div>';
  }
  function listHTML() {
    var ps = pages();
    var h = '<section class="panel"><div class="sec-head"><h2>Cities</h2><div class="headbtns">' +
      '<div class="seg sm-seg"><button type="button" class="seg-btn' + (W.unit === "F" ? " on" : "") + '" data-w="unitF">&deg;F</button><button type="button" class="seg-btn' + (W.unit === "C" ? " on" : "") + '" data-w="unitC">&deg;C</button></div>' +
      (ps.some(function (p) { return !p.gps; }) ? '<button type="button" class="btn sm" data-w="edit">' + (W.editing ? "Done" : "Edit") + "</button>" : "") + "</div></div>" +
      '<div class="joinrow"><input id="wxCity" class="codein wide" type="search" autocomplete="off" placeholder="Search for a city to add"><button class="btn primary" type="button" data-w="search">Search</button></div>' +
      (W.results.length ? '<div class="setrow mt8">' + W.results.map(function (r, i) { return '<button class="btn" type="button" data-w="add" data-i="' + i + '">+ ' + esc(r.name + (r.admin1 ? ", " + r.admin1 : "") + (r.country ? ", " + r.country : "")) + "</button>"; }).join("") + "</div>" : "") +
      "</section>";
    if (W.error) h += '<p class="autherr">' + esc(W.error) + "</p>";
    h += '<div class="wx-cards">' + ps.map(function (p, i) {
      var c = W.cache[lkey(p)], d = c && c.data, cur = d && d.current, dl = d && d.daily;
      var cc = cur ? cond(cur.weather_code, cur.is_day) : { text: "Loading\u2026", icon: "" };
      return '<div class="wx-card" data-w="go" data-i="' + i + '">' +
        (W.editing && !p.gps ? '<button type="button" class="wx-rm" data-w="rm" data-id="' + esc(p.id) + '" aria-label="Remove ' + esc(p.name) + '">&#8722;</button>' : "") +
        '<div class="wx-cl"><b>' + esc(p.gps ? "My Location" : p.name) + (p.gps ? " &#10148;" : "") + "</b><small>" + cc.icon + " " + esc(cc.text) + "</small></div>" +
        '<div class="wx-cr"><span class="wx-ct">' + (cur ? temp(cur.temperature_2m) : "\u2014") + "</span><small>" + (dl ? "H:" + temp(dl.temperature_2m_max[0]) + " L:" + temp(dl.temperature_2m_min[0]) : "") + "</small></div></div>";
    }).join("") + "</div>";
    if (!W.gps) h += '<button class="btn wide mt8" type="button" data-w="gps">&#10148; Add My Location</button>';
    else h += '<button class="btn wide mt8" type="button" data-w="gpsoff">Stop using my location</button>';
    return h;
  }
  function render() {
    var root = $("weatherRoot"); if (!root || $("view-weather").hidden) return;
    var keepFocus = document.activeElement && document.activeElement.id === "wxCity", val = keepFocus ? document.activeElement.value : "";
    root.innerHTML = W.mode === "list" ? listHTML() : pagesHTML();
    if (keepFocus && $("wxCity")) { $("wxCity").value = val; $("wxCity").focus(); }
  }
  function go(delta) { var n = pages().length; if (n < 2) return; W.page = (W.page + delta + n) % n; render(); fetchVisible(false); }

  function init() {
    var root = $("weatherRoot"); if (!root) return;
    root.addEventListener("click", function (e) {
      var b = e.target.closest("[data-w]"); if (!b) return;
      var a = b.dataset.w;
      if (a === "rm") {
        e.stopPropagation();
        var p = pages().filter(function (x) { return x.id === b.dataset.id; })[0]; if (!p) return;
        if (b.dataset.sure) { H().removePlace(p.id); clampPage(); render(); return; }
        b.dataset.sure = "1"; b.textContent = "Remove"; b.classList.add("sure");
        setTimeout(function () { if (b.isConnected) { delete b.dataset.sure; b.innerHTML = "&#8722;"; b.classList.remove("sure"); } }, 3000);
        return;
      }
      if (a === "go") { if (W.editing) return; W.page = +b.dataset.i; W.mode = "pages"; render(); fetchVisible(false); return; }
      if (a === "dot") { W.page = +b.dataset.i; render(); fetchVisible(false); return; }
      if (a === "prev") return go(-1);
      if (a === "next") return go(1);
      if (a === "list") { W.mode = "list"; W.editing = false; render(); fetchVisible(false); return; }
      if (a === "edit") { W.editing = !W.editing; render(); return; }
      if (a === "gps") return useMyLocation();
      if (a === "gpsoff") { W.gps = null; save(); clampPage(); render(); return; }
      if (a === "search") return searchCity(($("wxCity") || {}).value);
      if (a === "add") return addResult(+b.dataset.i);
      if (a === "refresh") return fetchVisible(true);
      if (a === "unitF" || a === "unitC") { W.unit = a === "unitF" ? "F" : "C"; save(); render(); return; }
    });
    root.addEventListener("keydown", function (e) { if (e.target && e.target.id === "wxCity" && e.key === "Enter") searchCity(e.target.value); });
    // swipe left/right on the forecast to switch cities (not on the hourly strip, which scrolls sideways)
    var sx = null, sy = null;
    root.addEventListener("touchstart", function (e) { if (W.mode !== "pages" || e.target.closest(".wx-hours") || e.touches.length !== 1) { sx = null; return; } sx = e.touches[0].clientX; sy = e.touches[0].clientY; }, { passive: true });
    root.addEventListener("touchend", function (e) {
      if (sx == null) return;
      var t = e.changedTouches[0], dx = t.clientX - sx, dy = t.clientY - sy; sx = null;
      if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) go(dx < 0 ? 1 : -1);
    }, { passive: true });
    document.addEventListener("keydown", function (e) { if ($("view-weather").hidden || W.mode !== "pages" || (document.activeElement && /INPUT|TEXTAREA/.test(document.activeElement.tagName))) return; if (e.key === "ArrowLeft") go(-1); if (e.key === "ArrowRight") go(1); });
    document.addEventListener("visibilitychange", function () { if (!document.hidden && !$("view-weather").hidden) fetchVisible(false); });
    // carry over the single location from the first version
    if (W.migrateLoc && H()) {
      var m = W.migrateLoc; delete W.migrateLoc;
      if (m.gps) W.gps = { lat: m.lat, lon: m.lon }; else H().addPlace({ name: m.name, lat: m.lat, lon: m.lon });
      save();
    }
    // fill the home screen weather widget
    setTimeout(function () { var p0 = pages()[0]; if (p0) fetchFor(p0, false); if (H() && H().refreshHome) H().refreshHome(); }, 0);
  }
  window.PlayerHubWeather = {
    show: function () {
      W.mode = "pages"; W.editing = false;
      render();
      if (!pages().length && !W.askedOnce) { W.askedOnce = true; useMyLocation(); } // first visit: ask for location (from the tap on the icon)
      else fetchVisible(false);
    },
    refresh: function () { render(); },
    // for the small home screen widget: your first location (current location, or your first saved city)
    summary: function () {
      var p = pages()[0]; if (!p) return null;
      var c = W.cache[lkey(p)], d = c && c.data; if (!d || !d.current) return { name: p.gps ? "My Location" : p.name.split(",")[0], temp: "\u2014", icon: "\u26C5", text: "Loading\u2026" };
      var cc = cond(d.current.weather_code, d.current.is_day);
      return { name: p.gps ? "My Location" : p.name.split(",")[0], temp: temp(d.current.temperature_2m), icon: cc.icon, text: cc.text };
    },
    prefetch: function () { var p = pages()[0]; if (p) fetchFor(p, false); },
    _w: W
  };
  if ($("weatherRoot")) init(); else document.addEventListener("DOMContentLoaded", init);
})();
