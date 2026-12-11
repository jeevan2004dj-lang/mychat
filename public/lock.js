(function () {
  var KEY = "mychat_lock_cfg";
  var ACT = "mychat_last_active";
  var UNL = "mychat_unl";
  var IDLE_OPTIONS = [1, 2, 5, 10, 30];
  var PAGES = [
    "Site can\u2019t be reached",
    "No internet",
    "502 Bad Gateway",
    "Deceptive site ahead",
    "Connection not private",
    "May charge you money"
  ];
  var TIMER_SECONDS = 10;

  var SAD = '<svg width="72" height="72" viewBox="0 0 72 72" fill="none" stroke="#9aa0a6" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><rect x="12" y="8" width="48" height="56" rx="6"/><circle cx="29" cy="30" r="2" fill="#9aa0a6"/><circle cx="43" cy="30" r="2" fill="#9aa0a6"/><path d="M27 48c5-6 13-6 18 0"/></svg>';
  var WIFI = '<svg width="72" height="72" viewBox="0 0 24 24" fill="none" stroke="#9aa0a6" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M2 8.8a15 15 0 0 1 20 0"/><path d="M5 12.4a10 10 0 0 1 14 0"/><path d="M8.5 16a5 5 0 0 1 7 0"/><path d="M12 19.5h.01"/><path d="M3 3l18 18"/></svg>';
  var TRI_RED = '<svg width="72" height="72" viewBox="0 0 24 24"><path d="M12 3.5 2.6 19.8h18.8L12 3.5z" fill="#d93025" stroke="#d93025" stroke-width="1.6" stroke-linejoin="round"/><path d="M12 9.5v4.5" stroke="#fff" stroke-width="2.2" stroke-linecap="round" fill="none"/><path d="M12 17h.01" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/></svg>';
  var TRI_WHITE = '<svg width="72" height="72" viewBox="0 0 24 24"><path d="M12 3.5 2.6 19.8h18.8L12 3.5z" fill="#fff" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/><path d="M12 9.5v4.5" stroke="#d93025" stroke-width="2.2" stroke-linecap="round" fill="none"/><path d="M12 17h.01" stroke="#d93025" stroke-width="2.4" stroke-linecap="round"/></svg>';

  function bulb(color) {
    return '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="' + color + '" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-4 10.5c.8.8 1 1.5 1 2.5h6c0-1 .2-1.7 1-2.5A6 6 0 0 0 12 3z"/></svg>';
  }
  function bgOf(no) {
    return no === 4 ? "#d93025" : "#fff";
  }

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
    try { if (allOk() && tok()) localStorage.setItem(ACT, String(Date.now())); } catch (e) {}
  }

  /* ---------- PIN lock, icon lock, order ---------- */
  var PUNL = "mychat_unl_pin";
  var DISG = "mychat_disg_ls";
  var SDISG = "mychat_disg_ok";
  function ls(k) { try { return localStorage.getItem(k) || ""; } catch (e) { return ""; } }
  function isTop() { return window.self === window.top; }
  function onFake() { return /\/(weather|calc)\.html$/.test(location.pathname); }
  function pinOn() { return ls("mychat_pin_on_" + who()) === "1"; }
  function pinKind() { return ls("mychat_pin_kind_" + who()) || "num"; }
  function iconPage() {
    if (ls("mychat_icon_lock") !== "1") return "";
    var n = ls("mychat_icon").toLowerCase();
    if (n.indexOf("calc") >= 0 && ls("mychat_calc_secret")) return "/calc.html";
    if (n.indexOf("weather") >= 0 && ls("mychat_weather_secret")) return "/weather.html";
    return "";
  }
  function tokOk(key) {
    var t = tok(), c = load();
    try {
      if (c.mode === "close" || c.mode === "leave") return sessionStorage.getItem(key) === t;
      if (localStorage.getItem(key) !== t) return false;
      if (c.mode === "idle") return Date.now() - Number(localStorage.getItem(ACT) || 0) < idleMin(c) * 60000;
      return true;
    } catch (e) { return true; }
  }
  function pinUnlocked() { return !isTop() || onFake() || !tok() || !pinOn() || tokOk(PUNL); }
  function iconUnlocked() {
    if (!isTop() || onFake() || !tok() || !iconPage()) return true;
    var t = tok(), c = load();
    try {
      var sv = sessionStorage.getItem(SDISG) === "1";
      if (c.mode === "close" || c.mode === "leave") return sv;
      if (sv) {
        localStorage.setItem(DISG, t);
        localStorage.setItem(ACT, String(Date.now()));
        sessionStorage.removeItem(SDISG);
      }
      if (localStorage.getItem(DISG) !== t) return false;
      if (c.mode === "idle") return Date.now() - Number(localStorage.getItem(ACT) || 0) < idleMin(c) * 60000;
      return true;
    } catch (e) { return true; }
  }
  function anyLockOn() { return load().spots.length > 0 || (!!tok() && pinOn()) || !!iconPage(); }
  function allOk() { return unlocked() && pinUnlocked() && iconUnlocked(); }
  function clearAllUnl() {
    try {
      sessionStorage.removeItem(UNL); localStorage.removeItem(UNL);
      sessionStorage.removeItem(PUNL); localStorage.removeItem(PUNL);
      sessionStorage.removeItem(SDISG); localStorage.removeItem(DISG);
    } catch (e) {}
  }
  function markAll() {
    var t = tok();
    try {
      sessionStorage.setItem(UNL, t); localStorage.setItem(UNL, t);
      sessionStorage.setItem(PUNL, t); localStorage.setItem(PUNL, t);
      sessionStorage.setItem(SDISG, "1"); localStorage.setItem(DISG, t);
      localStorage.setItem(ACT, String(Date.now()));
    } catch (e) {}
  }
  function markPinOk() {
    var t = tok();
    try {
      sessionStorage.setItem(PUNL, t); localStorage.setItem(PUNL, t);
      localStorage.setItem(ACT, String(Date.now()));
    } catch (e) {}
  }
  /* shows the first lock that is still closed, in the order the user chose */
  function gate() {
    if (!tok() || onFake()) return;
    var order = ["pin", "icon", "dummy"];
    var first = ls("mychat_lock_first");
    var i = order.indexOf(first);
    if (i > 0) { order.splice(i, 1); order.unshift(first); }
    for (var k = 0; k < order.length; k++) {
      var s = order[k];
      if (s === "pin" && !pinUnlocked()) { showPin(); return; }
      if (s === "icon" && !iconUnlocked()) { location.replace(iconPage()); return; }
      if (s === "dummy" && !unlocked()) { showLock(); return; }
    }
  }
  function lapi(method, url, body) {
    return fetch(url, {
      method: method,
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + tok() },
      body: body ? JSON.stringify(body) : undefined
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (d) {
        if (!r.ok) throw new Error(d.error || "Something went wrong");
        return d;
      });
    });
  }
  function toast(t) {
    var d = T("div", "position:fixed;left:50%;bottom:30px;transform:translateX(-50%);background:rgba(30,40,35,.92);color:#fff;padding:9px 16px;border-radius:18px;font:13px Arial,sans-serif;z-index:2147483600;max-width:90%;text-align:center;", t);
    document.documentElement.appendChild(d);
    setTimeout(function () { d.remove(); }, 3500);
  }
  function syncPin() {
    if (!isTop() || !tok() || onFake()) return;
    lapi("GET", "/api/lock/pin/status").then(function (d) {
      try {
        localStorage.setItem("mychat_pin_on_" + who(), d.on ? "1" : "0");
        localStorage.setItem("mychat_pin_kind_" + who(), d.kind || "num");
      } catch (e) {}
      var o = document.getElementById("mcpin");
      if (!d.on && o) o.remove();
      gate();
    }).catch(function () {});
    try {
      if (!sessionStorage.getItem("mychat_notice_chk")) {
        sessionStorage.setItem("mychat_notice_chk", "1");
        lapi("GET", "/api/auth/pin-notice").then(function (d) {
          if (d.reset) toast("Your lock was reset");
        }).catch(function () {});
      }
    } catch (e) {}
  }

  function HKEY() { return "mychat_pin_h_" + who(); }
  function pinHash(v) {
    var data = new TextEncoder().encode("mc:" + who() + ":" + v);
    return crypto.subtle.digest("SHA-256", data).then(function (b) {
      return Array.prototype.map.call(new Uint8Array(b), function (x) { return ("0" + x.toString(16)).slice(-2); }).join("");
    });
  }

  /* ---------- PIN screen + forgot flow ---------- */
  function showPin() {
    if (document.getElementById("mcpin")) return;
    var ov = el("div", "position:fixed;left:0;top:0;right:0;bottom:0;background:#f1f5f1;z-index:2147483000;overflow:auto;font:15px Arial,sans-serif;color:#1c2a21;");
    ov.id = "mcpin";
    var box = el("div", "max-width:360px;margin:0 auto;padding:56px 20px 30px;box-sizing:border-box;display:flex;flex-direction:column;gap:12px;");
    ov.appendChild(box);
    document.documentElement.appendChild(ov);
    var waitUntil = 0, msg = null, onHome = true;

    function say(t, ok) { if (msg) { msg.style.color = ok ? "#1f8a4c" : "#b3402f"; msg.textContent = t; } }
    function fld(ph, mode) {
      var i = el("input", "width:100%;box-sizing:border-box;padding:12px;border:1px solid #d5ded5;border-radius:10px;font-size:16px;background:#fff;");
      i.type = mode === "tel" ? "tel" : mode === "text" ? "text" : "password";
      if (mode === "tel" || mode === "num") i.inputMode = "numeric";
      i.placeholder = ph;
      i.autocomplete = "off";
      return i;
    }
    function btn(t, main) {
      var b = T("button", "border:none;border-radius:22px;padding:12px;font-size:15px;font-weight:600;cursor:pointer;" + (main ? "background:#4caf7a;color:#fff;" : "background:#e3efe6;color:#1f5a36;"), t);
      b.type = "button";
      return b;
    }
    function act(t, main, fn) {
      var b = btn(t, main);
      b.onclick = function () {
        if (b.busy) return;
        b.busy = true;
        b.style.opacity = ".6";
        Promise.resolve().then(fn).catch(function (e) {
          var m = e && e.message;
          say(!m || m === "Failed to fetch" ? "Cannot reach the server" : m, false);
        }).then(function () { b.busy = false; b.style.opacity = "1"; });
      };
      return b;
    }
    function link(t, fn) {
      var a = T("div", "text-align:center;color:#1f6fd1;cursor:pointer;font-size:14px;padding:4px;", t);
      a.onclick = fn;
      return a;
    }
    function head(t, sub) {
      onHome = false;
      msg = null;
      box.innerHTML = "";
      box.appendChild(T("div", "font-size:22px;font-weight:600;text-align:center;", t));
      if (sub) box.appendChild(T("div", "font-size:13px;color:#3f7a57;text-align:center;line-height:1.5;", sub));
    }
    function addMsg() {
      msg = T("div", "min-height:18px;font-size:13px;text-align:center;", "");
      box.appendChild(msg);
    }
    function finish(t) {
      markPinOk();
      ov.remove();
      if (t) toast(t);
      gate();
    }
      function resetDone(kind) {
      try { localStorage.removeItem(HKEY()); } catch (e) {}
      try {
        localStorage.setItem("mychat_pin_on_" + who(), "1");
        localStorage.setItem("mychat_pin_kind_" + who(), kind);
      } catch (e) {}
      finish("New PIN saved");
    }
    function newPin() {
      var kind = "num";
      var row = el("div", "display:flex;gap:6px;");
      var names = [["num", "Numbers"], ["txt", "Letters"], ["both", "Both"]];
      var f1 = fld("New PIN or password", "num");
      var f2 = fld("Type it again", "num");
      function paint() {
        row.innerHTML = "";
        names.forEach(function (n) {
          var b = T("button", "flex:1;border:none;border-radius:16px;padding:8px 4px;font-size:13px;cursor:pointer;" + (kind === n[0] ? "background:#4caf7a;color:#fff;" : "background:#e3efe6;color:#1f5a36;"), n[1]);
          b.type = "button";
          b.onclick = function () {
            kind = n[0];
            f1.inputMode = f2.inputMode = kind === "num" ? "numeric" : "text";
            paint();
          };
          row.appendChild(b);
        });
      }
      paint();
      box.appendChild(T("div", "font-size:13px;color:#3f7a57;", "New lock type"));
      box.appendChild(row);
      box.appendChild(f1);
      box.appendChild(f2);
      return {
        get: function () {
          var v = f1.value, er = "";
                    if (kind === "num" && !/^[0-9]{3,12}$/.test(v)) er = "Use 3 to 12 digits";
          else if (kind === "txt" && !/^[A-Za-z]{3,30}$/.test(v)) er = "Use 3 to 30 letters only";
          else if (kind === "both" && !(v.length >= 3 && v.length <= 30 && /[A-Za-z]/.test(v) && /[0-9]/.test(v))) er = "Use 3 to 30 characters with at least 1 letter and 1 number";
          if (!er && v !== f2.value) er = "The two entries do not match";
          return { kind: kind, pin: v, error: er };
        }
      };
    }

    function home() {
      head("Enter " + (pinKind() === "num" ? "PIN" : "password"));
      onHome = true;
      if (waitUntil > 0) {
        box.appendChild(T("div", "background:#fff8e6;color:#6b5210;border-radius:10px;padding:10px;font-size:13px;line-height:1.5;text-align:center;", "Your lock will be removed on " + new Date(waitUntil).toLocaleString() + ". Type your PIN before that to cancel."));
      }
      var f = fld(pinKind() === "num" ? "PIN" : "Password", pinKind() === "num" ? "num" : "");
      box.appendChild(f);
      addMsg();
      var go = act("Unlock", true, function () {
        var v = f.value;
        if (!v) { say("Enter your " + (pinKind() === "num" ? "PIN" : "password")); return; }
              function offlineCheck() {
          return pinHash(v).then(function (h) {
            var s = ls(HKEY());
            if (!s) throw new Error("Enter your PIN once with internet first");
            if (h !== s) throw new Error("Wrong PIN");
            finish();
          });
        }
        if (!navigator.onLine) return offlineCheck();
        return lapi("POST", "/api/lock/pin/verify", { pin: v }).then(function () {
          pinHash(v).then(function (h) { try { localStorage.setItem(HKEY(), h); } catch (e) {} });
          if (waitUntil > 0) lapi("POST", "/api/auth/pin-wait-cancel").catch(function () {});
          finish();
        }, function (e) {
          if (e && e.message === "Failed to fetch") return offlineCheck();
          throw e;
        });
      });
      f.onkeydown = function (e) { if (e.key === "Enter") go.onclick(); };
      box.appendChild(go);
      box.appendChild(link("Forgot PIN or password?", forgot1));
      setTimeout(function () { try { f.focus(); } catch (e) {} }, 100);
    }

    function forgot1() {
      head("Forgot PIN or password", "Step 1 of 2. Enter your mobile number and the email on your account. We will send a code.");
      var m = fld("10-digit mobile number", "tel");
      m.maxLength = 10;
      var e1 = fld("Email on your account", "text");
      box.appendChild(m);
      box.appendChild(e1);
      addMsg();
      box.appendChild(act("Send code to my email", true, function () {
        var mv = m.value.trim(), ev = e1.value.trim().toLowerCase();
        if (!/^[6-9][0-9]{9}$/.test(mv)) { say("Enter a valid 10-digit mobile number"); return; }
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ev)) { say("Enter a valid email"); return; }
        return lapi("POST", "/api/auth/pin-forgot", { mobile: mv, email: ev }).then(forgot2);
      }));
      box.appendChild(link("Could not receive OTP?", forgot3));
      box.appendChild(link("Back", home));
    }

    function forgot2() {
      head("Enter the code", "Step 2 of 2. Type the 6-digit code we emailed you (valid 2 minutes), then choose your new lock.");
      var c = fld("6-digit code", "tel");
      c.maxLength = 6;
      box.appendChild(c);
      var np = newPin();
      addMsg();
      box.appendChild(act("Save new lock", true, function () {
        var code = c.value.trim();
        if (!/^[0-9]{6}$/.test(code)) { say("Enter the 6-digit code"); return; }
        var r = np.get();
        if (r.error) { say(r.error); return; }
        return lapi("POST", "/api/auth/pin-reset", { method: "otp", code: code, kind: r.kind, pin: r.pin }).then(function () { resetDone(r.kind); });
      }));
      box.appendChild(link("Could not receive OTP?", forgot3));
      box.appendChild(link("Back", home));
    }

    function forgot3() {
      head("Use your login password", "Enter your registered mobile number and your MyChat login password. Then choose a new lock.");
      var m = fld("Registered mobile number", "tel");
      m.maxLength = 10;
      var p = fld("Login password", "");
      box.appendChild(m);
      box.appendChild(p);
      var np = newPin();
      addMsg();
      box.appendChild(act("Save new lock", true, function () {
        var mv = m.value.trim();
        if (!/^[6-9][0-9]{9}$/.test(mv)) { say("Enter a valid 10-digit mobile number"); return; }
        if (!p.value) { say("Enter your login password"); return; }
        var r = np.get();
        if (r.error) { say(r.error); return; }
        return lapi("POST", "/api/auth/pin-reset", { method: "password", mobile: mv, password: p.value, kind: r.kind, pin: r.pin }).then(function () { resetDone(r.kind); });
      }));
      box.appendChild(link("Can't do any of these?", waitScreen));
      box.appendChild(link("Back", home));
    }

    function waitScreen() {
      head("Remove the lock after 5 days?", "If nothing else works, the lock will be removed after 5 days. Until then the app stays locked. If you remember your PIN before that, type it and the wait is cancelled.");
      addMsg();
      box.appendChild(act("Start 5-day wait", true, function () {
        return lapi("POST", "/api/auth/pin-wait-start").then(function (d) {
          waitUntil = Number(d.wait_until) || 0;
          home();
        });
      }));
      box.appendChild(link("Back", home));
    }

    home();
    lapi("GET", "/api/auth/pin-wait").then(function (d) {
      if (d.removed) {
        try { localStorage.setItem("mychat_pin_on_" + who(), "0"); } catch (e) {}
        lapi("GET", "/api/auth/pin-notice").catch(function () {});
        ov.remove();
        toast("Your lock was reset");
        gate();
        return;
      }
      waitUntil = Number(d.wait_until) || 0;
      if (waitUntil > 0 && onHome && document.getElementById("mcpin")) home();
    }).catch(function () {});
  }

  /* ---------- the fake pages ---------- */
  function build(no) {
    var n = 0;
    var wrap = el("div", "");

    function W(parent, text, css) {
      text.split(" ").forEach(function (w, i) {
        if (i) parent.appendChild(document.createTextNode(" "));
        var s = T("span", css || "", w);
        s.setAttribute("data-k", "w" + (n++));
        s.setAttribute("data-l", w);
        parent.appendChild(s);
      });
    }
    function SP(parent) {
      parent.appendChild(document.createTextNode(" "));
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

    /* ----- page 4: Deceptive site ahead (red) ----- */
    if (no === 4) {
      wrap.style.cssText = "font-family:Roboto,Arial,sans-serif;color:#fff;background:#d93025;min-height:100vh;box-sizing:border-box;padding:72px max(20px,calc((100% - 560px)/2)) 56px;";
      icon(TRI_WHITE);
      P("h1", "font-size:26px;font-weight:400;margin:0 0 16px;line-height:1.25;", "Deceptive site ahead");
      var p4 = el("p", "font-size:15px;line-height:1.55;margin:0;");
      W(p4, "Attackers on");
      SP(p4);
      W(p4, location.hostname, "font-weight:bold;");
      SP(p4);
      W(p4, "may trick you into doing something dangerous like installing software or revealing your personal information (for example, passwords, phone numbers, or credit cards).");
      SP(p4);
      W(p4, "Learn more", "text-decoration:underline;");
      wrap.appendChild(p4);
      var bx4 = el("div", "display:flex;gap:14px;align-items:center;background:rgba(0,0,0,0.18);border-radius:2px;padding:16px;margin:28px 0 0;font-size:15px;line-height:1.5;");
      bx4.appendChild(el("span", "flex:none;line-height:0;", bulb("#fff")));
      var tx4 = el("span", "");
      W(tx4, "To get Chrome\u2019s highest level of security,");
      SP(tx4);
      W(tx4, "turn on enhanced protection", "text-decoration:underline;");
      bx4.appendChild(tx4);
      wrap.appendChild(bx4);
      var bb4 = el("div", "background:#fff;color:#c5221f;text-align:center;border-radius:4px;padding:16px 8px;font-size:15px;margin:110px 0 0;");
      W(bb4, "Back to safety");
      wrap.appendChild(bb4);
      var dt4 = el("div", "text-align:center;font-size:15px;font-weight:500;margin:24px 0 0;");
      W(dt4, "Details");
      wrap.appendChild(dt4);
      return wrap;
    }

    /* ----- page 5: Your connection is not private (white) ----- */
    if (no === 5) {
      wrap.style.cssText = "font-family:Roboto,Arial,sans-serif;color:#202124;padding:64px 20px 40px;max-width:600px;margin:0 auto;box-sizing:border-box;";
      icon(TRI_RED);
      P("h1", "font-size:26px;font-weight:400;margin:0 0 16px;line-height:1.25;", "Your connection is not private");
      var p5 = el("p", "font-size:15px;line-height:1.55;color:#5f6368;margin:0;");
      W(p5, "Attackers might be trying to steal your information from");
      SP(p5);
      W(p5, location.hostname, "font-weight:bold;");
      SP(p5);
      W(p5, "(for example, passwords, messages, or credit cards).");
      SP(p5);
      W(p5, "Learn more", "color:#1a73e8;text-decoration:underline;");
      wrap.appendChild(p5);
      P("p", "font-size:12px;color:#5f6368;margin:16px 0 0;", "NET::ERR_CERT_AUTHORITY_INVALID");
      var bx5 = el("div", "display:flex;gap:12px;align-items:center;border:1px solid #dadce0;border-radius:4px;padding:14px 16px;margin:28px 0 0;font-size:14px;line-height:1.5;color:#5f6368;");
      bx5.appendChild(el("span", "flex:none;line-height:0;", bulb("#5f6368")));
      var tx5 = el("span", "");
      W(tx5, "To get Chrome\u2019s highest level of security,");
      SP(tx5);
      W(tx5, "turn on enhanced protection", "color:#1a73e8;text-decoration:underline;");
      bx5.appendChild(tx5);
      wrap.appendChild(bx5);
      var row5 = el("div", "display:flex;justify-content:space-between;gap:12px;margin-top:48px;");
      var adv = el("div", "border:1px solid #dadce0;color:#5f6368;border-radius:4px;padding:10px 16px;font-size:14px;");
      W(adv, "Advanced");
      var bk5 = el("div", "background:#1a73e8;color:#fff;border-radius:4px;padding:10px 16px;font-size:14px;");
      W(bk5, "Back to safety");
      row5.appendChild(adv);
      row5.appendChild(bk5);
      wrap.appendChild(row5);
      return wrap;
    }

    /* ----- page 6: The page ahead may try to charge you money (white) ----- */
    if (no === 6) {
      wrap.style.cssText = "font-family:Roboto,Arial,sans-serif;color:#202124;padding:64px 20px 40px;max-width:600px;margin:0 auto;box-sizing:border-box;";
      icon(TRI_RED);
      P("h1", "font-size:26px;font-weight:400;margin:0 0 20px;line-height:1.25;", "The page ahead may try to charge you money");
      P("p", "font-size:15px;line-height:1.6;color:#5f6368;margin:0;", "These charges could be one-time or recurring and may not be obvious. If you don\u2019t want this, go back.");
      var cb6 = el("div", "display:flex;gap:10px;align-items:flex-start;margin:28px 0 0;font-size:14px;line-height:1.6;color:#5f6368;");
      cb6.appendChild(el("span", "flex:none;width:14px;height:14px;border:2px solid #5f6368;border-radius:2px;margin-top:3px;"));
      var tx6 = el("span", "");
      W(tx6, "Automatically send some");
      SP(tx6);
      W(tx6, "system information and page content", "text-decoration:underline;");
      SP(tx6);
      W(tx6, "to Google to help detect dangerous apps and sites.");
      SP(tx6);
      W(tx6, "Privacy policy", "text-decoration:underline;");
      cb6.appendChild(tx6);
      wrap.appendChild(cb6);
      var go6 = el("div", "background:#4285f4;color:#fff;text-align:center;border-radius:2px;padding:16px 8px;font-size:14px;letter-spacing:0.5px;margin:80px 0 0;");
      W(go6, "GO BACK");
      wrap.appendChild(go6);
      var pr6 = el("div", "text-align:center;color:#5f6368;font-size:14px;letter-spacing:0.5px;margin:24px 0 0;");
      W(pr6, "PROCEED");
      wrap.appendChild(pr6);
      return wrap;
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

  /* ---------- the 10 second timer (real lock only) ---------- */
  function leaveApp() {
    var standalone = false;
    try {
      standalone = window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;
    } catch (e) {}
    if (standalone) {
      // installed app: try to close it, if that fails show a blank page
      try { window.close(); } catch (e) {}
      setTimeout(function () {
        try { location.replace("about:blank"); } catch (e) {}
      }, 400);
    } else {
      // opened in the browser: go to Google
      try { location.replace("https://www.google.com"); } catch (e) {}
    }
  }
  function startTimer(ov, page) {
    var color = page === 4 ? "rgba(255,255,255,0.85)" : "#5f6368";
    var tm = T("div", "position:fixed;left:0;right:0;bottom:12px;text-align:center;font:12px Roboto,Arial,sans-serif;pointer-events:none;color:" + color + ";", "Closing in " + TIMER_SECONDS + " sec");
    ov.appendChild(tm);
    var left = TIMER_SECONDS;
    var iv = setInterval(function () {
      if (document.hidden) return;
      left--;
      if (left > 0) {
        tm.textContent = "Closing in " + left + " sec";
        return;
      }
      clearInterval(iv);
      tm.textContent = "Closing...";
      leaveApp();
    }, 1000);
    return function stop() { clearInterval(iv); };
  }

  /* ---------- the real lock ---------- */
  function showLock() {
    if (document.getElementById("mclock")) return;
    var c = load();
    if (!c.spots.length) return;
    var ov = overlay("mclock", 2147483000, true);
    ov.style.background = bgOf(c.page);
    ov.appendChild(build(c.page));
    document.documentElement.appendChild(ov);
    var stopTimer = null;
    if (c.page >= 4 && window.self === window.top) stopTimer = startTimer(ov, c.page);
    var detach = attach(ov, c.spots, needOf(c), null, function () {
      detach();
          if (stopTimer) stopTimer();
      setTimeout(gate, 0);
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
     var panel = el("div", "box-sizing:border-box;flex:1;min-width:0;min-height:0;overflow:auto;background:#fff;padding:14px 16px;font:15px Arial,sans-serif;color:#1c2a21;display:flex;flex-direction:column;gap:10px;");
    var bar = el("div", "flex:none;background:#9fc7ab;position:relative;touch-action:none;" +
      (wide ? "cursor:col-resize;width:10px;height:100%;" : "cursor:row-resize;height:10px;width:100%;"));
    bar.appendChild(el("div", "position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);background:#1f5a36;border-radius:3px;" +
      (wide ? "width:4px;height:40px;" : "width:40px;height:4px;")));
    var holder = el("div", "box-sizing:border-box;flex:none;overflow:auto;background:#fff;" +
      (wide ? "width:55%;height:100%;" : "width:100%;height:42%;"));
    ov.appendChild(holder);
    ov.appendChild(bar);
    ov.appendChild(panel);
    bar.addEventListener("pointerdown", function (e) {
      e.preventDefault();
      try { bar.setPointerCapture(e.pointerId); } catch (x) {}
      function move(ev) {
        var r = ov.getBoundingClientRect();
        var p = wide ? (ev.clientX - r.left) / r.width : (ev.clientY - r.top) / r.height;
        p = Math.max(0.2, Math.min(0.8, p));
              if (wide) holder.style.width = (p * 100) + "%";
        else holder.style.height = (p * 100) + "%";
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
      holder.style.background = bgOf(c.page);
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
      var max = m === "tap" ? 7 : 5;
      var warned = !!note;

      function lab(t) { return T("div", "font-size:13px;color:#3f7a57;margin-top:4px;", t); }

      var hd = el("div", "display:flex;align-items:center;gap:10px;");
      hd.appendChild(btn("\u2190 Back", "background:#eaf7ee;color:#1f5a36;", function () { ov.remove(); }));
      hd.appendChild(T("b", "font-size:16px;color:#1f5a36;", "Hidden lock setup"));
      panel.appendChild(hd);

      panel.appendChild(lab("1. Page"));
      var ps = el("select", "width:100%;padding:10px;border:1px solid #d5ded5;border-radius:10px;font-size:15px;background:#fff;");
      PAGES.forEach(function (name, i) {
        var o = document.createElement("option");
        o.value = String(i + 1);
        o.textContent = name;
        ps.appendChild(o);
      });
      ps.value = String(c.page);
      ps.onchange = function () {
        var np = Number(ps.value);
        if (np === c.page) return;
        if (c.spots.length && !confirm("Changing the page clears all spots. Continue?")) { ps.value = String(c.page); return; }
        c.page = np;
        c.spots = [];
        sel = null;
        save(c);
        drawPage();
        drawPanel();
      };
      panel.appendChild(ps);

      panel.appendChild(lab("2. Tap a word or the icon on the page"));
      panel.appendChild(T("div", "padding:8px 10px;border-radius:8px;font-size:14px;" + (sel ? "background:#fff3cf;color:#6b5210;" : "background:#f1f5f1;color:#6b7b71;"), sel ? "Selected: " + sel.l : "Nothing selected yet"));

      panel.appendChild(lab("3. Choose what to do"));
      var r3 = el("div", "display:flex;gap:6px;flex-wrap:wrap;align-items:center;");
      r3.appendChild(btn("Tap", m === "tap" ? ON : OFF, function () { m = "tap"; drawPanel(); }));
      r3.appendChild(btn("Hold", m === "hold" ? ON : OFF, function () { m = "hold"; drawPanel(); }));
      r3.appendChild(btn("\u2212", OFF + "width:38px;padding:8px 0;font-size:18px;", function () { if (num > 1) { num--; drawPanel(); } }));
      r3.appendChild(T("b", "min-width:18px;text-align:center;font-size:16px;", String(num)));
      r3.appendChild(btn("+", OFF + "width:38px;padding:8px 0;font-size:18px;", function () { if (num < max) { num++; drawPanel(); } }));
      r3.appendChild(T("span", "", m === "tap" ? "times" : "seconds"));
      panel.appendChild(r3);

      panel.appendChild(btn("Add spot", "background:#1f5a36;color:#fff;width:100%;padding:11px;font-size:15px;", function () {
        if (!sel) { note = "Tap a word or the icon on the page first"; drawPanel(); return; }
        var dup = c.spots.some(function (x) { return x.k === sel.k && x.m === m && x.n === num; });
        if (dup) { note = "This spot is already added"; drawPanel(); return; }
        c.spots.push({ k: sel.k, l: sel.l, m: m, n: num });
        sel = null;
        markUnlocked();
        save(c);
        marks();
        drawPanel();
      }));

      panel.appendChild(lab("Your spots"));
      var r4 = el("div", "display:flex;gap:6px;flex-wrap:wrap;");
      if (!c.spots.length) r4.appendChild(T("span", "color:#6b7b71;font-size:13px;", "No spots yet. Lock stays off until you add one."));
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

      if (note) {
        panel.appendChild(T("div", "color:#b3402f;font-size:13px;", note));
        note = "";
      }

      var r5 = el("div", "display:flex;gap:8px;margin-top:auto;padding-top:6px;");
      r5.appendChild(btn("Test lock", "background:#e8f0fe;color:#1a56c4;", testLock));
      r5.appendChild(btn("Done", "background:#4caf7a;color:#fff;", function () {
        if (!c.spots.length) { note = "Add at least 1 spot to turn the lock on"; drawPanel(); return; }
        ov.remove();
      }));
      panel.appendChild(r5);
      if (warned) panel.scrollTop = panel.scrollHeight;
    }

    function testLock() {
      if (!c.spots.length) { note = "Add a spot first"; drawPanel(); return; }
      var t = overlay("mctest", 2147483300, true);
      t.style.background = bgOf(c.page);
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
    setMode: function (v) { var c = load(); c.mode = v; save(c); markAll(); },
    getIdle: function () { return idleMin(load()); },
    setIdle: function (v) { var c = load(); c.idleMin = Number(v); save(c); markAll(); },
    count: function () { return load().spots.length; },
    lockNow: function () {
      if (!anyLockOn()) return false;
      clearAllUnl();
      gate();
      return true;
    },
    clear: function () {
      var c = load();
      c.spots = [];
      delete c.need;
      save(c);
      markAll();
    },
    getNeed: function () { return load().need || "all"; },
    setNeed: function (v) { var c = load(); c.need = v; save(c); markAll(); },
    markAll: markAll,
      pinChanged: function (on, kind) {
      try { localStorage.removeItem(HKEY()); } catch (e) {}
      try {
        localStorage.setItem("mychat_pin_on_" + who(), on ? "1" : "0");
        if (kind) localStorage.setItem("mychat_pin_kind_" + who(), kind);
      } catch (e) {}
      markAll();
    }
  };

  /* ---------- tell the server about the icon secret and dummy pages, and obey a removal from the browser ---------- */
  function syncDisguise() {
    if (!isTop() || !tok() || !window.MCDevice) return;
    var gone = false;
    lapi("GET", "/api/auth/disguise").then(function (d) {
      var jobs = [];
      if (d.icon_rm) {
        try {
          localStorage.setItem("mychat_calc_secret", "");
          localStorage.setItem("mychat_weather_secret", "");
          localStorage.setItem("mychat_icon_lock", "0");
        } catch (e) {}
        gone = true;
        jobs.push(lapi("POST", "/api/auth/disguise-ack", { which: "icon" }));
      }
      if (d.dummy_rm) {
        var c = load();
        c.spots = [];
        delete c.need;
        save(c);
        gone = true;
        jobs.push(lapi("POST", "/api/auth/disguise-ack", { which: "dummy" }));
      }
      return Promise.all(jobs);
    }).then(function () {
      if (gone) markAll();
      return lapi("POST", "/api/auth/disguise-sync", { icon: !!iconPage(), dummy: load().spots.length > 0 }).catch(function () {});
    }).then(function () {
      if (!gone) return;
      var o = document.getElementById("mclock");
      if (o) o.remove();
      if (onFake()) location.replace("/index.html"); else gate();
    }).catch(function () {});
  }

  /* ---------- start ---------- */
  if (location.search.indexOf("lock=1") >= 0) {
    if (anyLockOn()) clearAllUnl();
    try { history.replaceState(null, "", location.pathname); } catch (e) {}
  }
  gate();
  syncPin();
  syncDisguise();

  /* ---------- watching your activity (counts the idle time) ---------- */
  var lastAct = 0;
  function onActivity() {
    var now = Date.now();
    if (now - lastAct < 1000) return;
    lastAct = now;
    if (!tok()) return;
    if (allOk()) touch(); else gate();
  }
  ["pointerdown", "touchstart", "keydown", "scroll", "wheel", "mousemove"].forEach(function (name) {
    window.addEventListener(name, onActivity, { capture: true, passive: true });
  });

  if (window.self === window.top) {
    setInterval(function () {
      if (document.hidden) return;
      if (!allOk()) gate();
    }, 3000);

    var leaveTimer = null;
    document.addEventListener("visibilitychange", function () {
      if (document.hidden) {
        var c = load();
        if (anyLockOn() && c.mode === "leave") {
          clearTimeout(leaveTimer);
          leaveTimer = setTimeout(function () {
            if (document.hidden) { clearAllUnl(); gate(); }
          }, 400);
        } else {
          touch();
        }
        return;
      }
      clearTimeout(leaveTimer);
      if (!allOk()) gate(); else touch();
    });
    window.addEventListener("pageshow", function (ev) {
      if (ev.persisted && !allOk()) gate();
    });
  }
})();
(function () {
  var old = document.querySelectorAll('link[rel~="icon"]');
  for (var i = 0; i < old.length; i++) old[i].remove();
  var l = document.createElement("link");
  l.rel = "icon";
  l.type = "image/png";
  l.href = "/mychat_logo.png";
  document.head.appendChild(l);
})();
