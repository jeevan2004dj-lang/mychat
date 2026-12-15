(function () {
  var SEL = ".row, .chatrow, .crow, .chat-row, .item, .fwdrow, .gi-row, .pf-row, .gal-row, .iconbtn, [data-ripple]";
  var SKIP = ".mrow, .msg, input, textarea, select";
  var MINHOLD = 280;
  var st = document.createElement("style");
  st.textContent =
    ".mc-clip{position:absolute;inset:0;overflow:hidden;border-radius:inherit;pointer-events:none;z-index:4}" +
    ".mc-fill{position:absolute;inset:0;background:rgba(128,128,128,.16);opacity:0;transition:opacity 90ms linear}" +
    ".mc-fill.on{opacity:1}" +
    ".mc-fill.out{opacity:0;transition:opacity 300ms ease-out}" +
    ".mc-rp{position:absolute;border-radius:50%;background:rgba(128,128,128,.22);transform:scale(0);transition:transform 450ms cubic-bezier(.2,.6,.2,1),opacity 300ms ease-out}" +
    ".mc-rp.go{transform:scale(1)}" +
    ".mc-rp.out{opacity:0}";
  document.head.appendChild(st);

  document.addEventListener("pointerdown", function (e) {
    if (e.button > 0) return;
    var t = e.target.closest ? e.target.closest(SEL) : null;
    if (!t || t.closest(SKIP)) return;
    if (getComputedStyle(t).position === "static") t.style.position = "relative";
    var b = t.getBoundingClientRect();
    var d = Math.max(b.width, b.height) * 2.2;
    var clip = document.createElement("span");
    clip.className = "mc-clip";
    var fill = document.createElement("span");
    fill.className = "mc-fill";
    var rp = document.createElement("span");
    rp.className = "mc-rp";
    rp.style.cssText = "width:" + d + "px;height:" + d + "px;left:" + (e.clientX - b.left - d / 2) + "px;top:" + (e.clientY - b.top - d / 2) + "px";
    clip.appendChild(fill);
    clip.appendChild(rp);
    var born = Date.now(), shown = false, done = false;
    function show() {
      if (shown) return;
      shown = true;
      t.appendChild(clip);
      requestAnimationFrame(function () {
        requestAnimationFrame(function () { fill.classList.add("on"); rp.classList.add("go"); });
      });
    }
    function fadeOut() {
      fill.classList.remove("on");
      fill.classList.add("out");
      rp.classList.add("out");
      setTimeout(function () { clip.remove(); }, 330);
    }
    var tm = setTimeout(show, 70);
    function end(cancel) {
      if (done) return;
      done = true;
      clearTimeout(tm);
      if (cancel && !shown) return;
      show();
      setTimeout(fadeOut, cancel ? 0 : Math.max(0, MINHOLD - (Date.now() - born)));
    }
    t.addEventListener("pointerup", function () { end(false); }, { once: true });
    t.addEventListener("pointercancel", function () { end(true); }, { once: true });
    t.addEventListener("pointerleave", function () { end(true); }, { once: true });
    setTimeout(function () { end(false); }, 4000);
  }, true);
})();
