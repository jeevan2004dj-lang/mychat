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

  function load(file) {
    var get = function (f) { return fetch(f).then(function (r) { return r.ok ? r.text() : ""; }); };
    var names = file === "settings.html" ? ["lock.js", "icon.js", "appearance.js"] : [];
    return Promise.all([get(file)].concat(names.map(get))).then(function (t) {
      var d = new DOMParser().parseFromString(t[0], "text/html");
      [].slice.call(d.querySelectorAll("script")).forEach(function (s) {
        if (file !== "settings.html") return s.remove();
        var src = s.getAttribute("src"); if (!src) return;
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
      ["tap", "PIN or password", "Tap PIN or password"],
      ["type", "0", "1234", "Type a PIN"], ["type", "1", "1234", "Type it again"],
      ["tap", "Save changes", "Tap Save changes"],
      ["tap", "Save", "Tap Save to confirm"],
      ["card", "PIN lock", "MyChat will ask this PIN when it opens."]]],
    "App icon": ["App lock", [
      ["tap", "App icon", "Tap App icon"], ["tap", "Calculator", "Choose an icon"],
      ["card", "App icon", "Nothing changes until you tap <b>Save changes</b>."]]],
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
      ["tap", "Dark", "Tap a theme"],
      ["card", "Customize look", "Follow the 5 steps and choose which pages change."]]],
    "Busy mode": ["Busy mode", [
      ["switch", "Busy mode", "Turn on Busy mode"],
      ["card", "Busy mode", "Set your message and time, then save."]]]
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
      await new Promise(function (ok) { var n = fr.cloneNode(false); n.removeAttribute("srcdoc"); n.onload = ok; n.srcdoc = html; fr.parentNode.replaceChild(n, fr); fr = n; });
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

    async function play() {
      var id = ++run, p = PAGES[name];
      paused = false; q(".b1").textContent = "⏸ Pause";
      ov.style.display = "none"; hand.style.display = "none"; cap.textContent = "Loading...";
      try {
        await open("index.html", id);
        cap.textContent = "Tap ⋮ on the home page"; await tap(D.getElementById("moreBtn"), id);
        D.getElementById("menu").classList.add("open");
        cap.textContent = "Tap Settings"; await point(D.getElementById("settingsItem"), id);
        await open("settings.html", id);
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
          cap.textContent = s[s.length - 1];
          if (s[0] === "tap") await tap(find(s[1]), id);
          else if (s[0] === "switch") await tap(switchOf(s[1]), id);
          else {
            var box2 = D.querySelectorAll("#detail input.field")[+s[1]];
            await point(box2, id);
            box2.value = s[2]; box2.dispatchEvent(new fr.contentWindow.Event("input", { bubbles: true }));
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
