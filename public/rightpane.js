/* PC only: keeps the right side open after refresh, and adds a close arrow */
(function () {
  var f = document.getElementById("chatFrame"), ph = document.getElementById("placeholder"), KEY = "mychat_right";
  if (!f || !ph) return;
  var ARROW = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 12H5M12 19l-7-7 7-7"/></svg>';
  function user() { try { return localStorage.getItem("mychat_user") || ""; } catch (e) { return ""; } }

  function chatArrow(d) {
    var b = d.getElementById("backBtn");
    if (!b || d.documentElement.classList.contains("mini")) return;
    b.style.setProperty("display", "inline-flex", "important");
    b.addEventListener("click", function (e) { e.preventDefault(); e.stopImmediatePropagation(); closeRight(); }, true);
  }
  function settingsArrow(d) {
    function add() {
      var hd = d.querySelector("#menu .hd");
      if (!hd || hd.querySelector("button")) return;
      var b = d.createElement("button");
      b.type = "button";
      b.setAttribute("aria-label", "Close");
      b.innerHTML = ARROW;
      b.onclick = function () { closeRight(); };
      hd.insertBefore(b, hd.firstChild);
    }
    add();
    var m = d.getElementById("menu");
    if (m) new MutationObserver(add).observe(m, { childList: true });
  }

  var old = null;
  try { old = JSON.parse(sessionStorage.getItem(KEY)); } catch (e) {}

  f.addEventListener("load", function () {
    var path = "", d;
    try { var l = f.contentWindow.location; path = l.pathname.split("/").pop() + l.search; d = f.contentDocument; } catch (e) { return; }
    try {
      if (!/\.html/.test(path) || /^(index|login|locked|help)\.html/.test(path)) sessionStorage.removeItem(KEY);
      else sessionStorage.setItem(KEY, JSON.stringify({ u: user(), p: path }));
    } catch (e) {}
    if (/^(chat|group)\.html/.test(path)) chatArrow(d);
    if (/^settings\.html/.test(path)) settingsArrow(d);
  });

  if (old && old.u === user() && innerWidth >= 900) {
    var id = new URLSearchParams(old.p.split("?")[1] || "").get("id");
    if (id && /^chat\.html/.test(old.p)) { openChatId = Number(id); f.setAttribute("data-id", id); }
    if (id && /^group\.html/.test(old.p)) openGroupId = Number(id);
    f.src = old.p;
    f.style.display = "block";
    ph.style.display = "none";
  }
})();

/* Window moved between one column and two columns: lay the page out again */
(function () {
  var mq = window.matchMedia("(min-width: 900px)");
  if (!mq.addEventListener) return;
  mq.addEventListener("change", function () {
    try {
      if (mq.matches && window.MCPG) {
        var l = MCPG.contentWindow.location;
            var page = l.pathname.split("/").pop();
        var p = page + (/^(chat|group|settings)\.html/.test(page) ? l.search.replace(/[?&](embed|prep)=1/g, "") : l.search);
        if (/^(chat|group|settings|broadcast|calls|myprofile|newgroup)\.html/.test(p)) {
          sessionStorage.setItem("mychat_right", JSON.stringify({ u: localStorage.getItem("mychat_user") || "", p: p }));
        }
      }
    } catch (e) {}
    location.reload();
  });
})();
