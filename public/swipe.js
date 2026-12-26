// Tabs: Chats | Status | Entertainment | Tasks
// Phone: the bottom bar stays fixed, only the page slides.
(function () {
  if (window.self !== window.top) return;

  var PAGES = ["index.html", "status.html", "entertainment.html", "tasks.html", "jobs.html"];
  var name = location.pathname.split("/").pop() || "index.html";
  var here = PAGES.indexOf(name);
  if (here < 0) here = PAGES.indexOf(name + ".html");
  if (here < 0) return;
  if (window.innerWidth >= 900) return; // laptop stays as before

  var SKIP = "input, textarea, select, iframe, video, .fab, .searchfab, #ov, .ckw, " +
    "#shorts, #player, .cp-panel, .avview, #impPop, .st-comp, .sv, .st-sheet-ov, " +
        "#avCard, #mclock, #mcpin, .jov";
  // when one of these is open, the bottom bar hides
  var FULL = ".sv, .st-comp, .au-page, .st-sheet-ov, .ck-ov, #player, #shorts, " +
    ".cp-panel, .cp-sheet, .cp-pg, .cp-warn, #ov, .ckw";
  var BARS = ".gbar, .st-gbar, .en-gbar";

  function tabUrl(i) {
    return i === 0 ? "index.html" : "index.html?tab=" + PAGES[i].replace(".html", "");
  }

  function addSwipe(win, canSwipe, move, drag) {
    var doc = win.document, sx = 0, sy = 0, on = false, lock = "", dx = 0;
    var speed = 0, last = 0, frame = 0;
    function blocked(el) {
      if (!canSwipe()) return true;
      if (doc.documentElement.classList.contains("cp-open")) return true;
      var sel = doc.getElementById("selbar");
      if (sel && sel.style.display === "flex") return true;
      if (!el || !el.closest || el.closest(SKIP)) return true;
      // rows that scroll sideways keep their own swipe
      while (el && el !== doc.body) {
        if (el.scrollWidth > el.clientWidth + 4) {
          var o = win.getComputedStyle(el).overflowX;
          if (o === "auto" || o === "scroll") return true;
        }
        el = el.parentElement;
      }
      return false;
    }
    function stop(ok) {
      if (!on) return;
      on = false;
      if (lock !== "x") return;
      if (frame) { cancelAnimationFrame(frame); frame = 0; if (drag) drag.move(dx); }
      if (Date.now() - last > 80) speed = 0; // finger stopped before lifting
      if (drag) drag.end(dx, ok, speed);
      else if (ok && (Math.abs(dx) >= 70 || (Math.abs(speed) > 0.3 && Math.abs(dx) > 20))) move(dx < 0 ? 1 : -1);
    }
    doc.addEventListener("touchstart", function (e) {
      if (e.touches.length !== 1) { stop(false); return; }
      on = false;
      var t = e.touches[0];
      if (t.clientX < 24 || t.clientX > win.innerWidth - 24) return;
      if (blocked(e.target)) return;
      sx = t.screenX; sy = t.screenY; on = true; lock = ""; dx = 0;
      speed = 0; last = Date.now();
    }, { passive: true });
    doc.addEventListener("touchmove", function (e) {
      if (!on) return;
      var t = e.touches[0];
      var x = t.screenX - sx, y = t.screenY - sy;
      if (!lock) {
        if (Math.abs(x) < 4 && Math.abs(y) < 4) return;
        lock = Math.abs(x) > Math.abs(y) ? "x" : "y";
      if (lock === "y") { on = false; return; }
sx = t.screenX; x = 0; // page starts exactly under the finger, no jump
      }
      var now = Date.now();
      if (now > last) { speed = (x - dx) / (now - last); last = now; }
      dx = x;
      if (drag) {
        if (e.cancelable) e.preventDefault();
        if (!frame) frame = requestAnimationFrame(function () { frame = 0; drag.move(dx); });
      }
    }, { passive: false });
    doc.addEventListener("touchcancel", function () { stop(false); }, { passive: true });
    doc.addEventListener("touchend", function () { stop(true); }, { passive: true });
  }

  /* ---------- a tab page opened directly (not from the home page) ---------- */
  if (here !== 0) {
    var own = document.querySelector(BARS);
    if (own) own.addEventListener("click", function (e) {
      var b = e.target.closest("button");
      if (!b) return;
      var i = Array.prototype.indexOf.call(own.querySelectorAll("button"), b);
      if (i < 0 || i === here || i >= PAGES.length) return;
      e.preventDefault();
      e.stopPropagation();
      location.href = tabUrl(i);
    }, true);
    addSwipe(window, function () { return true; }, function (step) {
      var n = here + step;
      if (n >= 0 && n < PAGES.length) location.href = tabUrl(n);
    });
    return;
  }

  /* ---------- home page: holds all the tabs ---------- */
  var bar = document.getElementById("gbar");
  var shell = document.getElementById("shell");
  if (!bar || !shell) return;

  var css = document.createElement("style");
  css.textContent =
    "html,body{overflow:hidden}" +
    "#gbar{position:fixed;left:0;right:0;bottom:0;z-index:9}" +
    "html.mc-full #gbar{display:none!important}" +
    "#mcTabs{position:fixed;left:0;right:0;top:0;bottom:0;z-index:8;pointer-events:none;overflow:hidden}" +
    "#mcTabs iframe{position:absolute;left:0;top:0;width:100%;height:100%;border:0;background:var(--bg,#fff);visibility:hidden;pointer-events:none;will-change:transform}";
  document.head.appendChild(css);
  var box = document.createElement("div");
  box.id = "mcTabs";
  document.body.appendChild(box);
  document.body.appendChild(bar); // outside the page, so it never slides

  var cur = 0, frames = {}, barH = 0, ignorePop = 0;
  var buttons = bar.querySelectorAll("button");

  function doc(i) {
    try { return frames[i].contentDocument; } catch (e) { return null; }
  }
  function fileOf(win) {
    return win.location.pathname.split("/").pop() || "index.html";
  }
  function isFull(i) {
    var d = i && frames[i] ? doc(i) : null;
    if (!d || !d.body) return false;
    var w = frames[i].contentWindow;
    if (fileOf(w).indexOf("status-privacy") === 0) return true;
    var all = d.querySelectorAll(FULL);
    for (var k = 0; k < all.length; k++) {
      if (w.getComputedStyle(all[k]).display !== "none") return true;
    }
    return false;
  }

  function layout() {
    var vv = window.visualViewport;
    var kb = !!vv && window.innerHeight - vv.height - vv.offsetTop > 100;
    var full = isFull(cur);
    document.documentElement.classList.toggle("mc-full", full || (kb && cur !== 0));
    if (!full && !kb && bar.offsetHeight) barH = bar.offsetHeight;
    if (kb && cur !== 0) {
      box.style.top = vv.offsetTop + "px";
      box.style.height = vv.height + "px";
      box.style.bottom = "auto";
    } else {
      box.style.top = "0px";
      box.style.height = "auto";
      box.style.bottom = (full ? 0 : (barH || 57)) + "px";
    }
  }

  function drop(i) {
    if (!frames[i]) return;
    frames[i].remove();
    delete frames[i];
  }

  function setup(i) {
    var f = frames[i];
    if (!f) return;
    var w, d, file;
    try { w = f.contentWindow; d = w.document; file = fileOf(w); } catch (e) { return; }
    if (w.location.href === "about:blank") return;
    if (file.indexOf("status-privacy") === 0) { if (cur !== i) f.src = PAGES[i]; return; }
    if (file === "index.html") { if (cur === i) show(0); drop(i); return; }
    if (file !== PAGES[i] && file + ".html" !== PAGES[i]) { location.href = w.location.href; return; }

    var s = d.createElement("style");
      s.textContent = BARS + "{display:none!important}.jpick{bottom:16px!important}";
    d.head.appendChild(s);

    // the page's own back arrow goes to Chats
       d.addEventListener("click", function (e) {
      if (!e.target.closest(".back, #back, #backBtn, [aria-label='Back']")) return;
         var jsw = i === 4 && d.getElementById("jsw");
      if (jsw && jsw.style.display === "none") return;
      e.preventDefault();
      e.stopPropagation();
      goTab(0);
    }, true);

    addSwipe(w, function () { return cur === i && !isFull(i); }, null, drag);
  }

  function makeFrame(i) {
    if (frames[i]) return frames[i];
    var f = document.createElement("iframe");
    f.title = PAGES[i];
    f.setAttribute("allow", "camera; microphone; autoplay; fullscreen; geolocation; clipboard-write; web-share; encrypted-media");
    f.setAttribute("allowfullscreen", "");
    f.onload = function () { setup(i); };
    f.src = PAGES[i]; // set before adding, so no extra Back step
    frames[i] = f;
    box.appendChild(f);
    return f;
  }

  function pause(i) {
    if (i !== 2 || !frames[i]) return;
    var w = frames[i].contentWindow;
    try { if (w.homePlayer) w.homePlayer.pauseVideo(); } catch (e) {}
    try { if (w.cur && w.cur.player) w.cur.player.pauseVideo(); } catch (e) {}
  }

  var glide = 0; // how long the finish takes after a swipe
  function slide(el, from, to) {
    if (!el || !el.animate) return null;
    return el.animate(
      [{ transform: "translateX(" + from + "%)" }, { transform: "translateX(" + to + "%)" }],
      { duration: glide || 240, easing: "cubic-bezier(.2,.7,.3,1)" });
  }

    function show(n, p) {
    if (n === cur) return;
    p = p || 0; // how far the finger already moved (%)
    var old = cur, dir = n > old ? 1 : -1;
    cur = n;
    [].forEach.call(document.querySelectorAll(".menu.open"), function (m) { m.classList.remove("open"); });
    pause(old);
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();

    var inEl = n ? makeFrame(n) : shell;
          if (n) { try { if (fileOf(inEl.contentWindow).indexOf("status-privacy") === 0) inEl.src = PAGES[n]; } catch (e) {} }
    var outEl = old ? frames[old] : shell;
    if (n) {
      inEl.style.visibility = "visible";
      inEl.style.pointerEvents = "auto";
    }
    for (var k = 0; k < buttons.length; k++) buttons[k].classList.toggle("on", k === n);
    layout();

    inEl.style.transform = "";
    if (outEl) outEl.style.transform = "";
    slide(inEl, dir * 100 + p, 0);
    if (old && outEl) outEl.style.pointerEvents = "none";
    var a = slide(outEl, p, -dir * 100);
    function hide() {
      if (old && frames[old] && cur !== old) frames[old].style.visibility = "hidden";
    }
    if (a) a.onfinish = hide; else hide();
  }

  // a tap or swipe by the person
  function goTab(n, p) {
    if (n < 0 || n >= PAGES.length || n === cur) return;
    var onTab = history.state && history.state.mcTab;
    if (n === 0) {
      show(0, p);
      if (onTab) { ignorePop = Date.now() + 600; history.back(); }
      return;
    }
    try {
      if (onTab) history.replaceState({ mcTab: n }, "");
      else history.pushState({ mcTab: n }, "");
    } catch (e) {}
    show(n, p);
  }

  // page follows the finger
  var peek = -1;
  function pageEl(i) { return i ? frames[i] : shell; }
  function unpeek(i) {
    var el = pageEl(i);
    if (!el) return;
    el.style.transform = "";
    if (i && i !== cur) el.style.visibility = "hidden";
  }
  function dragMove(dx) {
    var n = cur + (dx < 0 ? 1 : -1);
    if (n < 0 || n >= PAGES.length) { n = -1; dx = 0; }
    if (peek > -1 && peek !== n) unpeek(peek);
    peek = n;
    if (n > -1) {
      var el = n ? makeFrame(n) : shell;
      if (n) el.style.visibility = "visible";
      var w = n > cur ? window.innerWidth : -window.innerWidth;
      el.style.transform = "translateX(" + (dx + w) + "px)";
    }
    pageEl(cur).style.transform = "translateX(" + dx + "px)";
  }
   function dragEnd(dx, ok, speed) {
    var n = peek;
    peek = -1;
    if (n < 0) { pageEl(cur).style.transform = ""; return; }
    var W = window.innerWidth, dir = n > cur ? 1 : -1;
    var moved = -dx * dir, p = dx / W * 100, fast = -speed * dir;
    var yes = ok && moved > 0 && fast > -0.2 && (moved > W / 4 || (fast > 0.3 && moved > 20));
    if (yes) {
      // a faster finger gives a faster glide
      glide = Math.max(140, Math.min(300, (W - moved) / Math.max(fast, 0.5) * 1.5));
      goTab(n, p);
      glide = 0;
      return;
    }
    var here = pageEl(cur), other = pageEl(n);
    here.style.transform = "";
    slide(here, p, 0);
    other.style.transform = "translateX(" + dir * 100 + "%)";
    var a = slide(other, dir * 100 + p, dir * 100);
    function done() { if (cur !== n && peek !== n) unpeek(n); }
    if (a) a.onfinish = done; else done();
  }
  var drag = { move: dragMove, end: dragEnd };

  // phone Back button: go to Chats first
  window.addEventListener("popstate", function (e) {
    if (Date.now() < ignorePop) { ignorePop = 0; return; }
    show(e.state && e.state.mcTab ? e.state.mcTab : 0);
  });

  // Back button in the Android app
  var homeBack = window.__mcBack;
  window.__mcBack = function () {
    if (!cur) return homeBack ? homeBack() : "exit";
    var w = frames[cur] && frames[cur].contentWindow;
   if (w && w.__mcBack && (cur === 3 || cur === 4 || isFull(cur))) {
  var r = w.__mcBack();
  if (r !== "root") return r;
  goTab(0);
  return "handled";
}
    if (w && isFull(cur)) { w.history.back(); return "handled"; }
    goTab(0);
    return "handled";
  };

  bar.addEventListener("click", function (e) {
      if (e.target.closest("button") && Array.prototype.indexOf.call(buttons, e.target.closest("button")) >= PAGES.length) return;
    var b = e.target.closest("button");
    if (!b) return;
    e.preventDefault();
    e.stopPropagation();
    goTab(Array.prototype.indexOf.call(buttons, b));
  }, true);

  addSwipe(window, function () { return cur === 0; }, null, drag);

  window.addEventListener("resize", layout);
  if (window.visualViewport) {
    window.visualViewport.addEventListener("resize", layout);
    window.visualViewport.addEventListener("scroll", layout);
  }
  setInterval(function () { if (cur) layout(); }, 250);
  layout();

  // open a tab asked for by the address, or the one open before a reload
  var asked = /[?&]tab=(status|entertainment|tasks|jobs)\b/.exec(location.search);
  if (asked) {
    try { history.replaceState(null, "", location.pathname); } catch (e) {}
    goTab(PAGES.indexOf(asked[1] + ".html"));
  } else if (history.state && history.state.mcTab) {
    show(history.state.mcTab);
  }

  // load Status and Tasks quietly, so they open fast
  // (Entertainment loads on first tap, to save the YouTube limit)
  setTimeout(function () { makeFrame(1); }, 2500);
  setTimeout(function () { makeFrame(3); }, 4000);
})();
