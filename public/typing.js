(function () {
  var css = document.createElement("style");
  css.textContent =
    "@media (prefers-reduced-motion:no-preference){" +
    ".mrow.anim-lift .msg,.mrow.anim-pop .msg{animation:igin .5s cubic-bezier(.25,.6,.3,1) var(--ad,0ms) backwards}" +
    ".mrow.anim-lift .msg{transform-origin:right bottom}.mrow.anim-pop .msg{transform-origin:left bottom}}" +
    "@keyframes igin{from{opacity:0;transform:scale(.75)}}" +
    ".tdots{flex:none;align-self:flex-start;position:relative;width:38%;height:22px;margin-left:12px}" +
    ".tdots i{position:absolute;top:8px;left:0;width:7px;height:7px;border-radius:7px;background:#bcc2c7;opacity:0}";
  document.head.appendChild(css);

  var el = document.createElement("div"), on = false, raf = 0, seen = {}, hideT = 0;
  el.className = "tdots";
  el.innerHTML = "<i></i><i></i><i></i>";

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

  window.MyDots = {
    set: function (box, show) {
      if (!show) {
        if (on && !hideT) hideT = setTimeout(function () { hideT = 0; on = false; el.remove(); }, 600);
        return;
      }
      clearTimeout(hideT); hideT = 0;
      if (on && el.parentNode === box) return;
      on = true;
      var near = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
      box.appendChild(el);
      if (near) box.scrollTop = box.scrollHeight;
      if (!raf) raf = requestAnimationFrame(frame);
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
    }
  };
})();
