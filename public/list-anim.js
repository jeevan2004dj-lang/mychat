/* chat list: lift, glide and light green fade */
(function () {
  var box = document.getElementById("list");
  if (!box || !box.animate) return;
  var STORE = "mychat_order_" + (localStorage.getItem("mychat_user") || "");
  var seen = {}, live = {};
  try { seen = JSON.parse(sessionStorage.getItem(STORE)) || {}; } catch (e) {}

  function hash(s) { var h = 0, i; for (i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return h; }
  function text(row, sel) { var n = row.querySelector(sel); return n ? n.textContent : ""; }
  function solid(n) {
    for (; n; n = n.parentElement) {
      var c = getComputedStyle(n).backgroundColor;
      if (c !== "transparent" && c !== "rgba(0, 0, 0, 0)") return c;
    }
    return "#fff";
  }

  function move(row, m, age) {
    var from = "translateY(" + m.d + "px)", frames;
    row.style.position = "relative";
    row.style.zIndex = m.lift ? "2" : "1";
    if (m.lift) {
      var bg = solid(box);
      frames = [
        { transform: from, backgroundColor: bg },
        { transform: from + " scale(1.04)", backgroundColor: bg, offset: 0.2 },
        { transform: "translateY(0) scale(1.04)", backgroundColor: bg, offset: 0.8 },
        { transform: "none", backgroundColor: bg }
      ];
    } else {
      frames = [{ transform: from }, { transform: from, offset: 0.2 }, { transform: "none", offset: 0.8 }, { transform: "none" }];
    }
    if (age < 700) row.animate(frames, { duration: 700, easing: "ease-in-out" }).currentTime = age;
    if (m.lift) {
      var g = document.createElement("span");
      g.style.cssText = "position:absolute;inset:0;background:rgba(144,238,144,.3);opacity:0;pointer-events:none;border-radius:inherit";
      row.appendChild(g);
      var a = g.animate([{ opacity: 1 }, { opacity: 1, offset: 0.25 }, { opacity: 0 }], { duration: 2800, easing: "ease-out" });
      a.currentTime = age;
      a.onfinish = function () { g.remove(); };
    }
  }

  function paint() {
    // wait while a chat page covers the list (mobile)
    if (document.hidden || window.MCPG || !box.offsetParent) return;
    var now = {}, rows = [], moved = false, t = Date.now();
    Array.prototype.forEach.call(box.querySelectorAll(".row:not(.startrow)"), function (row) {
      var key = text(row, ".name");
      if (!key || !row.offsetHeight) return;
      var cur = { y: row.offsetTop, h: hash(text(row, ".last") + "|" + text(row, ".time")) };
      var old = seen[key];
      var up = !!old && cur.y < old.y && cur.h !== old.h;
      if (up) moved = true;
      now[key] = cur;
      rows.push({ row: row, key: key, d: old ? old.y - cur.y : 0, up: up });
    });
    if (!rows.length) return;
    var calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    rows.forEach(function (r) {
      if (moved && !calm && r.d) live[r.key] = { d: r.d, lift: r.up, start: t };
      var m = live[r.key];
      if (!m || r.row.dataset.anim === String(m.start)) return;
      var age = t - m.start;
      if (age >= (m.lift ? 2800 : 700)) { delete live[r.key]; return; }
      r.row.dataset.anim = m.start;
      move(r.row, m, age);
    });
    seen = now;
    try { sessionStorage.setItem(STORE, JSON.stringify(seen)); } catch (e) {}
  }

  new MutationObserver(paint).observe(box, { childList: true });
  // play it when the chat page closes and the list is seen again
  new MutationObserver(function () { if (!window.MCPG) requestAnimationFrame(paint); }).observe(document.body, { childList: true });
  document.addEventListener("visibilitychange", paint);
})();
