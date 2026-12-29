/* MyChat invite: SMS, WhatsApp, Copy link, QR code.
   Use: MCInvite.open()  or  MCInvite.open("9876543210") */
(function () {
  var SITE = "https://mychat-okno.onrender.com";
  var QR_LIB = "https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js";

  function myName() { return localStorage.getItem("mychat_user") || ""; }

  function link() {
    var real = /^https?:$/.test(location.protocol) && location.hostname !== "localhost";
    return (real ? location.origin : SITE) + "/invite.html?from=" + encodeURIComponent(myName());
  }

  function message() {
    return (myName() || "Your friend") + " invited you to MyChat.\nDownload the app and chat with me:\n" + link();
  }

  // 10-digit Indian mobile, or "" if it is not a number
  function cleanMobile(v) {
    var d = String(v || "").replace(/[\s\-]/g, "").replace(/^(\+91|91|0)(?=[6-9][0-9]{9}$)/, "");
    return /^[6-9][0-9]{9}$/.test(d) ? d : "";
  }

  // Save that an invite was sent (for analytics later)
  function record(channel, mobile) {
    fetch("/api/invite/sent", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + (localStorage.getItem("mychat_token") || "") },
      body: JSON.stringify({ channel: channel, mobile: mobile }),
      keepalive: true
    }).catch(function () {});
  }

  function go(url) {
    if (window.MCOpen && url.indexOf("https://wa.me/") === 0) { window.MCOpen.open(url); return; }
    var inApp = !!(window.Capacitor || window.MCDevice);
    if (inApp || url.indexOf("sms:") === 0) location.href = url;
    else window.open(url, "_blank", "noopener");
  }

  function copy(text, done) {
    function old() {
      var t = document.createElement("textarea");
      t.value = text;
      document.body.appendChild(t);
      t.select();
      var ok = false;
      try { ok = document.execCommand("copy"); } catch (e) {}
      t.remove();
      done(ok);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { done(true); }, old);
    } else old();
  }

  function el(tag, css, text) {
    var e = document.createElement(tag);
    if (css) e.style.cssText = css;
    if (text) e.textContent = text;
    return e;
  }

  function loadQr(done) {
    if (window.QRCode) return done(true);
    var s = document.createElement("script");
    s.src = QR_LIB;
    s.onload = function () { done(true); };
    s.onerror = function () { s.remove(); done(false); };
    document.head.appendChild(s);
  }

  function open(number) {
    var mobile = cleanMobile(number);
    var old = document.getElementById("mcInvite");
    if (old) old.remove();

    var back = el("div", "position:fixed;inset:0;z-index:100000;background:rgba(0,0,0,.5);display:flex;align-items:flex-end;justify-content:center");
    back.id = "mcInvite";
    var box = el("div", "width:100%;max-width:440px;max-height:90vh;overflow:auto;background:#fff;color:#111;border-radius:20px 20px 0 0;padding:18px 16px 22px;font-family:Roboto,Arial,sans-serif;text-align:center");
    back.appendChild(box);
    back.onclick = function (e) { if (e.target === back) back.remove(); };

    box.appendChild(el("div", "font-size:19px;font-weight:700;margin-bottom:14px", mobile ? "Invite " + mobile : "Invite friends"));

    var qrBox = el("div", "display:none;margin:4px 0 14px");

    function button(label, action) {
      var b = el("button", "display:block;width:100%;margin:8px 0;padding:14px;border:0;border-radius:14px;background:#e9f5ee;color:#0b6b5f;font-size:16px;font-weight:600;cursor:pointer", label);
      b.type = "button";
      b.onclick = function () { action(b); };
      box.appendChild(b);
      return b;
    }

    button("SMS", function () {
      record("sms", mobile);
      go("sms:" + (mobile ? "+91" + mobile : "") + "?body=" + encodeURIComponent(message()));
    });

    button("WhatsApp", function () {
      record("whatsapp", mobile);
      go("https://wa.me/" + (mobile ? "91" + mobile : "") + "?text=" + encodeURIComponent(message()));
    });

    button("Copy link", function (b) {
      copy(message(), function (ok) {
        b.textContent = ok ? "Copied ✓" : "Could not copy";
        if (ok) record("copy", mobile);
      });
    });

    button("QR code", function (b) {
      if (qrBox.firstChild) return;
      b.textContent = "Loading...";
      loadQr(function (ok) {
        if (!ok) { b.textContent = "QR needs internet. Tap again"; return; }
        if (qrBox.firstChild) return;
        var code = el("div", "display:inline-block;padding:12px;background:#fff;border:1px solid #e0e0e0;border-radius:14px");
        qrBox.appendChild(code);
        new window.QRCode(code, { text: link(), width: 210, height: 210, correctLevel: window.QRCode.CorrectLevel.M });
        qrBox.appendChild(el("div", "font-size:14px;color:#555;margin-top:8px", "Ask your friend to scan this"));
        qrBox.style.display = "block";
        b.style.display = "none";
        record("qr", mobile);
      });
    });

    box.appendChild(qrBox);

    var close = el("button", "margin-top:6px;border:0;background:none;color:#777;font-size:15px;cursor:pointer;padding:8px 20px", "Close");
    close.type = "button";
    close.onclick = function () { back.remove(); };
    box.appendChild(close);

    document.body.appendChild(back);
  }

  window.MCInvite = { open: open };
})();
