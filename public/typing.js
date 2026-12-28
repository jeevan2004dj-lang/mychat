(function () {
  var css = document.createElement("style");
  css.textContent =
    "@media (prefers-reduced-motion:no-preference){" +
    ".mrow.anim-lift .msg,.mrow.anim-pop .msg{animation:igin .5s cubic-bezier(.25,.6,.3,1) var(--ad,0ms) backwards}" +
    ".mrow.anim-lift .msg{transform-origin:right bottom}.mrow.anim-pop .msg{transform-origin:left bottom}}" +
    "@keyframes igin{from{opacity:0;transform:scale(.75)}}" +
    ".tdots{flex:none;align-self:flex-start;display:flex;align-items:center;gap:3px;height:24px;margin:10px 0 18px clamp(12px,calc(8% - 20px),80px);overflow:hidden}" +
    ".tdots b{font-weight:400;font-size:15px;margin-right:2px;background:linear-gradient(90deg,#9aa29d 35%,var(--txt,#1c2a21) 50%,#9aa29d 65%) 0/300% 100%;-webkit-background-clip:text;background-clip:text;color:transparent;animation:tshine 2s linear infinite}" +
    ".tdots i{width:4px;height:4px;border-radius:50%;background:#8b948f;animation:tdot 1.2s ease-in-out infinite}" +
    ".tdots i:nth-of-type(2){animation-delay:.2s}.tdots i:nth-of-type(3){animation-delay:.4s}" +
    "@keyframes tshine{from{background-position:100% 0}to{background-position:0 0}}" +
    "@keyframes tdot{0%,80%,100%{opacity:.2}40%{opacity:1}}";
  document.head.appendChild(css);

  var el = document.createElement("div"), on = false, raf = 0, seen = {}, hideT = 0;
  el.className = "tdots";
  el.innerHTML = "<b>typing</b><i></i><i></i><i></i>";

  function frame(now) {
    if (!on) { raf = 0; return; }
    var W = el.clientWidth;
    Array.prototype.forEach.call(el.children, function (d, i) {
      var p = ((now - i * 420) % 3190 + 3190) % 3190 / 2200;
      if (p > 1 || !W) { d.style.opacity = 0; return; }
      var x = p + 0.45 * Math.sin(2 * Math.PI * p) / (2 * Math.PI);
      var f = (1 + Math.cos(2 * Math.PI * p)) / 2, w = 7 + 9 * f * f;
      d.style.width = w + "px";
      d.style.transform = "translateX(" + x * (W - w) + "px)";
      d.style.opacity = Math.min(1, p / 0.1, (1 - p) / 0.2);
    });
    raf = requestAnimationFrame(frame);
  }

  var anim = null;
  var OPEN = { height: "24px", marginTop: "10px", marginBottom: "18px", opacity: 1 };
  var SHUT = { height: "0px", marginTop: "0px", marginBottom: "0px", opacity: 0 };
  function slide(from, to, done) {
    if (anim) { anim.cancel(); anim = null; }
    if (!el.animate || matchMedia("(prefers-reduced-motion:reduce)").matches) { if (done) done(); return; }
    anim = el.animate([from, to], { duration: 700, easing: "ease-in-out", fill: done ? "forwards" : "none" });
    if (done) anim.onfinish = done;
  }

  window.MyDots = {
    set: function (box, show) {
      if (!show) {
        if (on && !hideT) hideT = setTimeout(function () {
          hideT = 0; on = false;
          slide(OPEN, SHUT, function () { if (!on) el.remove(); });
        }, 0);
        return;
      }
      clearTimeout(hideT); hideT = 0;
      if (on && el.parentNode === box) return;
      on = true;
      var near = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
         box.appendChild(el);
      slide(SHUT, OPEN);
      var t0 = Date.now();
      (function follow() {
        if (!near || !on) return;
        box.scrollTop = box.scrollHeight;
        if (Date.now() - t0 < 750) requestAnimationFrame(follow);
      })();
    },
    mark: function (key) { if (!seen[key]) seen[key] = Date.now(); },
    apply: function (row, key, mine) {
      var age = Date.now() - seen[key];
      if (!(age < 700)) return;
      var c = mine ? "anim-lift" : "anim-pop";
      row.classList.add(c);
      row.style.setProperty("--ad", "-" + age + "ms");
      setTimeout(function () { row.classList.remove(c); }, 700);
    },
    draw: function (box, frag) {
      if (hideT) { clearTimeout(hideT); hideT = 0; on = false; }
      box.replaceChildren(frag);
          if (on) box.appendChild(el);
      box.querySelectorAll(".anim-lift,.anim-pop").forEach(function (r) {
        var now = Date.now();
        if (!r._t) r._t = now + (parseFloat(r.style.getPropertyValue("--ad")) || 0);
        r.style.setProperty("--ad", (r._t - now) + "ms");
      });
    }
  };
})();
