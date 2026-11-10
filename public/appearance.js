(function () {
  var KEY = "mychat_look";

  var THEMES = {
    light:    { bg: "#f1f5f1", bar: "#dff3e4", txt: "#1c2a21", sub: "#3f7a57", inb: "#ffffff", bd: "#e2e9e2", out: "#dff3e4", accent: "#4caf7a" },
    dark:     { bg: "#121b16", bar: "#1b2a21", txt: "#e6efe9", sub: "#8fc4a5", inb: "#22302a", bd: "#2c3d34", out: "#2d5a42", accent: "#3d9467" },
    midnight: { bg: "#000000", bar: "#0d0d0d", txt: "#f2f2f2", sub: "#9a9a9a", inb: "#1a1a1a", bd: "#2a2a2a", out: "#1f3b5c", accent: "#3b82c4" },
    ocean:    { bg: "#eef5fb", bar: "#d6e8f7", txt: "#14283a", sub: "#2f6a9b", inb: "#ffffff", bd: "#d3e2ef", out: "#cfe5f7", accent: "#2f80c8" },
    sunset:   { bg: "#fbf3ec", bar: "#f8dfc9", txt: "#33200f", sub: "#a5551a", inb: "#ffffff", bd: "#efdccb", out: "#f8dfc9", accent: "#e0762b" },
    lavender: { bg: "#f4f1fb", bar: "#e3dbf6", txt: "#251d3a", sub: "#6a4fb0", inb: "#ffffff", bd: "#e0d9f0", out: "#e3dbf6", accent: "#7b5fcf" },
    rose:     { bg: "#fbf0f3", bar: "#f7d9e2", txt: "#35171f", sub: "#b03a62", inb: "#ffffff", bd: "#efd6de", out: "#f7d9e2", accent: "#d4527f" },
    coffee:   { bg: "#f3ede6", bar: "#e4d5c4", txt: "#2e2118", sub: "#7a5232", inb: "#fffaf5", bd: "#e0d3c4", out: "#e4d5c4", accent: "#8a5a35" }
  };
  var NAMES = ["light", "dark", "midnight", "ocean", "sunset", "lavender", "rose", "coffee"];
  var LABELS = { light: "Light", dark: "Dark", midnight: "Midnight", ocean: "Ocean", sunset: "Sunset", lavender: "Lavender", rose: "Rose", coffee: "Coffee" };
  var FONTS = ["default", "Arial", "Verdana", "Georgia", "Times New Roman", "Courier New"];
  var DEFAULT_FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

  function fontCss(f) {
    if (f === "Georgia" || f === "Times New Roman") return '"' + f + '", serif';
    if (f === "Courier New") return '"Courier New", monospace';
    if (f === "Arial" || f === "Verdana") return '"' + f + '", sans-serif';
    return DEFAULT_FONT;
  }

  // Turns a look { theme, font, size } into CSS variables
  function vars(a) {
    a = a || {};
    var t = THEMES[a.theme] || THEMES.light;
    var s = Number(a.size);
    if (!(s >= 12 && s <= 24)) s = 15;
    return {
      "--bg": t.bg, "--bar": t.bar, "--txt": t.txt, "--sub": t.sub,
      "--inb": t.inb, "--bd": t.bd, "--out": t.out, "--accent": t.accent,
      "--font": fontCss(a.font), "--msg-size": Math.round(s) + "px"
    };
  }

  var root = document.documentElement;
  function apply(a) {
    var v = vars(a);
    for (var k in v) root.style.setProperty(k, v[k]);
  }

  function readCache() {
    try { return JSON.parse(localStorage.getItem(KEY) || "null"); } catch (e) { return null; }
  }
  function writeCache(a) {
    try { localStorage.setItem(KEY, JSON.stringify(a)); } catch (e) {}
  }

  var all = readCache() || { mode: "all", theme: "light", font: "default", size: 15 };
  var override = false;
  apply(all);

  var token = null;
  try { token = localStorage.getItem("mychat_token"); } catch (e) {}

  function get(url) {
    return fetch(url, { headers: { Authorization: "Bearer " + token } })
      .then(function (r) { return r.ok ? r.json() : null; })
      .catch(function () { return null; });
  }

  // Load my "all chats" look from the account
  var ready = Promise.resolve();
  if (token) {
    ready = get("/api/chats/me/appearance").then(function (d) {
      if (d && d.appearance) {
        var a = d.appearance;
        all = { mode: a.mode === "contacts" ? "contacts" : "all", theme: a.theme || "light", font: a.font || "default", size: a.size || 15 };
        writeCache(all);
        if (!override) apply(all);
      }
    });
  }

  // Called by chat.html: use the contact's own look (if any)
  function forChat(chatId) {
    if (!token) return;
    ready.then(function () {
      if (all.mode !== "contacts") return;
      get("/api/chats/" + chatId + "/appearance").then(function (d) {
        if (!d || !d.appearance) return;
        var a = d.appearance;
        override = true;
        apply({ theme: a.theme || all.theme, font: a.font || all.font, size: a.size || all.size });
      });
    });
  }

  // Called by settings.html after "all chats" look changes
  function setAll(a) {
    all = { mode: a.mode === "contacts" ? "contacts" : "all", theme: a.theme, font: a.font, size: a.size };
    writeCache(all);
    if (!override) apply(all);
  }

  // Another page or frame changed the look: follow it
  window.addEventListener("storage", function (e) {
    if (e.key !== KEY || override) return;
    var a = readCache();
    if (a) { all = a; apply(all); }
  });

  window.MyChatLook = {
    THEMES: THEMES, THEME_NAMES: NAMES, LABELS: LABELS, FONTS: FONTS,
    fontCss: fontCss, vars: vars, apply: apply, setAll: setAll, forChat: forChat
  };
})();
