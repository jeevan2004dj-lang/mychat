/* Help Center: Panic button preview (dummy data only) */
function MCpanicDemo(box, back) {
  var run = 0, paused = false, speed = 1, root;
  var CSS = ".pd{background:#fff;color:#1c2a21;padding-bottom:24px;font-size:12px}" +
    ".pd-top{position:sticky;top:0;z-index:20;background:#fff;display:flex;gap:12px;align-items:center;padding:14px 16px;border-bottom:1px solid #e6e9e6;font-size:18px;font-weight:600}" +
    ".pd-top button{border:0;background:none;color:#1f9d55;display:flex}" +
    ".pd-ph{position:relative;width:280px;max-width:calc(100% - 32px);height:510px;margin:16px auto 0;border:1px solid #d5dbd5;border-radius:24px;overflow:hidden;background:#f7faf7}" +
    ".pd-hb{background:#e3f7e0;height:56px;padding:0 12px;font-weight:700;font-size:17px;display:flex;align-items:center;gap:10px;border-bottom:3px solid #c6efc2}" +
    ".pd-av{width:32px;height:32px;border-radius:50%;background:#e4f6e1;color:#146317;display:flex;align-items:center;justify-content:center;flex:none;font-weight:600}" +
    ".pd-rw{display:flex;gap:10px;align-items:center;padding:8px 12px;background:#fff;border-bottom:1px solid #eef2ee}" +
    ".pd-sm{display:block;font-size:11px;color:#6b7b71;font-weight:400}" +
    ".pd-cd{margin:6px 10px;border:1px solid #e2e8e2;border-radius:12px;background:#fff;overflow:hidden}" +
    ".pd-sh{display:flex;gap:8px;align-items:center;margin:8px 12px 4px;font-weight:600;font-size:13px}" +
    ".pd-sh b{width:20px;height:20px;border-radius:50%;background:#2e9e26;color:#fff;display:flex;align-items:center;justify-content:center;font-size:11px}" +
    ".pd-lb{margin:6px 14px 0;color:#4d6b4f}" +
    ".pd-sel{margin:4px 10px;padding:9px 12px;border:1px solid #e2e8e2;border-radius:10px;background:#fff}" +
    ".pd-sw{margin-left:auto;width:36px;height:20px;border-radius:10px;background:#cfd4cf;position:relative;flex:none}" +
    ".pd-sw:after{content:'';position:absolute;top:2px;left:2px;width:16px;height:16px;border-radius:50%;background:#fff}" +
    ".pd-sw.pd-on{background:#2e9e26}.pd-sw.pd-on:after{left:18px}" +
    ".pd .pd-hit{background:#ffe6cc!important;transition:background .2s}" +
    ".pd-cur{position:absolute;left:140px;top:420px;font-size:30px;line-height:1;z-index:6;pointer-events:none}" +
    ".pd-ov{position:absolute;inset:0;background:rgba(20,30,22,.72);display:none;align-items:center;padding:16px;z-index:8}" +
    ".pd-ov>div{background:#fff;border-radius:16px;padding:16px;line-height:1.6;font-size:14px;width:100%}" +
    ".pd-br{height:4px;background:#e4f6e1;border-radius:2px;margin-top:12px}.pd-br i{display:block;height:4px;width:0;background:#2e9e26;border-radius:2px}" +
    ".pd-fab{position:absolute;right:14px;bottom:66px;width:46px;height:46px;border-radius:50%;background:#dff3e4;border:1px solid #4caf7a;color:#146317;display:flex;align-items:center;justify-content:center}" +
    ".pd-nav{position:absolute;bottom:0;left:0;right:0;display:flex;justify-content:space-around;padding:7px 0;background:#fff;border-top:1px solid #e2e6e3;font-size:10px;text-align:center;color:#111}" +
    ".pd-nav svg{display:block;margin:0 auto 2px}" +
    ".pd-menu{position:absolute;right:8px;top:48px;width:150px;background:#fff;border:1px solid #e2e8e2;border-radius:10px;overflow:hidden;box-shadow:0 4px 14px rgba(0,0,0,.18);z-index:2}" +
    ".pd-snd{width:40px;height:40px;border-radius:50%;background:#4caf7a;color:#fff;display:flex;align-items:center;justify-content:center;flex:none}" +
    ".pd-bb{margin:10px 12px 0;padding:8px 12px;border-radius:12px;background:#fff;width:max-content}" +
    ".pd-cap{min-height:40px;text-align:center;margin:10px 16px;line-height:1.5;font-size:13px;font-weight:600}" +
    ".pd-ctl{display:flex;gap:8px;justify-content:center}" +
    ".pd-ctl button{background:#eaf6ec;color:#146317;border:0;border-radius:20px;padding:10px 20px;font-weight:600}" +
    ".pd-spd{display:flex;gap:10px;align-items:center;max-width:300px;margin:14px auto 0;padding:0 16px}.pd-spd input{flex:1;accent-color:#2e9e26}";

  box.innerHTML = "<style>" + CSS + "</style>" +
    '<div class="pd"><div class="pd-top"><button type="button" id="pdBack" aria-label="Back"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 12H5M12 19l-7-7 7-7"/></svg></button>Panic button preview</div>' +
    '<div class="pd-ph"><div id="pdS"></div><div class="pd-cur" id="pdCur">👆</div><div class="pd-ov" id="pdOv"><div><div id="pdOt"></div><div class="pd-br"><i id="pdBar"></i></div></div></div></div>' +
    '<div class="pd-cap" id="pdCap" aria-live="polite"></div>' +
    '<div class="pd-ctl"><button type="button" id="pdPause">Pause</button><button type="button" id="pdReplay">Replay</button></div>' +
    '<div class="pd-spd"><label for="pdSpeed">Speed</label><input type="range" id="pdSpeed" min="0.5" max="2" step="0.25" value="1"><span id="pdVal">1x</span></div></div>';
  root = box.querySelector(".pd");
  box.scrollTop = 0;
  window.scrollTo(0, 0);

  function $(i) { return box.querySelector("#" + i); }
  function svg(p, s) { return '<svg width="' + (s || 22) + '" height="' + (s || 22) + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + p + '</svg>'; }
  var SEARCH = '<circle cx="11" cy="11" r="8"/><path d="M21 21l-4.3-4.3"/>';
  var SEND = '<path d="M22 2L11 13M22 2l-7 20-4-9-9-4z"/>';
  function row(icon, name, sub, id, extra) {
    return '<div class="pd-rw"' + (id ? ' id="' + id + '"' : "") + '><span class="pd-av">' + icon + '</span><span>' + name + '<span class="pd-sm">' + sub + '</span></span>' + (extra || "") + '</div>';
  }
  function hb(t) { return '<div class="pd-hb">← ' + t + '</div>'; }
  function sh(n, t) { return '<div class="pd-sh"><b>' + n + '</b>' + t + '</div>'; }

  var nav = '<div class="pd-nav"><span style="color:#0a9d12">' + svg('<path d="M21 11.5a8.4 8.4 0 0 1-12.4 7.4L3 21l2.1-5.6A8.4 8.4 0 1 1 21 11.5z"/>') + 'Chats</span>' +
    '<span>' + svg('<circle cx="12" cy="12" r="9" stroke-dasharray="11 3"/><circle cx="12" cy="12" r="3"/>') + 'Status</span>' +
    '<span>' + svg('<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M10 9l5 3-5 3z"/>') + 'Entertainment</span>' +
    '<span>' + svg('<rect x="3" y="3" width="18" height="18" rx="4"/><path d="M8 12l3 3 5-6"/>') + 'Tasks</span>' +
    '<span>' + svg('<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M3 13h18"/>') + 'Jobs</span></div>';
  var home = '<div class="pd-hb"><span class="pd-av" style="background:#fff;border:2px solid #0a9d12">J</span>MyChat<span style="margin-left:auto">📞</span><span id="pdDots" style="padding:0 8px;border-radius:8px">⋮</span></div>' +
    row("J", "Jeevan", "See you at 5") + row("D", "Dj", "Photo") + row("D", "Derangula Jeevan", "Okay, done") + row("J", "Jeevan D", "Call me later") +
    '<div class="pd-fab" id="pdFab">' + svg(SEARCH) + '</div>' + nav;
  var menu = home + '<div class="pd-menu"><div class="pd-rw">Broadcast lists</div><div class="pd-rw" id="pdSet">Settings</div><div class="pd-rw" style="background:#eaf6ec;color:#146317">Help</div><div class="pd-rw" style="background:#fdecee;color:#e02424">Logout</div></div>';
  var sett = hb("Settings") + '<div class="pd-lb">Privacy &amp; Security</div><div class="pd-cd">' + row("👁", "Privacy", "Choose what others can see") + row("🔒", "App lock", "Keep your chats private") + row("🔑", "Secret code", "Hidden chats code") + row("⚠️", "Panic button", "Quick exit with a drag", "pdPan") + '</div>';
  function toggle(on) { return hb("Panic button") + '<div class="pd-cd">' + row("⚠️", "Panic button", on ? "On" : "Off", "pdRow", '<span class="pd-sw' + (on ? " pd-on" : "") + '"></span>') + '</div>'; }
  function drags(open) {
    var h = hb("Panic button") + sh(1, "Choose what each drag does") +
      '<div class="pd-lb">When I drag up</div><div class="pd-sel" id="pdUp">Open the URL or app ▾</div>' +
      '<div class="pd-lb">When I drag left</div><div class="pd-sel" id="pdLeft">Lock the app ▾</div>';
    if (open) h += '<div class="pd-cd">' + ["Open the URL or app", "Lock the app", "Open the URL or app and lock the app", "Lock the app and close the app", "Log out on this phone"].map(function (t) { return '<div class="pd-rw">' + t + '</div>'; }).join("") + '</div>';
    return h;
  }
  function urls(n) {
    var a = ["google.com", "YouTube app", "wikipedia.org"];
    return hb("Panic button") + sh(2, "Add your websites or apps") + '<div class="pd-lb">Up to 5</div>' +
      a.map(function (t, i) { return '<div class="pd-sel" id="pdU' + i + '">' + (i + 1) + ". " + (n > i ? t : "Empty") + '</div>'; }).join("");
  }
  function mode(m) {
    function dot(on) { return on ? "◉" : "○"; }
    return hb("Panic button") + sh(3, "Choose which one opens") + '<div class="pd-cd">' +
      row(dot(m === "s"), "Static", "The same one every time", "pdSt") + row(dot(m === "d"), "Dynamic", "A different one each time", "pdDy") + '</div>';
  }
  function tryIt() {
    var c = '<div class="pd-sel" style="height:96px;line-height:1.6">';
    return hb("Panic button") + sh(4, "Try it") + '<div class="pd-lb">Home page</div>' + c + 'Jeevan<br>Dj<br>Jeevan D</div>' +
      '<div class="pd-lb">Chat page</div>' + c + '<div id="pdRes">Are you free?<br>Yes, tell me</div></div>' +
      '<div class="pd-sel" id="pdPlay" style="text-align:center">▶ Play drag up</div><div class="pd-sel" style="text-align:center">▶ Play drag left</div>';
  }
  var chat = hb('<span class="pd-av">D</span>D Jeevan') + '<div class="pd-bb">Are you free?</div><div class="pd-bb" style="margin-left:auto;background:#dcfbcb">Yes, tell me</div>' +
    '<div style="position:absolute;bottom:10px;left:10px;right:12px;display:flex;gap:8px;align-items:center"><span style="flex:1;background:#fff;border-radius:20px;padding:11px 12px;color:#6b7b71">Type a message</span><span class="pd-snd" id="pdSnd">' + svg(SEND, 18) + '</span></div>';
  function full(icon, text) { return '<div style="height:508px;background:#fff;padding-top:180px;text-align:center;font-size:44px">' + icon + '<div style="font-size:15px">' + text + '</div></div>'; }

  function show(html, cap) { $("pdS").innerHTML = html; $("pdCap").textContent = cap; }
  function wait(ms, id, tick) {
    return new Promise(function (ok, no) {
      var t = 0, last = Date.now();
      (function f() {
        if (id !== run || !root.isConnected) return no();
        var now = Date.now();
        if (!paused) t += (now - last) * speed;
        last = now;
        if (tick) tick(Math.min(t / ms, 1));
        if (t >= ms) ok(); else setTimeout(f, 60);
      })();
    });
  }
  function move(x, y) {
    var c = $("pdCur");
    c.style.transition = "left " + (0.7 / speed) + "s, top " + (0.7 / speed) + "s, transform .2s";
    c.style.left = x + "px";
    c.style.top = y + "px";
  }
  async function tap(target, id) {
    var p = box.querySelector(".pd-ph").getBoundingClientRect(), el = $(target), r = el.getBoundingClientRect();
    move(r.left - p.left + Math.min(r.width / 2, 110) - 12, r.top - p.top + r.height / 2 - 4);
    await wait(900, id);
    el.classList.add("pd-hit");
    $("pdCur").style.transform = "scale(.75)";
    await wait(600, id);
    $("pdCur").style.transform = "";
  }
  async function drag(target, dx, dy, id) {
    await tap(target, id);
    var el = $(target), c = $("pdCur");
    el.style.transition = "transform " + (0.7 / speed) + "s";
    el.style.transform = "translate(" + dx + "px," + dy + "px)";
    move(parseFloat(c.style.left) + dx, parseFloat(c.style.top) + dy);
    await wait(1200, id);
  }
  async function explain(html, ms, id) {
    $("pdOt").innerHTML = html;
    $("pdCur").style.display = "none";
    $("pdOv").style.display = "flex";
    await wait(ms, id, function (k) { $("pdBar").style.width = (k * 100) + "%"; });
    $("pdOv").style.display = "none";
    $("pdCur").style.display = "";
  }

  async function play() {
    var id = ++run;
    paused = false;
    $("pdPause").textContent = "Pause";
    $("pdOv").style.display = "none";
    $("pdCur").style.display = "";
    try {
      show(home, "Start: tap the 3 dots"); await wait(1000, id); await tap("pdDots", id);
      show(menu, "Tap Settings"); await tap("pdSet", id);
      show(sett, "Tap Panic button"); await tap("pdPan", id);
      show(toggle(false), "Turn it on"); await tap("pdRow", id);
      show(toggle(true), "It is on now"); await wait(1200, id);
      show(drags(false), "Step 1: choose what each drag does"); await tap("pdUp", id);
      show(drags(true), "There are 5 actions to pick from"); await wait(2500, id);
      show(drags(false), "Up opens, left locks"); await tap("pdLeft", id);
      await explain("<b>Step 1</b><br>Drag up and drag left can do different things.<br>Here <b>up</b> opens a website or app, and <b>left</b> locks MyChat.<br>Locking needs App lock set up first.", 7000, id);
      show(urls(0), "Step 2: add what should open");
      for (var i = 0; i < 3; i++) {
        await tap("pdU" + i, id);
        show(urls(i + 1), "Step 2: add what should open");
        await wait(500, id);
      }
      await explain("<b>Step 2</b><br>Add up to 5 websites, apps or app links.<br>They are used when a drag opens something.", 6000, id);
      show(mode(""), "Step 3: Static or Dynamic"); await wait(900, id);
      await explain("<b>Static</b><br>The same one opens every time. You choose which one.<br><br><b>Dynamic</b><br>A different one each time: 1, 2, 3, then 1 again.", 9000, id);
      await tap("pdDy", id);
      show(mode("d"), "Dynamic is selected"); await wait(1500, id);
      show(tryIt(), "Step 4: try it first (optional)"); await tap("pdPlay", id);
      $("pdRes").textContent = "🌐 Opens google.com";
      await explain("<b>Step 4</b><br>This only shows what will happen. Nothing really opens or locks.", 5000, id);
      show(chat, "Real use: in a chat, drag Send up"); await drag("pdSnd", 0, -60, id);
      show(full("🌐", "google.com opened"), "Your chat is off the screen"); await wait(2500, id);
      show(chat, "Next time, drag up again"); await drag("pdSnd", 0, -60, id);
      show(full("▶️", "YouTube opened"), "Dynamic: now the second one opens"); await wait(2500, id);
      show(home, "On the home page, drag Search left"); await drag("pdFab", -70, 0, id);
            show(full("🔒", "MyChat is locked"), "A normal tap still works as usual");
          $("pdCur").style.display = "none";
      await wait(2500, id);
      show(full("👍", "Hope you understand how to use the Panic button.<br>Tap Replay to watch again."), "");
      $("pdCur").style.display = "none";
    } catch (e) {}
  }

  $("pdBack").onclick = function () { run++; back(); };
  $("pdReplay").onclick = play;
  $("pdPause").onclick = function () { paused = !paused; this.textContent = paused ? "Play" : "Pause"; };
  $("pdSpeed").oninput = function () { speed = Number(this.value); $("pdVal").textContent = speed + "x"; };
  play();
}
