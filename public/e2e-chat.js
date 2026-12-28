/* Connects locked chats (e2e.js) to the pages. Load it after e2e.js and socket.io, before offline.js. */
(function () {
  if (!window.MyChatE2E || !window.fetch) return;
  var E = window.MyChatE2E;
  var realFetch = window.fetch.bind(window);
  var others = {};   // chat id -> other user id
  var NO_KEY = "Not sent. Both people need a chat password.";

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
        if (!body.text) return init;
        if (!o) throw new Error("Could not lock the message");
        return E.encrypt(o, body.text).then(function (locked) {
          if (!locked) throw new Error(NO_KEY);
          body.text = locked;
          return Object.assign({}, init, { body: JSON.stringify(body) });
        });
      });
    }

    return before.then(function (opts) { return realFetch(input, opts); }, function (e) {
      return new Response(JSON.stringify({ error: e.message }), { status: 400, headers: { "Content-Type": "application/json" } });
    }).then(function (res) {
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
          var list = Array.prototype.slice.call(args);
          var ack = list[list.length - 1];
          function stop(why) { if (typeof ack === "function") ack({ error: why }); }
          return otherOf(data.chatId).then(function (o) {
            if (!o) return stop("No answer from server");   // tried again later
            return E.encrypt(o, data.text).then(function (locked) {
              if (!locked) return stop(NO_KEY);
              list[1] = Object.assign({}, data, { text: locked });
              realEmit.apply(socket, list);
            });
          });
        }).catch(function () {
          // never send it unlocked by mistake
          var ack = args[args.length - 1];
          if (typeof ack === "function") ack({ error: "No answer from server" });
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
      var bg = /chat-password/.test(location.pathname) ? "#e4f3e4" : "rgba(0,0,0,.5)";
    var ov = el("div", "position:fixed;inset:0;z-index:2147483647;background:" + bg + ";display:flex;align-items:center;justify-content:center;padding:20px;");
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
  function note(box) {
    var m = el("div", "font-size:13px;color:#c62828;min-height:18px;");
    box.appendChild(m);
    return m;
  }
  function words(e) { return e.message === "Wrong PIN" ? "Wrong password" : e.message; }
  function logOut() {
    if (window.MyChatPanic && window.MyChatPanic.logout) { window.MyChatPanic.logout(); return; }
    localStorage.removeItem("mychat_token");
    localStorage.removeItem("mychat_user");
    location.href = "login.html";
  }
  // first = true: new account, no way to skip
  function createPin(first) {
    var p = popup(first ? "Create your chat password" : "Create a new chat password", first
      ? "It locks your chats. Use at least 8 characters. If you forget it, old messages may be lost."
      : "Older messages will not open with this one. Your old password is still needed for them.");
    var a = field(p.box, "Chat password"), b = field(p.box, "Type it again");
    var msg = note(p.box);
    var go = button(p.box, "Save", true, function () {
      if (a.value !== b.value) { msg.textContent = "The two passwords are not the same"; return; }
      go.disabled = true;
      msg.textContent = "Please wait...";
      E.setup(a.value, !first).then(function () { location.reload(); })
        .catch(function (e) { go.disabled = false; msg.textContent = words(e); });
    });
    if (!first) button(p.box, "Back", false, function () { p.ov.remove(); enterPin(); });
  }
  function enterPin() {
    var p = popup("Enter your chat password", "This opens your old messages on this device.");
    var a = field(p.box, "Chat password");
    var msg = note(p.box);
    var go = button(p.box, "Log in", true, function () {
      go.disabled = true;
      msg.textContent = "Please wait...";
      E.unlock(a.value).then(function () { location.reload(); })
        .catch(function (e) { go.disabled = false; msg.textContent = words(e); });
    });
    button(p.box, "Skip", false, function () { p.ov.remove(); createPin(false); });
    button(p.box, "Cancel", false, logOut);
  }
  /* ---------- Settings > Chat lock ---------- */
  function changePopup() {
    var p = popup("Change chat password", "Use at least 8 characters.");
    var old = field(p.box, "Current password");
    var a = field(p.box, "New password"), b = field(p.box, "Type it again");
    var msg = note(p.box);
    var go = button(p.box, "Save", true, function () {
      if (a.value !== b.value) { msg.textContent = "The two passwords are not the same"; return; }
      go.disabled = true;
      msg.textContent = "Please wait...";
      E.showCode(old.value).then(function () { return E.changePin(a.value); })
        .then(function () { p.ov.remove(); alert("Password changed"); })
        .catch(function (e) { go.disabled = false; msg.textContent = words(e); });
    });
      button(p.box, "Restore older messages", false, function () { p.ov.remove(); restoreList(); });
    button(p.box, "Close", false, function () { p.ov.remove(); });
  }
  /* ---------- restore older messages ---------- */
  function day(ms) { return new Date(ms).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }); }
  function restoreForm(row) {
    var p = popup("Unlock " + day(row.from) + " - " + day(row.to), "Enter the password you used then, and your current one.");
    var old = field(p.box, "Old password"), now = field(p.box, "Current password");
    var msg = note(p.box);
    var go = button(p.box, "Unlock", true, function () {
      go.disabled = true;
      msg.textContent = "Please wait...";
      E.restore(row.id, old.value, now.value).then(function () { location.reload(); })
        .catch(function (e) { go.disabled = false; msg.textContent = words(e); });
    });
    button(p.box, "Back", false, function () { p.ov.remove(); restoreList(); });
  }
  function restoreList() {
    E.hidden().then(function (list) {
      var p = popup("Restore older messages", list.length ? "Choose a period." : "Nothing is hidden.");
      list.forEach(function (row) {
        button(p.box, day(row.from) + " - " + day(row.to), true, function () { p.ov.remove(); restoreForm(row); });
      });
      button(p.box, "Close", false, function () { p.ov.remove(); });
    }).catch(function () { alert("Cannot reach the server"); });
  }
  window.MyChatRestore = restoreList;

  /* ---------- logout warning ---------- */
  function clearSaved() {
    return new Promise(function (done) {
      var open = indexedDB.open("mychat_offline");
      open.onerror = function () { done(); };
      open.onsuccess = function () {
        var db = open.result;
        var names = ["kv", "msgs"].filter(function (n) { return db.objectStoreNames.contains(n); });
        if (!names.length) { db.close(); done(); return; }
        var tx = db.transaction(names, "readwrite");
        names.forEach(function (n) { tx.objectStore(n).clear(); });
        tx.oncomplete = tx.onerror = function () { db.close(); done(); };
      };
    });
  }
  window.MyChatLogoutWarn = function (done) {
    var p = popup("Before you log out", "Do you know your chat password? If not, change it first.");
    p.box.style.cssText += "max-width:356px;max-height:100%;overflow:auto;border-radius:24px;padding:26px 20px 18px;";
    p.box.children[0].style.cssText = "font-size:22px;font-weight:600;text-align:center;margin-bottom:10px;";
    p.box.children[1].style.cssText = "font-size:17px;line-height:1.6;text-align:center;margin-bottom:12px;";
    p.box.insertBefore(el("div", "width:64px;height:64px;margin:0 auto 14px;border-radius:50%;background:#fff3d6;color:#8a5a00;display:flex;align-items:center;justify-content:center;font-size:34px;font-weight:700;", "!"), p.box.firstChild);
    p.box.appendChild(el("div", "font-size:16px;line-height:1.6;background:#fdecec;color:#8a1c1c;border-radius:12px;padding:12px 14px;margin-bottom:16px;",
      "If you log out without knowing it, your encrypted chats can't be recovered."));
    var row = el("label", "display:flex;gap:12px;align-items:center;font-size:17px;margin-bottom:12px;cursor:pointer;");
    var tick = el("input", "width:22px;height:22px;flex:none;accent-color:#0a9d12;");
    tick.type = "checkbox";
    row.appendChild(tick);
    row.appendChild(el("span", "", "I know my chat password"));
    p.box.appendChild(row);
    var left = 10, timer;
    var out = button(p.box, "", true, function () {
      out.disabled = true;
      E.forget().then(clearSaved).then(done, done);
    });
    var change = button(p.box, "Change password", false, changePopup);
    var cancel = button(p.box, "Cancel", false, function () { clearInterval(timer); p.ov.remove(); });
    [out, change, cancel].forEach(function (b) { b.style.fontSize = "17px"; b.style.padding = "14px"; b.style.marginTop = "8px"; });
    change.style.border = "1px solid var(--bd,#ccc)";
    function paint() {
      out.textContent = left > 0 ? "Log out (" + left + ")" : "Log out";
      out.disabled = left > 0 || !tick.checked;
      out.style.opacity = out.disabled ? "0.5" : "1";
    }
    tick.onchange = paint;
    timer = setInterval(function () { left--; paint(); if (left <= 0) clearInterval(timer); }, 1000);
    paint();
  };
  var onPage = /chat-password(\.html)?$/.test(location.pathname);
  function openPage() {
    try { window.top.location.replace("chat-password.html"); } catch (e) { location.replace("chat-password.html"); }
  }
  window.MyChatLockSettings = function () {
    E.status().then(function (s) {
      if (s === "ready") changePopup();
      else openPage();
    }).catch(function () { alert("Cannot reach the server"); });
  };
  function ask() {
    if (!token()) { if (onPage) location.replace("login.html"); return; }
    E.status().then(function (s) {
      if (s === "ready") { if (onPage) location.replace("index.html"); return; }
      if (!onPage) return openPage();
      var w = document.getElementById("wait");
      if (w) w.remove();
      if (s === "need-setup") createPin(true);
      else enterPin();
    }).catch(function () {
      var w = document.getElementById("wait");
      if (w) w.textContent = "Cannot reach the server. Refresh to try again.";
    });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", ask);
  else ask();
})();
