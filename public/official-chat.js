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
    msgs.forEach(function (m) {
      var b = el("div", "align-self:flex-start;max-width:85%;background:var(--inb);border-radius:10px;padding:8px 12px;", m.body);
      b.appendChild(el("div", "font-size:11px;color:var(--sub);margin-top:4px;", new Date(Number(m.created_ms)).toLocaleString()));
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
  row.onclick = function () {
    if (panel) return;
    panel = el("div", "position:fixed;inset:0;z-index:9000;display:flex;flex-direction:column;background:var(--bg);color:var(--txt);padding-top:env(safe-area-inset-top,0px);");
    var head = el("div", "display:flex;gap:12px;align-items:center;padding:12px;background:var(--bar);");
    var back = el("button", "border:0;background:none;font-size:22px;color:var(--txt);cursor:pointer;", "\u2190");
    back.onclick = function () { history.back(); };
    head.appendChild(back);
    head.appendChild(title());
    body = el("div", "flex:1;overflow-y:auto;display:flex;flex-direction:column;gap:8px;padding:12px;");
    panel.appendChild(head);
    panel.appendChild(body);
    panel.appendChild(el("div", "text-align:center;font-size:13px;color:var(--sub);padding:12px;background:var(--bar);", "Only MyChat can send messages"));
    document.body.appendChild(panel);
    history.pushState({ official: 1 }, "");
    seen();
    paint();
  };
  window.addEventListener("popstate", hide);
  document.addEventListener("visibilitychange", function () { if (!document.hidden) load(); });
  window.addEventListener("mc-official", load);
  setInterval(function () { if (!document.hidden) load(); }, 300000);
  load();
})();
