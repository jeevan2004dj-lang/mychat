/* One delete popup for home, chat and group (same look as the logout popup) */
function MyChatDelPop(title, sub, actions) {
  var old = document.getElementById("dpPop");
  if (old) old.remove();
  var ov = document.createElement("div");
  ov.id = "dpPop";
  ov.className = "overlay";
  ov.style.cssText = "position:fixed;inset:0;background:rgba(40,40,60,.35);z-index:400;display:flex;align-items:center;justify-content:center;padding:16px";
  var box = document.createElement("div");
  box.style.cssText = "width:100%;max-width:280px;box-sizing:border-box;background:#fff;color:#222;border-radius:20px;padding:22px 18px 16px;text-align:center";
  box.innerHTML = '<div style="width:52px;height:52px;margin:0 auto 12px;border-radius:50%;background:#EEEDFE;color:#534AB7;display:flex;align-items:center;justify-content:center"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6"/></svg></div>' +
    '<div style="font-size:18px;font-weight:600"></div><div style="font-size:13px;color:#777;margin:6px 0 18px"></div><div></div>';
  box.children[1].textContent = title;
  box.children[2].textContent = sub;
  var row = box.children[3], stack = actions.length > 1;
  row.style.cssText = "display:flex;gap:10px;flex-direction:" + (stack ? "column" : "row");
  function add(label, bg, color, fn) {
    var b = document.createElement("button");
    b.type = "button";
    b.textContent = label;
    b.style.cssText = (stack ? "" : "flex:1;") + "padding:11px;border:0;border-radius:22px;font-size:14px;font-weight:600;font-family:inherit;cursor:pointer;background:" + bg + ";color:" + color;
    b.onclick = function () { ov.remove(); if (fn) fn(); };
    row.appendChild(b);
  }
  if (!stack) add("Cancel", "#f2f2f6", "#222");
  actions.forEach(function (a) { add(a[0], "#FCEBEB", "#A32D2D", a[1]); });
  if (stack) add("Cancel", "#f2f2f6", "#222");
  ov.appendChild(box);
  ov.onclick = function (e) { if (e.target === ov) ov.remove(); };
  (document.getElementById("app") || document.body).appendChild(ov);
}

/* Share popup, same look as the delete popup */
function MyChatSharePop(title, sub, actions) {
  var old = document.getElementById("dpPop");
  if (old) old.remove();
  var ov = document.createElement("div");
  ov.id = "dpPop";
  ov.className = "overlay";
  ov.style.cssText = "position:fixed;inset:0;background:rgba(40,40,60,.35);z-index:400;display:flex;align-items:center;justify-content:center;padding:16px";
  var box = document.createElement("div");
  box.style.cssText = "width:100%;max-width:280px;box-sizing:border-box;background:#fff;color:#222;border-radius:20px;padding:22px 18px 16px;text-align:center";
  box.innerHTML = '<div style="width:52px;height:52px;margin:0 auto 12px;border-radius:50%;background:#EEEDFE;color:#534AB7;display:flex;align-items:center;justify-content:center"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4"/></svg></div>' +
    '<div style="font-size:18px;font-weight:600"></div><div style="font-size:13px;color:#777;margin:6px 0 18px"></div><div style="display:flex;flex-direction:column;gap:10px"></div>';
  box.children[1].textContent = title;
  box.children[2].textContent = sub;
  function add(label, bg, color, fn) {
    var b = document.createElement("button");
    b.type = "button";
    b.textContent = label;
    b.style.cssText = "padding:11px;border:0;border-radius:22px;font-size:14px;font-weight:600;font-family:inherit;cursor:pointer;background:" + bg + ";color:" + color;
    b.onclick = function () { ov.remove(); if (fn) fn(); };
    box.children[3].appendChild(b);
  }
  actions.forEach(function (a) { add(a[0], "#EEEDFE", "#534AB7", a[1]); });
  add("Cancel", "#f2f2f6", "#222");
  ov.appendChild(box);
  ov.onclick = function (e) { if (e.target === ov) ov.remove(); };
  (document.getElementById("app") || document.body).appendChild(ov);
}
