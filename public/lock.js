(function () {
  var KEY = "mychat_lock_cfg";
  var ACT = "mychat_last_active";
  var UNL = "mychat_unl";
  var IDLE_OPTIONS = [1, 2, 5, 10, 30];
  var PAGES = ["Site can\u2019t be reached", "No internet", "502 Bad Gateway"];

  var SAD = '<svg width="72" height="72" viewBox="0 0 72 72" fill="none" stroke="#9aa0a6" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><rect x="12" y="8" width="48" height="56" rx="6"/><circle cx="29" cy="30" r="2" fill="#9aa0a6"/><circle cx="43" cy="30" r="2" fill="#9aa0a6"/><path d="M27 48c5-6 13-6 18 0"/></svg>';
  var WIFI = '<svg width="72" height="72" viewBox="0 0 24 24" fill="none" stroke="#9aa0a6" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M2 8.8a15 15 0 0 1 20 0"/><path d="M5 12.4a10 10 0 0 1 14 0"/><path d="M8.5 16a5 5 0 0 1 7 0"/><path d="M12 19.5h.01"/><path d="M3 3l18 18"/></svg>';

  function el(tag, css, html) {
    var e = document.createElement(tag);
    if (css) e.style.cssText = css;
    if (html) e.innerHTML = html;
    return e;
  }
  function T(tag, css, text) {
    var e = el(tag, css);
    e.textContent = text;
    return e;
  }

  /* ---------- saved settings ---------- */
  function tok() {
    try { return localStorage.getItem("mychat_token") || ""; } catch (e) { return ""; }
  }
  function who() {
    try { return localStorage.getItem("mychat_user") || ""; } catch (e) { return ""; }
  }
  function cfgKey() { return KEY + "_" + who(); }
  function load() {
    try {
      var raw = localStorage.getItem(cfgKey());
      if (!raw && who()) {
        var old = localStorage.getItem(KEY);
        if (old) { localStorage.setItem(cfgKey(), old); localStorage.removeItem(KEY); raw = old; }
      }
      var c = JSON.parse(raw || "null");
      if (c && c.spots) {
        // old option "After 5 minutes away" becomes "After no activity" (5 minutes)
        if (c.mode === "five") { c.mode = "idle"; if (!c.idleMin) c.idleMin = 5; }
        return c;
      }
    } catch (e) {}
    return { page: 1, mode: "close", spots: [] };
  }
  function save(c) {
    try { localStorage.setItem(cfgKey(), JSON.stringify(c)); } catch (e) {}
  }
  function needOf(c) {
    var n = c.need;
    if (!n || n === "all") return c.spots.length;
    return Math.max(1, Math.min(Number(n), c.spots.length));
  }
  function idleMin(c) {
    var m = Number(c.idleMin);
    return IDLE_OPTIONS.indexOf(m) >= 0 ? m : 5;
  }

  /* ---------- is the app unlocked right now? ---------- */
  function unlocked() {
    var t = tok();
    var c = load();
    if (!t || c.spots.length === 0) return true;
    try {
      if (c.mode === "close" || c.mode === "leave") return sessionStorage.getItem(UNL) === t;
      if (localStorage.getItem(UNL) !== t) return false;
      if (c.mode === "idle") return Date.now() - Number(localStorage.getItem(ACT) || 0) < idleMin(c) * 60000;
      return true;
    } catch (e) { return true; }
  }
  function markUnlocked() {
    var t = tok();
    try {
      sessionStorage.setItem(UNL, t);
      localStorage.setItem(UNL, t);
      localStorage.setItem(ACT, String(Date.now()));
    } catch (e) {}
  }
  function touch() {
    try { if (unlocked() && tok()) localStorage.setItem(ACT, String(Date.now())); } catch (e) {}
  }

  /* ---------- the fake pages ---------- */
  function build(no) {
    var n = 0;
    var wrap = el("div", "");

    function W(parent, text) {
      text.split(" ").forEach(function (w, i) {
        if (i) parent.appendChild(document.createTextNode(" "));
        var s = T("span", "", w);
        s.setAttribute("data-k", "w" + (n++));
        s.setAttribute("data-l", w);
        parent.appendChild(s);
      });
    }
    function icon(svg) {
      var s = el("span", "display:block;width:72px;height:72px;margin-bottom:20px;line-height:0;", svg);
      s.setAttribute("data-k", "icon");
      s.setAttribute("data-l", "Icon");
      wrap.appendChild(s);
    }
    function P(tag, css, text) {
      var e = el(tag, css);
      W(e, text);
      wrap.appendChild(e);
      return e;
    }
    function list(items) {
      var ul = el("ul", "margin:0 0 16px;padding-left:24px;font-size:15px;line-height:1.7;color:#5f6368;");
      items.forEach(function (t) {
        var li = el("li", "");
        W(li, t);
        ul.appendChild(li);
      });
      wrap.appendChild(ul);
    }

    if (no === 3) {
      wrap.style.cssText = "font-family:'Times New Roman',serif;color:#000;padding:8px;";
      P("h1", "text-align:center;font-size:32px;font-weight:bold;margin:21px 0;", "502 Bad Gateway");
      wrap.appendChild(el("hr", "border:0;border-top:1px solid #999;margin:8px 0;"));
      P("div", "text-align:center;font-size:16px;", "nginx");
      return wrap;
    }

    wrap.style.cssText = "font-family:Roboto,Arial,sans-serif;color:#202124;padding:72px 24px 24px;max-width:600px;margin:0 auto;box-sizing:border-box;";
    if (no === 2) {
      icon(WIFI);
      P("h1", "font-size:24px;font-weight:500;margin:0 0 16px;", "No internet");
      P("p", "font-size:15px;color:#5f6368;margin:0 0 6px;", "Try:");
      list(["Checking the network cables, modem, and router", "Reconnecting to Wi-Fi"]);
      P("p", "font-size:12px;color:#80868b;margin:0;", "ERR_INTERNET_DISCONNECTED");
      return wrap;
    }
    icon(SAD);
    P("h1", "font-size:24px;font-weight:500;margin:0 0 16px;", "This site can\u2019t be reached");
    P("p", "font-size:15px;line-height:1.5;color:#5f6368;margin:0 0 16px;", location.hostname + " took too long to respond.");
    P("p", "font-size:15px;color:#5f6368;margin:0 0 6px;", "Try:");
    list(["Checking the connection", "Checking the proxy and the firewall"]);
    P("p", "font-size:12px;color:#80868b;margin:0 0 24px;", "ERR_CONNECTION_TIMED_OUT");
    var b = el("div", "display:inline-block;background:#1a73e8;color:#fff;padding:10px 20px;border-radius:20px;font-size:14px;font-weight:500;");
    W(b, "Reload");
    wrap.appendChild(b);
    return wrap;
  }

  function overlay(id, z, lock) {
    var o = el("div", "position:fixed;left:0;top:0;right:0;bottom:0;background:#fff;overflow:auto;-webkit-user-select:none;user-select:none;-webkit-touch-callout:none;-webkit-tap-highlight-color:transparent;z-index:" + z + ";" + (lock ? "touch-action:none;" : ""));
    o.id = id;
    o.addEventListener("contextmenu", function (e) { e.preventDefault(); });
    return o;
  }

  function targetOf(root, e) {
    var t = e.target;
    while (t && t !== root) {
      if (t.getAttribute && t.getAttribute("data-k")) return t;
      t = t.parentNode;
    }
    return null;
  }

  /* ---------- the secret taps and holds ---------- */
  function attach(root, spots, need, onProgress, onDone) {
    var done = [], cnt = 0, tapK = null, tapN = 0, tapAt = 0, down = null, timers = [];
    function clr() { timers.forEach(clearTimeout); timers = []; }
    function mark(i) {
      if (done[i]) return;
      done[i] = true;
      cnt++;
      if (onProgress) onProgress(cnt, need);
      if (cnt >= need) onDone();
    }
    function onDown(e) {
      clr();
      var t = targetOf(root, e);
      down = t ? { k: t.getAttribute("data-k"), at: Date.now() } : null;
      if (!down) return;
      spots.forEach(function (s, i) {
        if (s.m === "hold" && s.k === down.k) {
          timers.push(setTimeout(function () { mark(i); }, s.n * 1000));
        }
      });
    }
    function onUp(e) {
      clr();
      var d = down;
      down = null;
      if (!d || e.type !== "pointerup") return;
      var now = Date.now();
      if (now - d.at >= 500) return;
      if (d.k !== tapK || now - tapAt > 1500) tapN = 0;
      tapK = d.k;
      tapAt = now;
      tapN++;
      spots.forEach(function (s, i) {
        if (s.m === "tap" && s.k === d.k && s.n === tapN) mark(i);
      });
    }
    root.addEventListener("pointerdown", onDown);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return function detach() {
      clr();
      root.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
  }

  /* ---------- the real lock ---------- */
  function showLock() {
    if (document.getElementById("mclock")) return;
    var c = load();
    if (!c.spots.length) return;
    var ov = overlay("mclock", 2147483000, true);
    ov.appendChild(build(c.page));
    document.documentElement.appendChild(ov);
    var detach = attach(ov, c.spots, needOf(c), null, function () {
      detach();
      markUnlocked();
      ov.remove();
    });
  }

  /* ---------- Setup screen ---------- */
  function openSetup() {
    if (document.getElementById("mcsetup")) return;
    var c = load();
    var sel = null, m = "tap", num = 1, note = "", root = null;

    var ov = overlay("mcsetup", 2147483100, false);
    var wide = window.matchMedia("(min-width: 700px)").matches;
    ov.style.overflow = "hidden";
    ov.style.display = "flex";
    ov.style.flexDirection = wide ? "row" : "column";
    var panel = el("div", "box-sizing:border-box;flex:none;overflow:auto;background:#fff;padding:14px 16px;font:15px Arial,sans-serif;color:#1c2a21;display:flex;flex-direction:column;gap:14px;" +
      (wide ? "width:50%;height:100%;" : "width:100%;height:50%;"));
    var bar = el("div", "flex:none;background:#9fc7ab;position:relative;touch-action:none;" +
      (wide ? "cursor:col-resize;width:10px;height:100%;" : "cursor:row-resize;height:10px;width:100%;"));
    bar.appendChild(el("div", "position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);background:#1f5a36;border-radius:3px;" +
      (wide ? "width:4px;height:40px;" : "width:40px;height:4px;")));
    var holder = el("div", "box-sizing:border-box;flex:1;min-width:0;min-height:0;overflow:auto;background:#fff;");
    ov.appendChild(panel);
    ov.appendChild(bar);
    ov.appendChild(holder);
    bar.addEventListener("pointerdown", function (e) {
      e.preventDefault();
      try { bar.setPointerCapture(e.pointerId); } catch (x) {}
      function move(ev) {
        var r = ov.getBoundingClientRect();
        var p = wide ? (ev.clientX - r.left) / r.width : (ev.clientY - r.top) / r.height;
        p = Math.max(0.2, Math.min(0.8, p));
        if (wide) panel.style.width = (p * 100) + "%";
        else panel.style.height = (p * 100) + "%";
      }
      function stop() {
        bar.removeEventListener("pointermove", move);
        bar.removeEventListener("pointerup", stop);
        bar.removeEventListener("pointercancel", stop);
      }
      bar.addEventListener("pointermove", move);
      bar.addEventListener("pointerup", stop);
      bar.addEventListener("pointercancel", stop);
    });
    document.documentElement.appendChild(ov);

    function btn(text, css, fn) {
      var b = T("button", "border:none;border-radius:16px;padding:8px 14px;font-size:14px;cursor:pointer;" + css, text);
      b.type = "button";
      b.onclick = fn;
      return b;
    }
    var ON = "background:#4caf7a;color:#fff;";
    var OFF = "background:#eaf7ee;color:#1f5a36;";

    function marks() {
      if (!root) return;
      var keys = {};
      c.spots.forEach(function (s) { keys[s.k] = 1; });
      var all = root.querySelectorAll("[data-k]");
      for (var i = 0; i < all.length; i++) {
        var t = all[i];
        var k = t.getAttribute("data-k");
        t.style.borderRadius = "3px";
        t.style.outline = "1px dashed #c9d3cc";
        t.style.background = (sel && sel.k === k) ? "#ffe08a" : (keys[k] ? "#c8f0d4" : "");
      }
    }
    function drawPage() {
      holder.innerHTML = "";
      root = build(c.page);
      holder.appendChild(root);
      root.addEventListener("click", function (e) {
        var t = targetOf(root, e);
        if (!t) return;
        sel = { k: t.getAttribute("data-k"), l: t.getAttribute("data-l") };
        marks();
        drawPanel();
      });
      marks();
    }

    function drawPanel() {
      panel.innerHTML = "";
      if (m === "hold" && num > 5) num = 5;

      var hd = el("div", "display:flex;align-items:center;gap:10px;margin-bottom:10px;");
      hd.appendChild(btn("\u2190 Back", "background:#eaf7ee;color:#1f5a36;", function () { ov.remove(); }));
      hd.appendChild(T("b", "font-size:16px;color:#1f5a36;", "Hidden lock setup"));
      panel.appendChild(hd);

      var r1 = el("div", "display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-bottom:8px;");
      r1.appendChild(T("b", "", "Page:"));
      PAGES.forEach(function (name, i) {
        r1.appendChild(btn(name, c.page === i + 1 ? ON : OFF, function () {
          if (c.page === i + 1) return;
          if (c.spots.length && !confirm("Changing the page clears all spots. Continue?")) return;
          c.page = i + 1;
          c.spots = [];
          sel = null;
          save(c);
          drawPage();
          drawPanel();
        }));
      });
      panel.appendChild(r1);

      panel.appendChild(T("div", "margin-bottom:8px;color:#3f7a57;", sel ? "Selected: " + sel.l : "Tap a word or the icon on the page above"));

      var r3 = el("div", "display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-bottom:8px;");
      r3.appendChild(btn("Tap", m === "tap" ? ON : OFF, function () { m = "tap"; drawPanel(); }));
      r3.appendChild(btn("Hold", m === "hold" ? ON : OFF, function () { m = "hold"; drawPanel(); }));
      var s = el("select", "padding:8px;border:1px solid #d5ded5;border-radius:10px;font-size:14px;");
      var max = m === "tap" ? 7 : 5;
      for (var i = 1; i <= max; i++) {
        var o = document.createElement("option");
        o.value = String(i);
        o.textContent = String(i);
        s.appendChild(o);
      }
      s.value = String(num);
      s.onchange = function () { num = Number(s.value); };
      r3.appendChild(s);
      r3.appendChild(T("span", "", m === "tap" ? "times" : "seconds"));
      r3.appendChild(btn("Add spot", "background:#1f5a36;color:#fff;", function () {
        if (!sel) { note = "Select a word or the icon first"; drawPanel(); return; }
        var dup = c.spots.some(function (x) { return x.k === sel.k && x.m === m && x.n === num; });
        if (dup) { note = "This spot is already added"; drawPanel(); return; }
        c.spots.push({ k: sel.k, l: sel.l, m: m, n: num });
        markUnlocked();
        save(c);
        marks();
        drawPanel();
      }));
      panel.appendChild(r3);

      if (note) {
        panel.appendChild(T("div", "color:#b3402f;margin-bottom:8px;", note));
        note = "";
      }

      var r4 = el("div", "display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px;");
      if (!c.spots.length) r4.appendChild(T("span", "color:#6b7b71;", "No spots yet. Lock stays off until you add one."));
      c.spots.forEach(function (sp, idx) {
        var label = sp.l + " - " + (sp.m === "tap" ? sp.n + (sp.n > 1 ? " taps" : " tap") : sp.n + " sec hold") + "  \u2715";
        r4.appendChild(btn(label, "background:#f1f5f1;color:#1c2a21;", function () {
          c.spots.splice(idx, 1);
          save(c);
          marks();
          drawPanel();
        }));
      });
      panel.appendChild(r4);

      var r5 = el("div", "display:flex;gap:8px;");
      r5.appendChild(btn("Test lock", "background:#e8f0fe;color:#1a56c4;", testLock));
      r5.appendChild(btn("Done", "background:#4caf7a;color:#fff;", function () { ov.remove(); }));
      panel.appendChild(r5);
    }

    function testLock() {
      if (!c.spots.length) { note = "Add a spot first"; drawPanel(); return; }
      var t = overlay("mctest", 2147483300, true);
      t.appendChild(build(c.page));
      var bar = el("div", "position:fixed;left:0;right:0;bottom:0;background:#1f5a36;color:#fff;padding:10px 12px;font:13px Arial,sans-serif;display:flex;gap:10px;align-items:center;z-index:2147483400;");
      var status = T("span", "flex:1;", "Test: 0/" + needOf(c) + " done");
      var exit = T("button", "border:none;border-radius:14px;padding:6px 14px;background:#fff;color:#1f5a36;font-size:13px;cursor:pointer;", "Exit");
      exit.type = "button";
      bar.appendChild(status);
      bar.appendChild(exit);
      t.appendChild(bar);
      document.documentElement.appendChild(t);
      var detach = attach(t, c.spots, needOf(c), function (n, total) {
        status.textContent = "Test: " + n + "/" + total + " done";
      }, function () {
        detach();
        status.textContent = "Unlocked \u2713";
        setTimeout(function () { t.remove(); }, 1200);
      });
      exit.onclick = function () { detach(); t.remove(); };
    }

    drawPage();
    drawPanel();
  }

  window.MyChatLock = {
    openSetup: openSetup,
    getMode: function () { return load().mode; },
    setMode: function (v) {
      var c = load();
      c.mode = v;
      save(c);
      markUnlocked();
    },
    getIdle: function () { return idleMin(load()); },
    setIdle: function (v) {
      var c = load();
      c.idleMin = Number(v);
      save(c);
      markUnlocked();
    },
        count: function () { return load().spots.length; },
    lockNow: function () {
      if (load().spots.length === 0) return false;
      try { sessionStorage.removeItem(UNL); localStorage.removeItem(UNL); } catch (e) {}
      showLock();
      return true;
    },
    clear: function () {
      try {
        localStorage.removeItem(cfgKey());
        localStorage.removeItem(UNL);
        localStorage.removeItem(ACT);
        sessionStorage.removeItem(UNL);
      } catch (e) {}
    },
    getNeed: function () { return load().need || "all"; },
    setNeed: function (v) {
      var c = load();
      c.need = v;
      save(c);
      markUnlocked();
    }
  };

  /* ---------- start ---------- */
  if (location.search.indexOf("lock=1") >= 0) {
    if (load().spots.length) {
      try { sessionStorage.removeItem(UNL); localStorage.removeItem(UNL); } catch (e) {}
    }
    try { history.replaceState(null, "", location.pathname); } catch (e) {}
  }
  if (!unlocked()) showLock();

  /* ---------- watching your activity (counts the idle time) ---------- */
  var lastAct = 0;
  function onActivity() {
    var now = Date.now();
    if (now - lastAct < 1000) return;
    lastAct = now;
    if (!tok()) return;
    if (unlocked()) touch(); else showLock();
  }
  ["pointerdown", "touchstart", "keydown", "scroll", "wheel", "mousemove"].forEach(function (name) {
    window.addEventListener(name, onActivity, { capture: true, passive: true });
  });

  if (window.self === window.top) {
    // every few seconds: lock if the idle time is over
    setInterval(function () {
      if (document.hidden) return;
      if (!unlocked()) showLock();
    }, 3000);

        var leaveTimer = null;
    document.addEventListener("visibilitychange", function () {
      if (document.hidden) {
        var c = load();
        if (c.spots.length && c.mode === "leave") {
          clearTimeout(leaveTimer);
          leaveTimer = setTimeout(function () {
            if (document.hidden) {
              try { sessionStorage.removeItem(UNL); localStorage.removeItem(UNL); } catch (e) {}
              showLock();
            }
          }, 400);
        } else {
          touch();
        }
        return;
      }
      clearTimeout(leaveTimer);
      if (!unlocked()) showLock(); else touch();
    });
    window.addEventListener("pageshow", function (ev) {
      if (ev.persisted && !unlocked()) showLock();
    });
  }
})();
