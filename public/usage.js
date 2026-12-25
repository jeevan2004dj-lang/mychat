/* Counts which pages and settings are used, and reports app errors. No message text. */
(function () {
  if (window.MCTrack) return;
  var page = location.pathname.split("/").pop().replace(".html", "") || "index";
  var errors = 0;
  function send(kind, name, detail) {
    var token = localStorage.getItem("mychat_token");
    if (!token) return;
    fetch("/api/track", {
      method: "POST", keepalive: true,
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
      body: JSON.stringify({ kind: kind, name: name, detail: detail })
    }).catch(function () {});
  }
  window.MCTrack = send;
  send("open", page);
  function problem(text) {
    if (errors++ >= 3) return;
    // quoted text is removed so no user content is sent
    send("error", page, String(text || "Error").replace(/(["'`]).*?\1/g, "...").slice(0, 200));
  }
  window.addEventListener("error", function (e) { if (e.message) problem(e.message); });
  window.addEventListener("unhandledrejection", function (e) { problem(e.reason && e.reason.message); });
  if (page === "settings") {
    var last = "";
    setInterval(function () {
      var p = window.S && window.S.page;
      if (p && p !== last) send("section", p);
      last = p || "";
    }, 1000);
  }
})();
