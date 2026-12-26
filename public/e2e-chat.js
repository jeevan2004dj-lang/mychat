/* Connects locked chats (e2e.js) to the pages. Load it after e2e.js and socket.io, before offline.js. */
(function () {
  if (!window.MyChatE2E || !window.fetch) return;
  var E = window.MyChatE2E;
  var realFetch = window.fetch.bind(window);
  var others = {};   // chat id -> other user id

  function token() { return localStorage.getItem("mychat_token") || ""; }
  function learn(list) {
    (list || []).forEach(function (c) { if (c && c.id && c.other_id) others[c.id] = c.other_id; });
  }
  function otherOf(chatId) {
    if (others[chatId]) return Promise.resolve(others[chatId]);
    return realFetch("/api/chats", { headers: { Authorization: "Bearer " + token() } })
      .then(function (r) { return r.json(); })
      .then(function (d) { learn(d.chats); return others[chatId] || 0; })
      .catch(function () { return 0; });
  }

  // unlock every locked string inside an answer from the server
  function open(value, otherId) {
    if (typeof value === "string") {
      return E.isLocked(value) && otherId ? E.decrypt(otherId, value) : Promise.resolve(value);
    }
    if (!value || typeof value !== "object") return Promise.resolve(value);
    var chatId = value.chat_id;
    var next = otherId || value.other_id;
    var start = next || !chatId ? Promise.resolve(next) : otherOf(chatId);
    return start.then(function (o) {
      return Promise.all(Object.keys(value).map(function (k) {
        return open(value[k], o).then(function (v) { value[k] = v; });
      }));
    }).then(function () { return value; });
  }

  /* ---------- answers from /api/chats ---------- */
  window.fetch = function (input, init) {
    var url = typeof input === "string" ? input : (input && input.url) || "";
    var hit = url.match(/\/api\/chats(?:\/(\d+))?(?=[\/?]|$)/);
    if (!hit) return realFetch(input, init);
    var chatId = Number(hit[1]) || 0;
    var method = String((init && init.method) || "GET").toUpperCase();
    var before = Promise.resolve(init);

    // scheduled messages are locked before they leave the phone
    if (chatId && method !== "GET" && /\/scheduled(\/\d+)?($|\?)/.test(url) && init && typeof init.body === "string") {
      before = otherOf(chatId).then(function (o) {
        var body = JSON.parse(init.body);
        if (!o || !body.text) return init;
        return E.encrypt(o, body.text).then(function (locked) {
          if (locked) body.text = locked;
          return Object.assign({}, init, { body: JSON.stringify(body) });
        });
      });
    }

    return before.then(function (opts) { return realFetch(input, opts); }).then(function (res) {
      if (!res.ok || String(res.headers.get("content-type")).indexOf("json") < 0) return res;
      return res.clone().text().then(function (raw) {
        var data = JSON.parse(raw);
        learn(data.chats);
        if (chatId && data.other_id) others[chatId] = data.other_id;
        if (raw.indexOf("e2e1.") < 0) return res;
        var known = chatId ? otherOf(chatId) : Promise.resolve(0);
        return known.then(function (o) { return open(data, o); }).then(function (d) {
          return new Response(JSON.stringify(d), { status: res.status, headers: { "Content-Type": "application/json" } });
        });
      });
    });
  };

  /* ---------- live messages ---------- */
  var realIo = window.io;
  if (realIo) {
    var wrappedIo = function () {
      var socket = realIo.apply(this, arguments);
      var realEmit = socket.emit, realOn = socket.on;
      var out = Promise.resolve(), inn = Promise.resolve();

      socket.emit = function (name, data) {
        var args = arguments;
        if ((name !== "send_message" && name !== "edit_message") || !data || !data.text) {
          return realEmit.apply(socket, args);
        }
        out = out.then(function () {
          return otherOf(data.chatId).then(function (o) {
            return o ? E.encrypt(o, data.text) : null;
          }).then(function (locked) {
            var list = Array.prototype.slice.call(args);
            if (locked) list[1] = Object.assign({}, data, { text: locked });
            realEmit.apply(socket, list);
          });
        }).catch(function () {
          // never send it unlocked by mistake
          var ack = args[args.length - 1];
          if (typeof ack === "function") ack({ error: "Could not lock the message. Try again." });
        });
        return socket;
      };

      socket.on = function (name, fn) {
        if (name === "connect" || name === "disconnect" || name === "connect_error") {
          return realOn.call(socket, name, fn);
        }
        return realOn.call(socket, name, function () {
          var self = this, args = Array.prototype.slice.call(arguments);
          inn = inn.then(function () { return open(args[0], 0); }).catch(function () {}).then(function () {
            try { fn.apply(self, args); } catch (e) { console.error(e); }
          });
        });
      };
      return socket;
    };
    Object.keys(realIo).forEach(function (k) { wrappedIo[k] = realIo[k]; });
    window.io = wrappedIo;
  }

  /* ---------- chat PIN popup ---------- */
  function el(tag, css, text) {
    var e = document.createElement(tag);
    e.style.cssText = css || "";
    if (text) e.textContent = text;
    return e;
  }
  function popup(title, note) {
    var ov = el("div", "position:fixed;inset:0;z-index:9999;background:rgba(0,0,0,.4);display:flex;align-items:center;justify-content:center;padding:20px;");
    var box = el("div", "width:100%;max-width:340px;background:var(--inb,#fff);color:var(--txt,#111);border-radius:16px;padding:20px;");
    box.appendChild(el("div", "font-size:18px;font-weight:600;margin-bottom:8px;", title));
    box.appendChild(el("div", "font-size:14px;line-height:1.5;margin-bottom:12px;", note));
    ov.appendChild(box);
    document.body.appendChild(ov);
    return { ov: ov, box: box };
  }
  function field(box, hint) {
    var i = el("input", "width:100%;box-sizing:border-box;font-size:16px;padding:11px 14px;margin-bottom:10px;border:1px solid var(--bd,#ccc);border-radius:22px;background:none;color:inherit;");
    i.type = "password";
    i.placeholder = hint;
    i.autocomplete = "off";
    box.appendChild(i);
    return i;
  }
  function button(box, label, main, fn) {
    var b = el("button", "width:100%;padding:11px;margin-top:6px;border:0;border-radius:22px;font-size:15px;cursor:pointer;" +
      (main ? "background:#0a9d12;color:#fff;" : "background:none;color:inherit;"), label);
    b.type = "button";
    b.onclick = fn;
    box.appendChild(b);
    return b;
  }
  function later(p) {
    button(p.box, "Later", false, function () { sessionStorage.setItem("e2e_later", token()); p.ov.remove(); });
  }

  function showCode(code) {
    var p = popup("Save your recovery key", "Write it down. It opens your chats if you forget the PIN. You can see it again in Settings, Chat lock.");
    p.box.appendChild(el("div", "font-size:18px;font-weight:600;text-align:center;word-break:break-all;margin:8px 0 12px;user-select:all;", code));
    button(p.box, "I saved it", true, function () { location.reload(); });
  }
  function createPin(replace) {
    var p = popup("Create your chat PIN", replace
      ? "Old locked messages will NOT open again. New messages will work."
      : "It locks your chats. Use at least 8 characters.");
    var a = field(p.box, "Chat PIN"), b = field(p.box, "Type it again");
    var msg = el("div", "font-size:13px;color:#c62828;min-height:18px;");
    p.box.appendChild(msg);
    var go = button(p.box, "Save", true, function () {
      if (a.value !== b.value) { msg.textContent = "The two PINs are not the same"; return; }
      go.disabled = true;
      E.setup(a.value, replace).then(function (code) { p.ov.remove(); showCode(code); })
        .catch(function (e) { go.disabled = false; msg.textContent = e.message; });
    });
    later(p);
  }
  function enterPin(useCode) {
    var p = popup(useCode ? "Enter recovery key" : "Enter your chat PIN", "This opens your old messages on this phone.");
    var a = field(p.box, useCode ? "Recovery key" : "Chat PIN");
    var msg = el("div", "font-size:13px;color:#c62828;min-height:18px;");
    p.box.appendChild(msg);
    var go = button(p.box, "Open my chats", true, function () {
      go.disabled = true;
      (useCode ? E.unlockWithRecovery(a.value) : E.unlock(a.value)).then(function () { location.reload(); })
        .catch(function (e) { go.disabled = false; msg.textContent = e.message; });
    });
    button(p.box, useCode ? "I lost the recovery key too" : "Forgot PIN? Use recovery key", false, function () {
      p.ov.remove();
      if (useCode) createPin(true); else enterPin(true);
    });
    later(p);
  }
  /* ---------- Settings > Chat lock ---------- */
  function keyPopup(code) {
    var p = popup("Your recovery key", "Keep it safe. Do not share it.");
    p.box.appendChild(el("div", "font-size:18px;font-weight:600;text-align:center;word-break:break-all;margin:8px 0 12px;user-select:all;", code));
    button(p.box, "Close", true, function () { p.ov.remove(); });
  }
  function newPinPopup() {
    var p = popup("Change chat PIN", "Use at least 8 characters.");
    var a = field(p.box, "New PIN"), b = field(p.box, "Type it again");
    var msg = el("div", "font-size:13px;color:#c62828;min-height:18px;");
    p.box.appendChild(msg);
    button(p.box, "Save", true, function () {
      if (a.value !== b.value) { msg.textContent = "The two PINs are not the same"; return; }
      E.changePin(a.value).then(function () { p.ov.remove(); alert("PIN changed"); })
        .catch(function (e) { msg.textContent = e.message; });
    });
    button(p.box, "Close", false, function () { p.ov.remove(); });
  }
  window.MyChatLockSettings = function () {
    E.status().then(function (s) {
      if (s === "need-setup") return createPin(false);
      if (s === "need-pin") return enterPin(false);
      var p = popup("Chat lock", "Enter your chat PIN to see or renew the recovery key.");
      var a = field(p.box, "Chat PIN");
      var msg = el("div", "font-size:13px;color:#c62828;min-height:18px;");
      p.box.appendChild(msg);
      function run(job) {
        msg.textContent = "Please wait...";
        job(a.value).then(function (code) {
          if (!code) { msg.textContent = "No key saved on this phone. Tap Make new key."; return; }
          p.ov.remove(); keyPopup(code);
        }).catch(function (e) { msg.textContent = e.message; });
      }
      button(p.box, "Show recovery key", true, function () { run(E.showCode); });
      button(p.box, "Make new key (old one stops)", false, function () { run(E.newCode); });
      function verified(check) {
        msg.textContent = "Please wait...";
        check(a.value).then(function () { p.ov.remove(); newPinPopup(); })
          .catch(function (e) { msg.textContent = e.message; });
      }
      button(p.box, "Change PIN", false, function () { verified(E.showCode); });
      button(p.box, "Forgot PIN? Type recovery key above, tap here", false, function () { verified(E.unlockWithRecovery); });
      button(p.box, "Close", false, function () { p.ov.remove(); });
    }).catch(function () { alert("Cannot reach the server"); });
  };
  function ask() {
    if (!token() || sessionStorage.getItem("e2e_later") === token()) return;
    E.status().then(function (s) {
      if (s === "need-setup") createPin(false);
      if (s === "need-pin") enterPin(false);
    }).catch(function () {});
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", ask);
  else ask();
})();
