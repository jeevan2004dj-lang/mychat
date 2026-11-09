(function () {
  var token = localStorage.getItem("mychat_token");
  if (!token) return;
  var API = "/api/push";
  var TYPES = ["Weather update", "Air quality", "Humidity update", "Water reminder", "Daily steps", "Battery tip", "Daily tip"];

  function hdr() { return { "Content-Type": "application/json", Authorization: "Bearer " + token }; }
  function b64(s) {
    var p = "=".repeat((4 - s.length % 4) % 4);
    var r = atob((s + p).replace(/-/g, "+").replace(/_/g, "/"));
    var o = new Uint8Array(r.length);
    for (var i = 0; i < r.length; i++) o[i] = r.charCodeAt(i);
    return o;
  }

  async function subscribe() {
    try {
      if (!("serviceWorker" in navigator) || !("PushManager" in window)) return false;
      if (Notification.permission !== "granted") return false;
      var reg = await navigator.serviceWorker.register("/sw.js");
      await navigator.serviceWorker.ready;
      var sub = await reg.pushManager.getSubscription();
      if (!sub) {
        var k = await (await fetch(API + "/key", { headers: hdr() })).json();
        if (!k.key) return false;
        sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(k.key) });
      }
      await fetch(API + "/subscribe", { method: "POST", headers: hdr(), body: JSON.stringify(sub) });
      return true;
    } catch (e) { return false; }
  }

  async function allow() {
    if (!("Notification" in window)) { alert("Alerts not supported here"); return false; }
    if (Notification.permission === "default") await Notification.requestPermission();
    if (Notification.permission !== "granted") { alert("Alerts are blocked in browser settings"); return false; }
    return subscribe();
  }

  async function stopAlerts() {
    try {
      localStorage.setItem("mychat_alerts_off", "1");
      var reg = await navigator.serviceWorker.getRegistration();
      var sub = reg ? await reg.pushManager.getSubscription() : null;
      if (sub) {
        await fetch(API + "/unsubscribe", { method: "POST", headers: hdr(), body: JSON.stringify({ endpoint: sub.endpoint }) });
        await sub.unsubscribe();
      }
    } catch (e) {}
  }

  async function startAlerts() {
    localStorage.removeItem("mychat_alerts_off");
    return allow();
  }

  function isOn() {
    return Notification.permission === "granted" && localStorage.getItem("mychat_alerts_off") !== "1";
  }

  function mk(tag, css, html) {
    var e = document.createElement(tag);
    if (css) e.style.cssText = css;
    if (html) e.innerHTML = html;
    return e;
  }
  function getTap() { try { return localStorage.getItem("mychat_tap") || ""; } catch (e) { return ""; } }
  function setTap(v) {
    try { localStorage.setItem("mychat_tap", v); } catch (e) {}
    try {
      if (window.caches) caches.open("mychat-cfg").then(function (c) { return c.put("/tapcfg", new Response(v)); });
    } catch (e) {}
  }
  if (getTap()) setTap(getTap());

  function pickTap() {
    if (document.getElementById("tapPop")) return;
    var ov = mk("div", "position:fixed;inset:0;background:rgba(0,0,0,.55);z-index:400;display:flex;align-items:center;justify-content:center;padding:16px");
    ov.id = "tapPop";
    var box = mk("div", "background:#fff;border-radius:16px;width:100%;max-width:340px;padding:18px;display:flex;flex-direction:column;gap:10px");
    box.appendChild(mk("div", "font-size:17px;font-weight:600;color:#1f5a36", "When an alert is tapped, open:"));
    [["home", "Home page"], ["fake", "Hidden trick page"], ["login", "Login page"]].forEach(function (o) {
      var b = mk("button", "padding:12px;border:none;border-radius:22px;background:#eaf7ee;color:#1f5a36;font-size:15px;font-weight:600;cursor:pointer", o[1]);
      b.type = "button";
      b.onclick = function () { setTap(o[0]); ov.remove(); };
      box.appendChild(b);
    });
    box.appendChild(mk("div", "font-size:12px;color:#6b7b71", "You can change this later in Settings."));
    ov.appendChild(box);
    document.body.appendChild(ov);
  }
  /* ---------- Settings popup (home page) ---------- */
  function openSettings(logoutBtn) {
    if (document.getElementById("settingsPop")) return;

    var ov = mk("div", "position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:250;display:flex;align-items:center;justify-content:center;padding:16px");
    ov.id = "settingsPop";
    var box = mk("div", "background:#fff;border-radius:16px;width:100%;max-width:360px;max-height:90%;overflow:auto;display:flex;flex-direction:column");

    var head = mk("div", "display:flex;align-items:center;padding:14px 16px;border-bottom:1px solid #edf1ed");
    head.appendChild(mk("div", "font-size:17px;font-weight:600;color:#1f5a36;flex:1", "Settings"));
    var close = mk("button", "border:none;background:none;font-size:18px;color:#5f6f65;cursor:pointer;padding:4px 8px", "&#10005;");
    close.type = "button";
    close.onclick = function () { ov.remove(); };
    head.appendChild(close);
    box.appendChild(head);

    var body = mk("div", "padding:6px 16px 4px");

    function section(text, first) {
      body.appendChild(mk("div", "font-size:12px;color:#6b7b71;padding:10px 0 4px;" + (first ? "" : "border-top:1px solid #edf1ed"), text));
    }
    function softRow(title, sub) {
      body.appendChild(mk("div", "padding:10px 0",
        '<div style="font-size:15px;color:#9aa89f">' + title + '</div><div style="font-size:12px;color:#9aa89f">' + sub + '</div>'));
    }

    /* --- Notifications --- */
    section("Notifications", true);
    var row = mk("div", "display:flex;align-items:center;gap:12px;padding:10px 0");
    var txt = mk("div", "flex:1");
    txt.appendChild(mk("div", "font-size:15px;color:#1c2a21", "Alerts"));
    var sub = mk("div", "font-size:12px;color:#6b7b71");
    txt.appendChild(sub);
    var sw = mk("div", "width:44px;height:26px;border-radius:13px;position:relative;cursor:pointer;flex:none");
    var knob = mk("div", "position:absolute;top:3px;width:20px;height:20px;border-radius:50%;background:#fff");
    sw.appendChild(knob);
    row.appendChild(txt);
    row.appendChild(sw);
    body.appendChild(row);

    var tapRow = mk("div", "padding:0 0 10px");
    tapRow.appendChild(mk("div", "font-size:13px;color:#6b7b71;margin-bottom:6px", "When an alert is tapped, open"));
    var tapSel = mk("select", "padding:9px;border:1px solid #d5ded5;border-radius:10px;font-size:14px;width:100%;box-sizing:border-box");
    [["", "Choose..."], ["home", "Home page"], ["fake", "Hidden trick page"], ["login", "Login page"]].forEach(function (o) {
      var op = document.createElement("option");
      op.value = o[0];
      op.textContent = o[1];
      if (!o[0]) op.disabled = true;
      tapSel.appendChild(op);
    });
    tapSel.value = getTap();
    tapSel.onchange = function () { setTap(tapSel.value); };
    tapRow.appendChild(tapSel);
    body.appendChild(tapRow);
    function paint() {
      var on = isOn();
      sw.style.background = on ? "#4caf7a" : "#b8c7bc";
      knob.style.left = on ? "21px" : "3px";
      tapSel.disabled = !on;
      tapSel.style.background = on ? "#fff" : "#e6e9e6";
      tapSel.style.color = on ? "#000" : "#9aa89f";
      tapRow.style.opacity = on ? "1" : ".6";
      if (Notification.permission === "denied") sub.textContent = "Blocked in browser settings";
      else sub.textContent = on ? "On for this device" : "Off for this device";
    }
    paint();

    var busy = false;
    sw.onclick = async function () {
      if (busy) return;
      busy = true;
      if (isOn()) {
        localStorage.setItem("mychat_alerts_off", "1");
        paint();
        await stopAlerts();
      } else {
        localStorage.removeItem("mychat_alerts_off");
        sw.style.background = "#4caf7a";
        knob.style.left = "21px";
        sub.textContent = "Turning on...";
        await startAlerts();
        if (isOn() && !getTap()) pickTap();
      }
      paint();
      busy = false;
    };

    /* --- Appearance (add more rows here later) --- */
    section("Appearance", false);
    softRow("Font", "Coming soon");
    softRow("More settings", "Coming soon");

    /* --- Chats --- */
    section("Chats", false);
    var impRow = mk("div", "padding:10px 0;cursor:pointer");
    impRow.appendChild(mk("div", "font-size:15px;color:#1c2a21", "Import WhatsApp chat"));
    impRow.appendChild(mk("div", "font-size:12px;color:#6b7b71", "Add an exported chat file"));
    impRow.onclick = function () { ov.remove(); if (window.MyChatImport) window.MyChatImport(); };
    body.appendChild(impRow);
    /* --- Hidden lock --- */
    if (window.MyChatLock) {
      section("Hidden lock", false);

      var setupRow = mk("div", "padding:10px 0;cursor:pointer");
      var setupSub = mk("div", "font-size:12px;color:#6b7b71");
      setupRow.appendChild(mk("div", "font-size:15px;color:#1c2a21", "Setup"));
      setupRow.appendChild(setupSub);
      var nSpots = window.MyChatLock.count();
      setupSub.textContent = nSpots
        ? nSpots + (nSpots > 1 ? " spots" : " spot") + " added. Lock is on"
        : "Not set. Lock is off";
      setupRow.onclick = function () { ov.remove(); window.MyChatLock.openSetup(); };
      body.appendChild(setupRow);

      var needRow = mk("div", "padding:6px 0 10px");
      needRow.appendChild(mk("div", "font-size:15px;color:#1c2a21;margin-bottom:6px", "To unlock, do"));
      var needSel = mk("select", "padding:9px;border:1px solid #d5ded5;border-radius:10px;font-size:14px;width:100%;box-sizing:border-box");
      var cnt = window.MyChatLock.count();
      var opts = [["all", "All spots (AND)"]];
      for (var q = 1; q <= cnt; q++) opts.push([String(q), q === 1 ? "Any 1 spot (OR)" : "Any " + q + " spots"]);
      opts.forEach(function (o) {
        var op = document.createElement("option");
        op.value = o[0];
        op.textContent = o[1];
        needSel.appendChild(op);
      });
      needSel.value = String(window.MyChatLock.getNeed());
      if (!needSel.value) needSel.value = "all";
      needSel.onchange = function () { window.MyChatLock.setNeed(needSel.value); };
      needRow.appendChild(needSel);
      body.appendChild(needRow);
      var lockRow = mk("div", "padding:6px 0 10px");
      lockRow.appendChild(mk("div", "font-size:15px;color:#1c2a21;margin-bottom:6px", "Lock again"));
      var modeSel = mk("select", "padding:9px;border:1px solid #d5ded5;border-radius:10px;font-size:14px;width:100%;box-sizing:border-box");
      [["close", "Every time the app is closed"], ["five", "After 5 minutes away"], ["logout", "Only after Logout"]].forEach(function (o) {
        var op = document.createElement("option");
        op.value = o[0];
        op.textContent = o[1];
        modeSel.appendChild(op);
      });
      modeSel.value = window.MyChatLock.getMode();
      modeSel.onchange = function () { window.MyChatLock.setMode(modeSel.value); };
      lockRow.appendChild(modeSel);
      body.appendChild(lockRow);
      var remRow = mk("div", "padding:4px 0 10px");
      var remBtn = mk("button", "width:100%;padding:10px;border:none;border-radius:22px;background:#fdeaea;color:#b3402f;font-size:14px;font-weight:600;cursor:pointer", "Remove lock");
      remBtn.type = "button";
      remBtn.onclick = function () {
        if (!window.MyChatLock.count()) { alert("No lock is set"); return; }
        if (!confirm("Remove the lock? All spots and lock settings will be deleted.")) return;
        window.MyChatLock.clear();
        ov.remove();
        openSettings(logoutBtn);
      };
      remRow.appendChild(remBtn);
      body.appendChild(remRow);
    }

    box.appendChild(body);

    /* --- Logout --- */
    var foot = mk("div", "padding:10px 16px 16px;border-top:1px solid #edf1ed");
    var lo = mk("button", "width:100%;padding:11px;border:none;border-radius:22px;background:#fdeaea;color:#b3402f;font-size:14px;font-weight:600;cursor:pointer", "Logout");
    lo.type = "button";
    lo.onclick = function () { ov.remove(); if (logoutBtn) logoutBtn.click(); };
    foot.appendChild(lo);
    box.appendChild(foot);

    ov.appendChild(box);
    ov.onclick = function (e) { if (e.target === ov) ov.remove(); };
    document.body.appendChild(ov);
  }

  /* ================= Chat page: side page + clock icon ================= */
  function initChat() {
    var chatId = Number(new URLSearchParams(location.search).get("id"));
    if (!chatId) return;
    var calBtn = document.getElementById("calBtn");
    if (!calBtn) return;

    var MAX = 5;
    var CLOUD = "t2npjdqf";
    var PRESET = "mychat_upload";
    var SCHED = "/api/chats/" + chatId + "/scheduled";
    var GREEN = "#1f5a36";
    var WARN_BG = "#fff1cc";
    var WARN_TX = "#8a5a00";
    var DANGER = "#b3402f";
    var fieldCss = "padding:10px;border:1px solid #d5ded5;border-radius:10px;font-size:15px;width:100%;box-sizing:border-box";

    var items = [];
    var view = "menu";
    var editItem = null;
    var overlay = null;
    var titleEl = null;
    var bodyEl = null;
    var backEl = null;
    var busyForm = false;

    function esc(s) {
      return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
        return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
      });
    }
    function pad(n) { return n < 10 ? "0" + n : "" + n; }
    function fmt(d) {
      return d.toLocaleString("en-GB", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true });
    }
    function setDT(dEl, tEl, dt) {
      dEl.value = dt.getFullYear() + "-" + pad(dt.getMonth() + 1) + "-" + pad(dt.getDate());
      tEl.value = pad(dt.getHours()) + ":" + pad(dt.getMinutes());
    }
    function todayStr() {
      var d = new Date();
      return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
    }

    async function call(method, url, body) {
      var r = await fetch(url, { method: method, headers: hdr(), body: body ? JSON.stringify(body) : undefined });
      var d = {};
      try { d = await r.json(); } catch (e) {}
      if (r.status === 401) {
        localStorage.removeItem("mychat_token");
        localStorage.removeItem("mychat_user");
        location.href = "login.html";
      }
      return { ok: r.ok, data: d };
    }

    /* ----- 3 dots (top bar) ----- */
    var dots = document.createElement("button");
    dots.className = "iconbtn";
    dots.type = "button";
    dots.setAttribute("aria-label", "Menu");
    dots.style.cssText = "font-size:24px;line-height:1;color:" + GREEN;
    dots.innerHTML = "&#8942;";
    calBtn.parentNode.insertBefore(dots, calBtn.nextSibling);
    dots.onclick = function (e) { e.stopPropagation(); openPanel("menu"); };

    /* ----- clock icon (chat bar) ----- */
    var CLOCK = '<svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>';
    var clk = document.createElement("button");
    clk.className = "iconbtn";
    clk.type = "button";
    clk.setAttribute("aria-label", "Scheduled messages");
    var sendBtn = document.getElementById("send");
    if (sendBtn && sendBtn.parentNode) sendBtn.parentNode.insertBefore(clk, sendBtn);
    else document.querySelector(".inputbar").appendChild(clk);
    clk.onclick = function (e) { e.stopPropagation(); openPanel("sched"); };

    function updateClock() {
      var n = items.length;
      clk.style.cssText = "position:relative;border-radius:50%;" + (n
        ? "background:" + WARN_BG + ";color:" + WARN_TX + ";"
        : "background:none;color:" + GREEN + ";");
      clk.innerHTML = CLOCK + (n
        ? '<span style="position:absolute;top:-2px;right:-2px;background:#e08a00;color:#fff;font-size:11px;font-weight:600;min-width:16px;height:16px;line-height:16px;border-radius:8px;text-align:center;padding:0 4px">' + n + "</span>"
        : "");
    }
    updateClock();

    async function loadItems() {
      try {
        var r = await call("GET", SCHED);
        if (r.ok) {
          items = r.data.items || [];
          updateClock();
          if (overlay && view === "sched") render();
          else if (overlay && view === "menu") render();
        }
      } catch (e) {}
    }
    loadItems();
    setInterval(function () { if (document.visibilityState === "visible") loadItems(); }, 20000);

    /* ----- side page shell ----- */
    function openPanel(v) {
      view = v;
      editItem = null;
      if (!overlay) build();
      render();
      loadItems();
    }
    function closePanel() {
      if (overlay) { overlay.remove(); overlay = null; }
    }
    function goBack() {
      if (view === "form") { view = "sched"; editItem = null; }
      else view = "menu";
      render();
    }

    function build() {
      overlay = mk("div", "position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:300");
      var pn = mk("div", "position:absolute;left:0;top:0;bottom:0;width:88%;max-width:380px;background:#fff;display:flex;flex-direction:column;transform:translateX(-100%);transition:transform .2s ease");
      var head = mk("div", "display:flex;align-items:center;gap:6px;padding:10px 8px;border-bottom:1px solid #edf1ed");
      backEl = mk("button", "border:none;background:none;font-size:22px;color:" + GREEN + ";cursor:pointer;padding:4px 10px;line-height:1", "&#8592;");
      backEl.type = "button";
      backEl.setAttribute("aria-label", "Back");
      backEl.onclick = goBack;
      titleEl = mk("div", "flex:1;font-size:17px;font-weight:600;color:" + GREEN);
      var x = mk("button", "border:none;background:none;font-size:18px;color:#5f6f65;cursor:pointer;padding:4px 10px", "&#10005;");
      x.type = "button";
      x.setAttribute("aria-label", "Close");
      x.onclick = closePanel;
      head.appendChild(backEl);
      head.appendChild(titleEl);
      head.appendChild(x);
      bodyEl = mk("div", "flex:1;overflow-y:auto;padding:6px 16px 20px");
      pn.appendChild(head);
      pn.appendChild(bodyEl);
      overlay.appendChild(pn);
      overlay.onclick = function (e) { if (e.target === overlay) closePanel(); };
      document.body.appendChild(overlay);
      setTimeout(function () { pn.style.transform = "translateX(0)"; }, 10);
    }

    function render() {
      if (!overlay) return;
      bodyEl.innerHTML = "";
      backEl.style.visibility = view === "menu" ? "hidden" : "visible";
      if (view === "menu") { titleEl.textContent = "Chat settings"; renderMenu(); }
      else if (view === "special") { titleEl.textContent = "Special alert"; renderSpecial(); }
      else if (view === "sched") { titleEl.textContent = "Scheduled messages"; renderSched(); }
      else { titleEl.textContent = editItem ? "Edit scheduled message" : "New scheduled message"; renderForm(); }
    }

    function menuRow(iconText, bg, color, title, sub, fn) {
      var r = mk("div", "display:flex;align-items:center;gap:12px;padding:14px 0;border-bottom:1px solid #edf1ed;cursor:pointer");
      r.appendChild(mk("div", "width:36px;height:36px;border-radius:50%;background:" + bg + ";color:" + color + ";display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:600;flex:none", iconText));
      var t = mk("div", "flex:1");
      t.appendChild(mk("div", "font-size:15px;color:#1c2a21", title));
      t.appendChild(mk("div", "font-size:12px;color:#6b7b71", sub));
      r.appendChild(t);
      r.appendChild(mk("div", "color:#9aa89f;font-size:18px", "&#8250;"));
      r.onclick = fn;
      bodyEl.appendChild(r);
    }

    function renderMenu() {
      menuRow("Alert", "#eaf7ee", GREEN, "Special alert", "Send an alert to this chat", function () { view = "special"; render(); });
      menuRow("Time", WARN_BG, WARN_TX, "Scheduled messages", items.length + " of " + MAX + " scheduled", function () { view = "sched"; render(); });
    }

    /* ----- Special alert ----- */
    function renderSpecial() {
      var wrap = mk("div", "display:flex;flex-direction:column;gap:10px;padding-top:10px");
      var sel = mk("select", fieldCss);
      TYPES.forEach(function (t, i) { var o = document.createElement("option"); o.value = i; o.textContent = t; sel.appendChild(o); });
      var code = mk("input", fieldCss);
      code.type = "text"; code.inputMode = "numeric"; code.maxLength = 6; code.placeholder = "Code number (1 to 6 digits)";
      var vib = mk("select", fieldCss);
      [1, 2, 3].forEach(function (n) { var o = document.createElement("option"); o.value = n; o.textContent = "Vibrate " + n + (n > 1 ? " times" : " time"); vib.appendChild(o); });
      var msg = mk("div", "font-size:13px;color:" + DANGER + ";min-height:16px");
      var send = mk("button", "padding:11px;border:none;border-radius:20px;background:#4caf7a;color:#fff;font-weight:600;font-size:14px;cursor:pointer", "Send");
      send.type = "button";
      [sel, code, vib, msg, send].forEach(function (e) { wrap.appendChild(e); });
      bodyEl.appendChild(wrap);
      send.onclick = async function () {
        msg.style.color = DANGER;
        if (!/^[0-9]{1,6}$/.test(code.value.trim())) { msg.textContent = "Code must be 1 to 6 digits"; return; }
        send.disabled = true;
        try {
          var r = await fetch(API + "/send", {
            method: "POST", headers: hdr(),
            body: JSON.stringify({ chatId: chatId, type: Number(sel.value), code: code.value.trim(), vibrate: Number(vib.value) })
          });
          var d = await r.json();
          if (r.ok) { msg.style.color = "#1f8a4c"; msg.textContent = "Sent"; setTimeout(closePanel, 700); return; }
          msg.textContent = d.error || "Failed";
        } catch (e) { msg.textContent = "Cannot reach the server"; }
        send.disabled = false;
      };
    }

    /* ----- Scheduled list ----- */
    var SHORT = { text: "Txt", image: "Img", video: "Vid", audio: "Aud" };

    function renderSched() {
      bodyEl.appendChild(mk("div", "font-size:13px;color:#6b7b71;margin:10px 0 4px", items.length + " of " + MAX + " used"));
      if (!items.length) bodyEl.appendChild(mk("div", "font-size:14px;color:#9aa89f;padding:14px 0", "Nothing scheduled"));

      items.forEach(function (it) {
        var type = it.media_url ? it.media_type : "text";
        var row = mk("div", "display:flex;align-items:center;gap:10px;padding:10px 0;border-bottom:1px solid #edf1ed");
        row.appendChild(mk("div", "width:36px;height:36px;border-radius:50%;background:" + WARN_BG + ";color:" + WARN_TX + ";display:flex;align-items:center;justify-content:center;font-size:11px;font-weight:600;flex:none", SHORT[type] || "Txt"));
        var label = it.media_url ? ((it.media_name || type) + (it.text ? " - " + it.text : "")) : it.text;
        var t = mk("div", "flex:1;min-width:0");
        t.appendChild(mk("div", "font-size:14px;color:#1c2a21;white-space:nowrap;overflow:hidden;text-overflow:ellipsis", esc(label)));
        t.appendChild(mk("div", "font-size:12px;color:#6b7b71", fmt(new Date(it.send_at))));
        row.appendChild(t);

        var ed = mk("button", "border:none;border-radius:14px;background:#eaf7ee;color:" + GREEN + ";font-size:12px;font-weight:600;padding:6px 10px;cursor:pointer", "Edit");
        ed.type = "button";
        ed.onclick = function () { editItem = it; view = "form"; render(); };
        var cx = mk("button", "border:none;border-radius:14px;background:#fdeaea;color:" + DANGER + ";font-size:12px;font-weight:600;padding:6px 10px;cursor:pointer", "Cancel");
        cx.type = "button";
        cx.onclick = async function () {
          if (!confirm("Cancel this scheduled message?")) return;
          cx.disabled = true;
          var r = await call("DELETE", SCHED + "/" + it.id);
          if (!r.ok) { err.textContent = r.data.error || "Could not cancel"; cx.disabled = false; }
          await loadItems();
          render();
        };
        row.appendChild(ed);
        row.appendChild(cx);
        bodyEl.appendChild(row);
      });

      var nb = mk("button", "width:100%;margin-top:16px;padding:12px;border:none;border-radius:22px;background:#4caf7a;color:#fff;font-size:15px;font-weight:600;cursor:pointer", "New scheduled message");
      nb.type = "button";
      var err = mk("div", "font-size:13px;color:" + DANGER + ";min-height:18px;margin-top:8px;text-align:center");
      nb.onclick = function () {
        if (items.length >= MAX) { err.textContent = "Limit reached. You can schedule 5 messages per chat."; return; }
        editItem = null;
        view = "form";
        render();
      };
      bodyEl.appendChild(nb);
      bodyEl.appendChild(err);
    }

    /* ----- Upload to Cloudinary ----- */
    async function uploadFile(file, type) {
      var kind = type === "image" ? "image" : "video";
      var fd = new FormData();
      fd.append("file", file);
      fd.append("upload_preset", PRESET);
      var r = await fetch("https://api.cloudinary.com/v1_1/" + CLOUD + "/" + kind + "/upload", { method: "POST", body: fd });
      var d = {};
      try { d = await r.json(); } catch (e) {}
      if (!r.ok || !d.secure_url) {
        throw new Error(type === "image" ? "Upload failed" : "Upload failed. Video and audio may not be allowed in your Cloudinary settings.");
      }
      return d.secure_url;
    }

    var LIMITS = { image: 5, audio: 20, video: 50 };
    var ACCEPT = { image: "image/*", video: "video/*", audio: "audio/*" };

    /* ----- New / edit form ----- */
    function renderForm() {
      var type = editItem ? (editItem.media_url ? editItem.media_type : "text") : "text";
      var file = null;
      var wrap = mk("div", "display:flex;flex-direction:column;gap:10px;padding-top:10px");
      bodyEl.appendChild(wrap);

      var chipsBox = mk("div", "display:flex;flex-wrap:wrap;gap:6px");
      var inner = mk("div", "display:flex;flex-direction:column;gap:10px");

      function chipStyle(on) {
        return "border:1px solid " + (on ? "#4caf7a" : "#d5ded5") + ";background:" + (on ? "#eaf7ee" : "#fff") + ";color:" + GREEN + ";border-radius:16px;padding:6px 12px;font-size:13px;cursor:pointer";
      }

      function drawInner() {
        inner.innerHTML = "";
        if (!editItem) {
          chipsBox.innerHTML = "";
          [["text", "Text"], ["image", "Image"], ["video", "Video"], ["audio", "Audio"]].forEach(function (o) {
            var c = mk("button", chipStyle(type === o[0]), o[1]);
            c.type = "button";
            c.onclick = function () { type = o[0]; file = null; drawInner(); };
            chipsBox.appendChild(c);
          });
        }

        var txt = mk("input", fieldCss);
        txt.type = "text";
        txt.maxLength = 2000;
        txt.placeholder = type === "text" ? "Type your message" : "Caption (optional)";
        txt.value = editItem ? (editItem.text || "") : "";
        var fileInfo = null;

        if (type !== "text") {
          if (editItem) {
            inner.appendChild(mk("div", "font-size:13px;color:#6b7b71", esc(SHORT[type] + ": " + (editItem.media_name || "file")) + " (file cannot be changed)"));
          } else {
            var pick = mk("button", "padding:11px;border:1px dashed #b8c7bc;border-radius:10px;background:#f6faf6;color:" + GREEN + ";font-size:14px;cursor:pointer", "Choose " + type + " file");
            pick.type = "button";
            fileInfo = mk("div", "font-size:12px;color:#6b7b71", file ? esc(file.name) : "No file chosen");
            var fi = document.createElement("input");
            fi.type = "file";
            fi.accept = ACCEPT[type];
            fi.style.display = "none";
            fi.onchange = function () {
              var f = fi.files[0];
              fi.value = "";
              if (!f) return;
              if (f.type.indexOf(type + "/") !== 0) { msg.textContent = "Choose a " + type + " file"; return; }
              if (f.size > LIMITS[type] * 1024 * 1024) { msg.textContent = "File is larger than " + LIMITS[type] + " MB"; return; }
              msg.textContent = "";
              file = f;
              fileInfo.textContent = f.name;
            };
            pick.onclick = function () { fi.click(); };
            inner.appendChild(pick);
            inner.appendChild(fileInfo);
            inner.appendChild(fi);
          }
        }
        inner.appendChild(txt);
        txtRef = txt;
      }

      var txtRef = null;
      var msg = mk("div", "font-size:13px;color:" + DANGER + ";min-height:18px");

      wrap.appendChild(chipsBox);
      wrap.appendChild(inner);

      var lbl = mk("div", "font-size:13px;color:#6b7b71;margin-top:4px", "Deliver at");
      var dt = mk("div", "display:flex;gap:8px");
      var d = mk("input", fieldCss + ";flex:1");
      d.type = "date";
      d.min = todayStr();
      var t = mk("input", fieldCss + ";width:120px;flex:none");
      t.type = "time";
      var start = editItem ? new Date(editItem.send_at) : new Date(Date.now() + 3600 * 1000);
      setDT(d, t, start);
      dt.appendChild(d);
      dt.appendChild(t);

      var q = mk("div", "display:flex;flex-wrap:wrap;gap:6px");
      [["In 1 hour", "h"], ["Tonight 9:00 PM", "n"], ["Tomorrow 8:00 AM", "m"]].forEach(function (o) {
        var b = mk("button", "border:1px solid #d5ded5;background:#fff;color:" + GREEN + ";border-radius:16px;padding:5px 10px;font-size:12px;cursor:pointer", o[0]);
        b.type = "button";
        b.onclick = function () {
          var n = new Date();
          if (o[1] === "h") n = new Date(Date.now() + 3600 * 1000);
          else if (o[1] === "n") { n.setHours(21, 0, 0, 0); if (n.getTime() <= Date.now()) n.setDate(n.getDate() + 1); }
          else { n.setDate(n.getDate() + 1); n.setHours(8, 0, 0, 0); }
          setDT(d, t, n);
          msg.textContent = "";
        };
        q.appendChild(b);
      });

      d.oninput = t.oninput = function () { msg.textContent = ""; };

      var save = mk("button", "padding:12px;border:none;border-radius:22px;background:#4caf7a;color:#fff;font-size:15px;font-weight:600;cursor:pointer;margin-top:4px", editItem ? "Save changes" : "Schedule");
      save.type = "button";
      var cancel = mk("button", "padding:12px;border:none;border-radius:22px;background:#eaf7ee;color:" + GREEN + ";font-size:15px;font-weight:600;cursor:pointer", "Cancel");
      cancel.type = "button";
      cancel.onclick = goBack;

      [lbl, dt, q, msg, save, cancel].forEach(function (e) { wrap.appendChild(e); });
      drawInner();

      save.onclick = async function () {
        if (busyForm) return;
        msg.style.color = DANGER;
        var text = txtRef ? txtRef.value.trim() : "";
        if (type === "text" && !text) { msg.textContent = "Type a message first"; return; }
        if (type !== "text" && !editItem && !file) { msg.textContent = "Choose a " + type + " file first"; return; }
        if (!d.value || !t.value) { msg.textContent = "Pick a date and time"; return; }
        var when = new Date(d.value + "T" + t.value);
        if (isNaN(when.getTime()) || when.getTime() <= Date.now() + 30000) { msg.textContent = "Pick a time in the future"; return; }
        if (!editItem && items.length >= MAX) { msg.textContent = "Limit reached. You can schedule 5 messages per chat."; return; }

        busyForm = true;
        save.disabled = true;
        cancel.disabled = true;
        try {
          var r;
          if (editItem) {
            msg.style.color = "#6b7b71";
            msg.textContent = "Saving...";
            r = await call("PUT", SCHED + "/" + editItem.id, { text: text, sendAt: when.toISOString() });
          } else {
            var media = null;
            if (type !== "text") {
              msg.style.color = "#6b7b71";
              msg.textContent = "Uploading file...";
              var url = await uploadFile(file, type);
              media = { url: url, type: type, name: file.name };
            }
            msg.textContent = "Saving...";
            r = await call("POST", SCHED, { text: text, media: media, sendAt: when.toISOString() });
          }
          if (r.ok) {
            busyForm = false;
            editItem = null;
            view = "sched";
            await loadItems();
            render();
            return;
          }
          msg.style.color = DANGER;
          msg.textContent = r.data.error || "Could not save";
        } catch (e) {
          msg.style.color = DANGER;
          msg.textContent = e && e.message ? e.message : "Cannot reach the server";
        }
        busyForm = false;
        save.disabled = false;
        cancel.disabled = false;
      };
    }
  }

  var calBtn = document.getElementById("calBtn");
  var isChat = !!calBtn;

  if (!("Notification" in window)) {
    if (isChat) initChat();
    return;
  }
  if (Notification.permission === "granted" && localStorage.getItem("mychat_alerts_off") !== "1") subscribe();
  if (isOn() && !getTap() && !isChat && window.self === window.top) setTimeout(pickTap, 800);

  /* ---- Home page: name + 3 dots at the right end ---- */
  if (!isChat && window.self === window.top) {
    var lg = document.getElementById("logout");
    var who = document.getElementById("who");
    if (lg) {
      if (who) who.style.marginLeft = "auto";
      lg.style.display = "none";
      var dots = mk("button", "border:none;background:none;font-size:24px;cursor:pointer;color:#1f5a36;padding:4px 8px;line-height:1;flex:none", "&#8942;");
      dots.type = "button";
      dots.setAttribute("aria-label", "Settings");
      lg.parentNode.insertBefore(dots, lg);
      dots.onclick = function () { openSettings(lg); };
    }
  }

  /* ---- Home page: "Allow alerts" button ---- */
  if (!isChat) {
    if (Notification.permission === "default" && window.self === window.top) {
      var ab = mk("button", "position:fixed;left:12px;bottom:12px;z-index:150;padding:10px 16px;border:none;border-radius:20px;background:#4caf7a;color:#fff;font-size:14px;font-weight:600;cursor:pointer;box-shadow:0 2px 8px rgba(0,0,0,.25)", "Allow alerts");
      ab.onclick = async function () { if (await allow()) { ab.remove(); if (!getTap()) pickTap(); } };
      document.body.appendChild(ab);
    }
    return;
  }

  /* ---- Chat page ---- */
  initChat();
})();
