(function () {
  "use strict";
  // Games: play chips only. Chips are never real money, can't be bought, and are kept apart from Banks & Accounts.
  var $ = function (id) { return document.getElementById(id); };
  var H = null;
  var esc = function (s) { return H.esc(s); };
  var START_CHIPS = 500;
  var MAX_SEATS = 6;

  // ---------------- cards ----------------
  var SUITS = ["S", "H", "D", "C"], SUIT_ICON = { S: "\u2660", H: "\u2665", D: "\u2666", C: "\u2663" };
  var RANKS = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];
  function rand(n) {
    if (window.crypto && window.crypto.getRandomValues) { var a = new Uint32Array(1); window.crypto.getRandomValues(a); return a[0] % n; }
    return Math.floor(Math.random() * n);
  }
  function newShoe(decks) {
    var s = [];
    for (var d = 0; d < decks; d++) SUITS.forEach(function (su) { RANKS.forEach(function (r) { s.push(r + su); }); });
    for (var i = s.length - 1; i > 0; i--) { var j = rand(i + 1), t = s[i]; s[i] = s[j]; s[j] = t; }
    return s;
  }
  function rankOf(c) { return c.slice(0, -1); }
  function handValue(cards) {
    var total = 0, aces = 0;
    (cards || []).forEach(function (c) { var r = rankOf(c); if (r === "A") { aces++; total += 11; } else if (r === "J" || r === "Q" || r === "K") total += 10; else total += +r; });
    while (total > 21 && aces) { total -= 10; aces--; }
    return { total: total, soft: aces > 0 };
  }
  function isBJ(cards) { return cards && cards.length === 2 && handValue(cards).total === 21; }
  function cardHTML(c, hidden) {
    if (hidden) return '<span class="pcard-c back" aria-label="Hidden card"></span>';
    var su = c.slice(-1), red = su === "H" || su === "D";
    return '<span class="pcard-c' + (red ? " red" : "") + '" aria-label="' + rankOf(c) + SUIT_ICON[su] + '"><b>' + rankOf(c) + "</b><i>" + SUIT_ICON[su] + "</i></span>";
  }
  function handHTML(cards, hideSecond) { return (cards || []).map(function (c, i) { return cardHTML(c, hideSecond && i === 1); }).join(""); }
  function valueLabel(cards, hideSecond) {
    if (!cards || !cards.length) return "";
    if (hideSecond) return String(handValue([cards[0]]).total);
    if (isBJ(cards)) return "Blackjack";
    var v = handValue(cards);
    return v.total > 21 ? v.total + " Bust" : (v.soft && v.total < 21 ? "Soft " : "") + v.total;
  }
  // dealer hits until 17 or more (stands on every 17)
  function dealerPlay(dealer, shoe) { while (handValue(dealer).total < 17) dealer.push(shoe.pop()); }
  // payout returned to the player (bet already taken out). 0 = lost.
  function outcome(cards, bet, dealer) {
    var p = handValue(cards).total, d = handValue(dealer).total;
    var pbj = isBJ(cards), dbj = isBJ(dealer);
    if (p > 21) return { result: "Bust", payout: 0 };
    if (pbj && !dbj) return { result: "Blackjack!", payout: bet + Math.floor(bet * 1.5) };
    if (dbj && !pbj) return { result: "Dealer Blackjack", payout: 0 };
    if (pbj && dbj) return { result: "Push", payout: bet };
    if (d > 21) return { result: "Win \u2014 dealer bust", payout: bet * 2 };
    if (p > d) return { result: "Win", payout: bet * 2 };
    if (p < d) return { result: "Lose", payout: 0 };
    return { result: "Push", payout: bet };
  }

  // ---------------- chips ----------------
  function chips() { return H.getChips(); }
  var DAILY = 500;
  // the daily bonus resets at midnight Central time for everyone
  function todayCentral() {
    try { return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date()); }
    catch (e) { var d = new Date(); return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2); }
  }
  function dailyReady() { return H.chipsLastDaily() !== todayCentral(); }
  function addChips(delta, settled) { H.setChips(chips() + delta, settled); }

  // ---------------- view state ----------------
  var view = "lobby"; // lobby | bj-menu | bj-single | bj-table
  var SP = { phase: "bet", bet: 25, shoe: [], player: [], dealer: [], result: "", payout: 0, doubled: false };

  function root() { return $("gamesRoot"); }
  function chipBar() {
    var c = chips();
    var broke = c < 1 && !(view === "bj-single" && SP.phase === "play");
    return '<div class="chipbar"><div><div class="chip-lbl">PLAY CHIPS</div><div class="chip-amt">&#129689; ' + c.toLocaleString("en-US") + '</div></div>' +
      '<div class="chip-note">Play money for games only.<br>Not your real balance.</div></div>' +
      (dailyReady() ? '<button class="btn gold-btn wide" type="button" data-g="daily">&#127873; Claim your daily ' + DAILY + " chips</button>" : '<div class="daily-done">Daily ' + DAILY + " chips claimed \u2014 come back tomorrow</div>") +
      (broke ? '<button class="btn gold-btn wide" type="button" data-g="refill">Out of chips \u2014 get ' + START_CHIPS + " free chips</button>" : "");
  }
  function render() {
    if (!H || !root()) return;
    var html = chipBar();
    if (view === "lobby") html += lobbyHTML();
    else if (view === "bj-menu") html += bjMenuHTML();
    else if (view === "bj-single") html += singleHTML();
    else if (view === "bj-table") html += tableHTML();
    root().innerHTML = html;
  }
  function lobbyHTML() {
    return '<section class="panel"><div class="sec-head"><h2>Games</h2></div>' +
      '<button class="gametile" type="button" data-g="open-bj"><span class="gt-ico">&#127183;</span><span class="gt-txt"><b>Blackjack</b><small>Single player or a table with friends</small></span><span class="gt-go">&#8250;</span></button>' +
      '<div class="gametile soon"><span class="gt-ico">&#10024;</span><span class="gt-txt"><b>More games</b><small>Coming soon</small></span></div></section>';
  }
  function bjMenuHTML() {
    var signedIn = !!fbUser();
    return '<section class="panel"><div class="sec-head"><button class="linkbtn" type="button" data-g="back-lobby">&#8249; Games</button><h2>Blackjack</h2></div>' +
      '<p class="modalsub">Beat the dealer without going over 21. Dealer stands on 17. Blackjack pays 3 to 2. Minimum bet is 1 chip.</p>' +
      '<div class="setrow"><button class="btn primary" type="button" data-g="single">&#128100; Single Player</button>' +
      (signedIn
        ? '<button class="btn" type="button" data-g="host">&#128101; Create a Table (invite friends)</button>' +
          '<div class="joinrow"><input id="joinCode" class="codein" type="text" maxlength="6" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="Invite code"><button class="btn green" type="button" data-g="join">Join</button></div>'
        : '<button class="btn" type="button" data-g="signin">&#128101; Sign in to play with friends</button>') +
      "</div></section>";
  }

  // ---------------- single player ----------------
  function betControls(bet, disabled) {
    return '<div class="betbox"><div class="betamt">Bet <b>' + bet + "</b></div>" +
      '<div class="betbtns">' + [1, 5, 25, 100].map(function (v) { return '<button class="chipbtn c' + v + '" type="button" data-g="bet+" data-v="' + v + '"' + (disabled ? " disabled" : "") + ">+" + v + "</button>"; }).join("") +
      '<button class="chipbtn clr" type="button" data-g="bet0"' + (disabled ? " disabled" : "") + ">Clear</button></div></div>";
  }
  function singleHTML() {
    var hide = SP.phase === "play";
    var h = '<section class="panel bjtable"><div class="sec-head"><button class="linkbtn" type="button" data-g="back-menu">&#8249; Blackjack</button><h2>Single Player</h2></div>';
    h += '<div class="felt">';
    h += '<div class="hand"><div class="hand-lbl">Dealer <span>' + valueLabel(SP.dealer, hide) + '</span></div><div class="cards">' + (SP.dealer.length ? handHTML(SP.dealer, hide) : '<span class="cards-empty">Place a bet and tap Deal</span>') + "</div></div>";
    h += '<div class="hand"><div class="hand-lbl">You <span>' + valueLabel(SP.player, false) + (SP.phase !== "bet" ? " &middot; bet " + SP.bet : "") + '</span></div><div class="cards">' + handHTML(SP.player, false) + "</div></div>";
    if (SP.phase === "done") h += '<div class="result ' + (SP.payout > SP.bet ? "win" : SP.payout === SP.bet ? "push" : "lose") + '">' + esc(SP.result) + (SP.payout > SP.bet ? " +" + (SP.payout - SP.bet) : SP.payout === SP.bet ? "" : " \u2212" + SP.bet) + "</div>";
    h += "</div>";
    if (SP.phase === "play") {
      var canDouble = SP.player.length === 2 && chips() >= SP.bet;
      h += '<div class="bjctrls"><button class="btn primary big" type="button" data-g="hit">Hit</button><button class="btn big" type="button" data-g="stand">Stand</button>' +
        '<button class="btn big" type="button" data-g="double"' + (canDouble ? "" : " disabled") + ">Double</button></div>";
    } else {
      h += betControls(SP.bet, false);
      h += '<button class="btn green big wide" type="button" data-g="deal">' + (SP.phase === "done" ? "Deal Again" : "Deal") + "</button>";
    }
    return h + "</section>";
  }
  function spDeal() {
    var b = Math.floor(SP.bet);
    if (b < 1) { H.toast("Add chips to your bet first"); return; }
    if (b > chips()) { H.toast("You only have " + chips() + " chips"); return; }
    if (SP.shoe.length < 20) SP.shoe = newShoe(6);
    addChips(-b);
    SP.bet = b; SP.doubled = false; SP.result = ""; SP.payout = 0;
    SP.player = [SP.shoe.pop()]; SP.dealer = [SP.shoe.pop()]; SP.player.push(SP.shoe.pop()); SP.dealer.push(SP.shoe.pop());
    SP.phase = "play";
    if (isBJ(SP.player) || isBJ(SP.dealer)) spFinish(false);
    render();
  }
  function spFinish(dealerDraws) {
    if (dealerDraws && handValue(SP.player).total <= 21) dealerPlay(SP.dealer, SP.shoe);
    var o = outcome(SP.player, SP.bet, SP.dealer);
    SP.result = o.result; SP.payout = o.payout; SP.phase = "done";
    if (o.payout) addChips(o.payout);
    if (SP.doubled) SP.bet = Math.floor(SP.bet / 2); // next hand starts at the original bet
  }
  function spHit() { SP.player.push(SP.shoe.pop()); if (handValue(SP.player).total >= 21) spFinish(true); render(); }
  function spStand() { spFinish(true); render(); }
  function spDouble() {
    if (SP.player.length !== 2 || chips() < SP.bet) return;
    addChips(-SP.bet); SP.bet *= 2; SP.doubled = true;
    SP.player.push(SP.shoe.pop());
    spFinish(true); render();
  }

  // ---------------- multiplayer table (Firebase) ----------------
  var TB = { code: "", unsubT: null, unsubS: null, table: null, seats: {}, hosting: false };
  function fb() { return window.PlayerHubSync && window.PlayerHubSync.fb ? window.PlayerHubSync.fb() : { db: null, user: null }; }
  function fbUser() { return fb().user; }
  function myName() { return (window.PlayerHubFriends && window.PlayerHubFriends.myName()) || H.profileName() || "Player"; }
  function tableRef(code) { return fb().db.collection("bjTables").doc(code); }
  function seatRef(code, uid) { return tableRef(code).collection("seats").doc(uid); }
  function makeCode() { var A = "ABCDEFGHJKMNPQRSTUVWXYZ23456789", s = ""; for (var i = 0; i < 6; i++) s += A[rand(A.length)]; return s; }

  function createTable() {
    var f = fb(); if (!f.db || !f.user) { H.toast("Sign in first to play with friends"); return Promise.reject(new Error("signed-out")); }
    if (TB.hosting && TB.code && TB.table && TB.table.phase !== "closed") return Promise.resolve(TB.code);
    var tries = 0;
    function attempt() {
      var code = makeCode();
      return tableRef(code).get().then(function (snap) {
        if (snap.exists) { if (++tries > 5) throw new Error("no-code"); return attempt(); }
        return tableRef(code).set({ code: code, host: f.user.uid, hostName: myName(), phase: "betting", round: 1, shoe: [], dealer: [], hands: {}, order: [], turn: "", createdAt: Date.now(), updatedAt: Date.now() }).then(function () { return code; });
      });
    }
    return attempt().then(function (code) { return enterTable(code).then(function () { return code; }); });
  }
  function joinTable(code) {
    code = String(code || "").trim().toUpperCase();
    var f = fb(); if (!f.db || !f.user) { H.toast("Sign in first to play with friends"); return Promise.resolve(); }
    if (!/^[A-Z0-9]{6}$/.test(code)) { H.toast("Invite codes have 6 letters or numbers"); return Promise.resolve(); }
    return tableRef(code).get().then(function (snap) {
      if (!snap.exists || (snap.data() || {}).phase === "closed") { H.toast("No open table with that code"); return; }
      return enterTable(code);
    }).catch(function (e) { console.warn("join failed", e); H.toast("Couldn't join that table right now"); });
  }
  function enterTable(code) {
    var f = fb();
    leaveTable(true);
    TB.code = code; TB.table = null; TB.seats = {}; TB.lastSeq = 0;
    return seatRef(code, f.user.uid).get().then(function (s) {
      var prev = s.exists ? s.data() : null;
      return seatRef(code, f.user.uid).set({ uid: f.user.uid, name: myName(), joinedAt: prev && prev.joinedAt ? prev.joinedAt : Date.now(), bet: prev ? prev.bet || 0 : 0, readyRound: prev ? prev.readyRound || 0 : 0, action: prev ? prev.action || "" : "", actionSeq: prev ? prev.actionSeq || 0 : 0 });
    }).then(function () {
      TB.unsubT = tableRef(code).onSnapshot(function (snap) {
        TB.table = snap.exists ? snap.data() : null;
        TB.hosting = !!(TB.table && TB.table.host === f.user.uid);
        afterTableChange();
      }, function (e) { console.warn("table listen failed", e); });
      TB.unsubS = tableRef(code).collection("seats").onSnapshot(function (qs) {
        var m = {}; qs.forEach(function (d) { m[d.id] = d.data(); });
        TB.seats = m;
        afterTableChange();
      }, function (e) { console.warn("seats listen failed", e); });
      view = "bj-table";
      if (H.showTab) H.showTab("games");
      render();
    });
  }
  function leaveTable(quiet) {
    if (TB.unsubT) { try { TB.unsubT(); } catch (e) {} TB.unsubT = null; }
    if (TB.unsubS) { try { TB.unsubS(); } catch (e) {} TB.unsubS = null; }
    var f = fb(), code = TB.code, wasHost = TB.hosting;
    if (code && f.db && f.user) {
      seatRef(code, f.user.uid).delete().catch(function () {});
      if (wasHost) tableRef(code).update({ phase: "closed", updatedAt: Date.now() }).catch(function () {});
    }
    TB.code = ""; TB.table = null; TB.seats = {}; TB.hosting = false;
    if (!quiet) { view = "bj-menu"; render(); }
  }
  function settleMine() {
    var t = TB.table, f = fb();
    if (!t || !f.user || t.phase !== "results") return;
    var h = t.hands && t.hands[f.user.uid]; if (!h) return;
    var mark = t.code + ":" + t.round;
    if (H.chipsSettled() === mark) return;
    addChips((h.payout || 0) - (h.bet || 0), mark);
  }
  var hostBusy = false;
  function afterTableChange() {
    settleMine();
    if (TB.hosting) hostStep();
    if (view === "bj-table") render();
  }

  // The host's app deals and runs the dealer. Players only write their own seat; the host applies their moves.
  function hostStep() {
    var t = TB.table; if (!t || hostBusy || t.phase !== "playing") return;
    var uid = t.turn; if (!uid) return;
    var hand = t.hands[uid], seat = TB.seats[uid];
    var changed = false;
    if (!seat) { hand.status = "stood"; changed = true; }
    else if ((seat.actionSeq || 0) > (hand.seq || 0)) {
      hand.seq = seat.actionSeq;
      var shoe = t.shoe;
      if (seat.action === "hit") { hand.cards.push(shoe.pop()); if (handValue(hand.cards).total >= 21) hand.status = handValue(hand.cards).total > 21 ? "bust" : "stood"; }
      else if (seat.action === "stand") hand.status = "stood";
      else if (seat.action === "double" && hand.cards.length === 2 && !hand.doubled) { hand.bet *= 2; hand.doubled = true; hand.cards.push(shoe.pop()); hand.status = handValue(hand.cards).total > 21 ? "bust" : "stood"; }
      changed = true;
    }
    if (!changed) return;
    advance(t);
    writeTable(t);
  }
  function advance(t) {
    var next = (t.order || []).filter(function (u) { return t.hands[u] && t.hands[u].status === "playing"; })[0];
    if (next) { t.turn = next; return; }
    t.turn = "";
    var anyLive = (t.order || []).some(function (u) { return handValue(t.hands[u].cards).total <= 21; });
    if (anyLive) dealerPlay(t.dealer, t.shoe);
    (t.order || []).forEach(function (u) { var h = t.hands[u], o = outcome(h.cards, h.bet, t.dealer); h.result = o.result; h.payout = o.payout; h.status = "done"; });
    t.phase = "results";
  }
  function writeTable(t) {
    hostBusy = true;
    t.updatedAt = Date.now();
    tableRef(TB.code).set(t).then(function () { hostBusy = false; hostStep(); }).catch(function (e) { hostBusy = false; console.warn("table write failed", e); H.toast("Table update failed"); });
  }
  function hostDeal() {
    var t = TB.table; if (!t || t.phase !== "betting") return;
    var ready = Object.keys(TB.seats).map(function (u) { return TB.seats[u]; })
      .filter(function (s) { return s.readyRound === t.round && s.bet > 0; })
      .sort(function (a, b) { return (a.joinedAt || 0) - (b.joinedAt || 0); }).slice(0, MAX_SEATS);
    if (!ready.length) { H.toast("Nobody has placed a bet yet"); return; }
    var shoe = t.shoe && t.shoe.length >= 40 ? t.shoe.slice() : newShoe(6);
    var hands = {}, order = ready.map(function (s) { return s.uid; });
    order.forEach(function (u) { hands[u] = { name: TB.seats[u].name || "Player", bet: Math.floor(TB.seats[u].bet), cards: [], status: "playing", doubled: false, seq: TB.seats[u].actionSeq || 0, result: "", payout: 0 }; });
    var dealer = [];
    order.forEach(function (u) { hands[u].cards.push(shoe.pop()); }); dealer.push(shoe.pop());
    order.forEach(function (u) { hands[u].cards.push(shoe.pop()); }); dealer.push(shoe.pop());
    order.forEach(function (u) { if (isBJ(hands[u].cards)) hands[u].status = "stood"; });
    var nt = { code: t.code, host: t.host, hostName: t.hostName, phase: "playing", round: t.round, shoe: shoe, dealer: dealer, hands: hands, order: order, turn: "", createdAt: t.createdAt, updatedAt: Date.now() };
    if (isBJ(dealer)) order.forEach(function (u) { hands[u].status = "stood"; });
    advance(nt);
    writeTable(nt);
  }
  function hostNextRound() {
    var t = TB.table; if (!t) return;
    writeTable({ code: t.code, host: t.host, hostName: t.hostName, phase: "betting", round: (t.round || 1) + 1, shoe: t.shoe || [], dealer: [], hands: {}, order: [], turn: "", createdAt: t.createdAt, updatedAt: Date.now() });
  }
  var myBet = 25;
  function sendReady() {
    var t = TB.table, f = fb(); if (!t) return;
    var b = Math.floor(myBet);
    if (b < 1) { H.toast("Add chips to your bet first"); return; }
    if (b > chips()) { H.toast("You only have " + chips() + " chips"); return; }
    seatRef(TB.code, f.user.uid).update({ bet: b, readyRound: t.round, name: myName() }).catch(function () { H.toast("Couldn't place your bet"); });
  }
  function sendAction(a) {
    var f = fb(), s = TB.seats[f.user.uid] || {}, t = TB.table;
    if (a === "double") { var h = t.hands[f.user.uid]; if (!h || chips() < h.bet * 2) { H.toast("Not enough chips to double"); return; } }
    var mine = (t && t.hands && t.hands[f.user.uid]) || {};
    var seq = Math.max(s.actionSeq || 0, mine.seq || 0, TB.lastSeq || 0) + 1; // never reuse a move number, even if a snapshot is late
    TB.lastSeq = seq;
    seatRef(TB.code, f.user.uid).update({ action: a, actionSeq: seq }).catch(function () { H.toast("Move didn't go through, try again"); });
  }
  function shareCode() {
    var text = "Join my Blackjack table in All in One! Invite code: " + TB.code;
    var url = location.origin + location.pathname;
    if (navigator.share) { navigator.share({ title: "All in One Blackjack", text: text, url: url }).catch(function () {}); return; }
    var done = function () { H.toast("Invite code copied"); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text + " " + url).then(done, function () { H.toast("Invite code: " + TB.code); });
    else H.toast("Invite code: " + TB.code);
  }
  function tableHTML() {
    var t = TB.table, f = fb(), me = f.user ? f.user.uid : "";
    var h = '<section class="panel bjtable"><div class="sec-head"><button class="linkbtn" type="button" data-g="leave">&#8249; Leave table</button><h2>Table ' + esc(TB.code) + "</h2></div>";
    if (!t) return h + '<p class="modalsub">Connecting to the table\u2026</p></section>';
    if (t.phase === "closed") return h + '<p class="modalsub">The host closed this table.</p><button class="btn wide" type="button" data-g="leave">Back</button></section>';
    h += '<div class="invitebar"><span>Invite code <b>' + esc(TB.code) + '</b></span><button class="btn sm" type="button" data-g="share">Share code</button>' +
      (window.PlayerHubFriends ? '<button class="btn sm" type="button" data-g="invite-friend">Invite friend</button>' : "") + "</div>";
    var hideHole = t.phase === "playing";
    h += '<div class="felt">';
    h += '<div class="hand"><div class="hand-lbl">Dealer <span>' + valueLabel(t.dealer, hideHole) + '</span></div><div class="cards">' + (t.dealer && t.dealer.length ? handHTML(t.dealer, hideHole) : '<span class="cards-empty">Waiting for bets\u2026</span>') + "</div></div>";
    if (t.phase === "betting") {
      var seats = Object.keys(TB.seats).map(function (u) { return TB.seats[u]; }).sort(function (a, b) { return (a.joinedAt || 0) - (b.joinedAt || 0); });
      h += '<div class="seatlist">' + seats.map(function (s) {
        var rdy = s.readyRound === t.round && s.bet > 0;
        return '<div class="seat' + (s.uid === me ? " me" : "") + '"><span>' + esc(s.name || "Player") + (s.uid === t.host ? " &#128081;" : "") + (s.uid === me ? " (you)" : "") + "</span><span>" + (rdy ? "Bet " + s.bet + " &#10003;" : "Choosing bet\u2026") + "</span></div>";
      }).join("") + "</div>";
    } else {
      h += (t.order || []).map(function (u) {
        var hd = t.hands[u]; if (!hd) return "";
        var res = t.phase === "results" ? '<span class="mini-res ' + (hd.payout > hd.bet ? "win" : hd.payout === hd.bet ? "push" : "lose") + '">' + esc(hd.result) + (hd.payout > hd.bet ? " +" + (hd.payout - hd.bet) : hd.payout === hd.bet ? "" : " \u2212" + hd.bet) + "</span>" : "";
        return '<div class="hand' + (t.turn === u ? " turn" : "") + (u === me ? " mine" : "") + '"><div class="hand-lbl">' + esc(hd.name) + (u === me ? " (you)" : "") + " <span>" + valueLabel(hd.cards, false) + " &middot; bet " + hd.bet + (t.turn === u ? " &middot; their turn" : "") + "</span> " + res + '</div><div class="cards">' + handHTML(hd.cards, false) + "</div></div>";
      }).join("");
    }
    h += "</div>";
    var mySeat = TB.seats[me];
    if (t.phase === "betting") {
      var iAmReady = mySeat && mySeat.readyRound === t.round && mySeat.bet > 0;
      if (iAmReady) h += '<p class="modalsub center">You\'re in with ' + mySeat.bet + " chips. " + (TB.hosting ? "Tap Deal when everyone is ready." : "Waiting for the host to deal.") + "</p>";
      else { h += betControls(myBet, false); h += '<button class="btn green big wide" type="button" data-g="ready">I\'m In</button>'; }
      if (TB.hosting) h += '<button class="btn primary big wide mt8" type="button" data-g="host-deal">Deal</button>';
    } else if (t.phase === "playing") {
      if (t.turn === me) {
        var myHand = t.hands[me];
        var canD = myHand && myHand.cards.length === 2 && chips() >= myHand.bet * 2;
        h += '<div class="bjctrls"><button class="btn primary big" type="button" data-g="m-hit">Hit</button><button class="btn big" type="button" data-g="m-stand">Stand</button><button class="btn big" type="button" data-g="m-double"' + (canD ? "" : " disabled") + ">Double</button></div>";
      } else if (t.hands[me]) h += '<p class="modalsub center">Waiting for ' + esc((t.hands[t.turn] || {}).name || "the dealer") + "\u2026</p>";
      else h += '<p class="modalsub center">You\'re watching this hand. Bet in the next round.</p>';
    } else if (t.phase === "results") {
      h += TB.hosting ? '<button class="btn green big wide" type="button" data-g="host-next">Next Round</button>' : '<p class="modalsub center">Waiting for the host to start the next round.</p>';
    }
    return h + "</section>";
  }

  // ---------------- events ----------------
  function onClick(e) {
    var b = e.target.closest("[data-g]"); if (!b || b.disabled) return;
    var g = b.dataset.g;
    if (g === "daily") { if (dailyReady()) { H.setChips(chips() + DAILY, null, todayCentral()); H.toast("+" + DAILY + " daily chips!"); } render(); return; }
    if (g === "refill") { if (chips() < 1) { H.setChips(START_CHIPS); H.toast("Here are " + START_CHIPS + " free play chips"); } render(); return; }
    if (g === "open-bj" || g === "back-menu") { view = "bj-menu"; render(); return; }
    if (g === "back-lobby") { view = "lobby"; render(); return; }
    if (g === "signin") { if (window.PlayerHubSync) window.PlayerHubSync.openSignIn(); return; }
    if (g === "single") { view = "bj-single"; if (SP.phase === "done") SP.phase = "bet"; render(); return; }
    if (g === "bet+") { var v = +b.dataset.v; if (view === "bj-table") myBet = Math.min(chips(), myBet + v); else if (SP.phase !== "play") SP.bet = Math.min(chips(), SP.bet + v); render(); return; }
    if (g === "bet0") { if (view === "bj-table") myBet = 0; else SP.bet = 0; render(); return; }
    if (g === "deal") return spDeal();
    if (g === "hit") return spHit();
    if (g === "stand") return spStand();
    if (g === "double") return spDouble();
    if (g === "host") { createTable().catch(function (err) { if (!err || err.message !== "signed-out") { console.warn(err); H.toast("Couldn't create a table right now"); } }); return; }
    if (g === "join") { joinTable(($("joinCode") || {}).value); return; }
    if (g === "leave") { leaveTable(false); return; }
    if (g === "share") { shareCode(); return; }
    if (g === "invite-friend") { if (window.PlayerHubFriends) window.PlayerHubFriends.pickFriendToInvite(TB.code); return; }
    if (g === "ready") return sendReady();
    if (g === "host-deal") return hostDeal();
    if (g === "host-next") return hostNextRound();
    if (g === "m-hit") return sendAction("hit");
    if (g === "m-stand") return sendAction("stand");
    if (g === "m-double") return sendAction("double");
  }

  function start() {
    H = window.PlayerHub; if (!H || !root()) return;
    root().addEventListener("click", onClick);
    root().addEventListener("keydown", function (e) { if (e.target && e.target.id === "joinCode" && e.key === "Enter") joinTable(e.target.value); });
    if (chips() < myBet) myBet = Math.min(25, chips());
    if (window.PlayerHubSync && window.PlayerHubSync.onUser) window.PlayerHubSync.onUser(function (u) { if (!u && TB.code) leaveTable(true); if (!u && view === "bj-table") view = "bj-menu"; render(); });
    render();
  }

  window.PlayerHubGames = {
    show: function () { render(); },
    refresh: function () { if (!$("view-games").hidden) render(); },
    createTable: createTable,
    joinTable: joinTable,
    currentCode: function () { return TB.code; },
    openBlackjack: function () { if (view === "lobby") view = "bj-menu"; render(); },
    busy: function () { return SP.phase === "play" || !!(TB.code && TB.table && TB.table.phase === "playing"); },
    _sp: SP, _tb: TB
  };
  if (document.getElementById("gamesRoot")) start(); else document.addEventListener("DOMContentLoaded", start);
})();
