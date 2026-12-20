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
 var ICE = { iceCandidatePoolSize: 2, iceServers: [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" },
    { urls: "stun:stun2.l.google.com:19302" },
    { urls: "stun:stun3.l.google.com:19302" },
    { urls: "stun:stun.cloudflare.com:3478" }
  ] };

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
  var SHARE = '<rect x="2" y="3" width="20" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/><polyline points="8 12 12 8 16 12"/><line x1="12" y1="8" x2="12" y2="15"/>';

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
      ".mc-share #mcRV{object-fit:contain}.mc-rv #mcRV{opacity:1}.mc-rv .mc-stage{visibility:hidden}.mc-rv .mc-top{text-shadow:0 1px 6px rgba(0,0,0,.7)}" +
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
       return navigator.mediaDevices.getUserMedia({ audio: base, video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 720 } } })      .catch(function () {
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
  function start(chatId, name, video, avatar, tryN) {
    if (EMBED) {
      try {
        if (window.parent && window.parent.MyChatCall) { window.parent.MyChatCall.start(chatId, name, video, avatar); return; }
      } catch (e) {}
    }
  if (!socket || !socket.connected) {
      tryN = tryN || 0;
      if (tryN >= 3) { toast("Not connected. Check your internet"); return; }
      toast("Connecting...");
      try { if (socket && !socket.connected) socket.connect(); } catch (e) {}
      setTimeout(function () { start(chatId, name, video, avatar, tryN + 1); }, 2000);
      return;
    }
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
    warm(inc);
    if (autoId && autoId === id) { autoId = 0; accept(); }
  }
  function warm(d) {
    if (!d || d.media || document.visibilityState !== "visible") return;
    d.media = getLocal(d.video);
    d.media.catch(function () {});
  }
  function dropMedia(d) {
    if (d && d.media) d.media.then(stopStream).catch(function () {});
  }
  function takeMedia(d) {
    if (!d.media) return getLocal(d.video);
    return d.media.catch(function () { return getLocal(d.video); });
  }
  document.addEventListener("visibilitychange", function () {
    if (inc) warm(inc);
  });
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
    dropMedia(d);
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
    takeMedia(d).then(function (s) {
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
    pc.onicecandidate = function (e) { if (e.candidate) { dbgC(c, e.candidate, "L"); sig(c, { t: "ice", c: e.candidate }); } };
    pc.ontrack = function (e) {
      if (c.rs.getTracks().indexOf(e.track) < 0) c.rs.addTrack(e.track);
      attachRemote(c);
    };
  pc.oniceconnectionstatechange = function () { onIce(c); dbg(c); };
pc.onconnectionstatechange = function () { dbg(c); };
pc.onicegatheringstatechange = function () { dbg(c); };
   c.connT = setTimeout(function () {
      if (call === c && !c.t0 && !c.over) {
        setNote("Retrying connection...");
        recover(c);
      }
    }, 10000);
  }
  function dbgC(c, cand, side) {
    var m = /typ (\w+)/.exec((cand && cand.candidate) || "");
    var t = m ? m[1] : "?";
    var k = side === "L" ? "dbgL" : "dbgR";
    c[k] = c[k] || {};
    c[k][t] = (c[k][t] || 0) + 1;
    dbg(c);
  }
  function dbg(c) {
    if (!ui || call !== c || !c.pc || !ui.dbg) return;
   ui.dbg.textContent = "ice:" + c.pc.iceConnectionState + " conn:" + c.pc.connectionState + " gather:" + c.pc.iceGatheringState + " | me:" + JSON.stringify(c.dbgL || {}) + " | them:" + JSON.stringify(c.dbgR || {});
  }
   function attachRemote(c) {
    if (!ui || call !== c) return;
    var vt = c.rs.getVideoTracks();
    var at = c.rs.getAudioTracks();
    if (vt.length && ui.rvN !== vt.length) {
      ui.rvN = vt.length;
      ui.rv.muted = true;
      ui.rv.srcObject = new MediaStream(vt);
      ui.rv.play().catch(function () {});
    }
    if (at.length && ui.raN !== at.length) {
      ui.raN = at.length;
      ui.ra.srcObject = new MediaStream(at);
      var p = ui.ra.play();
      if (p && p.catch) p.catch(function () { setNote("Tap the screen to hear sound"); });
    }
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
      dbgC(c, m.c, "R");
      if (c.pc.remoteDescription && c.pc.remoteDescription.type) c.pc.addIceCandidate(m.c).catch(function () {});
      else c.pend.push(m.c);
    } else if (m.t === "state") {
      c.remoteCam = !!m.cam;
           c.remoteMic = m.mic !== false;
      c.remoteShare = !!m.share;
      if (c.remoteCam) c.videoMode = true;
      updateUI();
    } else if (m.t === "emoji") {
      emoShow(String(m.e || ""), !!m.a);
       } else if (m.t === "restart" && c.caller && c.pc) {
      sendOffer(c, true);
       } else if (m.t === "ctl") {
      onCtl(c, m);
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

  function sendState(c) { sig(c, { t: "state", cam: !!(c.camOn || c.sharing), share: !!c.sharing, mic: !!c.micOn }); }

   // 0 = 1080p, 1 = 720p, 2 = 480p, 3 = 360p
  var QN = ["1080p", "720p", "480p", "360p"];
  var QH = [1080, 720, 480, 360];
  var QR = [3500000, 2000000, 900000, 450000];

  function applyQuality(c) {
    try {
      var p = c.vSender.getParameters();
      if (!p.encodings || !p.encodings.length) return;
      var t = c.vSender.track;
      var s = t && t.getSettings ? t.getSettings() : {};
      var side = Math.min(s.width || 720, s.height || 720);
      var lv = c.q == null ? 1 : c.q;
      var scale = c.sharing ? 1 : Math.max(1, side / QH[lv]);
      var rate = c.sharing ? 4000000 : QR[lv];
      var e = p.encodings[0];
      if (e.maxBitrate === rate && e.scaleResolutionDownBy === scale) return;
      e.maxBitrate = rate;
      e.scaleResolutionDownBy = scale;
      c.vSender.setParameters(p).catch(function () {});
    } catch (x) {}
  }

  // change the real camera size (only for the plain camera, not effects)
  function camRes(c, h) {
    var t = c.local && c.local.getVideoTracks()[0];
    if (!t || c.sharing || (E && E.c === c) || !t.applyConstraints) return;
    var s = t.getSettings ? t.getSettings() : {};
    if (Math.min(s.width || 0, s.height || 0) === h) return;
    t.applyConstraints({ width: { ideal: Math.round(h * 16 / 9) }, height: { ideal: h } })
      .then(function () { applyQuality(c); }).catch(function () {});
  }

  function setQuality(c) {
    var bad = 0, good = 0, top = 0, n = 0;
    c.q = 1;
    applyQuality(c);
    clearInterval(c.qIv);
    c.qIv = setInterval(function () {
      if (call !== c || c.over) { clearInterval(c.qIv); return; }
      if (!c.camOn || c.sharing) { applyQuality(c); return; }
      c.pc.getStats().then(function (st) {
        var loss = 0, rtt = 0, free = 0;
        st.forEach(function (r) {
          if (r.type === "remote-inbound-rtp" && r.kind === "video") {
            loss = r.fractionLost || 0;
            rtt = r.roundTripTime || 0;
          }
          if (r.type === "candidate-pair" && r.nominated && r.state === "succeeded") free = r.availableOutgoingBitrate || 0;
        });
        n++;
        var weak = loss > 0.08 || rtt > 0.6 || (n > 3 && free > 0 && free < [2500000, 900000, 450000, 0][c.q]);
        var fine = loss < 0.03 && rtt < 0.35;
        var strong = loss < 0.01 && rtt < 0.2 && free > 3500000;
        bad = weak ? bad + 1 : 0;
        good = !weak && fine ? good + 1 : 0;
        top = strong ? top + 1 : 0;
        var old = c.q;
        if (bad >= 2 && c.q < 3) { c.q++; bad = 0; top = 0; }
        else if (c.q === 1 && top >= 5) { c.q = 0; top = 0; good = 0; }
        else if (c.q > 1 && good >= 5) { c.q--; good = 0; }
        if (old !== c.q) {
          if (c.q === 0) camRes(c, 1080);
          else if (old === 0) camRes(c, 720);
          setNote("Video: " + QN[c.q]);
        } else if (c.q === 0) {
          camRes(c, 1080);
        }
        applyQuality(c);
      }).catch(function () {});
    }, 4000);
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

  /* ---------- Effects: blur and backgrounds ---------- */
  var SEG = "https://cdn.jsdelivr.net/npm/@mediapipe/selfie_segmentation@0.1.1675465747/";
  var SPARK = '<path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/>';
  var FXN = ["Living room", "Home office", "Bright office", "Beach", "Bedroom", "Cafe", "Garden", "Grey wall"];
  var segP = null, seg = null, E = null, fxCssDone = false;

  function fxCss() {
    if (fxCssDone) return;
    fxCssDone = true;
    var s = el("style");
    s.textContent =
            "#mcCall .mc-ctl{max-width:440px;margin:0 auto;gap:clamp(6px,2.4vw,16px);padding-top:12px}" +
      "#mcCall .mc-b{font-size:clamp(10px,2.9vw,12px);gap:4px}" +
      "#mcCall .mc-b span{width:clamp(38px,11.5vw,50px);height:clamp(38px,11.5vw,50px)}" +
      "#mcCall .mc-b svg{width:50%;height:50%}" +
      "@media (max-width:340px){#mcCall .mc-b{font-size:0;gap:0}}" +
      ".mc-fx{position:absolute;z-index:8;left:0;right:0;bottom:0;background:rgba(18,26,22,.97);border-radius:18px 18px 0 0;padding:12px 14px calc(env(safe-area-inset-bottom,0px) + 14px);max-height:62%;overflow-y:auto;box-sizing:border-box;touch-action:pan-y}" +
      ".mc-fxh{display:flex;align-items:center;justify-content:space-between;font-size:16px;margin-bottom:10px}" +
      ".mc-fxh button{border:0;background:rgba(255,255,255,.18);color:#fff;width:34px;height:34px;border-radius:50%;font-size:16px}" +
      ".mc-fxr{display:flex;gap:8px;margin-bottom:12px}" +
      ".mc-fxr button{flex:1;padding:10px 0;border:2px solid transparent;border-radius:12px;background:rgba(255,255,255,.14);color:#fff;font-size:14px;font-weight:600;font-family:inherit}" +
      ".mc-fxg{display:grid;grid-template-columns:repeat(4,1fr);gap:8px}" +
      ".mc-th{border:2px solid transparent;border-radius:10px;font-size:10px;text-align:center;color:#ddd;padding-bottom:3px}" +
      ".mc-th i{display:block;aspect-ratio:1/1;border-radius:8px 8px 0 0;background:#333 center/cover no-repeat}" +
         ".mc-fxr button.on,.mc-th.on,.mc-fl button.on{border-color:#4caf7a}" +
      ".mc-fl{display:flex;gap:8px;overflow-x:auto;margin:6px 0 4px;padding-bottom:4px}" +
      ".mc-fl button{flex:none;padding:8px 14px;border:2px solid transparent;border-radius:20px;background:rgba(255,255,255,.14);color:#fff;font-size:13px;font-family:inherit}" +
         ".mc-sl{display:flex;align-items:center;gap:10px;margin-top:10px;font-size:13px}.mc-sl span{width:84px}.mc-sl input{flex:1}" +
      "#mcCall .mc-fx{left:50%;right:auto;transform:translateX(-50%);width:100%;max-width:440px;background:#fff;color:#1c2a21;border:1px solid #cfd4d1;border-bottom:0;box-shadow:0 -4px 20px rgba(0,0,0,.18)}" +
      "@media (min-width:600px){#mcCall .mc-fx{bottom:16px;border-bottom:1px solid #cfd4d1;border-radius:16px}}" +
      "#mcCall .mc-fxh button{background:#eef1ef;color:#1c2a21}" +
      "#mcCall .mc-rw{display:flex;gap:12px;overflow-x:auto;padding:2px 2px 8px;margin-bottom:6px}" +
      "#mcCall .mc-ci{flex:none;width:54px;text-align:center;font-size:11px;color:#1c2a21;cursor:pointer}" +
      "#mcCall .mc-ci b{display:flex;align-items:center;justify-content:center;width:46px;height:46px;margin:0 auto 4px;border-radius:50%;background:#eef1ef center/cover no-repeat;border:2px solid transparent;box-sizing:border-box}" +
      "#mcCall .mc-ci b svg{width:22px;height:22px}" +
      "#mcCall .mc-ci.on b{border-color:#0a9d12}" +
      "#mcCall .mc-fl button{background:#eef1ef;color:#1c2a21}" +
      "#mcCall .mc-fl button.on{background:#e4fbe4;border-color:#0a9d12;color:#0a5d10}" +
      "#mcCall .mc-sl,#mcCall .mc-fxs{color:#1c2a21}#mcCall .mc-fx input[type=range]{accent-color:#0a9d12}" +
      ".mc-fxs{display:none;align-items:center;gap:10px;margin-top:12px;font-size:13px}.mc-fxs input{flex:1}";
    document.head.appendChild(s);
  }

  function fxLoad() {
    if (seg) return Promise.resolve(seg);
    if (segP) return segP;
    segP = new Promise(function (ok, no) {
      function mk() {
        try {
          var s = new window.SelfieSegmentation({ locateFile: function (f) { return SEG + f; } });
          s.setOptions({ modelSelection: 0 });
          s.initialize().then(function () { seg = s; ok(s); }, no);
        } catch (e) { no(e); }
      }
      if (window.SelfieSegmentation) { mk(); return; }
      var sc = document.createElement("script");
      sc.src = SEG + "selfie_segmentation.js";
      sc.crossOrigin = "anonymous";
      sc.onload = mk;
      sc.onerror = function () { no(new Error("load")); };
      document.head.appendChild(sc);
    }).catch(function (e) { segP = null; throw e; });
    return segP;
  }

  function fxCover(x, m, w, h) {
    var sw = m.videoWidth || m.naturalWidth || m.width, sh = m.videoHeight || m.naturalHeight || m.height;
    if (!sw || !sh) return;
    var k = Math.max(w / sw, h / sh), dw = sw * k, dh = sh * k;
    x.drawImage(m, (w - dw) / 2, (h - dh) / 2, dw, dh);
  }

  function fxBg(e, img, w, h) {
    var x = e.ctx, c = e.c;
    if (c.fxMode === "blur") {
      var px = c.fxBlur || 14;
      if ("filter" in x) {
        x.filter = "blur(" + px + "px)";
        x.drawImage(img, -px, -px, w + 2 * px, h + 2 * px);
        x.filter = "none";
      } else {
        var s = e.small;
        s.width = Math.max(8, Math.round(w / (px + 2)));
        s.height = Math.max(8, Math.round(h / (px + 2)));
        s.getContext("2d").drawImage(img, 0, 0, s.width, s.height);
        x.imageSmoothingQuality = "high";
        x.drawImage(s, 0, 0, w, h);
      }
    } else if (c.fxEl) {
      fxCover(x, c.fxEl, w, h);
    } else {
      x.fillStyle = "#333";
      x.fillRect(0, 0, w, h);
    }
  }

  /* ---------- Face stickers ---------- */
  var FL = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14";
  var FLM = "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";
  // file, label, width (x face width), lift above forehead, on eyes
   var STK = [
    ["crown", "Crown", 0.95, 0],
    ["sunglasses", "Shades", 1.05, 0, true],
    ["glasses", "Glasses", 0.95, 0, true],
    ["dog-ears", "Dog", 1.5, -0.15],
    ["cat-ears", "Cat", 1.35, -0.35],
    ["bunny-ears", "Bunny", 1.2, -0.22],
    ["flower-crown", "Flowers", 1.45, -0.12],
    ["party-hat", "Hat", 0.8, 0.12]
  ];
  var face = null, faceP = null, stkImgs = {};

  function faceLoad() {
    if (face) return Promise.resolve(face);
    if (faceP) return faceP;
    faceP = import(FL + "/vision_bundle.mjs").then(function (m) {
      return m.FilesetResolver.forVisionTasks(FL + "/wasm").then(function (files) {
        function make(d) {
          return m.FaceLandmarker.createFromOptions(files, { baseOptions: { modelAssetPath: FLM, delegate: d }, runningMode: "VIDEO", numFaces: 1 });
        }
        return make("GPU").catch(function () { return make("CPU"); });
      });
    }).then(function (f) { face = f; return f; })
      .catch(function (x) { faceP = null; throw x; });
    return faceP;
  }

  function stkImg(n) {
    if (!stkImgs[n]) { stkImgs[n] = new Image(); stkImgs[n].src = "/stickers/" + n + ".png"; }
    return stkImgs[n];
  }

  function stkOff(c, msg) {
    c.fxStk = "none";
    setTimeout(function () {
      if (!fxAny(c)) fxStop(c, true);
      fxPaint();
      toast(msg);
    }, 0);
  }

  function stkDraw(e) {
    var c = e.c;
    e.stkMs = 0;
    var s = STK.filter(function (x) { return x[0] === c.fxStk; })[0];
    if (!s) { e.sm = null; return; }
    if (!face) {
      if (!e.fl) {
        e.fl = true;
        faceLoad().then(function () { e.fl = false; }, function () {
          e.fl = false;
          stkOff(c, "Could not load sticker. Check internet");
        });
      }
      return;
    }
    var t0 = performance.now(), r;
    try { r = face.detectForVideo(e.v, t0); } catch (x) { return; }
    e.stkMs = performance.now() - t0;
    e.sn = (e.sn || 0) + 1;
    if (e.sn > 5) e.sT = (e.sT || 0) + e.stkMs;
    if (e.sn >= 35) {
      var slow = e.sT / 30 > 120;
      e.sn = 5; e.sT = 0;
      if (slow) { stkOff(c, "Phone is too slow. Sticker turned off"); return; }
    }
    var l = r.faceLandmarks && r.faceLandmarks[0];
    var img = stkImg(s[0]);
    if (!l) { e.sm = null; return; }
    if (!img.complete || !img.naturalWidth) return;
    var o = e.octx, w = e.oc.width, h = e.oc.height;
    function P(i) { return { x: l[i].x * w, y: l[i].y * h }; }
    var a = P(33), b = P(263), top = P(10), L = P(234), R = P(454);
    var now = {
      x: s[4] ? (a.x + b.x) / 2 : top.x,
      y: s[4] ? (a.y + b.y) / 2 : top.y,
      a: Math.atan2(b.y - a.y, b.x - a.x),
      w: Math.hypot(R.x - L.x, R.y - L.y)
    };
    var p = e.sm;
    if (p) ["x", "y", "a", "w"].forEach(function (k) { now[k] = p[k] + (now[k] - p[k]) * 0.6; });
    e.sm = now;
    var sw = now.w * s[2], sh = sw * img.naturalHeight / img.naturalWidth;
    o.save();
    o.translate(now.x, now.y);
    o.rotate(now.a);
    o.drawImage(img, -sw / 2, s[4] ? -sh / 2 : -s[3] * now.w - sh, sw, sh);
    o.restore();
  }

  function stkPaint() {
    var c = call;
    if (!c || !ui || !ui.fx) return;
    ui.fx.querySelectorAll("[data-s]").forEach(function (k) { k.classList.toggle("on", k.getAttribute("data-s") === (c.fxStk || "none")); });
  }

  /* ---------- Emoji ---------- */
  var EMOJIS = ["❤️", "😂", "😍", "🥰", "👍", "👏", "🙏", "🔥", "🎉", "😮", "😢", "🌹"];
  var EMK = "mychat_call_anim";
  function emoAnim() { try { return localStorage.getItem(EMK) !== "0"; } catch (x) { return true; } }

  function emoShow(em, anim) {
    if (!ui || !em || em.length > 8) return;
    var box = el("div");
    box.style.cssText = "position:absolute;inset:0;overflow:hidden;pointer-events:none;z-index:9";
    ui.root.appendChild(box);
    var w = box.clientWidth, h = box.clientHeight;
    function T(x, y, k) { return "translate(" + x + "px," + y + "px) scale(" + k + ")"; }
    function put(size, x, y, frames, ms, delay) {
      var s = el("span");
      s.textContent = em;
      s.style.cssText = "position:absolute;line-height:1;font-size:" + size + "px;left:" + (x - size / 2) + "px;top:" + (y - size / 2) + "px";
      box.appendChild(s);
      s.animate(frames, { duration: ms, delay: delay || 0, easing: "ease-out", fill: "both" });
    }
    if (anim) {
      put(90, w / 2, h / 2, [{ transform: T(0, 0, 0) }, { transform: T(0, 0, 1.3), offset: 0.25 }, { transform: T(0, 0, 1), offset: 0.4 }, { transform: T(0, 0, 1), opacity: 1, offset: 0.75 }, { transform: T(0, 0, 1.4), opacity: 0 }], 1600);
      [[100, 32], [150, 24]].forEach(function (r) {
        for (var i = 0; i < 8; i++) {
          var a = i / 8 * 6.283;
          put(r[1], w / 2, h / 2, [{ transform: T(0, 0, 0.3), opacity: 0 }, { opacity: 1, offset: 0.1 }, { transform: T(Math.cos(a) * r[0], Math.sin(a) * r[0], 1), opacity: 0 }], 1100, 300);
        }
      });
    } else {
      put(56, w / 2, h - 40, [{ transform: T(0, 0, 0.8), opacity: 0 }, { opacity: 1, offset: 0.15 }, { opacity: 1, offset: 0.6 }, { transform: T(0, 40 - h / 2, 1), opacity: 0 }], 1800);
    }
    setTimeout(function () { box.remove(); }, 2000);
  }

  function emoPane(c) {
    var pane = el("div"), tg = el("button"), grid = el("div");
    tg.type = "button";
    tg.style.cssText = "border:0;border-radius:16px;padding:6px 14px;margin-bottom:8px;font-weight:600;font-family:inherit";
    function paint() {
      var on = emoAnim();
      tg.textContent = on ? "Animation: ON" : "Animation: OFF";
      tg.style.background = on ? "#0a9d12" : "#eef1ef";
      tg.style.color = on ? "#fff" : "#1c2a21";
    }
    tg.onclick = function () {
      try { localStorage.setItem(EMK, emoAnim() ? "0" : "1"); } catch (x) {}
      paint();
    };
    paint();
    grid.style.cssText = "display:grid;grid-template-columns:repeat(6,1fr);gap:6px";
    EMOJIS.forEach(function (em) {
      var b = el("button");
      b.type = "button";
      b.textContent = em;
      b.style.cssText = "border:0;background:none;font-size:28px;padding:4px 0;cursor:pointer";
      b.onclick = function () {
        var a = emoAnim();
        emoShow(em, a);
        sig(c, { t: "emoji", e: em, a: a });
      };
      grid.appendChild(b);
    });
    pane.appendChild(tg);
    pane.appendChild(grid);
    return pane;
  }

  function fxTabs(p, c) {
    var g = p.querySelector(".mc-rw"), fl = p.querySelector(".mc-fl"), blur = p.querySelector(".mc-fxs");
    var sliders = Array.prototype.slice.call(p.querySelectorAll(".mc-sl"));
    fl.previousSibling.remove();
    var bar = el("div", "mc-fl");
    var bg = el("div"), flt = el("div"), stk = el("div");
    bg.appendChild(g); bg.appendChild(blur);
    flt.appendChild(fl);
    sliders.forEach(function (x) { flt.appendChild(x); });
    var row = el("div", "mc-rw");
    [["none", "None"]].concat(STK).forEach(function (d) {
      var t = el("div", "mc-ci", "<b></b>" + d[1]);
      t.setAttribute("data-s", d[0]);
      var dot = t.firstChild;
      if (d[0] === "none") dot.innerHTML = ic('<circle cx="12" cy="12" r="10"/><line x1="4.9" y1="4.9" x2="19.1" y2="19.1"/>');
      else {
        dot.style.backgroundImage = 'url("/stickers/' + d[0] + '.png")';
        dot.style.backgroundSize = "80% auto";
      }
      t.onclick = function () {
        if (d[0] !== "none" && !face) toast("Loading sticker...");
        c.fxStk = d[0];
        fxApply(c);
        stkPaint();
      };
      row.appendChild(t);
    });
    stk.appendChild(row);
    var panes = { bg: bg, flt: flt, stk: stk, emo: emoPane(c) };
    function show(k) {
      c.fxTab = k;
      Object.keys(panes).forEach(function (n) { panes[n].style.display = n === k ? "block" : "none"; });
      bar.querySelectorAll("[data-t]").forEach(function (b) { b.classList.toggle("on", b.getAttribute("data-t") === k); });
    }
    [["bg", "Background"], ["flt", "Filters"], ["stk", "Stickers"], ["emo", "Emoji"]].forEach(function (d) {
      var b = el("button", "", d[1]);
      b.type = "button";
          b.setAttribute("data-t", d[0]);
      b.onclick = function () { show(d[0]); };
      bar.appendChild(b);
    });
    p.appendChild(bar);
     p.appendChild(bg); p.appendChild(flt); p.appendChild(stk); p.appendChild(panes.emo);
    show(c.fxTab || "bg");
  }

  function fxDraw(e, r) {
    if (!e.on || !fxSeg(e.c)) return;
    var x = e.ctx, w = e.cv.width, h = e.cv.height;
    x.save();
    x.clearRect(0, 0, w, h);
    var f = "filter" in x;
    if (f) x.filter = "blur(2px)";
    x.drawImage(r.segmentationMask, 0, 0, w, h);
    if (f) x.filter = "none";
    x.globalCompositeOperation = "source-in";
    x.drawImage(r.image, 0, 0, w, h);
    x.globalCompositeOperation = "destination-over";
      fxBg(e, r.image, w, h);
    x.restore();
    fxFin(e, e.cv);
  }

  var FLT = { warm: "sepia(0.25) saturate(1.2) hue-rotate(-10deg)", cool: "saturate(1.1) hue-rotate(12deg)", bw: "grayscale(1) contrast(1.1)", vintage: "sepia(0.55) contrast(0.95) saturate(0.9)", vivid: "saturate(1.5) contrast(1.1)" };
  function fxSeg(c) { return !!c.fxMode && c.fxMode !== "none"; }
  function fxAny(c) {
    return fxSeg(c) || (!!c.fxStk && c.fxStk !== "none") || (!!c.fxFilter && c.fxFilter !== "none") || (c.fxSmooth > 0) || (c.fxBright != null && c.fxBright !== 50);
  }
  function fxFilt(c) {
    var s = FLT[c.fxFilter] || "";
    var b = c.fxBright == null ? 50 : c.fxBright;
    if (b !== 50) s += (s ? " " : "") + "brightness(" + (0.7 + b * 0.006).toFixed(2) + ")";
    return s;
  }
  // last step: filter, smooth skin, brightness, then send
  function fxFin(e, src) {
    var c = e.c, o = e.octx, w = e.oc.width, h = e.oc.height;
    var f = fxFilt(c), ok = "filter" in o;
    o.save();
    o.clearRect(0, 0, w, h);
    if (ok && f) o.filter = f;
    o.drawImage(src, 0, 0, w, h);
    if (ok && c.fxSmooth > 0) {
      o.globalAlpha = Math.min(0.7, c.fxSmooth / 100 * 0.7);
      o.filter = (f ? f + " " : "") + "blur(3px)";
         o.drawImage(src, 0, 0, w, h);
    }
    o.restore();
    stkDraw(e);
  }

  function swapTrack(c, from, to) {
    try { c.local.removeTrack(from); } catch (x) {}
    c.local.addTrack(to);
    if (ui) { ui.lv.srcObject = null; ui.lv.srcObject = c.local; }
    if (c.vSender) c.vSender.replaceTrack(to).catch(function () {});
  }

  // start the effect on a camera track, gives back the track to send
  function fxStart(c, raw) {
    var st = raw.getSettings ? raw.getSettings() : {};
    var w = st.width || 640, h = st.height || 480;
    var k = Math.min(1, 1280 / Math.max(w, h));
    w = Math.round(w * k); h = Math.round(h * k);
    var v = document.createElement("video");
    v.muted = true; v.autoplay = true; v.setAttribute("playsinline", "");
    v.style.cssText = "position:fixed;left:0;top:0;width:2px;height:2px;opacity:0;pointer-events:none";
    v.srcObject = new MediaStream([raw]);
    document.body.appendChild(v);
    v.play().catch(function () {});
    var cv = document.createElement("canvas");
    cv.width = w; cv.height = h;
    var oc = document.createElement("canvas");
    oc.width = w; oc.height = h;
    var e = { c: c, raw: raw, v: v, cv: cv, ctx: cv.getContext("2d"), oc: oc, octx: oc.getContext("2d"), small: document.createElement("canvas"), out: oc.captureStream(30).getVideoTracks()[0], on: true, n: 0, t: 0, hook: false, ld: false };
    E = e;
    (function step() {
      if (!e.on) return;
      if (v.readyState < 2) { setTimeout(step, 50); return; }
      if (!fxSeg(e.c) || !seg) {
        if (fxSeg(e.c) && !e.ld) {
          e.ld = true;
          fxLoad().catch(function () { e.ld = false; e.c.fxMode = "none"; fxPaint(); toast("Could not load effect. Check internet"); });
        }
        fxFin(e, v);
        setTimeout(step, 33);
        return;
      }
      if (!e.hook) { e.hook = true; seg.onResults(function (r) { fxDraw(e, r); }); }
      var t0 = performance.now();
      seg.send({ image: v }).then(function () {
        if (!e.on) return;
            e.t += performance.now() - t0 - (e.stkMs || 0);
        e.n++;
        if (e.n >= 40) {
                  if (e.t / e.n > 220) { fxSlow(e.c); if (e.on) setTimeout(step, 0); return; }
          e.t = 0; e.n = 0;
        }
        setTimeout(step, 0);
      }).catch(function () { if (e.on) setTimeout(step, 100); });
    })();
    return e.out;
  }

  function fxWrap(c, t) {
     if (!fxAny(c)) return t;
    return fxStart(c, t);
  }

  // keep = true: camera stays on, plain. keep = false: camera stops too
  function fxStop(c, keep) {
    var e = E;
    if (!e || e.c !== c) return;
    E = null;
    e.on = false;
    try { if (seg) seg.onResults(function () {}); } catch (x) {}
    try { e.v.srcObject = null; e.v.remove(); } catch (x) {}
    if (keep && !c.over) swapTrack(c, e.out, e.raw);
    else { try { c.local.removeTrack(e.out); } catch (x) {} try { e.raw.stop(); } catch (x) {} }
    try { e.out.stop(); } catch (x) {}
  }

  function fxClearBg(c) {
    var m = c.fxEl;
    if (m && m.pause) { try { m.pause(); m.removeAttribute("src"); } catch (x) {} }
    if (c.fxUrl) { try { URL.revokeObjectURL(c.fxUrl); } catch (x) {} }
    c.fxEl = null; c.fxUrl = null;
  }
  function fxEnd(c) { fxStop(c, false); fxClearBg(c); }

  function fxSlow(c) {
    c.fxMode = "none";
    if (!fxAny(c)) fxStop(c, true);
    fxPaint();
    toast("Phone is too slow. Background effect turned off");
  }

  function fxApply(c) {
    if (!fxAny(c)) { fxStop(c, true); return; }
    if (!c.camOn) {
      c.fxMode = "none"; c.fxFilter = "none"; c.fxSmooth = 0; c.fxBright = 50; c.fxStk = "none";
      fxPaint();
      toast("Turn the camera on first");
      return;
    }
    if (E && E.c === c) return;
    function go() {
      if (call !== c || c.over || !c.camOn || !fxAny(c) || (E && E.c === c)) return;
      var raw = c.local.getVideoTracks()[0];
      if (!raw) return;
      swapTrack(c, raw, fxStart(c, raw));
    }
    if (fxSeg(c)) {
      toast("Loading effect...");
      fxLoad().then(go).catch(function () {
        c.fxMode = "none";
        fxPaint();
        toast("Could not load effect. Check internet");
        if (fxAny(c)) go();
      });
    } else {
      go();
    }
  }

  function fxPick(c, i) {
    var port = window.innerHeight > window.innerWidth, tried = false;
    var im = new Image();
    im.onload = function () {
      if (call !== c || c.over) return;
      fxClearBg(c);
      c.fxEl = im; c.fxIdx = i; c.fxMode = "img";
      fxApply(c); fxPaint();
    };
    im.onerror = function () {
      if (port && !tried) { tried = true; im.src = "/bg/bg" + i + ".jpg"; }
      else toast("Picture not found");
    };
    im.src = "/bg/bg" + i + (port ? "v" : "") + ".jpg";
  }

  function fxGallery(c) {
    var f = document.createElement("input");
    f.type = "file";
    f.accept = "image/*,video/*";
    f.onchange = function () {
      var file = f.files[0];
      if (!file) return;
      var u = URL.createObjectURL(file), m;
      function ready() {
        if (call !== c || c.over) { URL.revokeObjectURL(u); return; }
        fxClearBg(c);
        c.fxEl = m; c.fxUrl = u; c.fxMode = "gal";
        fxApply(c); fxPaint();
      }
      function bad() { URL.revokeObjectURL(u); toast("Cannot open this file"); }
      if (/^video\//.test(file.type)) {
        m = document.createElement("video");
        m.muted = true; m.loop = true; m.autoplay = true; m.setAttribute("playsinline", "");
        m.onloadeddata = ready; m.onerror = bad;
        m.src = u;
        m.play().catch(function () {});
      } else {
        m = new Image();
        m.onload = ready; m.onerror = bad;
        m.src = u;
      }
    };
    f.click();
  }

  function fxPaint() {
    var c = call;
    if (!c || !ui || !ui.fx) return;
    var m = c.fxMode || "none";
    var key = m === "img" ? "i" + c.fxIdx : m;
    ui.fx.querySelectorAll("[data-k]").forEach(function (k) { k.classList.toggle("on", k.getAttribute("data-k") === key); });
    var sl = ui.fx.querySelector("[data-sl]");
     if (sl) sl.style.display = m === "blur" ? "flex" : "none";
      ui.fx.querySelectorAll("[data-f]").forEach(function (k) { k.classList.toggle("on", k.getAttribute("data-f") === (c.fxFilter || "none")); });
    stkPaint();
  }

  function openFx() {
    var c = call;
    if (!c || !ui) return;
    fxCss();
    var old = ui.root.querySelector(".mc-fx");
    if (old) { old.remove(); ui.fx = null; return; }
    c.fxBlur = c.fxBlur || 14;
    var p = el("div", "mc-fx");
    p.addEventListener("wheel", function (e) { e.stopPropagation(); });
    var h = el("div", "mc-fxh", "<b>Effects</b>");
    var x = el("button", "", "\u2715");
    x.type = "button";
    x.onclick = function () { p.remove(); if (ui) ui.fx = null; };
    h.appendChild(x);
    p.appendChild(h);
       var g = el("div", "mc-rw");
    function ci(key, label, inner, fn) {
      var t = el("div", "mc-ci", "<b>" + (inner || "") + "</b>" + label);
      t.setAttribute("data-k", key);
      t.onclick = fn;
      g.appendChild(t);
      return t;
    }
    ci("none", "None", ic('<circle cx="12" cy="12" r="10"/><line x1="4.9" y1="4.9" x2="19.1" y2="19.1"/>'), function () { c.fxMode = "none"; fxApply(c); fxPaint(); });
    ci("blur", "Blur", ic('<path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z"/>'), function () { c.fxMode = "blur"; fxApply(c); fxPaint(); });
    ci("gal", "Gallery", ic('<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/>'), function () { fxGallery(c); });
    FXN.forEach(function (n, i) {
      var t = ci("i" + (i + 1), n.split(" ")[0], "", function () { fxPick(c, i + 1); });
      t.firstChild.style.backgroundImage = 'url("/bg/bg' + (i + 1) + '.jpg")';
    });
    p.appendChild(g);
    p.appendChild(el("div", "mc-fxh", "<b style='margin-top:14px'>Filters</b>"));
    var fl = el("div", "mc-fl");
    [["none", "Original"], ["warm", "Warm"], ["cool", "Cool"], ["bw", "B&W"], ["vintage", "Vintage"], ["vivid", "Vivid"]].forEach(function (d) {
      var b = el("button", "", d[1]);
      b.type = "button";
      b.setAttribute("data-f", d[0]);
      b.onclick = function () { c.fxFilter = d[0]; fxApply(c); fxPaint(); };
      fl.appendChild(b);
    });
    p.appendChild(fl);
    function slider(label, key, def) {
      var row = el("div", "mc-sl", "<span>" + label + "</span>");
      var r2 = el("input");
      r2.type = "range"; r2.min = 0; r2.max = 100;
      r2.value = c[key] == null ? def : c[key];
      r2.oninput = function () { c[key] = +r2.value; fxApply(c); };
      row.appendChild(r2);
      p.appendChild(row);
    }
    slider("Smooth skin", "fxSmooth", 0);
    slider("Brightness", "fxBright", 50);
    var s = el("div", "mc-fxs", "<span>Blur</span>");
    s.setAttribute("data-sl", "1");
    var rg = el("input");
    rg.type = "range"; rg.min = 4; rg.max = 30; rg.value = c.fxBlur;
    rg.oninput = function () { c.fxBlur = +rg.value; };
    s.appendChild(rg);
    p.appendChild(s);
    fxTabs(p, c);
    ui.fx = p;
    ui.root.appendChild(p);
    fxPaint();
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
    fxStop(c, false);     var old = c.local.getVideoTracks()[0];
    if (old) { old.stop(); c.local.removeTrack(old); }
       navigator.mediaDevices.getUserMedia({ video: { facingMode: facing || c.facing, width: { ideal: 1280 }, height: { ideal: 720 } } })
          .then(function (s) {
        var t = s.getVideoTracks()[0];
        if (!t || call !== c || c.over) { stopStream(s); return; }
              t = fxWrap(c, t);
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
    if (call && call.sharing) { stopShare(call, true); return; }
    var c = call;
    if (!c || !c.local) return;
    if (c.camOn) {
      var t = c.local.getVideoTracks()[0];
          fxStop(c, false);
      t = c.local.getVideoTracks()[0];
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

  function shareNative() {
    var C = window.Capacitor;
    return C && C.Plugins && C.Plugins.ScreenShareNative ? C.Plugins.ScreenShareNative : null;
  }

  function shareClean(c) {
    var t = c.shareTrack;
    c.shareTrack = null;
    if (t) { t.onended = null; try { t.stop(); } catch (e) {} }
    clearInterval(c.shareIv);
    c.shareIv = null;
    if (c.shareNat) {
      var P = shareNative();
      if (P) { try { var r = P.stop(); if (r && r.catch) r.catch(function () {}); } catch (e) {} }
      (c.shareHandles || []).forEach(function (h) { try { h.remove(); } catch (e) {} });
    }
    c.shareHandles = [];
    c.shareNat = false;
  }

  function stopShare(c, cam) {
    if (!c || !c.sharing) return;
    c.sharing = false;
    shareClean(c);
    if (cam) {
      startCam(c);
    } else {
      if (c.vSender) c.vSender.replaceTrack(null).catch(function () {});
      sendState(c);
      updateUI();
    }
  }

  function beginShare(c, t) {
    if (call !== c || c.over) { try { t.stop(); } catch (e) {} shareClean(c); return; }
    c.camBefore = c.camOn;
    fxStop(c, false);
    var old = c.local.getVideoTracks()[0];
    if (old) { old.stop(); c.local.removeTrack(old); }
    c.camOn = false;
    try { t.contentHint = "detail"; } catch (e) {}
    c.shareTrack = t;
    c.sharing = true;
    c.videoMode = true;
    t.onended = function () { if (c.sharing && c.shareTrack === t) stopShare(c, c.camBefore); };
    return c.vSender.replaceTrack(t).then(function () { sendState(c); updateUI(); if (c.shareNat) ctlAsk(c); });
  }

  function startNative(c, P) {
    var cv = document.createElement("canvas");
    var x = cv.getContext("2d");
    var img = new Image();
    var busy = false;
    cv.width = 720; cv.height = 1280;
    x.fillStyle = "#000";
    x.fillRect(0, 0, cv.width, cv.height);
    function draw() {
      if (!img.naturalWidth) return;
      if (cv.width !== img.naturalWidth || cv.height !== img.naturalHeight) {
        cv.width = img.naturalWidth;
        cv.height = img.naturalHeight;
      }
      x.drawImage(img, 0, 0);
    }
    img.onload = function () { busy = false; draw(); };
    img.onerror = function () { busy = false; };
    function got(d) {
      if (!c.shareNat || busy || !d || !d.data) return;
      busy = true;
      img.src = "data:image/jpeg;base64," + d.data;
    }
    function keep(p) {
      return Promise.resolve(p).then(function (h) { if (h) c.shareHandles.push(h); });
    }
    c.shareNat = true;
    c.shareHandles = [];
    var t = cv.captureStream(10).getVideoTracks()[0];
    c.shareIv = setInterval(draw, 700);
    return Promise.all([
      keep(P.addListener("frame", got)),
      keep(P.addListener("stopped", function () { if (c.sharing && c.shareNat) stopShare(c, c.camBefore); }))
    ]).then(function () { return P.start({ width: 720, fps: 8 }); }).then(function () { return t; });
  }

  function toggleShare() {
    var c = call;
    if (!c || !c.local || c.over) return;
    if (c.sharing) { stopShare(c, c.camBefore); return; }
    if (c.shareBusy) return;
    if (!c.t0 || !c.vSender) { toast("Wait until the call is connected"); return; }
    var end = function () { c.shareBusy = false; };
    var P = shareNative();
    if (P) {
      c.shareBusy = true;
      startNative(c, P).then(function (t) { return beginShare(c, t); })
        .catch(function () { shareClean(c); toast("Screen share was not started"); })
        .then(end);
      return;
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) {
      toast("Screen share is not supported in this browser");
      return;
    }
    c.shareBusy = true;
    navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 15, max: 30 } }, audio: false }).then(function (s) {
      var t = s.getVideoTracks()[0];
      if (!t || call !== c || c.over) { stopStream(s); return; }
      return beginShare(c, t);
    }).catch(function () { toast("Screen share was not started"); }).then(end);
  }

   function toggleSpeaker() {
    if (!ui || !ui.ra.setSinkId || !navigator.mediaDevices.enumerateDevices) {
      toast("Speaker switch is not supported in this browser");
      return;
    }
    navigator.mediaDevices.enumerateDevices().then(function (list) {
      var outs = list.filter(function (d) { return d.kind === "audiooutput"; });
      if (outs.length < 2) { toast("Speaker switch is not supported on this phone in the browser"); return; }
      call.spk = (call.spk + 1) % outs.length;
      return ui.ra.setSinkId(outs[call.spk].deviceId).then(function () {
        toast("Sound: " + (outs[call.spk].label || "device " + (call.spk + 1)));
      });
    }).catch(function () { toast("Could not change the speaker"); });
  }
  var ROT = '<polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/>';
  function rotateView() {
    var c = call;
    if (!c || !c.remoteShare) return;
    c.rot = ((c.rot || 0) + 90) % 360;
    updateUI();
  }
  (function () {
    var s = document.createElement("style");
    s.textContent =
      "#mcCall.mc-r90:not(.mc-mini) #mcRV,#mcCall.mc-r270:not(.mc-mini) #mcRV{inset:auto;left:50%;top:50%;width:100vh;height:100vw}" +
      "#mcCall.mc-r90:not(.mc-mini) #mcRV{transform:translate(-50%,-50%) rotate(90deg)}" +
      "#mcCall.mc-r270:not(.mc-mini) #mcRV{transform:translate(-50%,-50%) rotate(270deg)}" +
      "#mcCall.mc-r180:not(.mc-mini) #mcRV{transform:rotate(180deg)}" +
      ".mc-tags{top:calc(env(safe-area-inset-top,0px) + 126px)}" +
      ".mc-mn{display:none;position:absolute;inset:0;z-index:12}" +
      ".mc-mini .mc-mn{display:none!important}" +
      ".mc-pn{position:absolute;right:12px;bottom:calc(env(safe-area-inset-bottom,0px) + 118px);min-width:190px;background:#fff;color:#1c2a21;border-radius:14px;box-shadow:0 4px 20px rgba(0,0,0,.35);overflow:hidden}" +
      ".mc-mi{display:flex;align-items:center;gap:12px;width:100%;padding:12px 16px;border:0;background:none;color:#1c2a21;font-size:15px;font-family:inherit;cursor:pointer;text-align:left}" +
      ".mc-mi+.mc-mi{border-top:1px solid #e6ebe8}" +
      ".mc-mi svg{width:22px;height:22px;flex:none}" +
      ".mc-mi.on{background:#e4fbe4;color:#0a5d10;font-weight:600}";
    document.head.appendChild(s);
  })();
  var CURS = '<path d="M3 3l7 17 2.5-7.5L20 10z"/>';

  function ctlBox(msg, btns) {
    if (!ui) return;
    var old = ui.root.querySelector(".mc-cb");
    if (old) old.remove();
    if (!msg) return;
    var b = el("div", "mc-cb");
    b.style.cssText = "position:absolute;z-index:10;left:12px;right:12px;top:calc(env(safe-area-inset-top,0px) + 70px);background:rgba(20,28,24,.96);color:#fff;border-radius:14px;padding:12px;text-align:center;font-size:14px";
    var t = el("div");
    t.textContent = msg;
    b.appendChild(t);
    var row = el("div");
    row.style.cssText = "display:flex;gap:10px;justify-content:center;margin-top:10px";
    btns.forEach(function (d) {
      var x = el("button", "", d[0]);
      x.type = "button";
      x.style.cssText = "border:0;border-radius:18px;padding:8px 18px;font-size:14px;font-family:inherit;color:#fff;background:" + d[2];
      x.onclick = function (e) { e.stopPropagation(); d[1](); };
      row.appendChild(x);
    });
    b.appendChild(row);
    ui.root.appendChild(b);
  }

  // B taps the Control button: ask, or stop
  function toggleCtl() {
    var c = call;
    if (!c || !c.remoteShare) return;
    if (c.ctlOn) {
      c.ctlOn = false;
      sig(c, { t: "ctl", a: "stop" });
      toast("Control stopped");
      updateUI();
      return;
    }
    if (c.ctlReq) return;
    c.ctlReq = true;
    sig(c, { t: "ctl", a: "req" });
    toast("Request sent. Waiting for answer");
    setTimeout(function () { c.ctlReq = false; }, 20000);
  }
  function ctlAsk(c) {
    if (call !== c || !c.sharing || c.ctlAllowed || !ui) return;
    c.ctlAgain = false;
    ui.root.classList.remove("mc-mini");
    ctlBox("Allow " + (c.name || "the other person") + " to control your screen?", [
      ["Decline", function () { ctlBox(""); sig(c, { t: "ctl", a: "no" }); }, "#e5484d"],
      ["Accept", function () { if (c.sharing) ctlAccept(c); else ctlBox(""); }, "#2fbf6b"]
    ]);
  }
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "visible" && call && call.ctlAgain) ctlAsk(call);
  });
  // A allows: check the Android setting first
  function ctlAccept(c) {
    var P = shareNative();
    if (!P || !P.isControlOn) { ctlBox(""); sig(c, { t: "ctl", a: "no", r: "na" }); return; }
    P.isControlOn().then(function (r) {
      if (r && r.on) {
        c.ctlAllowed = true;
        sig(c, { t: "ctl", a: "ok" });
        ctlBox("Remote control is ON", [["Stop control", function () {
          c.ctlAllowed = false;
          ctlBox("");
          sig(c, { t: "ctl", a: "stop" });
          updateUI();
        }, "#e5484d"]]);
        updateUI();
      } else {
        ctlBox("");
        sig(c, { t: "ctl", a: "no", r: "setup" });
               c.ctlAgain = true;
        toast("Turn on MyChat in Accessibility, then come back");
        P.openSettings().catch(function () {});
      }
    }).catch(function () { ctlBox(""); sig(c, { t: "ctl", a: "no" }); });
  }

  function ctlDo(c, m) {
    if (!c.ctlAllowed || !c.sharing) return;
    var P = shareNative();
    if (!P) return;
    var n = function (v) { v = Number(v); return isFinite(v) ? Math.max(0, Math.min(1, v)) : 0; };
    try {
      if (m.a === "tap") {
        P.tap({ x: n(m.x), y: n(m.y), d: Math.max(50, Math.min(1000, Number(m.d) || 50)) }).catch(function () {});
      } else {
        P.swipe({ x1: n(m.x1), y1: n(m.y1), x2: n(m.x2), y2: n(m.y2), d: Math.max(80, Math.min(3000, Number(m.d) || 300)) }).catch(function () {});
      }
    } catch (e) {}
  }

  function onCtl(c, m) {
    if (m.a === "req") {
      if (!c.sharing || !c.shareNat) { sig(c, { t: "ctl", a: "no", r: "na" }); return; }
      ctlBox((c.name || "The other person") + " wants to control your screen", [
        ["Decline", function () { ctlBox(""); sig(c, { t: "ctl", a: "no" }); }, "#e5484d"],
        ["Accept", function () { ctlAccept(c); }, "#2fbf6b"]
      ]);
    } else if (m.a === "ok") {
      c.ctlReq = false;
      c.ctlOn = true;
      c.rot = 0;
      toast("You can control the screen now");
      updateUI();
    } else if (m.a === "no") {
      c.ctlReq = false;
      c.ctlOn = false;
      toast(m.r === "setup" ? "They must turn on Accessibility first. Ask again after that"
        : m.r === "na" ? "Only the Android app screen can be controlled" : "Request declined");
      updateUI();
    } else if (m.a === "stop") {
      c.ctlOn = false;
      c.ctlAllowed = false;
      ctlBox("");
      toast("Control stopped");
      updateUI();
    } else if (m.a === "tap" || m.a === "swipe") {
      ctlDo(c, m);
    }
  }

  // B touches the shared screen: send tap or swipe to A
  (function () {
    var g = null;
    function map(e, clamp) {
      var c = call;
      if (!c || !c.ctlOn || !ui || !ui.root.contains(e.target)) return null;
      if (e.target.closest && e.target.closest(".mc-ctl,.mc-min,.mc-fx,.mc-cb,.mc-mn")) return null;
      var v = ui.rv, r = v.getBoundingClientRect(), vw = v.videoWidth, vh = v.videoHeight;
      if (!vw || !vh) return null;
      var k = Math.min(r.width / vw, r.height / vh), dw = vw * k, dh = vh * k;
      var x = (e.clientX - (r.left + (r.width - dw) / 2)) / dw;
      var y = (e.clientY - (r.top + (r.height - dh) / 2)) / dh;
      if (clamp) return { x: Math.max(0, Math.min(1, x)), y: Math.max(0, Math.min(1, y)) };
      return x < 0 || x > 1 || y < 0 || y > 1 ? null : { x: x, y: y };
    }
    document.addEventListener("pointerdown", function (e) {
      var p = map(e, false);
      g = p && e.isPrimary ? { x: p.x, y: p.y, t: Date.now(), id: e.pointerId } : null;
    }, true);
    document.addEventListener("pointerup", function (e) {
      if (!g || g.id !== e.pointerId) return;
      var s = g;
      g = null;
      var p = map(e, true), c = call;
      if (!p || !c || !c.ctlOn) return;
      var ms = Date.now() - s.t;
      if (Math.hypot(p.x - s.x, p.y - s.y) < 0.02) {
        sig(c, { t: "ctl", a: "tap", x: s.x, y: s.y, d: ms > 500 ? 700 : 50 });
      } else {
        sig(c, { t: "ctl", a: "swipe", x1: s.x, y1: s.y, x2: p.x, y2: p.y, d: Math.max(80, Math.min(1500, ms)) });
      }
    }, true);
    document.addEventListener("pointercancel", function () { g = null; }, true);
  })();
  function openCallUI() {
    if (ui) return;
    injectCss();
    var c = call;
    var r = el("div");
      r.id = "mcCall";
    hideWait();
    r.innerHTML =
     '<audio id="mcRA" autoplay></audio>' +
      '<video id="mcRV" autoplay muted playsinline></video>' +
     '<div class="mc-top"><div class="mc-name"></div><div class="mc-st"></div><div class="mc-note"></div><div class="mc-dbg" style="font-size:11px;padding:4px 12px;word-break:break-all"></div></div>' +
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
     root: r, rv: r.querySelector("#mcRV"), ra: r.querySelector("#mcRA"), lv: r.querySelector("#mcLV"),
   st: r.querySelector(".mc-st"), note: r.querySelector(".mc-note"), dbg: r.querySelector(".mc-dbg"),
      tags: r.querySelector(".mc-tags"), ctl: r.querySelector(".mc-ctl"),
      mode: null, btn: {}
    };
    ui.lv.srcObject = c.local;
    setupMoves(r);
  r.addEventListener("click", function () { try { ui.rv.play().catch(function () {}); ui.ra.play().catch(function () {}); } catch (e) {} });
    // Back button asks "End call?"
    try { history.pushState({ mc: 1 }, ""); pushed = true; } catch (e) {}
    updateUI();
  }

function buildCtl() {
    var c = call;
    ui.ctl.innerHTML = "";
    ui.btn = {};
    ui.mode = c.videoMode;
    fxCss();
    var oldMn = ui.root.querySelector(".mc-mn");
    if (oldMn) oldMn.remove();
    var DOTS = '<circle cx="12" cy="5" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="12" cy="19" r="1.5"/>';
    var mn = el("div", "mc-mn");
    var pn = el("div", "mc-pn");
    mn.appendChild(pn);
    mn.onclick = function (e) { e.stopPropagation(); mn.style.display = "none"; };
    var top = c.videoMode
      ? [["mic", MIC, "Mute", toggleMic], ["cam", VID, "Camera", toggleCam]]
      : [["mic", MIC, "Mute", toggleMic], ["vid", VID, "Video", toggleCam]];
       top.push(["end", PHONE, "End", endCall]);
    top.push(["more", DOTS, "More", function () { mn.style.display = mn.style.display === "block" ? "none" : "block"; }]);
    var more = c.videoMode
      ? [["flip", FLIP, "Flip", flipCam], ["fx", SPARK, "Effects", openFx], ["share", SHARE, "Share", toggleShare], ["rot", ROT, "Rotate", rotateView], ["ctl", CURS, "Control", toggleCtl]]
      : [["spk", SPK, "Speaker", toggleSpeaker], ["share", SHARE, "Share", toggleShare], ["rot", ROT, "Rotate", rotateView], ["ctl", CURS, "Control", toggleCtl]];
    top.forEach(function (d) {
      var b = el("button", "mc-b" + (d[0] === "end" ? " end" : ""), "<span>" + ic(d[1]) + "</span>" + d[2]);
      b.type = "button";
      b.setAttribute("aria-label", d[2]);
      b.onclick = d[3];
      ui.ctl.appendChild(b);
      ui.btn[d[0]] = b;
    });
    more.forEach(function (d) {
      var b = el("button", "mc-mi", ic(d[1]) + "<span>" + d[2] + "</span>");
      b.type = "button";
      b.onclick = function (e) { e.stopPropagation(); mn.style.display = "none"; d[3](); };
      pn.appendChild(b);
      ui.btn[d[0]] = b;
    });
    ui.root.appendChild(mn);
  }

  function buildCtlOld() {
    var c = call;
    ui.ctl.innerHTML = "";
    ui.btn = {};
      ui.mode = c.videoMode;
    fxCss();
    ui.ctl.classList.toggle("five", !!c.videoMode);
    var defs = c.videoMode
      ? [["mic", MIC, "Mute", toggleMic], ["cam", VID, "Camera", toggleCam], ["flip", FLIP, "Flip", flipCam], ["fx", SPARK, "Effects", openFx], ["share", SHARE, "Share", toggleShare], ["rot", ROT, "Rotate", rotateView], ["ctl", CURS, "Control", toggleCtl], ["end", PHONE, "End", endCall]]
      : [["mic", MIC, "Mute", toggleMic], ["spk", SPK, "Speaker", toggleSpeaker], ["vid", VID, "Video", toggleCam], ["share", SHARE, "Share", toggleShare], ["rot", ROT, "Rotate", rotateView], ["ctl", CURS, "Control", toggleCtl], ["end", PHONE, "End", endCall]];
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
   cl.toggle("mc-mirror", c.facing === "user" && !c.sharing);
   cl.toggle("mc-share", !!c.remoteShare);
if (!c.remoteShare) c.rot = 0;
cl.toggle("mc-r90", c.rot === 90);
cl.toggle("mc-r180", c.rot === 180);
cl.toggle("mc-r270", c.rot === 270);
if (ui.btn.rot) ui.btn.rot.style.display = c.remoteShare && !c.ctlOn ? "" : "none";
if (!c.remoteShare) { c.ctlOn = false; c.ctlReq = false; }
if (!c.sharing && c.ctlAllowed) { c.ctlAllowed = false; ctlBox(""); }
if (ui.btn.ctl) {
  ui.btn.ctl.style.display = c.remoteShare ? "" : "none";
  ui.btn.ctl.classList.toggle("on", !!c.ctlOn);
}
       cl.toggle("mc-up", !!c.t0);
        if (cl.contains("mc-swap") && !(c.remoteCam && c.camOn)) { cl.remove("mc-swap"); resetPos(ui.root); }
    showCtl();
    if (ui.btn.mic) ui.btn.mic.classList.toggle("on", !c.micOn);
      if (ui.btn.cam) ui.btn.cam.classList.toggle("on", !c.camOn);
    if (ui.btn.share) ui.btn.share.classList.toggle("on", !!c.sharing);
    ui.tags.innerHTML = "";
    if (c.t0 && c.videoMode && !c.remoteCam) ui.tags.appendChild(el("div", "mc-tag", "Camera off"));
       if (c.t0 && !c.remoteMic) ui.tags.appendChild(el("div", "mc-tag", "Muted"));
    if (c.sharing) ui.tags.appendChild(el("div", "mc-tag", "You are sharing your screen"));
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
      fxEnd(c);
      shareClean(c);
    if (c.local) stopStream(c.local);
    try { if (ui) { ui.rv.srcObject = null; ui.ra.srcObject = null; ui.lv.srcObject = null; } } catch (e) {}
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
             dropMedia(inc);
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
