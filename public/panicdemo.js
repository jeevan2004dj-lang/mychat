/* Help preview: Panic button, on your REAL pages with dummy data. Nothing really opens or locks. */
(function () {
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
    var URLP = window.URLSearchParams;
    window.URLSearchParams = function (x) { return new URLP(x || "id=5&name=Dj"); };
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
    set(navigator, "clipboard", { writeText: function () { return Promise.resolve(); }, write: function () { return Promise.resolve(); } });
    set(window, "indexedDB", undefined);
    set(window, "caches", undefined);
    var off = {
      getJSON: function (u) { return window.fetch(u).then(function (r) { return r.json(); }).then(function (d) { return { ok: true, status: 200, data: d }; }); },
      msgKey: function () { return "k"; }, toMessage: function (m) { return m; } };
    window.MyChatOffline = new Proxy(off, { get: function (o, k) { return o[k] || function () { return Promise.resolve(/list|Page/.test(k) ? [] : null); }; } });
    var perm = { permission: "default", requestPermission: function () { perm.permission = "granted"; return Promise.resolve("granted"); } };
    set(window, "Notification", perm);
    var MR = function () { this.mimeType = "audio/webm"; };
    MR.isTypeSupported = function () { return true; };
    MR.prototype.start = function () {};
    MR.prototype.stop = function () { this.ondataavailable({ data: new Blob(["sample"]) }); this.onstop(); };
    set(window, "MediaRecorder", MR);
    set(navigator, "mediaDevices", { getUserMedia: function () { return Promise.resolve({ getTracks: function () { return []; } }); } });
    var pos = { coords: { latitude: 17.385, longitude: 78.4867, accuracy: 10 } };
    set(navigator, "geolocation", { getCurrentPosition: function (ok) { setTimeout(function () { ok(pos); }, 100); }, watchPosition: function () { return 1; }, clearWatch: function () {} });
    set(history, "pushState", function () {});
    window.__demoMsg = function (extra) {
      var m = Object.assign({ id: ++nid, chat_id: 5, sender_id: 1, text: "", created_at: new Date().toISOString(), delivered: 1, reactions: [] }, extra);
      (handlers.new_message || []).forEach(function (f) { f(m); });
    };
    window.io = function () {
      var so = { connected: true, on: function (n, f) { (handlers[n] = handlers[n] || []).push(f); return so; }, off: function () {},
        emit: function (n, d, ack) {
          var send = function (ev, v) { (handlers[ev] || []).forEach(function (f) { f(v); }); };
          if (n === "send_message") {
            var m = { id: ++nid, chat_id: 5, sender_id: 1, text: d.text || "", reply_to: d.replyTo || d.reply_to || null, created_at: new Date().toISOString(), delivered: 1, reactions: [] };
            if (d.location) { m.lat = d.location.lat; m.lng = d.location.lng; m.loc_label = d.location.label || ""; }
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
        var b = d.createElement("script"); b.textContent = "(" + sandbox + ")()";
        d.head.insertBefore(b, d.head.firstChild);
        d.documentElement.setAttribute("data-theme", "light");
        return "<!DOCTYPE html>" + d.documentElement.outerHTML;
      });
    });
  }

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

    /* look-alike permission popup */
    async function ask(title, text, id) {
      var p = D.createElement("div");
      p.style.cssText = "position:fixed;inset:0;z-index:99999;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;font-family:sans-serif";
      p.innerHTML = '<div style="background:#fff;color:#111;border-radius:16px;padding:20px;width:78%;text-align:center"><b></b><p style="font-size:13px;color:#666">Example popup. Yours may look different.</p><button type="button" style="border:0;border-radius:20px;padding:11px 32px;background:#1a73e8;color:#fff;font-size:15px">Allow</button></div>';
      p.querySelector("b").textContent = title;
      D.body.appendChild(p);
      cap.textContent = text;
      await wait(1200, id);
      await tap(p.querySelector("button"), id);
      p.remove();
      await wait(700, id);
    }

    function norm(e) { return e.textContent.replace(/\s+/g, " ").trim(); }
    function shown(e) { var r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && fr.contentWindow.getComputedStyle(e).visibility !== "hidden"; }
    /* a button by id, or the smallest visible element showing this text */
    function seek(t) {
      if (/^[#.\[]/.test(t)) { var x = D.querySelector(t); return x && shown(x) ? x : null; }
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

    function hide() { hand.style.display = "none"; }
    function first(sel) { var e = D.querySelector(sel); if (!e) throw new Error("Not found: " + sel); return e; }
    async function step(text, el, id, click) { cap.textContent = text; if (click) await tap(el, id); else await point(el, id); }
    async function pick(text, n, value, id) {
      await step(text, D.querySelectorAll("select.field")[n], id);
      var x = D.querySelectorAll("select.field")[n]; x.value = value; x.dispatchEvent(new fr.contentWindow.Event("change")); await wait(900, id);
    }
    async function type(n, value, id) {
      var x = D.querySelectorAll('input[type="url"]')[n];
      await step("Step 2: add what should open", x, id);
      for (var c = 1; c <= value.length; c++) { x.value = value.slice(0, c); x.dispatchEvent(new fr.contentWindow.Event("input", { bubbles: true })); await wait(60, id); }
      await wait(600, id);
    }
    /* shows the drag only: the real panic code is not loaded, so nothing opens or locks */
    async function drag(el, dx, dy, id) {
      var r = el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
      hand.style.display = "block"; hand.style.left = x * k + "px"; hand.style.top = y * k + "px";
      await wait(900, id);
      el.style.transition = "transform .6s"; el.style.transform = "translate(" + dx + "px," + dy + "px)";
      hand.style.left = (x + dx) * k + "px"; hand.style.top = (y + dy) * k + "px";
      await wait(1100, id); hide(); el.style.transform = "";
    }
    async function result(icon, text, note, id) {
      var p = D.createElement("div");
      p.style.cssText = "position:fixed;inset:0;z-index:99999;background:#fff;color:#111;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;font:600 18px sans-serif;text-align:center";
      p.innerHTML = '<span style="font-size:52px">' + icon + '</span>' + text;
      D.body.appendChild(p); cap.textContent = note; await wait(2600, id); p.remove();
    }

    async function play() {
      var id = ++run;
      paused = false; q(".b1").textContent = "⏸ Pause";
      ov.style.display = "none"; hide(); cap.textContent = "Loading...";
      try {
        await open("index.html", id);
        await step("Tap the 3 dots", first("#moreBtn"), id, true);
        await step("Tap Settings", first("#settingsItem"), id);
        await open("settings.html", id);
        await step("Tap Panic button", seek("Panic button"), id, true);
        await step("Turn it on", first(".pvg .sw"), id, true);
        await pick("Step 1: choose what drag up does", 0, "url", id);
        await pick("And what drag left does", 1, "lock", id);
        await card("Step 1", "Here <b>up</b> opens a website or app, and <b>left</b> locks MyChat.<br>Locking needs App lock set up first.", id);
        await type(0, "https://google.com", id);
        await type(1, "https://youtube.com", id);
        await card("Step 2", "Add up to 5 websites, apps or app links.", id);
        await step("Step 3: choose Dynamic", seek("Dynamic"), id, true);
        await card("Static or Dynamic", "<b>Static</b>: the same one opens every time.<br><b>Dynamic</b>: 1, 2, then 1 again.", id);
        await step("Step 4: you can try it first", seek("Try it") || seek("Tap to open"), id, true);
        await open("chat.html", id);
        cap.textContent = "In a chat, drag Send up"; await drag(first("#send"), 0, -70, id);
        await result("🌐", "google.com opened", "Your chat is off the screen", id);
        cap.textContent = "Next time, drag up again"; await drag(first("#send"), 0, -70, id);
        await result("▶️", "youtube.com opened", "Dynamic: now the second one opens", id);
        await open("index.html", id);
        cap.textContent = "On the home page, drag Search left"; await drag(first("#fabBtn"), -80, 0, id);
        await result("🔒", "MyChat is locked", "A normal tap still works as usual", id);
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

  window.MCpanicDemo = function (box, back) { demo(box, "Panic button", back); };
})();
