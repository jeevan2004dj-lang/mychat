(function () {
  var SEL = ".chatrow, .crow, .chat-row, .row, .item, .fwdrow, .gi-row, .pf-row, .gal-row, .iconbtn, [data-ripple]";
  var SKIP = ".mrow, .msg, input, textarea";
  var HOLD = 450;
  var st = document.createElement("style");
  st.textContent =
    ".mc-rp{position:absolute;border-radius:50%;pointer-events:none;background:rgba(128,128,128,.30);transform:scale(0);opacity:1;z-index:5;transition:transform 800ms cubic-bezier(.2,.7,.3,1),opacity 500ms ease}" +
    ".mc-rp.go{transform:scale(1)}" +
    ".mc-rp.out{opacity:0}";
  document.head.appendChild(st);

  document.addEventListener("pointerdown", function (e) {
    if (e.button > 0) return;
    var t = e.target.closest ? e.target.closest(SEL) : null;
    if (!t || t.closest(SKIP)) return;
    var cs = getComputedStyle(t);
    if (cs.position === "static") t.style.position = "relative";
    if (cs.overflow === "visible") t.style.overflow = "hidden";
    var b = t.getBoundingClientRect();
    var d = Math.max(b.width, b.height) * 2.2;
    var s = document.createElement("span");
    s.className = "mc-rp";
    s.style.width = d + "px";
    s.style.height = d + "px";
    s.style.left = (e.clientX - b.left - d / 2) + "px";
    s.style.top = (e.clientY - b.top - d / 2) + "px";
    t.appendChild(s);
    var born = Date.now(), done = false;
    requestAnimationFrame(function () { requestAnimationFrame(function () { s.classList.add("go"); }); });
    function end() {
      if (done) return;
      done = true;
      var wait = Math.max(0, HOLD - (Date.now() - born));
      setTimeout(function () {
        s.classList.add("out");
        setTimeout(function () { s.remove(); }, 550);
      }, wait);
    }
    ["pointerup", "pointercancel", "pointerleave"].forEach(function (n) {
      t.addEventListener(n, end, { once: true });
    });
    setTimeout(end, 3000);
  }, true);
})();
