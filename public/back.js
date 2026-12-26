/* Android Back button: one step at a time */
(function () {
  var prev = window.__mcBack;
  function all(s) { return document.querySelectorAll(s); }
  function last(s) { var a = all(s); return a[a.length - 1]; }
  window.__mcBack = function () {
    // Help opened on top of Home or Settings
    if (window.MCH) {
      var b = window.MCH.contentDocument.getElementById("bk");
      if (b) b.click(); else history.back();
      return "handled";
    }
    if (prev) return prev();
    var page = location.pathname.split("/").pop().replace(".html", "");
    var el;
    if (page === "status") {
      if ((el = last(".st-sheet-ov"))) { el.remove(); return "handled"; }
      if ((el = document.querySelector(".st-comp-top .st-btn"))) { el.click(); return "handled"; }
      if (document.querySelector(".sv")) { history.back(); return "handled"; }
      if (window.self !== window.top) return "root";
      location.replace("index.html");
      return "handled";
    }
    if (page === "status-privacy") { location.replace("status.html"); return "handled"; }
    if (page === "group") {
      if ((el = last(".ipage .iback"))) { el.click(); return "handled"; }
      if ((el = last(".ck-ov"))) { el.remove(); return "handled"; }
    }
    el = document.querySelector("#back, #backBtn, #bk");
    if (el) { el.click(); return "handled"; }
    if (["", "index", "login", "locked", "calc", "weather"].indexOf(page) >= 0) return "exit";
    if (history.length > 1) history.back();
    else location.replace("/index.html");
    return "handled";
  };
})();
document.addEventListener("click", function (e) {
  var el = e.target.closest && e.target.closest('a[href="index.html"], [onclick*="index.html"]');
  if (!el || window.__mini || history.length < 2 || !document.referrer) return;
  var ref = new URL(document.referrer);
  if (ref.origin !== location.origin || !/(\/|\/index\.html)$/.test(ref.pathname)) return;
  e.preventDefault();
  e.stopPropagation();
  history.back();
}, true);
