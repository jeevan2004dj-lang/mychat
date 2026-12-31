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
             var voice = !!(data && data.media && /^(vk1|fk1|fp1):/.test(String(data.media.name)));
        if (!voice && ((name !== "send_message" && name !== "edit_message") || !data || !data.text)) {
          return realEmit.apply(socket, args);
        }
        out = out.then(function () {
          var list = Array.prototype.slice.call(args);
          var ack = list[list.length - 1];
          function stop(why) { if (typeof ack === "function") ack({ error: why }); }
                  if (voice && !data.chatId) return stop("Locked voice notes can't be sent to groups yet");
          return otherOf(data.chatId).then(function (o) {
            if (!o) return stop("No answer from server");   // tried again later
            return Promise.all([data.text ? E.encrypt(o, data.text) : "", voice ? E.encrypt(o, data.media.name) : ""]).then(function (r) {
              if ((data.text && !r[0]) || (voice && !r[1])) return stop(NO_KEY);
              list[1] = Object.assign({}, data);
              if (data.text) list[1].text = r[0];
              if (voice) list[1].media = Object.assign({}, data.media, { name: r[1] });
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
  function restoreForm(row, back) {
    var p = popup("Unlock " + day(row.from) + " - " + day(row.to), "Enter the password you used then, and your current one.");
    var old = field(p.box, "Old password"), now = field(p.box, "Current password");
    var msg = note(p.box);
    var go = button(p.box, "Unlock", true, function () {
      go.disabled = true;
      msg.textContent = "Please wait...";
      E.restore(row.id, old.value, now.value).then(function () { location.reload(); })
        .catch(function (e) { go.disabled = false; msg.textContent = words(e); });
    });
    button(p.box, "Back", false, function () { p.ov.remove(); back(); });
  }
  function restoreList() {
    E.hidden().then(function (list) {
      var p = popup("Restore older messages", "");
      var title = p.box.children[0], info = p.box.children[1];
      p.box.style.cssText += "max-width:356px;max-height:100%;display:flex;flex-direction:column;border-radius:24px;padding:22px 16px 16px;box-sizing:border-box;";
      title.style.cssText = "font-size:18px;font-weight:600;text-align:center;margin-bottom:6px;";
      info.style.cssText = "font-size:14px;text-align:center;opacity:.7;margin-bottom:12px;";
      var icon = el("div", "width:52px;height:52px;flex:none;margin:0 auto 14px;border-radius:50%;background:#def3de;color:#0a7a10;display:flex;align-items:center;justify-content:center;");
      icon.innerHTML = '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l3 2"/></svg>';
      p.box.insertBefore(icon, title);

      // newest first; two periods on the same dates get (1), (2)
      var total = {}, used = {};
      list.forEach(function (row) {
        row.label = day(row.from) === day(row.to) ? day(row.from) : day(row.from) + " - " + day(row.to);
        total[row.label] = (total[row.label] || 0) + 1;
      });
      list.forEach(function (row) {
        if (total[row.label] < 2) return;
        used[row.label] = (used[row.label] || 0) + 1;
        row.name = row.label + " (" + used[row.label] + ")";
      });
      list = list.slice().reverse();

      var date = null;
      if (list.length > 5) {
        var bar = el("div", "display:flex;gap:8px;margin-bottom:10px;");
        date = el("input", "flex:1;min-width:0;height:44px;font-size:16px;padding:0 12px;border:1px solid var(--bd,#ccc);border-radius:22px;background:none;color:inherit;");
        date.type = "date";
        var all = el("button", "height:44px;padding:0 18px;border:1px solid var(--bd,#ccc);border-radius:22px;background:none;color:inherit;cursor:pointer;", "All");
        all.type = "button";
        all.onclick = function () { date.value = ""; draw(); };
        date.onchange = draw;
        bar.appendChild(date);
        bar.appendChild(all);
        p.box.appendChild(bar);
      }
      var rows = el("div", "max-height:264px;overflow-y:auto;min-height:0;");
      p.box.appendChild(rows);

      function draw() {
        var show = list;
        if (date && date.value) {
          var start = new Date(date.value + "T00:00:00").getTime(), end = start + 86400000;
          show = list.filter(function (row) { return row.from < end && row.to >= start; });
        }
        info.textContent = !list.length ? "Nothing is hidden" : show.length + " locked period" + (show.length === 1 ? "" : "s");
        rows.textContent = "";
        if (list.length && !show.length) rows.appendChild(el("div", "font-size:14px;text-align:center;padding:20px 0;", "No locked messages on this date"));
        show.forEach(function (row, i) {
          var b = el("button", "width:100%;min-height:56px;flex:none;display:flex;align-items:center;gap:12px;text-align:left;margin-bottom:10px;padding:8px 14px;border:1px solid var(--bd,#ccc);border-radius:16px;background:none;color:inherit;cursor:pointer;");
          b.type = "button";
b.appendChild(el("span", "font-size:18px;", "\uD83D\uDD12"));
b.appendChild(el("span", "flex:1;font-size:14px;", row.name || row.label));
b.appendChild(el("span", "font-size:14px;font-weight:600;color:#0a9d12;", "Unlock"));
          b.onclick = function () { p.ov.style.display = "none"; restoreForm(row, function () { p.ov.style.display = "flex"; }); };
          rows.appendChild(b);
          if (b.animate && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
            b.animate([{ opacity: 0, transform: "translateY(12px)" }, { opacity: 1, transform: "none" }],
              { duration: 300, delay: Math.min(i, 5) * 70, fill: "backwards" });
          }
        });
      }
      draw();

      var close = button(p.box, "Close", false, function () { p.ov.remove(); });
      close.style.cssText += "flex:none;font-size:15px;font-weight:600;padding:11px;background:#fdecec;color:#c53030;border:1.5px solid #f2a0a0;";
      if (p.box.animate && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        p.box.animate([{ opacity: 0, transform: "translateY(30px) scale(.94)" }, { opacity: 1, transform: "none" }], { duration: 350, easing: "ease" });
      }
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
  // true = primary phone. The server refuses (403) every other device
  function isPrimary() {
    var secret = "";
    [window, window.parent, window.top].forEach(function (w) {
      try { if (!secret && w.MCDevice && w.MCDevice.secret) secret = String(w.MCDevice.secret() || ""); } catch (e) {}
    });
    if (!secret) return Promise.resolve(false);
    return fetch("/api/link/devices", {
      headers: { Authorization: "Bearer " + localStorage.getItem("mychat_token"), "x-device-secret": secret }
    }).then(function (r) { return r.status !== 403; }, function () { return true; });
  }
  window.MyChatLogoutWarn = function (done) {
    isPrimary().then(function (primary) { logoutPopup(done, primary); });
  };
  function logoutPopup(done, primary) {
    if (!primary) {
          var q = popup("Log out?", "You will need to log in again.");
      q.ov.style.background = "rgba(40,40,60,.35)";
      q.ov.onclick = function (e) { if (e.target === q.ov) q.ov.remove(); };
      q.box.style.cssText = "width:100%;max-width:280px;background:#fff;color:#222;border-radius:20px;padding:22px 18px 16px;text-align:center;";
      q.box.children[0].style.cssText = "font-size:18px;font-weight:600;";
      q.box.children[1].style.cssText = "font-size:13px;color:#777;margin:6px 0 18px;";
      var ic = el("div", "width:52px;height:52px;margin:0 auto 12px;border-radius:50%;background:#EEEDFE;color:#534AB7;display:flex;align-items:center;justify-content:center;");
      ic.innerHTML = '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>';
      q.box.insertBefore(ic, q.box.firstChild);
      var btns = el("div", "display:flex;gap:10px;");
      q.box.appendChild(btns);
      var no = button(btns, "Cancel", false, function () { q.ov.remove(); });
      var yes = button(btns, "Log out", false, function () { yes.disabled = true; E.forget().then(clearSaved).then(done, done); });
      var look = "flex:1;padding:11px;border:0;border-radius:22px;font-size:14px;font-weight:600;font-family:inherit;cursor:pointer;";
      no.style.cssText = look + "background:#f2f2f6;color:#222;";
      yes.style.cssText = look + "background:#FCEBEB;color:#A32D2D;";
      return;
    }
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
