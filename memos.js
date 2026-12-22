(function () {
  "use strict";
  // Notes app, iPhone style: list newest first, title from the first line, search, edit, delete with a confirm.
  // Saved in your own account (separate from Daily Task and the calendar).
  var $ = function (id) { return document.getElementById(id); };
  var N = { view: "list", openId: null, q: "", typingT: null };
  function H() { return window.PlayerHub; }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function lines(t) { return String(t || "").split("\n").map(function (l) { return l.trim(); }).filter(Boolean); }
  function title(n) { return lines(n.text)[0] || "New Note"; }
  function preview(n) { return lines(n.text)[1] || "No additional text"; }
  function when(ts) {
    if (!ts) return "";
    var d = new Date(ts), now = new Date();
    if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
    var y = new Date(now); y.setDate(now.getDate() - 1);
    if (d.toDateString() === y.toDateString()) return "Yesterday";
    if (now - d < 6 * 864e5) return d.toLocaleDateString([], { weekday: "long" });
    return d.toLocaleDateString([], { month: "numeric", day: "numeric", year: "2-digit" });
  }
  function sorted() {
    return H().memos().sort(function (a, b) { return (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0); });
  }
  function listHTML() {
    var all = sorted(), q = N.q.trim().toLowerCase();
    var shown = q ? all.filter(function (n) { return String(n.text || "").toLowerCase().indexOf(q) >= 0; }) : all;
    var h = '<div class="memo-top"><input id="memoSearch" class="memo-search" type="search" autocomplete="off" placeholder="&#128269; Search" value="' + esc(N.q) + '"></div>';
    if (!all.length) h += '<div class="empty">No notes yet.<br>Tap <b>&#9998; New Note</b> to write one.</div>';
    else if (!shown.length) h += '<div class="empty">No notes match "' + esc(N.q) + '".</div>';
    else h += '<div class="memo-list">' + shown.map(function (n) {
      return '<button type="button" class="memo-row" data-m="open" data-id="' + esc(n.id) + '"><b>' + esc(title(n)) + '</b><span><em>' + esc(when(n.updatedAt || n.createdAt)) + "</em> " + esc(preview(n)) + "</span></button>";
    }).join("") + "</div>";
    h += '<div class="memo-foot"><span>' + all.length + " Note" + (all.length === 1 ? "" : "s") + '</span><button type="button" class="memo-new" data-m="new" aria-label="New note">&#9998;</button></div>';
    return h;
  }
  function editorHTML(n) {
    return '<div class="memo-edbar"><button type="button" class="linkbtn" data-m="back">&#8249; Notes</button><span class="memo-when">' + esc(n.updatedAt ? "Edited " + when(n.updatedAt) : "") + '</span>' +
      '<button type="button" class="btn sm danger" data-m="del">Delete</button></div>' +
      '<div id="memoAsk" class="confirm memo-ask" hidden><span>Delete this note?</span><button type="button" data-m="delno">Keep</button><button type="button" class="yes" data-m="delyes">Delete</button></div>' +
      '<textarea id="memoText" class="memo-text" placeholder="Start typing\u2026 the first line becomes the title">' + esc(n.text) + "</textarea>";
  }
  function current() { return H().memos().filter(function (x) { return x.id === N.openId; })[0]; }
  function render() {
    var root = $("notesRoot"); if (!root || !H()) return;
    if (N.view === "edit") {
      var n = current();
      if (!n) { N.view = "list"; N.openId = null; }
      else { root.innerHTML = editorHTML(n); var ta = $("memoText"); autosize(ta); return; }
    }
    var keep = document.activeElement && document.activeElement.id === "memoSearch", pos = keep ? document.activeElement.selectionStart : 0;
    root.innerHTML = listHTML();
    if (keep) { var s = $("memoSearch"); s.focus(); try { s.setSelectionRange(pos, pos); } catch (e) {} }
  }
  function autosize(ta) { if (!ta) return; ta.style.height = "auto"; ta.style.height = Math.max(window.innerHeight * 0.6 || 320, ta.scrollHeight) + "px"; }
  function flush() {
    clearTimeout(N.typingT); N.typingT = null;
    var ta = $("memoText"); if (ta && N.openId) H().setMemo(N.openId, ta.value);
  }
  function openNote(id, focus) {
    N.view = "edit"; N.openId = id; render();
    if (focus) { var ta = $("memoText"); if (ta) { ta.focus(); try { ta.setSelectionRange(ta.value.length, ta.value.length); } catch (e) {} } }
  }
  function backToList() {
    flush();
    var n = current();
    if (n && !String(n.text || "").trim()) H().deleteMemo(n.id); // an empty note isn't kept
    N.view = "list"; N.openId = null; render();
  }
  function init() {
    var root = $("notesRoot"); if (!root) return;
    root.addEventListener("click", function (e) {
      var b = e.target.closest("[data-m]"); if (!b) return;
      var a = b.dataset.m;
      if (a === "new") { var id = H().newMemo(); openNote(id, true); return; }
      if (a === "open") { openNote(b.dataset.id, false); return; }
      if (a === "back") { backToList(); return; }
      if (a === "del") { $("memoAsk").hidden = false; return; }
      if (a === "delno") { $("memoAsk").hidden = true; return; }
      if (a === "delyes") { clearTimeout(N.typingT); H().deleteMemo(N.openId); N.view = "list"; N.openId = null; render(); H().toast("Note deleted"); return; }
    });
    root.addEventListener("input", function (e) {
      if (e.target.id === "memoSearch") { N.q = e.target.value; render(); return; }
      if (e.target.id === "memoText") { autosize(e.target); clearTimeout(N.typingT); N.typingT = setTimeout(flush, 600); }
    });
    document.addEventListener("visibilitychange", function () { if (document.hidden) flush(); });
    window.addEventListener("pagehide", flush);
  }
  window.PlayerHubNotes = {
    show: function () { render(); },
    leave: function () { if (N.view === "edit") backToList(); },
    // after a sync from another device: don't disturb the note being typed
    refresh: function () {
      if ($("view-notes").hidden) return;
      if (N.view === "edit" && document.activeElement && document.activeElement.id === "memoText") return;
      render();
    },
    _n: N
  };
  if ($("notesRoot")) init(); else document.addEventListener("DOMContentLoaded", init);
})();
