(function () {
  var TH = 22;

  /* ---------- small helpers ---------- */
  function tok() { try { return localStorage.getItem("mychat_token") || ""; } catch (e) { return ""; } }
  function who() { try { return localStorage.getItem("mychat_user") || ""; } catch (e) { return ""; } }
  function key() { return "mychat_panic_" + who(); }
  function readLocal() {
    try {
      var c = JSON.parse(localStorage.getItem(key()) || "null");
      return c && typeof c === "object" ? c : null;
    } catch (e) { return null; }
  }
  function writeLocal(c) { try { localStorage.setItem(key(), JSON.stringify(c)); } catch (e) {} }

  var APPS = {
    youtube:  { pkg: "com.google.android.youtube", sc: "https", host: "www.youtube.com", ios: "youtube://", web: "https://www.youtube.com" },
    whatsapp: { pkg: "com.whatsapp", sc: "whatsapp", host: "send", ios: "whatsapp://", web: "https://www.whatsapp.com" },
    google:   { pkg: "com.google.android.googlequicksearchbox", sc: "https", host: "www.google.com", ios: "googleapp://", web: "https://www.google.com" },
    chrome:   { pkg: "com.android.chrome", sc: "https", host: "www.google.com", ios: "googlechrome://", web: "https://www.google.com" },
    gmail:    { pkg: "com.google.android.gm", sc: "https", host: "mail.google.com", ios: "googlegmail://", web: "https://mail.google.com" },
    maps:     { pkg: "com.google.android.apps.maps", sc: "https", host: "maps.google.com", ios: "comgooglemaps://", web: "https://maps.google.com" }
  };
  function isApp(u) { return typeof u === "string" && /^app:[a-z]+$/.test(u) && !!APPS[u.slice(4)]; }
  function isLink(u) {
    var m = /^link:([a-z][a-z0-9+.\-]*):\/\/\S*$/i.exec(String(u || ""));
    if (!m) return false;
    return ["http", "https", "javascript", "data", "file", "blob", "vbscript"].indexOf(m[1].toLowerCase()) < 0;
  }
  function validUrl(u) { return isApp(u) || isLink(u) || (typeof u === "string" && /^https?:\/\/\S+$/.test(u)); }
  function validIdx(c) {
    var o = [];
    (c.urls || []).forEach(function (u, i) { if (validUrl(u)) o.push(i); });
    return o;
  }
  function active(c) { return !!(c && c.on && validIdx(c).length > 0); }
  function getTop() {
    try { void window.top.location.href; return window.top; } catch (e) { return window; }
  }

  function showMsg(text) {
    try {
      var old = document.getElementById("mcPanicMsg");
      if (old) old.remove();
      var d = document.createElement("div");
      d.id = "mcPanicMsg";
      d.textContent = text;
      d.style.cssText = "position:fixed;left:50%;bottom:90px;transform:translateX(-50%);background:rgba(30,40,35,.94);color:#fff;font-size:13px;padding:9px 14px;border-radius:16px;z-index:2147483200;max-width:88%;text-align:center";
      document.body.appendChild(d);
      setTimeout(function () { d.remove(); }, 3500);
    } catch (e) {}
  }

  /* ---------- sockets (so we can disconnect them) ---------- */
  var socks = [];
  function registerSocket(s) {
    if (!s || socks.indexOf(s) >= 0) return;
    socks.push(s);
      s.on("link_request", function () { window.dispatchEvent(new Event("mc-link")); });
    s.on("official", function () { window.dispatchEvent(new Event("mc-official")); });
    // server cut this login: reconnect once, so the page gets "Please login again"
    s.on("disconnect", function (why) { if (why === "io server disconnect") s.connect(); });
  }
  function disconnectAll() {
    socks.forEach(function (s) { try { s.disconnect(); } catch (e) {} });
    try { if (window.socket && window.socket.disconnect) window.socket.disconnect(); } catch (e) {}
    try {
      var f = document.getElementById("chatFrame");
      if (f && f.contentWindow && f.contentWindow.MyChatPanic) f.contentWindow.MyChatPanic.disconnectSockets();
    } catch (e) {}
  }
  window.addEventListener("pagehide", disconnectAll);
  window.addEventListener("pageshow", function (ev) {
    if (!ev.persisted || !tok()) return;
    socks.forEach(function (s) { try { s.connect(); } catch (e) {} });
    try { if (window.socket && window.socket.connect) window.socket.connect(); } catch (e) {}
  });

  /* ---------- full logout ---------- */
   async function steps() {
    disconnectAll();
    try {
      if (window.MyChatBadge) window.MyChatBadge.clear();
      else if (navigator.clearAppBadge) navigator.clearAppBadge();
    } catch (e) {}
    try {
      var reg = await navigator.serviceWorker.getRegistration();
      var sub = reg ? await reg.pushManager.getSubscription() : null;
      if (sub) {
        try {
          await fetch("/api/push/unsubscribe", {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: "Bearer " + tok() },
            body: JSON.stringify({ endpoint: sub.endpoint })
          });
        } catch (e) {}
        try { await sub.unsubscribe(); } catch (e) {}
      }
    } catch (e) {}
    try {
      if (window.caches) {
        var c = await caches.open("mychat-cfg");
        await c.delete("/tok");
      }
    } catch (e) {}
  }
  /* phone app: remove this phone's alert token from the server, clear saved login */
  async function nativeCleanup() {
    try {
      var ft = localStorage.getItem("mychat_fcm");
      if (ft && tok()) {
        await fetch("/api/push/fcm-remove", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: "Bearer " + tok() },
          body: JSON.stringify({ token: ft })
        });
      }
    } catch (e) {}
    try {
      var NP = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.NotifPlugin;
      if (NP) await NP.clearAuth();
    } catch (e) {}
  }
  /* old phone or removed device: delete everything saved here */
  function emptyDb(name) {
    return new Promise(function (ok) {
      var open = indexedDB.open(name);
      open.onupgradeneeded = function () { open.transaction.abort(); };
      open.onerror = function (e) { e.preventDefault(); ok(); };
      open.onsuccess = function () {
        var db = open.result, names = Array.from(db.objectStoreNames);
        if (!names.length) { db.close(); ok(); return; }
        var tx = db.transaction(names, "readwrite");
        names.forEach(function (n) { tx.objectStore(n).clear(); });
        tx.oncomplete = tx.onabort = function () { db.close(); ok(); };
      };
    });
  }
  async function wipeIfCut() {
    try {
      var r = await fetch("/api/push/panic", { headers: { Authorization: "Bearer " + tok() } });
      if (r.status !== 401 || !(await r.json()).loggedOut) return;
      await Promise.all(["mychat_offline", "mychat_files", "mychat_e2e", "mychat_status"].map(emptyDb));
      if (window.caches) {
        await caches.delete("mychat-img-v1");
        await caches.delete("mychat-share");
      }
      Object.keys(localStorage).forEach(function (k) {
        if (["mychat_token", "mychat_user", "mychat_fcm", "mychat_device", "mychat_pc_id"].indexOf(k) < 0) localStorage.removeItem(k);
      });
    } catch (e) {}
  }
  function logout() {
    return new Promise(function (resolve) {
      var done = false;
      function finish() {
        if (done) return;
        done = true;
        try {
          localStorage.removeItem("mychat_token");
          localStorage.removeItem("mychat_user");
        } catch (e) {}
        try { getTop().location.href = "/login.html"; } catch (e) { window.location.href = "/login.html"; }
        resolve();
      }
      setTimeout(finish, 8000);
      wipeIfCut().then(nativeCleanup).then(steps).then(finish, finish);
    });
  }
  /* ---------- the config ---------- */
  function pull() {
    var t = tok();
    if (!t) return;
    fetch("/api/push/panic", { headers: { Authorization: "Bearer " + t } })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) {
        if (!d || !d.cfg || typeof d.cfg !== "object") return;
        var loc = readLocal();
        var c = d.cfg;
        c.dynIdx = loc && typeof loc.dynIdx === "number" ? loc.dynIdx : -1;
        writeLocal(c);
      })
      .catch(function () {});
  }

  /* ---------- the actions ---------- */
  function pickUrl(c) {
    var ok = validIdx(c);
    if (!ok.length) return "";
    if (c.mode === "dynamic") {
      var cur = typeof c.dynIdx === "number" ? c.dynIdx : -1;
      for (var k = 1; k <= 5; k++) {
        var i = (((cur + k) % 5) + 5) % 5;
        if (ok.indexOf(i) >= 0) {
          c.dynIdx = i;
          writeLocal(c);
          return c.urls[i];
        }
      }
      return c.urls[ok[0]];
    }
    var s = Number(c.staticIdx);
    if (ok.indexOf(s) < 0) s = ok[0];
    return c.urls[s];
  }

  function go(u) {
    try { getTop().location.href = u; } catch (e) { window.location.href = u; }
  }

  /* ready-list app: open the app, or its website if it is missing */
  function openApp(n) {
       var a = APPS[n];
    if (!a) return;
    var nat = false;
    try { nat = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform()); } catch (e) {}
    if (nat) { go(a.web); return; }
    if (/android/i.test(navigator.userAgent)) {
      go("intent://" + a.host + "/#Intent;scheme=" + a.sc + ";package=" + a.pkg +
        ";S.browser_fallback_url=" + encodeURIComponent(a.web) + ";end");
      return;
    }
    var left = false;
    function onHide() { if (document.hidden) left = true; }
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", onHide);
    go(a.ios);
    setTimeout(function () {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", onHide);
      if (!left) go(a.web);
    }, 1200);
  }

  /* typed app link (like telegram://): open the app, or show "App not found" */
  function openLink(raw) {
    var u = String(raw).slice(5);
    var left = false;
    function onHide() { if (document.hidden) left = true; }
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", onHide);
    go(u);
    setTimeout(function () {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", onHide);
      if (!left) showMsg("App not found");
    }, 1200);
  }

  function openUrl(u) {
    if (!u) return;
    if (isApp(u)) { openApp(u.slice(4)); return; }
    if (isLink(u)) { openLink(u); return; }
    go(u);
  }

  /* ---------- the lock ---------- */
  function getLock() {
    var L = null;
    try { L = getTop().MyChatLock; } catch (e) {}
    if (!L) L = window.MyChatLock;
    return L;
  }
  function lockIsSet() {
    var L = getLock();
    if (!L) return false;
    if (L.count && L.count() > 0) return true;
    try {
      var u = localStorage.getItem("mychat_user") || "";
      if (localStorage.getItem("mychat_pin_on_" + u) === "1") return true;
      if (localStorage.getItem("mychat_icon_lock") === "1") return true;
    } catch (e) {}
    return false;
  }

  /* Lock with the lock page on screen (used by "Lock the app" only) */
  function lockApp() {
    var L = getLock();
     if (!L || !lockIsSet() || !L.lockNow) {
      showMsg("Set up App lock first (Settings > App lock)");
      return false;
    }
    return L.lockNow() !== false;
  }

  /* Silent lock: nothing is drawn. Only the "unlocked" flag is removed,
     so the lock page shows when the user comes back to MyChat. */
  function lockSilent() {
    if (!lockIsSet()) return false;
    try {
          sessionStorage.removeItem("mychat_unl");
      localStorage.removeItem("mychat_unl");
      sessionStorage.removeItem("mychat_unl_pin");
      localStorage.removeItem("mychat_unl_pin");
      sessionStorage.removeItem("mychat_disg_ok");
      localStorage.removeItem("mychat_disg_ls");
    } catch (e) {}
    return true;
  }

  /* Close the app. If the browser does not allow it, show a white page. */
  function closeApp() {
    try { getTop().close(); } catch (e) {}
    try { window.close(); } catch (e) {}
    setTimeout(function () {
      try { getTop().location.replace("about:blank"); }
      catch (e) { try { window.location.replace("about:blank"); } catch (x) {} }
    }, 250);
  }

  var KINDS = ["url", "lock", "both", "lockclose"];
  function panic(sign) {
    var c = readLocal();
    if (!active(c)) return;
    var kind = sign < 0 ? c.up : c.down;
    if (KINDS.indexOf(kind) < 0) kind = sign < 0 ? "url" : "lock";

    if (kind === "url") {
      openUrl(pickUrl(c));
    } else if (kind === "lock") {
      lockApp();
    } else if (kind === "both") {
      /* open first, at once. Then lock silently in the same moment. */
      var u = pickUrl(c);
      openUrl(u);
      lockSilent();
    } else if (kind === "lockclose") {
      lockSilent();
      closeApp();
    } else if (kind === "logout") {
      logout();
    }
  }

  /* ---------- drag on a round button (copied from the demo) ---------- */
  function attachDrag(btn, onTap) {
    var sx = 0, sy = 0, pid = null, armed = false, sign = 0, on = false, dragged = false;
    var RING = "0 0 0 4px rgba(76,175,122,0.25), 0 0 0 5px #d23b3b";
    var keepShadow = "";
    btn.style.touchAction = "none";
    btn.style.userSelect = "none";
    btn.style.webkitUserSelect = "none";
    btn.style.webkitTouchCallout = "none";
    btn.addEventListener("pointerdown", function (e) {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      pid = e.pointerId; sx = e.clientX; sy = e.clientY; armed = false;
      dragged = false;
      on = active(readLocal());
      keepShadow = btn.style.boxShadow;
      try { btn.setPointerCapture(pid); } catch (x) {}
      btn.style.transition = "none";
      btn.style.willChange = "transform";
    });
    btn.addEventListener("pointermove", function (e) {
      if (e.pointerId !== pid || !on) return;
      var dx = e.clientX - sx, dy = e.clientY - sy;
      var up = -dy >= TH && -dy >= Math.abs(dx);
      var left = -dx >= TH && -dx >= Math.abs(dy);
      var a = up || left;
      sign = up ? -1 : 1;
          var mx = Math.abs(dx) > Math.abs(dy);
      var v = Math.max(-70, Math.min(0, mx ? dx : dy));
      btn._tr = mx ? "translate3d(" + v + "px,0,0)" : "translate3d(0," + v + "px,0)";
      if (!btn._raf) {
        btn._raf = requestAnimationFrame(function () {
          btn._raf = 0;
          if (pid === null) return;
          btn.style.transform = btn._tr;
        });
      }
      if (a !== armed) {
        armed = a;
             if (a) btn.style.setProperty("box-shadow", RING, "important");
        else btn.style.removeProperty("box-shadow");
        if (a && navigator.vibrate) { try { navigator.vibrate(20); } catch (x) {} }
      }
    });
    function end(e, cancel) {
      if (e.pointerId !== pid) return;
      pid = null;
      var d = Math.hypot(e.clientX - sx, e.clientY - sy);
      btn.style.transition = "transform .18s, box-shadow .15s";
      btn.style.transform = "";
      btn.style.removeProperty("box-shadow");
      if (cancel) { armed = false; return; }
      if (armed) { armed = false; dragged = true; panic(sign); }
      else if (d >= 10) dragged = true;
    }
    btn.addEventListener("pointerup", function (e) { end(e, false); });
    btn.addEventListener("pointercancel", function (e) { end(e, true); });
    btn.addEventListener("click", function (e) { if (!dragged) onTap(); dragged = false; });
    btn.addEventListener("mousedown", function (e) { e.preventDefault(); });
  }

  window.MyChatPanic = {
    logout: logout,
    attachDrag: attachDrag,
    registerSocket: registerSocket,
    disconnectSockets: disconnectAll,
    panic: panic
  };

  pull();
})();
