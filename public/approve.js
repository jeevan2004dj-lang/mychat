/* MyChat: Send request (new device) and the 3 number popup (main phone) */
(function () {
  var enc = new TextEncoder(), dec = new TextDecoder(), pair = null;
  function get(k) { return localStorage.getItem(k) || ""; }
  function secret() { return window.MCDevice && window.MCDevice.secret ? String(window.MCDevice.secret()) : ""; }
  function api(path, body) {
    return fetch("/api/link" + path, {
      method: body ? "POST" : "GET",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + get("mychat_token"), "x-device-secret": secret() },
      body: body ? JSON.stringify(body) : undefined
    }).then(function (r) {
      return r.json().then(function (d) { if (!r.ok) { var e = new Error(d.error); e.status = r.status; throw e; } return d; });
    });
  }
  function b64(x) { var a = new Uint8Array(x), s = ""; for (var i = 0; i < a.length; i++) s += String.fromCharCode(a[i]); return btoa(s); }
  function bytes(s) { return Uint8Array.from(atob(s), function (c) { return c.charCodeAt(0); }); }

  /* chat keys: locked by one device, opened only by the other */
  var EC = { name: "ECDH", namedCurve: "P-256" };
  function makePair() { return crypto.subtle.generateKey(EC, false, ["deriveKey"]); }
  function shared(priv, otherPub) {
    return crypto.subtle.importKey("raw", bytes(otherPub), EC, false, []).then(function (pub) {
      return crypto.subtle.deriveKey({ name: "ECDH", public: pub }, priv, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
    });
  }
  function keyStore(mode, fn) {
    return new Promise(function (res, rej) {
      var open = indexedDB.open("mychat_e2e", 1);
      open.onupgradeneeded = function () { open.result.createObjectStore("keys"); };
      open.onerror = function () { rej(open.error); };
      open.onsuccess = function () {
        var db = open.result, tx = db.transaction("keys", mode), q = fn(tx.objectStore("keys"));
        tx.oncomplete = function () { db.close(); res(q.result); };
        tx.onerror = function () { db.close(); rej(tx.error); };
      };
    });
  }
  function lockKeys(theirPub) {
    var id = JSON.parse(atob(get("mychat_token").split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))).id;
    var mine, out = {};
    return keyStore("readonly", function (s) { return s.get("u" + id); }).then(function (all) {
      all = all || {};
      return Promise.all(Object.keys(all).map(function (k) {
        return crypto.subtle.exportKey("pkcs8", all[k]).then(function (raw) { out[k] = b64(raw); });
      }));
    }).then(makePair).then(function (p) {
      mine = p;
      return shared(p.privateKey, theirPub);
    }).then(function (key) {
      var iv = crypto.getRandomValues(new Uint8Array(12));
      return crypto.subtle.encrypt({ name: "AES-GCM", iv: iv }, key, enc.encode(JSON.stringify(out))).then(function (ct) {
        return crypto.subtle.exportKey("raw", mine.publicKey).then(function (pub) {
          return { box: b64(iv) + "." + b64(ct), phonePub: b64(pub) };
        });
      });
    });
  }
  function saveKeys(d) {
    if (!d.box) return Promise.resolve();
    var p = d.box.split(".");
    return shared(pair.privateKey, d.phonePub).then(function (key) {
      return crypto.subtle.decrypt({ name: "AES-GCM", iv: bytes(p[0]) }, key, bytes(p[1]));
    }).then(function (raw) {
      var got = JSON.parse(dec.decode(raw)), out = {};
      return Promise.all(Object.keys(got).map(function (k) {
        return crypto.subtle.importKey("pkcs8", bytes(got[k]), EC, true, ["deriveBits"]).then(function (key) { out[k] = key; });
      })).then(function () { return keyStore("readwrite", function (s) { return s.put(out, "u" + d.id); }); });
    });
  }

  /* popup */
  function el(tag, css, text) { var e = document.createElement(tag); e.style.cssText = css; if (text) e.textContent = text; return e; }
  function popup(title) {
    var ov = el("div", "position:fixed;inset:0;z-index:2147483646;background:rgba(0,0,0,.5);display:flex;align-items:center;justify-content:center;padding:20px;");
    var box = el("div", "width:100%;max-width:340px;background:#fff;color:#222;border-radius:16px;padding:22px;text-align:center;font-family:sans-serif;");
    box.appendChild(el("h3", "margin:0 0 14px;font-size:18px;", title));
    ov.appendChild(box);
    document.body.appendChild(ov);
    return { ov: ov, box: box };
  }
  function button(box, text, main, fn) {
    var b = el("button", "width:100%;margin-top:12px;padding:12px;border-radius:10px;font-size:15px;border:1px solid #128c7e;background:" + (main ? "#128c7e;color:#fff;" : "#fff;color:#128c7e;"), text);
    b.type = "button";
    b.onclick = fn;
    box.appendChild(b);
    return b;
  }

  /* ---------- new device ---------- */
  function newDevice() {
    var ua = navigator.userAgent;
    var os = /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iPhone" : /Windows/.test(ua) ? "Windows PC" : /Mac/.test(ua) ? "Mac" : "Computer";
       var br = /Edg/.test(ua) ? "Edge" : /OPR|Opera/.test(ua) ? "Opera" : /SamsungBrowser/.test(ua) ? "Samsung Internet" : /Firefox|FxiOS/.test(ua) ? "Firefox" : navigator.brave ? "Brave" : /Chrome|CriOS/.test(ua) ? "Chrome" : /Safari/.test(ua) ? "Safari" : "Browser";
    return makePair().then(function (p) {
      pair = p;
      pair = p;
      return crypto.subtle.exportKey("raw", p.publicKey);
    }).then(function (pub) { return { name: br + " on " + os, pub: b64(pub) }; });
  }
  // data = {id, secret, number, seconds}. primary = action for "Make this your primary phone"
  function wait(data, primary) {
    var p = popup("Tap this number on your main phone");
    p.box.appendChild(el("div", "font-size:54px;font-weight:bold;", String(data.number)));
    var info = el("div", "font-size:14px;color:#666;margin-top:8px;");
    p.box.appendChild(info);
    p.box.appendChild(el("div", "font-size:13px;color:#666;margin-top:6px;", "Keep MyChat open on your main phone."));
    var end = Date.now() + data.seconds * 1000, over = false, busy = false;
    function stop(text) { over = true; clearInterval(timer); info.textContent = text; }
    var timer = setInterval(function () {
      var left = Math.ceil((end - Date.now()) / 1000);
      info.textContent = "Time left: " + Math.max(0, left) + " sec";
      if (left < -5) return stop("Time over. Please try again.");
      if (busy || left % 2) return;
      busy = true;
      api("/poll", { id: data.id, secret: data.secret }).then(function (d) {
        busy = false;
        if (over) return;
        if (d.status === "denied") return stop("Not approved.");
        if (d.status === "expired") return stop("Time over. Please try again.");
        if (d.status !== "ok") return;
        stop("Approved. Opening...");
        saveKeys(d).catch(function () {}).then(function () {
          localStorage.setItem("mychat_token", d.token);
          localStorage.setItem("mychat_user", d.username);
          localStorage.setItem("userId", d.id);
          try { window.Capacitor.Plugins.NotifPlugin.saveAuth({ token: d.token }); } catch (e) {}
          location.replace("chat-password.html");
        });
      }).catch(function () { busy = false; });
    }, 1000);
    if (primary) button(p.box, "Make this your primary phone", false, function () { over = true; clearInterval(timer); p.ov.remove(); primary(); });
    button(p.box, "Cancel", false, function () { over = true; clearInterval(timer); p.ov.remove(); });
  }
  function sendRequest(number) {
    var p = popup("Send request");
    var input = el("input", "width:100%;box-sizing:border-box;padding:12px;border:1px solid #ccc;border-radius:10px;font-size:16px;");
    input.type = "tel";
    input.maxLength = 10;
    input.placeholder = "Mobile number";
    input.value = number || "";
    p.box.appendChild(input);
    var msg = el("div", "font-size:13px;color:#d32f2f;margin-top:8px;");
    p.box.appendChild(msg);
    var go = button(p.box, "Send request", true, function () {
      go.disabled = true;
      msg.textContent = "";
      newDevice().then(function (d) {
        d.mobile = input.value.trim();
        return api("/request", d);
      }).then(function (d) { p.ov.remove(); wait(d); })
        .catch(function (e) { go.disabled = false; msg.textContent = e.message || "Could not send"; });
    });
    button(p.box, "Cancel", false, function () { p.ov.remove(); });
  }

  /* ---------- main phone ---------- */
  var seen = "";
  function ask(r) {
    seen = r.id;
    var p = popup("New login: " + r.name);
    p.box.appendChild(el("div", "font-size:14px;color:#666;", "Tap the number shown on that device. If this is not you, tap Deny."));
    var row = el("div", "display:flex;gap:10px;margin-top:14px;");
    p.box.appendChild(row);
    var timer = setTimeout(function () { p.ov.remove(); }, r.left * 1000);
    function answer(pick) {
      clearTimeout(timer);
      p.ov.remove();
      (pick ? lockKeys(r.pub) : Promise.resolve({})).then(function (k) {
        return api("/answer", { id: r.id, pick: pick, box: k.box, phonePub: k.phonePub });
      }).then(function (d) { if (pick && !d.ok) alert("Wrong number. Login blocked."); })
        .catch(function (e) { alert(e.message || "Could not send"); });
    }
    r.choices.forEach(function (n) {
      var b = button(row, String(n), false, function () { answer(n); });
      b.style.fontSize = "24px";
    });
    button(p.box, "Deny", true, function () { answer(0); }).style.background = "#d32f2f";
  }
  var notMain = false;
  function cacheKey() { return "mychat_linkcount_" + get("userId"); }
  function showCount(n) {
    var icon = document.getElementById("linkCount");
    if (!icon) return;
    n = Number(n) || 0;
    icon.style.display = n ? "flex" : "none";
  icon.innerHTML = '<span style="font-size:23px;line-height:1">\uD83D\uDCBB</span><span style="line-height:1">' + n + '</span>';
  }
  if (get("mychat_token")) showCount(get(cacheKey()));
  function check() {
    if (notMain || document.hidden || !get("mychat_token") || !secret()) return;
    api("/pending").then(function (d) {
      localStorage.setItem(cacheKey(), d.count || 0);
      showCount(d.count);
      var item = document.getElementById("linkItem");
      if (item) { item.style.display = ""; item.onclick = scanQR; }
      if (d.request && d.request.id !== seen) ask(d.request);
    }).catch(function (e) {
      if (e.status === 403) { notMain = true; localStorage.removeItem(cacheKey()); showCount(0); }
    });
  }
  // inside the home screen's right side, only the outer page asks
  if (window.top === window) {
    window.addEventListener("mc-link", check);
    document.addEventListener("visibilitychange", check);
    setInterval(check, 30000);
    setTimeout(check, 500);
  }

  /* ---------- QR linking ---------- */
  function load(src, hash) {
    return new Promise(function (res, rej) {
      var s = document.createElement("script");
      s.src = src;
      s.integrity = hash;
      s.crossOrigin = "anonymous";
      s.onload = res;
      s.onerror = function () { s.remove(); rej(new Error("Check your internet and try again")); };
      document.head.appendChild(s);
    });
  }

  // new device: show the QR and wait
  function showQR() {
    var p = popup("Scan with your main phone");
    var info = el("div", "font-size:14px;color:#666;margin-top:8px;", "Please wait...");
    var over = false, timer;
    p.box.appendChild(info);
    button(p.box, "Cancel", false, function () { over = true; clearInterval(timer); p.ov.remove(); });
    function stop(text) { over = true; clearInterval(timer); info.textContent = text; }
    var dev;
    load("https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.js", "sha384-8FWZA6BGMXhsfO+BLtrJK0We6gg5o1JyO8xQm6peWDEUs17ACA5ziE/NIAkl9z2k")
      .then(newDevice)
      .then(function (d) { dev = d; return api("/qr", d); })
      .then(function (data) {
        if (over) return;
        var q = window.qrcode(0, "M");
        q.addData(["mychat", data.id, dev.pub, dev.name].join("|"));
        q.make();
        var img = el("img", "width:100%;max-width:260px;image-rendering:pixelated;");
        img.src = q.createDataURL(6, 24);
        p.box.insertBefore(img, info);
        var end = Date.now() + data.seconds * 1000, busy = false;
        timer = setInterval(function () {
          var left = Math.ceil((end - Date.now()) / 1000);
          if (left <= 0) { img.remove(); return stop("QR expired. Tap Cancel and try again."); }
          info.textContent = "On your phone: menu > Link a device. " + left + " sec";
          if (busy || left % 2) return;
          busy = true;
          api("/poll", { id: data.id, secret: data.secret }).then(function (d) {
            busy = false;
            if (over || d.status !== "ok") return;
            stop("Linked. Opening...");
            saveKeys(d).catch(function () {}).then(function () {
              localStorage.setItem("mychat_token", d.token);
              localStorage.setItem("mychat_user", d.username);
              localStorage.setItem("userId", d.id);
              try { window.Capacitor.Plugins.NotifPlugin.saveAuth({ token: d.token }); } catch (e) {}
              location.replace("chat-password.html");
            });
          }).catch(function () { busy = false; });
        }, 1000);
      })
      .catch(function (e) { stop(e.message || "Could not make the QR"); });
  }

  // main phone: open the camera and scan
  function scanQR() {
    var p = popup("Scan the QR code");
    var video = el("video", "width:100%;border-radius:12px;background:#000;");
    video.muted = true;
    video.setAttribute("playsinline", "");
    p.box.appendChild(video);
    var info = el("div", "font-size:14px;color:#666;margin-top:8px;", "Point the camera at the QR code");
    p.box.appendChild(info);
    var stream, over = false;
    function close() {
      over = true;
      if (stream) stream.getTracks().forEach(function (t) { t.stop(); });
      p.ov.remove();
    }
    button(p.box, "Cancel", false, close);
    var canvas = document.createElement("canvas"), ctx = canvas.getContext("2d", { willReadFrequently: true });
    function look() {
      if (over) return;
      if (video.videoWidth) {
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        ctx.drawImage(video, 0, 0);
        var img = ctx.getImageData(0, 0, canvas.width, canvas.height);
        var hit = window.jsQR(img.data, img.width, img.height);
        var part = hit ? hit.data.split("|") : [];
        if (part[0] === "mychat" && part.length === 4) { close(); return confirmLink(part[1], part[2], part[3]); }
      }
      setTimeout(look, 250);
    }
    load("https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.js", "sha384-b5Ya4Bq3qCyz39m2ISh+4DxjAIljdeFwK/BsXLuj9gugaNwAcj/ia15fxNZL9Nlx")
      .then(function () { return navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } }); })
      .then(function (s) {
        stream = s;
        if (over) return close();
        video.srcObject = s;
        return video.play().then(look);
      })
      .catch(function () { info.textContent = "Camera did not open. Allow the camera permission."; });
  }
  function confirmLink(id, pub, name) {
    var p = popup("Link " + name.slice(0, 30) + "?");
    p.box.appendChild(el("div", "font-size:14px;color:#666;", "It will open your account and chats. Link only your own device. Never scan a QR that someone sent you."));
    var go = button(p.box, "Link", true, function () {
      go.disabled = true;
      lockKeys(pub)
        .then(function (k) { return api("/qr/approve", { id: id, box: k.box, phonePub: k.phonePub }); })
        .then(function () { p.ov.remove(); alert("Device linked"); })
        .catch(function (e) { go.disabled = false; alert(e.message || "Could not link"); });
    });
    button(p.box, "Cancel", false, function () { p.ov.remove(); });
  }

  window.MyChatLink = { sendRequest: sendRequest, newDevice: newDevice, wait: wait, showQR: showQR, scan: scanQR };
})();
