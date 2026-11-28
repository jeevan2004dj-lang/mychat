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
    try { window.Capacitor.Plugins.AppIcon.setIcon({ name: o[0] }); } catch (e) {}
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

        /* live mini preview */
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
          s.onchange = function () { fn(s.value); save(); preview(); };
          return s;
        }
        box.appendChild(sel([["city", "City name"], ["temp", "Temperature"], ["cond", "Condition"], ["humid", "Humidity"], ["wind", "Wind"]], w.k, function (v) { w.k = v; }));
        box.appendChild(sel([["tap", "Tap"], ["hold", "Hold"]], w.m, function (v) { w.m = v; }));
        var nums = [];
        for (var i = 1; i <= 9; i++) nums.push([String(i), String(i)]);
        box.appendChild(sel(nums, w.n, function (v) { w.n = Number(v); }));
        box.appendChild(mk("div", "note", "Choose the word, tap or hold, and how many times (or seconds)."));
        box.appendChild(pv);
        preview();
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
