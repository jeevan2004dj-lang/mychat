/* chatpanel.js
   Chat for the Entertainment page.
   - The chat button shows ONLY while a long video or a Short is playing.
   - Tap it: a picker opens with chats AND groups, A to Z, with a search icon.
   - Pick one: a floating live chat opens over the video (phone).
   - Keyboard open: the video grows to fill the space above the keyboard.
   - Wide screens: the chat opens as a small card at the bottom right. */
(function () {
  var token = localStorage.getItem("mychat_token");
  if (!token) return;

  var KEY = "mychat_cp2";
  var st = {};
  try { st = JSON.parse(localStorage.getItem(KEY) || "{}") || {}; } catch (e) { st = {}; }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) {} }

  var css =
    ".cp-fab{position:fixed;right:14px;bottom:18px;z-index:8999;width:56px;height:56px;border:0;border-radius:50%;background:var(--accent,#1D9E75);color:#fff;font-size:24px;cursor:grab;touch-action:none;box-shadow:0 4px 14px rgba(0,0,0,.35);display:none}" +
    ".cp-fab b{position:absolute;top:-4px;right:-2px;min-width:18px;height:18px;border-radius:9px;background:#d23b3b;color:#fff;font-size:11px;line-height:18px;padding:0 5px;display:none}" +
    ".cp-panel{position:fixed;z-index:9000;display:none;flex-direction:column;overflow:hidden;right:12px;bottom:12px;width:380px;height:480px;max-height:calc(100% - 24px);background:var(--inb,#fff);color:var(--txt,#1c2a21);border:1px solid var(--bd,#ccc);border-radius:16px;box-shadow:0 6px 24px rgba(0,0,0,.3)}" +
    ".cp-h{flex:none;height:42px;display:flex;align-items:center;gap:4px;padding:0 6px;background:var(--bar,#dff3e4);border-bottom:1px solid var(--bd,#ccc);font-weight:600;font-size:15px}" +
    ".cp-h span{flex:1;padding-left:6px}" +
    ".cp-h button{border:0;background:none;color:inherit;font-size:20px;width:36px;height:36px;cursor:pointer}" +
    ".cp-f{flex:1;min-height:0;width:100%;border:0;background:var(--inb,#fff)}" +
    ".cp-sheet{position:fixed;z-index:9001;display:none;right:12px;bottom:12px;width:380px;max-width:calc(100% - 24px);height:284px;background:#262624;color:#fff;border-radius:14px;overflow:hidden;box-shadow:0 6px 24px rgba(0,0,0,.4);font-family:inherit}" +
    ".cp-sh{height:44px;display:flex;align-items:center;gap:10px;padding:0 12px;font-size:15px;box-sizing:border-box}" +
    ".cp-sh small{font-size:12px;color:#b4b2a9}" +
    ".cp-sh button{border:0;background:none;color:#fff;padding:6px;display:flex;align-items:center;cursor:pointer}" +
    ".cp-q{flex:1;min-width:0;height:32px;border:0;border-radius:16px;background:rgba(255,255,255,.92);color:#222;font-size:16px;padding:0 12px;outline:none;font-family:inherit;box-sizing:border-box}" +
    ".cp-list{height:240px;overflow-y:auto;-webkit-overflow-scrolling:touch;overscroll-behavior:contain}" +
    ".cp-row{height:48px;display:flex;gap:10px;align-items:center;padding:0 12px;cursor:pointer;box-sizing:border-box}" +
    ".cp-row:active{background:rgba(255,255,255,.08)}" +
    ".cp-av{width:32px;height:32px;flex:none;border-radius:50%;background:#534AB7 center/cover no-repeat;display:flex;align-items:center;justify-content:center;font-size:12px;color:#fff}" +
    ".cp-rt{min-width:0;flex:1}" +
    ".cp-top{display:flex;align-items:center;gap:6px;min-width:0}" +
    ".cp-rn{font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}" +
    ".cp-tag{flex:none;font-size:10px;padding:1px 6px;border-radius:8px;background:rgba(255,255,255,.18);color:#dff3e4}" +
    ".cp-rs{font-size:11px;color:#b4b2a9;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}" +
            ".cp-note{padding:18px;font-size:13px;color:#b4b2a9;text-align:center}" +
       ".cp-vl{position:fixed;z-index:9002;display:none;pointer-events:none}" +
    ".cp-vs{position:absolute;left:0;right:0;bottom:0;height:56px;display:flex;align-items:center;justify-content:space-around;background:rgba(0,0,0,.55);opacity:0;pointer-events:none;transition:opacity .2s}" +
    ".cp-vl.on .cp-vs{opacity:1;pointer-events:auto}" +
    ".cp-vs button{border:0;background:none;color:#fff;width:44px;height:44px;border-radius:50%;padding:0;display:flex;align-items:center;justify-content:center}" +
    ".cp-vs button.pp{background:rgba(255,255,255,.22);width:48px;height:48px}" +
           ".cp-rz{position:absolute;z-index:5;touch-action:none}" +
    ".cp-rz.l{left:0;top:22px;bottom:0;width:12px;cursor:ew-resize}" +
    ".cp-rz.t{top:0;left:22px;right:0;height:12px;cursor:ns-resize}" +
    ".cp-rz.tl{left:0;top:0;width:22px;height:22px;cursor:nwse-resize;background:linear-gradient(135deg,rgba(0,0,0,.35) 0 35%,transparent 35%)}" +
    ".cp-pg{position:fixed;left:0;right:0;top:0;height:100%;z-index:9600;display:none;flex-direction:column;background:#262624;color:#fff}" +
    ".cp-pg .cp-sh,.cp-pg .cp-chips,.cp-pg .cp-pl,.cp-foot{width:100%;max-width:600px;margin:0 auto;box-sizing:border-box}" +
    ".cp-pg .cp-sh{flex:none;height:50px;padding:0 8px}" +
    ".cp-chips{flex:none;height:46px;display:flex;align-items:center;gap:6px;overflow-x:auto;padding:0 12px;border-bottom:1px solid rgba(255,255,255,.15)}" +
    ".cp-none{font-size:12px;color:#b4b2a9;white-space:nowrap}" +
    ".cp-chip{flex:none;display:flex;align-items:center;gap:6px;height:32px;padding:0 10px 0 4px;border:0;border-radius:16px;background:rgba(255,255,255,.14);color:#fff;font-size:12px;font-family:inherit;cursor:pointer}" +
    ".cp-chip .cp-av{width:24px;height:24px;font-size:10px}.cp-chip i{font-style:normal;font-size:11px}" +
    ".cp-pl{flex:1;min-height:0;overflow-y:auto;-webkit-overflow-scrolling:touch;overscroll-behavior:contain}" +
    ".cp-row.sel{background:rgba(255,255,255,.07)}" +
    ".cp-ck{width:22px;height:22px;flex:none;border-radius:50%;box-sizing:border-box;border:2px solid rgba(255,255,255,.4);display:flex;align-items:center;justify-content:center}" +
    ".cp-row.sel .cp-ck{background:#1D9E75;border-color:#1D9E75}.cp-ck svg{width:14px;height:14px}" +
    ".cp-foot{flex:none;padding:10px 12px;border-top:1px solid rgba(255,255,255,.15)}" +
    ".cp-send{width:100%;height:42px;border:0;border-radius:21px;background:rgba(255,255,255,.14);color:#b4b2a9;font-size:15px;font-family:inherit;cursor:pointer}" +
    ".cp-send.on{background:#1D9E75;color:#fff}" +
    ".cp-pop{position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);z-index:9700;display:none;width:220px;background:#3a3a38;color:#fff;border-radius:12px;padding:16px;text-align:center;font-size:14px;line-height:1.5;box-shadow:0 6px 24px rgba(0,0,0,.5)}" +
    ".cp-warn{position:fixed;left:0;right:0;top:0;height:100%;z-index:9700;display:none;align-items:center;justify-content:center;background:rgba(0,0,0,.55);color:#fff}" +
    ".cp-wbox{width:250px;background:#3a3a38;border-radius:12px;padding:16px;font-size:16px}.cp-wbox p{margin:6px 0 14px;font-size:13px;color:#d3d1c7}" +
    ".cp-wrow{display:flex;gap:8px;justify-content:flex-end}" +
    ".cp-wrow button{padding:8px 16px;border:1px solid rgba(255,255,255,.4);border-radius:18px;background:none;color:#fff;font-size:13px;font-family:inherit;cursor:pointer}" +
    ".cp-wrow button.go{background:#1D9E75;border-color:#1D9E75}" +
    ".cp-vsh{position:fixed;z-index:9003;display:none;gap:10px}" +
    ".cp-vsh button{width:44px;height:44px;border:0;border-radius:50%;padding:0;background:rgba(0,0,0,.65);color:#fff;display:flex;align-items:center;justify-content:center;cursor:pointer}" +
    ".cp-toast{position:fixed;left:50%;top:35%;transform:translateX(-50%);z-index:9800;display:none;background:#222;color:#fff;border:1px solid rgba(255,255,255,.25);font-size:13px;padding:9px 16px;border-radius:20px;white-space:nowrap}" +
      ".cp-pg,.cp-wbox,.cp-pop{background:var(--bg,#fff);color:var(--txt,#1c2a21)}" +
    ".cp-pg .cp-sh{background:var(--bar,#dff3e4)}.cp-pg .cp-sh button{color:var(--txt,#1c2a21)}" +
    ".cp-sbox{flex:none;display:flex;align-items:center;gap:8px;width:calc(100% - 24px);max-width:576px;height:42px;margin:8px auto;padding:0 14px;box-sizing:border-box;border:1px solid var(--bd,#ccc);border-radius:22px;background:var(--inb,#fff);color:var(--sub,#5f6b64)}" +
    ".cp-sbox svg{flex:none}.cp-sbox .cp-q{height:100%;padding:0;border-radius:0;background:transparent;color:var(--txt,#1c2a21)}" +
    ".cp-chips,.cp-foot{border-color:var(--bd,#ccc)}.cp-foot{flex:none;border-top:0;border-bottom:1px solid var(--bd,#ccc);padding:8px 12px}" +
    ".cp-pl{padding-bottom:90px}" +
    ".cp-none,.cp-pg .cp-rs,.cp-pg .cp-note,.cp-wbox p{color:var(--sub,#5f6b64)}" +
    ".cp-chip,.cp-pg .cp-tag{background:var(--bar,#dff3e4);color:var(--txt,#1c2a21)}" +
    ".cp-row.sel,.cp-pg .cp-row:active{background:var(--bar,#dff3e4)}" +
    ".cp-ck{border-color:var(--sub,#5f6b64)}.cp-row.sel .cp-ck{background:var(--accent,#1D9E75);border-color:var(--accent,#1D9E75);color:#fff}" +
    ".cp-send{background:var(--bd,#ccc);color:var(--sub,#5f6b64)}.cp-send.on{background:var(--accent,#1D9E75);color:#fff}" +
    ".cp-wbox,.cp-pop{border:1px solid var(--bd,#ccc)}" +
    ".cp-wrow button{border-color:var(--bd,#ccc);color:var(--txt,#1c2a21)}.cp-wrow button.go{background:var(--accent,#1D9E75);border-color:var(--accent,#1D9E75);color:#fff}" +
         ".cp-pg{background:#f4faf4;background:color-mix(in srgb,var(--bar,#dff3e4) 35%,var(--bg,#fff))}" +
    ".cp-pg .cp-sh{position:relative;height:80px;padding:0 8px 14px;font-size:18px;font-weight:600}" +
    ".cp-pg .cp-sh::before,.cp-pg .cp-sh::after{content:'';position:absolute;left:0;right:0;bottom:-1px;height:22px;pointer-events:none;-webkit-mask:var(--w) center/100% 100% no-repeat;mask:var(--w) center/100% 100% no-repeat}" +
    ".cp-pg .cp-sh::before{--w:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 340 22' preserveAspectRatio='none'%3E%3Cpath d='M0 4C70-6 130 20 210 10S300-2 340 6V22H0Z'/%3E%3C/svg%3E\");background:var(--accent,#1D9E75);opacity:.2}" +
    ".cp-pg .cp-sh::after{--w:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 340 22' preserveAspectRatio='none'%3E%3Cpath d='M0 15C80 8 150 22 230 16S310 13 340 15V22H0Z'/%3E%3C/svg%3E\");background:#f4faf4;background:color-mix(in srgb,var(--bar,#dff3e4) 35%,var(--bg,#fff))}" +
    ".cp-pg .cp-chips{border-bottom:0}" +
    ".cp-pg .cp-pl{flex:0 1 auto;width:calc(100% - 20px);max-width:580px;margin:6px auto 10px;padding:6px 0;background:var(--inb,#fff);border:1px solid var(--bd,#ccc);border-radius:18px}" +
    ".cp-pg .cp-row{height:58px}" +
    ".cp-pg .cp-pl .cp-av{width:40px;height:40px;font-size:14px}" +
    ".cp-pg .cp-foot{margin-top:auto;border-bottom:0;border-top:1px solid var(--bd,#ccc);padding:10px 12px calc(10px + env(safe-area-inset-bottom,0px))}" +
         ".cp-pg,.cp-pg .cp-sh::after{background:var(--bg,#fff)}" +
    ".cp-pg .cp-row.sel{background:none}" +
    ".cp-pg .cp-send,.cp-pg .cp-send.on{height:48px;border-radius:26px;background:#eaf3de;color:#173404;border:1.5px solid #3b6d11;font-size:15px;font-weight:600}" +
    ".cp-pg .cp-send:not(.on){opacity:.55}" +
    "@media (min-width:701px){.cp-pg{left:auto;width:380px;border-left:1px solid var(--bd,#ccc)}}" +
    "@media (min-width:1500px){html.cp-share body{padding-right:380px!important;box-sizing:border-box}}" +
         "@media (min-width:701px),(hover:hover){.cp-pg{bottom:0!important;height:auto!important}}" +
     "@media (max-width:700px){" +
    ".cp-rz{display:none}" +
    ".cp-panel{left:0;right:0;width:100%;max-height:none;border:0;border-radius:0;box-shadow:none;background:transparent}" +
    ".cp-h{display:none}" +
    ".cp-f{background:transparent}" +
    ".cp-sheet{left:0;right:0;width:100%;max-width:none;bottom:0;border-radius:14px 14px 0 0}" +
    "}";
  var sty = document.createElement("style");
  sty.textContent = css;
  document.head.appendChild(sty);

  function el(tag, cls, txt) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (txt !== undefined) e.textContent = txt;
    return e;
  }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function isPhone() { return window.innerWidth <= 700; }
  function svg(inner) {
    return '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + inner + "</svg>";
  }
  var I_SEARCH = '<circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>';
  var I_BACK = '<line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/>';
  var I_CLOSE = '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>';
  function iconBtn(inner, label, fn) {
    var b = el("button");
    b.type = "button";
    b.setAttribute("aria-label", label);
    b.innerHTML = svg(inner);
    b.onclick = fn;
    return b;
  }

  var view = "none";     // none | pick | chat
  var mode = "";         // "" | long | short  (what is playing)
   var liveSent = false;
  var kbSent = false;
  var inpFocus = false;
  window.addEventListener("message", function (e) {
    if (!e.data || typeof e.data.mychatFocus !== "boolean") return;
    if (e.source !== frame.contentWindow) return;
    inpFocus = e.data.mychatFocus;
    layout();
  });

  /* ---------- chat button ---------- */
  var fab = el("button", "cp-fab", "\uD83D\uDCAC");
  fab.type = "button";
  fab.setAttribute("aria-label", "Open chat");
  var badge = el("b");
  fab.appendChild(badge);

  /* ---------- chat panel (iframe) ---------- */
  var panel = el("div", "cp-panel");
  var head = el("div", "cp-h");
  var back = el("button", "", "\u2190");
  back.type = "button";
  back.setAttribute("aria-label", "Back to chats");
  var title = el("span", "", "Chat");
  var xb = el("button", "", "\u2715");
  xb.type = "button";
  xb.setAttribute("aria-label", "Close chat");
  head.appendChild(back); head.appendChild(title); head.appendChild(xb);
  var frame = el("iframe", "cp-f");
  frame.title = "Chat";
  panel.appendChild(head); panel.appendChild(frame);

   function mkRz(cls, sx, sy) {
    var h = el("div", "cp-rz " + cls);
    h.addEventListener("pointerdown", function (e) {
      e.preventDefault();
      var x0 = e.clientX, y0 = e.clientY;
      var r = panel.getBoundingClientRect(), w0 = r.width, h0 = r.height;
      var cover = el("div");
      cover.style.cssText = "position:fixed;inset:0;z-index:9999;cursor:" + getComputedStyle(h).cursor + ";touch-action:none";
      document.body.appendChild(cover);
      try { cover.setPointerCapture(e.pointerId); } catch (x) {}
      function mv(ev) {
        if (sx) st.pw = clamp(Math.round(w0 - (ev.clientX - x0)), 280, window.innerWidth - 24);
        if (sy) st.ph = clamp(Math.round(h0 - (ev.clientY - y0)), 240, window.innerHeight - 24);
        layout();
      }
      function up() {
        cover.removeEventListener("pointermove", mv);
        cover.removeEventListener("pointerup", up);
        cover.removeEventListener("pointercancel", up);
        if (cover.parentNode) cover.parentNode.removeChild(cover);
        save();
      }
      cover.addEventListener("pointermove", mv);
      cover.addEventListener("pointerup", up);
      cover.addEventListener("pointercancel", up);
    });
    panel.appendChild(h);
  }
  mkRz("l", true, false);
  mkRz("t", false, true);
  mkRz("tl", true, true);

  /* ---------- picker (chats and groups) ---------- */
  var sheet = el("div", "cp-sheet");
  var sh = el("div", "cp-sh");
  var list = el("div", "cp-list");
  sheet.appendChild(sh); sheet.appendChild(list);
  var qInp = el("input", "cp-q");
  qInp.type = "search";
  qInp.placeholder = "Search chats and groups";
  qInp.autocomplete = "off";
  qInp.setAttribute("enterkeyhint", "search");
  var items = [], loaded = false, searching = false, query = "";

  document.body.appendChild(panel);
  document.body.appendChild(sheet);
    document.body.appendChild(fab);

  /* ---------- video buttons (long video, keyboard open) ---------- */
  var vl = el("div", "cp-vl");
  var vs = el("div", "cp-vs");
  var vtm = null, ppBtn = null;
  var V_PREV = '<rect x="5" y="5" width="2.5" height="14"/><polygon points="19,5 19,19 8,12"/>';
  var V_NEXT = '<polygon points="5,5 5,19 16,12"/><rect x="16.5" y="5" width="2.5" height="14"/>';
  var V_PLAY = '<polygon points="7,4 20,12 7,20"/>';
  var V_PAUSE = '<rect x="6" y="5" width="4" height="14"/><rect x="14" y="5" width="4" height="14"/>';
  var V_BACK = '<path d="M12 5V1L7 6l5 5V7a6 6 0 1 1-6 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><text x="12" y="17" font-size="7" text-anchor="middle" fill="currentColor">10</text>';
  var V_FWD = '<path d="M12 5V1l5 5-5 5V7a6 6 0 1 0 6 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><text x="12" y="17" font-size="7" text-anchor="middle" fill="currentColor">10</text>';
  function vsvg(inner) {
    return '<svg width="26" height="26" viewBox="0 0 24 24" fill="currentColor">' + inner + "</svg>";
  }
  function hp() { try { return window.homePlayer || null; } catch (e) { return null; } }
  function vhide() { vl.classList.remove("on"); }
  function drawPP() {
    var p = hp(), playing = false;
    try { playing = !!p && p.getPlayerState() === 1; } catch (e) {}
    if (ppBtn) ppBtn.innerHTML = vsvg(playing ? V_PAUSE : V_PLAY);
  }
  function vshow() {
    vl.classList.add("on");
    drawPP();
    shShow();
    clearTimeout(vtm);
    vtm = setTimeout(vhide, 3000);
  }
  function vbtn(inner, label, fn, cls) {
    var b = el("button", cls || "");
    b.type = "button";
    b.setAttribute("aria-label", label);
    b.innerHTML = vsvg(inner);
    b.onclick = fn;
    vs.appendChild(b);
    return b;
  }
  vbtn(V_PREV, "Previous video", function () { if (window.playAt) window.playAt(window.playIdx - 1); });
  vbtn(V_BACK, "Back 10 seconds", function () {
    var p = hp(); if (!p) return;
    try { p.seekTo(Math.max(0, p.getCurrentTime() - 10), true); } catch (e) {}
  });
  ppBtn = vbtn(V_PLAY, "Play or pause", function () {
    var p = hp(); if (!p) return;
    try { if (p.getPlayerState() === 1) p.pauseVideo(); else p.playVideo(); } catch (e) {}
    setTimeout(drawPP, 250);
  }, "pp");
  vbtn(V_FWD, "Forward 10 seconds", function () {
    var p = hp(); if (!p) return;
    try { p.seekTo(p.getCurrentTime() + 10, true); } catch (e) {}
  });
  vbtn(V_NEXT, "Next video", function () { if (window.playNext) window.playNext(); });
  vl.appendChild(vs);
  document.body.appendChild(vl);
  ["pointerdown", "mousedown"].forEach(function (n) {
    vl.addEventListener(n, function (e) { e.preventDefault(); });
  });
  vl.addEventListener("click", vshow);

  function vcSync(on) {
    var b = document.getElementById("playerBox");
    if (!on || !b) { vl.style.display = "none"; vhide(); clearTimeout(vtm); return; }
    var r = b.getBoundingClientRect();
    vl.style.left = r.left + "px";
    vl.style.top = r.top + "px";
    vl.style.width = r.width + "px";
    vl.style.height = r.height + "px";
    vl.style.display = "block";
  }

  function get(path) {
    return fetch(path, { headers: { Authorization: "Bearer " + token } })
      .then(function (r) { return r.ok ? r.json() : {}; })
      .catch(function () { return {}; });
  }

  function lastText(c) {
    var keys = ["last_text", "last_message", "last_msg", "lastMessage"];
    for (var i = 0; i < keys.length; i++) {
      if (typeof c[keys[i]] === "string" && c[keys[i]]) return c[keys[i]];
    }
    return "";
  }

  function drawHead() {
    sh.innerHTML = "";
    if (searching) {
      sh.appendChild(iconBtn(I_BACK, "Back", endSearch));
      sh.appendChild(qInp);
    } else {
      sh.appendChild(el("span", "", "Chats and groups"));
      sh.appendChild(el("small", "", "A to Z"));
      var sp = el("span");
      sp.style.flex = "1";
      sh.appendChild(sp);
      sh.appendChild(iconBtn(I_SEARCH, "Search", startSearch));
      sh.appendChild(iconBtn(I_CLOSE, "Close", closeAll));
    }
  }

  function drawList() {
    list.innerHTML = "";
    if (!loaded) { list.appendChild(el("div", "cp-note", "Loading...")); return; }
    var q = query.trim().toLowerCase();
    var a = items.filter(function (c) {
      return !q || String(c.name || "").toLowerCase().indexOf(q) >= 0;
    });
    a.sort(function (x, y) {
      return String(x.name || "").localeCompare(String(y.name || ""), undefined, { sensitivity: "base" });
    });
    if (!a.length) { list.appendChild(el("div", "cp-note", "Nothing found")); return; }
    a.forEach(function (c) {
      var isG = c.kind === "group";
      var row = el("div", "cp-row");
      var av = el("div", "cp-av");
      if (c.avatar) {
        av.style.backgroundImage = 'url("' + String(c.avatar).replace("/upload/", "/upload/w_100,h_100,c_fill" + (isG ? "" : ",g_face") + "/").replace(/"/g, "") + '")';
      } else {
        av.textContent = String(c.name || "?").slice(0, 1).toUpperCase();
      }
      var tx = el("div", "cp-rt");
      var top = el("div", "cp-top");
      top.appendChild(el("span", "cp-rn", c.name));
      if (isG) top.appendChild(el("span", "cp-tag", "Group"));
      tx.appendChild(top);
      if (c.sub) tx.appendChild(el("div", "cp-rs", c.sub));
      row.appendChild(av); row.appendChild(tx);
      row.onclick = function () { openChat(c); };
      list.appendChild(row);
    });
    list.scrollTop = 0;
  }

  function startSearch() {
    searching = true;
    query = "";
    qInp.value = "";
    drawHead();
    drawList();
    qInp.focus();
  }
  function endSearch() {
    searching = false;
    query = "";
    qInp.value = "";
    qInp.blur();
    drawHead();
    drawList();
    layout();
  }
  qInp.oninput = function () { query = qInp.value; drawList(); };
  qInp.onkeydown = function (e) { if (e.key === "Enter") qInp.blur(); };

  function loadChats() {
    Promise.all([get("/api/chats"), get("/api/groups")]).then(function (r) {
      var out = [];
      (r[0].chats || []).forEach(function (c) {
        out.push({ kind: "chat", id: c.id, name: c.other_name || "Chat", avatar: c.other_avatar || "", sub: lastText(c) });
      });
      (r[1].groups || []).forEach(function (g) {
        if (Number(g.locked) === 1) return;
        out.push({ kind: "group", id: g.id, name: g.name || "Group", avatar: g.avatar_url || "", sub: lastText(g) });
      });
      items = out;
      loaded = true;
      drawList();
      if (sh_) drawPgList();
    });
  }

  /* ---------- open / close ---------- */
  function clearFrame() { try { frame.src = "about:blank"; } catch (e) {} }

  function openPicker() {
    view = "pick";
    searching = false;
    query = "";
    qInp.value = "";
    panel.style.display = "none";
    clearFrame();
    sheet.style.display = "block";
    fab.style.display = "none";
    drawHead();
    drawList();
    loadChats();
    layout();
  }

   function openChat(c) {
    inpFocus = false;
    view = "chat";
    searching = false;
    try { qInp.blur(); } catch (e) {}
    sheet.style.display = "none";
    title.textContent = c.name || "Chat";
    if (c.kind === "group") {
      frame.src = "group.html?id=" + encodeURIComponent(c.id) + "&name=" + encodeURIComponent(c.name || "Group") + "&embed=1&v=17";
    } else {
      frame.src = "chat.html?id=" + encodeURIComponent(c.id) + "&name=" + encodeURIComponent(c.name || "Chat") + "&v=17";
    }
    panel.style.display = "flex";
    fab.style.display = "none";
    layout();
  }

    function closeAll() {
    shHide();
    view = "none";
    inpFocus = false;
    searching = false;
    sheet.style.display = "none";
    panel.style.display = "none";
    clearFrame();
    layout();
    syncFab();
    countUnread();
  }

  function goBack() { if (view === "chat") openPicker(); }

  back.onclick = goBack;
  xb.onclick = closeAll;

  /* ---------- Share and Copy link ---------- */
  var I_SHARE = '<path d="M4 12v7a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-7"/><polyline points="16 6 12 2 8 6"/><line x1="12" y1="2" x2="12" y2="15"/>';
  var I_COPY = '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>';
  var I_CHECK = '<polyline points="20 6 9 17 4 12"/>';

  var toastEl = el("div", "cp-toast"), toastT = null;
  function toast(t) {
    toastEl.textContent = t;
    toastEl.style.display = "block";
    clearTimeout(toastT);
    toastT = setTimeout(function () { toastEl.style.display = "none"; }, 2500);
  }

  /* the video that is playing now */
  function current() {
    try {
      if (mode === "short" && window.cur && window.cur.slide) {
        return { link: "https://www.youtube.com/shorts/" + window.cur.slide.getAttribute("data-id"), player: window.cur.player };
      }
      var v = mode === "long" && window.playList && window.playList[window.playIdx];
      if (v) return { link: "https://www.youtube.com/watch?v=" + v.id, player: window.homePlayer };
    } catch (e) {}
    return null;
  }

  function copyLink() {
    var c = current();
    if (!c) return;
    function old() {
      var was = document.activeElement, ok = false;
      try {
        var ta = document.createElement("textarea");
        ta.value = c.link;
        ta.readOnly = true;
        ta.style.cssText = "position:fixed;left:-999px;top:0";
        document.body.appendChild(ta);
        ta.select();
        ok = document.execCommand("copy");
        document.body.removeChild(ta);
        if (was && was.focus) was.focus();
      } catch (e) {}
      toast(ok ? "Link copied" : "Could not copy");
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(c.link).then(function () { toast("Link copied"); }, old);
    } else old();
  }

  var pg = el("div", "cp-pg");
  var pgHead = el("div", "cp-sh");
  var pgChips = el("div", "cp-chips");
  var pgList = el("div", "cp-pl");
  var pgFoot = el("div", "cp-foot");
  var pgSend = el("button", "cp-send");
  pgSend.type = "button";
  pgFoot.appendChild(pgSend);
  var pgQ = el("input", "cp-q");
  pgQ.type = "search";
  pgQ.placeholder = "Search chats and groups";
  pgQ.autocomplete = "off";
  var pgSbox = el("div", "cp-sbox");
  pgSbox.innerHTML = svg(I_SEARCH);
  pgSbox.appendChild(pgQ);
  pg.appendChild(pgHead); pg.appendChild(pgSbox); pg.appendChild(pgChips); pg.appendChild(pgList); pg.appendChild(pgFoot);

  var pop = el("div", "cp-pop", "Select one or more people to share"), popT = null;
  var warn = el("div", "cp-warn");
  var wbox = el("div", "cp-wbox");
  var wrow = el("div", "cp-wrow");
  var wStay = el("button", "", "Stay");
  var wGo = el("button", "go", "Go back");
  wStay.type = wGo.type = "button";
  wrow.appendChild(wStay); wrow.appendChild(wGo);
  wbox.appendChild(el("b", "", "Go back?"));
  wbox.appendChild(el("p", "", "Nothing is sent yet."));
  wbox.appendChild(wrow);
  warn.appendChild(wbox);

  var sh_ = null;      // open share page: { link, player, resume, kb }
  var sel = {};        // selected chats and groups
  var pgSearch = false;
  var skipPop = 0;

  function keyOf(c) { return c.kind + ":" + c.id; }
  function selected() { return Object.keys(sel).map(function (k) { return sel[k]; }); }
  function byName(x, y) {
    return String(x.name || "").localeCompare(String(y.name || ""), undefined, { sensitivity: "base" });
  }
  function avatar(c) {
    var av = el("div", "cp-av");
    if (c.avatar) {
      av.style.backgroundImage = 'url("' + String(c.avatar).replace("/upload/", "/upload/w_100,h_100,c_fill" + (c.kind === "group" ? "" : ",g_face") + "/").replace(/"/g, "") + '")';
    } else av.textContent = String(c.name || "?").slice(0, 1).toUpperCase();
    return av;
  }
  function toggle(c) {
    var k = keyOf(c);
    if (sel[k]) delete sel[k]; else sel[k] = c;
    var top = pgList.scrollTop;
    drawPgList();
    pgList.scrollTop = top;
    drawChips();
  }
  function drawChips() {
    var a = selected();
    pgChips.innerHTML = "";
    pgChips.style.display = a.length ? "flex" : "none";
    a.forEach(function (c) {
      var chip = el("button", "cp-chip");
      chip.type = "button";
      chip.setAttribute("aria-label", "Remove " + c.name);
      chip.appendChild(avatar(c));
      chip.appendChild(el("span", "", c.name));
      chip.appendChild(el("i", "", "✕"));
      chip.onclick = function () { toggle(c); };
      pgChips.appendChild(chip);
    });
    pgSend.textContent = a.length ? "Send to " + a.length : "Send";
    pgSend.classList.toggle("on", a.length > 0);
  }
  function drawPgList() {
    pgList.innerHTML = "";
    if (!loaded) { pgList.appendChild(el("div", "cp-note", "Loading...")); return; }
    var q = pgSearch ? pgQ.value.trim().toLowerCase() : "";
    var a = items.filter(function (c) { return !q || String(c.name || "").toLowerCase().indexOf(q) >= 0; }).sort(byName);
    if (!a.length) { pgList.appendChild(el("div", "cp-note", "Nothing found")); return; }
    a.forEach(function (c) {
      var on = !!sel[keyOf(c)];
      var row = el("div", "cp-row" + (on ? " sel" : ""));
      var tx = el("div", "cp-rt");
      var top = el("div", "cp-top");
      top.appendChild(el("span", "cp-rn", c.name));
      if (c.kind === "group") top.appendChild(el("span", "cp-tag", "Group"));
      tx.appendChild(top);
      if (c.sub) tx.appendChild(el("div", "cp-rs", c.sub));
      var ck = el("div", "cp-ck");
      if (on) ck.innerHTML = svg(I_CHECK);
      row.appendChild(avatar(c)); row.appendChild(tx); row.appendChild(ck);
      row.onclick = function () { toggle(c); };
      pgList.appendChild(row);
    });
  }
  function drawPgHead() {
    pgSearch = true;
    pgHead.innerHTML = "";
    pgHead.appendChild(iconBtn(I_BACK, "Back", askBack));
    pgHead.appendChild(el("span", "", "Share to"));
  }
  pgQ.oninput = drawPgList;
  pgQ.onkeydown = function (e) { if (e.key === "Enter") pgQ.blur(); };

  function fitPage() {
    if (!sh_) return;
    var vv = window.visualViewport;
    var top = vv ? vv.offsetTop : 0, h = vv ? vv.height : window.innerHeight;
    [pg, warn].forEach(function (n) { n.style.top = top + "px"; n.style.height = h + "px"; });
    pop.style.top = (top + h / 2) + "px";
       var pb = document.getElementById("playerBox"), W = window.innerWidth;
    var rt = pb ? pb.getBoundingClientRect().right : 0;
    var beside = W > 700 && W < 1500 && rt > 0 && W - rt >= 320;
    pg.style.left = beside ? rt + "px" : "";
    pg.style.width = beside ? "auto" : "";
  }

  function chatInput() {
    try { return view === "chat" ? frame.contentDocument.getElementById("inp") : null; } catch (e) { return null; }
  }

  function openShare() {
    var c = current();
    if (!c || sh_) return;
    var playing = false;
    try { var s = c.player.getPlayerState(); playing = s === 1 || s === 3; } catch (e) {}
    var inp = chatInput();
    var kb = !!inp && (kbSent || inpFocus);
    sh_ = { link: c.link, player: c.player, resume: playing, kb: kb };
    try { if (playing) c.player.pauseVideo(); } catch (e) {}
    try { if (inp) inp.blur(); } catch (e) {}
    shHide();
    sel = {};
    pgSearch = false;
    pgQ.value = "";
    drawPgHead(); drawChips(); drawPgList();
    pg.style.display = "flex";
         document.documentElement.classList.add("cp-share");
    window.dispatchEvent(new Event("resize"));
    fitPage();
    loadChats();
    try { history.pushState({ cpShare: 1 }, ""); } catch (e) {}
  }

  /* back to the same screen. fromPop: the phone Back button already moved history */
  function closeShare(fromPop) {
    var s = sh_;
    if (!s) return;
    sh_ = null;
    try { pgQ.blur(); } catch (e) {}
    pg.style.display = "none";
         document.documentElement.classList.remove("cp-share");
    window.dispatchEvent(new Event("resize"));
    warn.style.display = "none";
    pop.style.display = "none";
    if (s.kb) {
      var inp = chatInput();
      if (inp) { try { frame.contentWindow.focus(); inp.focus(); } catch (e) {} }
    }
    if (s.resume) { try { s.player.playVideo(); } catch (e) {} }
    if (!fromPop) { skipPop++; history.back(); }
    layout();
  }
  function askBack() {
    if (selected().length) { fitPage(); warn.style.display = "flex"; }
    else closeShare();
  }
  wStay.onclick = function () { warn.style.display = "none"; };
  wGo.onclick = function () { closeShare(); };

  /* phone or browser Back: close the share page first, not the video */
  /* returns true when the Back step belonged to the share page */
  function popped() {
    if (skipPop > 0) { skipPop--; return true; }
    if (!sh_) return false;
    if (selected().length && warn.style.display !== "flex") {
      try { history.pushState({ cpShare: 1 }, ""); } catch (x) {}
      askBack();
    } else closeShare(true);
    return true;
  }
  var oldBack = window.__mcBack;
  window.__mcBack = function () {
    if (sh_) {
      if (selected().length && warn.style.display !== "flex") askBack();
      else closeShare();
      return "handled";
    }
    return oldBack ? oldBack() : "exit";
  };

  function sendOne(sock, c, link, n) {
    return new Promise(function (resolve) {
      var done = false;
      var tm = setTimeout(function () { if (!done) { done = true; resolve(false); } }, 12000);
      var cid = "ent" + Date.now() + "-" + n + "-" + Math.floor(Math.random() * 1000000);
      function ack(r) {
        if (done) return;
        done = true;
        clearTimeout(tm);
        resolve(!(r && r.error));
      }
      if (c.kind === "group") sock.emit("group_send", { groupId: c.id, text: link, client_id: cid }, ack);
      else sock.emit("send_message", { chatId: c.id, text: link, client_id: cid }, ack);
    });
  }
  pgSend.onclick = function () {
    var a = selected();
    if (!a.length) {
      fitPage();
      pop.style.display = "block";
      clearTimeout(popT);
      popT = setTimeout(function () { pop.style.display = "none"; }, 1800);
      return;
    }
    var sock = window.entSock;
    if (!sock || !sock.connected) { toast("Not connected. Try again"); return; }
    var link = sh_.link;
    var jobs = a.map(function (c, i) { return sendOne(sock, c, link, i); });
    closeShare();
    toast("Sending...");
    Promise.all(jobs).then(function (r) {
      var ok = r.filter(Boolean).length, bad = r.length - ok;
      if (!ok) toast("Could not send. Try again");
      else toast("Sent to " + ok + (ok === 1 ? " chat" : " chats") + (bad ? ", " + bad + " failed" : ""));
    });
  };
  /* tapping inside the share page keeps the search keyboard until the page closes */
  pgSend.addEventListener("mousedown", function (e) { e.preventDefault(); });

  /* round Share and Copy icons shown on top of the video while chat is open */
  var shBox = el("div", "cp-vsh"), shT = null;
  shBox.appendChild(iconBtn(I_SHARE, "Share", openShare));
  shBox.appendChild(iconBtn(I_COPY, "Copy link", function () { copyLink(); shShow(); }));
  ["pointerdown", "mousedown"].forEach(function (n) {
    shBox.addEventListener(n, function (e) { e.preventDefault(); e.stopPropagation(); });
  });
  function shHide() { shBox.style.display = "none"; clearTimeout(shT); }
  function shShow() {
    if (sh_ || view !== "chat" || !mode) return;
    var vv = window.visualViewport;
    var top = vv ? vv.offsetTop : 0, h = vv ? vv.height : window.innerHeight;
    var b = document.getElementById("playerBox");
    if (mode === "long" && b) {
      var r = b.getBoundingClientRect();
      shBox.style.flexDirection = "row";
      shBox.style.top = (r.top + 8) + "px";
      shBox.style.right = Math.max(8, window.innerWidth - r.right + 8) + "px";
    } else {
      shBox.style.flexDirection = "column";
      shBox.style.top = Math.round(top + h * 0.2) + "px";
      shBox.style.right = "14px";
    }
    shBox.style.display = "flex";
    clearTimeout(shT);
    shT = setTimeout(shHide, 3000);
  }
  /* Short with chat open, keyboard closed */
  document.addEventListener("click", function (e) {
    if (mode === "short" && view === "chat" && e.target.classList && e.target.classList.contains("tap")) shShow();
  });
  /* long video with chat open: a tap inside the YouTube frame moves focus into it */
  setInterval(function () {
    if (view !== "chat" || mode !== "long" || sh_) return;
    var a = document.activeElement, b = document.getElementById("playerBox");
    if (a && a.tagName === "IFRAME" && b && b.contains(a)) {
      try { a.blur(); } catch (e) {}
      shShow();
    }
  }, 300);

  [pg, pop, warn, shBox, toastEl].forEach(function (n) { document.body.appendChild(n); });
  if (window.visualViewport) {
    window.visualViewport.addEventListener("resize", fitPage);
    window.visualViewport.addEventListener("scroll", fitPage);
  }
  window.addEventListener("resize", fitPage);

  window.MyChatPanel = {
    share: openShare,
    copy: copyLink,
    videoTap: shShow,
    popped: popped,
    phone: function () { return isPhone(); },
    close: closeAll,
    back: goBack,
    live: function () { return liveSent; }
  };

  /* ---------- chat button: place, drag, tap ---------- */
  function placeFab() {
    var W = window.innerWidth, H = window.innerHeight;
    var r = st.fr == null ? 14 : st.fr;
    var b = st.fb == null ? (mode === "short" ? 12 : 18) : st.fb;
    fab.style.right = clamp(r, 0, W - 56) + "px";
    fab.style.bottom = clamp(b, 0, H - 56) + "px";
  }
  function syncFab() {
    fab.style.display = (mode && view === "none") ? "block" : "none";
    placeFab();
  }

  fab.addEventListener("pointerdown", function (e) {
    e.preventDefault();
    try { fab.setPointerCapture(e.pointerId); } catch (x) {}
    var x0 = e.clientX, y0 = e.clientY;
    var r0 = parseFloat(fab.style.right) || 14, b0 = parseFloat(fab.style.bottom) || 18;
    var moved = false;
    function mv(ev) {
      var dx = ev.clientX - x0, dy = ev.clientY - y0;
      if (!moved && Math.abs(dx) + Math.abs(dy) < 8) return;
      moved = true;
      st.fr = clamp(r0 - dx, 0, window.innerWidth - 56);
      st.fb = clamp(b0 - dy, 0, window.innerHeight - 56);
      placeFab();
    }
    function up(ev) {
      fab.removeEventListener("pointermove", mv);
      fab.removeEventListener("pointerup", up);
      fab.removeEventListener("pointercancel", up);
      if (moved) save();
      else if (ev.type === "pointerup") openPicker();
    }
    fab.addEventListener("pointermove", mv);
    fab.addEventListener("pointerup", up);
    fab.addEventListener("pointercancel", up);
  });

  /* ---------- layout: keyboard, live chat, picker above keyboard ---------- */
  function wantLive() { return view === "chat" && isPhone(); }

  function postLive() {
    try { frame.contentWindow.postMessage({ mychatLive: wantLive(), mychatKb: !!kbSent, mychatShort: mode === "short" }, "*"); } catch (e) {}
  }

  function layout() {
    var root = document.documentElement;
    var vv = window.visualViewport;
    var H = window.innerHeight;
       var vh = vv ? vv.height : H;
    var vt = vv ? vv.offsetTop : 0;
    var phone = isPhone();
     root.classList.toggle("cp-open", view === "chat" && phone);
     var kb = (H - vh - vt > 100) || (inpFocus && phone && view === "chat");
    panel.style.width = (!phone && st.pw) ? clamp(st.pw, 280, window.innerWidth - 24) + "px" : "";

    // picker: sit just above the keyboard
    if (view === "pick") {
      var gap = (phone && kb) ? Math.max(0, H - vv.height - vv.offsetTop) : 0;
      sheet.style.bottom = gap ? gap + "px" : "";
    }

    // live chat on the phone
    if (view === "chat" && phone) {
           if (kb) {
                        panel.style.top = vt + "px";
panel.style.bottom = "auto";
panel.style.height = (vh - 40) + "px";
root.classList.add("cp-kbv");
        root.style.setProperty("--kbh", vh + "px");
        window.scrollTo(0, 0);
      } else {
        panel.style.top = "auto";
        panel.style.bottom = "0px";
        panel.style.height = clamp(Math.round(H * 0.45), 260, 400) + "px";
        root.classList.remove("cp-kbv");
      }
     } else {
      panel.style.top = "";
      panel.style.bottom = "";
      panel.style.height = (!phone && st.ph) ? clamp(st.ph, 240, window.innerHeight - 24) + "px" : "";
      root.classList.remove("cp-kbv");
    }

      var lv = wantLive();
    var lk = lv && kb;
     if (lv !== liveSent || lk !== kbSent) { liveSent = lv; kbSent = lk; postLive(); }
       if (lk && mode === "long") {
      var vb = document.getElementById("playerBox");
      if (vb) {
        try {
          frame.contentDocument.documentElement.style.setProperty(
            "--vbot", Math.round(vb.getBoundingClientRect().bottom - vt) + "px");
        } catch (e) {}
      }
    }
    vcSync(lk && mode === "long");
     if (!lk) {
      try { frame.contentDocument.documentElement.style.removeProperty("--vbot"); } catch (e) {}
    }
    placeFab();
  }

