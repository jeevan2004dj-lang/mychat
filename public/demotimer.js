/* Help previews: time bar. Left = time passed, right = total time.
   Load this AFTER all the demos files. */
(function () {
  var TOTAL = {"Search chats":8,"New chat by number":8,"Mute chat":10,"Delete chat":10,"Pin chat":10,"Archive chat":10,"Copy message":14,"Star message":14,"Delete message":15,"Pin message":18,"Forward":19,"Edit message":21,"Reply":22,"Photos, videos and files":11,"Emojis":11,"Search in chat":14,"Clear chat":16,"Secret code":13,"Select messages":37,"Disappearing messages":16,"Voice message":26,"Location":26,"Chat panel":13,"Watch video":16,"Poll":26,"Remind me":33,"New group":11,"Export chat":15,"Block":16,"Report":16,"Import chat":16,"Schedule message":37,"View once":42,"Invite link and QR":15,"Group members and admins":16,"Group permissions":15,"Secret alert":32,"Hide and lock":39,"Status":7,"Status privacy and views":8,"Message info":15,"Call history":8,"Broadcast lists":12,"Voice and video calls":11,"Chat analytics":46,"Leave or delete group":17,"Dummy pages":15,"Reactions":26,"Alerts":18,"Entertainment":11,"Jobs":13,"Privacy":22,"Share into MyChat":9,"Invite friends":19,"Contacts":21,"App update":18,"Tasks":32,"PIN or password lock":58,"My profile":44,"Panic button":60,"Busy mode":53,"Customize look":63,"App icon":74,"Safe Trip":123}; /* seconds at normal speed */

  function txt(s) { s = Math.round(s); return Math.floor(s / 60) + ":" + ("0" + (s % 60)).slice(-2); }
  function saved(n) { try { return +localStorage.getItem("mychat_help_time_" + n) || 0; } catch (e) { return 0; } }
  function save(n, v) { try { localStorage.setItem("mychat_help_time_" + n, v); } catch (e) {} }

  function add(box, name) {
    var range = box.querySelector('input[type="range"]');
    var ctl = box.querySelector(".st-ctl, .dm-ctl, .pd-ctl, .b1");
    if (!range || !ctl) return;
    if (ctl.classList.contains("b1")) ctl = ctl.parentNode;
    var bar = document.createElement("div");
    bar.className = "mc-time";
    bar.style.cssText = "display:flex;align-items:center;gap:8px;width:280px;max-width:calc(100% - 32px);margin:10px auto;font:600 13px sans-serif;color:#146317";
    bar.innerHTML = '<span>0:00</span><div style="flex:1;height:6px;border-radius:3px;background:#e8f2e8;overflow:hidden"><i style="display:block;height:100%;width:0;background:#2e9e26"></i></div><span></span>';
    ctl.parentNode.insertBefore(bar, ctl);
    var left = bar.firstChild, fill = bar.querySelector("i"), right = bar.lastChild;
    var total = saved(name) || TOTAL[name] || 60, t = 0, done = false, last = Date.now();

    function restart() { t = 0; done = false; last = Date.now(); }
    box.addEventListener("click", function (e) {
      var b = e.target.closest ? e.target.closest("button") : null;
      if (b && (b.classList.contains("b2") || b.id === "dmReplay")) restart();
    });

    var timer = setInterval(function () {
      if (!bar.isConnected) return clearInterval(timer);
      var now = Date.now(), dt = Math.min((now - last) / 1000, 0.5); last = now;
      var speed = +range.value || 1;
      var cap = box.querySelector(".st-cap, .cap, .dm-cap"), c = cap ? cap.textContent : "";
      var btn = box.querySelector(".b1, #dmPause"), paused = btn && /Play|Resume/.test(btn.textContent);
      var end = c.indexOf("Done") === 0 || box.textContent.indexOf("Hope you understand how to use " + name + ". Tap Replay") >= 0;
      if (c === "Loading...") { if (done || t > 0) restart(); }
      else if (end) { if (!done) { done = true; if (t > 3) { total = Math.round(t); save(name, total); } t = total; } }
      else if (!done && !paused) t += dt * speed;
      var shown = done ? total : Math.min(t, total - 1);
      left.textContent = txt(shown / speed);
      right.textContent = txt(total / speed);
      fill.style.width = (done ? 100 : Math.min(99, shown / total * 100)) + "%";
    }, 200);
  }

  var old = window.MCdemo;
  if (old) window.MCdemo = function (box, name) { var r = old.apply(this, arguments); add(box, name); return r; };
  var pd = window.MCpanicDemo;
  if (pd) window.MCpanicDemo = function (box) { var r = pd.apply(this, arguments); add(box, "Panic button"); return r; };
})();
