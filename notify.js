(function () {
  "use strict";
  // Task reminders: phone/computer notifications for today's tasks. They work while All in One is open or running
  // in the background. (Reminders while the app is fully closed would need a server to send them.)
  var $ = function (id) { return document.getElementById(id); };
  var KEY = "player_hub_notify";
  var N = { on: false, summary: "09:00", sent: {} };
  try { var sv = JSON.parse(localStorage.getItem(KEY) || "{}"); if (sv.on) N.on = true; if (sv.summary) N.summary = sv.summary; if (sv.sent) N.sent = sv.sent; } catch (e) {}
  function save() { try { localStorage.setItem(KEY, JSON.stringify(N)); } catch (e) {} }
  function H() { return window.PlayerHub; }
  function supported() { return "Notification" in window; }
  function isIOS() { return /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1); }
  function installed() { return (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) || window.navigator.standalone === true; }
  function hm(d) { return ("0" + d.getHours()).slice(-2) + ":" + ("0" + d.getMinutes()).slice(-2); }
  function fmt12(s) { var p = String(s).split(":"), h = +p[0]; return (h % 12 || 12) + ":" + (p[1] || "00") + (h < 12 ? " AM" : " PM"); }

  function show(title, body, tag) {
    var opts = { body: body, tag: tag, icon: "icon-192.png?v=2", badge: "icon-192.png?v=2" };
    if (navigator.serviceWorker && navigator.serviceWorker.getRegistration) {
      return navigator.serviceWorker.getRegistration().then(function (reg) {
        if (reg && reg.showNotification) return reg.showNotification(title, opts);
        try { new Notification(title, opts); } catch (e) {}
      }).catch(function () { try { new Notification(title, opts); } catch (e) {} });
    }
    try { new Notification(title, opts); } catch (e) {}
    return Promise.resolve();
  }
  function check() {
    if (!N.on || !supported() || Notification.permission !== "granted" || !H()) return;
    var today = H().todayKey(), now = hm(new Date()), tasks = H().todayTasks();
    Object.keys(N.sent).forEach(function (k) { if (k.indexOf(today) !== 0) delete N.sent[k]; });
    var changed = false;
    tasks.forEach(function (t) {
      if (!t.remindAt || t.done || now < t.remindAt) return;
      var k = today + ":task:" + t.id;
      if (N.sent[k]) return;
      N.sent[k] = 1; changed = true;
      show("\u23F0 " + t.title, "Reminder: this task is still open for today.", "task-" + t.id);
    });
    var left = tasks.filter(function (t) { return !t.done; });
    var sk = today + ":summary";
    if (N.summary && now >= N.summary && !N.sent[sk]) {
      N.sent[sk] = 1; changed = true;
      if (left.length) show("All in One \u2014 today's tasks", left.length + " task" + (left.length === 1 ? "" : "s") + " left today: " + left.slice(0, 4).map(function (t) { return t.title; }).join(", ") + (left.length > 4 ? "\u2026" : ""), "summary");
    }
    if (changed) save();
  }
  function turnOn() {
    if (!supported()) {
      H().toast(isIOS() && !installed() ? "On iPhone, add All in One to your Home Screen first" : "This browser can't show notifications");
      return Promise.resolve(false);
    }
    return Notification.requestPermission().then(function (p) {
      if (p === "granted") {
        N.on = true;
        // don't fire a pile of reminders for times that already passed today
        var today = H().todayKey(), now = hm(new Date());
        H().todayTasks().forEach(function (t) { if (t.remindAt && now >= t.remindAt) N.sent[today + ":task:" + t.id] = 1; });
        if (N.summary && now >= N.summary) N.sent[today + ":summary"] = 1;
        save();
        show("Task reminders are on", "You'll get today's task reminders from All in One.", "on");
        return true;
      }
      H().toast(p === "denied" ? "Notifications are blocked. Allow them for All in One in your settings." : "Notifications weren't turned on");
      return false;
    });
  }
  function openSettings() {
    var perm = supported() ? Notification.permission : "unsupported";
    var iosNote = isIOS() && !installed()
      ? '<p class="autherr">On iPhone: tap the Share button in Safari, choose <b>Add to Home Screen</b>, then open All in One from your Home Screen and turn this on there.</p>' : "";
    var html = '<p class="modalsub">Get a reminder for each task at its reminder time, plus a daily summary of what\'s left. Set a task\'s time by editing the task.</p>' + iosNote +
      '<div class="setrow"><button class="btn ' + (N.on && perm === "granted" ? "green" : "primary") + '" id="nToggle" type="button">' + (N.on && perm === "granted" ? "&#128276; Reminders are On \u2014 tap to turn off" : "&#128277; Turn On Reminders") + "</button></div>" +
      '<label class="fld" style="margin-top:12px"><span>Daily summary time</span><input id="nSummary" type="time" value="' + N.summary + '"></label>' +
      '<p class="modalsub">Reminders show while All in One is open or running in the background. If the app is fully closed, they wait until you open it.</p>' +
      '<div class="m-actions"><button class="btn" id="nTest" type="button">Send a Test</button><button class="btn primary" id="nDone" type="button">Done</button></div>';
    $("modalTitle").textContent = "Task Reminders"; $("modalBody").innerHTML = html; $("modal").hidden = false; $("scrim").hidden = false;
    var m = $("modalBody");
    var close = function () { $("modal").hidden = true; $("scrim").hidden = true; m.innerHTML = ""; };
    m.querySelector("#nToggle").onclick = function () {
      if (N.on && supported() && Notification.permission === "granted") { N.on = false; save(); H().toast("Reminders off"); openSettings(); return; }
      turnOn().then(function () { openSettings(); });
    };
    m.querySelector("#nSummary").onchange = function (e) { N.summary = /^\d{2}:\d{2}$/.test(e.target.value) ? e.target.value : ""; save(); };
    m.querySelector("#nTest").onclick = function () {
      if (!supported() || Notification.permission !== "granted") { H().toast("Turn on reminders first"); return; }
      show("\u23F0 Test reminder", "This is what a All in One task reminder looks like.", "test");
    };
    m.querySelector("#nDone").onclick = close;
  }
  setInterval(check, 30000);
  document.addEventListener("visibilitychange", check);
  setTimeout(check, 3000);
  window.PlayerHubNotify = { isOn: function () { return N.on && supported() && Notification.permission === "granted"; }, openSettings: openSettings, check: check, _n: N, _fmt: fmt12 };
})();
