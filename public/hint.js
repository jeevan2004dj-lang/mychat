/* Help Center: opens Help over the app (no reload), and glow or tip after "Try this feature" */
var MCH = null;
function MChelp() {
  if (MCH) return;
  var dots = document.getElementById("moreBtn");
  var r = dots ? dots.getBoundingClientRect() : { left: innerWidth - 30, top: 30, width: 0, height: 0 };
  var f = document.createElement("iframe");
  f.name = "mchelp";
  f.title = "Help";
  var keep = history.state && history.state.mchelp, at = "";
  try { at = sessionStorage.getItem("mychat_help_at") || ""; } catch (e) {}
  f.src = "help.html" + (keep ? at : "");
  f.onload = function () {
    var hold = document.getElementById("mchold");
    if (hold) hold.remove();
    var w = f.contentWindow;
    function save() { try { sessionStorage.setItem("mychat_help_at", w.location.hash); } catch (e) {} }
    save();
    w.addEventListener("hashchange", save);
  };
  f.style.cssText = "position:fixed;left:0;top:0;width:100%;height:100%;border:0;background:#fff;z-index:2147483000";
  f.style.transformOrigin = (r.left + r.width / 2) + "px " + (r.top + r.height / 2) + "px";
  var menu = document.getElementById("menu");
  if (menu) menu.classList.remove("open");
  document.body.appendChild(f);
  MCH = f;
  if (!keep) history.pushState({ mchelp: 1 }, "");
  if (!keep && f.animate) f.animate([{ transform: "scale(.05)", opacity: 0 }, { transform: "scale(1)", opacity: 1 }], { duration: 320, easing: "cubic-bezier(.2,.8,.2,1)" });
}
function MChelpClose() { history.back(); }
window.addEventListener("popstate", function (e) {
  if (!MCH || (e.state && e.state.mchelp)) return;
  e.stopImmediatePropagation();
  var f = MCH;
  MCH = null;
  if (!f.animate) { f.remove(); return; }
  var an = f.animate([{ transform: "scale(1)", opacity: 1 }, { transform: "scale(.05)", opacity: 0 }], { duration: 280, easing: "ease-in", fill: "forwards" });
  an.onfinish = function () { f.remove(); };
}, true);
if (history.state && history.state.mchelp) MChelp();
window.addEventListener("load", function () {
  var p = new URLSearchParams(location.search), hl = p.get("hl"), tip = p.get("tip");
  if (tip || hl) {
    var u = new URL(location.href);
    u.searchParams.delete("tip");
    u.searchParams.delete("hl");
    history.replaceState(history.state, "", u.pathname + u.search + u.hash);
  }
  if (history.state && history.state.mchelp) MChelp();
  else if (p.get("help")) setTimeout(MChelp, 300);
  if (tip) {
    var t = document.createElement("div");
    t.textContent = tip;
    t.style.cssText = "position:fixed;left:12px;right:12px;top:80px;z-index:99999;padding:12px;border-radius:14px;background:#ffe6cc;color:#7a3d00;font:600 14px system-ui;text-align:center";
    document.body.appendChild(t);
    setTimeout(function () { t.remove(); }, 6000);
  }
  if (!hl) return;
  function find() {
    if (hl.indexOf("t:") !== 0) return document.querySelector(hl.split(",").map(function (s) {
      return document.getElementById("detail") ? (s.charAt(0) === "#" || s === ".card.profile" ? s : "#detail " + s) : s;
    }).join(","));
    return [].filter.call(document.querySelectorAll(".it"), function (e) { return e.textContent.indexOf(hl.slice(2)) >= 0; })[0];
  }
  var seen = 0, tries = 0;
  var timer = setInterval(function () {
    var e = find();
    if (e) {
      if (!seen) e.scrollIntoView({ block: "center" });
      e.style.boxShadow = seen % 4 < 2 ? "0 0 0 4px #ff9f43, 0 0 18px #ff9f43" : "0 0 0 4px #ffd8a8";
      if (++seen > 15) { e.style.boxShadow = ""; clearInterval(timer); }
    }
    if (++tries > 50) { if (e) e.style.boxShadow = ""; clearInterval(timer); }
  }, 200);
});
