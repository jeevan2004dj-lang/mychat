/* icon.js - app icon disguise (Default / Calculator / Weather) */
(function () {
  var ICONS = {
    def:  { manifest: "/manifest.json",         touch: "/apple-touch-icon.png" },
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
    def: '<svg viewBox="0 0 64 64" width="100%" height="100%"><rect width="64" height="64" rx="14" fill="#4caf7a"/><path d="M16 22a6 6 0 0 1 6-6h20a6 6 0 0 1 6 6v14a6 6 0 0 1-6 6H31l-9 8v-8a6 6 0 0 1-6-6z" fill="#fff"/></svg>',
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

    function draw() {
      host.innerHTML = "";
      host.appendChild(mk("div", "note", "Choose the icon for your app. Nothing changes until you tap Save changes."));

      var tiles = mk("div");
      tiles.style.cssText = "display:flex;gap:10px;margin:12px 14px 0";
      ["def", "calc", "weather"].forEach(function (k) {
        var t = mk("button");
        t.type = "button";
        t.style.cssText = "flex:1;display:flex;flex-direction:column;align-items:center;gap:6px;padding:10px 4px;background:var(--inb);color:var(--txt);border-radius:12px;font-size:13px;cursor:pointer;border:" + (P.icon === k ? "2px solid var(--accent)" : "1px solid var(--bd)");
        var lg = mk("div");
        lg.style.cssText = "width:56px;height:56px";
        lg.innerHTML = LOGO[k];
        t.appendChild(lg);
        t.appendChild(mk("span", null, NAMES[k]));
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
        host.appendChild(mk("div", "sec", "How should it work?"));
        var c = mk("div", "card");
        [["only", "Only change the icon", "The app opens normally. No fake page, no secret."],
         ["lock", "Icon + secret lock", "A fake " + NAMES[P.icon].toLowerCase() + " page shows first. You must do your secret to open the app."]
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
          if (P.icon === "calc") drawCalc(); else drawWeather();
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
      host.appendChild(mk("div", "sec", "Calculator secret number"));
      var ci = mk("input", "field");
      ci.type = "tel";
      ci.inputMode = "numeric";
      ci.maxLength = 12;
      ci.placeholder = "Example: 1234";
      ci.autocomplete = "off";
      ci.value = P.calc;
      ci.oninput = function () { ci.value = ci.value.replace(/\D/g, ""); P.calc = ci.value; upd(); };
      host.appendChild(ci);
      host.appendChild(mk("div", "note", "Type this number, then = , to open the app. Use at least 3 digits."));
    }

    function drawWeather() {
      host.appendChild(mk("div", "sec", "Weather secret"));
      var w = P.w;
      var pv = mk("div");
      pv.style.cssText = "background:linear-gradient(180deg,#2f6fb5,#6aa7e0);color:#fff;border-radius:14px;padding:12px;margin:10px 16px;text-align:center";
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
        list.forEach(function (x) {
          var o = document.createElement("option");
          o.value = x[0];
          o.textContent = x[1];
          s.appendChild(o);
        });
        s.value = String(val);
        s.onchange = function () { fn(s.value); preview(); upd(); };
        return s;
      }
      host.appendChild(sel([["city", "City name"], ["temp", "Temperature"], ["cond", "Condition"], ["humid", "Humidity"], ["wind", "Wind"]], w.k, function (v) { w.k = v; }));
      host.appendChild(sel([["tap", "Tap"], ["hold", "Hold"]], w.m, function (v) { w.m = v; }));
      var nums = [];
      for (var i = 1; i <= 9; i++) nums.push([String(i), String(i)]);
      host.appendChild(sel(nums, w.n, function (v) { w.n = Number(v); }));
      host.appendChild(mk("div", "note", "Choose the word, tap or hold, and how many times (or seconds)."));
      host.appendChild(pv);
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
      var lines = ["Icon: " + NAMES[P.icon]];
      if (P.icon !== "def") {
        if (P.mode === "lock") {
          lines.push("Secret: " + (P.icon === "calc" ? "number " + P.calc : wText(P.w)));
          lines.push("Lock again: " + ctx.lockAgain());
        } else {
          lines.push("No secret. The app opens normally.");
        }
      }
      var txt = lines.join("\n");
      if (P.mode === "lock" && P.icon !== "def" && saved.mode !== "lock" && ctx.lockCount() >= 2) {
        txt += "\n\nEach lock adds one more step every time you open the app.";
      }
      if (iconChanged) txt += "\n\nThe app will close to change the icon. Open it again from your home screen. Your chats and settings stay safe.";
      var ok = await ctx.ask("Save app icon settings?", txt, "Save", false);
      if (!ok) return;

      var lock = P.icon !== "def" && P.mode === "lock";
      set("mychat_icon", P.icon);
      set("mychat_calc_secret", (lock && P.icon === "calc") ? P.calc : "");
      set("mychat_weather_secret", (lock && P.icon === "weather") ? JSON.stringify(P.w) : "");
      apply();
      saved = readSaved();
          if (iconChanged) {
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
