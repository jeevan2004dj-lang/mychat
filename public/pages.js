/* Phone: open chats, groups and Settings on top of Home, so Home never reloads */
var MCPG = null;
function MCpage(url) {
  if (MCPG) { /* already open: change the page inside it */
    var now = MCPG.contentWindow.location;
    var go = url + (url.indexOf("?") < 0 ? "?" : "&") + "embed=1";
    MCPG.from = now.pathname;
    if (/newgroup/.test(now.pathname)) now.replace(go); else now.href = go;
    return;
  }
  var f = document.createElement("iframe");
  f.name = "mcpage";
  f.style.cssText = "position:fixed;left:0;top:0;width:100%;height:100%;border:0;background:var(--inb,#fff);z-index:9500";
  f.src = url + (url.indexOf("?") < 0 ? "?" : "&") + "embed=1";
  f.onload = function () {
    var w = f.contentWindow, d = f.contentDocument, p = w.location.pathname;
    if (p === "/" || /index\.html$/.test(p)) {
      var next = w.location.search;
      if (next) location.replace("index.html" + next); else MCclose();
      return;
    }
    var s = d.createElement("style");
    s.textContent = "html.embed #backBtn{display:inline-flex !important}";
    d.head.appendChild(s);
    w.addEventListener("click", function (e) {
      if (!/chat|group/.test(p) || !e.target.closest || !e.target.closest("#backBtn")) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      MCclose();
    }, true);
  };
  history.pushState({ mcpage: 1 }, "");
  document.body.appendChild(f);
  MCPG = f;
  fitPage();
}
function fitPage() {
  var v = window.visualViewport;
  if (!MCPG || !v) return;
  MCPG.style.top = v.offsetTop + "px";
  MCPG.style.height = v.height + "px";
}
if (window.visualViewport) {
  window.visualViewport.addEventListener("resize", fitPage);
  window.visualViewport.addEventListener("scroll", fitPage);
}
function dropPage() {
  MCPG.remove();
  MCPG = null;
  openChatId = null;
  openGroupId = null;
  applyRead();
  render();
  loadChats();
  loadGroups();
}
/* Back button on the page: remove it, then drop its history step */
var closing = false;
function MCclose() {
  if (!MCPG) return;
  dropPage();
  closing = true;
  history.back();
}
window.addEventListener("popstate", function (e) {
  if (closing) {
    e.stopImmediatePropagation();
    if (e.state && e.state.mcpage) history.back(); else closing = false;
    return;
  }
  if (!MCPG || (e.state && e.state.mcpage)) return;
  e.stopImmediatePropagation();
  dropPage();
}, true);
if (history.state && history.state.mcpage) history.replaceState(null, "");

/* chat and group pages call this to go home */
var closeWide = window.closeRight;
window.closeRight = function () {
  if (!MCPG) return closeWide();
  var w = MCPG.contentWindow;
  if (/myprofile/.test(w.location.pathname) && /settings/.test(MCPG.from || "")) w.history.back();
  else MCclose();
};

/* Android Back button */
var backBefore = window.__mcBack;
window.__mcBack = function () {
  if (!MCPG) return backBefore();
  var w = MCPG.contentWindow;
  if (!w.__mcBack || w.__mcBack() !== "handled") MCclose();
  return "handled";
};

