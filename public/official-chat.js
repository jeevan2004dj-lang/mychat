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
  window.officialRow = row;
  var key = "mychat_official_prefs_" + localStorage.getItem("mychat_user");
  var chat = { pinned: 0, muted: 0, archived: 0, unread: 0, last_time: 0, has: false };
  try { var p = JSON.parse(localStorage.getItem(key)); if (p) { chat.pinned = p.pinned; chat.muted = p.muted; chat.archived = p.archived; } } catch (e) {}
  window.officialChat = chat;
  attachPress(row, "o0");

  // called by the chat list every time it draws
  window.officialDraw = function () {
    localStorage.setItem(key, JSON.stringify(chat));
    row.getAnimations && row.getAnimations().forEach(function (a) { a.cancel(); });
    row.style.cssText = "";
    var isSel = !!selected.o0;
    row.className = "row" + (isSel ? " sel" : "");
    var av = row.querySelector(".avatar");
    av.textContent = "";
    if (isSel) make("span", "chk", av).textContent = "\u2713";
    selAnim(row, av, "o0", isSel);
    var old = right.querySelector(".icons");
    if (old) old.remove();
    var ic = make("div", "icons", right);
    if (Number(chat.muted) === 1) ic.appendChild(muteBadge());
    if (Number(chat.pinned) === 1) make("span", "", ic).textContent = "\uD83D\uDCCC";
    badge.className = "badge" + (Number(chat.muted) === 1 ? " muted" : "");
    ic.appendChild(badge);
  };
  window.officialPost = function (sub, body) {
    return fetch("/api/official/" + sub, { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + localStorage.getItem("mychat_token") }, body: JSON.stringify(body || {}) })
      .then(function (r) { return r.ok; }, function () { return false; });
  };
  // after Delete: empty it, a new message brings it back
  window.officialCleared = function () {
    msgs = [];
    chat.pinned = 0;
    localStorage.setItem("mychat_official_" + localStorage.getItem("mychat_user"), "[]");
    paint();
    var f = document.getElementById("chatFrame");
    if (String(f.getAttribute("src")).indexOf("official.html") === 0) closeRight();
  };

  function paint() {
    var unread = msgs.filter(function (m) { return !m.seen; }).length;
      var at = msgs.length ? Number(msgs[msgs.length - 1].created_ms) : 0;
       chat.last_time = at;
    chat.unread = unread;
    chat.has = msgs.length > 0;
    time.textContent = at ? fmtDay(at) : "";
    time.className = unread ? "time unread" : "time";
    last.textContent = msgs.length ? msgs[msgs.length - 1].body.split("\u001f").pop() : "";
    badge.textContent = unread;
    badge.style.display = unread ? "" : "none";
  }
  function load() {
    api("GET", "").then(function (d) {
            msgs = d.messages;
      if (d.prefs) { chat.pinned = d.prefs.pinned; chat.muted = d.prefs.muted; chat.archived = d.prefs.archived; }
      paint();
      if (window.__drawn) render();
      try { localStorage.setItem("mychat_official_" + localStorage.getItem("mychat_user"), JSON.stringify(msgs)); } catch (e) {}
    }).catch(function () {});
  }
  // opens like a normal chat: right side on PC, page on top on phone
  row.onclick = function () {
        if (Date.now() < ignoreClickUntil) return;
    if (selectedIds().length > 0) { toggleSelect("o0"); return; }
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
  load();
})();
