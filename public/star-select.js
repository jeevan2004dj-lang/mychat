/* Long press to select starred messages, then remove their star. */
function starSelect(list, unstar) {
  var picked = [];
  var bar = document.createElement("div");
  bar.style.cssText = "display:none;position:sticky;top:0;z-index:5;align-items:center;gap:10px;padding:10px 14px;background:var(--inb,#fff);color:var(--txt,#111);border-bottom:1px solid var(--bd,#ddd)";
  var count = document.createElement("b");
  count.style.flex = "1";
  function button(text, css) {
    var b = document.createElement("button");
    b.type = "button";
    b.textContent = text;
    b.style.cssText = "border:0;border-radius:18px;padding:8px 14px;cursor:pointer;" + css;
    bar.appendChild(b);
    return b;
  }
  bar.appendChild(count);
  var remove = button("\u2606 Remove star", "background:#08820f;color:#fff");
  var cancel = button("Cancel", "background:none;color:inherit");
  list.parentNode.insertBefore(bar, list);

  function paint() {
    bar.style.display = picked.length ? "flex" : "none";
    count.textContent = picked.length + " selected";
  }
  function mark(item, on) {
    var i = picked.indexOf(item);
    if (on && i < 0) picked.push(item);
    if (!on && i >= 0) picked.splice(i, 1);
    item.row.style.background = on ? "rgba(10,157,18,.16)" : "";
    paint();
  }
  cancel.onclick = function () {
    picked.slice().forEach(function (item) { mark(item, false); });
  };
  remove.onclick = async function () {
    remove.disabled = true;
    var items = picked.slice(), failed = false;
    for (var i = 0; i < items.length; i++) {
      if (await unstar(items[i].id)) { mark(items[i], false); items[i].row.remove(); }
      else failed = true;
    }
    remove.disabled = false;
    if (failed) alert("Could not remove some stars. Try again.");
    if (!list.children.length) list.textContent = "No starred messages";
  };

  return {
    add: function (row, id, open) {
      var item = { row: row, id: id }, timer = 0, held = false, x = 0, y = 0;
      row.style.userSelect = "none";
      row.style.webkitUserSelect = "none";
      row.style.webkitTouchCallout = "none";
      function stop() { clearTimeout(timer); }
      function hold() { stop(); held = true; mark(item, true); }
      row.addEventListener("pointerdown", function (e) {
        held = false;
        if (e.button !== 0) return;
        x = e.clientX; y = e.clientY;
        timer = setTimeout(hold, 450);
      });
      row.addEventListener("pointermove", function (e) {
        if (Math.abs(e.clientX - x) > 10 || Math.abs(e.clientY - y) > 10) stop();
      });
      ["pointerup", "pointerleave", "pointercancel"].forEach(function (n) { row.addEventListener(n, stop); });
      row.addEventListener("contextmenu", function (e) { e.preventDefault(); hold(); });
      row.onclick = function () {
        if (held) { held = false; return; }
        if (picked.length) mark(item, picked.indexOf(item) < 0);
        else open();
      };
    }
  };
}
