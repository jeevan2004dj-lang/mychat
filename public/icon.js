/* icon.js - app icon disguise (Default / Calculator / Weather) */
(function () {
  var ICONS = {
    def:  { manifest: "/manifest.json",         touch: "/mychat_logo.png" },
    calc: { manifest: "/manifest-calc.json",    touch: "/calc-192.png" },
    weather: { manifest: "/manifest-weather.json", touch: "/weather-192.png" }
  };
  function get(k) { try { return localStorage.getItem(k) || ""; } catch (e) { return ""; } }
  function set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  function cur() { var v = get("mychat_icon"); return ICONS[v] ? v : "def"; }

  /* ----- swap manifest + apple-touch-icon (runs on every page) ----- */
  function apply() {
    var c = ICONS[cur()];
    var m = document.querySelector('link[rel="manifest"]');
    if (!m) { m = document.createElement("link"); m.rel = "manifest"; document.head.appendChild(m); }
    if (m.getAttribute("href") !== c.manifest) m.setAttribute("href", c.manifest);
    var t = document.querySelector('link[rel="apple-touch-icon"]');
    if (!t) { t = document.createElement("link"); t.rel = "apple-touch-icon"; document.head.appendChild(t); }
    if (t.getAttribute("href") !== c.touch) t.setAttribute("href", c.touch);
    /* save the choice so sw.js can use it for notification icons */
    try {
      caches.open("mychat-cfg").then(function (ch) { return ch.put("/icon", new Response(cur())); }).catch(function () {});
    } catch (e) {}
  }
  apply();

  function mk(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  var LOGO = {
    def: '<img src="mychat_logo.png" style="width:100%;height:100%;border-radius:14px;object-fit:cover" alt="">',
    calc: '<svg viewBox="0 0 64 64" width="100%" height="100%"><rect width="64" height="64" rx="14" fill="#2B2F36"/><rect x="14" y="10" width="36" height="12" rx="3" fill="#8fd6a8"/><g fill="#fff"><circle cx="20" cy="34" r="3.5"/><circle cx="32" cy="34" r="3.5"/><circle cx="44" cy="34" r="3.5"/><circle cx="20" cy="44" r="3.5"/><circle cx="32" cy="44" r="3.5"/><circle cx="44" cy="44" r="3.5"/><circle cx="20" cy="54" r="3.5"/><circle cx="32" cy="54" r="3.5"/></g><circle cx="44" cy="54" r="3.5" fill="#ff9800"/></svg>',
    weather: '<svg viewBox="0 0 64 64" width="100%" height="100%"><rect width="64" height="64" rx="14" fill="#3b82c4"/><circle cx="24" cy="25" r="9" fill="#ffd54f"/><path d="M20 47a8 8 0 0 1 2-15 11 11 0 0 1 21 3 6 6 0 0 1-1 12z" fill="#fff"/></svg>'
  };
  var NAMES = { def: "Default", calc: "Calculator", weather: "Weather" };
  var KINDS = { city: "City name", temp: "Temperature", cond: "Condition", humid: "Humidity", wind: "Wind" };

  function readSaved() {
    var ic = cur();
    var calc = get("mychat_calc_secret");
    var cfg = {};
    try { cfg = JSON.parse(get("mychat_weather_secret") || "{}") || {}; } catch (e) { cfg = {}; }
    var mode = "only";
    if (ic === "calc" && calc) mode = "lock";
    if (ic === "weather" && cfg.k) mode = "lock";
    return { icon: ic, mode: mode, calc: calc, w: { k: cfg.k || "city", m: cfg.m || "tap", n: Number(cfg.n) || 3 } };
  }
  function norm(p) {
    var o = { icon: p.icon };
    if (p.icon === "def") return o;
    o.mode = p.mode;
    if (p.mode === "lock") { if (p.icon === "calc") o.calc = p.calc; else o.w = p.w; }
    return o;
  }
  function wText(w) { return KINDS[w.k] + ", " + (w.m === "tap" ? "tap " + w.n + " times" : "hold " + w.n + " sec"); }

  function mount(host, ctx) {
    var saved = readSaved();
    var P = JSON.parse(JSON.stringify(saved));
    var save, msg;

    function changed() { return JSON.stringify(norm(P)) !== JSON.stringify(norm(saved)); }
    function upd() { if (save) { save.classList.toggle("off", !changed()); save.disabled = !changed(); } }

    function stepHead(n, title) {
      var h = mk("div");
      h.style.cssText = "display:flex;align-items:center;gap:8px;margin:16px 16px 6px";
      var c = mk("div", null, String(n));
      c.style.cssText = "width:20px;height:20px;border-radius:50%;background:#534AB7;color:#fff;font-size:12px;font-weight:600;display:flex;align-items:center;justify-content:center;flex:none";
      var t = mk("div", null, title);
      t.style.cssText = "font-size:13px;font-weight:600;color:#555";
      h.appendChild(c);
      h.appendChild(t);
      host.appendChild(h);
    }
    function liveBox() {
      var d = mk("div", "note");
      d.style.cssText = "margin:8px 12px 0;padding:9px 12px;background:#EEEDFE;color:#3C3489;border-radius:12px;font-size:12px;line-height:1.5";
      return d;
    }

    function draw() {
      host.innerHTML = "";
      host.appendChild(mk("div", "note", "Choose how the app looks on your phone. Nothing changes until you tap Save changes."));

      stepHead(1, "Choose an icon");
      var tiles = mk("div");
      tiles.style.cssText = "display:flex;gap:10px;margin:0 12px";
      ["def", "calc", "weather"].forEach(function (k) {
        var t = mk("button");
        t.type = "button";
        var sel = P.icon === k;
        t.style.cssText = "flex:1;display:flex;flex-direction:column;align-items:center;gap:6px;padding:10px 4px;color:#222;border-radius:14px;font-size:13px;cursor:pointer;border:2px solid " + (sel ? "#534AB7" : "#ececf2") + ";background:" + (sel ? "#EEEDFE" : "#fff");
        var lg = mk("div");
        lg.style.cssText = "width:56px;height:56px";
        lg.innerHTML = LOGO[k];
        t.appendChild(lg);
        var nm = mk("span", null, NAMES[k]);
        if (sel) nm.style.cssText = "font-weight:600;color:#3C3489";
        t.appendChild(nm);
        t.onclick = function () {
          if (P.icon === k) return;
          P.icon = k;
          P.mode = (saved.icon === k) ? saved.mode : "only";
          draw();
        };
        tiles.appendChild(t);
      });
      host.appendChild(tiles);

      if (P.icon === "def") {
        host.appendChild(mk("div", "note", "Normal MyChat icon. The app opens normally."));
      } else {
        stepHead(2, "How should it open?");
        var c = mk("div", "card");
        [["only", "Only change the icon", "The app opens normally. No fake page, no secret."],
         ["lock", "Add a secret", "A fake " + NAMES[P.icon].toLowerCase() + " page shows first. You must do your secret to open MyChat."]
        ].forEach(function (o) {
          var r = mk("div", "it");
          var g = mk("div", "grow");
          g.appendChild(mk("div", "tt", o[1]));
          g.appendChild(mk("div", "ss", o[2]));
          r.appendChild(g);
          r.appendChild(mk("div", "rd" + (P.mode === o[0] ? " on" : "")));
          r.onclick = function () { P.mode = o[0]; draw(); };
          c.appendChild(r);
        });
        host.appendChild(c);
        if (P.mode === "lock") {
          stepHead(3, "Your secret");
                if (P.icon === "calc") drawCalc(); else drawWeather();
          var rn = mk("div", "note", "If you forget this secret: open the MyChat website in your browser, log in, go to Settings, and remove it.");
          rn.style.cssText = "margin:10px 12px 0;padding:9px 12px;background:#FCEBEB;color:#A32D2D;border-radius:12px;font-size:12px;line-height:1.5";
          host.appendChild(rn);
        }
      }

      msg = mk("div", "msgline");
      msg.style.color = "#b3402f";
      host.appendChild(msg);
      save = mk("button", "btn", "Save changes");
      save.type = "button";
      save.onclick = onSave;
      host.appendChild(save);
      host.appendChild(mk("div", "note", " "));
      upd();
    }

    function drawCalc() {
      var ci = mk("input", "field");
      ci.style.marginTop = "0";
      ci.type = "tel";
      ci.inputMode = "numeric";
      ci.maxLength = 12;
      ci.placeholder = "Secret number, example: 1234";
      ci.autocomplete = "off";
      ci.value = P.calc;
      host.appendChild(ci);
      var live = liveBox();
      host.appendChild(live);
      function sum() {
        live.textContent = P.calc.length >= 3
          ? "To open MyChat: type " + P.calc + " then press ="
          : "Use at least 3 digits. Example: type 1234 then press =";
      }
      ci.oninput = function () { ci.value = ci.value.replace(/\D/g, ""); P.calc = ci.value; sum(); upd(); };
      sum();
    }

    function drawWeather() {
      var w = P.w;
      var box = mk("div");
      box.style.cssText = "display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:0 16px;font-size:14px;color:#222";
      var unit = mk("span", null, w.m === "tap" ? "times" : "seconds");
      var live = liveBox();
      var pv = mk("div");
      pv.style.cssText = "background:linear-gradient(180deg,#2f6fb5,#6aa7e0);color:#fff;border-radius:14px;padding:12px;margin:10px 16px;text-align:center";

      function sum() { live.textContent = "Your secret: " + wText(w) + ". Do this on the fake weather page."; }
      function preview() {
        var items = [["city", "Chennai"], ["temp", "30\u00B0"], ["cond", "Partly cloudy"], ["humid", "Humidity 68%"], ["wind", "Wind 12 km/h"]];
        pv.innerHTML = "";
        items.forEach(function (x) {
          var d = mk("div", null, x[1]);
          d.style.cssText = "padding:5px 8px;margin:3px auto;font-size:" + (x[0] === "city" ? "18px" : "15px");
          pv.appendChild(d);
          if (x[0] === w.k) {
            d.style.outline = "2px dashed #ffeb3b";
            d.style.borderRadius = "8px";
            d.style.fontWeight = "bold";
            d.style.display = "inline-block";
            var hint = mk("div", null, w.m === "tap" ? "\u261D Tap here " + w.n + " times" : "\u261D Hold here " + w.n + " sec");
            hint.style.cssText = "font-size:13px;color:#ffeb3b;margin-bottom:4px";
            pv.appendChild(hint);
          }
        });
      }
      function sel(list, val, fn) {
        var s = mk("select", "field");
        s.style.cssText = "width:auto;margin:0;padding:8px 10px";
        list.forEach(function (x) {
          var o = document.createElement("option");
          o.value = x[0];
          o.textContent = x[1];
          s.appendChild(o);
        });
        s.value = String(val);
        s.onchange = function () { fn(s.value); preview(); sum(); upd(); };
        return s;
      }
      var nums = [];
      for (var i = 1; i <= 9; i++) nums.push([String(i), String(i)]);

      box.appendChild(sel([["tap", "Tap"], ["hold", "Hold"]], w.m, function (v) { w.m = v; unit.textContent = v === "tap" ? "times" : "seconds"; }));
      box.appendChild(mk("span", null, "the"));
      box.appendChild(sel([["city", "City name"], ["temp", "Temperature"], ["cond", "Condition"], ["humid", "Humidity"], ["wind", "Wind"]], w.k, function (v) { w.k = v; }));
      box.appendChild(sel(nums, w.n, function (v) { w.n = Number(v); }));
      box.appendChild(unit);
      host.appendChild(box);
      host.appendChild(live);
      host.appendChild(mk("div", "note", "Live preview. The dashed box shows where to do it."));
      host.appendChild(pv);
      sum();
      preview();
    }

    async function onSave() {
      if (!changed()) return;
      msg.textContent = "";
      if (P.icon === "calc" && P.mode === "lock" && P.calc.length < 3) {
        msg.textContent = "Enter your secret number (at least 3 digits)";
        return;
      }
      var iconChanged = P.icon !== saved.icon;
      var rows = [["Icon", NAMES[P.icon]]];
      if (P.icon !== "def") {
        if (P.mode === "lock") {
          rows.push(["Secret", P.icon === "calc" ? "Number " + P.calc + ", then press =" : wText(P.w)]);
          rows.push(["Lock again", ctx.lockAgain()]);
        } else {
          rows.push(["Secret", "None. The app opens normally."]);
        }
      }
      var warn = [];
      if (P.mode === "lock" && P.icon !== "def" && saved.mode !== "lock" && ctx.lockCount() >= 2) {
        warn.push("Each lock adds one more step every time you open the app.");
      }
      if (iconChanged) warn.push("The app will close to change the icon. Open it again from your home screen. Your chats and settings stay safe.");
      var ok;
      if (ctx.askRows) {
        ok = await ctx.askRows("Save app icon settings?", rows, warn.join(" "), "Save");
      } else {
        var txt = rows.map(function (r) { return r[0] + ": " + r[1]; }).join("\n");
        if (warn.length) txt += "\n\n" + warn.join("\n\n");
        ok = await ctx.ask("Save app icon settings?", txt, "Save", false);
      }
      if (!ok) return;

      var lock = P.icon !== "def" && P.mode === "lock";
      set("mychat_icon", P.icon);
      set("mychat_calc_secret", (lock && P.icon === "calc") ? P.calc : "");
          set("mychat_weather_secret", (lock && P.icon === "weather") ? JSON.stringify(P.w) : "");
      set("mychat_icon_lock", lock ? "1" : "0");
      try { window.MyChatLock.markAll(); } catch (e) {}
      apply();
      saved = readSaved();
      try {
        await fetch("/api/auth/disguise-sync", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: "Bearer " + get("mychat_token") },
          body: JSON.stringify({ icon: lock, dummy: window.MyChatLock.count() > 0 })
        });
      } catch (e) {}
      if (iconChanged) {
        await new Promise(function (r) { setTimeout(r, 800); });
        try {
          var C = window.Capacitor;
          if (!C || !C.Plugins || !C.Plugins.AppIcon) {
            ctx.toast("AppIcon plugin NOT found. Is this the APK?");
          } else {
            await C.Plugins.AppIcon.setIcon({ name: P.icon });
            ctx.toast("setIcon OK. App should close.");
          }
        } catch (e) {
          ctx.toast("setIcon error: " + (e && e.message ? e.message : e));
        }
      }
      try { localStorage.setItem("mychat_icon_lock", lock ? "1" : "0"); window.MyChatLock.markAll(); } catch (e) {}
      ctx.toast("Saved");
      ctx.done();
    }

    draw();

    /* ask Android which icon is really on, and fix the saved value if it differs */
    try {
      var C0 = window.Capacitor;
      if (C0 && C0.Plugins && C0.Plugins.AppIcon && C0.Plugins.AppIcon.getIcon) {
        C0.Plugins.AppIcon.getIcon().then(function (r) {
          var real = r && r.name;
          if (!ICONS[real] || real === cur()) return;
          set("mychat_icon", real);
          if (real === "def") { set("mychat_calc_secret", ""); set("mychat_weather_secret", ""); }
          apply();
          saved = readSaved();
          P = JSON.parse(JSON.stringify(saved));
          draw();
        }).catch(function () {});
      }
    } catch (e) {}
  }

  window.MyChatIcon = { mount: mount };
})();
