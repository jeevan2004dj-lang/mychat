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
/* Chat and group: grey spreads from the tap, then the ready page slides in */
var tap = null, openPage = MCpage, dropNow = dropPage;
document.addEventListener("pointerdown", function (e) {
  var r = e.target.closest && e.target.closest(".row");
  tap = r ? { box: r.getBoundingClientRect(), x: e.clientX, y: e.clientY } : null;
}, true);
function spread(t) {
  var b = t.box, x = t.x - b.left, y = t.y - b.top;
  var R = Math.hypot(Math.max(x, b.width - x), Math.max(y, b.height - y));
  var box = document.createElement("div"), dot = document.createElement("div");
  box.style.cssText = "position:fixed;overflow:hidden;pointer-events:none;z-index:9400;left:" + b.left + "px;top:" + b.top + "px;width:" + b.width + "px;height:" + b.height + "px";
  dot.style.cssText = "position:absolute;border-radius:50%;background:rgba(128,128,128,.10);left:" + (x - R) + "px;top:" + (y - R) + "px;width:" + 2 * R + "px;height:" + 2 * R + "px";
  box.appendChild(dot);
  document.body.appendChild(box);
  dot.animate([{ transform: "scale(0)" }, { transform: "scale(1)" }], { duration: 350, easing: "ease-out", fill: "forwards" });
  return box;
}
MCpage = function (url) {
  var fresh = !MCPG;
  openPage(url);
  var f = MCPG;
  if (!fresh || !f || !/^(chat|group)\.html\?id=\d+&name=[^&]*$/.test(url)) return;
  var grey = tap && spread(tap), start = Date.now();
  tap = null;
  f.style.transform = "translate3d(100%,0,0)";
  f.style.willChange = "transform";
  document.body.style.pointerEvents = "none";
  var timer = setInterval(function () {
    var d = f.contentDocument, age = Date.now() - start;
    var box = d && d.getElementById("msgs");
    if (box && !d.getElementById("mcArrow")) {
      var s = d.createElement("style");
      s.id = "mcArrow";
      s.textContent = "html.embed #backBtn{display:inline-flex !important}";
      d.head.appendChild(s);
      d.addEventListener("click", function (e) {
        if (!e.target.closest || !e.target.closest("#backBtn")) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        MCclose();
      }, true);
    }
    var ready = box && (box.querySelector(".mrow") || age >= 500);
    if (MCPG === f && (age < 380 || (!ready && age < 4000))) return;
    clearInterval(timer);
    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        document.body.style.pointerEvents = "";
        f.style.transition = "transform .42s cubic-bezier(.25,.8,.25,1)";
        f.style.transform = "translate3d(0,0,0)";
        setTimeout(function () { if (grey) grey.remove(); }, 450);
      });
    });
  }, 30);
};
dropPage = function () {
  var f = MCPG;
  if (/(chat|group)\.html/.test(f.src)) f.remove = function () {
    f.style.pointerEvents = "none";
    f.style.transform = "translate3d(100%,0,0)";
    setTimeout(function () { HTMLElement.prototype.remove.call(f); }, 450);
  };
  dropNow();
};
