(function () {
  "use strict";
  // Calculator, iPhone style: ×÷ before +−, AC/C, +/−, %, repeat = to repeat the last step.
  var $ = function (id) { return document.getElementById(id); };
  var C = { cur: "0", tokens: [], fresh: true, lastOp: null, lastNum: null, opActive: null, error: false };
  var PREC = { "+": 1, "-": 1, "*": 2, "/": 2 };
  function round(n) { return parseFloat(Number(n).toPrecision(12)); }
  function apply(a, op, b) { if (op === "+") return a + b; if (op === "-") return a - b; if (op === "*") return a * b; if (op === "/") return b === 0 ? NaN : a / b; return b; }
  function evaluate(tokens) {
    // tokens: [num, op, num, op, num ...]
    var nums = [], ops = [];
    function reduce() { var b = nums.pop(), a = nums.pop(); nums.push(apply(a, ops.pop(), b)); }
    tokens.forEach(function (t, i) {
      if (i % 2 === 0) nums.push(t);
      else { while (ops.length && PREC[ops[ops.length - 1]] >= PREC[t]) reduce(); ops.push(t); }
    });
    while (ops.length) reduce();
    return round(nums[0]);
  }
  function fmt(s) {
    if (C.error) return "Error";
    if (typeof s === "number") {
      if (!isFinite(s)) return "Error";
      var a = Math.abs(s);
      if (a !== 0 && (a >= 1e9 || a < 1e-8)) return s.toExponential(4).replace("e+", "e");
      s = String(round(s));
    }
    var neg = s.charAt(0) === "-", body = neg ? s.slice(1) : s, parts = body.split(".");
    var int = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ",");
    return (neg ? "-" : "") + int + (parts.length > 1 ? "." + parts[1] : "");
  }
  function show(v) {
    var d = $("calcDisp"); d.textContent = fmt(v === undefined ? C.cur : v);
    var len = d.textContent.length; d.style.fontSize = len > 11 ? "clamp(32px,11vw,50px)" : len > 8 ? "clamp(44px,15vw,68px)" : "";
    $("calcClear").textContent = (C.cur !== "0" && !C.fresh) || C.error ? "C" : "AC";
    Array.prototype.forEach.call(document.querySelectorAll("#calcKeys .op"), function (b) { b.classList.toggle("on", C.opActive && b.dataset.k === C.opActive); });
  }
  function digit(k) {
    if (C.error) clearAll();
    if (C.fresh) { C.cur = k === "." ? "0." : k; C.fresh = false; }
    else {
      if (k === "." && C.cur.indexOf(".") >= 0) return;
      if (C.cur.replace(/[-.]/g, "").length >= 9) return;
      C.cur = C.cur === "0" && k !== "." ? k : C.cur === "-0" && k !== "." ? "-" + k : C.cur + k;
    }
    C.opActive = null; show();
  }
  function op(k) {
    if (C.error) return;
    if (C.opActive && C.fresh) { C.tokens[C.tokens.length - 1] = k; C.opActive = k; show(); return; } // change your mind about the operator
    C.tokens.push(parseFloat(C.cur)); C.tokens.push(k);
    C.opActive = k; C.fresh = true;
    // show the running result like iPhone: everything for + and −, the last product for × and ÷
    var t = C.tokens.slice(0, -1), shownVal;
    if (PREC[k] === 1) shownVal = evaluate(t);
    else { var i = t.length - 1; while (i >= 2 && PREC[t[i - 1]] === 2) i -= 2; shownVal = evaluate(t.slice(i)); }
    C.cur = String(shownVal); show(shownVal);
    if (!isFinite(shownVal)) { C.error = true; show(); }
  }
  function equals() {
    if (C.error) return;
    var result;
    if (C.tokens.length) {
      var t = C.tokens.concat([parseFloat(C.cur)]);
      C.lastOp = t[t.length - 2]; C.lastNum = t[t.length - 1];
      result = evaluate(t);
    } else if (C.lastOp) result = round(apply(parseFloat(C.cur), C.lastOp, C.lastNum));
    else return;
    C.tokens = []; C.opActive = null; C.fresh = true;
    if (!isFinite(result)) { C.error = true; show(); return; }
    C.cur = String(result); show();
  }
  function clearAll() { C.cur = "0"; C.tokens = []; C.fresh = true; C.lastOp = null; C.lastNum = null; C.opActive = null; C.error = false; }
  function clearKey() { if ((C.cur !== "0" && !C.fresh) || C.error) { var wasErr = C.error; C.cur = "0"; C.fresh = true; C.error = false; if (wasErr) clearAll(); } else clearAll(); show(); }
  function neg() { if (C.error) return; if (C.fresh && C.opActive) { C.cur = "-0"; C.fresh = false; C.opActive = null; } else C.cur = C.cur.charAt(0) === "-" ? C.cur.slice(1) : "-" + C.cur; show(); }
  function pct() {
    if (C.error) return;
    var v = parseFloat(C.cur), lastOp = C.tokens[C.tokens.length - 1];
    if ((lastOp === "+" || lastOp === "-") && C.tokens.length >= 2) v = evaluate(C.tokens.slice(0, -1)) * v / 100; // 50 + 10% = 55
    else v = v / 100;
    C.cur = String(round(v)); C.fresh = false; C.opActive = null; show();
  }
  function press(k) {
    if (/^[0-9.]$/.test(k)) return digit(k);
    if (PREC[k]) return op(k);
    if (k === "=") return equals();
    if (k === "clear") return clearKey();
    if (k === "neg") return neg();
    if (k === "pct") return pct();
  }
  function init() {
    if (!$("calcKeys")) return;
    $("calcKeys").addEventListener("click", function (e) { var b = e.target.closest("[data-k]"); if (b) press(b.dataset.k); });
    document.addEventListener("keydown", function (e) {
      if ($("view-calc").hidden || (document.activeElement && /INPUT|TEXTAREA/.test(document.activeElement.tagName)) || e.metaKey || e.ctrlKey) return;
      var k = e.key;
      if (k === "Enter") k = "="; else if (k === "Escape") k = "clear"; else if (k === "x" || k === "X") k = "*"; else if (k === ",") k = "."; else if (k === "%") k = "pct";
      else if (k === "Backspace") { if (!C.fresh && C.cur.length > 1) { C.cur = C.cur.slice(0, -1); if (C.cur === "-") C.cur = "0"; } else { C.cur = "0"; } show(); e.preventDefault(); return; }
      if (/^[0-9.]$/.test(k) || PREC[k] || k === "=" || k === "clear" || k === "pct") { press(k); e.preventDefault(); }
    });
    show();
  }
  window.PlayerHubCalc = { press: press, value: function () { return $("calcDisp").textContent; } };
  if ($("calcKeys")) init(); else document.addEventListener("DOMContentLoaded", init);
})();
