window.MyChatReport = function (title, data, toast, onBlocked) {
  function post(url, body) {
    return fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + localStorage.getItem("mychat_token") },
      body: JSON.stringify(body)
    }).then(function (r) { return r.json().then(function (d) { return { ok: r.ok, data: d }; }); });
  }
  var ov = document.createElement("div");
  ov.style.cssText = "position:fixed;inset:0;z-index:300;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;padding:16px";
  ov.innerHTML = '<div style="background:#fff;color:#222;border-radius:20px;padding:22px 18px 16px;width:100%;max-width:280px;text-align:center">' +
    '<div style="width:52px;height:52px;margin:0 auto 12px;border-radius:50%;background:#EEEDFE;color:#534AB7;font-size:24px;line-height:52px">!</div>' +
    '<h3 style="margin:0 0 14px;font-size:18px"></h3><div class="rs" style="display:flex;flex-wrap:wrap;gap:8px;justify-content:center"></div>' +
    '<label style="display:block;margin-top:14px;font-size:14px"><input type="checkbox"> Also block this user</label>' +
    '<div class="bt" style="display:flex;gap:10px;margin-top:18px"></div></div>';
  ov.querySelector("h3").textContent = title;
  var chk = ov.querySelector("input"), reason = "";
  if (data.groupId && !data.messageId) chk.parentNode.style.display = "none";

  function btn(box, text, css, fn) {
    var b = document.createElement("button");
    b.type = "button";
    b.textContent = text;
    b.style.cssText = "border:0;border-radius:22px;padding:10px 14px;font-weight:600;font-family:inherit;cursor:pointer;background:#f2f2f6;color:#222;" + css;
    b.onclick = fn;
    ov.querySelector(box).appendChild(b);
    return b;
  }
  var picks = ["Spam", "Abuse", "Scam", "Other"].map(function (name) {
    return btn(".rs", name, "", function () {
      reason = name;
      picks.forEach(function (p) {
        p.style.background = p.textContent === name ? "#EEEDFE" : "#f2f2f6";
      });
    });
  });
  btn(".bt", "Cancel", "flex:1", function () { ov.remove(); });
  var send = btn(".bt", "Report", "flex:1;background:#FCEBEB;color:#A32D2D", async function () {
    if (!reason) { toast("Pick a reason"); return; }
    send.disabled = true;
    try {
      var r = await post("/api/report", Object.assign({ reason: reason }, data));
      if (!r.ok) throw new Error(r.data.error);
      var msg = "Report sent";
      if (chk.checked && r.data.userId) {
        var b = await post("/api/chats/block-user", { userId: r.data.userId, blocked: true });
        if (b.ok) { if (onBlocked) onBlocked(); }
        else msg = "Report sent, but blocking failed";
      }
      ov.remove();
      toast(msg);
    } catch (e) {
      send.disabled = false;
      toast(e.message || "Could not report");
    }
  });
  document.body.appendChild(ov);
};
