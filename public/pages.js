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
/* Chat and group: a ready screen for each, move first and do the work after */
var openPage = MCpage, dropNow = dropPage, spares = {};
function dress(f) {
  var w = f.contentWindow, d = f.contentDocument;
  if (!d || !d.head || d.mcDone) return;
  d.mcDone = true;
  var s = d.createElement("style");
  s.textContent = "html.embed #backBtn{display:inline-flex !important}";
  d.head.appendChild(s);
  w.addEventListener("click", function (e) {
    if (!/chat|group/.test(w.location.pathname) || !e.target.closest || !e.target.closest("#backBtn")) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    MCclose();
  }, true);
}
function prepare(kind) {
  if (spares[kind] || isWide() || !localStorage.getItem("mychat_token")) return;
  var f = spares[kind] = document.createElement("iframe");
  f.name = "mcpage";
  f.style.cssText = "position:fixed;left:0;top:0;width:100%;height:100%;border:0;background:var(--inb,#fff);z-index:9500;visibility:hidden;transform:translate3d(100%,0,0)";
  f.src = kind + ".html?prep=1&embed=1";
  document.body.appendChild(f);
}
function slideIn(f) {
  requestAnimationFrame(function () {
    requestAnimationFrame(function () {
      document.body.style.pointerEvents = "";
      if (MCPG !== f) return;
      f.style.transition = "transform .38s cubic-bezier(.25,.8,.25,1)";
      f.style.transform = "translate3d(0,0,0)";
    });
  });
}
function openReady(kind, url) {
  prepare(kind); /* does nothing if it is already ready */
  var f = spares[kind], start = Date.now(), opened = 0;
  delete spares[kind];
  history.pushState({ mcpage: 1 }, "");
  MCPG = f;
  f.style.visibility = "visible";
  fitPage();
  document.body.style.pointerEvents = "none";
  slideIn(f); /* move at once, messages fill in while it slides */
  var timer = setInterval(function () {
    var w = f.contentWindow, now = Date.now();
    if (MCPG !== f) return clearInterval(timer);
    if (!opened) {
      if (w.__mcReady) {
        opened = now;
        dress(f);
        w.__mcOpen(url + "&embed=1");
      } else if (now - start > 6000) {
        opened = now;
        w.location.replace(url + "&embed=1");
      }
      return;
    }
    var d = f.contentDocument, box = d && d.getElementById("msgs");
    if (box) dress(f);
    clearInterval(timer);
    f.onload = function () {
      var p = f.contentWindow.location.pathname;
      if (p === "/" || /index\.html$/.test(p)) MCclose(); else dress(f);
    };
  }, 16);
}
MCpage = function (url) {
  var m = /^(chat|group)\.html\?id=\d+&name=[^&]*$/.exec(url);
  if (!MCPG && m) return openReady(m[1], url);
  var official = !MCPG && url === "official.html";
  openPage(url);
  if (official) { MCPG.style.transform = "translate3d(100%,0,0)"; slideIn(MCPG); }
};
dropPage = function () {
  var f = MCPG, m = /(chat|group|official)\.html/.exec(f.src);
  if (!m) return dropNow();
  MCPG = null;
  openChatId = null;
  openGroupId = null;
  document.body.style.pointerEvents = "";
  f.style.pointerEvents = "none";
  f.style.transform = "translate3d(100%,0,0)";
  setTimeout(function () {
    f.remove();
    applyRead();
    render();
    loadChats();
    loadGroups();
    if (m[1] !== "official") setTimeout(function () { prepare(m[1]); }, 600);
  }, 420);
};
setTimeout(function () { prepare("chat"); }, 1200);
setTimeout(function () { prepare("group"); }, 2400);
