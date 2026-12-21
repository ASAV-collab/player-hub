(function () {
  "use strict";
  // Friends: display names + friend codes (emails are never shown or searched), requests, block, 1-to-1 chat, game invites.
  var $ = function (id) { return document.getElementById(id); };
  var H = null;
  var esc = function (s) { return H.esc(s); };
  var F = { user: null, profile: null, friends: {}, incoming: {}, outgoing: {}, chats: {}, view: "list", chatWith: null, msgs: [], unsub: [], unsubMsgs: null, startedAt: Date.now(), busy: false, search: "", results: [], searchSeq: 0, error: "", setupSeq: 0, presence: {}, presUnsub: {}, presDenied: false, presReadDenied: {} };

  function fb() { return window.PlayerHubSync && window.PlayerHubSync.fb ? window.PlayerHubSync.fb() : { db: null, user: null }; }
  function db() { return fb().db; }
  function me() { return F.user ? F.user.uid : ""; }
  function root() { return $("friendsRoot"); }
  function chatId(a, b) { return a < b ? a + "_" + b : b + "_" + a; }
  function rand(n) { if (window.crypto && window.crypto.getRandomValues) { var a = new Uint32Array(1); window.crypto.getRandomValues(a); return a[0] % n; } return Math.floor(Math.random() * n); }
  function makeCode() { var A = "ABCDEFGHJKMNPQRSTUVWXYZ23456789", s = ""; for (var i = 0; i < 6; i++) s += A[rand(A.length)]; return s; }
  function cleanName(s) { return String(s || "").replace(/\s+/g, " ").trim().slice(0, 24); }
  var READ_KEY = "player_hub_chat_read";
  function readMap() { try { return (JSON.parse(localStorage.getItem(READ_KEY) || "{}") || {})[me()] || {}; } catch (e) { return {}; } }
  function markRead(cid, at) {
    var all = {}; try { all = JSON.parse(localStorage.getItem(READ_KEY) || "{}") || {}; } catch (e) {}
    all[me()] = all[me()] || {}; all[me()][cid] = Math.max(all[me()][cid] || 0, at || Date.now());
    try { localStorage.setItem(READ_KEY, JSON.stringify(all)); } catch (e) {}
  }
  function unread(cid) { var c = F.chats[cid]; return !!(c && c.lastAt && c.lastFrom && c.lastFrom !== me() && c.lastAt > (readMap()[cid] || 0)); }

  // ---------------- profile ----------------
  function profileRef(uid) { return db().collection("publicProfiles").doc(uid); }
  function ensureProfile() {
    var uid = me();
    return profileRef(uid).get().then(function (snap) {
      if (snap.exists) { F.profile = snap.data(); return; }
      var name = cleanName(H.profileName()) || "Player";
      var tries = 0;
      function attempt() {
        var code = makeCode(), codeRef = db().collection("friendCodes").doc(code);
        return db().runTransaction(function (tx) {
          return tx.get(codeRef).then(function (c) {
            if (c.exists) throw new Error("taken");
            var p = { name: name, nameLower: name.toLowerCase(), code: code, updatedAt: Date.now() };
            tx.set(codeRef, { uid: uid });
            tx.set(profileRef(uid), p);
            return p;
          });
        }).then(function (p) { F.profile = p; }).catch(function (e) { if (e && e.message === "taken" && ++tries < 6) return attempt(); throw e; });
      }
      return attempt();
    });
  }
  function myName() { return F.profile ? F.profile.name : ""; }
  function rename(name) {
    name = cleanName(name);
    if (!name) { H.toast("Please enter a name"); return; }
    profileRef(me()).update({ name: name, nameLower: name.toLowerCase(), updatedAt: Date.now() })
      .then(function () { F.profile.name = name; F.profile.nameLower = name.toLowerCase(); render(); H.toast("Name updated"); })
      .catch(function () { H.toast("Couldn't change your name right now"); });
  }

  // ---------------- presence (chips + last seen; only friends can read it) ----------------
  var ONLINE_MS = 3 * 60 * 1000, beatT = null, lastBeat = 0, chipT = null;
  function presRef(uid) { return db().collection("presence").doc(uid); }
  function beat() {
    if (!F.user || !F.profile || document.hidden) return;
    lastBeat = Date.now();
    presRef(me()).set({ chips: Math.max(0, Math.floor(Number(H.getChips()) || 0)), lastSeen: lastBeat })
      .then(function () { if (F.presDenied) { F.presDenied = false; render(); } })
      .catch(function (e) {
        console.warn("Player Hub presence update failed:", e && e.code ? e.code : e);
        if (e && e.code === "permission-denied" && !F.presDenied) { F.presDenied = true; render(); }
      });
  }
  function startPresence() {
    stopPresence();
    beat();
    beatT = setInterval(beat, 2 * 60 * 1000);
  }
  function stopPresence() { if (beatT) { clearInterval(beatT); beatT = null; } }
  function chipsChanged() { clearTimeout(chipT); chipT = setTimeout(beat, 1500); }
  function syncPresenceListeners() {
    var want = {};
    friendList("friend").forEach(function (f) { want[f.uid] = 1; });
    Object.keys(F.presUnsub).forEach(function (uid) { if (!want[uid]) { try { F.presUnsub[uid](); } catch (e) {} delete F.presUnsub[uid]; delete F.presence[uid]; } });
    Object.keys(want).forEach(function (uid) {
      if (F.presUnsub[uid]) return;
      F.presUnsub[uid] = presRef(uid).onSnapshot(function (d) { delete F.presReadDenied[uid]; F.presence[uid] = d.exists ? d.data() : null; render(); }, function (e) {
        if (e && e.code === "permission-denied") { F.presReadDenied[uid] = (F.presReadDenied[uid] || 0) + 1; if (F.presReadDenied[uid] === 2) render(); }
        // usually means they haven't finished adding me back yet: try again shortly
        F.presence[uid] = null; delete F.presUnsub[uid];
        setTimeout(function () { if (F.user && F.friends[uid] && F.friends[uid].status === "friend") syncPresenceListeners(); }, 5000);
      });
    });
  }
  function stopPresenceListeners() { Object.keys(F.presUnsub).forEach(function (uid) { try { F.presUnsub[uid](); } catch (e) {} }); F.presUnsub = {}; F.presence = {}; }
  function agoText(t) {
    var s = Math.max(0, Math.round((Date.now() - t) / 1000));
    if (s < 3600) return Math.max(1, Math.round(s / 60)) + "m ago";
    if (s < 86400) return Math.round(s / 3600) + "h ago";
    return Math.round(s / 86400) + "d ago";
  }
  function presenceHTML(uid) {
    var p = F.presence[uid];
    if (!p) return '<span class="fr-meta"><span class="odot off"></span>Offline &middot; &#129689; \u2014</span>';
    var online = p.lastSeen && Date.now() - p.lastSeen < ONLINE_MS;
    return '<span class="fr-meta"><span class="odot' + (online ? " on" : " off") + '"></span>' + (online ? "Online" : p.lastSeen ? "Last seen " + agoText(p.lastSeen) : "Offline") +
      " &middot; &#129689; " + (typeof p.chips === "number" ? p.chips.toLocaleString("en-US") : "\u2014") + "</span>";
  }

  // ---------------- listeners ----------------
  function stopAll() {
    F.unsub.forEach(function (u) { try { u(); } catch (e) {} }); F.unsub = [];
    stopPresence(); stopPresenceListeners(); F.presDenied = false; F.presReadDenied = {};
    if (F.unsubMsgs) { try { F.unsubMsgs(); } catch (e) {} F.unsubMsgs = null; }
    F.setupFor = ""; F.friends = {}; F.incoming = {}; F.outgoing = {}; F.chats = {}; F.profile = null; F.search = ""; F.results = []; F.view = "list"; F.chatWith = null; F.msgs = [];
  }
  function friendsCol(uid) { return db().collection("users").doc(uid || me()).collection("friends"); }
  function reqCol() { return db().collection("friendRequests"); }
  function startListeners() {
    var uid = me();
    F.unsub.push(friendsCol(uid).onSnapshot(function (qs) {
      var m = {}; qs.forEach(function (d) { m[d.id] = d.data(); }); F.friends = m; reconcile(); syncPresenceListeners(); render();
    }, warn("friends")));
    F.unsub.push(reqCol().where("to", "==", uid).onSnapshot(function (qs) {
      var m = {}; qs.forEach(function (d) { m[d.id] = d.data(); }); F.incoming = m; reconcile(); render();
    }, warn("incoming")));
    F.unsub.push(reqCol().where("from", "==", uid).onSnapshot(function (qs) {
      var m = {}; qs.forEach(function (d) { m[d.id] = d.data(); }); F.outgoing = m; reconcile(); render();
    }, warn("outgoing")));
    F.unsub.push(db().collection("chats").where("members", "array-contains", uid).onSnapshot(function (qs) {
      var m = {}; qs.forEach(function (d) { m[d.id] = d.data(); });
      Object.keys(m).forEach(function (cid) {
        var c = m[cid], old = F.chats[cid];
        var isNew = c.lastAt && c.lastFrom !== uid && c.lastAt > F.startedAt && (!old || c.lastAt > (old.lastAt || 0));
        if (isNew && !(F.view === "chat" && F.chatWith && chatId(uid, F.chatWith) === cid)) {
          var who = (c.names && c.names[c.lastFrom]) || "A friend";
          H.toast(c.lastType === "invite" ? "\uD83C\uDCCF " + who + " invited you to Blackjack" : "\uD83D\uDCAC " + who + ": " + String(c.lastText || "").slice(0, 40));
        }
      });
      F.chats = m; render();
    }, warn("chats")));
  }
  function warn(what) { return function (e) { console.warn("Player Hub friends " + what + " listener failed:", e && e.code ? e.code : e); }; }
  // Keep my own friend list in step with requests (I only ever write my own list)
  function reconcile() {
    var uid = me(); if (!uid) return;
    Object.keys(F.outgoing).forEach(function (id) {
      var r = F.outgoing[id], f = F.friends[r.to];
      if (r.status === "accepted" && !f) friendsCol().doc(r.to).set({ uid: r.to, name: r.toName || "Friend", code: r.toCode || "", status: "friend", since: Date.now() }).catch(function () {});
      if (r.status === "removed" && f && f.status === "friend") friendsCol().doc(r.to).delete().catch(function () {});
    });
    Object.keys(F.incoming).forEach(function (id) {
      var r = F.incoming[id], f = F.friends[r.from];
      if (r.status === "removed" && f && f.status === "friend") friendsCol().doc(r.from).delete().catch(function () {});
    });
    updateDot();
  }
  function pendingIncoming() {
    return Object.keys(F.incoming).map(function (k) { return F.incoming[k]; }).filter(function (r) { return r.status === "pending" && !F.friends[r.from]; });
  }
  function updateDot() {
    var dot = $("friendsDot"); if (!dot) return;
    var n = pendingIncoming().length + Object.keys(F.chats).filter(unread).length;
    dot.hidden = !n;
    var hb = $("homeFriendsBadge"); if (hb) { hb.hidden = !n; hb.textContent = n > 9 ? "9+" : String(n); }
  }

  // ---------------- friend actions ----------------
  function addFriend(input) {
    input = String(input || "").trim();
    if (!input) { H.toast("Type a friend code or name"); return; }
    var code = input.toUpperCase();
    var byCode = /^[A-Z0-9]{6}$/.test(code)
      ? db().collection("friendCodes").doc(code).get().then(function (s) { return s.exists ? s.data().uid : null; }).catch(function () { return null; })
      : Promise.resolve(null);
    byCode.then(function (uid) {
      if (uid) return profileRef(uid).get().then(function (p) { return p.exists ? [{ uid: uid, p: p.data() }] : []; });
      return db().collection("publicProfiles").where("nameLower", "==", input.toLowerCase()).limit(10).get().then(function (qs) {
        var out = []; qs.forEach(function (d) { out.push({ uid: d.id, p: d.data() }); }); return out;
      });
    }).then(function (found) {
      found = found.filter(function (x) { return x.uid !== me(); });
      if (!found.length) { H.toast(code === myCode() ? "That's your own code" : "No one found with that code or name"); return; }
      if (found.length === 1) return sendRequest(found[0].uid, found[0].p);
      pickModal("Which one?", found.map(function (x) { return { label: x.p.name + " \u00B7 " + x.p.code, value: x }; }), function (x) { sendRequest(x.uid, x.p); });
    }).catch(function (e) { console.warn(e); H.toast("Couldn't look that up right now"); });
  }
  function myCode() { return F.profile ? F.profile.code : ""; }
  // live name search: prefix match on the lower-case display name, at most 10 people shown
  var searchT = null;
  function onSearchInput(v) {
    F.search = String(v || "");
    clearTimeout(searchT);
    var term = F.search.trim().toLowerCase();
    if (!term) { F.results = []; renderResults(); return; }
    searchT = setTimeout(function () { runSearch(term); }, 250);
  }
  function runSearch(term) {
    var seq = ++F.searchSeq;
    var code = term.toUpperCase().replace(/[^A-Z0-9]/g, "");
    // a 6-character friend code finds that exact player
    var byCode = code.length === 6
      ? db().collection("friendCodes").doc(code).get().then(function (c) {
          if (!c.exists) return [];
          return profileRef(c.data().uid).get().then(function (p) { return p.exists ? [{ uid: c.data().uid, p: p.data() }] : []; });
        }).catch(function () { return []; })
      : Promise.resolve([]);
    var byName = db().collection("publicProfiles").orderBy("nameLower").startAt(term).endAt(term + "\uf8ff").limit(25).get().then(function (qs) {
      var out = []; qs.forEach(function (d) { out.push({ uid: d.id, p: d.data() }); }); return out;
    });
    Promise.all([byCode, byName]).then(function (r) {
      if (seq !== F.searchSeq) return;
      var seen = {}, out = [];
      r[0].concat(r[1]).forEach(function (x) {
        if (seen[x.uid] || x.uid === me() || F.friends[x.uid]) return; // hide myself, my friends and people I blocked
        seen[x.uid] = 1; out.push(x);
      });
      F.results = out.slice(0, 10); renderResults();
    }).catch(function (e) { console.warn("Player Hub friend search failed:", e && e.code ? e.code : e); });
  }
  function resultsHTML() {
    if (!F.search.trim()) return "";
    if (!F.results.length) return '<div class="fempty">No players found with that name or code.</div>';
    return F.results.map(function (x) {
      var asked = F.outgoing[me() + "_" + x.uid] && F.outgoing[me() + "_" + x.uid].status === "pending";
      return '<div class="frow"><span class="fr-name">' + esc(x.p.name) + " <small>" + esc(x.p.code) + "</small></span>" +
        (asked ? '<span class="fr-sent">Requested</span>' : '<button class="btn primary sm" type="button" data-f="addres" data-id="' + esc(x.uid) + '">Add</button>') + "</div>";
    }).join("");
  }
  function renderResults() { var box = $("friendResults"); if (box) box.innerHTML = resultsHTML(); }
  function sendRequest(uid, p) {
    var f = F.friends[uid];
    if (f && f.status === "friend") { H.toast(p.name + " is already your friend"); return; }
    if (f && f.status === "blocked") { H.toast("Unblock " + p.name + " first"); return; }
    var back = F.incoming[uid + "_" + me()];
    if (back && back.status === "pending") return accept(back);
    var ref = reqCol().doc(me() + "_" + uid);
    return ref.delete().catch(function () {}).then(function () {
      return ref.set({ from: me(), to: uid, fromName: myName(), fromCode: myCode(), toName: p.name || "Friend", toCode: p.code || "", status: "pending", createdAt: Date.now() });
    }).then(function () { H.toast("Friend request sent to " + (p.name || "them")); })
      .catch(function (e) { console.warn(e); H.toast("Couldn't send that request"); });
  }
  function accept(r) {
    return reqCol().doc(r.from + "_" + r.to).update({ status: "accepted" })
      .then(function () { return friendsCol().doc(r.from).set({ uid: r.from, name: r.fromName || "Friend", code: r.fromCode || "", status: "friend", since: Date.now() }); })
      .then(function () { H.toast("You and " + (r.fromName || "them") + " are now friends"); })
      .catch(function (e) { console.warn(e); H.toast("Couldn't accept right now"); });
  }
  function decline(r) { reqCol().doc(r.from + "_" + r.to).update({ status: "declined" }).catch(function () { H.toast("Couldn't decline right now"); }); }
  function cancelOutgoing(r) { reqCol().doc(r.from + "_" + r.to).delete().catch(function () {}); }
  function markRemoved(uid) {
    [me() + "_" + uid, uid + "_" + me()].forEach(function (id) { reqCol().doc(id).update({ status: "removed" }).catch(function () {}); });
  }
  function removeFriend(uid) {
    var f = F.friends[uid] || {};
    friendsCol().doc(uid).delete().then(function () { markRemoved(uid); H.toast("Removed " + (f.name || "friend")); }).catch(function () { H.toast("Couldn't remove right now"); });
  }
  function blockUser(uid, name) {
    friendsCol().doc(uid).set({ uid: uid, name: name || "Player", code: (F.friends[uid] || {}).code || "", status: "blocked", since: Date.now() })
      .then(function () { markRemoved(uid); H.toast("Blocked " + (name || "them")); }).catch(function () { H.toast("Couldn't block right now"); });
  }
  function unblock(uid) { friendsCol().doc(uid).delete().catch(function () {}); }

  // ---------------- chat ----------------
  function chatRef(cid) { return db().collection("chats").doc(cid); }
  function ensureChat(uid) {
    var cid = chatId(me(), uid), names = {};
    names[me()] = myName() || "Player"; names[uid] = (F.friends[uid] || {}).name || "Friend";
    var mem = [me(), uid].sort();
    return chatRef(cid).set({ members: mem, names: names }, { merge: true }).then(function () { return cid; });
  }
  function openChat(uid) {
    F.view = "chat"; F.chatWith = uid; F.msgs = []; render();
    ensureChat(uid).then(function (cid) {
      if (F.unsubMsgs) { try { F.unsubMsgs(); } catch (e) {} }
      F.unsubMsgs = chatRef(cid).collection("messages").orderBy("at", "desc").limit(100).onSnapshot(function (qs) {
        var arr = []; qs.forEach(function (d) { arr.push(d.data()); }); arr.reverse();
        F.msgs = arr; markRead(cid, arr.length ? arr[arr.length - 1].at : 0); updateDot(); renderChatOnly();
      }, warn("messages"));
    }).catch(function (e) {
      console.warn(e);
      H.toast("Chat opens once you're both friends \u2014 try again in a moment");
      F.view = "list"; F.chatWith = null; render();
    });
  }
  function closeChat() { if (F.unsubMsgs) { try { F.unsubMsgs(); } catch (e) {} F.unsubMsgs = null; } F.view = "list"; F.chatWith = null; F.msgs = []; render(); }
  function postMessage(uid, msg) {
    return ensureChat(uid).then(function (cid) {
      var at = Date.now();
      msg.from = me(); msg.at = at;
      return chatRef(cid).collection("messages").add(msg).then(function () {
        return chatRef(cid).set({ lastText: msg.text, lastAt: at, lastFrom: me(), lastType: msg.type }, { merge: true });
      }).then(function () { markRead(cid, at); });
    });
  }
  function sendText() {
    var inp = $("chatIn"); if (!inp) return;
    var text = inp.value.trim().slice(0, 1000); if (!text) return;
    inp.value = "";
    postMessage(F.chatWith, { type: "text", text: text, code: "" }).catch(function (e) { console.warn(e); H.toast("Message didn't send"); inp.value = text; });
  }
  function sendInvite(uid, code) {
    var name = (F.friends[uid] || {}).name || "your friend";
    return postMessage(uid, { type: "invite", text: "Invited you to Blackjack", code: code })
      .then(function () { H.toast("Invite sent to " + name); })
      .catch(function (e) { console.warn(e); H.toast("Couldn't send the invite"); });
  }
  function inviteToGame(uid) {
    if (!window.PlayerHubGames) return;
    window.PlayerHubGames.createTable().then(function (code) { return sendInvite(uid, code); }).catch(function (e) { if (!e || e.message !== "signed-out") H.toast("Couldn't start a table right now"); });
  }

  // ---------------- UI ----------------
  function pickModal(title, items, onPick) {
    var html = '<div class="setrow">' + items.map(function (it, i) { return '<button class="btn" type="button" data-pick="' + i + '">' + esc(it.label) + "</button>"; }).join("") + "</div>";
    if (!items.length) html = '<p class="modalsub">No friends yet. Add someone by their friend code first.</p>';
    openSheet(title, html, function (m) {
      Array.prototype.forEach.call(m.querySelectorAll("[data-pick]"), function (b) { b.onclick = function () { closeSheet(); onPick(items[+b.dataset.pick].value); }; });
    });
  }
  function openSheet(title, html, onMount) {
    $("modalTitle").textContent = title; $("modalBody").innerHTML = html;
    $("modal").hidden = false; $("scrim").hidden = false;
    if (onMount) onMount($("modalBody"));
  }
  function closeSheet() { $("modal").hidden = true; $("scrim").hidden = true; $("modalBody").innerHTML = ""; }
  function friendList(status) { return Object.keys(F.friends).map(function (k) { return F.friends[k]; }).filter(function (f) { return f.status === status; }).sort(function (a, b) { return String(a.name).localeCompare(String(b.name)); }); }

  function render() {
    if (!H || !root()) return;
    updateDot();
    if (!F.user) {
      root().innerHTML = '<section class="panel"><div class="sec-head"><h2>Friends</h2></div><p class="modalsub">Sign in to add friends, chat, and invite them to games. Friends see your display name and friend code, never your email.</p><button class="btn primary wide" type="button" data-f="signin">Sign In</button></section>';
      return;
    }
    if (!F.profile && F.error) {
      root().innerHTML = '<section class="panel"><div class="sec-head"><h2>Friends</h2></div><p class="autherr">' + esc(F.error) + '</p><button class="btn primary wide" type="button" data-f="retry">Try Again</button></section>';
      return;
    }
    if (!F.profile) { root().innerHTML = '<section class="panel"><div class="sec-head"><h2>Friends</h2></div><p class="modalsub">Setting up your friend code\u2026</p></section>'; return; }
    if (F.view === "chat" && F.chatWith) { root().innerHTML = chatHTML(); scrollChat(); return; }
    var h = '<section class="panel"><div class="sec-head"><h2>Friends</h2></div>' +
      '<div class="mecard"><div><div class="me-lbl">Your name</div><div class="me-val">' + esc(F.profile.name) + ' <button class="linkbtn" type="button" data-f="rename">Edit</button></div></div>' +
      '<div><div class="me-lbl">Your friend code</div><div class="me-val code">' + esc(F.profile.code) + ' <button class="linkbtn" type="button" data-f="copycode">Copy</button></div></div></div>' +
      '<div class="joinrow"><input id="addFriendIn" class="codein wide" type="search" maxlength="24" autocomplete="off" spellcheck="false" placeholder="Search a name or friend code" value="' + esc(F.search) + '"><button class="btn primary" type="button" data-f="add">Add</button></div>' +
      '<div class="fresults" id="friendResults">' + resultsHTML() + "</div></section>";
    var inc = pendingIncoming();
    if (inc.length) h += '<section class="panel"><div class="sec-head"><h2>Friend Requests</h2></div>' + inc.map(function (r) {
      return '<div class="frow"><span class="fr-name">' + esc(r.fromName || "Player") + ' <small>' + esc(r.fromCode || "") + '</small></span><button class="btn green sm" type="button" data-f="accept" data-id="' + esc(r.from) + '">Accept</button><button class="btn sm" type="button" data-f="decline" data-id="' + esc(r.from) + '">Decline</button></div>';
    }).join("") + "</section>";
    var outp = Object.keys(F.outgoing).map(function (k) { return F.outgoing[k]; }).filter(function (r) { return r.status === "pending" && !F.friends[r.to]; });
    var fr = friendList("friend");
    h += '<section class="panel"><div class="sec-head"><h2>Your Friends</h2></div>';
    var readBlocked = Object.keys(F.presReadDenied).some(function (k) { return F.presReadDenied[k] >= 2; });
    if (fr.length && (F.presDenied || readBlocked)) h += '<p class="autherr">Online status and chip balances need the updated Player Hub rules published in Firebase (Firestore Database &gt; Rules).</p>';
    h += fr.length ? fr.map(function (f) {
      var dot = unread(chatId(me(), f.uid)) ? '<span class="udot" aria-label="New message"></span>' : "";
      return '<div class="frow"><span class="fr-name fr-col"><span>' + dot + esc(f.name) + "</span>" + presenceHTML(f.uid) + "</span>" +
        '<button class="btn sm" type="button" data-f="invite" data-id="' + esc(f.uid) + '">&#127183; Invite</button>' +
        '<button class="btn primary sm" type="button" data-f="chat" data-id="' + esc(f.uid) + '">&#128172; Chat</button>' +
        '<button class="rbtn" type="button" data-f="more" data-id="' + esc(f.uid) + '" aria-label="More options">&#8943;</button></div>';
    }).join("") : '<div class="empty">No friends yet. Share your friend code, or add someone by theirs.</div>';
    if (outp.length) h += outp.map(function (r) { return '<div class="frow muted"><span class="fr-name">Waiting for ' + esc(r.toName || "them") + '</span><button class="btn sm" type="button" data-f="cancel" data-id="' + esc(r.to) + '">Cancel</button></div>'; }).join("");
    h += "</section>";
    var bl = friendList("blocked");
    if (bl.length) h += '<section class="panel"><div class="sec-head"><h2>Blocked</h2></div>' + bl.map(function (f) { return '<div class="frow"><span class="fr-name">' + esc(f.name) + '</span><button class="btn sm" type="button" data-f="unblock" data-id="' + esc(f.uid) + '">Unblock</button></div>'; }).join("") + "</section>";
    var ae = document.activeElement, keep = ae && ae.id === "addFriendIn", pos = keep ? ae.selectionStart : 0;
    root().innerHTML = h;
    if (keep) { var inp = $("addFriendIn"); try { inp.focus({ preventScroll: true }); inp.setSelectionRange(pos, pos); } catch (e) {} }
  }
  function chatHTML() {
    var f = F.friends[F.chatWith] || { name: "Friend" };
    return '<section class="panel chatpanel"><div class="sec-head"><button class="linkbtn" type="button" data-f="back">&#8249; Friends</button><h2>' + esc(f.name) + '</h2><button class="btn sm" type="button" data-f="invite" data-id="' + esc(F.chatWith) + '">&#127183; Invite</button></div>' +
      '<div class="chatlog" id="chatLog">' + msgsHTML() + "</div>" +
      '<div class="chatinput"><input id="chatIn" type="text" maxlength="1000" autocomplete="off" placeholder="Message"><button class="btn primary" type="button" data-f="send">Send</button></div></section>';
  }
  function msgsHTML() {
    if (!F.msgs.length) return '<div class="chat-empty">Say hi! Messages are only between you two.</div>';
    return F.msgs.map(function (m) {
      var mine = m.from === me();
      if (m.type === "invite") return '<div class="msg ' + (mine ? "mine" : "theirs") + ' invite"><div>&#127183; ' + (mine ? "You invited them to Blackjack" : "Blackjack invite") + "<br><small>Code " + esc(m.code) + "</small></div>" + (mine ? "" : '<button class="btn green sm" type="button" data-f="join" data-code="' + esc(m.code) + '">Join table</button>') + "</div>";
      return '<div class="msg ' + (mine ? "mine" : "theirs") + '">' + esc(m.text) + "</div>";
    }).join("");
  }
  function renderChatOnly() { var log = $("chatLog"); if (log) { log.innerHTML = msgsHTML(); scrollChat(); } }
  function scrollChat() { var log = $("chatLog"); if (log) log.scrollTop = log.scrollHeight; }

  function onClick(e) {
    var b = e.target.closest("[data-f]"); if (!b) return;
    var a = b.dataset.f, id = b.dataset.id;
    if (a === "signin") { if (window.PlayerHubSync) window.PlayerHubSync.openSignIn(); return; }
    if (a === "retry") { if (F.user && db()) setup(F.user); return; }
    if (a === "add") return addFriend(($("addFriendIn") || {}).value);
    if (a === "addres") { var hit = F.results.filter(function (x) { return x.uid === id; })[0]; if (hit) { sendRequest(hit.uid, hit.p); setTimeout(renderResults, 600); } return; }
    if (a === "copycode") {
      var txt = "Add me on Player Hub! My friend code is " + myCode();
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt).then(function () { H.toast("Friend code copied"); }, function () { H.toast("Your code: " + myCode()); });
      else H.toast("Your code: " + myCode());
      return;
    }
    if (a === "rename") {
      openSheet("Your Name", '<p class="modalsub">This is the name friends see.</p><label class="fld"><span>Name</span><input id="fnName" type="text" maxlength="24" value="' + esc(myName()) + '"></label><div class="m-actions"><button class="btn" type="button" id="fnCancel">Cancel</button><button class="btn primary" type="button" id="fnSave">Save</button></div>', function (m) {
        m.querySelector("#fnCancel").onclick = closeSheet;
        m.querySelector("#fnSave").onclick = function () { var v = m.querySelector("#fnName").value; closeSheet(); rename(v); };
      });
      return;
    }
    if (a === "accept") { var r = F.incoming[id + "_" + me()]; if (r) accept(r); return; }
    if (a === "decline") { var r2 = F.incoming[id + "_" + me()]; if (r2) decline(r2); return; }
    if (a === "cancel") { var r3 = F.outgoing[me() + "_" + id]; if (r3) cancelOutgoing(r3); return; }
    if (a === "chat") return openChat(id);
    if (a === "back") return closeChat();
    if (a === "send") return sendText();
    if (a === "invite") return inviteToGame(id);
    if (a === "join") { if (window.PlayerHubGames) window.PlayerHubGames.joinTable(b.dataset.code); return; }
    if (a === "unblock") return unblock(id);
    if (a === "more") {
      var f = F.friends[id] || {};
      openSheet(f.name || "Friend", '<div class="setrow"><button class="btn" type="button" id="frRemove">Remove friend</button><button class="btn danger" type="button" id="frBlock">Block</button></div>' +
        '<div id="frAsk" hidden><p class="modalsub" id="frAskText" style="margin-top:10px"></p><div class="m-actions"><button class="btn" type="button" id="frNo">Cancel</button><button class="btn danger-solid" type="button" id="frYes">Yes</button></div></div>', function (m) {
        var pending = null;
        var ask = function (what, text) { pending = what; m.querySelector("#frAskText").textContent = text; m.querySelector("#frAsk").hidden = false; };
        m.querySelector("#frRemove").onclick = function () { ask("remove", "Remove " + (f.name || "this friend") + "? You can add each other again later."); };
        m.querySelector("#frBlock").onclick = function () { ask("block", "Block " + (f.name || "them") + "? They won't be able to send you requests or messages."); };
        m.querySelector("#frNo").onclick = function () { m.querySelector("#frAsk").hidden = true; pending = null; };
        m.querySelector("#frYes").onclick = function () { closeSheet(); if (pending === "remove") removeFriend(id); if (pending === "block") blockUser(id, f.name); };
      });
      return;
    }
  }

  function setupError(e) {
    var c = (e && e.code) || (e && e.message) || "";
    if (String(c).indexOf("permission-denied") >= 0) return "Friends isn't switched on yet. The Player Hub database rules need to be published in the Firebase console (Firestore Database > Rules) first.";
    if (String(c).indexOf("unavailable") >= 0 || String(c) === "timeout" || navigator.onLine === false) return "Couldn't reach the server. Check your internet connection and try again.";
    return "Couldn't set up Friends right now (" + String(c || "unknown error").slice(0, 60) + "). Please try again.";
  }
  function setup(u) {
    var seq = ++F.setupSeq;
    F.setupFor = u.uid;
    F.error = ""; render();
    var timer = new Promise(function (_, rej) { setTimeout(function () { rej(new Error("timeout")); }, 15000); });
    Promise.race([ensureProfile(), timer]).then(function () {
      if (F.user !== u || seq !== F.setupSeq) return;
      startListeners(); startPresence(); render();
    }).catch(function (e) {
      if (F.user !== u || seq !== F.setupSeq) return;
      console.warn("Player Hub friend profile setup failed:", e && e.code ? e.code : e);
      F.error = setupError(e); render();
    });
  }
  function onUser(u) {
    if (u && F.user && u.uid === F.user.uid && F.setupFor === u.uid) return; // same account already set up
    stopAll();
    F.user = u || null; F.error = "";
    render();
    if (!u || !db()) return;
    setup(u);
  }

  function start() {
    H = window.PlayerHub; if (!H || !root()) return;
    root().addEventListener("click", onClick);
    document.addEventListener("visibilitychange", function () { if (!document.hidden && Date.now() - lastBeat > 60000) beat(); });
    setInterval(function () { if (F.view === "list" && !$("view-friends").hidden && !(document.activeElement && document.activeElement.id === "addFriendIn")) render(); }, 30000);
    root().addEventListener("input", function (e) { if (e.target && e.target.id === "addFriendIn") onSearchInput(e.target.value); });
    root().addEventListener("keydown", function (e) {
      if (e.key !== "Enter" || !e.target) return;
      if (e.target.id === "chatIn") sendText();
      if (e.target.id === "addFriendIn") addFriend(e.target.value);
    });
    render();
    if (window.PlayerHubSync && window.PlayerHubSync.onUser) window.PlayerHubSync.onUser(onUser);
  }

  window.PlayerHubFriends = {
    show: function () { render(); },
    myName: myName,
    chipsChanged: function () { chipsChanged(); },
    pickFriendToInvite: function (code) {
      if (!F.user) { H.toast("Sign in to invite friends"); return; }
      pickModal("Invite a friend", friendList("friend").map(function (f) { return { label: f.name, value: f.uid }; }), function (uid) { sendInvite(uid, code); });
    },
    _f: F
  };
  if (document.getElementById("friendsRoot")) start(); else document.addEventListener("DOMContentLoaded", start);
})();
