/* Help previews - file 2: Chats and messages. Runs your REAL index.html and chat.html with dummy data.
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
    if (window.parent.__mcHidden) {
      db["/api/chats/lock/open"] = { ok: true, chats: chats.slice(0, 1), groups: [] };
      db["/api/chats"] = { ok: true, chats: chats.slice(1) };
      window.sessionStorage.setItem("mychat_lockcode", "1234");
    }
    var URLP = window.URLSearchParams;
    window.URLSearchParams = function (x) { return new URLP(x || "id=5&name=Dj"); };
    var handlers = {}, nid = 50;
    window.fetch = function (u, o) {
        var p = String(u).split("?")[0].replace(/^https?:\/\/[^/]+/, "");
            if (/\/chats\/5\/lock$/.test(p)) return new Promise(function () {});
             if (/\/an\/open$/.test(p)) return Promise.resolve(new Response('{"pass":"x"}'));
      if (/\/analytics$/.test(p)) {
        var days = [12, 30, 18, 42, 25, 51, 36].map(function (n, i) { return { d: new Date(Date.now() - (6 - i) * 86400000).toISOString().slice(0, 10), n: n }; });
        return Promise.resolve(new Response(JSON.stringify({ sent: 120, received: 94, media: { img: { me: 14, them: 9 }, vid: { me: 3, them: 2 } }, reactions: { given: 22, received: 17 },
          voice: { me: 8, them: 5 }, calls: { video: { me: 4, them: 3, missed: 1 }, audio: { me: 6, them: 5, missed: 2 } },
          hours: [1, 0, 0, 0, 0, 0, 2, 5, 9, 12, 8, 7, 10, 9, 6, 8, 11, 15, 22, 28, 25, 19, 11, 6], daily: days, reply: { me: 4, them: 9 },
          who: { start: { me: 13, them: 8 }, end: { me: 9, them: 12 } }, busiest: { date: days[5].d, count: 51 }, night: 3, avglen: { me: 28, them: 34 } })));
      }
      if (/\/scheduled$/.test(p)) {
        db[p] = db[p] || { items: [], max: 5 };
        if (o && o.method === "POST") { var sc = JSON.parse(o.body); db[p].items.push({ id: 1, text: sc.text, send_at: sc.sendAt, repeat_type: sc.repeatType }); }
        return Promise.resolve(new Response(JSON.stringify(db[p]), { headers: { "Content-Type": "application/json" } }));
      }
      if (o && o.method === "POST" && /\/pins$/.test(p)) {
        var pin = JSON.parse(o.body);
        db[p] = { ok: true, pins: pin.pinned ? [{ message_id: pin.messageId }] : [] };
        return Promise.resolve(new Response(JSON.stringify({ ok: true }), { headers: { "Content-Type": "application/json" } }));
      }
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
          if (n === "once_open") { setTimeout(function () { ack({ url: window.__oncePhoto, kind: "image" }); }, 50); return so; }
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

  /* steps: [kind, target, short text]  kinds: tap, switch, type, card */
  /* h: press and hold, t: tap, w: type, c: card. "#id" = button, other text = what is on screen */
  function sel(icon, label, msg) { return [["h", msg || "Meeting at 5 pm", "Press and hold the message"], ["t", icon, "Tap " + label, label]]; }
  function menu(item, more) { return [["t", "#infoBtn", "Tap ⋮ on top"]].concat(more ? [["t", "More", "Tap More"]] : [], [["t", item, "Tap " + item]]); }
  function row(icon, label) { return [["h", "Dj", "Press and hold the chat"], ["t", icon, "Tap the " + label + " icon"]]; }
  function card(t, x) { return [["c", t, x]]; }
  function plus(item, label) { return [["t", "#plusBtn", "Tap + at the bottom"], ["t", "#" + item, "Tap " + label]]; }

  /* name: [page, steps] */
  var PAGES = {
    "Search chats": ["index", [["w", "#searchInp", "Der", "Type a name"]].concat(card("Search", "Only matching chats are shown. Tap one to open it."))],
    "New chat by number": ["index", [["w", "#searchInp", "9000000000", "Type the mobile number"]].concat(card("New chat", "Tap the result to start the chat. This is a sample number."))],
    "Pin chat": ["index", row("#selPin", "pin").concat(card("Pinned", "The chat stays on top. You can pin only 3."))],
    "Mute chat": ["index", row("#selMute", "bell").concat(card("Muted", "No alerts from this chat. Do the same to unmute."))],
    "Archive chat": ["index", row("#selArch", "archive").concat(card("Archived", "Not deleted. Open <b>Archived</b> to see it."))],
    "Delete chat": ["index", row("#selDel", "delete").concat(card("Delete", "Confirm, and the chat is removed only from your list."))],
    "Reply": ["chat", sel("#selReply", "Reply").concat([["w", "#inp", "Sure", "Type your reply"], ["t", "#send", "Tap send"]], card("Reply", "Your answer is sent with that message on it."))],
    "Edit message": ["chat", sel("#selEdit", "Edit", "Okay, I will come").concat([["w", "#inp", "Okay, I will come at 6", "Change the text"], ["t", "#send", "Tap send"]], card("Edit", "The message changes and shows <b>edited</b>."))],
    "Copy message": ["chat", sel("#selCopy", "Copy").concat(card("Copied", "Now paste it anywhere."))],
    "Forward": ["chat", sel("#selFwd", "Forward").concat([["t", "Jeevan D", "Pick a person"], ["t", "#fwdSend", "Tap send"]], card("Forwarded", "The message is sent to Jeevan D."))],
    "Star message": ["chat", sel("#selStar", "Star").concat(card("Starred", "See all of them in ⋮ → Starred messages."))],
    "Pin message": ["chat", sel("#selPin", "Pin").concat([["p", "#pinbar", "It shows at the top"]], card("Pin", "The pinned message stays at the top of the chat."))],
    "Delete message": ["chat", sel("#selDel", "Delete", "Okay, I will come").concat(card("Delete", "<b>For me</b> hides it for you.<br><b>For everyone</b> removes it for both."))],
    "Select messages": ["chat", [["h", "Meeting at 5 pm", "Press and hold a message"], ["t", "Hi Jeevan", "Tap more messages"], ["c", "Select", "Use the top icons on all selected messages."], ["c", "Select all", "Now see how to select every message at once."], ["t", "#selClose", "First, clear the selection"], ["h", "Meeting at 5 pm", "Press and hold any message"], ["t", "#selMore", "Tap ⋮ on top"], ["t", "Select all", "Tap Select all"], ["p", "#selbar", "All messages are selected"], ["c", "All selected", "Now use the top icons on all of them."]]],
    "Search in chat": ["chat", [["t", "#srchBtn", "Tap the search icon"]].concat([["w", "#sInp", "meet", "Type the word"]], card("Search", "Use the arrows to move between matches."))],
    "Clear chat": ["chat", menu("Clear chat", 1).concat(card("Clear chat", "Removes the messages only for you. This cannot be undone."))],
    "Photos, videos and files": ["chat", [["t", "#plusBtn", "Tap + at the bottom"]].concat(card("Send files", "Choose Photo, Camera, Audio or File, then send."))],
    "Voice message": ["chat", [["t", "#micBtn", "Tap the mic"], ["a", "Allow MyChat to use your microphone?", "Tap Allow (first time only)"], ["t", "#micBtn", "Tap the mic and speak"], ["p", "#recBar", "Recording..."], ["t", "#recSend", "Tap ✓ to finish"], ["t", "[aria-label=\"Send voice\"]", "Listen, then tap this to send"]].concat([["m", { media_url: "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=", media_type: "audio", media_name: "voice-sample.wav" }]], card("Voice", "Your voice message is sent."))],
    "Emojis": ["chat", [["t", "#emojiBtn", "Tap the emoji button"]].concat(card("Emojis", "Tap any emoji, then send."))],
    "Location": ["chat", plus("pmLoc", "Location").concat([["t", "#ll-o1", "Choose Current location"], ["p", "#ll-go", "Tap to send"], ["a", "Allow MyChat to use your location?", "Tap Allow (first time only)"], ["t", "#ll-go", "Tap send"], ["m", { lat: 17.385, lng: 78.4867, loc_label: "Sample place" }]], card("Location", "Your location is sent. Live location keeps updating."))],
    "Poll": ["chat", plus("pmPoll", "Poll").concat([["w", ".pm-in", "Where to meet?", "Type the question"], ["w", ".pm-orow:nth-child(1) .pm-in", "Park", "Type option 1"], ["w", ".pm-orow:nth-child(2) .pm-in", "Home", "Type option 2"], ["t", ".pm-send", "Tap Send poll"], ["m", { poll: { id: 1, question: "Where to meet?", multi: 0, options: [{ id: 1, text: "Park", voters: [] }, { id: 2, text: "Home", voters: [] }] } }]], card("Poll", "People can vote now."))],
    "View once": ["chat", [["t", "#plusBtn", "Tap + at the bottom"], ["p", "#pmPhoto", "Tap Photo"], ["v"]].concat(card("View once", "The photo was opened one time. It cannot be opened again."))],
    "Remind me": ["chat", sel("#selRemind", "Remind me").concat([["p", "Turn on alerts", "Tap Turn on alerts"], ["a", "Allow MyChat to send notifications?", "Tap Allow (first time only)"], ["t", "Turn on alerts", "Alerts are now on"], ["p", ".rm-d", "Choose the day"], ["w", ".rm-top input:nth-of-type(2)", "59", "Set the minutes"], ["p", ".rm-ap", "Choose AM or PM"], ["t", "Set reminder", "Tap Set reminder"]], card("Reminder set", "You get an alert at that time. See it in ⋮ → Reminders."))],
      "Schedule message": ["chat", menu("Scheduled messages").concat([["t", "Schedule a message", "Tap Schedule a message"], ["w", ".schpg textarea", "Happy birthday!", "Write the message"], ["t", "Tomorrow", "Choose the date"], ["t", "Once", "Choose how often"], ["w", ".pm-clk-top input:nth-of-type(1)", "6", "Set the hour"], ["w", ".pm-clk-top input:nth-of-type(2)", "30", "Set the minutes"], ["t", "PM", "Choose AM or PM"], ["t", ".schfoot .ok", "Tap Schedule"], ["p", "Happy birthday!", "Your message is waiting to be sent"]], card("Scheduled", "It is sent by itself at that time. You can edit or delete it before then."))],
    "Disappearing messages": ["chat", menu("Disappearing messages", 1).concat(card("Disappearing", "Choose the time. Choose Never to turn it off."))],
    "Hide and lock": ["chat", menu("Hide and lock", 1).concat([["w", ".hl-in:nth-of-type(1)", "1234", "Create your secret code"], ["w", ".hl-in:nth-of-type(2)", "1234", "Type it again"], ["t", ".hl-ok", "Tap Save"], ["l"]], card("Hide and lock", "Type your secret code in home search any time to see hidden chats."))],
        "Chat analytics": ["chat", menu("Chat analytics", 1).slice(0, -1).concat([["p", "Chat analytics", "Tap Chat analytics"], ["an"]], card("Chat analytics", "Shows numbers about this chat."))],
    "Watch video": ["chat", menu("Watch video", 1).concat(card("Watch video", "A small player lets you watch while chatting."))],
        "Secret alert": ["chat", menu("Special alert", 1).concat([["al"]], card("Special alert", "Only you two know what the code number means."))],
    "Block": ["chat", menu("Block contact", 1).concat(card("Block", "Confirm to stop their messages. Unblock any time."))],
    "Report": ["chat", sel("#selReport", "Report").concat(card("Report", "Pick a reason and send the report."))]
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

    /* View once: choose the bike photo, send it, then open it on the other phone */
    async function viewOnce(id) {
      var photo = new URL("share1.jpg", location.href).href;
      var blob = await (await fetch(photo)).blob();
      if (id !== run) throw 0;
      var W = fr.contentWindow;
      cap.textContent = "Choose a photo";
      W.document.getElementById("plusMenu").style.display = "none";
      W.MyChatMedia.preview([new W.File([blob], "bike.jpg", { type: "image/jpeg" })]);
      await wait(1800, id);
      cap.textContent = "Turn on ① (view once)";
      await tap(await need(".mm-once", "", id), id);
      await wait(900, id);
      cap.textContent = "Tap send";
      await point(await need(".mm-go", "", id), id);
      D.querySelector(".mm-pv").remove();
      var once = { view_once: 1, once_kind: "image" };
      W.__demoMsg(once);
      await wait(900, id);
      cap.textContent = "Sent to Dj as a view once photo";
      await point(await need(".mm-oc", "", id), id);
      await card("Now on Dj's phone", "Dj opens your chat to see the photo.", id);
      await open("index.html", id);
      cap.textContent = "Dj opens the chat";
      await point(await need("Jeevan", "", id), id);
      await open("chat.html", id);
      W = fr.contentWindow;
      D.getElementById("nm").textContent = "Jeevan";
      D.getElementById("av").textContent = "JE";
      W.__oncePhoto = photo;
      W.__demoMsg({ sender_id: 2, view_once: 1, once_kind: "image" });
      await wait(900, id);
      cap.textContent = "Tap to view once";
      await tap(await need(".mm-oc", "", id), id);
      cap.textContent = "The photo opens only now";
      await wait(3000, id);
      cap.textContent = "Close the photo";
      await tap(find("View once").previousElementSibling, id);
      cap.textContent = "Now it shows Opened";
      await point(await need(".mm-oc", "", id), id);
    }

    /* Hide and lock: the chat leaves home, then the secret code brings up the hidden page */
    async function hidden(id) {
      window.__mcHidden = true;
      await card("Chat hidden", "Dj is now removed from your home list.", id);
      await open("index.html", id);
      cap.textContent = "Dj is not in the list";
      await wait(1800, id);
      var inp = await need("#searchInp", "", id);
      cap.textContent = "Type your secret code in search";
      await point(inp, id);
      for (var c = 1; c <= 4; c++) {
        inp.value = "1234".slice(0, c);
        inp.dispatchEvent(new fr.contentWindow.Event("input", { bubbles: true }));
        await wait(250, id);
      }
      cap.textContent = "Press Enter on the keyboard";
      await wait(1800, id);
      await open("locked.html", id);
      cap.textContent = "Your hidden chats open";
      await point(await need("Dj", "", id), id);
      await wait(900, id);
    }
    /* Chat analytics: enter the password, then scroll slowly to the end */
    async function analytics(id) {
      await open("chat-analytics.html", id);
      await card("Which password?", "• App lock <b>on</b>: enter your app lock PIN or password<br>• App lock <b>off</b>: enter your login password", id);
      var inp = await need("[placeholder=\"Login password\"]", "", id);
      cap.textContent = "Here app lock is off, so type the login password";
      await point(inp, id);
      for (var c = 1; c <= 6; c++) { inp.value = "123456".slice(0, c); await wait(150, id); }
      cap.textContent = "Tap Unlock";
      await tap(await need("Unlock", "", id), id);
      cap.textContent = "Sample numbers. Scrolling to the end";
      await wait(1500, id);
       var el = D.querySelector(".wrap"), W = fr.contentWindow;
      for (var n = 0; n < 30 && el.scrollHeight - el.clientHeight < 50; n++) await wait(300, id);
      await wait(14000, id, function (v) { el.scrollTop = v * (el.scrollHeight - el.clientHeight); });
      await wait(1500, id);
    }

    /* Special alert: send it, then show what the other person sees */
    async function alertDemo(id) {
      var inp = await need("[placeholder^=\"Code\"]", "", id);
      cap.textContent = "Alert type: Weather update";
      await point(D.querySelector("select"), id);
      cap.textContent = "Type a code number";
      await point(inp, id);
      inp.value = "27";
      await wait(900, id);
      cap.textContent = "Tap Send";
      await tap(await need("Send", "", id), id);
      await card("On Dj's phone", "Now see how the alert appears to Dj.", id);
      var n = D.createElement("div");
      n.style.cssText = "position:fixed;inset:0;z-index:99999;background:#17231c;color:#fff;font-family:sans-serif;padding:70px 14px;text-align:center";
      n.innerHTML = '<div style="font-size:52px">9:41</div><div id="nt" style="background:#fff;color:#111;border-radius:18px;padding:14px 16px;margin-top:40px;text-align:left"><div style="font-size:12px;color:#666">MyChat • now</div><b>Weather update</b><div>Temperature today is 27°C in your area.</div></div>';
      D.body.appendChild(n);
      cap.textContent = "It looks like a normal weather alert";
      await point(D.getElementById("nt"), id);
      await wait(2500, id);
    }
    async function play() {
      var id = ++run, p = PAGES[name];
      window.__mcHidden = false;
      paused = false; q(".b1").textContent = "⏸ Pause";
      ov.style.display = "none"; hand.style.display = "none"; cap.textContent = "Loading...";
      try {
        await open("index.html", id);
        if (p[0] === "chat") {
          cap.textContent = "Open a chat"; await point(seek("Dj"), id);
                   await open("chat.html", id);
          var A = fr.contentWindow.MyChatAlerts;
          if (A) A.start = function () { return fr.contentWindow.Notification.requestPermission(); };
        }
        for (var i = 0; i < p[1].length; i++) {
          var s = p[1][i], e;
          if (s[0] === "v") { await viewOnce(id); continue; }
          if (s[0] === "l") { await hidden(id); continue; }
                   if (s[0] === "an") { await analytics(id); continue; }
          if (s[0] === "al") { await alertDemo(id); continue; }
          if (s[0] === "c") { await card(s[1], s[2], id); continue; }
          if (s[0] === "m") { fr.contentWindow.__demoMsg(s[1]); await wait(1500, id); continue; }
          if (s[0] === "a") { await ask(s[1], s[2], id); continue; }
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
    q(".b0").onclick = function () { run++; window.__mcHidden = false; back(); };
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
