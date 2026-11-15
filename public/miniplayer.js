/* miniplayer.js
   Floating video player for chat pages (chat.html, index.html, group.html).
   - Drag it by the top bar. Resize it from the right edge, bottom edge or bottom-right corner.
   - "Watch video" is added to the 3 dots menu of the chat.
   - Size, place and video are remembered, so it comes back after you change page. */
(function () {
  // Inside a frame (laptop split screen): use the player of the main page
  var host = null;
  if (window.self !== window.top) {
    try { host = window.parent.MyChatMini || null; } catch (e) {}
    if (host) hookMenu(host);
    return;
  }
  var token = localStorage.getItem("mychat_token");
  if (!token) return;

  var KEY = "mychat_mini";
  var st = {};
  try { st = JSON.parse(localStorage.getItem(KEY) || "{}") || {}; } catch (e) { st = {}; }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) {} }

  var css =
    ".mc-mini{position:fixed;z-index:9000;display:none;flex-direction:column;background:#000;border-radius:12px;overflow:hidden;box-shadow:0 6px 22px rgba(0,0,0,.4);touch-action:none;color:#fff;font-family:system-ui,-apple-system,sans-serif}" +
    ".mc-bar{flex:none;height:32px;display:flex;align-items:center;gap:4px;padding:0 6px;background:rgba(20,20,20,.95);cursor:grab;font-size:12px;user-select:none;-webkit-user-select:none}" +
    ".mc-bar span{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}" +
    ".mc-bar button{flex:none;width:26px;height:26px;border:0;border-radius:50%;background:rgba(255,255,255,.18);color:#fff;font-size:13px;cursor:pointer;padding:0}" +
    ".mc-v{flex:1;min-height:0;position:relative;background:#000}" +
    ".mc-h{position:absolute;inset:0}.mc-h iframe{position:absolute;inset:0;width:100%;height:100%;border:0}" +
    ".mc-cover{position:absolute;inset:0;display:none;z-index:2}" +
    ".mc-rr{position:absolute;right:0;top:32px;bottom:26px;width:14px;cursor:ew-resize;z-index:3}" +
    ".mc-rb{position:absolute;left:0;right:26px;bottom:0;height:14px;cursor:ns-resize;z-index:3}" +
    ".mc-rc{position:absolute;right:0;bottom:0;width:26px;height:26px;cursor:nwse-resize;z-index:4}" +
    ".mc-rc:after{content:'';position:absolute;right:5px;bottom:5px;width:9px;height:9px;border-right:3px solid #fff;border-bottom:3px solid #fff;opacity:.8}" +
    ".mc-mini.min .mc-v,.mc-mini.min .mc-rr,.mc-mini.min .mc-rb,.mc-mini.min .mc-rc{display:none}" +
    ".mc-mini.min .mc-v{display:block;height:0;flex:none}" +
    ".mc-sheet{position:fixed;left:0;right:0;bottom:0;z-index:9100;display:none;flex-direction:column;height:70%;max-width:560px;margin:0 auto;background:var(--inb,#fff);color:var(--txt,#1c2a21);border-radius:16px 16px 0 0;box-shadow:0 -6px 24px rgba(0,0,0,.3);font-family:system-ui,-apple-system,sans-serif}" +
    ".mc-sh{display:flex;align-items:center;padding:12px 14px 6px;font-weight:600;font-size:16px}.mc-sh span{flex:1}" +
    ".mc-sh button{border:0;background:none;color:inherit;font-size:20px;cursor:pointer}" +
    ".mc-sr{display:flex;gap:8px;padding:4px 12px 8px}" +
    ".mc-sr input{flex:1;min-width:0;padding:9px 14px;border:1px solid var(--bd,#ccc);border-radius:20px;font-size:16px;background:var(--inb,#fff);color:var(--txt,#000);outline:none}" +
    ".mc-sr button{border:0;border-radius:20px;padding:0 16px;background:var(--accent,#4caf7a);color:#fff;font-weight:600;cursor:pointer}" +
    ".mc-ls{flex:1;overflow-y:auto;padding:4px 12px 14px}" +
    ".mc-it{display:flex;gap:10px;margin-bottom:10px;cursor:pointer}" +
    ".mc-it img{width:128px;aspect-ratio:16/9;object-fit:cover;border-radius:8px;flex:none;background:#ccc}" +
    ".mc-it b{display:block;font-size:13px;font-weight:500;line-height:1.3;max-height:52px;overflow:hidden}" +
    ".mc-it small{font-size:12px;color:var(--sub,#666)}" +
    ".mc-note{padding:24px 8px;text-align:center;color:var(--sub,#666);font-size:14px}";
  var sty = document.createElement("style");
  sty.textContent = css;
  document.head.appendChild(sty);

  var box, bar, holder, cover, titleEl, minBtn, sheet, listEl, searchInp;
  var player = null, timer = null, ytLoading = false, ytWait = [];

  function el(tag, cls, txt) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (txt !== undefined) e.textContent = txt;
    return e;
  }

  /* ---------- YouTube API ---------- */
  function loadYT(cb) {
    if (window.YT && window.YT.Player) { cb(); return; }
    ytWait.push(cb);
    if (ytLoading) return;
    ytLoading = true;
    var old = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = function () {
      if (old) { try { old(); } catch (e) {} }
      ytWait.splice(0).forEach(function (f) { f(); });
    };
    var s = document.createElement("script");
    s.src = "https://www.youtube.com/iframe_api";
    document.head.appendChild(s);
  }

  function destroy() {
    clearInterval(timer);
    if (player) { try { player.destroy(); } catch (e) {} player = null; }
    holder.innerHTML = "";
  }
  function tick() {
    try { if (player && player.getCurrentTime) { st.t = player.getCurrentTime(); save(); } } catch (e) {}
  }
  function onState(e) {
    if (e.data === 1) st.p = 1;
    else if (e.data === 2) st.p = 0;
    else if (e.data === 0) { st.p = 0; st.t = 0; }
    save();
  }
  function start(id, t, auto) {
    loadYT(function () {
      destroy();
      var d = document.createElement("div");
      holder.appendChild(d);
      player = new YT.Player(d, {
        videoId: id, width: "100%", height: "100%",
        playerVars: { autoplay: auto ? 1 : 0, playsinline: 1, rel: 0, start: Math.floor(t || 0) },
        events: { onStateChange: onState }
      });
      timer = setInterval(tick, 2000);
    });
  }

  function play(id, title) {
    st.id = id; st.title = title || ""; st.t = 0; st.p = 1; st.open = 1; st.min = 0;
    save();
    titleEl.textContent = st.title;
    layout();
    start(id, 0, true);
  }
  function closePlayer() {
    st.open = 0; st.id = ""; save();
    destroy();
    layout();
  }

  /* ---------- Place and size ---------- */
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function layout() {
    var W = window.innerWidth, H = window.innerHeight;
    var w = Math.min(st.w || 240, W);
    var h = Math.min(st.h || 180, H - 10);
    if (st.min) { w = Math.min(w, 200); h = 32; }
    var x = st.x == null ? W - w - 10 : st.x;
    var y = st.y == null ? 80 : st.y;
    x = clamp(x, 0, W - w);
    y = clamp(y, 0, H - h);
    box.style.width = w + "px";
    box.style.height = h + "px";
    box.style.left = x + "px";
    box.style.top = y + "px";
    box.className = "mc-mini" + (st.min ? " min" : "");
    box.style.display = st.open ? "flex" : "none";
    minBtn.textContent = st.min ? "\u25A2" : "\u2013";
  }

  // pointer helper for drag and resize
  function track(handle, begin, move) {
    handle.addEventListener("pointerdown", function (e) {
      if (e.target.tagName === "BUTTON") return;
      e.preventDefault();
      e.stopPropagation();
      try { handle.setPointerCapture(e.pointerId); } catch (x) {}
      cover.style.display = "block";
      var s = begin();
      function mv(ev) { move(s, ev.clientX - e.clientX, ev.clientY - e.clientY); layout(); }
      function up() {
        handle.removeEventListener("pointermove", mv);
        handle.removeEventListener("pointerup", up);
        handle.removeEventListener("pointercancel", up);
        cover.style.display = "none";
        save();
      }
      handle.addEventListener("pointermove", mv);
      handle.addEventListener("pointerup", up);
      handle.addEventListener("pointercancel", up);
    });
  }
  function cur() { return { x: box.offsetLeft, y: box.offsetTop, w: box.offsetWidth, h: box.offsetHeight }; }

  /* ---------- Video list (same videos and search as Entertainment) ---------- */
  function lang() { return localStorage.getItem("mychat_ytlang") || "te"; }
  function fmtViews(n) {
    n = Number(n) || 0;
    if (n >= 1e7) return (n / 1e7).toFixed(1).replace(".0", "") + " Cr views";
    if (n >= 1e5) return (n / 1e5).toFixed(1).replace(".0", "") + " L views";
    if (n >= 1e3) return (n / 1e3).toFixed(1).replace(".0", "") + "K views";
    return n + " views";
  }
  function note(t) { listEl.innerHTML = ""; listEl.appendChild(el("p", "mc-note", t)); }
  function loadList(path) {
    note("Loading...");
    fetch(path, { headers: { Authorization: "Bearer " + token } }).then(function (r) {
      return r.json().then(function (d) {
        if (!r.ok) throw new Error(d.error || "Could not load videos");
        return d.items || [];
      });
    }).then(function (items) {
      if (!items.length) { note("No videos found."); return; }
      listEl.innerHTML = "";
      items.forEach(function (v) {
        var row = el("div", "mc-it");
        var img = el("img");
        img.loading = "lazy";
        img.src = v.thumb;
        img.alt = "";
        var tx = el("div");
        tx.appendChild(el("b", "", v.title));
        tx.appendChild(el("small", "", v.channel + " \u00B7 " + fmtViews(v.views)));
        row.appendChild(img);
        row.appendChild(tx);
        row.onclick = function () { sheet.style.display = "none"; play(v.id, v.title); };
        listEl.appendChild(row);
      });
    }).catch(function (e) { note(e.message || "Could not load videos"); });
  }
  function search() {
    var q = searchInp.value.trim();
    if (q.length >= 2) loadList("/api/youtube/search?q=" + encodeURIComponent(q) + "&lang=" + lang());
    else if (!q) loadList("/api/youtube/feed?lang=" + lang());
  }
  function pick() {
    sheet.style.display = "flex";
    if (!sheet._loaded) { sheet._loaded = 1; loadList("/api/youtube/feed?lang=" + lang()); }
  }

  /* ---------- Build ---------- */
  function build() {
    box = el("div", "mc-mini");
    bar = el("div", "mc-bar");
    titleEl = el("span", "", st.title || "");
    var bPick = el("button", "", "\uD83D\uDD0D");
    bPick.type = "button"; bPick.title = "Choose video";
    minBtn = el("button", "", "\u2013");
    minBtn.type = "button"; minBtn.title = "Minimize";
    var bX = el("button", "", "\u2715");
    bX.type = "button"; bX.title = "Close";
    bar.appendChild(titleEl); bar.appendChild(bPick); bar.appendChild(minBtn); bar.appendChild(bX);
    var v = el("div", "mc-v");
    holder = el("div", "mc-h");
    cover = el("div", "mc-cover");
    v.appendChild(holder); v.appendChild(cover);
    var rr = el("div", "mc-rr"), rb = el("div", "mc-rb"), rc = el("div", "mc-rc");
    box.appendChild(bar); box.appendChild(v);
    box.appendChild(rr); box.appendChild(rb); box.appendChild(rc);
    document.body.appendChild(box);

    bPick.onclick = pick;
    minBtn.onclick = function () { st.min = st.min ? 0 : 1; save(); layout(); };
    bX.onclick = closePlayer;

    track(bar, cur, function (s, dx, dy) { st.x = s.x + dx; st.y = s.y + dy; st.w = s.w; st.h = s.h; if (st.min) { st.w = st.w || 240; } });
    track(rr, cur, function (s, dx) { st.x = s.x; st.y = s.y; st.w = clamp(s.w + dx, 150, window.innerWidth - s.x); st.h = s.h; });
    track(rb, cur, function (s, dx, dy) { st.x = s.x; st.y = s.y; st.w = s.w; st.h = clamp(s.h + dy, 100, window.innerHeight - s.y); });
    track(rc, cur, function (s, dx, dy) {
      st.x = s.x; st.y = s.y;
      st.w = clamp(s.w + dx, 150, window.innerWidth - s.x);
      st.h = clamp(s.h + dy, 100, window.innerHeight - s.y);
    });

    sheet = el("div", "mc-sheet");
    var sh = el("div", "mc-sh");
    sh.appendChild(el("span", "", "Watch a video"));
    var sx = el("button", "", "\u2715");
    sx.type = "button";
    sx.onclick = function () { sheet.style.display = "none"; };
    sh.appendChild(sx);
    var sr = el("div", "mc-sr");
    searchInp = el("input");
    searchInp.type = "search";
    searchInp.placeholder = "Search songs, comedy, movies";
    searchInp.autocomplete = "off";
    searchInp.enterKeyHint = "search";
    searchInp.onkeydown = function (e) { if (e.key === "Enter") search(); };
    var sb = el("button", "", "Search");
    sb.type = "button";
    sb.onclick = search;
    sr.appendChild(searchInp); sr.appendChild(sb);
    listEl = el("div", "mc-ls");
    sheet.appendChild(sh); sheet.appendChild(sr); sheet.appendChild(listEl);
    document.body.appendChild(sheet);
  }

  function hookMenu(api) {
    var old = window.MyChatChatMenu;
    window.MyChatChatMenu = {
      items: function () {
        var a = (old && old.items) ? old.items() : [];
        return a.concat([["Watch video", function () { api.pick(); }]]);
      }
    };
  }

  build();
  var api = { pick: pick, play: play, close: closePlayer };
  window.MyChatMini = api;
  hookMenu(api);
  layout();
  if (st.open && st.id) { titleEl.textContent = st.title || ""; start(st.id, st.t, st.p !== 0); }
  window.addEventListener("resize", layout);
  window.addEventListener("pagehide", function () { tick(); save(); });
})();
