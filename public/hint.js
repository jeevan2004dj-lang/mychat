/* Help Center: glow or tip after "Try this feature", and Help in the right pane */
function MChelp() {
  var w = window.matchMedia("(min-width: 900px)").matches;
  if (!w || !window.openSettingsRight) { location.href = "help.html"; return; }
  window.openSettingsRight();
  var f = document.querySelector("#rightpane iframe");
  if (f) f.src = "help.html?embed=1"; else location.href = "help.html";
}
window.addEventListener("load", function () {
  var p = new URLSearchParams(location.search), hl = p.get("hl"), tip = p.get("tip");
  if (p.get("help")) setTimeout(MChelp, 300);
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
