/* Help previews - file 3: Groups, status and calls. Runs your REAL pages with dummy data.
   Storage and network are faked inside the preview, so the real account is not touched.
   Load this AFTER demos.js. */
(function () {
  var older = window.MCdemo;

  /* runs inside the preview, before the page's own scripts */
  function sandbox(seed) {
    function store(init) {
      var m = Object.assign({}, init);
      return { getItem: function (k) { return k in m ? m[k] : null; }, setItem: function (k, v) { m[k] = String(v); },
        removeItem: function (k) { delete m[k]; }, clear: function () { m = {}; }, key: function (i) { return Object.keys(m)[i] || null; },
        get length() { return Object.keys(m).length; } };
    }
    function set(o, k, v) { try { Object.defineProperty(o, k, { configurable: true, value: v }); } catch (e) {} }
    var tok = "x." + btoa('{"id":1}') + ".x";
    set(window, "localStorage", store({ mychat_token: tok, mychat_user: "Jeevan" }));
    set(window, "sessionStorage", store({}));
    var now = Date.now(), at = function (m) { return new Date(now - m * 60000).toISOString(); };
    var chats = ["Dj", "Jeevan", "Derangula Jeevan", "Jeevan D"].map(function (n, i) {
      return { id: i + 5, other_id: i + 2, other_name: n, pinned: 0, muted: 0, archived: 0, last_id: 90 + i, last_text: "Hi, how are you?", last_message: "Hi, how are you?", last_time: at(5 + i * 9), last_sender: i + 2, unread: 0 }; });
    var msgs = [[2, "Hi Jeevan"], [1, "Hello, how are you?"], [2, "Meeting at 5 pm"], [1, "Okay, I will come"]].map(function (m, i) {
      return { id: 11 + i, chat_id: 5, sender_id: m[0], text: m[1], seen: 1, delivered: 1, created_at: at(20 - i * 3), reactions: [] }; });
    var db = {
      "/api/chats": { ok: true, chats: chats },
      "/api/chats/5/messages": { me: 1, other_id: 2, name: "Dj", messages: msgs, starred: [], pins: [], blocked: false, has_older: false },
      "/api/chats/lock/status": { hasCode: false },
      "/api/chats/5/disappear": { secs: 0 },
      "/api/chats/5/starred": { messages: [msgs[2]] },
      "/api/chats/me": { username: "Jeevan", id: 1 },
      "/api/groups": { groups: [] }
    };
    var mem = ["Jeevan", "Dj", "Jeevan D"].map(function (n, i) { return { id: i + 1, user_id: i + 1, username: n, name: n, is_admin: i ? 0 : 1 }; });
    var grp = { id: 7, name: "Friends", member_count: 3, admin_id: 1, is_admin: true, me: 1, members: mem, member_total: 3, perms: {}, unread: 0, last_text: "Hi all", last_time: at(3) };
    db["/api/groups"] = { groups: [grp] };
    db["/api/groups/7"] = grp;
    db["/api/groups/7/invite"] = { code: "sample123" };
    db["/api/groups/7/messages"] = { me: 1, admin_id: 1, is_admin: true, name: "Friends", perms: {}, pins: [], starred: [], has_older: false,
      messages: [[2, "Dj", "Hi all"], [1, "Jeevan", "Meeting at 5 pm"]].map(function (m, i) {
        return { id: 31 + i, group_id: 7, sender_id: m[0], sender_name: m[1], username: m[1], text: m[2], created_at: at(9 - i * 3), reactions: [] }; }) };
    db["/api/chats/calls"] = { calls: [[2, "Dj", "Missed voice call", 12], [1, "Jeevan D", "Video call", 90]].map(function (c, i) {
      return { id: i + 1, chat_id: 5 + i, sender_id: c[0], other_name: c[1], text: c[2], created_at: at(c[3]) }; }) };
    db["/api/status/feed"] = { me: { id: 1, username: "Jeevan" }, mine: [], contacts: [{ user_id: 2, id: 2, username: "Dj",
      items: [{ id: 1, kind: "text", text: "Good morning", bg: "#2e9e26", created_at: at(10), expires_at: at(-600) }] }] };
    db["/api/broadcast"] = { lists: [] };
    var URLP = window.URLSearchParams;
    window.URLSearchParams = function (x) { return new URLP(x || seed); };
    var handlers = {}, nid = 50;
    window.fetch = function (u, o) {
      var p = String(u).split("?")[0].replace(/^https?:\/\/[^/]+/, "");
      if (o && o.method === "POST" && db[p] && typeof o.body === "string") { try { Object.assign(db[p], JSON.parse(o.body)); } catch (e) {} }
      return Promise.resolve(new Response(JSON.stringify(db[p] || { ok: true }), { headers: { "Content-Type": "application/json" } }));
    };
    window.XMLHttpRequest = function () { return { open: function () {}, send: function () {}, setRequestHeader: function () {}, upload: {} }; };
    set(navigator, "sendBeacon", function () { return true; });
    var sw = { register: function () { return Promise.resolve({}); }, addEventListener: function () {}, ready: new Promise(function () {}), getRegistration: function () { return Promise.resolve(); } };
    set(navigator, "serviceWorker", sw);
    set(window, "indexedDB", undefined);
    set(window, "caches", undefined);
    var off = {
      getJSON: function (u) { return window.fetch(u).then(function (r) { return r.json(); }).then(function (d) { return { ok: true, status: 200, data: d }; }); },
      msgKey: function () { return "k"; }, toMessage: function (m) { return m; } };
    window.MyChatOffline = new Proxy(off, { get: function (o, k) { return o[k] || function () { return Promise.resolve(/list|Page/.test(k) ? [] : null); }; } });
    var perm = { permission: "default", requestPermission: function () { perm.permission = "granted"; return Promise.resolve("granted"); } };
    set(window, "Notification", perm);
    set(history, "pushState", function () {});
    window.io = function () {
      var so = { connected: true, on: function (n, f) { (handlers[n] = handlers[n] || []).push(f); return so; }, off: function () {},
        emit: function (n, d, ack) {
          var send = function (ev, v) { (handlers[ev] || []).forEach(function (f) { f(v); }); };
          if (n === "send_message") {
            var m = { id: ++nid, chat_id: 5, sender_id: 1, text: d.text || "", reply_to: d.replyTo || d.reply_to || null, created_at: new Date().toISOString(), delivered: 1, reactions: [] };
            var r = msgs.filter(function (x) { return x.id === m.reply_to; })[0];
            if (r) { m.reply_text = r.text; m.reply_sender = r.sender_id; }
            setTimeout(function () { send("new_message", m); }, 100);
          }
          if (typeof ack === "function") setTimeout(function () { ack({ ok: true }); }, 50);
          return so;
        } };
      return so;
    };
  }

  function load(file) {
    var get = function (f) { return fetch(f).then(function (r) { return r.ok ? r.text() : ""; }); };
    var skip = /^\/?(socket\.io|hint|panic|invite|backup|offline|swipe|ripple|badge)|^https?:/;
    return get(file).then(function (t) {
      var d = new DOMParser().parseFromString(t, "text/html");
      var list = [].slice.call(d.querySelectorAll("script[src]")).filter(function (s) {
        if (skip.test(s.getAttribute("src"))) { s.remove(); return false; }
        return true;
      });
      return Promise.all(list.map(function (s) { return get(s.getAttribute("src")); })).then(function (code) {
        list.forEach(function (s, i) { var src = s.getAttribute("src"); if (/miniplayer/.test(src)) code[i] = code[i].replace("window.self !== window.top", "false"); s.removeAttribute("src"); s.textContent = code[i].replace(/<\/script/gi, "<\\/script"); });
        var b = d.createElement("script"); b.textContent = "(" + sandbox + ")(" + JSON.stringify(file.indexOf("group") === 0 ? "id=7&name=Friends" : "id=5&name=Dj") + ")";
        d.head.insertBefore(b, d.head.firstChild);
        d.documentElement.setAttribute("data-theme", "light");
        return "<!DOCTYPE html>" + d.documentElement.outerHTML.replace(/(window\.)?location\.origin/g, "'https://mychat.example'");
      });
    });
  }

  /* steps: [kind, target, short text]  kinds: tap, switch, type, card */
  /* h: press and hold, t: tap, w: type, c: card. "#id" = button, other text = what is on screen */
  function sel(icon, label, msg) { return [["h", msg || "Meeting at 5 pm", "Press and hold the message"], ["t", icon, "Tap " + label, label]]; }
  function menu(item, more) { return [["t", "#infoBtn", "Tap ⋮ on top"]].concat(more ? [["t", "More", "Tap More"]] : [], [["t", item, "Tap " + item]]); }
  function row(icon, label) { return [["h", "Dj", "Press and hold the chat"], ["t", icon, "Tap the " + label + " icon"]]; }
  function card(t, x) { return [["c", t, x]]; }
  function plus(item, label) { return [["t", "#plusBtn", "Tap + at the bottom"], ["t", "#" + item, "Tap " + label]]; }

  function info() { return [["t", "#infoBtn", "Tap ⋮ on top"], ["t", "Group info", "Tap Group info"]]; }
  /* name: [first page, steps] */
  var PAGES = {
    "New group": ["home", [["t", "#newGroupBtn", "Tap + New group"], ["o", "newgroup.html"], ["w", "#gn", "Friends", "Type the group name"]].concat(card("New group", "Select people, then tap <b>Create group</b>."))],
    "Group members and admins": ["group", info().concat([["p", "Members", "Scroll to Members"], ["t", "Dj", "Tap a member"]], card("Members", "Admins can make a member admin or remove them."))],
    "Invite link and QR": ["group", info().concat([["t", "Invite link and QR", "Tap Invite link and QR"]], card("Invite", "Share this link or QR. Admin can reset it."))],
    "Group permissions": ["group", info().concat([["t", "Group permissions", "Tap Group permissions"]], card("Permissions", "Turn each permission on or off."))],
    "Message info": ["group", [["h", "Meeting at 5 pm", "Press and hold your message"], ["t", "#selMore", "Tap ⋮ on top"], ["t", "Message info", "Tap Message info"]].concat(card("Message info", "See who got and who read it."))],
    "Reactions": ["group", [["h", "Hi all", "Press and hold a message"], ["t", "#reactbar button:nth-child(1)", "Tap 👍 to react"], ["p", ".reacts", "Your 👍 is on the message"], ["c", "Remove it", "Now see how to remove your reaction."], ["h", "Hi all", "Press and hold the same message"], ["t", "#reactbar button.mine", "Tap the same 👍 again"], ["p", "Hi all", "The reaction is removed"]].concat(card("Reactions", "Tap an emoji to react. Tap the same one again to remove it."))],
    "Leave or delete group": ["group", info().concat([["t", "Leave group", "Tap Leave group"], ["p", "Leave", "Tap Leave to confirm"]], card("Leave or delete", "You stop getting messages. Only the owner can delete the group."))],
    "Broadcast lists": ["home", [["t", "#moreBtn", "Tap ⋮ on top"], ["p", "#broadcastItem", "Tap Broadcast lists"], ["o", "broadcast.html"], ["t", "#main", "Tap New list"]].concat(card("Broadcast", "Pick people and create. Each gets your message privately."))],
    "Status": ["home", [["p", "#gbStatus", "Tap Status at the bottom"], ["o", "status.html"]].concat(card("Status", "Add your status here. Tap another person to view theirs."))],
    "Status privacy and views": ["home", [["p", "#gbStatus", "Tap Status at the bottom"], ["o", "status.html"], ["o", "status-privacy.html"]].concat(card("Privacy", "Choose who can see your status."))],
    "Voice and video calls": ["chat", [["t", "#callBtn", "Tap the call icon"]].concat(card("Calls", "Choose voice or video."))],
    "Call history": ["home", [["p", "#callsBtn", "Tap the call icon on top"], ["o", "calls.html"]].concat(card("Call history", "Your past and missed calls are listed here."))]
  };

  function demo(box, name, back) {
    var run = 0, paused = false, speed = 1, D, root;
    var w = Math.min(320, (box.clientWidth || 360) - 40), k = w / 360;
    box.innerHTML = '<style>.st{background:#fff;text-align:center;padding-bottom:28px}.st-top{display:flex;gap:12px;align-items:center;padding:14px 16px;border-bottom:1px solid #e6e9e6;font-weight:600;font-size:17px;text-align:left}' +
      '.st button{border:0;border-radius:20px;padding:9px 18px;background:#eaf6ec;color:#146317;font-weight:600}.st-cap{min-height:42px;margin:12px 16px;font-weight:600;font-size:14px;line-height:1.5}' +
      '.st-ph{position:relative;margin:0 auto;overflow:hidden;border:1px solid #d5dbd5;border-radius:22px}.st-ph iframe{border:0;width:360px;height:640px;transform-origin:0 0;pointer-events:none;display:block}' +
      '.st-hand{position:absolute;display:none;font-size:30px;line-height:1;transition:left .5s,top .5s;left:60%;top:80%}' +
      '.st-ov{position:absolute;inset:0;display:none;align-items:center;justify-content:center;background:rgba(20,30,22,.6)}' +
      '.st-card{width:76%;background:#fff;border-radius:16px;padding:18px 18px 16px;text-align:left;font-size:14px;line-height:1.6;color:#1c2a21;box-sizing:border-box}.st-card h4{margin:0 0 6px;font-size:15px}.st-card p{margin:0}' +
      '.st-line{width:80%;height:5px;margin:14px auto 0;border-radius:3px;background:#e8f2e8;overflow:hidden}.st-line i{display:block;height:100%;width:0;border-radius:3px;background:linear-gradient(90deg,#b7ef8a,#2e9e26,#0f7b6c)}' +
      '.st-ctl{display:flex;gap:8px;justify-content:center;margin-top:12px}.st-spd{display:flex;gap:8px;justify-content:center;align-items:center;margin-top:12px}.st-spd input{accent-color:#2e9e26}</style>' +
      '<div class="st"><div class="st-top"><button type="button" class="b0">←</button>' + name + '</div><div class="st-cap" aria-live="polite"></div>' +
      '<div class="st-ph" style="width:' + w + 'px;height:' + 640 * k + 'px"><iframe title="Preview" style="transform:scale(' + k + ')"></iframe><div class="st-hand">👆</div>' +
      '<div class="st-ov"><div class="st-card"><h4></h4><p></p><div class="st-line"><i></i></div></div></div></div>' +
      '<div class="st-ctl"><button type="button" class="b1">⏸ Pause</button><button type="button" class="b2">↻ Replay</button></div>' +
      '<div class="st-spd">Slow<input type="range" min="0.5" max="2" step="0.25" value="1">Fast</div></div>';
    var q = function (s) { return box.querySelector(s); };
    root = q(".st");
    var fr = q("iframe"), cap = q(".st-cap"), hand = q(".st-hand"), ov = q(".st-ov");

    function wait(ms, id, tick) {
      return new Promise(function (ok, no) {
        var t = 0;
        (function f() {
          if (id !== run || !root.isConnected) return no();
          if (!paused) t += 60 * speed;
          if (tick) tick(Math.min(t / ms, 1));
          if (t >= ms) ok(); else setTimeout(f, 60);
        })();
      });
    }
      async function open(file, id) {
      var html = await load(file);
      if (id !== run) throw 0;
      [].slice.call(root.querySelectorAll("iframe")).forEach(function (f) { if (f !== fr) f.remove(); });
      var n = fr.cloneNode(false); n.removeAttribute("srcdoc");
      n.style.cssText += ";position:absolute;left:0;top:0;opacity:0;transition:opacity .5s";
      await new Promise(function (ok) { n.onload = ok; n.srcdoc = html; fr.parentNode.insertBefore(n, hand); });
      if (id !== run) { n.remove(); throw 0; }
      D = n.contentDocument;
      D.head.insertAdjacentHTML("beforeend", "<style>#busyBanner{display:none!important}*{scroll-behavior:auto!important}</style>");
      await wait(500, id);
      n.style.opacity = "1";
      await wait(600, id);
      fr.remove(); fr = n; n.style.position = ""; n.style.transition = "";
    }
    /* the smallest visible element with this exact text */
    function find(text) {
      var a = [].filter.call(D.querySelectorAll("body *"), function (e) {
        return e.textContent.trim() === text && e.getBoundingClientRect().width > 0; });
      if (!a.length) throw new Error("Not found: " + text);
      return a[a.length - 1];
    }
      async function point(el, id) {
      var r = el.getBoundingClientRect();
      if (r.top < 90 || r.bottom > 540) {
        var sc = D.scrollingElement;
        for (var p = el.parentElement; p && p !== D.body; p = p.parentElement)
          if (/auto|scroll/.test(fr.contentWindow.getComputedStyle(p).overflowY) && p.scrollHeight > p.clientHeight + 5) { sc = p; break; }
        var from = sc.scrollTop, to = Math.max(0, Math.min(sc.scrollHeight - sc.clientHeight, from + r.top + r.height / 2 - 320));
        await wait(1400, id, function (v) { sc.scrollTop = from + (to - from) * v * v * (3 - 2 * v); });
        r = el.getBoundingClientRect();
      }
      hand.style.display = "block";
      hand.style.left = (r.left + Math.min(r.width / 2, 110)) * k + "px";
      hand.style.top = (r.top + r.height / 2) * k + "px";
      await wait(900, id);
      var old = el.style.outline;
      el.style.outline = "3px solid #ff9f43";
      await wait(600, id);
      el.style.outline = old;
    }
    async function tap(el, id) { await point(el, id); el.click(); await wait(900, id); }
    function switchOf(text) {
      for (var e = find(text); e && e !== D.body; e = e.parentElement) {
        var s = e.querySelector('[role="switch"],input[type="checkbox"],.sw,.switch');
        if (s) return s;
      }
      return find(text);
    }
    async function card(title, text, id) {
      q(".st-card h4").textContent = title; q(".st-card p").innerHTML = text;
      ov.style.display = "flex";
      await wait(Math.max(5000, text.length * 80), id, function (v) { q(".st-line i").style.width = v * 100 + "%"; });
      ov.style.display = "none";
    }

    function norm(e) { return e.textContent.replace(/\s+/g, " ").trim(); }
    function shown(e) { var r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && fr.contentWindow.getComputedStyle(e).visibility !== "hidden"; }
    /* a button by id, or the smallest visible element showing this text */
    function seek(t) {
      if (/^[#.]/.test(t)) { var x = D.querySelector(t); return x && shown(x) ? x : null; }
      var all = [].filter.call(D.querySelectorAll("body *"), shown);
      var a = all.filter(function (e) { return norm(e) === t; });
      if (!a.length) a = all.filter(function (e) { var n = norm(e); return n.indexOf(t) >= 0 && n.length <= t.length + 4; });
      return a[a.length - 1] || null;
    }
    async function need(t, label, id) {
      var e = seek(t);
      if (!e && t.indexOf("#sel") === 0 && seek("#selMore")) {
        await tap(seek("#selMore"), id);
        e = seek(label);
      }
      if (!e) throw new Error("Not found: " + t);
      return e;
    }

    async function play() {
      var id = ++run, p = PAGES[name];
      paused = false; q(".b1").textContent = "⏸ Pause";
      ov.style.display = "none"; hand.style.display = "none"; cap.textContent = "Loading...";
      try {
        await open("index.html", id);
        if (p[0] === "group") {
          cap.textContent = "Open a group"; if (seek("Friends")) await point(seek("Friends"), id);
          await open("group.html", id);
        }
        if (p[0] === "chat") {
          cap.textContent = "Open a chat"; await point(seek("Dj"), id);
          await open("chat.html", id);
        }
        for (var i = 0; i < p[1].length; i++) {
          var s = p[1][i], e;
          if (s[0] === "o") { await open(s[1], id); continue; }
          if (s[0] === "c") { await card(s[1], s[2], id); continue; }
          cap.textContent = s[0] === "w" ? s[3] : s[2];
          e = await need(s[1], s[3], id);
          if (s[0] === "t") await tap(e, id);
          else if (s[0] === "p") await point(e, id);
          else if (s[0] === "h") {
            await point(e, id);
            e.dispatchEvent(new fr.contentWindow.MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
            await wait(1000, id);
          } else {
            await point(e, id);
            for (var c = 1; c <= s[2].length; c++) {
              e.value = s[2].slice(0, c);
              e.dispatchEvent(new fr.contentWindow.Event("input", { bubbles: true }));
              await wait(100, id);
            }
            await wait(900, id);
          }
        }
        cap.textContent = "Done 👍 Tap Replay to watch again.";
      } catch (e) {
        if (e && id === run) { cap.textContent = "Could not show this preview. Tap Replay."; console.log("preview:", e.message); }
      }
    }
    q(".b0").onclick = function () { run++; back(); };
    q(".b1").onclick = function () { paused = !paused; this.textContent = paused ? "▶ Play" : "⏸ Pause"; };
    q(".b2").onclick = play;
    q("input").oninput = function () { speed = +this.value; };
    play();
  }

  window.MCdemo = function (box, name, use, problem, back) {
    if (PAGES[name]) return demo(box, name, back);
    return older.apply(this, arguments);
  };
})();
