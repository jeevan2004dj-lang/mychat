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
    ".cp-toast{position:fixed;left:50%;bottom:90px;transform:translateX(-50%);z-index:9500;background:#222;color:#fff;font-size:13px;padding:9px 16px;border-radius:20px;display:none;max-width:80%;text-align:center}" +
       ".cp-vl{position:fixed;z-index:9002;display:none;pointer-events:none}" +
    ".cp-vs{position:absolute;left:0;right:0;bottom:0;height:56px;display:flex;align-items:center;justify-content:space-around;background:rgba(0,0,0,.55);opacity:0;pointer-events:none;transition:opacity .2s}" +
    ".cp-vl.on .cp-vs{opacity:1;pointer-events:auto}" +
    ".cp-vs button{border:0;background:none;color:#fff;width:44px;height:44px;border-radius:50%;padding:0;display:flex;align-items:center;justify-content:center}" +
    ".cp-vs button.pp{background:rgba(255,255,255,.22);width:48px;height:48px}" +
           ".cp-rz{position:absolute;z-index:5;touch-action:none}" +
    ".cp-rz.l{left:0;top:22px;bottom:0;width:12px;cursor:ew-resize}" +
    ".cp-rz.t{top:0;left:22px;right:0;height:12px;cursor:ns-resize}" +
    ".cp-rz.tl{left:0;top:0;width:22px;height:22px;cursor:nwse-resize;background:linear-gradient(135deg,rgba(0,0,0,.35) 0 35%,transparent 35%)}" +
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
  var shareLink = "", shareCb = null;
  var toastEl = el("div", "cp-toast");
  var toastT = null;
  document.body.appendChild(toastEl);
  function toast(t) {
    toastEl.textContent = t;
    toastEl.style.display = "block";
    clearTimeout(toastT);
    toastT = setTimeout(function () { toastEl.style.display = "none"; }, 2200);
  }
  function sendShare(c) {
    var sk = window.entSock;
    var link = shareLink;
    var done = false;
    var cid = "ent" + Date.now() + Math.floor(Math.random() * 1000);
    closeAll();
    if (!sk) { toast("Could not send. Try again"); return; }
    var tm = setTimeout(function () {
      if (!done) { done = true; toast("Could not send. Try again"); }
    }, 10000);
    function ack(r) {
      if (done) return;
      done = true;
      clearTimeout(tm);
      if (r && r.error) toast(String(r.error));
      else toast("Sent to " + (c.name || "chat"));
    }
    if (c.kind === "group") sk.emit("group_send", { groupId: c.id, text: link, client_id: cid }, ack);
    else sk.emit("send_message", { chatId: c.id, text: link, client_id: cid }, ack);
  }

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
      sh.appendChild(el("span", "", shareLink ? "Share to" : "Chats and groups"));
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
    row.onclick = function () { if (shareLink) sendShare(c); else openChat(c); };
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
    var scb = shareCb;
    shareCb = null;
    shareLink = "";
    if (scb) { try { scb(); } catch (e) {} }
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

  window.MyChatPanel = {
    phone: function () { return isPhone(); },
    close: closeAll,
    back: goBack,
  live: function () { return liveSent; },
    toast: toast,
    share: function (link, cb) {
      shareLink = link;
      shareCb = cb || null;
      openPicker();
    }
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
