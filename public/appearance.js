(function () {
  var KEY = "mychat_look";

  var THEMES = {
        light:    { bg: ["#ffffff", "#ffffff"], bar: ["#dff3e4", "#c9ebd3"], out: ["#e3f4c8", "#e3f4c8"], msgbg: "#ffffff", inbub: "#ffffff", intx: "#1c2a21", txt: "#1c2a21", sub: "#3f7a57", inb: "#ffffff", bd: "#e2e9e2", accent: "#4caf7a", otx: "#2a3d0b" },    dark:     { bg: ["#121b16", "#0b120e"], bar: ["#1b2a21", "#14201a"], out: ["#2d5a42", "#23473a"], txt: "#e6efe9", sub: "#8fc4a5", inb: "#22302a", bd: "#2c3d34", accent: "#3d9467", otx: "#e6efe9" },
    midnight: { bg: ["#000000", "#0a0f18"], bar: ["#0d0d0d", "#161b26"], out: ["#1f3b5c", "#2b5a8f"], txt: "#f2f2f2", sub: "#9a9a9a", inb: "#1a1a1a", bd: "#2a2a2a", accent: "#3b82c4", otx: "#f2f2f2" },
    ocean:    { bg: ["#eef5fb", "#d9eaf8"], bar: ["#d6e8f7", "#bcd9f2"], out: ["#cfe5f7", "#a9d0f2"], txt: "#14283a", sub: "#2f6a9b", inb: "#ffffff", bd: "#d3e2ef", accent: "#2f80c8", otx: "#14283a" },
    sunset:   { bg: ["#fbf3ec", "#fbe0cb"], bar: ["#f8dfc9", "#f6c9a5"], out: ["#f8dfc9", "#f5bf93"], txt: "#33200f", sub: "#a5551a", inb: "#ffffff", bd: "#efdccb", accent: "#e0762b", otx: "#33200f" },
    lavender: { bg: ["#f4f1fb", "#e4dbfa"], bar: ["#e3dbf6", "#d0c3f2"], out: ["#e3dbf6", "#c9b9f2"], txt: "#251d3a", sub: "#6a4fb0", inb: "#ffffff", bd: "#e0d9f0", accent: "#7b5fcf", otx: "#251d3a" },
    rose:     { bg: ["#fbf0f3", "#f9d9e3"], bar: ["#f7d9e2", "#f3bccf"], out: ["#f7d9e2", "#f2b3c9"], txt: "#35171f", sub: "#b03a62", inb: "#ffffff", bd: "#efd6de", accent: "#d4527f", otx: "#35171f" },
    coffee:   { bg: ["#f3ede6", "#e6d8c6"], bar: ["#e4d5c4", "#d3bea6"], out: ["#e4d5c4", "#d0b595"], txt: "#2e2118", sub: "#7a5232", inb: "#fffaf5", bd: "#e0d3c4", accent: "#8a5a35", otx: "#2e2118" },
    aurora:   { bg: ["#3a1c71", "#d76d77"], bar: ["#2b1458", "#3a1c71"], out: ["#7f5af0", "#2cb5e8"], txt: "#ffffff", sub: "#e6e0ff", inb: "#52308f", bd: "#7a5cb5", accent: "#7f5af0", otx: "#ffffff" },
    sunrise:  { bg: ["#ff9966", "#ff5e62"], bar: ["#e8704a", "#d94a50"], out: ["#ffe08a", "#ffb347"], txt: "#ffffff", sub: "#fff0e6", inb: "#e56f55", bd: "#f29a85", accent: "#ff5e62", otx: "#3a2200" },
    lagoon:   { bg: ["#0f9b8e", "#1e6fd9"], bar: ["#0b7f75", "#1556a8"], out: ["#7cf0d0", "#4cc9f0"], txt: "#ffffff", sub: "#dffcf6", inb: "#12877f", bd: "#4cb5ad", accent: "#0f9b8e", otx: "#08323a" },
    forest:   { bg: ["#134e4a", "#2d6a4f"], bar: ["#0e3b38", "#1f5039"], out: ["#95d5b2", "#52b788"], txt: "#ffffff", sub: "#d8f3dc", inb: "#1c5c4c", bd: "#3d8a73", accent: "#52b788", otx: "#08301f" }
  };
  var NAMES = ["light", "dark", "midnight", "ocean", "sunset", "lavender", "rose", "coffee", "aurora", "sunrise", "lagoon", "forest"];
  var LABELS = { light: "Light", dark: "Dark", midnight: "Midnight", ocean: "Ocean", sunset: "Sunset", lavender: "Lavender", rose: "Rose", coffee: "Coffee", aurora: "Aurora", sunrise: "Sunrise", lagoon: "Lagoon", forest: "Forest" };
  var FONTS = ["default", "Arial", "Verdana", "Georgia", "Times New Roman", "Courier New"];
  var DEFAULT_FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

  // Your bubble colour choices (1 to 8)
  var BUBBLES = [
    ["#dff3e4", "#bfe8cc"], ["#cfe5f7", "#a9d0f2"], ["#f8dfc9", "#f5bf93"], ["#e3dbf6", "#c9b9f2"],
    ["#f7d9e2", "#f2b3c9"], ["#7f5af0", "#2cb5e8"], ["#ff8a5c", "#ff5e8a"], ["#52b788", "#2d6a4f"]
  ];

  function svgUrl(s) { return 'url("data:image/svg+xml,' + encodeURIComponent(s) + '")'; }
  var WALLS = {
    None: "none",
    Dots: svgUrl('<svg xmlns="http://www.w3.org/2000/svg" width="22" height="22"><circle cx="3" cy="3" r="1.4" fill="rgba(128,128,128,0.35)"/></svg>'),
    Lines: svgUrl('<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"><path d="M0 16L16 0" stroke="rgba(128,128,128,0.28)" stroke-width="1"/></svg>'),
    Waves: svgUrl('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="14"><path d="M0 7Q10 0 20 7T40 7" fill="none" stroke="rgba(128,128,128,0.3)" stroke-width="1.2"/></svg>')
  };
  var WALL_NAMES = ["None", "Dots", "Lines", "Waves"];

  // Pages the look can apply on
 var PAGES = ["home", "chats", "lock", "locked", "entertainment", "tasks", "settings"];
var PAGE_LABELS = { home: "Home", chats: "Chats", lock: "Hide and lock", locked: "Locked page", entertainment: "Entertainment", tasks: "Tasks", settings: "Settings" };

  var DEF = { mode: "all", theme: "light", font: "default", size: 15 };
  var SET_KEYS = ["theme", "bub", "size", "font", "wp"];

  function fontCss(f) {
    if (f === "Georgia" || f === "Times New Roman") return '"' + f + '", serif';
    if (f === "Courier New") return '"Courier New", monospace';
    if (f === "Arial" || f === "Verdana") return '"' + f + '", sans-serif';
    return DEFAULT_FONT;
  }
  function grad(a) { return "linear-gradient(160deg," + a[0] + "," + a[1] + ")"; }
  function lum(h) {
    var n = parseInt(String(h).slice(1), 16);
    return 0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255);
  }

  // Turns a look into CSS variables
  function vars(a) {
    a = a || {};
    var t = THEMES[a.theme] || THEMES.light;
    var s = Number(a.size);
    if (!(s >= 12 && s <= 24)) s = 15;
    var b = Number(a.bub);
    var hasB = b >= 1 && b <= 8;
    var o = hasB ? BUBBLES[b - 1] : t.out;
    var otx = hasB ? (lum(o[0]) > 150 ? "#1c2a21" : "#ffffff") : t.otx;
    var img = "none", size = "auto";
    if (a.wp === "custom" && a.custom) {
      img = 'url("' + String(a.custom).replace(/"/g, "%22").replace("/upload/", "/upload/w_1200,q_auto/") + '")';
      size = "cover";
    } else if (a.wp && WALLS[a.wp]) {
      img = WALLS[a.wp];
    }
    var dim = img === "none" ? 0 : Math.max(0, Math.min(60, Number(a.dim) || 0)) / 100;
    return {
      "--bg": grad(t.bg), "--bar": grad(t.bar), "--txt": t.txt, "--sub": t.sub,
     "--msg-bg": t.msgbg || "transparent", "--inb": t.inb, "--in-bub": t.inbub || t.inb, "--in-txt": t.intx || t.txt, "--bd": t.bd, "--out": grad(o), "--otx": otx, "--accent": t.accent,
      "--font": fontCss(a.font), "--msg-size": Math.round(s) + "px",
      "--wp-img": img, "--wp-size": size, "--wp-dim": String(dim)
    };
  }

  var root = document.documentElement;
  function apply(a) {
     var v = vars(a);
    root.setAttribute("data-theme", (a && a.theme) || "light");
     for (var k in v) root.style.setProperty(k, v[k]);
    var zs = parseInt(v["--msg-size"], 10);
    root.style.zoom = (pageKey() === "chats" || !(zs >= 12 && zs <= 24)) ? "" : String(Math.round(zs / 15 * 100) / 100);
  }

  // EDIT 1: group.html counts as the "Chats" page (same as chat.html)
  function pageKey() {
    var p = (location.pathname.split("/").pop() || "index.html").toLowerCase();
    if (p === "chat.html" || p === "group.html" || p === "official.html") return "chats";
    if (p === "locked.html") return "locked";
    if (p === "entertainment.html") return "entertainment";
    if (p === "tasks.html") return "tasks";
    if (p === "settings.html") return "settings";
    return "home";
  }

  function normalize(a) {
    a = a && typeof a === "object" ? a : {};
    var o = {
      mode: a.mode === "contacts" ? "contacts" : "all",
      theme: THEMES[a.theme] ? a.theme : "light",
      font: a.font || "default",
      size: a.size || 15
    };
    if (a.bub) o.bub = a.bub;
    if (a.wp) o.wp = a.wp;
    if (a.custom) o.custom = a.custom;
    if (a.dim) o.dim = a.dim;
      if (Array.isArray(a.pages)) o.pages = a.pages.slice();
    if (a.pg && typeof a.pg === "object") {
      o.pg = {};
      SET_KEYS.forEach(function (k) {
        if (Array.isArray(a.pg[k])) o.pg[k] = a.pg[k].slice();
      });
    }
    return o;
  }

  function merge(base, over) {
    var o = {};
    for (var k in base) o[k] = base[k];
    for (var j in over) if (j !== "pages" && j !== "mode") o[j] = over[j];
    return o;
  }

  function readCache() {
    try { return JSON.parse(localStorage.getItem(KEY) || "null"); } catch (e) { return null; }
  }
  function writeCache(a) {
    try { localStorage.setItem(KEY, JSON.stringify(a)); } catch (e) {}
  }

  var all = normalize(readCache() || DEF);
  var chatLook = null;
  var override = false;

   function pagesFor(a, k) {
    if (a && a.pg && Array.isArray(a.pg[k])) return a.pg[k];
    return a && Array.isArray(a.pages) ? a.pages : null;
  }
  function pageOn(a, k) {
    var p = pagesFor(a, k);
    return !p || p.indexOf(pageKey()) >= 0;
  }
  function forPage(a) {
    var o = {};
    for (var j in a) o[j] = a[j];
    if (!pageOn(a, "theme")) o.theme = DEF.theme;
    if (!pageOn(a, "font")) o.font = DEF.font;
    if (!pageOn(a, "size")) o.size = DEF.size;
    if (!pageOn(a, "bub")) delete o.bub;
    if (!pageOn(a, "wp")) { delete o.wp; delete o.custom; delete o.dim; }
    return o;
  }
  function show() {
    var base = forPage(all);
    if (override) apply(merge(base, chatLook || {}));
    else apply(base);
  }
  show();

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
      if (!d) return;
      all = normalize(d.appearance);
      writeCache(all);
      show();
    });
  }

  // Called by chat.html: use this chat's own look (if it has one)
  function forChat(chatId) {
    if (!token) return;
    ready.then(function () {
      get("/api/chats/" + chatId + "/appearance").then(function (d) {
        if (!d || !d.appearance) return;
        chatLook = d.appearance;
        override = true;
        show();
      });
    });
  }

  // EDIT 2: called by group.html (and again when the group look changes).
  // Priority: my own group look > the admin's group look > my normal "all chats" look.
  // The server already works this out and sends it as "effective".
  function forGroup(groupId) {
    if (!token) return;
    ready.then(function () {
      get("/api/groups/" + groupId + "/appearance").then(function (d) {
        if (!d) return;
        if (d.effective) {
          chatLook = d.effective;
          override = true;
        } else {
          chatLook = null;
          override = false;
        }
        show();
      });
    });
  }

  // Called by settings.html after the "all chats" look changes
  function setAll(a) {
    all = normalize(a);
    writeCache(all);
    show();
  }

  // Another page or frame changed the look: follow it
  window.addEventListener("storage", function (e) {
    if (e.key !== KEY) return;
    var a = readCache();
    if (a) { all = normalize(a); show(); }
  });
  // Initials for circles without a photo: "Jeevan Derangula" = JD, "Jeevan" = J
  window.MyChatInitials = function (name) {
    var s = String(name || "").replace(/[^\p{L}\p{N}\s]/gu, " ").trim();
    var w = s.split(/\s+/).filter(Boolean);
    if (!w.length) return "?";
    var a = Array.from(w[0])[0] || "";
    var b = w.length > 1 ? (Array.from(w[1])[0] || "") : (Array.from(w[0])[1] || "");
    return (a + b).toUpperCase();
  };
  // EDIT 3: forGroup is added to the public API
  window.MyChatLook = {
    THEMES: THEMES, THEME_NAMES: NAMES, LABELS: LABELS, FONTS: FONTS,
    BUBBLES: BUBBLES, WALLS: WALLS, WALL_NAMES: WALL_NAMES,
    PAGES: PAGES, PAGE_LABELS: PAGE_LABELS, DEF: DEF,
    fontCss: fontCss, vars: vars, apply: apply, setAll: setAll, forChat: forChat, forGroup: forGroup,
    pageKey: pageKey, grad: grad
  };
})();
