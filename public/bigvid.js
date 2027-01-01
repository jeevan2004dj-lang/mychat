// bigvid.js - big videos play inside the chat
(function () {
  var cards = {}, tm;
  function el(t, css, txt) {
    var e = document.createElement(t);
    if (css) e.style.cssText = css;
    if (txt) e.textContent = txt;
    return e;
  }
  function toast(text) {
    var old = document.getElementById("bv-toast");
    if (old) old.remove();
    var t = el("div", "position:fixed;left:16px;right:16px;bottom:80px;z-index:99999;background:#222;color:#fff;border-radius:22px;padding:12px 16px;font-size:13px;text-align:center", text);
    t.id = "bv-toast";
    document.body.appendChild(t);
    clearTimeout(tm);
    tm = setTimeout(function () { t.remove(); }, 3000);
  }
  async function api(id, path, method) {
    var r = await fetch("/api/bigfile/" + id + path, { method: method || "GET", headers: { Authorization: "Bearer " + localStorage.getItem("mychat_token") } });
    var d = await r.json();
    if (!r.ok) { var e = new Error(d.error || "Server error"); e.status = r.status; throw e; }
    return d;
  }
  function fail(e, row) {
    if (e.status !== 410) return toast("Could not load. Check internet and try again.");
    if (row.classList.contains("out")) return toast("Video removed. Send it again.");
    var m = (window.byId || {})[row.getAttribute("data-id")];
    var who = (m && m.sender_name) || window.otherName || "the sender";
    toast("Video removed. Ask " + who + " to send it again.");
  }
  function makeCard(id) {
    var card = el("div", "width:240px;max-width:100%;white-space:normal");
    var box = el("div", "position:relative;height:150px;border-radius:10px;overflow:hidden;background:#000");
    var play = el("button", "position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:52px;height:52px;border:0;border-radius:50%;background:rgba(255,255,255,.92);color:#222;font-size:18px;cursor:pointer", "\u25B6");
    var red = el("div", "color:#c62f2f;font-size:11px;margin:4px 0", "Auto-removes soon. Download to keep.");
    var down = el("button", "border:0;background:none;color:#1a7f4b;font-weight:600;font-size:13px;padding:0;cursor:pointer", "Download");
    play.type = down.type = "button";
    function rowOf() { return card.closest(".mrow"); }
    function selecting() { return !!document.querySelector(".mrow.sel"); }
    play.onclick = async function (ev) {
      if (selecting()) return;
      ev.stopPropagation();
      play.disabled = true;
      try {
        var d = await api(id, "/link");
        var v = el("video", "width:100%;height:100%;object-fit:contain");
        v.controls = true;
        v.setAttribute("playsinline", "");
        v.onplaying = function () {
          v.onplaying = null;
          if (!rowOf().classList.contains("out")) api(id, "/downloaded", "POST").catch(function () {});
        };
        v.onerror = function () { toast("This phone cannot play it. Please download."); };
        v.src = d.url;
        box.innerHTML = "";
        box.appendChild(v);
        v.play().catch(function () {});
      } catch (e) { play.disabled = false; fail(e, rowOf()); }
    };
    down.onclick = async function (ev) {
      if (selecting()) return;
      ev.stopPropagation();
      try {
        var d = await api(id, "/link");
        location.href = d.url;
        if (!rowOf().classList.contains("out")) await api(id, "/downloaded", "POST");
      } catch (e) { fail(e, rowOf()); }
    };
    box.appendChild(play);
    card.appendChild(box);
    card.appendChild(red);
    card.appendChild(down);
    return card;
  }
  function swap() {
    document.querySelectorAll('.mrow a[href*="/bigfile.html?id="]').forEach(function (a) {
      var row = a.closest(".mrow"), id = (a.href.match(/id=(\d+)/) || [])[1];
      var n = a.previousSibling;
      if (!id || !n || n.nodeType !== 3) return;
      var hit = n.textContent.match(/^([\s\S]*?)(?:\uD83D\uDCE6 )?[^\n]*\.(?:mp4|mov|webm|m4v) \([\d.]+ [KMG]B\)\s*$/i);
      if (!hit) return;
      var icon = n.previousSibling;
      if (icon && icon.nodeType === 1 && (icon.getAttribute("alt") || icon.textContent) === "\uD83D\uDCE6") icon.remove();
      n.textContent = hit[1];
      var key = row.getAttribute("data-id") + ":" + id;
      a.replaceWith(cards[key] || (cards[key] = makeCard(id)));
    });
  }
  new MutationObserver(swap).observe(document.body, { childList: true, subtree: true });
  swap();
})();
