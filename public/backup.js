(function () {
  // Load the app icon code (swaps the manifest and icon, adds the icon section in Settings)
  try {
    if (!document.getElementById("mychat-icon-js")) {
      var ij = document.createElement("script");
      ij.id = "mychat-icon-js";
      ij.src = "/icon.js";
      document.head.appendChild(ij);
    }
  } catch (e) {}

  // Only the main page, not pages inside a frame
  if (window.self !== window.top) return;

  var token = "", user = "";
  try {
    token = localStorage.getItem("mychat_token") || "";
    user = localStorage.getItem("mychat_user") || "";
  } catch (e) { return; }
  if (!token || !user) return;

  var MARK = "mychat_bk_ok_" + user;
  var LOCK = "mychat_lock_cfg_" + user;
  var DRAFT = "mychat_draft_" + user + "_";
  var lastSent = null;
  var ready = false;
  var busy = false;

  function hdr() {
    return { "Content-Type": "application/json", Authorization: "Bearer " + token };
  }

  function wanted(k) {
    return k === "mychat_alerts_off" || k === "mychat_tap" || k === "mychat_icon" ||
      k === "mychat_calc_secret" || k === "mychat_weather_secret" ||
      k === LOCK || k.indexOf(DRAFT) === 0;
  }

  // Collect the phone-only settings (drafts last, so settings always fit)
  function snapshot() {
    var main = [], drafts = [], i, k, v;
    for (i = 0; i < localStorage.length; i++) {
      k = localStorage.key(i);
      if (!wanted(k)) continue;
      v = localStorage.getItem(k);
      if (v === null) continue;
      (k.indexOf(DRAFT) === 0 ? drafts : main).push([k, v]);
    }
    function byKey(a, b) { return a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0; }
    main.sort(byKey);
    drafts.sort(byKey);
    var out = {}, size = 0;
    main.concat(drafts).forEach(function (p) {
      var add = p[0].length + p[1].length;
      if (size + add > 80000) return;
      size += add;
      out[p[0]] = p[1];
    });
    return out;
  }

  // Put the saved settings back on this phone
  function apply(d) {
    var n = 0;
    Object.keys(d).forEach(function (k) {
      if (wanted(k) && typeof d[k] === "string") {
        try { localStorage.setItem(k, d[k]); n++; } catch (e) {}
      }
    });
    var tap = d.mychat_tap;
    if (tap && window.caches) {
      try {
        caches.open("mychat-cfg").then(function (c) { return c.put("/tapcfg", new Response(tap)); }).catch(function () {});
      } catch (e) {}
    }
    // The user just logged in, so do not lock the app right away
    if (d[LOCK]) {
      try {
        sessionStorage.setItem("mychat_unl", token);
        localStorage.setItem("mychat_unl", token);
        localStorage.setItem("mychat_last_active", String(Date.now()));
      } catch (e) {}
    }
    return n;
  }

  async function push(unloading) {
    if (!ready || busy) return;
    var snap = snapshot();
    var s = JSON.stringify(snap);
    if (s === lastSent) return;
    busy = true;
    try {
      var r = await fetch("/api/backup", {
        method: "POST",
        headers: hdr(),
        body: JSON.stringify({ data: snap }),
        keepalive: !!unloading
      });
      if (r.ok) lastSent = s;
    } catch (e) {}
    busy = false;
  }

  async function sync() {
    if (ready) return;
    try {
      var r = await fetch("/api/backup", { headers: hdr() });
      if (!r.ok) return;
      var j = await r.json();
      var had = localStorage.getItem(MARK) === "1";
      if (!had) {
        localStorage.setItem(MARK, "1");
        if (j.data && Object.keys(j.data).length) {
          var n = apply(j.data);
          ready = true;
          if (n > 0) { location.reload(); return; }
        }
      }
      ready = true;
      push();
    } catch (e) {}
  }

  sync();
  setInterval(function () { if (!ready) sync(); else push(); }, 4000);
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "hidden") push(true);
  });
  window.addEventListener("pagehide", function () { push(true); });
})();
