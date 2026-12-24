/* Help previews - file 4: Remaining features. Runs your REAL pages with dummy data.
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
    var day = new Date().toISOString().slice(0, 10);
    db["/api/tasks/mine"] = { ok: true, done: 0, total: 2, tasks: [{ id: 1, title: "Buy groceries", due_date: day, priority: "m", status: "pending", assigned_to: 1, list_id: 1, list_name: "Personal", is_default: true, repeat_type: "once", reminders: [], steps: [] }, { id: 2, title: "Submit report", due_date: day, priority: "h", status: "pending", assigned_to: 1, list_id: 1, list_name: "Personal", is_default: true, repeat_type: "once", reminders: [], steps: [] }] };
    db["/api/jobs"] = { ok: true, jobs: [{ id: 1, title: "Software Trainee (sample)", company: "Sample Company", location: "Hyderabad", kind: "private", apply_url: "https://mychat.example", created_at: at(60) }] };
    db["/api/jobs/channels"] = { ok: true, channels: [{ id: 1, name: "Sample IT Jobs", slug: "sample", followed: true, new_count: 1 }, { id: 2, name: "Sample Govt Jobs", slug: "govt", followed: false, new_count: 0 }] };
    db["/api/youtube/feed"] = { ok: true, items: [] };
    var shared = { "/share-meta": { text: "Photo from my trip (sample)", files: [] } };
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
    set(window, "caches", { delete: function () { return Promise.resolve(true); }, open: function () { return Promise.resolve({ match: function (k) { return Promise.resolve(shared[k] ? new Response(JSON.stringify(shared[k])) : undefined); } }); } });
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
        var b = d.createElement("script"); b.textContent = "(" + sandbox + ")(" + JSON.stringify(file.indexOf("group") === 0 ? "id=7&name=Friends" : file === "safetrip.html" ? "chat=5" : "id=5&name=Dj") + ")";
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
    "Chat panel": ["home", [["o", "entertainment.html"], ["c", "Chat panel", "Play a video, then tap the chat button to chat while it plays."]]],
    "Safe Trip": ["home", [["o", "safetrip.html"], ["c", "Safe Trip", "Follow the steps on this screen. Allow location when asked."]]],
    "My profile": ["home", [["o", "settings.html"], ["p", "View my profile", "Tap View my profile"], ["o", "myprofile.html"], ["c", "My profile", "Change your name, about, photo and more."]]],
    "Tasks": ["home", [["o", "tasks.html"], ["c", "Tasks", "Add a task, then set a reminder or progress. These tasks are samples."]]],
    "Jobs": ["home", [["o", "jobs.html"], ["c", "Jobs", "Follow, like or save jobs, and mark applied. This job is a sample."]]],
    "Entertainment": ["home", [["o", "entertainment.html"], ["p", "#qBtn", "Search for a video"], ["p", "Songs", "Or pick a topic"], ["c", "Entertainment", "Videos need internet, so they are not loaded in this preview."]]],
    "Contacts": ["home", [["o", "settings.html"], ["p", "Contacts", "Tap Contacts"], ["o", "contacts.html"], ["c", "Contacts", "Find friends who already use MyChat."]]],
    "Invite friends": ["home", [["o", "settings.html"], ["t", "Invite friends", "Tap Invite friends"], ["c", "Invite", "Invite by SMS, WhatsApp, link or QR."]]],
    "Share into MyChat": ["home", [["c", "Share", "In your gallery, tap Share and choose MyChat. That phone screen is not shown here."], ["o", "share.html"], ["c", "Pick a chat", "Choose who gets it, then send."]]],
    "App update": ["home", [["o", "settings.html"], ["c", "App update", "In the Android app, tap <b>Update</b> in Settings when it appears."]]]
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
      await new Promise(function (ok) { fr.onload = ok; fr.srcdoc = html; });
      D = fr.contentDocument;
      D.head.insertAdjacentHTML("beforeend", "<style>#busyBanner{display:none!important}</style>");
      await wait(900, id);
    }
    /* the smallest visible element with this exact text */
    function find(text) {
      var a = [].filter.call(D.querySelectorAll("body *"), function (e) {
        return e.textContent.trim() === text && e.getBoundingClientRect().width > 0; });
      if (!a.length) throw new Error("Not found: " + text);
      return a[a.length - 1];
    }
    async function point(el, id) {
      el.scrollIntoView({ block: "center" });
      await wait(200, id);
      var r = el.getBoundingClientRect();
      hand.style.display = "block";
      hand.style.left = (r.left + Math.min(r.width / 2, 110)) * k + "px";
      hand.style.top = (r.top + r.height / 2) * k + "px";
      await wait(900, id);
      var old = el.style.outline;
      el.style.outline = "3px solid #ff9f43";
      await wait(600, id);
      el.style.outline = old;
      hand.style.display = "none";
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
      if (t.charAt(0) === "#") { var x = D.querySelector(t); return x && shown(x) ? x : null; }
      var all = [].filter.call(D.querySelectorAll("body *"), shown);
      var a = all.filter(function (e) { return norm(e) === t; });
      if (!a.length) a = all.filter(function (e) { var n = norm(e); return n.indexOf(t) >= 0 && n.length <= t.length + 4; });
      return a[a.length - 1] || null;
    }
    async function need(t, label, id) {
      var e = seek(t);
      for (var n = 0; !e && n < 25; n++) { await wait(300, id); e = seek(t); }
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
