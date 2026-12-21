(function () {
  "use strict";
  // Weather widget (home screen) + Weather app. Free, keyless data from Open-Meteo.
  var $ = function (id) { return document.getElementById(id); };
  var KEY = "player_hub_weather";
  var W = { loc: null, unit: "F", data: null, fetchedAt: 0, loading: false, error: "", results: [] };
  try { var sv = JSON.parse(localStorage.getItem(KEY) || "{}"); if (sv.loc) W.loc = sv.loc; if (sv.unit) W.unit = sv.unit; if (sv.data) { W.data = sv.data; W.fetchedAt = sv.fetchedAt || 0; } } catch (e) {}
  function save() { try { localStorage.setItem(KEY, JSON.stringify({ loc: W.loc, unit: W.unit, data: W.data, fetchedAt: W.fetchedAt })); } catch (e) {} }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }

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

  // ---------- data ----------
  function fetchWeather(force) {
    if (!W.loc || W.loading) return;
    if (!force && W.data && Date.now() - W.fetchedAt < 30 * 60 * 1000) return;
    W.loading = true; W.error = ""; renderAll();
    var url = "https://api.open-meteo.com/v1/forecast?latitude=" + W.loc.lat.toFixed(3) + "&longitude=" + W.loc.lon.toFixed(3) +
      "&current=temperature_2m,apparent_temperature,weather_code,is_day,wind_speed_10m&hourly=temperature_2m,weather_code,precipitation_probability,is_day" +
      "&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset&temperature_unit=fahrenheit&wind_speed_unit=mph&timezone=auto&forecast_days=7";
    fetch(url).then(function (r) { if (!r.ok) throw new Error("http " + r.status); return r.json(); }).then(function (d) {
      W.data = d; W.fetchedAt = Date.now(); W.loading = false; save(); renderAll();
    }).catch(function () { W.loading = false; W.error = "Couldn't load the weather. Check your internet and try again."; renderAll(); });
  }
  function useMyLocation() {
    if (!navigator.geolocation) { W.error = "This device can't share its location. Type a city instead."; renderAll(); return; }
    W.loading = true; W.error = ""; renderAll();
    navigator.geolocation.getCurrentPosition(function (pos) {
      W.loading = false;
      W.loc = { lat: pos.coords.latitude, lon: pos.coords.longitude, name: "My Location", gps: true };
      save(); fetchWeather(true);
    }, function () {
      W.loading = false;
      W.error = "Location is off for Player Hub. Type your city below instead.";
      if (!$("view-weather").hidden) { renderAll(); var c = $("wxCity"); if (c) c.focus(); } else renderAll();
    }, { enableHighAccuracy: false, timeout: 15000, maximumAge: 30 * 60 * 1000 });
  }
  function searchCity(q) {
    q = String(q || "").trim(); if (!q) return;
    fetch("https://geocoding-api.open-meteo.com/v1/search?count=6&language=en&format=json&name=" + encodeURIComponent(q))
      .then(function (r) { return r.json(); })
      .then(function (d) { W.results = (d && d.results) || []; if (!W.results.length) W.error = "No city found with that name."; else W.error = ""; renderApp(); })
      .catch(function () { W.error = "Couldn't search right now. Check your internet."; renderApp(); });
  }
  function pickCity(i) {
    var c = W.results[i]; if (!c) return;
    W.loc = { lat: c.latitude, lon: c.longitude, name: c.name + (c.admin1 ? ", " + c.admin1 : c.country ? ", " + c.country : ""), gps: false };
    W.results = []; save(); fetchWeather(true);
  }

  // ---------- home widget ----------
  function renderWidget() {
    var el = $("wxWidget"); if (!el) return;
    if (!W.loc) { el.innerHTML = '<div class="wxw-empty"><span class="wxw-ico">\u26C5</span><div><b>Weather</b><small>Tap to show your local weather</small></div></div>'; return; }
    var d = W.data;
    if (!d || !d.current) { el.innerHTML = '<div class="wxw-empty"><span class="wxw-ico">\u26C5</span><div><b>' + esc(W.loc.name) + "</b><small>" + (W.error ? "Couldn't load \u2014 tap to retry" : "Loading\u2026") + "</small></div></div>"; return; }
    var c = cond(d.current.weather_code, d.current.is_day), dl = d.daily || {};
    el.innerHTML = '<div class="wxw-left"><div class="wxw-loc">' + esc(W.loc.name) + (W.loc.gps ? " &#10148;" : "") + '</div><div class="wxw-temp">' + temp(d.current.temperature_2m) + "</div></div>" +
      '<div class="wxw-right"><div class="wxw-ico">' + c.icon + '</div><div class="wxw-cond">' + esc(c.text) + '</div><div class="wxw-hl">H:' + temp((dl.temperature_2m_max || [])[0]) + " L:" + temp((dl.temperature_2m_min || [])[0]) + "</div></div>";
  }

  // ---------- app ----------
  function renderApp() {
    var root = $("weatherRoot"); if (!root) return;
    var h = "";
    var d = W.data;
    if (W.loc && d && d.current) {
      var c = cond(d.current.weather_code, d.current.is_day), dl = d.daily || {};
      h += '<section class="wx-hero"><div class="wx-loc">' + esc(W.loc.name) + '</div><div class="wx-temp">' + temp(d.current.temperature_2m) + '</div><div class="wx-cond">' + c.icon + " " + esc(c.text) + "</div>" +
        '<div class="wx-hl">H:' + temp((dl.temperature_2m_max || [])[0]) + "  L:" + temp((dl.temperature_2m_min || [])[0]) + "  &middot;  Feels like " + temp(d.current.apparent_temperature) + "</div></section>";
      // next 24 hours from now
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
      h += '<div class="wx-foot">Updated ' + new Date(W.fetchedAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) + ' &middot; <button class="linkbtn" type="button" data-w="refresh">Refresh</button> &middot; Weather data by Open-Meteo</div>';
    } else if (W.loc && W.loading) {
      h += '<section class="panel"><p class="modalsub center">Loading the weather for ' + esc(W.loc.name) + "\u2026</p></section>";
    } else if (!W.loc) {
      h += '<section class="panel"><p class="modalsub">See today\'s weather and the week ahead. Use your location, or type a city.</p></section>';
    }
    if (W.error) h += '<p class="autherr">' + esc(W.error) + "</p>";
    h += '<section class="panel"><div class="sec-head"><h2>Location</h2><div class="seg sm-seg"><button type="button" class="seg-btn' + (W.unit === "F" ? " on" : "") + '" data-w="unitF">&deg;F</button><button type="button" class="seg-btn' + (W.unit === "C" ? " on" : "") + '" data-w="unitC">&deg;C</button></div></div>' +
      '<button class="btn wide" type="button" data-w="gps">&#10148; Use My Location</button>' +
      '<div class="joinrow" style="margin-top:8px"><input id="wxCity" class="codein wide" type="search" autocomplete="off" placeholder="Or type a city"><button class="btn primary" type="button" data-w="search">Search</button></div>' +
      (W.results.length ? '<div class="setrow" style="margin-top:8px">' + W.results.map(function (r, i) { return '<button class="btn" type="button" data-w="pick" data-i="' + i + '">' + esc(r.name + (r.admin1 ? ", " + r.admin1 : "") + (r.country ? ", " + r.country : "")) + "</button>"; }).join("") + "</div>" : "") +
      "</section>";
    root.innerHTML = h;
  }
  function renderAll() { renderWidget(); if ($("view-weather") && !$("view-weather").hidden) renderApp(); }

  function init() {
    var wd = $("wxWidget"), root = $("weatherRoot");
    if (!wd || !root) return;
    wd.addEventListener("click", function () {
      if (window.PlayerHub && window.PlayerHub.showTab) window.PlayerHub.showTab("weather");
      if (!W.loc) useMyLocation(); else if (W.error) fetchWeather(true);
    });
    root.addEventListener("click", function (e) {
      var b = e.target.closest("[data-w]"); if (!b) return;
      var a = b.dataset.w;
      if (a === "gps") useMyLocation();
      if (a === "search") searchCity(($("wxCity") || {}).value);
      if (a === "pick") pickCity(+b.dataset.i);
      if (a === "refresh") fetchWeather(true);
      if (a === "unitF" || a === "unitC") { W.unit = a === "unitF" ? "F" : "C"; save(); renderAll(); }
    });
    root.addEventListener("keydown", function (e) { if (e.target && e.target.id === "wxCity" && e.key === "Enter") searchCity(e.target.value); });
    document.addEventListener("visibilitychange", function () { if (!document.hidden) fetchWeather(false); });
    setInterval(function () { fetchWeather(false); }, 10 * 60 * 1000);
    renderWidget();
    fetchWeather(false);
  }
  window.PlayerHubWeather = { show: function () { renderApp(); fetchWeather(false); }, _w: W };
  if ($("wxWidget")) init(); else document.addEventListener("DOMContentLoaded", init);
})();
