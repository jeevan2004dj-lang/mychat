/* Pin time popup. Gives {startMs, endMs}, or null on Cancel. */
function pinPopup() {
  return new Promise(function (done) {
    var day = 86400000;
    function local(t) { return new Date(t - new Date(t).getTimezoneOffset() * 60000).toISOString().slice(0, 16); }
    var ov = document.createElement("div");
    ov.style.cssText = "position:fixed;inset:0;z-index:9999;background:rgba(0,0,0,.4);display:flex;align-items:center;justify-content:center;padding:20px";
    var row = '<label style="display:flex;align-items:center;gap:12px;min-height:44px"><input type="radio" name="pt" value="';
    var time = 'style="width:100%;box-sizing:border-box;padding:10px;margin:4px 0 8px;font-size:15px"';
    ov.innerHTML = '<div style="width:100%;max-width:340px;background:var(--inb,#fff);color:var(--txt,#111);border-radius:20px;padding:22px">' +
      '<div style="font-size:19px;font-weight:600;margin-bottom:8px">Pin message</div>' +
      row + '1">24 hours</label>' + row + '7" checked>7 days</label>' + row + '0">Always</label>' + row + 'c">Custom time</label>' +
      '<div class="pc" style="display:none">From<input class="pf" type="datetime-local" ' + time + '>To<input class="pe" type="datetime-local" ' + time + '></div>' +
      '<div class="pm" style="color:#c62828;font-size:13px;min-height:18px"></div>' +
      '<div style="display:flex;justify-content:flex-end;gap:8px">' +
      '<button type="button" class="px" style="border:0;background:none;color:inherit;padding:11px 18px">Cancel</button>' +
      '<button type="button" class="po" style="border:0;border-radius:22px;background:#08820f;color:#fff;padding:11px 24px">Pin</button></div></div>';
    document.body.appendChild(ov);
    function q(s) { return ov.querySelector(s); }
    q(".pf").value = local(Date.now());
    q(".pe").value = local(Date.now() + day);
    ov.onchange = function () { q(".pc").style.display = q("input:checked").value === "c" ? "block" : "none"; };
    function close(v) { ov.remove(); done(v); }
    q(".px").onclick = function () { close(null); };
    q(".po").onclick = function () {
      var v = q("input:checked").value;
      if (v !== "c") return close({ startMs: 0, endMs: Number(v) ? Date.now() + Number(v) * day : 0 });
      var from = new Date(q(".pf").value).getTime(), to = new Date(q(".pe").value).getTime();
      if (!from || !to || to <= from || to <= Date.now()) { q(".pm").textContent = "Choose a correct From and To time"; return; }
      close({ startMs: from, endMs: to });
    };
  });
}
/* Slides the pinned bar down and up, keeping the messages still. */
function pinSlide(bar, box, show) {
  if (bar._want === show) return;
  bar._want = show;
  cancelAnimationFrame(bar._raf);
  var from = bar.offsetHeight;
  if (!show && !from) { bar.style.display = "none"; return; }
  function size(h) {
    var top = box.getBoundingClientRect().top;
    if (h === null) bar.style.height = bar.style.paddingTop = bar.style.paddingBottom = bar.style.overflow = "";
    else {
      bar.style.overflow = "hidden";
      bar.style.boxSizing = "border-box";
      bar.style.height = h + "px";
      bar.style.paddingTop = bar.style.paddingBottom = Math.min(6, h / 2) + "px";
    }
    box.scrollTop += box.getBoundingClientRect().top - top;
  }
  var top = box.getBoundingClientRect().top;
  bar.style.display = "flex";
  bar.style.height = bar.style.paddingTop = bar.style.paddingBottom = "";
  var to = show ? bar.offsetHeight : 0;
  box.scrollTop += box.getBoundingClientRect().top - top;
  size(from);
   var done = 0, last = 0;
  bar._raf = requestAnimationFrame(function step(now) {
    done += last ? Math.min(32, now - last) : 0;
    last = now;
    var p = Math.min(1, done / 500);
    var e = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
    size(Math.round(from + (to - from) * e));
    if (p < 1) { bar._raf = requestAnimationFrame(step); return; }
    if (!show) {
      var t = box.getBoundingClientRect().top;
      bar.style.display = "none";
      box.scrollTop += box.getBoundingClientRect().top - t;
    }
    size(null);
  });
}
