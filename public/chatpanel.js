/* chatpanel.js
   Chat panel for the Entertainment page.
   - Tap the chat button: your chat list opens, then the chat you pick.
   - Resize it: drag the top edge (height), left edge (width) or top-left corner (both).
   - The video keeps playing while you chat. */
(function () {
  var token = localStorage.getItem("mychat_token");
  if (!token) return;

  var KEY = "mychat_panel";
  var st = {};
  try { st = JSON.parse(localStorage.getItem(KEY) || "{}") || {}; } catch (e) { st = {}; }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) {} }

  var css =
        ".cp-fab{position:fixed;right:14px;bottom:80px;z-index:8999;width:56px;height:56px;border:0;border-radius:50%;background:var(--accent,#4caf7a);color:#fff;font-size:24px;cursor:grab;touch-action:none;box-shadow:0 4px 14px rgba(0,0,0,.3)}" +    ".cp-fab b{position:absolute;top:-4px;right:-2px;min-width:18px;height:18px;border-radius:9px;background:#d23b3b;color:#fff;font-size:11px;line-height:18px;padding:0 5px;display:none}" +
    ".cp-panel{position:fixed;right:0;bottom:0;z-index:9000;display:none;flex-direction:column;background:var(--inb,#fff);color:var(--txt,#1c2a21);border:1px solid var(--bd,#ccc);border-radius:16px 0 0 0;box-shadow:0 -6px 24px rgba(0,0,0,.3);overflow:hidden;touch-action:none}" +
        ".cp-h{flex:none;height:42px;display:flex;align-items:center;gap:4px;padding:0 6px;background:var(--bar,#dff3e4);border-bottom:1px solid var(--bd,#ccc);font-weight:600;font-size:15px;cursor:grab;user-select:none;-webkit-user-select:none}" +    ".cp-h span{flex:1;padding-left:6px}" +
    ".cp-h button{border:0;background:none;color:inherit;font-size:20px;width:36px;height:36px;cursor:pointer}" +
    ".cp-b{display:none}" +
    ".cp-f{flex:1;min-height:0;width:100%;border:0;background:var(--inb,#fff)}" +
    ".cp-cover{position:absolute;inset:0;display:none;z-index:5}" +
    ".cp-t{position:absolute;top:-6px;left:28px;right:0;height:16px;cursor:ns-resize;z-index:6}" +
    ".cp-l{position:absolute;left:-6px;top:28px;bottom:0;width:16px;cursor:ew-resize;z-index:6}" +
    ".cp-c{position:absolute;left:-6px;top:-6px;width:32px;height:32px;cursor:nwse-resize;z-index:7}" +
    ".cp-c:after{content:'';position:absolute;left:9px;top:9px;width:10px;height:10px;border-top:3px solid var(--sub,#3f7a57);border-left:3px solid var(--sub,#3f7a57)}";
  var sty = document.createElement("style");
    var phoneCss =
    "@media (max-width:700px){" +
    ".cp-panel{width:100%!important;right:0!important;bottom:0!important;padding-top:14px;box-sizing:border-box;border-radius:14px 14px 0 0}" +
    ".cp-l,.cp-c{display:none}" +
    ".cp-t{left:0;right:0;top:0;height:14px}" +
    ".cp-t:after{content:'';position:absolute;left:50%;top:5px;width:44px;height:4px;margin-left:-22px;border-radius:2px;background:var(--sub,#3f7a57)}" +
   ".cp-panel.cp-chat .cp-h{display:none}" +
    ".cp-panel.cp-live{background:transparent!important;border:0;border-radius:0;box-shadow:none;padding-top:0!important;bottom:auto!important}" +
    ".cp-panel.cp-live .cp-f{background:transparent}" +
    ".cp-panel.cp-live .cp-t{display:none}" +
    "}";
  sty.textContent = css + phoneCss;
  document.head.appendChild(sty);

  function el(tag, cls, txt) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (txt !== undefined) e.textContent = txt;
    return e;
  }
   function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function maxH() { var H = window.innerHeight; return window.innerWidth <= 700 ? Math.round(H * 0.75) : H - 60; }

  var fab = el("button", "cp-fab", "\uD83D\uDCAC");
  fab.type = "button";
  fab.setAttribute("aria-label", "Open chat");
  var badge = el("b");
  fab.appendChild(badge);

  var panel = el("div", "cp-panel");
  var head = el("div", "cp-h");
  var back = el("button", "cp-b", "\u2190");
  back.type = "button";
  back.setAttribute("aria-label", "Back to chats");
  var title = el("span", "", "Chats");
  var xb = el("button", "", "\u2715");
  xb.type = "button";
  xb.setAttribute("aria-label", "Close chat");
  head.appendChild(back); head.appendChild(title); head.appendChild(xb);
  var frame = el("iframe", "cp-f");
  frame.title = "Chat";
  var cover = el("div", "cp-cover");
  var rt = el("div", "cp-t"), rl = el("div", "cp-l"), rc = el("div", "cp-c");
  panel.appendChild(head); panel.appendChild(frame); panel.appendChild(cover);
  panel.appendChild(rt); panel.appendChild(rl); panel.appendChild(rc);
  document.body.appendChild(panel);
  document.body.appendChild(fab);

    function placeFab() {
    var W = window.innerWidth, H = window.innerHeight;
    fab.style.right = clamp(st.fr == null ? 14 : st.fr, 0, W - 56) + "px";
    fab.style.bottom = clamp(st.fb == null ? 80 : st.fb, 0, H - 56) + "px";
  }
  function layout() {
    var W = window.innerWidth, H = window.innerHeight;
    var w = clamp(st.w || Math.min(W, 420), 260, W);
      var h = clamp(st.h || Math.round(H * 0.5), 160, maxH());
    panel.style.width = w + "px";
   panel.style.height = h + "px";
    document.documentElement.style.setProperty("--cptop", (window.innerWidth <= 700 ? H - h - clamp(st.b || 0, 0, H - h) : 0) + "px");
    panel.style.right = clamp(st.r || 0, 0, W - w) + "px";
    panel.style.bottom = clamp(st.b || 0, 0, H - h) + "px";
    placeFab();
  }

  function setOpen(on) {
   panel.style.display = on ? "flex" : "none";
    document.documentElement.classList.toggle("cp-open", on);
    kbLayout();
    fab.style.display = on ? "none" : "block";
    if (on) {
      layout();
    var cur = "";
      try { cur = frame.contentWindow.location.pathname; } catch (e) {}
      if (!frame.getAttribute("src") || (cur && cur !== "/" && !/index\.html$/.test(cur))) {
        panel.classList.remove("cp-chat");
        frame.src = "index.html";
      }
    } else {
      countUnread();
    }
  }
   placeFab();

  // button: tap opens, drag moves
  fab.addEventListener("pointerdown", function (e) {
    e.preventDefault();
    try { fab.setPointerCapture(e.pointerId); } catch (x) {}
    var x0 = e.clientX, y0 = e.clientY;
    var r0 = st.fr == null ? 14 : st.fr, b0 = st.fb == null ? 80 : st.fb;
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
      else if (ev.type === "pointerup") setOpen(true);
    }
    fab.addEventListener("pointermove", mv);
    fab.addEventListener("pointerup", up);
    fab.addEventListener("pointercancel", up);
  });

  // panel: drag the header to move it
  head.addEventListener("pointerdown", function (e) {
    if (e.target.tagName === "BUTTON") return;
    e.preventDefault();
    try { head.setPointerCapture(e.pointerId); } catch (x) {}
    cover.style.display = "block";
    var x0 = e.clientX, y0 = e.clientY;
    var r0 = parseFloat(panel.style.right) || 0, b0 = parseFloat(panel.style.bottom) || 0;
    function mv(ev) {
      var W = window.innerWidth, H = window.innerHeight;
      st.r = clamp(r0 - (ev.clientX - x0), 0, W - panel.offsetWidth);
      st.b = clamp(b0 - (ev.clientY - y0), 0, H - panel.offsetHeight);
      panel.style.right = st.r + "px";
      panel.style.bottom = st.b + "px";
    }
    function up() {
      head.removeEventListener("pointermove", mv);
      head.removeEventListener("pointerup", up);
      head.removeEventListener("pointercancel", up);
      cover.style.display = "none";
      save();
    }
    head.addEventListener("pointermove", mv);
    head.addEventListener("pointerup", up);
    head.addEventListener("pointercancel", up);
  });
  xb.onclick = function () { setOpen(false); };
  window.MyChatPanel = { phone: function () { return window.innerWidth <= 700; }, close: function () { setOpen(false); }, live: function () { return live; } };
  back.onclick = function () { frame.src = "index.html"; };

  // inside the panel: hide the bottom bar (Chats / Entertainment / Tasks) and show Back when a chat is open
  frame.onload = function () {
    try {      var d = frame.contentDocument, w = frame.contentWindow;
      var s = d.createElement("style");
      s.textContent = ".gbar{display:none!important}.fab,.downbtn{bottom:16px!important}.leftpane .list{padding-bottom:80px!important}";
      d.head.appendChild(s);
      var p = w.location.pathname;
      var atList = p === "/" || /index\.html$/.test(p);
            back.style.display = atList ? "none" : "block";
      panel.classList.toggle("cp-chat", !atList);
      title.textContent = atList ? "Chats" : "Chat";
    } catch (e) {}
  };

  /* resize */
  function track(handle, dirW, dirH) {
    handle.addEventListener("pointerdown", function (e) {
      e.preventDefault();
      try { handle.setPointerCapture(e.pointerId); } catch (x) {}
      cover.style.display = "block";
      var w0 = panel.offsetWidth, h0 = panel.offsetHeight, x0 = e.clientX, y0 = e.clientY;
      function mv(ev) {
        if (dirW) st.w = clamp(w0 - (ev.clientX - x0), 260, window.innerWidth);
             if (dirH) st.h = clamp(h0 - (ev.clientY - y0), 160, maxH());
        layout();
      }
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
  track(rt, false, true);
  track(rl, true, false);
   track(rc, true, true);
  window.addEventListener("resize", layout);

  /* keyboard open + video playing + chat open = live mode (phone only) */
  var live = false;
  function kbLayout() {
    var vv = window.visualViewport;
    if (!vv) return;
    var p = document.getElementById("player");
    var video = !!p && getComputedStyle(p).display !== "none";
    var kb = window.innerHeight - vv.height - vv.offsetTop > 100;
    var on = window.innerWidth <= 700 && panel.style.display === "flex" && kb && video && panel.classList.contains("cp-chat");
    var root = document.documentElement;
    if (on) {
      panel.classList.add("cp-live");
      panel.style.top = vv.offsetTop + "px";
      panel.style.height = vv.height + "px";
      root.classList.add("cp-kbv");
      root.style.setProperty("--kbh", vv.height + "px");
      window.scrollTo(0, 0);
    } else if (live) {
      panel.classList.remove("cp-live");
      panel.style.top = "";
      root.classList.remove("cp-kbv");
      layout();
    }
    if (on !== live) {
      live = on;
      try { frame.contentWindow.postMessage({ mychatLive: on }, "*"); } catch (e) {}
    }
  }
  if (window.visualViewport) {
    window.visualViewport.addEventListener("resize", kbLayout);
    window.visualViewport.addEventListener("scroll", kbLayout);
  }
  window.addEventListener("resize", kbLayout);
  frame.addEventListener("load", function () { setTimeout(kbLayout, 80); });

  /* number of chats with new messages (muted chats not counted) */
  function get(path) {
    return fetch(path, { headers: { Authorization: "Bearer " + token } })
      .then(function (r) { return r.ok ? r.json() : {}; })
      .catch(function () { return {}; });
  }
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
  setInterval(function () { if (panel.style.display !== "flex") countUnread(); }, 20000);
})();
