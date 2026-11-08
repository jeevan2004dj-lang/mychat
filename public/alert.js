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
      alert("Alerts stopped on this device");
    } catch (e) { alert("Could not stop alerts"); }
  }

  async function startAlerts() {
    localStorage.removeItem("mychat_alerts_off");
    var ok = await allow();
    if (ok) alert("Alerts are ON");
  }

  function mk(tag, css, html) {
    var e = document.createElement(tag);
    if (css) e.style.cssText = css;
    if (html) e.innerHTML = html;
    return e;
  }

  var calBtn = document.getElementById("calBtn");
  var isChat = !!calBtn;

  if (!("Notification" in window)) return;
  if (Notification.permission === "granted" && localStorage.getItem("mychat_alerts_off") !== "1") subscribe();

  /* ---- Home page: 3 dots menu (Alerts ON / OFF) ---- */
  if (!isChat && window.self === window.top) {
    var lg = document.getElementById("logout");
    if (lg) {
      var dots = mk("button", "border:none;background:none;font-size:22px;cursor:pointer;color:#1f5a36;padding:4px 8px;line-height:1", "&#8942;");
      dots.type = "button";
      dots.setAttribute("aria-label", "Menu");
      lg.parentNode.insertBefore(dots, lg);
      dots.onclick = function (e) {
        e.stopPropagation();
        var old = document.getElementById("alertMenu");
        if (old) { old.remove(); return; }
        var on = Notification.permission === "granted" && localStorage.getItem("mychat_alerts_off") !== "1";
        var m = mk("div", "position:fixed;top:60px;right:12px;z-index:250;background:#fff;border-radius:12px;box-shadow:0 2px 12px rgba(0,0,0,.25);overflow:hidden");
        m.id = "alertMenu";
        var it = mk("button", "display:block;border:none;background:none;padding:12px 18px;font-size:15px;color:#1f5a36;cursor:pointer;white-space:nowrap", "Alerts: " + (on ? "ON (tap to stop)" : "OFF (tap to start)"));
        it.onclick = async function () {
          m.remove();
          if (on) await stopAlerts(); else await startAlerts();
        };
        m.appendChild(it);
        document.body.appendChild(m);
      };
      document.addEventListener("click", function () {
        var o = document.getElementById("alertMenu");
        if (o) o.remove();
      });
    }
  }

  /* ---- Home page: "Allow alerts" button ---- */
  if (!isChat) {
    if (Notification.permission === "default" && window.self === window.top) {
      var ab = mk("button", "position:fixed;left:12px;bottom:12px;z-index:150;padding:10px 16px;border:none;border-radius:20px;background:#4caf7a;color:#fff;font-size:14px;font-weight:600;cursor:pointer;box-shadow:0 2px 8px rgba(0,0,0,.25)", "Allow alerts");
      ab.onclick = async function () { if (await allow()) ab.remove(); };
      document.body.appendChild(ab);
    }
    return;
  }

  /* ---- Chat page: alert button + picker ---- */
  var chatId = Number(new URLSearchParams(location.search).get("id"));
  var bell = document.createElement("button");
  bell.className = "iconbtn";
  bell.type = "button";
  bell.setAttribute("aria-label", "Send alert");
  bell.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/></svg>';
  calBtn.parentNode.insertBefore(bell, calBtn);

  bell.onclick = function () {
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