/* pages that open the desktop side panel: on a phone, use the page on top */
["openRight", "openProfileRight", "openSettingsRight", "openCallsRight"].forEach(function (k) {
  var wide = window[k];
  window[k] = function (id, name) {
    if (!MCPG) return wide(id, name);
    MCpage(k === "openRight" ? "chat.html?id=" + encodeURIComponent(id) + "&name=" + encodeURIComponent(name) :
      k === "openProfileRight" ? "myprofile.html" : k === "openSettingsRight" ? "settings.html" : "calls.html");
  };
});
/* Instant chat screen: show saved messages while the real chat loads behind it */
var SHELL_KEY = "mychat_chatshell", openPage = MCpage;
MCpage = function (url) {
  var fresh = !MCPG;
  openPage(url);
  var m = /^chat\.html\?id=(\d+)&name=([^&]*)$/.exec(url);
  if (fresh && m && MCPG) instant(MCPG, m[1], decodeURIComponent(m[2]));
};
async function instant(frame, id, name) {
  var pre = null, start = Date.now();
  var timer = setInterval(function () {
    var d = frame.contentDocument;
    var ready = d && d.querySelector("#msgs .mrow");
    var empty = d && d.readyState === "complete" && Date.now() - start > 2500;
    if (MCPG === frame && !ready && !empty && Date.now() - start < 8000) return;
    clearInterval(timer);
    if (MCPG === frame && ready) saveShell(d);
    if (pre) pre.remove();
    pre = frame = null;
  }, 30);
  var shell = localStorage.getItem(SHELL_KEY);
  if (!shell) return;
  var c = await MyChatOffline.cacheGet(MyChatOffline.msgKey("chat", id));
  if (!frame || MCPG !== frame || !c || !c.messages) return;
  var d = new DOMParser().parseFromString(shell, "text/html");
  d.getElementById("nm").textContent = c.name || name;
  var av = d.getElementById("av");
  if (c.other_avatar) { av.classList.add("img"); av.style.backgroundImage = 'url("' + c.other_avatar + '")'; }
  else av.textContent = (c.name || name).slice(0, 2).toUpperCase();
  var list = d.getElementById("msgs");
  function add(tag, cls, parent, text) {
    var e = d.createElement(tag);
    e.className = cls;
    if (text) e.textContent = text;
    parent.appendChild(e);
    return e;
  }
  var day = "", who = null;
  function dayName(t) {
    var now = Date.now();
    if (t.toDateString() === new Date(now).toDateString()) return "Today";
    if (t.toDateString() === new Date(now - 86400000).toDateString()) return "Yesterday";
    return (now - t) / 86400000 < 6 ? t.toLocaleDateString("en-US", { weekday: "long" }) :
      t.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
  }
  c.messages.slice(-30).forEach(function (x) {
    var side = Number(x.sender_id) === Number(c.me) ? "out" : "in";
    var t = new Date(x.created_at);
    if (t.toDateString() !== day) {
      day = t.toDateString();
      who = null;
      add("span", "", add("div", "dayline", list), dayName(t));
    }
    var row = add("div", "mrow " + side, list);
    row.style.paddingTop = who === x.sender_id ? "1px" : "10px";
    row.style.paddingBottom = "1px";
    who = x.sender_id;
    var b = add("div", "msg " + side, add("div", "mcol", row));
    add("span", "mtext", b, x.deleted ? "This message was deleted" : x.text || (x.image_url ? "\uD83D\uDCF7 Photo" : "\uD83D\uDCCE Attachment"));
    add("span", "", add("span", "meta", b), t.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true }));
  });
  pre = document.createElement("iframe");
  pre.style.cssText = frame.style.cssText;
  pre.style.zIndex = 9501;
  pre.onload = function () {
    var p = pre && pre.contentDocument;
    if (!p) return;
    var m = p.getElementById("msgs");
    m.scrollTop = m.scrollHeight;
    p.getElementById("backBtn").onclick = function (e) { e.preventDefault(); MCclose(); };
  };
  pre.srcdoc = "<!DOCTYPE html>" + d.documentElement.outerHTML;
  document.body.appendChild(pre);
}
/* keep a copy of the empty chat screen (no messages, no names) */
function saveShell(d) {
  var h = d.documentElement.cloneNode(true);
  h.querySelectorAll("script, iframe").forEach(function (e) { e.remove(); });
  ["msgs", "nm", "st", "pinText", "toast"].forEach(function (i) {
    var e = h.querySelector("#" + i);
    if (e) e.textContent = "";
  });
  h.querySelectorAll(".overlay, #imgView, #avView").forEach(function (e) { e.remove(); });
  var av = h.querySelector("#av");
  if (av) { av.textContent = ""; av.classList.remove("img"); av.removeAttribute("style"); }
  var inp = h.querySelector("#inp");
  if (inp) inp.textContent = "";
  try { localStorage.setItem(SHELL_KEY, h.outerHTML); } catch (e) {}
}