var sbT = null;
  function showShortBtns() {
    var root = document.documentElement;
    root.classList.add("cp-sbtn");
    shShow();
    clearTimeout(sbT);
    sbT = setTimeout(function () { root.classList.remove("cp-sbtn"); }, 4000);
  }
  function hookTap() {
    var d;
    try { d = frame.contentDocument; } catch (e) { return; }
       if (!d || !d.body || d.__vtap) return;
    d.__vtap = 1;
    function empty(e) {
      var t = e.target;
      return t === d.documentElement || t === d.body || t.id === "app" || t.id === "msgs" || (t.classList && (t.classList.contains("app") || t.classList.contains("mwrap")));
    }
    function onVideo(e) {
      var b = document.getElementById("playerBox");
          if (kbSent && mode === "short") return true;
      if (!b || !kbSent || mode !== "long") return false;
      var fr = frame.getBoundingClientRect();
      return e.clientY + fr.top <= b.getBoundingClientRect().bottom;
    }
    d.addEventListener("mousedown", function (e) { if (empty(e) && onVideo(e)) e.preventDefault(); }, true);
      d.addEventListener("click", function (e) {
      if (!(empty(e) && onVideo(e))) return;
      if (mode === "short") { showShortBtns(); return; }
      vshow();
    }, true);
  }

  frame.addEventListener("load", function () {
    if (view !== "chat") return;
    hookTap();
    liveSent = wantLive();
    postLive();
    setTimeout(postLive, 150);
    setTimeout(layout, 80);
  });

  if (window.visualViewport) {
    window.visualViewport.addEventListener("resize", layout);
    window.visualViewport.addEventListener("scroll", layout);
  }
  window.addEventListener("resize", layout);
   document.addEventListener("mousedown", function (e) {
  if (view !== "chat" || !kbSent || mode !== "short") return;
  var t = e.target;
  if (t.closest && (t.closest(".cp-panel") || t.closest("input"))) return;
  e.preventDefault();
}, true);

  /* ---------- watch what is playing (long video or Short) ---------- */
  function curMode() {
    var s = document.getElementById("shorts");
    var p = document.getElementById("player");
    if (s && getComputedStyle(s).display !== "none") return "short";
    if (p && getComputedStyle(p).display !== "none") return "long";
    return "";
  }
  function refreshMode() {
    var m = curMode();
    if (m === mode) return;
    mode = m;
    if (view !== "none") closeAll();
    else syncFab();
  }
  if (window.MutationObserver) {
    var mo = new MutationObserver(refreshMode);
    ["player", "shorts"].forEach(function (id) {
      var n = document.getElementById(id);
      if (n) mo.observe(n, { attributes: true, attributeFilter: ["style", "class"] });
    });
  }
  setInterval(refreshMode, 500);

  /* ---------- number of chats with new messages (muted not counted) ---------- */
  function countUnread() {
    Promise.all([get("/api/chats"), get("/api/groups")]).then(function (r) {
      var n = 0;
      (r[0].chats || []).forEach(function (c) { if (Number(c.muted) !== 1) n += Number(c.unread) || 0; });
      (r[1].groups || []).forEach(function (g) { if (Number(g.muted) !== 1 && Number(g.locked) !== 1) n += Number(g.unread) || 0; });
      badge.textContent = n > 99 ? "99+" : String(n);
      badge.style.display = n > 0 ? "block" : "none";
    });
  }
  countUnread();
  setInterval(function () { if (view === "none") countUnread(); }, 20000);

  refreshMode();
  placeFab();
})();
