/* Light photo screen for chats and groups: caption (hides on zoom), and more actions under the 3 dots. */
(function () {
function start() {
  var api = window.__mcPhoto;
  var view = document.getElementById("imgView");
  if (!view || !api) return;
  var icon = api.icon, P = api.P, QUICK = api.quick, toast = api.toast;
  var goToMessage = api.goTo, sendReaction = api.react;
  var $ = function (id) { return document.getElementById(id); };
  var bar = view.querySelector(".iv-bar");

  var css = document.createElement("style");
  css.textContent =
    "#imgView{background:#fff;color:#111}" +
    "#imgView .iv-top{color:#111;border-bottom:1px solid #eee}" +
    "#imgView .iv-btn,#imgView .iv-name,#imgView .iv-act{color:#111}" +
    "#imgView .iv-time,#imgView .iv-count{color:#667}" +
    "#imgView .iv-nav{background:#eef0ef;color:#111}" +
    "#imgView .iv-th{background-color:#eee}#imgView .iv-th.on{border-color:#0a9d12}" +
    "#imgView .iv-cap{flex:none;max-height:64px;overflow:auto;text-align:center;font-size:14px;color:#445;padding:6px 16px;white-space:pre-wrap;word-break:break-word}" +
    "#imgView .iv-bar{border-top:1px solid #eee}" +
    "#imgView #ivShare,#imgView #ivChat,#imgView #ivDel,#imgView .iv-mid,#imgView .iv-wide{display:none}" +
    "#imgView .iv-menu{position:absolute;right:10px;bottom:78px;background:#fff;border:1px solid #ddd;border-radius:12px;box-shadow:0 6px 20px rgba(0,0,0,.15);padding:6px;z-index:5;min-width:180px}" +
    "#imgView .iv-menu button{display:block;width:100%;text-align:left;border:0;background:none;color:#111;font:inherit;font-size:15px;padding:10px 12px;cursor:pointer}" +
      "#imgView .iv-menu button.del{background:#FCEBEB;color:#A32D2D;border-radius:8px}" +
    "#imgView .emojipanel{position:absolute;left:0;right:0;bottom:0;z-index:6;background:#fff;color:#111}" +
    "@media (min-width:600px){" +
    "#imgView .iv-top{padding-right:420px}#imgView .iv-count{display:none}" +
      "#imgView .iv-bar{position:absolute;top:8px;right:10px;border:0;padding:0;gap:2px}" +
    "#imgView .iv-bar .iv-act{padding:8px}#imgView .iv-bar .iv-act span{display:none}" +
    "#imgView .iv-bar .iv-mid{display:flex}" +
    "#imgView .iv-menu{top:58px;bottom:auto}}" +
    "@media (min-width:1000px){#imgView .iv-bar .iv-wide{display:flex}}";
  css.textContent +=
    "#imgView .iv-top{padding:16px 14px;gap:14px}" +
    "#imgView .iv-who{overflow:hidden}" +
    "#imgView .iv-name,#imgView .iv-time{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}" +
    "#imgView .iv-name{font-size:19px}#imgView .iv-time{font-size:15px}" +
    "#imgView .iv-stage{margin:clamp(14px,3vh,32px) 0}" +
    "#imgView .iv-bar{padding:12px 8px 18px}" +
    "#imgView .iv-bar .iv-act{font-size:12px;gap:4px;padding:6px 4px}" +
    "#imgView .iv-act svg{width:20px;height:20px}" +
    "#imgView .iv-menu{bottom:104px}" +
    "@media (min-width:600px){" +
    "#imgView .iv-top{padding-right:350px}" +
    "#imgView .iv-bar{top:17px;right:14px;padding:0;gap:6px}" +
    "#imgView .iv-bar .iv-act{padding:10px 8px}" +
    "#imgView .iv-act svg{width:20px;height:20px}" +
    "#imgView .iv-menu{top:72px;bottom:auto}}" +
    "@media (min-width:1000px){" +
    "#imgView .iv-top{padding-right:530px}" +
    "#imgView .iv-bar{gap:12px}" +
    "#imgView .iv-bar .iv-act{padding:10px}}";
  document.head.appendChild(css);

  var cap = document.createElement("div");
  cap.className = "iv-cap";
  view.insertBefore(cap, $("ivStrip"));

  var big = $("imgBig");
  function zoomed() {
    var s = /scale\(([\d.]+)\)/.exec(big.style.transform || "");
    return !!s && Number(s[1]) > 1.01;
  }
  new MutationObserver(function () { cap.style.visibility = zoomed() ? "hidden" : "visible"; })
    .observe(big, { attributes: true, attributeFilter: ["style"] });

  var menu = null;
  function closeMenu() { if (menu) { menu.remove(); menu = null; } }
  function current() { return api.list()[api.pos()]; }
  function closeViewer() {
    closeMenu();
    $("imgClose").onclick();
    api.closeGallery();
  }
  function showInChat() {
    var m = current();
    if (!m) return;
    closeViewer();
    goToMessage(m.id, m.created_at);
  }
  // uses the same action as selecting the message in the chat
  function onMessage(buttonId) {
    var m = current();
    if (!m) return;
      if (!api.byId()[m.id]) { toast("Tap Show in chat first"); return; }
    closeViewer();
    api.select(m.id);
    $(buttonId).onclick();
  }

  function make(id, path, label, cls, fn) {
    var b = document.createElement("button");
    b.type = "button";
    b.id = id;
    b.className = "iv-act" + (cls ? " " + cls : "");
    b.setAttribute("aria-label", label);
    b.innerHTML = icon(path) + "<span>" + label + "</span>";
    b.onclick = fn;
    return b;
  }
  var ZOOM = '<circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.5" y2="16.5"/><line x1="8" y1="11" x2="14" y2="11"/><line x1="11" y1="8" x2="11" y2="14"/>';
  var CHAT = '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>';
  var PIN = '<path d="M9 4h6l-1 6 3 4H7l3-4z"/><line x1="12" y1="14" x2="12" y2="21"/>';
  var SMILE = '<circle cx="12" cy="12" r="9"/><path d="M8 14s1.500 2 4 2 4-2 4-2"/><line x1="9" y1="9" x2="9.010" y2="9"/><line x1="15" y1="9" x2="15.010" y2="9"/>';
  var MORE = '<circle cx="12" cy="5" r="1.500"/><circle cx="12" cy="12" r="1.500"/><circle cx="12" cy="19" r="1.500"/>';

  var zoom = make("ivZoom", ZOOM, "Zoom", "iv-mid", function () {
    if (zoomed() && big.resetZoom) { big.resetZoom(); return; }
    for (var i = 0; i < 4; i++) big.dispatchEvent(new WheelEvent("wheel", { deltaY: -200, cancelable: true }));
  });
  var inChat = make("ivShow", CHAT, "Show in chat", "iv-wide", showInChat);
  var reply = make("ivReply", P.reply, "Reply", "", function () { onMessage("selReply"); });
  var star = make("ivStar", P.star, "Star", "iv-mid", function () { onMessage("selStar"); });
  var pin = make("ivPin", PIN, "Pin", "iv-wide", function () { onMessage("selPin"); });
  var react = make("ivReact", SMILE, "React", "", function () { if (panel) closeEmo(); else openEmo(); });
  var fwd = make("ivFwd", P.fwd, "Forward", "", function () { onMessage("selFwd"); });
  var more = make("ivMore", MORE, "More", "", function () { openMenu(false); });
  var save = $("ivSave");
  save.innerHTML = icon(P.download) + "<span>Download</span>";
  [zoom, inChat, reply, star, pin, fwd, save, react, more].forEach(function (b) { bar.appendChild(b); });

  function item(parent, label, fn) {
    var b = document.createElement("button");
    b.type = "button";
    b.textContent = label;
    b.onclick = function () { closeMenu(); fn(); };
    parent.appendChild(b);
  }
   // uses the chat page's own emoji panel, so tabs, search and HD images are the same
  var panel = null, home = null;
  function toReact(e) {
    var b = e.target.closest("#egrid button");
    if (!b) return;
    e.stopPropagation();
    var img = b.querySelector("img"), em = img ? img.alt : b.textContent;
    var m = current();
    closeEmo();
    if (m) { api.react(m.id, em); toast("Reacted " + em); }
  }
  function closeEmo() {
    if (!panel) return;
    panel.removeEventListener("click", toReact, true);
    panel.style.display = "none";
    home.parentNode.insertBefore(panel, home);
    home.remove();
    panel = home = null;
  }
  function openEmo() {
    closeMenu();
    panel = $("emojipanel");
    if (!panel) return;
    home = document.createComment("emoji");
    panel.parentNode.insertBefore(home, panel);
    view.appendChild(panel);
    panel.addEventListener("click", toReact, true);
    panel.style.display = "flex";
  }
  function openMenu() {
    closeEmo();
    if (menu) { closeMenu(); return; }
    var m = current();
    if (!m) return;
    var real = api.byId()[m.id] || m;
    menu = document.createElement("div");
    menu.className = "iv-menu";
    item(menu, real.starred ? "Unstar" : "Star", function () { onMessage("selStar"); });
    var pinned = api.pins().some(function (p) { return Number(p.message_id) === m.id; });
    item(menu, pinned ? "Unpin" : "Pin", function () { onMessage("selPin"); });
    item(menu, "Show in chat", showInChat);
    item(menu, "Share", function () { $("ivShare").click(); });
    if ($("ivDel").style.display !== "none") {
      item(menu, "Delete", function () { $("ivDel").click(); });
      menu.lastChild.className = "del";
    }
    view.appendChild(menu);
  }
  view.addEventListener("pointerdown", function (e) {
    if (menu && !menu.contains(e.target) && !bar.contains(e.target)) closeMenu();
    if (panel && !panel.contains(e.target) && !react.contains(e.target)) closeEmo();
  });
  // put the panel back when the photo screen closes
  new MutationObserver(function () {
    if (view.style.display === "none") { closeMenu(); closeEmo(); }
  }).observe(view, { attributes: true, attributeFilter: ["style"] });

  api.wrapDraw(function (draw, args) {
    closeMenu();
    draw.apply(null, args);
    var m = current();
    zoom.style.display = m && m.image_url ? "" : "none";
    cap.textContent = (m && m.text) || "";
    cap.style.display = cap.textContent ? "block" : "none";
      cap.style.visibility = "visible";
  });
}
if (window.__mcPhoto) start();
else document.addEventListener("mc-photo", start, { once: true });
})();
