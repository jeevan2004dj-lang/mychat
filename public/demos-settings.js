/* Help previews - file 1: Settings. Runs your REAL settings.html with dummy data.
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
    var db = {
      "/api/chats/me/privacy": { receipts: true, lastseen: true, ls: 1, typing: true, photo: true },
      "/api/busy": { enabled: false, active: false, message: "", start: "09:00", end: "18:00", repeat: "daily", days: [], gender: "" },
      "/api/lock/pin/status": { on: false },
      "/api/chats/lock/status": { hasCode: true },
      "/api/chats": { chats: ["Dj", "Jeevan D", "Derangula Jeevan"].map(function (n, i) {
        return { id: i + 2, chat_id: i + 2, user_id: i + 2, name: n, username: n, other_name: n, display_name: n }; }) }
    };
    window.fetch = function (u, o) {
      var p = String(u).split("?")[0].replace(/^https?:\/\/[^/]+/, "");
      if (o && o.method === "POST" && db[p] && typeof o.body === "string") { try { Object.assign(db[p], JSON.parse(o.body)); } catch (e) {} }
      return Promise.resolve(new Response(JSON.stringify(db[p] || {}), { headers: { "Content-Type": "application/json" } }));
    };
    window.XMLHttpRequest = function () { return { open: function () {}, send: function () {}, setRequestHeader: function () {}, upload: {} }; };
    set(navigator, "sendBeacon", function () { return true; });
    set(navigator, "serviceWorker", undefined);
    var perm = { permission: "default", requestPermission: function () { perm.permission = "granted"; return Promise.resolve("granted"); } };
    set(window, "Notification", perm);
    set(history, "pushState", function () {});
    window.io = function () { return { on: function () {}, emit: function () {} }; };
  }

  /* simple sample screens (drawn by the preview, not real data) */
  function scr(title, body, dark) { return '<div style="min-height:100%;background:' + (dark ? '#17231c;color:#fff' : '#f6f8f6;color:#14231a') + ';font:15px/1.5 sans-serif"><div style="padding:16px;font-weight:700;font-size:18px">' + title + '</div>' + body + '</div>'; }
  function li(name, sub, tag) { return '<div style="display:flex;gap:10px;align-items:center;background:#fff;color:#14231a;margin:8px 12px;padding:11px;border-radius:14px"><b style="width:38px;height:38px;border-radius:50%;background:#dff0e2;display:flex;align-items:center;justify-content:center;flex:none">' + name.slice(0, 2).toUpperCase() + '</b><span style="flex:1"><b>' + name + '</b><br><small>' + sub + '</small></span>' + (tag ? '<b style="background:#2e9e26;color:#fff;border-radius:16px;padding:5px 12px;font-size:13px">' + tag + '</b>' : '') + '</div>'; }
  async function mock(html, caption, D, cap, wait, id) {
    var n = D.createElement("div");
    n.style.cssText = "position:fixed;inset:0;z-index:99999;overflow:hidden";
    n.innerHTML = html; D.body.appendChild(n); cap.textContent = caption;
    await wait(3600, id); n.remove();
  }
  function fill(D) {
    var list = D.getElementById("list"); if (!list) return;
    list.innerHTML = [["Dj", "Hi, how are you?", "4:10 PM", 2], ["Jeevan D", "Okay, I will come", "2:35 PM"], ["Derangula Jeevan", "See you", "Yesterday"]].map(function (c) {
      return '<a class="row"><div class="avatar">' + c[0].charAt(0) + '</div><div class="mid"><p class="name">' + c[0] + '</p><p class="last' + (c[3] ? " bold" : "") + '">' + c[1] + '</p></div><div class="right"><span class="time' + (c[3] ? " unread" : "") + '">' + c[2] + '</span>' + (c[3] ? '<div class="icons"><span class="badge">' + c[3] + '</span></div>' : "") + '</div></a>';
    }).join("");
  }
  function weather(note) { return scr("Weather", '<div style="text-align:center;padding:20px"><div style="font-size:22px">Chennai</div><div style="font-size:64px">30°</div><div>Partly cloudy</div><p style="color:#ffeb3b">' + note + '</p></div>', 1); }

  function load(file) {
    var get = function (f) { return fetch(f).then(function (r) { return r.ok ? r.text() : ""; }); };
    var names = file === "settings.html" ? ["lock.js", "icon.js", "appearance.js"] : [];
    return Promise.all([get(file)].concat(names.map(get))).then(function (t) {
      var d = new DOMParser().parseFromString(t[0], "text/html");
      [].slice.call(d.querySelectorAll("script")).forEach(function (s) {
        if (file !== "settings.html") return s.remove();
   var src = s.getAttribute("src");
        if (!src) { s.textContent = s.textContent.split("var dft = busyDefaults();").join("var dft = window.demoTime || busyDefaults();"); return; }
        var i = names.indexOf(src.replace(/^\//, ""));
        if (i < 0) return s.remove();
        s.removeAttribute("src"); s.textContent = t[i + 1].replace(/<\/script/gi, "<\\/script");
      });
      var b = d.createElement("script"); b.textContent = "(" + sandbox + ")()";
      d.head.insertBefore(b, d.head.firstChild);
      d.documentElement.setAttribute("data-theme", "light");
      return "<!DOCTYPE html>" + d.documentElement.outerHTML;
    });
  }

  /* steps: [kind, target, short text]  kinds: tap, switch, type, card */
  var PAGES = {
    "Privacy": ["Privacy", [
      ["switch", "Read receipts", "Turn off Read receipts"],
      ["card", "Read receipts", "Blue ticks are now off. You also will not see them on others."],
      ["tap", "Hide mine only", "Choose who sees your last seen"],
      ["card", "Last seen", "<b>Hide mine only</b>: others cannot see yours. You still see theirs."]]],
    "Alerts": ["Alerts", [
      ["switch", "Allow alerts", "Turn on Allow alerts"],
      ["allow", "Allow MyChat to send notifications?", "Tap Allow"],
      ["card", "Allow alerts", "New messages will now notify you."]]],
    "PIN or password lock": ["App lock", [
      ["c", "PIN or password", "Tap PIN or password"],
      ["type", "0", "1234", "Type a PIN"], ["type", "1", "1234", "Type it again"],
      ["c", "Save changes", "Tap Save changes"], ["c", "Save", "Tap Save to confirm"],
      ["card", "When is the PIN asked?", "You choose this under <b>Lock again</b>. Now see each option."], ["reload"],
      ["c", "Every time the app is closed", "Option 1"], ["card", "Every time closed", "• Close MyChat fully<br>• Open again: PIN is asked"],
      ["c", "Every time I leave the app", "Option 2"], ["card", "Every time you leave", "• Home button, back or switching apps<br>• Come back: PIN is asked"],
      ["c", "After no activity", "Option 3"], ["card", "No activity", "• Do not touch the app for the chosen time<br>• Then PIN is asked"],
      ["c", "Only after log out", "Option 4"], ["card", "Only after log out", "• PIN is asked only after you log out"]]],
    "App icon": ["App lock", [
      ["c", "App icon", "Tap App icon"], ["c", "Calculator", "1. Choose Calculator"],
      ["c", "Add a secret", "2. Tap Add a secret"], ["w", "[placeholder^=\"Secret number\"]", "1234", "3. Type your secret number"],
      ["c", "Save changes", "4. Tap Save changes"], ["c", "Save", "5. Tap Save. The app closes to change the icon"],
           ["calc", "Open MyChat: a calculator shows first"], ["home", "MyChat opens"],
      ["card", "Weather secret", "Now see the Weather icon."],
      ["reload"], ["c", "App icon", "Tap App icon"], ["c", "Weather", "1. Choose Weather"], ["c", "Add a secret", "2. Tap Add a secret"],
      ["q", "#detail select", "3. Choose Tap or Hold, the spot and the number"], ["c", "Save changes", "4. Tap Save changes"], ["c", "Save", "5. Tap Save"],
      ["x", "Open MyChat: a weather page shows first", weather("")], ["x", "Do your secret (example)", weather("👆 Tap the city name the chosen number of times")], ["home", "MyChat opens"],
      ["card", "Forgot the secret?", "Open the MyChat website, log in, go to Settings and remove it."]]],
    "Dummy pages": ["App lock", [
      ["tap", "Dummy pages", "Tap Dummy pages"],
      ["card", "Dummy pages", "Turn it on, then choose a fake page and your secret spots."]]],
    "Secret code": ["Secret code", [
      ["card", "Secret code", "Change the code here, or reset it if you forgot it."]]],
    "Export chat": ["Import and export", [
      ["tap", "Export chat", "Tap Export chat"],
      ["card", "Export chat", "Tap a contact to save that chat as a file."]]],
    "Import chat": ["Import and export", [
      ["tap", "Import chat", "Tap Import chat"],
      ["card", "Import chat", "1. Export from your other app.<br>2. Choose that file here.<br>3. Check and import."]]],
    "Customize look": ["Customize look", [
      ["card", "Customize look", "Change how MyChat looks. Follow the steps from left to right."],
      ["c", "Theme", "Step 1: Theme"], ["c", "Dark", "Tap a theme"], ["card", "Theme", "Changes the colours of the whole app."],
      ["c", "Message", "Step 2: Message"], ["card", "Message colour", "Changes the colour of your own messages."],
      ["c", "Text", "Step 3: Text"], ["card", "Text", "Choose the text size and font."],
      ["c", "Wallpaper", "Step 4: Wallpaper"], ["card", "Wallpaper", "Choose the chat background."],
      ["c", "Reset", "Last step: Reset"], ["q", "Reset all appearance to default", "Reset all to default"], ["c", "Reset all appearance to default", "Tap it"],
      ["q", ".lo-red", "Tap Reset to confirm"], ["c", ".lo-red", "Tap Reset"],
      ["card", "Reset", "All your look changes go back to the default. Your messages are not deleted."]]],
    "Busy mode": ["Busy mode", [
      ["card", "Busy mode", "When you are busy, MyChat replies for you."],
      ["switch", "Busy mode", "1. Turn on Busy mode"], ["c", "Boy", "2. Choose Gender"],
      ["w", "#detail textarea", "I am in a meeting. I will reply soon.", "3. Type your auto-reply message"],
      ["q", ".bzr", "4. Tap a time to set start and end"], ["c", "Only once", "5. Choose Only once, Every day or Pick days"], ["c", "Save", "6. Tap Save"],
          ["home", "Your home page shows Busy mode is on", true],
              ["reply", "Dj types a message to you"],
     ["home", "End time comes: Busy mode turns off by itself"],
      ["card", "Remember", "• Each person gets the reply once<br>• It stops when the time ends"]]]
  };

  function demo(box, name, back) {
    var run = 0, paused = false, speed = 1, D, root;
    var w = Math.min(320, (box.clientWidth || 360) - 40), k = w / 360;
    box.innerHTML = '<style>.st{background:#fff;text-align:center;padding-bottom:28px}.st-top{display:flex;gap:12px;align-items:center;padding:14px 16px;border-bottom:1px solid #e6e9e6;font-weight:600;font-size:17px;text-align:left}' +
      '.st button{border:0;border-radius:20px;padding:9px 18px;background:#eaf6ec;color:#146317;font-weight:600}.st-cap{min-height:42px;margin:12px 16px;font-weight:600;font-size:14px;line-height:1.5}' +
      '.st-ph{position:relative;margin:0 auto;overflow:hidden;overflow:clip;border:1px solid #d5dbd5;border-radius:22px}.st-ph iframe{border:0;width:360px;height:640px;transform-origin:0 0;pointer-events:none;display:block}' +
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
      if (file === "index.html") fill(D);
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
         async function typeIn(el, text, id) {
      el.value = "";
      for (var c = 0; c < text.length; c++) {
        el.value += text.charAt(c);
        el.dispatchEvent(new fr.contentWindow.Event("input", { bubbles: true }));
        await wait(100, id);
      }
    }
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

    function seek(t) {
      var see = function (e) { return e.getBoundingClientRect().width > 0; };
      if (/^[#.\[]/.test(t)) return [].filter.call(D.querySelectorAll(t), see)[0] || null;
      var all = [].filter.call(D.querySelectorAll("body *"), see), txt = function (e) { return e.textContent.replace(/\s+/g, " ").trim(); };
      var a = all.filter(function (e) { return txt(e) === t; });
      if (!a.length) a = all.filter(function (e) { return txt(e).indexOf(t) >= 0 && txt(e).length <= t.length + 4; });
      return a[a.length - 1] || null;
    }
    async function play() {
             var id = ++run, p = PAGES[name];
          var T = Date.now();
      function clock(ms) { return new Date(ms).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true }); }
      function hm(ms) { var d = new Date(ms); return ("0" + d.getHours()).slice(-2) + ":" + ("0" + d.getMinutes()).slice(-2); }
      paused = false; q(".b1").textContent = "⏸ Pause";
      ov.style.display = "none"; hand.style.display = "none"; cap.textContent = "Loading...";
      try {
        await open("index.html", id);
        cap.textContent = "Tap ⋮ on the home page"; await tap(D.getElementById("moreBtn"), id);
        D.getElementById("menu").classList.add("open");
        cap.textContent = "Tap Settings"; await point(D.getElementById("settingsItem"), id);
        await open("settings.html", id);
       fr.contentWindow.demoTime = { start: hm(T), end: hm(T + 3600000) };
        cap.textContent = "Tap " + p[0]; await tap(find(p[0]), id);
        for (var i = 0; i < p[1].length; i++) {
          var s = p[1][i];
          if (s[0] === "allow") {
            var pop = D.createElement("div");
            pop.style.cssText = "position:fixed;inset:0;z-index:99999;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;font-family:sans-serif";
            pop.innerHTML = '<div style="background:#fff;color:#111;border-radius:16px;padding:20px;width:78%;text-align:center"><b>' + s[1] + '</b><p style="font-size:13px;color:#666">Example popup. Yours may look different.</p><button type="button" style="border:0;border-radius:20px;padding:11px 32px;background:#1a73e8;color:#fff;font-size:15px">Allow</button></div>';
            D.body.appendChild(pop);
            cap.textContent = s[2];
            await wait(1200, id);
            await tap(pop.querySelector("button"), id);
            pop.remove();
            continue;
          }
          if (s[0] === "card") { await card(s[1], s[2], id); continue; }
                   if (s[0] === "home") {
            await open("index.html", id); cap.textContent = s[1]; hand.style.display = "none";
            var bb = s[2] && D.getElementById("busyBanner");
            if (bb) { bb.style.setProperty("display", "flex", "important"); D.getElementById("bbUntil").textContent = "Auto-replying until " + clock(T + 3600000); D.getElementById("bbMsg").textContent = "I am in a meeting. I will reply soon."; }
            await wait(3600, id); continue;
          }
          if (s[0] === "calc") {
            await open("calc.html", id); cap.textContent = s[1];
            var typed = "", keys = ["1", "2", "3", "4", "="];
            for (var j = 0; j < keys.length; j++) {
              var key = D.querySelector('[data-k="' + keys[j] + '"]'), r = key.getBoundingClientRect();
              cap.textContent = keys[j] === "=" ? "Now press =" : "Type your secret number: " + keys[j];
              hand.style.display = "block";
              hand.style.left = (r.left + r.width / 2) * k + "px"; hand.style.top = (r.top + r.height / 2) * k + "px";
              await wait(800, id);
              key.style.outline = "3px solid #ff9f43";
              if (keys[j] !== "=") D.getElementById("disp").textContent = typed += keys[j];
              await wait(500, id);
              key.style.outline = "";
            }
            hand.style.display = "none"; continue;
          }
                            if (s[0] === "reply") {
            await open("chat.html", id); cap.textContent = s[1];
            var put = function (i, t) { var e = D.getElementById(i); if (e) e.textContent = t; };
            put("av", "J"); put("nm", "Jeevan"); put("st", "online"); put("backBtn", "←"); put("callBtn", "📞"); put("infoBtn", "⋮"); put("send", "➤");
            var msgs = D.getElementById("msgs"), inp = D.getElementById("inp");
            msgs.innerHTML = "";
            await point(inp, id);
            await typeIn(inp, "Are you free?", id);
            await point(D.getElementById("send"), id);
            inp.value = "";
            msgs.innerHTML = '<div class="mrow out"><div class="mcol"><div class="msg out"><span class="mtext">Are you free?</span> <span class="meta">' + clock(T) + '</span></div></div></div>';
            hand.style.display = "none";
            await wait(1500, id);
            cap.textContent = "Dj gets your busy reply automatically";
            msgs.insertAdjacentHTML("beforeend", '<div class="mrow in anim-pop"><div class="mcol"><div class="msg in autoreply haspic" style="background-image:url(\'busy7.png\')"><div class="arlabel">🌙 <span>Currently Busy</span></div><div class="mtext">I am in a meeting. I will reply soon.</div><div class="meta">' + clock(T) + '</div></div></div></div>');
            await wait(4500, id); continue;
          }
          if (s[0] === "x") { hand.style.display = "none"; await mock(s[2], s[1], D, cap, wait, id); continue; }
          if (s[0] === "reload") { await open("settings.html", id); await tap(find(p[0]), id); continue; }
          if (s[0] === "c" || s[0] === "q" || s[0] === "w") {
            var e = seek(s[1]);
            if (!e) { console.log("preview: skipped " + s[1]); continue; }
            cap.textContent = s[s.length - 1];
            if (s[0] === "c") await tap(e, id);
            else {
              await point(e, id);
              if (s[0] === "w") await typeIn(e, s[2], id);
              await wait(1200, id);
            }
            continue;
          }
          cap.textContent = s[s.length - 1];
          if (s[0] === "tap") await tap(find(s[1]), id);
          else if (s[0] === "switch") await tap(switchOf(s[1]), id);
          else {
            var box2 = D.querySelectorAll("#detail input.field")[+s[1]];
            await point(box2, id);
            await typeIn(box2, s[2], id);
            await wait(700, id);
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
