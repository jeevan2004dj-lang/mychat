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
  /* ---------- shared look: Reminders and Scheduled pages ---------- */
  function pvHead(title, onBack) {
    var h = mk("div", "display:flex;align-items:center;gap:8px;height:64px;box-sizing:border-box;padding:0 8px;background:#e3f7e0;flex:none");
      h.className = "pvhead";
    var b = mk("button", "width:44px;height:44px;padding:0;border:none;background:none;color:#0a5d10;cursor:pointer;display:flex;align-items:center;justify-content:center", '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 12H5M12 19l-7-7 7-7"/></svg>');
    b.type = "button";
    b.setAttribute("aria-label", "Back");
    b.onclick = onBack;
    h.appendChild(b);
    var t = mk("div", "font-size:18px;font-weight:600;color:#0a5d10;flex:1");
    t.textContent = title;
    h.appendChild(t);
    return h;
  }
  function pvItem(title, sub) {
    var row = mk("div", "display:flex;align-items:center;gap:8px;padding:14px 8px 14px 16px;border-bottom:1px solid #e8eee9;max-width:700px;margin:0 auto;box-sizing:border-box");
    var main = mk("div", "flex:1;min-width:0");
    var a = mk("div", "font-size:15px;font-weight:600;color:#1c2a21;white-space:nowrap;overflow:hidden;text-overflow:ellipsis");
    a.textContent = title;
    var b = mk("div", "font-size:13px;color:#5d6b62;margin-top:4px");
    b.textContent = sub;
    main.appendChild(a);
    main.appendChild(b);
    row.appendChild(main);
    return row;
  }
  function pvBtn(text, color, fn) {
    var b = mk("button", "flex:none;min-height:44px;padding:0 8px;border:none;background:none;font-size:13px;font-weight:600;cursor:pointer;color:" + color, text);
    b.type = "button";
    b.onclick = fn;
    return b;
  }
    function pvAsk(title, text, fn) {
    var p = lockBox(title, text, "Delete");
    var ic = p.ov.querySelector(".hl-ic");
    ic.style.cssText = "background:#fdeaea;color:#c0392b";
    ic.innerHTML = '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/></svg>';
    p.ok.style.background = "#d64533";
    p.ok.onclick = function () { p.ov.remove(); fn(); };
  }
  function pvClock(d) {
    return d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true });
  }
  function pvDay(d) {
    var now = new Date();
    var tom = new Date(); tom.setDate(tom.getDate() + 1);
    if (d.toDateString() === now.toDateString()) return "Today";
    if (d.toDateString() === tom.toDateString()) return "Tomorrow";
    return d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  }
  /* ---------- Scheduled messages (chat page): clock icon + side page ---------- */
   window.MyChatRemindPick = function (box, preview, save, close) {
    if (!document.getElementById("rmCss")) {
      var s = mk("style");
      s.id = "rmCss";
      s.textContent = [
        ".box.rm{max-width:320px;max-height:92%;border-radius:22px;padding:20px 18px 16px;overflow-y:auto;text-align:center}",
        ".rm>*{flex-shrink:0}",
        ".rm-ic{width:52px;height:52px;margin:0 auto 10px;border-radius:50%;background:#e6f6ec;color:#1f6b40;display:flex;align-items:center;justify-content:center}",
        ".rm-t{font-size:18px;font-weight:700}",
        ".rm-p{font-size:14px;margin:4px 0 12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
        ".rm-l{font-size:15px;font-weight:700;color:var(--txt,#111);text-align:left;margin:12px 0 8px}",
        ".rm-chips{display:flex;flex-wrap:wrap;justify-content:center;gap:8px}",
        ".rm button{font-family:inherit;cursor:pointer;color:var(--txt,#1c2a21)}",
        ".rm-chips button{padding:8px 12px;border:1px solid #a9d9bd;border-radius:18px;background:none;font-size:13px;font-weight:600}",
        ".rm input{border:1px solid #a9b3ac;border-radius:12px;background:var(--inb,#fff);color:var(--txt,#1c2a21);font:inherit;font-size:16px;box-sizing:border-box}",
        ".rm-d{width:100%;padding:10px 12px}",
        ".rm-top{display:flex;justify-content:center;align-items:center;gap:8px;margin-bottom:12px}",
        ".rm-top input{width:56px;height:46px;font-size:24px;text-align:center}",
               ".rm-top input.on{background:#dff3e4;border-color:#4caf7a;color:#1c2a21}",
        ".rm-ap{display:flex;flex-direction:column;margin-left:6px;border:1px solid #d5ded5;border-radius:10px;overflow:hidden}",
        ".rm-ap button{border:0;padding:5px 14px;background:var(--inb,#fff);font-size:14px}",
        ".rm-ap button.on{background:#dff3e4;color:#1c2a21;font-weight:700}",
        ".rm-face{position:relative;width:200px;height:200px;margin:0 auto;border-radius:50%;background:rgba(128,128,128,.15);touch-action:none}",
        ".rm-n{position:absolute;width:32px;height:32px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:14px;pointer-events:none}",
        ".rm-n.on{background:#4caf7a;color:#fff;font-weight:700}",
        ".rm-h{position:absolute;left:99px;top:24px;width:2px;height:76px;background:#4caf7a;transform-origin:50% 100%;pointer-events:none}",
        ".rm-err{font-size:13px;color:#b3261e;min-height:18px;margin:8px 0}",
        ".rm-row{display:flex;gap:10px}",
        ".rm-row button{flex:1;padding:11px;border:0;border-radius:22px;background:rgba(128,128,128,.15);font-size:14px;font-weight:600}",
        ".rm-row button.ok{background:#dff3e4;border:1px solid #4caf7a;color:#0a5d10;font-weight:700}"
      ].join("");
      document.head.appendChild(s);
    }
    box.classList.add("rm");
    function add(tag, cls, text, parent) {
      var n = mk(tag);
      if (cls) n.className = cls;
      if (text) n.textContent = text;
      if (tag === "button") n.type = "button";
      (parent || box).appendChild(n);
      return n;
    }
    function p2(n) { return n < 10 ? "0" + n : "" + n; }
    var OFF = 330 * 60000, now = Date.now(), ist = new Date(now + OFF);
    var y = ist.getUTCFullYear(), mo = ist.getUTCMonth(), dd = ist.getUTCDate();
    function at(day, hh, mm) { return Date.UTC(y, mo, day, hh, mm) - OFF; }

    add("div", "rm-ic").innerHTML = '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/></svg>';
    add("div", "rm-t", "Remind me");
    add("div", "rm-p", preview);

    var chips = add("div", "rm-chips");
    var opts = [["In 1 hour", now + 3600000], ["In 3 hours", now + 10800000]];
    opts.forEach(function (o) { add("button", "", o[0], chips).onclick = function () { save(o[1]); }; });

    add("div", "rm-l", "Day");
    var start = new Date(now + OFF + 3600000);
    var day = add("input", "rm-d");
    day.type = "date";
    day.min = ist.toISOString().slice(0, 10);
    day.value = start.toISOString().slice(0, 10);

    add("div", "rm-l", "Time");
    var h = start.getUTCHours() % 12 || 12, m = start.getUTCMinutes(), pm = start.getUTCHours() >= 12, mode = "h";
    var top = add("div", "rm-top");
    var hi = add("input", "", "", top);
    add("b", "", ":", top);
    var mi = add("input", "", "", top);
    [hi, mi].forEach(function (x) { x.inputMode = "numeric"; x.maxLength = 2; });
    var apw = add("div", "rm-ap", "", top);
    var bAM = add("button", "", "AM", apw), bPM = add("button", "", "PM", apw);
    var face = add("div", "rm-face");
    function num(v, label, on) {
      var a = v * Math.PI / 30;
      var n = add("div", "rm-n" + (on ? " on" : ""), label, face);
      n.style.left = (84 + 76 * Math.sin(a)) + "px";
      n.style.top = (84 - 76 * Math.cos(a)) + "px";
    }
    function draw() {
      if (document.activeElement !== hi) hi.value = p2(h);
      if (document.activeElement !== mi) mi.value = p2(m);
      hi.className = mode === "h" ? "on" : "";
      mi.className = mode === "m" ? "on" : "";
      bAM.className = pm ? "" : "on";
      bPM.className = pm ? "on" : "";
      face.innerHTML = "";
      add("div", "rm-h", "", face).style.transform = "rotate(" + (mode === "h" ? (h % 12) * 30 : m * 6) + "deg)";
      for (var k = 0; k < 12; k++) {
        if (mode === "h") { num(k * 5, String(k || 12), (k || 12) === h); continue; }
        var gap = Math.abs(k * 5 - m);
        if (m % 5 && Math.min(gap, 60 - gap) < 3) continue;
        num(k * 5, p2(k * 5), k * 5 === m);
      }
      if (mode === "m" && m % 5) num(m, p2(m), true);
    }
    function setFrom(e) {
      var r = face.getBoundingClientRect();
      var a = Math.atan2(e.clientX - r.left - r.width / 2, r.top + r.height / 2 - e.clientY) * 180 / Math.PI;
      a = (a + 360) % 360;
      if (mode === "h") h = Math.round(a / 30) % 12 || 12;
      else m = Math.round(a / 6) % 60;
      draw();
    }
    face.onpointerdown = function (e) { face.setPointerCapture(e.pointerId); setFrom(e); };
    face.onpointermove = function (e) { if (e.buttons) setFrom(e); };
    face.onpointerup = function () { mode = "m"; draw(); };
    hi.onfocus = function () { mode = "h"; draw(); hi.select(); };
    mi.onfocus = function () { mode = "m"; draw(); mi.select(); };
    hi.oninput = function () { var v = Number(hi.value); if (v >= 1 && v <= 12) { h = v; draw(); } };
    mi.oninput = function () { var v = Number(mi.value); if (mi.value && v >= 0 && v <= 59) { m = v; draw(); } };
    bAM.onclick = function () { pm = false; draw(); };
    bPM.onclick = function () { pm = true; draw(); };

    var er = add("div", "rm-err");
    var row = add("div", "rm-row");
    add("button", "", "Cancel", row).onclick = close;
    add("button", "ok", "Set reminder", row).onclick = function () {
      var p = day.value.split("-");
      if (p.length !== 3) { er.textContent = "Pick a day"; return; }
      save(Date.UTC(+p[0], p[1] - 1, +p[2], h % 12 + (pm ? 12 : 0), m) - OFF);
    };
    draw();
    return er;
  };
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
     var GREEN = "padding:12px;border:1.5px solid #3b6d11;border-radius:22px;background:#eaf3de;color:#173404;font-size:15px;font-weight:600;cursor:pointer";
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
function head(title, onBack) {
      box.style.maxWidth = "100%";
      box.style.background = "#fff";
      return pvHead(title, onBack);
    }

    /* ----- list view ----- */
    function when(it) {
      var d = new Date(it.send_at);
      var tm = pvClock(d);
      if (it.repeat_type === "daily") return "Daily, " + tm;
      if (it.repeat_type === "days") {
        var full = ["Sundays", "Mondays", "Tuesdays", "Wednesdays", "Thursdays", "Fridays", "Saturdays"];
        var ds = String(it.repeat_days || "").split(",").filter(Boolean).map(Number);
        var names = ds.length === 1 ? full[ds[0]] : ds.map(function (i) { return full[i].slice(0, 3); }).join(", ");
        return names + ", " + tm;
      }
      return pvDay(d) + ", " + tm + ", once";
    }
      function card(it) {
      var row = pvItem(it.text || mediaLabel(it), when(it));
      row.appendChild(pvBtn("Edit", "#0a5d10", function () { drawForm(it); }));
      row.appendChild(pvBtn("Delete", "#b3261e", function () {
        pvAsk("Delete scheduled message?", "It will not be sent.", async function () {
          try { await call("DELETE", CH + "/" + it.id); } catch (e) { alert(e.message); }
          load();
        });
      }));
      return row;
    }

    function drawList() {
      if (!box) return;
      view = "list";
      box.innerHTML = "";
      box.appendChild(head("Scheduled messages", closePanel));
      var body = mk("div", "flex:1;overflow-y:auto");
      if (!items.length) {
        body.appendChild(mk("div", "text-align:center;color:#5d6b62;font-size:14px;padding:30px 10px", "No scheduled messages.<br>Tap the button below to schedule one."));
      }
      items.forEach(function (it) { body.appendChild(card(it)); });
      box.appendChild(body);
      var foot = mk("div", "padding:10px 12px 14px;flex:none;width:100%;max-width:700px;margin:0 auto;box-sizing:border-box");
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
    /* ----- add / edit view (same look as groups) ----- */
    function schCss() {
      if (document.getElementById("schCss")) return;
      var s = mk("style");
      s.id = "schCss";
      s.textContent = [
        ".schpg{flex:1;min-height:0;overflow-y:auto;color:#1c2a21}",
        ".schpg .sch{max-width:800px;margin:0 auto;padding:8px 14px 20px}",
        ".schpg .cols{display:flex;flex-wrap:wrap;justify-content:center;align-items:flex-start;gap:0 40px}",
        ".schpg .col{flex:1 1 300px;max-width:380px;min-width:0}",
        ".schpg .pm-lbl{font-size:16px;font-weight:700;color:#1c2a21;margin:22px 0 10px}",
        ".schpg .compose{border:1px solid #a9b3ac;border-radius:16px;padding:10px 12px}",
        ".schpg textarea{width:100%;box-sizing:border-box;border:0;outline:0;resize:none;background:none;color:#1c2a21;font:inherit;font-size:16px}",
        ".schpg .clip{display:flex;align-items:center;gap:8px}",
        ".schpg .clip button{border:0;background:none;color:#1c2a21;font-size:20px;padding:4px}",
        ".schpg .clip span{flex:1;min-width:0;font-size:13px;color:#5d6b62;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
        ".schpg .fld{width:100%;box-sizing:border-box;padding:10px 12px;border:1px solid #d5ded5;border-radius:12px;font:inherit;background:#fff;color:#1c2a21}",
        ".schpg .pm-seg{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 10px}",
        ".schpg .pm-chip{padding:7px 12px;border:1px solid #d5ded5;border-radius:16px;background:#fff;color:#1c2a21;font-size:13px;font-weight:600}",
        ".schpg .pm-chip.on{border-color:#4caf7a;background:#dff3e4}",
        ".schpg .pm-clk-top{display:flex;justify-content:center;align-items:center;gap:8px;margin-bottom:14px}",
        ".schpg .pm-clk-in{width:56px;height:46px;font-size:24px;text-align:center;border:2px solid #d5ded5;border-radius:12px;background:#fff;color:#1c2a21;box-sizing:border-box}",
        ".schpg .pm-clk-in.on{border-color:#4caf7a;background:#dff3e4}",
        ".schpg .pm-ap{display:flex;flex-direction:column;gap:0;margin-left:6px;border:1px solid #d5ded5;border-radius:10px;overflow:hidden}",
        ".schpg .pm-ap button{border:0;border-radius:0;padding:5px 14px;background:#fff;color:#1c2a21}",
        ".schpg .pm-ap button.on{background:#dff3e4;font-weight:700}",
        ".schpg .pm-face{position:relative;width:240px;height:240px;border-radius:50%;background:rgba(128,128,128,.14);margin:0 auto;touch-action:none}",
        ".schpg .pm-num{position:absolute;width:32px;height:32px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:15px;pointer-events:none}",
        ".schpg .pm-num.on{background:#4caf7a;color:#fff;font-weight:700}",
        ".schpg .pm-hand{position:absolute;left:119px;top:30px;width:2px;height:90px;background:#4caf7a;transform-origin:50% 100%;pointer-events:none}",
        ".schpg .pm-pivot{position:absolute;left:115px;top:115px;width:10px;height:10px;border-radius:50%;background:#4caf7a}",
        ".schpg .err{color:#b3261e;font-size:13px;min-height:18px;margin-top:8px}",
        ".schfoot{flex:none;display:flex;gap:10px;justify-content:center;padding:12px 16px;border-top:1px solid #e8eee9}",
        ".schfoot button{flex:1;max-width:240px;padding:12px;border:0;border-radius:24px;font-size:15px;font-weight:600;background:#e9ecea;color:#1c2a21}",
               ".schfoot button.ok{flex:2;background:#eaf3de;color:#173404;border:1.5px solid #3b6d11}",
        ".schpg .col{padding-left:42px;box-sizing:border-box}",
        ".schpg .pm-lbl{position:relative;line-height:28px}",
        ".schpg .pm-lbl::before{content:attr(data-n);position:absolute;left:-42px;top:0;width:28px;height:28px;border-radius:50%;background:#0a7d1c;color:#fff;font-size:14px;display:flex;align-items:center;justify-content:center}",
        ".schpg .pm-chip.on,.schpg .pm-clk-in.on,.schpg .pm-ap button.on,.schpg .pm-num.on{background:#eaf3de;color:#173404;border:1.5px solid #3b6d11}",
        ".schpg .pm-hand,.schpg .pm-pivot{background:#3b6d11}"
      ].join("");
      document.head.appendChild(s);
    }

    function drawForm(it) {
      if (!box) return;
      view = "form";
      schCss();
      box.innerHTML = "";
      box.appendChild(head(it ? "Edit schedule" : "Schedule message", drawList));
      function add(tag, cls, text, parent) {
        var n = document.createElement(tag);
        if (cls) n.className = cls;
        if (text) n.textContent = text;
        if (tag === "button") n.type = "button";
        parent.appendChild(n);
        return n;
      }
      var scroll = add("div", "schpg", "", box);
      var sch = add("div", "sch", "", scroll);
      var cols = add("div", "cols", "", sch);
      var colA = add("div", "col", "", cols);
      var colB = add("div", "col", "", cols);

      add("div", "pm-lbl", "Message", colA).dataset.n = 1;
      var comp = add("div", "compose", "", colA);
      var txt = add("textarea", "", "", comp);
      txt.rows = 4;
      txt.maxLength = 2000;
      txt.placeholder = "Message or caption";
      txt.value = it ? it.text || "" : "";
      var pick = null;
      if (!it) {
        pick = document.createElement("input");
        pick.type = "file";
        pick.accept = "image/*,video/*,audio/*";
        var clip = add("div", "clip", "", comp);
        var att = add("button", "", "📎", clip);
        var fname = add("span", "", "Photo, video or audio", clip);
        var rm = add("button", "", "✕", clip);
        rm.style.display = "none";
        var paintFile = function () {
          var f = pick.files[0];
          fname.textContent = f ? f.name : "Photo, video or audio";
          rm.style.display = f ? "" : "none";
        };
        att.onclick = function () { pick.click(); };
        rm.onclick = function () { pick.value = ""; paintFile(); };
        pick.onchange = paintFile;
      } else if (it.media_url) {
        add("div", "", mediaLabel(it) + " attached", comp);
      }

      function ymd(d) { return d.getFullYear() + "-" + p2(d.getMonth() + 1) + "-" + p2(d.getDate()); }
      function plus(n) { var d = new Date(); d.setDate(d.getDate() + n); return ymd(d); }
      var start = it ? new Date(it.send_at) : new Date(Date.now() + 3600000);
            add("div", "pm-lbl", "Date", colA).dataset.n = 2;
      var chips = add("div", "pm-seg", "", colA);
      var dt = add("input", "fld", "", colA);
      dt.type = "date"; dt.min = plus(0); dt.max = plus(364); dt.value = ymd(start);
      var picking = dt.value !== plus(0) && dt.value !== plus(1);
      var dayB = ["Today", "Tomorrow", "Select date"].map(function (name, i) {
        var b = add("button", "pm-chip", name, chips);
        b.onclick = function () {
          picking = i === 2;
          if (!picking) dt.value = plus(i);
          paintDays();
        };
        return b;
      });
      function paintDays() {
        dayB.forEach(function (b, i) { b.classList.toggle("on", picking ? i === 2 : dt.value === plus(i)); });
        dt.style.display = picking ? "" : "none";
      }

      var type = it && it.repeat_type ? it.repeat_type : "once";
      var days = String((it && it.repeat_days) || "").split(",").filter(Boolean).map(Number);
           add("div", "pm-lbl", "Repeat", colA).dataset.n = 3;
      var reps = add("div", "pm-seg", "", colA);
      var dbox = add("div", "pm-seg", "", colA);
      function paintRep() {
        reps.innerHTML = "";
        [["once", "Once"], ["daily", "Daily"], ["days", "Selected days"]].forEach(function (o) {
          add("button", "pm-chip" + (type === o[0] ? " on" : ""), o[1], reps).onclick = function () { type = o[0]; paintRep(); };
        });
        dbox.style.display = type === "days" ? "" : "none";
      }
      ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].forEach(function (name, i) {
        var b = add("button", "pm-chip" + (days.indexOf(i) >= 0 ? " on" : ""), name, dbox);
        b.onclick = function () {
          var k = days.indexOf(i);
          if (k >= 0) days.splice(k, 1); else days.push(i);
          b.classList.toggle("on", k < 0);
        };
      });

      var h = start.getHours() % 12 || 12, m = start.getMinutes(), pm = start.getHours() >= 12, mode = "h";
           add("div", "pm-lbl", "Time", colB).dataset.n = 4;
      var top = add("div", "pm-clk-top", "", colB);
      var hi = add("input", "", "", top);
      add("span", "", ":", top);
      var mi = add("input", "", "", top);
      [hi, mi].forEach(function (x) { x.inputMode = "numeric"; x.maxLength = 2; });
      var apw = add("div", "pm-ap", "", top);
      var bAM = add("button", "", "AM", apw);
      var bPM = add("button", "", "PM", apw);
      bAM.onclick = function () { pm = false; draw(); };
      bPM.onclick = function () { pm = true; draw(); };
      var face = add("div", "pm-face", "", colB);
      function num(val, label, on) {
        var a = val * Math.PI / 30;
        var n = add("div", "pm-num" + (on ? " on" : ""), label, face);
        n.style.left = (104 + 90 * Math.sin(a)) + "px";
        n.style.top = (104 - 90 * Math.cos(a)) + "px";
      }
      function draw() {
        if (document.activeElement !== hi) hi.value = p2(h);
        if (document.activeElement !== mi) mi.value = p2(m);
        hi.className = "pm-clk-in" + (mode === "h" ? " on" : "");
        mi.className = "pm-clk-in" + (mode === "m" ? " on" : "");
        bAM.className = pm ? "" : "on";
        bPM.className = pm ? "on" : "";
        face.innerHTML = "";
        add("div", "pm-hand", "", face).style.transform = "rotate(" + (mode === "h" ? (h % 12) * 30 : m * 6) + "deg)";
        add("div", "pm-pivot", "", face);
        for (var k = 0; k < 12; k++) {
          if (mode === "h") { num(k * 5, String(k || 12), (k || 12) === h); continue; }
          var gap = Math.abs(k * 5 - m);
          if (m % 5 && Math.min(gap, 60 - gap) < 3) continue;
          num(k * 5, p2(k * 5), k * 5 === m);
        }
        if (mode === "m" && m % 5) num(m, p2(m), true);
      }
      function setFrom(e) {
        var r = face.getBoundingClientRect();
        var a = Math.atan2(e.clientX - r.left - r.width / 2, r.top + r.height / 2 - e.clientY) * 180 / Math.PI;
        a = (a + 360) % 360;
        if (mode === "h") h = Math.round(a / 30) % 12 || 12;
        else m = Math.round(a / 6) % 60;
        draw();
      }
      face.onpointerdown = function (e) { face.setPointerCapture(e.pointerId); setFrom(e); };
      face.onpointermove = function (e) { if (e.buttons) setFrom(e); };
      face.onpointerup = function () { mode = "m"; draw(); };
      hi.onfocus = function () { mode = "h"; draw(); hi.select(); };
      mi.onfocus = function () { mode = "m"; draw(); mi.select(); };
      hi.oninput = function () { var v = Number(hi.value); if (v >= 1 && v <= 12) { h = v; draw(); } };
      mi.oninput = function () { var v = Number(mi.value); if (mi.value && v >= 0 && v <= 59) { m = v; draw(); } };

      var er = add("div", "err", "", sch);
      var foot = add("div", "schfoot", "", box);
      add("button", "", "Cancel", foot).onclick = drawList;
      var ok = add("button", "ok", it ? "Save" : "Schedule", foot);
      ok.onclick = async function () {
        var at = new Date(dt.value + "T" + p2(h % 12 + (pm ? 12 : 0)) + ":" + p2(m));
        if (type === "days") {
          if (!days.length) { er.textContent = "Pick at least one day"; return; }
          for (var i = 0; i < 8 && (days.indexOf(at.getDay()) < 0 || at.getTime() <= Date.now() + 60000); i++) {
            at.setDate(at.getDate() + 1);
          }
        }
        if (!(at.getTime() > Date.now() + 60000)) { er.textContent = "Pick a time in the future"; return; }
        var text = txt.value.trim();
        var f = pick && pick.files[0];
        if (!text && !f && !(it && it.media_url)) { er.textContent = "Type a message or pick a file"; return; }
        ok.disabled = true;
        try {
          var body = { text: text, sendAt: at.toISOString(), repeatType: type, repeatDays: days };
          if (f) { er.textContent = "Uploading..."; body.media = await upload(f); }
          await call(it ? "PUT" : "POST", it ? CH + "/" + it.id : CH, body);
          await load();
          drawList();
        } catch (e) {
          er.textContent = e.message || "Failed";
          ok.disabled = false;
        }
      };
      paintRep(); paintDays(); draw();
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

   function onKey(e) { if (e.key === "Escape" && ov) closePanel(); }

    function openPanel() {
      if (ov) return;
      ov = mk("div", "position:fixed;left:0;right:0;top:0;height:100%;z-index:260;display:flex");
      box = mk("div", "background:#fff;color:#1c2a21;width:100%;height:100%;display:flex;flex-direction:column;transform:translateX(100%);transition:transform .2s");
      ov.appendChild(box);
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
      var d = new Date(Number(it.remind_ms));
      var sub = pvDay(d) + ", " + pvClock(d) + (it.from ? ", from " + it.from : "");
      var row = pvItem(String(it.preview || ""), sub);
      row.appendChild(pvBtn("Delete", "#b3261e", function () {
        pvAsk("Delete reminder?", "You will not be reminded.", async function () {
          try { await rcall("DELETE", "/api/reminders/" + it.id); } catch (e) { alert(e.message); }
          load();
        });
      }));
      return row;
    }

    function draw() {
      if (!box) return;
      box.innerHTML = "";
      box.appendChild(pvHead("Reminders", closePanel));
      var body = mk("div", "flex:1;overflow-y:auto");
      if (!items.length) {
        body.appendChild(mk("div", "text-align:center;color:#5d6b62;font-size:14px;padding:30px 10px", "No reminders.<br>Select a message and tap the bell to add one."));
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
