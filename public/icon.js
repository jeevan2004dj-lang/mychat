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
  }
  apply();

  function start() {
    var D = document.getElementById("detail");
    if (!D) return;

    function mk(tag, cls, text) {
      var e = document.createElement(tag);
      if (cls) e.className = cls;
      if (text != null) e.textContent = text;
      return e;
    }

    /* popup: Cancel / Change icon */
    function confirmChange(name, yes) {
      var ov = mk("div", "ov");
      var dg = mk("div", "dg");
      dg.appendChild(mk("div", "tt", "Change app icon to " + name + "?"));
      dg.appendChild(mk("div", "ss", "To use the new icon, you need to remove the app and install it again. Your chats and settings will come back safely after you log in."));
      var r = mk("div", "row");
      var no = mk("button", "btn soft", "Cancel");
      var ok = mk("button", "btn", "Change icon");
      no.type = ok.type = "button";
      no.onclick = function () { ov.remove(); };
      ok.onclick = function () { ov.remove(); yes(); };
      ov.onclick = function (e) { if (e.target === ov) ov.remove(); };
      r.appendChild(no);
      r.appendChild(ok);
      dg.appendChild(r);
      ov.appendChild(dg);
      document.body.appendChild(ov);
    }

    function build(body) {
      var box = mk("div");
      box.setAttribute("data-icon-sec", "1");
      body.appendChild(box);

      var names = { def: "Default", calc: "Calculator", weather: "Weather" };
      var opts = [
        ["def", "Default", "Normal MyChat icon"],
        ["calc", "Calculator", "Looks like a calculator"],
        ["weather", "Weather", "Looks like a weather app"]
      ];

      function draw() {
        box.innerHTML = "";
        box.appendChild(mk("div", "sec", "App icon"));
        var card = mk("div", "card");
        box.appendChild(card);
        opts.forEach(function (o) {
          var r = mk("div", "it");
          var g = mk("div", "grow");
          g.appendChild(mk("div", "tt", o[1]));
          g.appendChild(mk("div", "ss", o[2]));
          r.appendChild(g);
          r.appendChild(mk("div", "rd" + (cur() === o[0] ? " on" : "")));
          r.onclick = function () {
            if (cur() === o[0]) return;
            confirmChange(names[o[0]], function () {
              set("mychat_icon", o[0]);
              apply();
              draw();
            });
          };
          card.appendChild(r);
        });
        box.appendChild(mk("div", "note", "After you change the icon, remove the app and install it again. Your chats and settings stay safe."));

        if (cur() === "calc") drawCalc();
        else if (cur() === "weather") drawWeather();
        box.appendChild(mk("div", "note", " "));
      }

      function drawCalc() {
        box.appendChild(mk("div", "sec", "Calculator secret number"));
        var ci = mk("input", "field");
        ci.type = "tel";
        ci.inputMode = "numeric";
        ci.maxLength = 12;
        ci.placeholder = "Example: 1234";
        ci.autocomplete = "off";
        ci.value = get("mychat_calc_secret");
        ci.oninput = function () {
          ci.value = ci.value.replace(/\D/g, "");
          set("mychat_calc_secret", ci.value);
        };
        box.appendChild(ci);
        box.appendChild(mk("div", "note", "Type this number, then = , to open the app."));
      }

      function drawWeather() {
        box.appendChild(mk("div", "sec", "Weather secret"));
        var cfg = {};
        try { cfg = JSON.parse(get("mychat_weather_secret") || "{}") || {}; } catch (e) { cfg = {}; }
        var w = { k: cfg.k || "city", m: cfg.m || "tap", n: Number(cfg.n) || 3 };
        function save() { set("mychat_weather_secret", JSON.stringify(w)); }
        function sel(list, val, fn) {
          var s = mk("select", "field");
          list.forEach(function (x) {
            var o = document.createElement("option");
            o.value = x[0];
            o.textContent = x[1];
            s.appendChild(o);
          });
          s.value = String(val);
          s.onchange = function () { fn(s.value); save(); };
          return s;
        }
        box.appendChild(sel([["city", "City name"], ["temp", "Temperature"], ["cond", "Condition"], ["humid", "Humidity"], ["wind", "Wind"]], w.k, function (v) { w.k = v; }));
        box.appendChild(sel([["tap", "Tap"], ["hold", "Hold"]], w.m, function (v) { w.m = v; }));
        var nums = [];
        for (var i = 1; i <= 9; i++) nums.push([String(i), String(i)]);
        box.appendChild(sel(nums, w.n, function (v) { w.n = Number(v); }));
        box.appendChild(mk("div", "note", "Choose the word, tap or hold, and how many times (or seconds)."));
        save();
      }

      draw();
    }

    function check() {
      var h = D.querySelector(".hd > div");
      if (!h || h.textContent !== "App lock") return;
      var body = D.lastElementChild;
      if (!body || body.classList.contains("hd")) return;
      if (body.querySelector("[data-icon-sec]")) return;
      build(body);
    }
    new MutationObserver(check).observe(D, { childList: true });
    check();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
