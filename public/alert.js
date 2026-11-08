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

  var calBtn = document.getElementById("calBtn");
  var isChat = !!calBtn;

  if (!("Notification" in window)) return;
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

  /* ---- Chat page: alert button + picker ---- */
  var chatId = Number(new URLSearchParams(location.search).get("id"));
   var dots = document.createElement("button");
  dots.className = "iconbtn";
  dots.type = "button";
  dots.setAttribute("aria-label", "Menu");
  dots.style.cssText = "font-size:24px;line-height:1;color:#1f5a36";
  dots.innerHTML = "&#8942;";
  calBtn.parentNode.insertBefore(dots, calBtn.nextSibling);

  dots.onclick = function (e) {
    e.stopPropagation();
    var old = document.getElementById("chatMenu");
    if (old) { old.remove(); return; }
    var m = mk("div", "position:fixed;top:64px;right:12px;z-index:250;background:#fff;border-radius:12px;box-shadow:0 2px 12px rgba(0,0,0,.25);overflow:hidden");
    m.id = "chatMenu";
    var it = mk("button", "display:block;width:100%;border:none;background:none;padding:13px 20px;font-size:15px;color:#1f5a36;cursor:pointer;text-align:left;white-space:nowrap", "Special alert");
    it.onclick = function () { m.remove(); openSpecial(); };
    m.appendChild(it);
    document.body.appendChild(m);
  };
  document.addEventListener("click", function () {
    var o = document.getElementById("chatMenu");
    if (o) o.remove();
  });

  function openSpecial() {
    var ov = mk("div", "position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:300;display:flex;align-items:center;justify-content:center;padding:16px");
    var box = mk("div", "background:#fff;border-radius:14px;width:100%;max-width:340px;padding:16px;display:flex;flex-direction:column;gap:10px;font-size:15px");
    var fs = "padding:10px;border:1px solid #d5ded5;border-radius:10px;font-size:15px;width:100%;box-sizing:border-box";
    box.innerHTML = '<b style="color:#1f5a36">Send alert</b>';
    var sel = mk("select", fs);
    TYPES.forEach(function (t, i) { var o = document.createElement("option"); o.value = i; o.textContent = t; sel.appendChild(o); });
    var code = mk("input", fs); code.type = "text"; code.inputMode = "numeric"; code.maxLength = 6; code.placeholder = "Code number (1 to 6 digits)";
    var vib = mk("select", fs);
    [1, 2, 3].forEach(function (n) { var o = document.createElement("option"); o.value = n; o.textContent = "Vibrate " + n + (n > 1 ? " times" : " time"); vib.appendChild(o); });
    var msg = mk("div", "font-size:13px;color:#b3402f;min-height:16px");
    var send = mk("button", "padding:11px;border:none;border-radius:20px;background:#4caf7a;color:#fff;font-weight:600;font-size:14px;cursor:pointer", "Send");
    var cancel = mk("button", "padding:11px;border:none;border-radius:20px;background:#eaf7ee;color:#1f5a36;font-weight:600;font-size:14px;cursor:pointer", "Cancel");
    [sel, code, vib, msg, send, cancel].forEach(function (e) { box.appendChild(e); });
    ov.appendChild(box);
    document.body.appendChild(ov);
    cancel.onclick = function () { ov.remove(); };
    ov.onclick = function (e) { if (e.target === ov) ov.remove(); };

    send.onclick = async function () {
      msg.style.color = "#b3402f";
      if (!/^[0-9]{1,6}$/.test(code.value.trim())) { msg.textContent = "Code must be 1 to 6 digits"; return; }
      send.disabled = true;
      try {
        var r = await fetch(API + "/send", {
          method: "POST", headers: hdr(),
          body: JSON.stringify({ chatId: chatId, type: Number(sel.value), code: code.value.trim(), vibrate: Number(vib.value) })
        });
        var d = await r.json();
        if (r.ok) { msg.style.color = "#1f8a4c"; msg.textContent = "Sent"; setTimeout(function () { ov.remove(); }, 700); return; }
        msg.textContent = d.error || "Failed";
      } catch (e) { msg.textContent = "Cannot reach the server"; }
      send.disabled = false;
    };
  };
})();
