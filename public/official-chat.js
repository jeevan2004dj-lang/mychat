/* MyChat Official: row on top of the chat list, read-only screen */
(function () {
  var list = document.getElementById("list");
  if (!list) return;
  var msgs = [], panel = null, body = null;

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
  function title() {
    var t = el("div", "font-weight:600;display:flex;align-items:center;gap:6px;", "MyChat Official");
    t.appendChild(el("span", "display:inline-flex;width:16px;height:16px;border-radius:50%;background:var(--accent);color:#fff;font-size:11px;align-items:center;justify-content:center;", "\u2713"));
    return t;
  }

  var row = el("div", "display:none;flex:none;gap:12px;align-items:center;padding:10px 16px;cursor:pointer;background:var(--inb);border-bottom:1px solid var(--bd);color:var(--txt);");
  var mid = el("div", "flex:1;min-width:0;");
  var last = el("div", "font-size:13px;color:var(--sub);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;");
  var badge = el("span", "display:none;min-width:20px;height:20px;border-radius:10px;background:var(--accent);color:#fff;font-size:12px;align-items:center;justify-content:center;");
  mid.appendChild(title());
  mid.appendChild(last);
  row.appendChild(el("div", "width:44px;height:44px;flex:none;border-radius:50%;background:var(--accent);color:#fff;font-weight:700;display:flex;align-items:center;justify-content:center;", "M"));
  row.appendChild(mid);
  row.appendChild(badge);
  list.parentNode.insertBefore(row, list);

  function paint() {
    var unread = msgs.filter(function (m) { return !m.seen; }).length;
    row.style.display = msgs.length ? "flex" : "none";
    last.textContent = msgs.length ? msgs[msgs.length - 1].body : "";
    badge.textContent = unread;
    badge.style.display = unread && !panel ? "inline-flex" : "none";
    if (!body) return;
    body.textContent = "";
    var prev = "";
    msgs.forEach(function (m) {
      var d = new Date(Number(m.created_ms)), day = d.toDateString();
      if (day !== prev) {
        prev = day;
        var label = day === new Date().toDateString() ? "Today" : day === new Date(Date.now() - 86400000).toDateString() ? "Yesterday" : d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
        var line = el("div", "align-self:center;margin:10px 0 6px;");
        line.appendChild(el("span", "display:inline-block;background:var(--inb);border:1px solid var(--bd);color:var(--sub);font-size:12px;padding:4px 10px;border-radius:10px;", label));
        body.appendChild(line);
      }
      var b = el("div", "margin:2px 8px;");
      b.className = "msg in";
      b.appendChild(el("span", "white-space:pre-wrap;", m.body));
      b.appendChild(el("span", "float:right;margin:7px 0 -3px 12px;font-size:11px;color:var(--sub);line-height:1;", d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })));
      body.appendChild(b);
    });
    body.scrollTop = body.scrollHeight;
  }
  function seen() {
    msgs.forEach(function (m) { m.seen = 1; });
    api("POST", "/seen").catch(function () {});
  }
  function load() {
    api("GET", "").then(function (d) {
      var changed = d.messages.length !== msgs.length || (d.messages.length && d.messages[d.messages.length - 1].id !== msgs[msgs.length - 1].id);
      if (!changed) return;
      msgs = d.messages;
      if (panel) seen();
      paint();
    }).catch(function () {});
  }
  function hide() {
    if (!panel) return;
    panel.remove();
    panel = body = null;
    paint();
  }
  // PC: sit on the right side. Phone: full screen
  function place() {
    if (!panel) return;
    var right = document.getElementById("rightpane");
    var r = window.matchMedia("(min-width: 900px)").matches && right ? right.getBoundingClientRect() : null;
    panel.style.left = r ? r.left + "px" : "0";
    panel.style.top = r ? r.top + "px" : "0";
    panel.style.width = r ? r.width + "px" : "100%";
    panel.style.height = r ? r.height + "px" : "100%";
  }
  window.addEventListener("resize", place);
  // tapping another chat on PC closes this one
  document.addEventListener("click", function (e) {
    var left = document.getElementById("leftpane");
    if (panel && left && left.contains(e.target) && !row.contains(e.target)) hide();
  }, true);
  row.onclick = function () {
    if (panel) return;
    panel = el("div", "position:fixed;z-index:9000;display:flex;flex-direction:column;background:var(--inb);color:var(--txt);");
    var head = el("div", "flex:none;display:flex;gap:10px;align-items:center;");
    head.className = "topbar chatbar";
    var back = el("button", "border:0;background:none;font-size:22px;color:var(--txt);cursor:pointer;padding:0 4px;", "\u2190");
    back.onclick = function () { history.back(); };
    var av = el("div", "flex:none;display:flex;align-items:center;justify-content:center;font-weight:700;", "M");
    av.className = "avatar";
    var name = el("div", "flex:1;min-width:0;");
    name.appendChild(title());
    var st = el("div", "", "Official account");
    st.className = "status";
    name.appendChild(st);
    head.appendChild(back);
    head.appendChild(av);
    head.appendChild(name);
    body = el("div", "min-height:0;");
    body.className = "msgs";
    panel.appendChild(head);
    panel.appendChild(body);
    panel.appendChild(el("div", "flex:none;text-align:center;font-size:13px;color:var(--sub);padding:14px;background:var(--bar);padding-bottom:calc(14px + env(safe-area-inset-bottom,0px));", "Only MyChat can send messages"));
    document.body.appendChild(panel);
    place();
    history.pushState({ official: 1 }, "");
    seen();
    paint();
  };
  window.addEventListener("popstate", hide);
    var backNext = window.__mcBack;
  window.__mcBack = function () {
    if (panel) { history.back(); return "handled"; }
    return backNext ? backNext() : "exit";
  };
  document.addEventListener("visibilitychange", function () { if (!document.hidden) load(); });
  window.addEventListener("mc-official", load);
  setInterval(function () { if (!document.hidden) load(); }, 300000);
  load();
})();
