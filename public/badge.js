/* MyChat: number on the home-screen icon.
   Needs GET /api/push/unread -> { count: N } (added in routes/push.js). */
(function () {
  var timer = null;

  function setNum(n) {
    try {
      if (n > 0 && navigator.setAppBadge) navigator.setAppBadge(n);
      else if (navigator.clearAppBadge) navigator.clearAppBadge();
    } catch (e) {}
  }

  async function refresh() {
    if (typeof window.__iconMsgs === "number") { setNum(window.__iconMsgs); return; }
    var token = localStorage.getItem("mychat_token");
    if (!token) { setNum(0); return; }
    try {
      var r = await fetch("/api/push/unread", {
        headers: { Authorization: "Bearer " + token }
      });
      if (!r.ok) return;
      var d = await r.json();
      setNum(Number(d.count) || 0);
    } catch (e) {}
  }

  // wait a moment so many events cause only one request
  function soon() {
    clearTimeout(timer);
    timer = setTimeout(refresh, 800);
  }

  window.MyChatBadge = { refresh: soon, clear: function () { setNum(0); } };

  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "visible") soon();
  });
  window.addEventListener("pageshow", soon);
  soon();
})();
