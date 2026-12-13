/* MyChat calls: 1-to-1 audio and video (WebRTC).
   Shared by index.html and chat.html. It uses the socket that the page already has.
   MyChatCall.init({ socket: socket, myId: myId })
   MyChatCall.start(chatId, name, isVideo, avatarUrl)
*/
(function () {
  "use strict";
  if (window.MyChatCall) return;

  // Free STUN servers. If calls fail on some mobile networks, add a TURN server here:
  // ICE.iceServers.push({ urls: "turn:YOUR_HOST:3478", username: "USER", credential: "PASS" });
  var ICE = { iceServers: [{ urls: "stun:stun.l.google.com:19302" }, { urls: "stun:stun1.l.google.com:19302" }] };

  var EMBED = false;
  try { EMBED = window.self !== window.top; } catch (e) { EMBED = true; }

  var socket = null;
  var call = null;      // the call I am in (or calling)
  var inc = null;       // an incoming call that is ringing
  var inUI = null;      // incoming screen
  var ui = null;        // call screen
  var autoId = 0;       // call id to accept at once (from the notification button)
  var pushed = false;
  var ignorePop = false;
  var wake = null;
  var tones = { ac: null, iv: null, vib: null };
  var toastT = null;

  function el(tag, cls, html) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html !== undefined) e.innerHTML = html;
    return e;
  }
  function pad(n) { return n < 10 ? "0" + n : "" + n; }
  function fmt(s) {
    var h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
    return (h > 0 ? pad(h) + ":" : "") + pad(m) + ":" + pad(x);
  }
  function stopStream(s) { try { s.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {} }

  function toast(t) {
    var d = document.getElementById("mcToast");
    if (!d) { d = el("div"); d.id = "mcToast"; document.body.appendChild(d); }
    injectCss();
    d.textContent = t;
    d.style.display = "block";
    clearTimeout(toastT);
    toastT = setTimeout(function () { d.style.display = "none"; }, 2600);
  }

  /* ---------- Icons ---------- */
  function ic(p) {
    return '<svg xmlns="http://www.w3.org/2000/svg" width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + p + '</svg>';
  }
  var MIC = '<path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="23"/><line x1="8" y1="23" x2="16" y2="23"/>';
  var SLASH = '<line x1="1" y1="1" x2="23" y2="23"/>';
  var VID = '<polygon points="23 7 16 12 23 17 23 7"/><rect x="1" y="5" width="15" height="14" rx="2" ry="2"/>';
  var SPK = '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14M15.54 8.46a5 5 0 0 1 0 7.07"/>';
  var FLIP = '<polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/>';
  var PHONE = '<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/>';

  /* ---------- Styles ---------- */
  var cssDone = false;
  function injectCss() {
    if (cssDone) return;
    cssDone = true;
    var s = el("style");
    s.textContent =
      "#mcCall,#mcIn{position:fixed;inset:0;z-index:2147483000;background:#0f1a15;color:#fff;font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;display:flex;flex-direction:column;align-items:center;overflow:hidden;-webkit-user-select:none;user-select:none}" +
      ".mc-top{position:relative;z-index:3;width:100%;text-align:center;padding:calc(env(safe-area-inset-top,0px) + 28px) 16px 0;box-sizing:border-box}" +
      ".mc-name{font-size:26px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}" +
      ".mc-st{font-size:16px;opacity:.9;margin-top:6px;font-variant-numeric:tabular-nums}" +
      ".mc-note{font-size:12px;opacity:.65;margin-top:4px;min-height:16px}" +
      ".mc-stage{position:relative;z-index:2;flex:1;width:100%;display:flex;flex-direction:column;align-items:center;justify-content:center}" +
      ".mc-avw{position:relative;width:132px;height:132px}" +
      ".mc-ring{position:absolute;inset:0;border-radius:50%;border:2px solid #4caf7a;opacity:0;animation:mcring 2.4s ease-out infinite}" +
      ".mc-ring:nth-child(2){animation-delay:.8s}.mc-ring:nth-child(3){animation-delay:1.6s}" +
      "@keyframes mcring{0%{transform:scale(1);opacity:.7}100%{transform:scale(2.3);opacity:0}}" +
      ".mc-av{position:relative;width:132px;height:132px;border-radius:50%;background:#4caf7a center/cover no-repeat;display:flex;align-items:center;justify-content:center;font-size:46px;font-weight:600}" +
      ".mc-wave{display:none;gap:5px;height:34px;align-items:center;margin-top:30px}" +
      ".mc-wave i{width:5px;height:8px;border-radius:3px;background:#4caf7a;animation:mcwave 1s ease-in-out infinite}" +
      ".mc-wave i:nth-child(2){animation-delay:.15s}.mc-wave i:nth-child(3){animation-delay:.3s}.mc-wave i:nth-child(4){animation-delay:.45s}.mc-wave i:nth-child(5){animation-delay:.6s}" +
      "@keyframes mcwave{0%,100%{height:8px}50%{height:30px}}" +
      ".mc-up .mc-ring{display:none}.mc-up .mc-wave{display:flex}" +
      "#mcRV{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;background:#000;z-index:1;opacity:0;pointer-events:none}" +
      ".mc-rv #mcRV{opacity:1}.mc-rv .mc-stage{visibility:hidden}.mc-rv .mc-top{text-shadow:0 1px 6px rgba(0,0,0,.7)}" +
      "#mcLV{position:absolute;z-index:4;right:14px;bottom:calc(env(safe-area-inset-bottom,0px) + 128px);width:96px;height:136px;object-fit:cover;border-radius:14px;background:#222;border:2px solid rgba(255,255,255,.25);display:none}" +
          ".mc-lv #mcLV{display:block}.mc-mirror #mcLV{transform:scaleX(-1)}" +
      "#mcLV,#mcRV,#mcCall.mc-mini{touch-action:none}" +
      ".mc-swap.mc-rv.mc-lv #mcLV{inset:0;width:100%;height:100%;border:0;border-radius:0;z-index:1}" +
      ".mc-swap.mc-rv.mc-lv #mcRV{inset:auto;right:14px;bottom:128px;width:96px;height:136px;border-radius:14px;z-index:4;pointer-events:auto}" +
      "#mcCall.mc-mini{inset:auto;right:10px;top:70px;width:120px;height:170px;border-radius:14px;box-shadow:0 4px 20px rgba(0,0,0,.4)}" +
      ".mc-min{position:absolute;z-index:6;left:12px;top:calc(env(safe-area-inset-top,0px) + 12px);width:40px;height:40px;border-radius:50%;border:0;background:rgba(0,0,0,.45);color:#fff;font-size:24px}" +
      ".mc-mini .mc-ctl,.mc-mini .mc-tags,.mc-mini .mc-note,.mc-mini .mc-wave,.mc-mini .mc-name,.mc-mini .mc-ring,.mc-mini .mc-min,.mc-mini #mcLV{display:none}" +
           ".mc-mini .mc-top{padding-top:6px}.mc-mini .mc-st{font-size:12px}.mc-mini .mc-avw,.mc-mini .mc-av{width:60px;height:60px;font-size:22px}" +
      "#mcCall{touch-action:none}.mc-min{width:44px;height:44px;background:#fff;color:#1c2a21;display:flex;align-items:center;justify-content:center}" +
      ".mc-lv #mcLV,.mc-swap.mc-rv.mc-lv #mcRV{width:var(--mcw,96px);height:calc(var(--mcw,96px) * 1.42)}" +
      ".mc-ctl,.mc-min{transition:opacity .3s,visibility .3s}.mc-hide .mc-ctl,.mc-hide .mc-min{opacity:0;visibility:hidden}" +
      ".mc-tags{position:absolute;z-index:4;left:0;right:0;top:calc(env(safe-area-inset-top,0px) + 108px);display:flex;gap:8px;justify-content:center}" +
      ".mc-tag{background:rgba(0,0,0,.55);padding:4px 10px;border-radius:12px;font-size:12px}" +
      ".mc-ctl{position:relative;z-index:5;display:flex;gap:18px;justify-content:center;padding:18px 12px calc(env(safe-area-inset-bottom,0px) + 26px);width:100%;box-sizing:border-box}" +
      ".mc-b{display:flex;flex-direction:column;align-items:center;gap:6px;font-size:12px;border:0;background:none;color:#fff;cursor:pointer;-webkit-tap-highlight-color:transparent;font-family:inherit}" +
      ".mc-b span{width:58px;height:58px;border-radius:50%;background:rgba(255,255,255,.18);display:flex;align-items:center;justify-content:center}" +
      ".mc-b.on span{background:#fff;color:#111}.mc-b.end span{background:#e5484d}.mc-b.end svg{transform:rotate(135deg)}" +
      ".mc-b.acc span{background:#2fbf6b;animation:mcpulse 1.4s ease-in-out infinite}.mc-b.acc svg{transform:none}" +
      "@keyframes mcpulse{0%,100%{box-shadow:0 0 0 0 rgba(47,191,107,.6)}50%{box-shadow:0 0 0 16px rgba(47,191,107,0)}}" +
      "#mcIn .mc-stage{padding-top:20px}.mc-kind{font-size:15px;opacity:.8;margin-top:8px}" +
      "#mcToast{position:fixed;left:50%;transform:translateX(-50%);top:calc(env(safe-area-inset-top,0px) + 20px);background:rgba(20,28,24,.95);color:#fff;font-size:14px;padding:10px 16px;border-radius:18px;z-index:2147483600;display:none;max-width:88%;text-align:center;font-family:system-ui,sans-serif}";
    document.head.appendChild(s);
  }

  /* ---------- Sounds ---------- */
  function stopTone() {
    clearInterval(tones.iv); clearInterval(tones.vib);
    tones.iv = tones.vib = null;
    try { if (tones.ac) tones.ac.close(); } catch (e) {}
    tones.ac = null;
    try { if (navigator.vibrate) navigator.vibrate(0); } catch (e) {}
  }
  function startTone(kind) {
    stopTone();
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (AC) {
        var ac = new AC();
        tones.ac = ac;
        if (ac.resume) ac.resume();
        var beep = function (f, dur) {
          var o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime;
          o.frequency.value = f;
          o.connect(g); g.connect(ac.destination);
          g.gain.setValueAtTime(0.0001, t);
          g.gain.exponentialRampToValueAtTime(0.15, t + 0.03);
          g.gain.setValueAtTime(0.15, t + dur - 0.06);
          g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
          o.start(t); o.stop(t + dur + 0.02);
        };
        var run = function () {
          if (kind === "in") { beep(880, 0.35); setTimeout(function () { try { beep(660, 0.35); } catch (e) {} }, 450); }
          else beep(440, 1.0);
        };
        run();
        tones.iv = setInterval(run, kind === "in" ? 2500 : 3500);
      }
    } catch (e) {}
    if (kind === "in" && navigator.vibrate) {
      var v = function () { try { navigator.vibrate([500, 300, 500]); } catch (e) {} };
      v();
      tones.vib = setInterval(v, 2500);
    }
  }

  /* ---------- Keep the screen on ---------- */
  function lockScreen() {
    try {
      if (navigator.wakeLock && navigator.wakeLock.request) {
        navigator.wakeLock.request("screen").then(function (w) { wake = w; }).catch(function () {});
      }
    } catch (e) {}
  }
  function unlockScreen() {
    try { if (wake) wake.release(); } catch (e) {}
    wake = null;
  }
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "visible" && call && !call.over && !wake) lockScreen();
  });

  /* ---------- Small helpers ---------- */
  function avatarCss(url) {
    return url ? 'url("' + String(url).replace("/upload/", "/upload/w_300,h_300,c_fill,g_face/") + '")' : "";
  }
  function setAvatar(box, url, name) {
    if (url) { box.style.backgroundImage = avatarCss(url); box.textContent = ""; }
    else { box.style.backgroundImage = ""; box.textContent = String(name || "").slice(0, 2).toUpperCase(); }
  }
  function sig(c, data) {
    if (socket && c.id) socket.emit("call_signal", { callId: c.id, data: data });
  }
  function setStatus(t) { if (ui) ui.st.textContent = t; }
  function setNote(t) { if (ui) ui.note.textContent = t || ""; }

  function newCall(o) {
    return {
      id: o.id || 0, chatId: o.chatId, name: o.name || "", avatar: o.avatar || "",
      video: !!o.video, caller: !!o.caller,
      local: null, pc: null, rs: null, pend: [], vSender: null, answered: false,
      micOn: true, camOn: false, facing: "user", videoMode: false,
      remoteCam: false, remoteMic: true,
      t0: 0, timer: null, failT: null, connT: null, restarts: 0, route: "",
      over: false, cancelled: false, spk: 0
    };
  }

  function getLocal(video) {
    var base = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
    if (!video) return navigator.mediaDevices.getUserMedia({ audio: base });
    return navigator.mediaDevices.getUserMedia({ audio: base, video: { facingMode: "user", width: { ideal: 1920 }, height: { ideal: 1080 } } })
      .catch(function () {
        toast("Camera not available. Starting with sound only");
        return navigator.mediaDevices.getUserMedia({ audio: base });
      });
  }
  function setLocal(c, s) {
    c.local = s;
    c.camOn = s.getVideoTracks().length > 0;
    c.videoMode = c.camOn;
  }

  /* ---------- Start a call (caller) ---------- */
  function start(chatId, name, video, avatar) {
    if (EMBED) {
      try {
        if (window.parent && window.parent.MyChatCall) { window.parent.MyChatCall.start(chatId, name, video, avatar); return; }
      } catch (e) {}
    }
    if (!socket || !socket.connected) { toast("Not connected yet. Try again"); return; }
    if (call || inc) { toast("You are already in a call"); return; }
    if (!navigator.mediaDevices || !window.RTCPeerConnection) { toast("Calls are not supported in this browser"); return; }

    var c = newCall({ chatId: chatId, name: name, video: video, avatar: avatar, caller: true });
    call = c;
    getLocal(!!video).then(function (s) {
      if (call !== c) { stopStream(s); return; }
      setLocal(c, s);
      openCallUI();
      setStatus("Calling...");
      startTone("out");
      lockScreen();
      socket.emit("call_invite", { chatId: chatId, video: !!video }, function (r) {
        if (call !== c || c.over) return;
        if (!r || r.error) { closeSoon(c, (r && r.error) || "Could not call"); return; }
        c.id = Number(r.callId);
        if (c.cancelled) socket.emit("call_end", { callId: c.id });
      });
    }).catch(function () {
      if (call === c) call = null;
      toast("Allow microphone access to make calls");
    });
  }

  /* ---------- Incoming call ---------- */
  function onIncoming(d) {
    var id = Number(d.callId);
    if (inc && inc.callId === id) return;
    if ((call && call.id === id)) return;
    if (call || inc) { socket.emit("call_decline", { callId: id, busy: true }); return; }
    inc = { callId: id, chatId: d.chatId, fromName: d.fromName || "MyChat", fromAvatar: d.fromAvatar || "", video: !!d.video };
    showIncoming();
    startTone("in");
    if (autoId && autoId === id) { autoId = 0; accept(); }
  }

  function showIncoming() {
    injectCss();
    hideIncoming();
    var d = inc;
    var r = el("div");
    r.id = "mcIn";
    r.innerHTML =
      '<div class="mc-top"><div class="mc-name"></div><div class="mc-kind"></div></div>' +
      '<div class="mc-stage"><div class="mc-avw"><div class="mc-ring"></div><div class="mc-ring"></div><div class="mc-ring"></div><div class="mc-av"></div></div></div>' +
      '<div class="mc-ctl" style="gap:70px"></div>';
    r.querySelector(".mc-name").textContent = d.fromName;
    r.querySelector(".mc-kind").textContent = d.video ? "MyChat video call" : "MyChat voice call";
    setAvatar(r.querySelector(".mc-av"), d.fromAvatar, d.fromName);
    var ctl = r.querySelector(".mc-ctl");
    var dec = el("button", "mc-b end", "<span>" + ic(PHONE) + "</span>Decline");
    var acc = el("button", "mc-b acc", "<span>" + ic(PHONE) + "</span>Accept");
    dec.onclick = decline;
    acc.onclick = accept;
    ctl.appendChild(dec);
    ctl.appendChild(acc);
    document.body.appendChild(r);
    inUI = r;
  }
  function hideIncoming() {
    if (inUI) { inUI.remove(); inUI = null; }
  }

  function decline() {
    var d = inc;
    if (!d) return;
    inc = null;
    hideIncoming();
    stopTone();
    if (socket) socket.emit("call_decline", { callId: d.callId });
  }

  function accept() {
    var d = inc;
    if (!d) return;
    inc = null;
    hideIncoming();
    stopTone();
    var c = newCall({ id: d.callId, chatId: d.chatId, name: d.fromName, avatar: d.fromAvatar, video: d.video, caller: false });
    call = c;
    getLocal(d.video).then(function (s) {
      if (call !== c) { stopStream(s); return; }
      setLocal(c, s);
      openCallUI();
      setStatus("Connecting securely");
      lockScreen();
      makePC(c);
      socket.emit("call_accept", { callId: c.id }, function (r) {
        if (r && r.error && call === c) closeSoon(c, r.error);
      });
    }).catch(function () {
      if (call === c) call = null;
      if (socket) socket.emit("call_decline", { callId: d.callId });
      toast("Allow microphone access to answer calls");
    });
  }

  /* ---------- Connection ---------- */
  function makePC(c) {
    var pc = new RTCPeerConnection(ICE);
    c.pc = pc;
    c.rs = new MediaStream();
    pc.onicecandidate = function (e) { if (e.candidate) sig(c, { t: "ice", c: e.candidate }); };
    pc.ontrack = function (e) {
      if (c.rs.getTracks().indexOf(e.track) < 0) c.rs.addTrack(e.track);
      attachRemote(c);
    };
    pc.oniceconnectionstatechange = function () { onIce(c); };
    c.connT = setTimeout(function () {
      if (call === c && !c.t0 && !c.over) {
        if (socket && c.id) socket.emit("call_end", { callId: c.id });
        closeSoon(c, "Could not connect. Try again");
      }
    }, 30000);
  }

  function attachRemote(c) {
    if (!ui || call !== c) return;
    ui.rv.srcObject = c.rs;
    var p = ui.rv.play();
    if (p && p.catch) p.catch(function () { setNote("Tap the screen to hear sound"); });
  }

  // The caller starts the connection after the other person accepts
  function sendOffer(c, restart) {
    c.pc.createOffer(restart ? { iceRestart: true } : undefined)
      .then(function (o) { return c.pc.setLocalDescription(o); })
      .then(function () { sig(c, { t: "offer", d: c.pc.localDescription }); })
      .catch(function () { if (!restart) closeSoon(c, "Call failed"); });
  }

  function onAccepted(d) {
    var c = call;
    if (!c || c.id !== Number(d.callId) || !c.caller || c.pc) return;
    stopTone();
    setStatus("Connecting securely");
    makePC(c);
    var a = c.local.getAudioTracks()[0];
    var v = c.local.getVideoTracks()[0];
    c.pc.addTransceiver(a || "audio", { direction: "sendrecv" });
    var vt = c.pc.addTransceiver(v || "video", { direction: "sendrecv" });
    c.vSender = vt.sender;
    sendOffer(c, false);
  }

  function flushIce(c) {
    var list = c.pend;
    c.pend = [];
    return Promise.all(list.map(function (x) { return c.pc.addIceCandidate(x).catch(function () {}); }));
  }

  function onOffer(c, sdp) {
    var first = !c.answered;
    return c.pc.setRemoteDescription(sdp).then(function () {
      var jobs = [];
      if (first) {
        c.pc.getTransceivers().forEach(function (t) {
          var k = t.receiver && t.receiver.track && t.receiver.track.kind;
          if (k === "audio") {
            var a = c.local.getAudioTracks()[0];
            if (a) jobs.push(t.sender.replaceTrack(a));
            t.direction = "sendrecv";
          } else if (k === "video") {
            c.vSender = t.sender;
            var v = c.local.getVideoTracks()[0];
            if (v) jobs.push(t.sender.replaceTrack(v));
            t.direction = "sendrecv";
          }
        });
      }
      c.answered = true;
      return Promise.all(jobs);
    }).then(function () { return flushIce(c); })
      .then(function () { return c.pc.createAnswer(); })
      .then(function (a) { return c.pc.setLocalDescription(a); })
      .then(function () { sig(c, { t: "answer", d: c.pc.localDescription }); })
      .catch(function () { closeSoon(c, "Call failed"); });
  }

  function onSignal(d) {
    var c = call;
    if (!c || c.over || c.id !== Number(d.callId) || !d.data) return;
    var m = d.data;
    if (m.t === "offer" && !c.caller && c.pc) onOffer(c, m.d);
    else if (m.t === "answer" && c.caller && c.pc) {
      c.pc.setRemoteDescription(m.d).then(function () { return flushIce(c); }).catch(function () {});
    } else if (m.t === "ice" && c.pc) {
      if (c.pc.remoteDescription && c.pc.remoteDescription.type) c.pc.addIceCandidate(m.c).catch(function () {});
      else c.pend.push(m.c);
    } else if (m.t === "state") {
      c.remoteCam = !!m.cam;
      c.remoteMic = m.mic !== false;
      if (c.remoteCam) c.videoMode = true;
      updateUI();
    } else if (m.t === "restart" && c.caller && c.pc) {
      sendOffer(c, true);
    }
  }

  function isUp(c) {
    var s = c.pc && c.pc.iceConnectionState;
    return s === "connected" || s === "completed";
  }

  function recover(c) {
    if (call !== c || c.over) return;
    if (c.restarts >= 3) {
      if (socket && c.id) socket.emit("call_end", { callId: c.id });
      closeSoon(c, "Call lost. Check your network");
      return;
    }
    c.restarts++;
    if (c.caller) sendOffer(c, true);
    else sig(c, { t: "restart" });
    clearTimeout(c.failT);
    c.failT = setTimeout(function () { if (call === c && !c.over && !isUp(c)) recover(c); }, 8000);
  }

  function onIce(c) {
    if (call !== c || c.over) return;
    var s = c.pc.iceConnectionState;
    if (s === "connected" || s === "completed") {
      clearTimeout(c.failT);
      clearTimeout(c.connT);
      if (!c.t0) {
        c.t0 = Date.now();
        stopTone();
              startTimer(c);
        sendState(c);
        setQuality(c);
        updateUI();
      }
      detectRoute(c);
    } else if (s === "disconnected") {
      setNote("Weak network, reconnecting...");
      clearTimeout(c.failT);
      c.failT = setTimeout(function () { if (call === c && !c.over && !isUp(c)) recover(c); }, 5000);
    } else if (s === "failed") {
      setNote("Weak network, reconnecting...");
      recover(c);
    }
  }

  function detectRoute(c) {
    try {
      c.pc.getStats().then(function (st) {
        var pair = null;
        st.forEach(function (r) { if (r.type === "transport" && r.selectedCandidatePairId) pair = st.get(r.selectedCandidatePairId); });
        if (!pair) st.forEach(function (r) { if (r.type === "candidate-pair" && r.nominated && r.state === "succeeded") pair = r; });
        if (pair) {
          var l = st.get(pair.localCandidateId), r2 = st.get(pair.remoteCandidateId);
          var relay = (l && l.candidateType === "relay") || (r2 && r2.candidateType === "relay");
          c.route = relay ? "Relayed connection" : "Direct connection";
        } else {
          c.route = "Connected";
        }
        if (call === c) setNote(c.route);
      }).catch(function () { setNote("Connected"); });
    } catch (e) { setNote("Connected"); }
  }

  function startTimer(c) {
    var tick = function () {
      if (!ui || call !== c || c.over) return;
      ui.st.textContent = fmt(Math.floor((Date.now() - c.t0) / 1000));
    };
    tick();
    c.timer = setInterval(tick, 1000);
  }

  function sendState(c) { sig(c, { t: "state", cam: !!c.camOn, mic: !!c.micOn }); }

  function setQuality(c) {
    try {
      var p = c.vSender.getParameters();
      if (!p.encodings || !p.encodings.length) return;
      p.encodings[0].maxBitrate = 4000000;
      c.vSender.setParameters(p).catch(function () {});
    } catch (e) {}
  }

  function resetPos(r) {
    [r, ui.lv, ui.rv].forEach(function (x) {
      x.style.left = x.style.top = x.style.right = x.style.bottom = "";
    });
  }

  function drag(box, canMove, onTap) {
    var s = null;
    box.addEventListener("pointerdown", function (e) {
      if (!canMove()) return;
      var b = box.getBoundingClientRect();
      s = { x: e.clientX, y: e.clientY, l: b.left, t: b.top, moved: false };
      box.setPointerCapture(e.pointerId);
    });
    box.addEventListener("pointermove", function (e) {
      if (!s) return;
      var dx = e.clientX - s.x, dy = e.clientY - s.y;
      if (Math.abs(dx) + Math.abs(dy) > 8) s.moved = true;
      if (!s.moved || pinched) return;
      box.style.left = Math.max(0, Math.min(window.innerWidth - box.offsetWidth, s.l + dx)) + "px";
      box.style.top = Math.max(0, Math.min(window.innerHeight - box.offsetHeight, s.t + dy)) + "px";
      box.style.right = box.style.bottom = "auto";
    });
    box.addEventListener("pointerup", function () {
      if (!s) return;
      var moved = s.moved;
      s = null;
      if (!moved && !pinched) onTap();
    });
    box.addEventListener("pointercancel", function () { s = null; });
  }

  var hideT = null, pinched = false;

  function showCtl() {
    clearTimeout(hideT);
    if (!ui) return;
    ui.root.classList.remove("mc-hide");
    hideT = setTimeout(function () {
      if (ui && call && call.t0 && call.videoMode) ui.root.classList.add("mc-hide");
    }, 4000);
  }

  function setupSize(r) {
    var pts = {}, last = 0;
    function resize(k) {
      if (r.classList.contains("mc-mini")) return;
      var w = parseFloat(r.style.getPropertyValue("--mcw")) || 96;
      w = Math.max(70, Math.min(window.innerWidth * 0.6, 260, w * k));
      r.style.setProperty("--mcw", w + "px");
    }
    function gap() {
      var k = Object.keys(pts);
      return k.length === 2 ? Math.hypot(pts[k[0]].x - pts[k[1]].x, pts[k[0]].y - pts[k[1]].y) : 0;
    }
    function up(e) { delete pts[e.pointerId]; last = 0; }
    r.addEventListener("pointerdown", function (e) {
      if (e.isPrimary) { pts = {}; pinched = false; }
      pts[e.pointerId] = { x: e.clientX, y: e.clientY };
      last = gap();
      if (last) pinched = true;
    });
    r.addEventListener("pointermove", function (e) {
      if (!pts[e.pointerId]) return;
      pts[e.pointerId] = { x: e.clientX, y: e.clientY };
      var d = gap();
      if (d && last) resize(d / last);
      last = d;
    });
    r.addEventListener("pointerup", up);
    r.addEventListener("pointercancel", up);
    r.addEventListener("wheel", function (e) {
      e.preventDefault();
      resize(e.deltaY < 0 ? 1.08 : 0.92);
    }, { passive: false });
    r.addEventListener("click", showCtl);
  }

  function setupMoves(r) {
    var has = function (n) { return r.classList.contains(n); };
    setupSize(r);
    r.querySelector(".mc-min").onclick = function (e) {
      e.stopPropagation();
      r.classList.remove("mc-swap");
      resetPos(r);
      r.classList.add("mc-mini");
    };
    drag(r, function () { return has("mc-mini"); }, function () {
      r.classList.remove("mc-mini");
      resetPos(r);
    });
    [ui.lv, ui.rv].forEach(function (v) {
      drag(v, function () {
        return !has("mc-mini") && has("mc-rv") && has("mc-lv") && (v === ui.rv) === has("mc-swap");
      }, function () {
        r.classList.toggle("mc-swap");
        resetPos(r);
      });
    });
  }

  /* ---------- Buttons ---------- */
  function toggleMic() {
    var c = call;
    if (!c || !c.local) return;
    var a = c.local.getAudioTracks()[0];
    if (!a) return;
    c.micOn = !c.micOn;
    a.enabled = c.micOn;
    sendState(c);
    updateUI();
  }

  function startCam(c, facing) {
    var old = c.local.getVideoTracks()[0];
    if (old) { old.stop(); c.local.removeTrack(old); }
    navigator.mediaDevices.getUserMedia({ video: { facingMode: facing || c.facing, width: { ideal: 1920 }, height: { ideal: 1080 } } })
      .then(function (s) {
        var t = s.getVideoTracks()[0];
        if (!t || call !== c || c.over) { stopStream(s); return; }
        c.local.addTrack(t);
        c.facing = facing || c.facing;
        c.camOn = true;
        c.videoMode = true;
        if (ui) ui.lv.srcObject = c.local;
        var p = c.vSender ? c.vSender.replaceTrack(t) : Promise.resolve();
        return p.then(function () { sendState(c); updateUI(); });
      }).catch(function () {
        c.camOn = false;
        if (c.vSender) c.vSender.replaceTrack(null).catch(function () {});
        sendState(c);
        updateUI();
        toast("Could not open the camera");
      });
  }

  function toggleCam() {
    var c = call;
    if (!c || !c.local) return;
    if (c.camOn) {
      var t = c.local.getVideoTracks()[0];
      if (t) { t.stop(); c.local.removeTrack(t); }
      c.camOn = false;
      if (c.vSender) c.vSender.replaceTrack(null).catch(function () {});
      sendState(c);
      updateUI();
    } else {
      startCam(c);
    }
  }

  function flipCam() {
    var c = call;
    if (!c || !c.camOn) return;
    startCam(c, c.facing === "user" ? "environment" : "user");
  }

  function toggleSpeaker() {
    if (!ui || !ui.rv.setSinkId || !navigator.mediaDevices.enumerateDevices) {
      toast("Speaker switch is not supported in this browser");
      return;
    }
    navigator.mediaDevices.enumerateDevices().then(function (list) {
      var outs = list.filter(function (d) { return d.kind === "audiooutput"; });
      if (outs.length < 2) { toast("Speaker switch is not supported on this phone in the browser"); return; }
      call.spk = (call.spk + 1) % outs.length;
      return ui.rv.setSinkId(outs[call.spk].deviceId).then(function () {
        toast("Sound: " + (outs[call.spk].label || "device " + (call.spk + 1)));
      });
    }).catch(function () { toast("Could not change the speaker"); });
  }

  /* ---------- Call screen ---------- */
  function openCallUI() {
    if (ui) return;
    injectCss();
    var c = call;
    var r = el("div");
      r.id = "mcCall";
    hideWait();
    r.innerHTML =
      '<video id="mcRV" autoplay playsinline></video>' +
      '<div class="mc-top"><div class="mc-name"></div><div class="mc-st"></div><div class="mc-note"></div></div>' +
      '<div class="mc-tags"></div>' +
      '<div class="mc-stage"><div class="mc-avw"><div class="mc-ring"></div><div class="mc-ring"></div><div class="mc-ring"></div><div class="mc-av"></div></div>' +
      '<div class="mc-wave"><i></i><i></i><i></i><i></i><i></i></div></div>' +
      '<video id="mcLV" muted autoplay playsinline></video>' +
           '<div class="mc-ctl"></div>' +
      '<button type="button" class="mc-min" aria-label="Minimize">' + ic('<rect x="2" y="4" width="20" height="16" rx="2"/><rect x="12" y="12" width="7" height="5" rx="1"/>') + '</button>';
    r.querySelector(".mc-name").textContent = c.name;
    setAvatar(r.querySelector(".mc-av"), c.avatar, c.name);
    document.body.appendChild(r);
    ui = {
      root: r, rv: r.querySelector("#mcRV"), lv: r.querySelector("#mcLV"),
      st: r.querySelector(".mc-st"), note: r.querySelector(".mc-note"),
      tags: r.querySelector(".mc-tags"), ctl: r.querySelector(".mc-ctl"),
      mode: null, btn: {}
    };
    ui.lv.srcObject = c.local;
    setupMoves(r);
    r.addEventListener("click", function () { try { ui.rv.play().catch(function () {}); } catch (e) {} });
    // Back button asks "End call?"
    try { history.pushState({ mc: 1 }, ""); pushed = true; } catch (e) {}
    updateUI();
  }

  function buildCtl() {
    var c = call;
    ui.ctl.innerHTML = "";
    ui.btn = {};
    ui.mode = c.videoMode;
    var defs = c.videoMode
      ? [["mic", MIC, "Mute", toggleMic], ["cam", VID, "Camera", toggleCam], ["flip", FLIP, "Flip", flipCam], ["end", PHONE, "End", endCall]]
      : [["mic", MIC, "Mute", toggleMic], ["spk", SPK, "Speaker", toggleSpeaker], ["vid", VID, "Video", toggleCam], ["end", PHONE, "End", endCall]];
    defs.forEach(function (d) {
      var b = el("button", "mc-b" + (d[0] === "end" ? " end" : ""), "<span>" + ic(d[1]) + "</span>" + d[2]);
      b.type = "button";
      b.setAttribute("aria-label", d[2]);
      b.onclick = d[3];
      ui.ctl.appendChild(b);
      ui.btn[d[0]] = b;
    });
  }

  function updateUI() {
    var c = call;
    if (!c || !ui) return;
    if (ui.mode !== c.videoMode) buildCtl();
    var cl = ui.root.classList;
    cl.toggle("mc-rv", !!c.remoteCam);
    cl.toggle("mc-lv", !!c.camOn);
    cl.toggle("mc-mirror", c.facing === "user");
       cl.toggle("mc-up", !!c.t0);
        if (cl.contains("mc-swap") && !(c.remoteCam && c.camOn)) { cl.remove("mc-swap"); resetPos(ui.root); }
    showCtl();
    if (ui.btn.mic) ui.btn.mic.classList.toggle("on", !c.micOn);
    if (ui.btn.cam) ui.btn.cam.classList.toggle("on", !c.camOn);
    ui.tags.innerHTML = "";
    if (c.t0 && c.videoMode && !c.remoteCam) ui.tags.appendChild(el("div", "mc-tag", "Camera off"));
    if (c.t0 && !c.remoteMic) ui.tags.appendChild(el("div", "mc-tag", "Muted"));
  }

  /* ---------- End ---------- */
  function teardown(c) {
    c.over = true;
    clearInterval(c.timer);
    clearTimeout(c.failT);
    clearTimeout(c.connT);
    stopTone();
    unlockScreen();
    try { if (c.pc) c.pc.close(); } catch (e) {}
    if (c.local) stopStream(c.local);
    try { if (ui) { ui.rv.srcObject = null; ui.lv.srcObject = null; } } catch (e) {}
  }

   function closeUI() {
    if (ui) { ui.root.remove(); ui = null; }
    try { if (window.MCCall) window.MCCall.callEnded(); } catch (e) {}
    if (pushed) {
      pushed = false;
      ignorePop = true;
      try { history.back(); } catch (e) { ignorePop = false; }
    }
  }

  function closeSoon(c, msg) {
    if (!c || c.closing) return;
    c.closing = true;
    teardown(c);
    if (ui && call === c) {
      setStatus(msg);
      setNote("");
      ui.ctl.style.visibility = "hidden";
      ui.tags.innerHTML = "";
      ui.root.classList.remove("mc-rv", "mc-lv", "mc-up");
    } else if (msg) {
      toast(msg);
    }
    setTimeout(function () {
      if (call === c) call = null;
      closeUI();
    }, 1600);
  }

  function endCall() {
    var c = call;
    if (!c || c.over) return;
    if (c.id) socket.emit("call_end", { callId: c.id });
    else c.cancelled = true;
    closeSoon(c, c.t0 ? "Call ended" : "Call cancelled");
  }

  function onEnded(d) {
    var id = Number(d.callId);
    if (inc && inc.callId === id) {
      inc = null;
      hideIncoming();
      stopTone();
      if (d.reason === "missed") toast("Missed call");
      return;
    }
    var c = call;
    if (!c || c.id !== id || c.over) return;
    var map = { ended: "Call ended", declined: "Call declined", missed: "No answer", busy: "User is busy", cancelled: "Call ended", failed: "Call failed" };
    closeSoon(c, map[d.reason] || "Call ended");
  }

  window.addEventListener("popstate", function () {
    if (ignorePop) { ignorePop = false; return; }
    if (!pushed) return;
    var c = call;
    if (c && ui && !c.over) {
      if (confirm("End call?")) { pushed = false; endCall(); }
      else { try { history.pushState({ mc: 1 }, ""); } catch (e) {} }
    } else {
      pushed = false;
    }
  });

  window.addEventListener("pagehide", function () {
    try {
      if (call && call.id && !call.over && socket) socket.emit("call_end", { callId: call.id });
    } catch (e) {}
  });

  /* ---------- Connecting screen (after Accept from notification) ---------- */
  function showWait() {
    if (document.getElementById("mcWait") || !document.body) return;
    var w = el("div", "", "Connecting call...");
    w.id = "mcWait";
    w.style.cssText = "position:fixed;inset:0;z-index:2147483500;background:#0f1a15;color:#fff;display:flex;align-items:center;justify-content:center;font:600 22px system-ui,sans-serif";
    document.body.appendChild(w);
    setTimeout(hideWait, 15000);
  }
  function hideWait() {
     var w = document.getElementById("mcWait");
    if (w) w.remove();
    try { if (window.MCCall && window.MCCall.callReady) window.MCCall.callReady(); } catch (e) {}
  }

  /* ---------- Start up ---------- */
  function init(o) {
    socket = o && o.socket;
      try { autoId = Number(new URLSearchParams(window.location.search).get("acceptcall")) || 0; } catch (e) {}
    if (autoId && !EMBED) showWait();
    // On a wide screen the chat is inside the home page. The home page handles the calls.
    if (EMBED || !socket || socket.__mcCall) return;
    socket.__mcCall = true;
    socket.on("call_incoming", onIncoming);
    socket.on("call_ringing", function (d) {
      if (call && call.id === Number(d.callId) && !call.t0 && !call.pc) setStatus("Ringing...");
    });
    socket.on("call_accepted", onAccepted);
    socket.on("call_signal", onSignal);
    socket.on("call_ended", onEnded);
  }

  window.MyChatCall = {
    init: init,
    start: start,
    busy: function () { return !!(call || inc); }
  };
})();
