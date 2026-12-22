(function () {
  var token = localStorage.getItem("mychat_token");
  if (!token) return;
  var API = "/api/push";
  var TYPES = ["Weather update", "Air quality", "Humidity update", "Water reminder", "Daily steps", "Battery tip", "Daily tip"];

  function hdr() { return { "Content-Type": "application/json", Authorization: "Bearer " + token }; }

  // Full logout (uses panic.js when it is loaded)
  function forceLogout() {
    if (window.MyChatPanic && window.MyChatPanic.logout) { window.MyChatPanic.logout(); return; }
    localStorage.removeItem("mychat_token");
    localStorage.removeItem("mychat_user");
    location.href = "login.html";
  }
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
    if (apk()) { alert("Turn on Alerts in MyChat Settings first"); return false; }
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

  function apk() {
    try { var C = window.Capacitor; return !!(C && C.isNativePlatform && C.isNativePlatform()); } catch (e) { return false; }
  }
  function isOn() {
    if (apk()) return !!localStorage.getItem("mychat_fcm") && localStorage.getItem("mychat_alerts_off") !== "1";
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
  window.MyChatAlerts = { isOn: isOn, start: startAlerts, stop: stopAlerts, getTap: getTap, setTap: setTap, pickTap: pickTap };
  // group.html calls MyChatHideLock.run("group", groupId, afterLock)
  window.MyChatHideLock = { run: function (kind, id, onDone) { return hideAndLock(kind, id, onDone); } };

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

  /* ---------- Scheduled messages (chat page): clock icon + side page ---------- */
  function initSchedule() {
    var cid = Number(new URLSearchParams(location.search).get("id"));
    if (!cid) return;
    var CH = "/api/chats/" + cid + "/scheduled";
    var CLOUD = "t2npjdqf";
    var PRESET = "mychat_upload";
    var items = [];
    var max = 5;
    var ov = null;        // the open side page (or null)
    var box = null;
    var view = "list";    // "list" or "form"
    var pickedFile = null;

    var FIELD = "padding:10px;border:1px solid #d5ded5;border-radius:10px;font-size:16px;width:100%;box-sizing:border-box;font-family:inherit";
    var GREEN = "padding:12px;border:none;border-radius:22px;background:#4caf7a;color:#fff;font-size:15px;font-weight:600;cursor:pointer";
    var SOFT = "padding:12px;border:none;border-radius:22px;background:#eaf7ee;color:#1f5a36;font-size:15px;font-weight:600;cursor:pointer";

    /* clock button with a count badge, placed after the calendar button */
    var btn = mk("button", "position:relative;color:var(--txt)");
    btn.className = "iconbtn";
    btn.type = "button";
    btn.setAttribute("aria-label", "Scheduled messages");
    btn.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>';
    var badge = mk("span", "position:absolute;top:2px;right:0;min-width:16px;height:16px;padding:0 4px;border-radius:8px;background:#4caf7a;color:#fff;font-size:11px;font-weight:600;line-height:16px;text-align:center;box-sizing:border-box;display:none");
    btn.appendChild(badge);

    async function call(method, url, body) {
      var res = await fetch(url, { method: method, headers: hdr(), body: body ? JSON.stringify(body) : undefined });
      if (res.status === 401) {
        forceLogout();
        throw new Error("Please login again");
      }
      var d = {};
      try { d = await res.json(); } catch (e) {}
      if (!res.ok) throw new Error(d.error || "Something went wrong");
      return d;
    }

    function paintBadge() {
      badge.style.display = items.length ? "block" : "none";
      badge.textContent = String(items.length);
    }

    async function load() {
      try {
        var d = await call("GET", CH);
        items = d.items || [];
        max = d.max || 5;
      } catch (e) { return; }
      paintBadge();
      if (ov && view === "list") drawList();
    }

    function p2(n) { return n < 10 ? "0" + n : "" + n; }
    function toLocalInput(d) {
      return d.getFullYear() + "-" + p2(d.getMonth() + 1) + "-" + p2(d.getDate()) + "T" + p2(d.getHours()) + ":" + p2(d.getMinutes());
    }
    function fmtWhen(iso) {
      return new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true });
    }
    function mediaLabel(it) {
      if (!it.media_url) return "";
      if (it.media_type === "image") return "\uD83D\uDCF7 Photo";
      if (it.media_type === "video") return "\uD83C\uDFA5 Video";
      return "\uD83C\uDFA4 Voice";
    }
    function kindOf(f) {
      var t = String(f.type || "");
      var e = String(f.name || "").split(".").pop().toLowerCase();
      if (/^image\//.test(t) || ["jpg", "jpeg", "png", "gif", "webp"].indexOf(e) >= 0) return "image";
      if (/^video\//.test(t) || ["mp4", "mov", "3gp", "mkv", "webm"].indexOf(e) >= 0) return "video";
      if (/^audio\//.test(t) || ["opus", "ogg", "mp3", "m4a", "aac", "amr", "wav"].indexOf(e) >= 0) return "audio";
      return "";
    }
    async function upload(file) {
      var kind = kindOf(file);
      if (!kind) throw new Error("Only photo, video or voice files");
      var limit = kind === "image" ? 5 : 50;
      if (file.size > limit * 1024 * 1024) throw new Error("File is larger than " + limit + " MB");
      var fd = new FormData();
      fd.append("file", file);
      fd.append("upload_preset", PRESET);
      var res = await fetch("https://api.cloudinary.com/v1_1/" + CLOUD + "/auto/upload", { method: "POST", body: fd });
      var d = await res.json();
      if (!res.ok || !d.secure_url) throw new Error("Upload failed");
      return { url: d.secure_url, type: kind, name: file.name };
    }

    /* ----- side page ----- */
    function fitPanel() {
      if (!ov) return;
      var vv = window.visualViewport;
      ov.style.top = vv ? vv.offsetTop + "px" : "0";
      ov.style.height = vv ? vv.height + "px" : "100%";
    }
    function onKey(e) {
      if (e.key !== "Escape" || !ov) return;
      if (view === "form") drawList(); else closePanel();
    }
    function openPanel() {
      if (ov) return;
      ov = mk("div", "position:fixed;left:0;right:0;top:0;height:100%;background:rgba(0,0,0,.4);z-index:260;display:flex;justify-content:flex-end");
      box = mk("div", "background:#fff;width:100%;max-width:380px;height:100%;display:flex;flex-direction:column;box-shadow:-2px 0 12px rgba(0,0,0,.25);transform:translateX(100%);transition:transform .2s");
      ov.appendChild(box);
      ov.onclick = function (e) { if (e.target === ov) closePanel(); };
      document.body.appendChild(ov);
      document.addEventListener("keydown", onKey);
      if (window.visualViewport) {
        window.visualViewport.addEventListener("resize", fitPanel);
        window.visualViewport.addEventListener("scroll", fitPanel);
      }
      fitPanel();
      drawList();
      setTimeout(function () { if (box) box.style.transform = "translateX(0)"; }, 10);
      load();
    }
    function closePanel() {
      if (!ov) return;
      document.removeEventListener("keydown", onKey);
      if (window.visualViewport) {
        window.visualViewport.removeEventListener("resize", fitPanel);
        window.visualViewport.removeEventListener("scroll", fitPanel);
      }
      ov.remove();
      ov = null;
      box = null;
      load();
    }
    function head(title, onBack, isClose) {
      var h = mk("div", "display:flex;align-items:center;gap:6px;padding:12px;border-bottom:1px solid #edf1ed;flex:none");
      var b = mk("button", "border:none;background:none;font-size:20px;color:#1f5a36;cursor:pointer;padding:4px 8px;line-height:1", isClose ? "&#10005;" : "&#8592;");
      b.type = "button";
      b.setAttribute("aria-label", isClose ? "Close" : "Back");
      b.onclick = onBack;
      h.appendChild(b);
      h.appendChild(mk("div", "font-size:17px;font-weight:600;color:#1f5a36;flex:1", title));
      return h;
    }

    /* ----- list view ----- */
    function card(it) {
      var c = mk("div", "border:1px solid #e2e9e2;border-radius:12px;padding:10px 12px;margin-bottom:10px");
            var rtxt = "";
      if (it.repeat_type === "daily") rtxt = " \u00B7 Every day";
      else if (it.repeat_type === "days") {
        var DNAME = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
        rtxt = " \u00B7 " + String(it.repeat_days || "").split(",").filter(Boolean).map(function (d) { return DNAME[Number(d)]; }).join(", ");
      }
      c.appendChild(mk("div", "font-size:13px;font-weight:600;color:#1f8a4c;margin-bottom:4px", "Sends " + fmtWhen(it.send_at) + rtxt));
      if (it.media_url) c.appendChild(mk("div", "font-size:13px;color:#4a5a50;margin-bottom:2px", mediaLabel(it)));
      if (it.text) {
        var t = mk("div", "font-size:14px;color:#1c2a21;white-space:pre-wrap;word-break:break-word;max-height:4.2em;overflow:hidden");
        t.textContent = it.text;
        c.appendChild(t);
      }
      var row = mk("div", "display:flex;gap:8px;margin-top:10px");
      var ed = mk("button", "flex:1;padding:8px;border:none;border-radius:18px;background:#eaf7ee;color:#1f5a36;font-size:13px;font-weight:600;cursor:pointer", "Edit");
      ed.type = "button";
      ed.onclick = function () { drawForm(it); };
      var cn = mk("button", "flex:1;padding:8px;border:none;border-radius:18px;background:#fdeaea;color:#b3402f;font-size:13px;font-weight:600;cursor:pointer", "Cancel message");
      cn.type = "button";
      cn.onclick = async function () {
        if (!confirm("Cancel this scheduled message?")) return;
        cn.disabled = true;
        try { await call("DELETE", CH + "/" + it.id); } catch (e) { alert(e.message); }
        load();
      };
      row.appendChild(ed);
      row.appendChild(cn);
      c.appendChild(row);
      return c;
    }

    function drawList() {
      if (!box) return;
      view = "list";
      box.innerHTML = "";
      var h = head("Scheduled messages", closePanel, true);
      h.appendChild(mk("div", "font-size:13px;color:#6b7b71", items.length + " of " + max));
      box.appendChild(h);
      var body = mk("div", "flex:1;overflow-y:auto;padding:10px 12px");
      if (!items.length) {
        body.appendChild(mk("div", "text-align:center;color:#6b7b71;font-size:14px;padding:30px 10px", "No scheduled messages.<br>Tap the button below to schedule one."));
      }
      items.forEach(function (it) { body.appendChild(card(it)); });
      box.appendChild(body);
      var foot = mk("div", "padding:10px 12px 14px;border-top:1px solid #edf1ed;flex:none");
      var add = mk("button", GREEN + ";width:100%", "Schedule a message");
      add.type = "button";
      if (items.length >= max) {
        add.disabled = true;
        add.style.opacity = ".5";
        add.style.cursor = "default";
        add.textContent = "Limit reached (" + max + ")";
      }
      add.onclick = function () { drawForm(null); };
      foot.appendChild(add);
      box.appendChild(foot);
    }

    /* ----- add / edit view ----- */
    function drawForm(it) {
      if (!box) return;
      view = "form";
      pickedFile = null;
      box.innerHTML = "";
      box.appendChild(head(it ? "Edit scheduled message" : "Schedule a message", drawList, false));
      var body = mk("div", "flex:1;overflow-y:auto;padding:12px;display:flex;flex-direction:column;gap:10px");

      var ta = mk("textarea", FIELD + ";min-height:110px;resize:vertical");
      ta.maxLength = 2000;
      ta.placeholder = "Type a message";
      ta.value = it ? it.text : "";
      body.appendChild(ta);

      var msg = mk("div", "font-size:13px;min-height:16px;color:#b3402f");

      var fileBox = mk("div", "display:flex;align-items:center;gap:8px;flex-wrap:wrap");
      if (it) {
        if (it.media_url) fileBox.appendChild(mk("div", "font-size:13px;color:#6b7b71", mediaLabel(it) + " attached. The file cannot be changed here."));
      } else {
        var fi = mk("input");
        fi.type = "file";
        fi.accept = "image/*,video/*,audio/*";
        fi.style.display = "none";
        var pick = mk("button", "padding:9px 14px;border:1px solid #4caf7a;border-radius:20px;background:#fff;color:#1f5a36;font-size:14px;font-weight:600;cursor:pointer", "Attach photo, video or voice");
        pick.type = "button";
        var fn = mk("span", "flex:1;min-width:0;font-size:13px;color:#4a5a50;overflow:hidden;text-overflow:ellipsis;white-space:nowrap");
        var rm = mk("button", "border:none;background:none;color:#b3402f;font-size:16px;cursor:pointer;display:none", "&#10005;");
        rm.type = "button";
        pick.onclick = function () { fi.click(); };
        fi.onchange = function () {
          var f = fi.files[0];
          fi.value = "";
          if (!f) return;
          if (!kindOf(f)) { msg.style.color = "#b3402f"; msg.textContent = "Only photo, video or voice files"; return; }
          msg.textContent = "";
          pickedFile = f;
          fn.textContent = f.name;
          rm.style.display = "inline";
        };
        rm.onclick = function () { pickedFile = null; fn.textContent = ""; rm.style.display = "none"; };
        fileBox.appendChild(pick);
        fileBox.appendChild(fn);
        fileBox.appendChild(rm);
        fileBox.appendChild(fi);
      }
      body.appendChild(fileBox);

      body.appendChild(mk("div", "font-size:13px;color:#6b7b71;margin-top:4px", "Send at"));
      var when = mk("input", FIELD);
      when.type = "datetime-local";
      when.min = toLocalInput(new Date(Date.now() + 60000));
      when.max = toLocalInput(new Date(Date.now() + 364 * 86400000));
      when.value = it ? toLocalInput(new Date(it.send_at)) : "";
           body.appendChild(when);

      body.appendChild(mk("div", "font-size:13px;color:#6b7b71;margin-top:4px", "Repeat"));
      var rType = it && it.repeat_type ? it.repeat_type : "once";
      var rDays = it && it.repeat_days ? String(it.repeat_days).split(",").filter(Boolean).map(Number) : [];
      var typeRow = mk("div", "display:flex;gap:6px;flex-wrap:wrap");
      var dayRow = mk("div", "display:flex;gap:6px;flex-wrap:wrap");
      var DN = [["Mon", 1], ["Tue", 2], ["Wed", 3], ["Thu", 4], ["Fri", 5], ["Sat", 6], ["Sun", 0]];
      function chip(text, on, fn) {
        var b = mk("button", "padding:8px 12px;border-radius:18px;font-size:13px;font-weight:600;cursor:pointer;border:1px solid #4caf7a;" + (on ? "background:#4caf7a;color:#fff" : "background:#fff;color:#1f5a36"), text);
        b.type = "button";
        b.onclick = fn;
        return b;
      }
      function drawRepeat() {
        typeRow.innerHTML = "";
        [["Once", "once"], ["Daily", "daily"], ["Pick days", "days"]].forEach(function (o) {
          typeRow.appendChild(chip(o[0], rType === o[1], function () { rType = o[1]; drawRepeat(); }));
        });
        dayRow.innerHTML = "";
        dayRow.style.display = rType === "days" ? "flex" : "none";
        DN.forEach(function (d) {
          dayRow.appendChild(chip(d[0], rDays.indexOf(d[1]) >= 0, function () {
            var i = rDays.indexOf(d[1]);
            if (i >= 0) rDays.splice(i, 1); else rDays.push(d[1]);
            drawRepeat();
          }));
        });
      }
      drawRepeat();
      body.appendChild(typeRow);
      body.appendChild(dayRow);
      body.appendChild(msg);

      var go = mk("button", GREEN, it ? "Save changes" : "Schedule");
      go.type = "button";
      go.onclick = async function () {
        msg.style.color = "#b3402f";
        msg.textContent = "";
        var text = ta.value.trim();
        if (!text && !pickedFile && !(it && it.media_url)) { msg.textContent = "Type a message or choose a file"; return; }
        if (!when.value) { msg.textContent = "Pick a date and time"; return; }
        var at = new Date(when.value);
             if (isNaN(at.getTime()) || at.getTime() < Date.now() + 30000) { msg.textContent = "Pick a time in the future"; return; }
        if (rType === "days" && rDays.length === 0) { msg.textContent = "Pick at least one day"; return; }
        go.disabled = true;
        try {
          if (it) {
            await call("PUT", CH + "/" + it.id, { text: text, sendAt: at.toISOString(), repeatType: rType, repeatDays: rDays });
          } else {
            var media = null;
            if (pickedFile) {
              msg.style.color = "#6b7b71";
              msg.textContent = "Uploading file...";
              media = await upload(pickedFile);
            }
            await call("POST", CH, { text: text, media: media, sendAt: at.toISOString(), repeatType: rType, repeatDays: rDays });
          }
          await load();
          drawList();
          return;
        } catch (e) {
          msg.style.color = "#b3402f";
          msg.textContent = e.message || "Failed";
        }
        go.disabled = false;
      };
      body.appendChild(go);

      var back = mk("button", SOFT, "Cancel");
      back.type = "button";
      back.onclick = drawList;
      body.appendChild(back);

      box.appendChild(body);
    }

    window.MyChatSched = { open: openPanel, count: function () { return items.length; } };

    /* count goes down when a scheduled message is sent; reminder list stays fresh */
    if (window.io) {
      try {
        var sk = io({ auth: { token: token } });
        sk.on("scheduled_sent", function (d) { if (Number(d.chat_id) === cid) load(); });
        sk.on("reminder_sent", function (d) {
          if (Number(d.chat_id) === cid && window.MyChatReminders) window.MyChatReminders.refresh();
        });
        sk.on("connect", load);
        if (window.MyChatPanic && window.MyChatPanic.registerSocket) window.MyChatPanic.registerSocket(sk);
        window.addEventListener("pagehide", function () { try { sk.disconnect(); } catch (e) {} });
        window.addEventListener("pageshow", function (ev) {
          if (ev.persisted && localStorage.getItem("mychat_token")) { try { sk.connect(); } catch (e) {} }
        });
      } catch (e) {}
    }
    load();
  }

  /* ---------- Reminders (chat page): list panel ---------- */
  function initReminders(groupId) {
    var isG = Number(groupId) > 0;
    var cid = isG ? Number(groupId) : Number(new URLSearchParams(location.search).get("id"));
    if (!cid) return;
    var items = [];
    var max = 3;
    var ov = null;
    var box = null;

    async function rcall(method, url) {
      var res = await fetch(url, { method: method, headers: hdr() });
      if (res.status === 401) {
        forceLogout();
        throw new Error("Please login again");
      }
      var d = {};
      try { d = await res.json(); } catch (e) {}
      if (!res.ok) throw new Error(d.error || "Something went wrong");
      return d;
    }

    async function load() {
      try {
        var d = await rcall("GET", "/api/reminders?chatId=" + cid + (isG ? "&isGroup=1" : ""));
        items = d.items || [];
        max = d.max || 3;
      } catch (e) { return; }
      if (ov) draw();
      if (window.MyChatReminders && typeof window.MyChatReminders.onCount === "function") {
        window.MyChatReminders.onCount(items.length);
      }
    }

    function fmtIst(ms) {
      return new Date(Number(ms)).toLocaleString("en-GB", {
        timeZone: "Asia/Kolkata", day: "numeric", month: "short",
        hour: "numeric", minute: "2-digit", hour12: true
      }) + " IST";
    }

    function onKey(e) { if (e.key === "Escape" && ov) closePanel(); }

    function openPanel() {
      if (ov) return;
      ov = mk("div", "position:fixed;left:0;right:0;top:0;height:100%;background:rgba(0,0,0,.4);z-index:260;display:flex;justify-content:flex-end");
      box = mk("div", "background:var(--inb);color:var(--txt);width:100%;max-width:380px;height:100%;display:flex;flex-direction:column;box-shadow:-2px 0 12px rgba(0,0,0,.25);transform:translateX(100%);transition:transform .2s");
      ov.appendChild(box);
      ov.onclick = function (e) { if (e.target === ov) closePanel(); };
      document.body.appendChild(ov);
      document.addEventListener("keydown", onKey);
      draw();
      setTimeout(function () { if (box) box.style.transform = "translateX(0)"; }, 10);
      load();
    }

    function closePanel() {
      if (!ov) return;
      document.removeEventListener("keydown", onKey);
      ov.remove();
      ov = null;
      box = null;
    }

    function card(it) {
      var c = mk("div", "border:1px solid var(--bd);border-radius:12px;padding:10px 12px;margin-bottom:10px");
      c.appendChild(mk("div", "font-size:13px;font-weight:600;color:var(--accent);margin-bottom:4px", "Remind me " + fmtIst(it.remind_ms)));
      var t = mk("div", "font-size:14px;color:var(--txt);white-space:pre-wrap;word-break:break-word;max-height:4.2em;overflow:hidden");
      t.textContent = String(it.preview || "");
      c.appendChild(t);
      var cn = mk("button", "width:100%;margin-top:10px;padding:8px;border:none;border-radius:18px;background:#fdeaea;color:#b3402f;font-size:13px;font-weight:600;cursor:pointer", "Cancel reminder");
      cn.type = "button";
      cn.onclick = async function () {
        if (!confirm("Cancel this reminder?")) return;
        cn.disabled = true;
        try { await rcall("DELETE", "/api/reminders/" + it.id); } catch (e) { alert(e.message); }
        load();
      };
      c.appendChild(cn);
      return c;
    }

    function draw() {
      if (!box) return;
      box.innerHTML = "";
      var h = mk("div", "display:flex;align-items:center;gap:6px;padding:12px;border-bottom:1px solid var(--bd);flex:none");
      var x = mk("button", "border:none;background:none;font-size:20px;color:var(--txt);cursor:pointer;padding:4px 8px;line-height:1", "&#10005;");
      x.type = "button";
      x.setAttribute("aria-label", "Close");
      x.onclick = closePanel;
      h.appendChild(x);
      h.appendChild(mk("div", "font-size:17px;font-weight:600;color:var(--txt);flex:1", "Reminders"));
      h.appendChild(mk("div", "font-size:13px;color:var(--sub)", items.length + " of " + max));
      box.appendChild(h);
      var body = mk("div", "flex:1;overflow-y:auto;padding:10px 12px");
      if (!items.length) {
        body.appendChild(mk("div", "text-align:center;color:var(--sub);font-size:14px;padding:30px 10px", "No reminders.<br>Select a message and tap the bell to add one."));
      }
      items.forEach(function (it) { body.appendChild(card(it)); });
      box.appendChild(body);
    }

    window.MyChatReminders = { open: openPanel, refresh: load, onCount: null };
    load();
  }

  /* ---------- Group page: clock button opens the Reminders list ---------- */
  function initGroupClock(gid) {
    var cb = document.getElementById("calBtn");
    if (!cb) return;
    initReminders(gid);

    var btn = mk("button", "position:relative;color:var(--txt)");
    btn.className = "iconbtn";
    btn.type = "button";
    btn.setAttribute("aria-label", "Reminders");
    btn.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>';
    var badge = mk("span", "position:absolute;top:2px;right:0;min-width:16px;height:16px;padding:0 4px;border-radius:8px;background:#4caf7a;color:#fff;font-size:11px;font-weight:600;line-height:16px;text-align:center;box-sizing:border-box;display:none");
    btn.appendChild(badge);
    cb.parentNode.insertBefore(btn, cb.nextSibling);
    btn.onclick = function (e) {
      e.stopPropagation();
      if (window.MyChatReminders) window.MyChatReminders.open();
    };
    if (window.MyChatReminders) {
      window.MyChatReminders.onCount = function (n) {
        badge.style.display = n ? "block" : "none";
        badge.textContent = String(n);
      };
    }

    // keep the number fresh
    setInterval(function () {
      if (document.visibilityState === "visible" && window.MyChatReminders) window.MyChatReminders.refresh();
    }, 30000);
    if (window.io) {
      try {
        var sk = io({ auth: { token: token } });
        sk.on("reminder_sent", function (d) {
          if (d && d.is_group && Number(d.chat_id) === gid && window.MyChatReminders) window.MyChatReminders.refresh();
        });
        if (window.MyChatPanic && window.MyChatPanic.registerSocket) window.MyChatPanic.registerSocket(sk);
        window.addEventListener("pagehide", function () { try { sk.disconnect(); } catch (e) {} });
        window.addEventListener("pageshow", function (ev) {
          if (ev.persisted && localStorage.getItem("mychat_token")) { try { sk.connect(); } catch (e) {} }
        });
      } catch (e) {}
    }
  }

  var calBtn = document.getElementById("calBtn");
  // group.html sets window.MyChatGroupId. A group page must never be treated as a one-to-one chat.
  var isGroup = Number(window.MyChatGroupId) > 0;
  var isChat = !!calBtn && !isGroup;
  var clockBtn = null;
  if (isChat) {
    try { initSchedule(); } catch (e) {}
    try { initReminders(); } catch (e) {}
  }
  if (isGroup) {
    try { initGroupClock(Number(window.MyChatGroupId)); } catch (e) {}
  }

   try {
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(function () {});
  } catch (e) {}
   if (!("Notification" in window)) {
    try { window.Notification = { permission: "denied" }; } catch (e) {}
  }
  if (Notification.permission === "granted" && localStorage.getItem("mychat_alerts_off") !== "1") subscribe();
  if (isGroup) return;
  if (isOn() && !getTap() && !isChat && window.self === window.top) setTimeout(pickTap, 800);

    /* ---- Home page: keep name at the right end ---- */
  if (!isChat && window.self === window.top) {
    var who = document.getElementById("who");
    if (who) who.style.marginLeft = "auto";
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

   /* ---- Chat page: items for the last 3 dots menu (chat.html) ---- */
  var chatId = Number(new URLSearchParams(location.search).get("id"));
  window.MyChatChatMenu = {
    items: function () {
      var n = window.MyChatSched ? window.MyChatSched.count() : 0;
      return [
        ["Scheduled messages" + (n ? " (" + n + ")" : ""), function () { if (window.MyChatSched) window.MyChatSched.open(); }],
        ["Reminders", function () { if (window.MyChatReminders) window.MyChatReminders.open(); }],
        ["Special alert", openSpecial],
        ["Appearance", function () {
          var nm = (document.getElementById("nm") || {}).textContent || "Chat";
          var emb = window.self !== window.top ? "&embed=1" : "";
          location.href = "settings.html?chat=" + chatId + "&name=" + encodeURIComponent(nm) + emb;
        }],
        ["Hide and lock", function () { hideAndLock("chat", chatId); }]
      ];
    }
  };
  /* ---------- Hide and lock this chat ---------- */
  async function lockApi(method, url, body) {
    var res = await fetch(url, { method: method, headers: hdr(), body: body ? JSON.stringify(body) : undefined });
    if (res.status === 401) {
      forceLogout();
      throw new Error("Please login again");
    }
    var d = {};
    try { d = await res.json(); } catch (e) {}
    if (!res.ok) throw new Error(d.error || "Something went wrong");
    return d;
  }

  function leaveChat() {
    try {
      if (window.parent !== window && window.parent.closeRight) {
        window.parent.loadChats();
        window.parent.closeRight();
        return;
      }
    } catch (e) {}
    location.href = "index.html";
  }

  async function doLock(kind, id, onDone) {
    try {
      await lockApi("POST", "/api/" + (kind === "group" ? "groups" : "chats") + "/" + id + "/lock");
      if (onDone) onDone(); else leaveChat();
    } catch (e) { alert(e.message || "Could not lock this " + (kind === "group" ? "group" : "chat")); }
  }

  // Popup in the latest style (used by Hide and lock)
  function lockBox(title, text, okLabel) {
    if (!document.getElementById("hlCss")) {
      var css = mk("style");
      css.id = "hlCss";
      css.textContent =
        ".hl-ov{position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:300;display:flex;align-items:center;justify-content:center;padding:16px}" +
        ".hl-box{background:var(--inb,#fff);color:var(--txt,#1c2a21);width:100%;max-width:300px;max-height:100%;overflow-y:auto;box-sizing:border-box;padding:22px 20px 16px;border-radius:22px;text-align:center}" +
        ".hl-box .hl-ic{width:52px;height:52px;margin:0 auto 12px;border-radius:50%;display:flex;align-items:center;justify-content:center;background:#e6f6ec;color:#1f6b40}" +
        ".hl-box .hl-t{font-size:17px;font-weight:600;margin-bottom:6px}" +
        ".hl-box .hl-p{font-size:14px;color:var(--sub,#6b7b71);margin-bottom:16px}" +
        ".hl-box .hl-in{width:100%;box-sizing:border-box;margin:0 0 10px;padding:11px 14px;border:1.5px solid var(--bd,#d5ded5);border-radius:14px;font-size:16px;font-family:inherit;background:var(--inb,#fff);color:var(--txt,#1c2a21);outline:none}" +
        ".hl-box .hl-in:focus{border-color:var(--accent,#4caf7a)}" +
        ".hl-box .hl-err{font-size:13px;color:#d64533;min-height:16px;margin-bottom:8px}" +
        ".hl-box .hl-row{display:flex;gap:10px}" +
        ".hl-box .hl-btn{flex:1;padding:11px;border:0;border-radius:22px;font-size:14px;font-weight:600;font-family:inherit;cursor:pointer;background:rgba(128,128,128,.15);color:var(--txt,#1c2a21)}" +
        ".hl-box .hl-ok{background:var(--accent,#4caf7a);color:#fff}" +
        ".hl-box .hl-btn:disabled{opacity:.5}";
      document.head.appendChild(css);
    }
    var ov = mk("div");
    ov.className = "hl-ov";
    var box = mk("div");
    box.className = "hl-box";
    box.innerHTML = '<div class="hl-ic"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg></div>' +
      '<div class="hl-t"></div><div class="hl-p"></div><div></div><div class="hl-row"></div>';
    box.children[1].textContent = title;
    box.children[2].textContent = text;
    function btn(label, cls) {
      var b = mk("button");
      b.type = "button";
      b.className = "hl-btn " + cls;
      b.textContent = label;
      box.children[4].appendChild(b);
      return b;
    }
    var cancel = btn("Cancel", "");
    var ok = btn(okLabel, "hl-ok");
    cancel.onclick = function () { ov.remove(); };
    ov.onclick = function (e) { if (e.target === ov) ov.remove(); };
    ov.appendChild(box);
    document.body.appendChild(ov);
    return { ov: ov, body: box.children[3], ok: ok };
  }

  // Box to create the secret code (first time only)
  function askNewCode(what, onDone) {
    var p = lockBox("Create your secret code", "Type this code in the home search bar to open your hidden chats. 4 to 30 characters.", "Save");
    function field(label) {
      var i = mk("input");
      i.className = "hl-in";
      i.type = "password";
      i.placeholder = label;
      i.maxLength = 30;
      i.autocomplete = "new-password";
      p.body.appendChild(i);
      return i;
    }
    var c1 = field("Secret code");
    var c2 = field("Type it again");
    var msg = mk("div");
    msg.className = "hl-err";
    p.body.appendChild(msg);
    p.ok.onclick = async function () {
      msg.textContent = "";
      var a = c1.value.trim(), b = c2.value.trim();
      if (a.length < 4) { msg.textContent = "Use at least 4 characters"; return; }
      if (a !== b) { msg.textContent = "The two codes do not match"; return; }
      p.ok.disabled = true;
      try {
        await lockApi("POST", "/api/chats/lock/set", { code: a });
        p.ov.remove();
        onDone();
      } catch (e) {
        msg.textContent = e.message || "Failed";
        p.ok.disabled = false;
      }
    };
  }

  async function hideAndLock(kind, id, onDone) {
    var what = kind === "group" ? "group" : "chat";
    try {
      var st = await lockApi("GET", "/api/chats/lock/status");
      if (st.hasCode) {
        var p = lockBox("Hide and lock this " + what + "?", "It will move to your locked page.", "Hide");
        p.ok.onclick = function () { p.ov.remove(); doLock(kind, id, onDone); };
      } else {
        askNewCode(what, function () { doLock(kind, id, onDone); });
      }
    } catch (e) { alert(e.message || "Something went wrong"); }
  }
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
