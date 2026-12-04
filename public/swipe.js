// Swipe left or right: Chats <-> Status <-> Entertainment <-> Tasks
(function () {
  if (window.self !== window.top) return;

  var PAGES = ["index.html", "status.html", "entertainment.html", "tasks.html"];
  var KEY = "mychat_swipe";
  var name = window.location.pathname.split("/").pop() || "index.html";
  var here = PAGES.indexOf(name);
  if (here < 0) here = PAGES.indexOf(name + ".html");
  if (here < 0) return;

  // no swipe when the finger starts on these
    var SKIP = "input, textarea, select, iframe, video, .fab, .searchfab, #ov, .ckw, " +
    "#shorts, #player, .cp-panel, .avview, #impPop, .st-comp, .sv, .st-sheet-ov";

  // slide the new page in
  try {
    var dir = Number(sessionStorage.getItem(KEY)) || 0;
    sessionStorage.removeItem(KEY);
    if (dir && document.body.animate) {
      document.documentElement.style.overflowX = "hidden";
      document.body.animate(
        [{ transform: "translateX(" + (dir * 40) + "%)", opacity: 0.3 },
         { transform: "none", opacity: 1 }],
        { duration: 220, easing: "ease-out" }
      );
    }
  } catch (e) {}

  var sx = 0, sy = 0, st = 0, on = false;

  function blocked(el) {
    if (window.innerWidth >= 900) return true;
    if (document.documentElement.classList.contains("cp-open")) return true;
    var sel = document.getElementById("selbar");
    if (sel && sel.style.display === "flex") return true;
    if (!el || !el.closest) return true;
    if (el.closest(SKIP)) return true;
    // rows that scroll sideways keep their own swipe
    while (el && el !== document.body) {
      if (el.scrollWidth > el.clientWidth + 4) {
        var o = getComputedStyle(el).overflowX;
        if (o === "auto" || o === "scroll") return true;
      }
      el = el.parentElement;
    }
    return false;
  }

  document.addEventListener("touchstart", function (e) {
    on = false;
    if (e.touches.length !== 1) return;
    var t = e.touches[0];
    // the screen edges belong to the phone's back gesture
    if (t.clientX < 24 || t.clientX > window.innerWidth - 24) return;
    if (blocked(e.target)) return;
    sx = t.clientX; sy = t.clientY; st = Date.now(); on = true;
  }, { passive: true });

  document.addEventListener("touchmove", function (e) {
    if (e.touches.length !== 1) on = false;
  }, { passive: true });

  document.addEventListener("touchcancel", function () { on = false; }, { passive: true });

  document.addEventListener("touchend", function (e) {
    if (!on) return;
    on = false;
    var t = e.changedTouches[0];
    var dx = t.clientX - sx, dy = t.clientY - sy;
    if (Date.now() - st > 600) return;
    if (Math.abs(dx) < 70 || Math.abs(dx) < Math.abs(dy) * 2) return;
    var step = dx < 0 ? 1 : -1;
    var next = here + step;
    if (next < 0 || next >= PAGES.length) return;
    try { sessionStorage.setItem(KEY, String(step)); } catch (x) {}
    window.location.href = PAGES[next];
  }, { passive: true });
})();
