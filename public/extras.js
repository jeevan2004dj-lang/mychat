/* Group @mentions + contact sharing */
(function () {
  var box = document.getElementById("msgs"), inp = document.getElementById("inp"), menu = document.getElementById("plusMenu");
  if (!box || !inp || !menu) return;
  var token = localStorage.getItem("mychat_token");
  var isGroup = /group\.html/.test(location.pathname);
  var gid = Number(new URLSearchParams(location.search).get("id"));
  var names = [], timer = null;

  function get(url, opt) {
    opt = opt || {};
    opt.headers = { "Content-Type": "application/json", Authorization: "Bearer " + token };
    return fetch(url, opt).then(function (r) { return r.json(); });
  }
  function el(tag, css, text) {
    var e = document.createElement(tag);
    if (css) e.style.cssText = css;
    if (text) e.textContent = text;
    return e;
  }
  var btnCss = "display:block;width:100%;text-align:left;padding:11px 16px;border:0;background:none;color:var(--txt);font-size:15px";

  /* ---------- Share contact ---------- */
  function pickContact() {
    get("/api/chats").then(function (d) {
      var ov = el("div", "position:fixed;inset:0;z-index:200;background:rgba(0,0,0,.45);display:flex;align-items:flex-end;justify-content:center");
      var sheet = el("div", "width:100%;max-width:520px;max-height:70%;overflow:auto;background:var(--inb);color:var(--txt);border-radius:14px 14px 0 0;padding:8px 0");
      sheet.appendChild(el("div", "padding:8px 16px;font-weight:700", "Send contact"));
      (d.chats || []).forEach(function (c) {
        if (!c.other_username) return;
        var b = el("button", btnCss, "👤 " + c.other_username);
        b.type = "button";
        b.onclick = function () { ov.remove(); window.mcSend("👤 Contact: " + c.other_username); };
        sheet.appendChild(b);
      });
      ov.onclick = function (e) { if (e.target === ov) ov.remove(); };
      ov.appendChild(sheet);
      document.body.appendChild(ov);
    }).catch(function () { alert("Could not load contacts. Check your internet."); });
  }
  var cb = el("button", "", "👤 Contact");
  cb.type = "button";
  cb.onclick = pickContact;
  menu.appendChild(cb);

  function openChat(name) {
    get("/api/chats", { method: "POST", body: JSON.stringify({ username: name }) }).then(function (d) {
      if (!d.chatId) { alert(d.error || "Could not open chat"); return; }
      window.location.href = "chat.html?id=" + d.chatId + "&name=" + encodeURIComponent(d.name);
    });
  }

  /* ---------- Show contact cards and highlight mentions ---------- */
  function mark(t) {
    var walker = document.createTreeWalker(t, NodeFilter.SHOW_TEXT), list = [], n;
    while ((n = walker.nextNode())) if (n.nodeValue.indexOf("@") >= 0 && !n.parentNode.closest("a,.mc-tag")) list.push(n);
    list.forEach(function (node) {
      for (var i = 0; i < names.length; i++) {
        var at = node.nodeValue.toLowerCase().indexOf("@" + names[i].toLowerCase());
        if (at < 0) continue;
        var mid = node.splitText(at);
        mid.splitText(names[i].length + 1);
        var s = el("span", "color:#1e88e5;font-weight:700");
        s.className = "mc-tag";
        mid.parentNode.insertBefore(s, mid);
        s.appendChild(mid);
        break;
      }
    });
  }
  function paint() {
    box.querySelectorAll(".mtext").forEach(function (t) {
      var m = /^\s*(?:👤)?\s*Contact: ([A-Za-z0-9_ ]{3,30})\s*$/u.exec(t.textContent);
      if (m && !t.querySelector(".mc-open")) {
        var b = el("button", "display:block;margin-top:6px;padding:6px 18px;border:1px solid currentColor;border-radius:16px;background:none;color:inherit;font-weight:600", "Message");
        b.type = "button";
        b.className = "mc-open";
        b.onclick = function (e) { e.stopPropagation(); openChat(m[1].trim()); };
        t.appendChild(b);
      } else if (isGroup && names.length) mark(t);
    });
  }
  new MutationObserver(paint).observe(box, { childList: true, subtree: true });
  paint();

  /* ---------- @mention list (groups only) ---------- */
  if (!isGroup) return;
  get("/api/groups/" + gid + "?limit=100").then(function (d) {
    names = (d.members || []).map(function (u) { return u.username; }).sort(function (a, b) { return b.length - a.length; });
    paint();
  }).catch(function () {});

  var bar = el("div", "display:none;max-height:180px;overflow:auto;background:var(--inb);border-top:1px solid rgba(128,128,128,.3)");
  var foot = inp.closest("footer");
  foot.parentNode.insertBefore(bar, foot);

  inp.addEventListener("input", function () {
    clearTimeout(timer);
    var before = inp.value.slice(0, inp.selectionStart);
    var m = /(^|\s)@([A-Za-z0-9_]{0,30})$/.exec(before);
    if (!m) { bar.style.display = "none"; return; }
    timer = setTimeout(function () {
      get("/api/groups/" + gid + "?limit=20&q=" + encodeURIComponent(m[2])).then(function (d) {
        bar.textContent = "";
        (d.members || []).forEach(function (u) {
          if (Number(u.id) === Number(d.me)) return;
          if (names.indexOf(u.username) < 0) names.push(u.username);
          var b = el("button", btnCss, "@" + u.username);
          b.type = "button";
          b.onpointerdown = function (e) { e.preventDefault(); };
          b.onclick = function () {
            var start = before.length - m[2].length - 1;
            var head = before.slice(0, start) + "@" + u.username + " ";
            inp.value = head + inp.value.slice(before.length);
            inp.setSelectionRange(head.length, head.length);
            bar.style.display = "none";
            inp.focus();
            inp.dispatchEvent(new Event("input"));
          };
          bar.appendChild(b);
        });
        bar.style.display = bar.children.length ? "block" : "none";
      }).catch(function () {});
    }, 200);
  });
  document.getElementById("send").addEventListener("click", function () { bar.style.display = "none"; });
})();
