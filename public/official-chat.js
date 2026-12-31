/* MyChat Official: row on top of the chat list, read-only screen */
(function () {
  var list = document.getElementById("list");
  if (!list) return;
  var msgs = [];

  function el(tag, css, text) {
    var n = document.createElement(tag);
    n.style.cssText = css || "";
    if (text) n.textContent = text;
    return n;
  }
  function api(method, path) {
    return fetch("/api/official" + path, { method: method, headers: { Authorization: "Bearer " + localStorage.getItem("mychat_token") } })
      .then(function (r) { if (!r.ok) throw new Error(); return r.json(); });
  }
   function make(tag, cls, parent) {
    var n = document.createElement(tag);
    n.className = cls;
    if (parent) parent.appendChild(n);
    return n;
  }
  var row = make("a", "row");
  make("div", "avatar", row).style.background = "url('/mychat_logo.png?v=3') center/cover";
  var mid = make("div", "mid", row);
  var name = make("div", "name", mid);
  name.textContent = "MyChat Official ";
  name.appendChild(el("span", "display:inline-flex;width:16px;height:16px;border-radius:50%;background:var(--accent);color:#fff;font-size:11px;align-items:center;justify-content:center;", "\u2713"));
  var last = make("div", "last", mid);
  var right = make("div", "right", row);
  var time = make("div", "time", right);
  var badge = make("div", "badge", right);
  list.insertBefore(row, list.firstChild);
  window.officialRow = row;

  function paint() {
    var unread = msgs.filter(function (m) { return !m.seen; }).length;
      var at = msgs.length ? Number(msgs[msgs.length - 1].created_ms) : 0;
    window.officialTime = at;
    window.officialUnread = unread;
    row.style.display = msgs.length ? "" : "none";
    time.textContent = at ? fmtDay(at) : "";
    time.className = unread ? "time unread" : "time";
    last.textContent = msgs.length ? msgs[msgs.length - 1].body.split("\u001f").pop() : "";
    badge.textContent = unread;
    badge.style.display = unread ? "" : "none";
  }
  function load() {
    api("GET", "").then(function (d) {
         msgs = d.messages;
           paint();
      if (list.querySelectorAll(".row").length > 1) render();
      try { localStorage.setItem("mychat_official_" + localStorage.getItem("mychat_user"), JSON.stringify(msgs)); } catch (e) {}
    }).catch(function () {});
  }
  // opens like a normal chat: right side on PC, page on top on phone
  row.onclick = function () {
    msgs.forEach(function (m) { m.seen = 1; });
    paint();
    if (!window.matchMedia("(min-width: 900px)").matches) { MCpage("official.html"); return; }
    var f = document.getElementById("chatFrame");
    openChatId = null;
    openGroupId = null;
    f.removeAttribute("data-id");
    if (f.getAttribute("src") !== "official.html?embed=1") f.src = "official.html?embed=1";
    f.style.display = "block";
    document.getElementById("placeholder").style.display = "none";
    render();
  };
  document.addEventListener("visibilitychange", function () { if (!document.hidden) load(); });
  window.addEventListener("mc-official", load);
  setInterval(function () { if (!document.hidden) load(); }, 300000);
  try { msgs = JSON.parse(localStorage.getItem("mychat_official_" + localStorage.getItem("mychat_user"))) || []; } catch (e) {}
   paint();
  if (list.querySelectorAll(".row").length > 1) render();
  load();
})();
