/* MyChat offline module (shared by index.html, chat.html, group.html)
   - IndexedDB storage: chat list, groups, recent messages (read offline)
   - Persistent outgoing queue (text, reply, edit, photo, video, audio, file,
     poll, poll vote, reaction, forward, location, delete)
   - Auto send when online (online event, socket connect, page visible,
     Background Sync wake-up, timer), retry with backoff
   - Unique client_id per queued item (server ignores repeats)
   - "No internet" banner

   Add to every page BEFORE the page script:  <script src="offline.js"></script>
*/
(function () {
"use strict";
if (window.MyChatOffline) return;

var DB_NAME = "mychat_offline";
var DB_VER = 2;
var CLOUD = "t2npjdqf";
var PRESET = "mychat_upload";
var MAX_TRIES = 8;
var ACK_MS = 12000;
var MAX_CACHED_MSGS = 5000;
// events that must not be repeated blindly (same emoji twice = removed)
var NO_RETRY = ["react", "group_react"];
// answers that mean "try again later" (anything else = failed, user decides)
var TRANSIENT = ["Not connected yet", "No answer from server", "Server error"];

var dbp = null;
var mem = { kv: {}, outbox: {}, blobs: {}, msgs: {} };
var listeners = [];
var sentListeners = [];
var socket = null;
var flushing = false;
var seqN = 0;
var urls = {};
var memBlobs = {};
var saving = {};
var xhrs = {}, stopped = {};
var downAt = 0;
var bc = null;
try { bc = new BroadcastChannel("mychat-outbox"); } catch (e) { bc = null; }

function uid() {
  try { return localStorage.getItem("mychat_user") || ""; } catch (e) { return ""; }
}
function pre() { return "u:" + uid() + ":"; }

/* ---------- IndexedDB (falls back to memory if not allowed) ---------- */
function openDb() {
  if (dbp) return dbp;
  dbp = new Promise(function (resolve) {
    if (!window.indexedDB) { resolve(null); return; }
    var r;
    try { r = indexedDB.open(DB_NAME, DB_VER); } catch (e) { resolve(null); return; }
    r.onupgradeneeded = function () {
      var d = r.result;
      ["kv", "outbox", "blobs", "msgs"].forEach(function (n) {
        if (!d.objectStoreNames.contains(n)) d.createObjectStore(n);
      });
    };
    r.onsuccess = function () { resolve(r.result); };
    r.onerror = function () { resolve(null); };
  });
  return dbp;
}
function idbGet(store, key) {
  return openDb().then(function (d) {
    if (!d) return mem[store][key];
    return new Promise(function (resolve) {
      try {
        var q = d.transaction(store, "readonly").objectStore(store).get(key);
        q.onsuccess = function () { resolve(q.result); };
        q.onerror = function () { resolve(undefined); };
      } catch (e) { resolve(undefined); }
    });
  });
}
function idbPut(store, key, val) {
  return openDb().then(function (d) {
    if (!d) { mem[store][key] = val; return true; }
    return new Promise(function (resolve) {
      try {
        var tx = d.transaction(store, "readwrite");
        tx.objectStore(store).put(val, key);
        tx.oncomplete = function () { resolve(true); };
        tx.onerror = tx.onabort = function () { resolve(false); };
      } catch (e) { resolve(false); }
    });
  });
}
function idbDel(store, key) {
  return openDb().then(function (d) {
    if (!d) { delete mem[store][key]; return true; }
    return new Promise(function (resolve) {
      try {
        var tx = d.transaction(store, "readwrite");
        tx.objectStore(store).delete(key);
        tx.oncomplete = function () { resolve(true); };
        tx.onerror = tx.onabort = function () { resolve(false); };
      } catch (e) { resolve(false); }
    });
  });
}
function idbAll(store) {
  return openDb().then(function (d) {
    if (!d) return Object.keys(mem[store]).map(function (k) { return mem[store][k]; });
    return new Promise(function (resolve) {
      try {
        var q = d.transaction(store, "readonly").objectStore(store).getAll();
        q.onsuccess = function () { resolve(q.result || []); };
        q.onerror = function () { resolve([]); };
      } catch (e) { resolve([]); }
    });
  });
}

/* ---------- Read cache (chat list, groups, messages ...) ---------- */
function cacheSet(key, val) { return idbPut("kv", pre() + key, { t: Date.now(), v: val }); }
function cacheGet(key) {
  return idbGet("kv", pre() + key).then(function (r) { return r ? r.v : null; });
}

// GET with login token. Online: saves the answer. Offline or server down: gives the saved copy.
// returns { ok, status, data, cached }
function getJSON(url, o) {
  o = o || {};
  var key = o.key || url;
  var token = "";
  try { token = localStorage.getItem("mychat_token") || ""; } catch (e) {}

  function fromCache() {
    return cacheGet(key).then(function (c) {
      return c ? { ok: true, status: 200, data: c, cached: true } : { ok: false, status: 0, data: {}, offline: true };
    });
  }
  if (!navigator.onLine) return fromCache();

  var ctl = window.AbortController ? new AbortController() : null;
  var t = setTimeout(function () { if (ctl) ctl.abort(); }, o.timeout || 8000);
  return fetch(url, { headers: { Authorization: "Bearer " + token }, signal: ctl ? ctl.signal : undefined })
    .then(function (r) {
      clearTimeout(t);
      if (r.status === 401) return { ok: false, status: 401, data: {}, cached: false };
      if (r.status >= 500) return fromCache();
      return r.json().catch(function () { return {}; }).then(function (d) {
        if (r.ok && o.cache !== false) cacheSet(key, d);
        return { ok: r.ok, status: r.status, data: d, cached: false };
      });
    })
    .catch(function () { clearTimeout(t); return fromCache(); });
}

function msgKey(kind, id) { return "msgs:" + kind + ":" + id; }

// change the saved messages of one chat or group. fn(list) changes the array.
function patchMessages(kind, id, fn) {
  var key = msgKey(kind, id);
  return cacheGet(key).then(function (p) {
    if (!p || !Array.isArray(p.messages)) return;
    try { fn(p.messages); } catch (e) { return; }
    if (p.messages.length > MAX_CACHED_MSGS) p.messages = p.messages.slice(-MAX_CACHED_MSGS);
    return cacheSet(key, p);
  });
}
// add or replace one message (call this when a message arrives by socket)
function cacheMessage(kind, id, msg) {
  return patchMessages(kind, id, function (list) {
    var mid = Number(msg.id);
    var done = false;
    for (var i = 0; i < list.length; i++) {
      if (Number(list[i].id) === mid) { list[i] = msg; done = true; break; }
    }
    if (!done) list.push(msg);
    list.sort(function (a, b) {
      var d = new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
      return d || (Number(a.id) - Number(b.id));
    });
  });
}

/* ---------- One row per message (full chat history) ---------- */
function mkey(kind, id, mid) {
  return pre() + "m:" + kind + ":" + id + ":" + ("000000000000" + mid).slice(-12);
}
function msgPutMany(kind, id, list) {
  list = (list || []).filter(function (m) { return m && Number(m.id) > 0; });
  if (!list.length) return Promise.resolve(true);
  return openDb().then(function (d) {
    if (!d) { list.forEach(function (m) { mem.msgs[mkey(kind, id, Number(m.id))] = m; }); return true; }
    return new Promise(function (resolve) {
      try {
        var tx = d.transaction("msgs", "readwrite");
        var s = tx.objectStore("msgs");
        list.forEach(function (m) { s.put(m, mkey(kind, id, Number(m.id))); });
        tx.oncomplete = function () { resolve(true); };
        tx.onerror = tx.onabort = function () { resolve(false); };
      } catch (e) { resolve(false); }
    });
  });
}
// newest `limit` messages older than beforeId (0 = newest), oldest first
function msgPage(kind, id, beforeId, limit) {
  var lo = mkey(kind, id, 0);
  var hi = mkey(kind, id, beforeId ? Number(beforeId) - 1 : 999999999999);
  return openDb().then(function (d) {
    if (!d) {
      var ks = Object.keys(mem.msgs).filter(function (k) { return k >= lo && k <= hi; }).sort();
      return ks.slice(-limit).map(function (k) { return mem.msgs[k]; });
    }
    return new Promise(function (resolve) {
      var out = [];
      try {
        var q = d.transaction("msgs", "readonly").objectStore("msgs").openCursor(IDBKeyRange.bound(lo, hi), "prev");
        q.onsuccess = function () {
          var c = q.result;
          if (c && out.length < limit) { out.push(c.value); c.continue(); }
          else resolve(out.reverse());
        };
        q.onerror = function () { resolve([]); };
      } catch (e) { resolve([]); }
    });
  });
}

/* ---------- Outgoing queue ---------- */
function newCid() { return "c" + Date.now().toString(36) + Math.random().toString(36).slice(2, 9); }
function nextSeq() { seqN = (seqN + 1) % 1000; return Date.now() * 1000 + seqN; }

function localId(cid) {
  var h = 0;
  for (var i = 0; i < cid.length; i++) h = (h * 31 + cid.charCodeAt(i)) % 900000000;
  return -(100000 + h);
}

async function list(kind, targetId) {
  var all = await idbAll("outbox");
  var me = uid();
  var out = all.filter(function (x) {
    if (!x || x.uid !== me) return false;
    if (kind && x.kind !== kind) return false;
    if (targetId && Number(x.targetId) !== Number(targetId)) return false;
    return true;
  });
  out.sort(function (a, b) { return a.seq - b.seq; });
  for (var i = 0; i < out.length; i++) {
    var x = out[i];
    x.previewUrl = "";
    if (x.upload) {
      if (!urls[x.cid]) {
        var b = await idbGet("blobs", x.cid);
        if (b) { try { urls[x.cid] = URL.createObjectURL(b); } catch (e) {} }
      }
      x.previewUrl = urls[x.cid] || "";
    }
  }
  return out;
}

async function removeItem(cid) {
  await idbDel("outbox", cid);
  await idbDel("blobs", cid);
  await idbDel("blobs", "L:" + cid);
  delete memBlobs[cid];
  localStorage.removeItem("pr:" + cid);
  delete saving[cid];
  if (urls[cid]) {
    var u = urls[cid];
    delete urls[cid];
    setTimeout(function () { try { URL.revokeObjectURL(u); } catch (e) {} }, 8000);
  }
}

/* enqueue({
     kind: "chat" | "group",
     targetId: chatId or groupId,
     event: "send_message" | "group_send" | "poll_create" | "poll_vote" | "react" | "edit_message" |
            "delete_messages" | "group_poll_create" | "group_poll_vote" | "group_react" | "group_edit" | "group_delete",
     payload: the same object you would give to socket.emit,
     file: Blob (optional, photo/video/audio/file, uploaded later when online),
     uploadKind: "image" | "video" | "audio" | "file",
     name: file name,
     trim: "so_1.2,eo_5" (optional, video trim),
     coalesce: "pv:12" (optional, a newer waiting item with the same key replaces the older one),
     meta: { reply_text, reply_sender, reply_sender_name } (optional, only for showing the bubble)
   }) -> Promise<item> */
async function enqueue(o) {
  var cid = newCid();
  var payload = Object.assign({}, o.payload || {});
  payload.client_id = cid;
  var item = {
    cid: cid,
    uid: uid(),
    kind: o.kind,
    targetId: Number(o.targetId),
    event: o.event,
    payload: payload,
    upload: o.file ? { kind: o.uploadKind || "file", name: o.name || "file", trim: o.trim || "", big: o.uploadKind !== "image" && o.file.size > 25 * 1024 * 1024 } : null,
    coalesce: o.coalesce || "",
    meta: o.meta || {},
    status: "waiting",
    tries: 0,
    nextAt: 0,
    err: "",
    idem: NO_RETRY.indexOf(o.event) < 0,
    seq: nextSeq(),
    created: new Date().toISOString()
  };
  if (item.coalesce) {
    var old = await list();
    for (var i = 0; i < old.length; i++) {
      if (old[i].coalesce === item.coalesce && old[i].status === "waiting") await removeItem(old[i].cid);
    }
  }
  if (o.file) {
    memBlobs[cid] = o.file;
    saving[cid] = true;
    try { urls[cid] = URL.createObjectURL(o.file); } catch (e) {}
  }
  await idbPut("outbox", cid, item);
  changed();
  if (o.file) {
    await idbPut("blobs", cid, o.file);
    delete saving[cid];
  }
  regSync();
  flush();
  return item;
}

async function saveItem(item) { if (gone[item.cid]) return; await idbPut("outbox", item.cid, stripItem(item)); }
function stripItem(item) {
  var c = Object.assign({}, item);
  delete c.previewUrl;
  return c;
}
var gone = {};
function addDel(ov, cid) {
  var red = "#c62f2f";
  var bin = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M10 11v6M14 11v6M5 7l1 12a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/></svg>';
  var d = document.createElement("button");
  d.type = "button";
  d.setAttribute("aria-label", "Delete");
  d.innerHTML = bin;
  d.style.cssText = "position:absolute;top:6px;right:6px;width:32px;height:32px;border:0;border-radius:50%;background:#fff;color:" + red + ";display:flex;align-items:center;justify-content:center;cursor:pointer;padding:0";
  d.onclick = async function (e) {
    e.stopPropagation();
    var first = await idbGet("outbox", cid);
    if (!first) return;
    var k = first.upload && first.upload.kind;
    var word = k === "image" ? "photo" : k === "video" ? "video" : "file";
    var back = document.createElement("div");
      back.style.cssText = "position:fixed;inset:0;z-index:99999;background:rgba(40,40,60,.35);display:flex;align-items:center;justify-content:center;padding:20px";
    var btn = "flex:1;padding:11px;border:0;border-radius:22px;font-family:inherit;font-size:14px;font-weight:600;cursor:pointer;";
    back.innerHTML = '<div style="width:100%;max-width:280px;background:#fff;color:#222;border-radius:20px;padding:22px 18px 16px;text-align:center">' +
      '<div style="width:52px;height:52px;margin:0 auto 12px;border-radius:50%;background:#EEEDFE;color:#534AB7;display:flex;align-items:center;justify-content:center">' + bin + '</div>' +
      '<div style="font-size:18px;font-weight:600">Delete ' + word + '?</div>' +
      '<div style="font-size:13px;color:#777;margin:6px 0 18px">The upload will stop and the ' + word + ' will be removed.</div>' +
      '<div style="display:flex;gap:10px">' +
      '<button type="button" style="' + btn + 'background:#f2f2f6;color:#222">Cancel</button>' +
      '<button type="button" style="' + btn + 'background:#FCEBEB;color:#A32D2D">Delete</button>' +
      '</div></div>';
    var btns = back.querySelectorAll("button");
    back.onclick = function (ev) {
      ev.stopPropagation();
      if (ev.target === back) back.remove();
    };
    btns[0].onclick = function () { back.remove(); };
    btns[1].onclick = async function () {
      back.remove();
      var item = await idbGet("outbox", cid);
      if (!item || (!item.upload && item.status !== "failed")) return; // already sent
      gone[cid] = true;
      stopHere(cid);
      if (bc) { try { bc.postMessage({ t: "stop", cid: cid }); } catch (err) {} }
      await discard(cid);
    };
    document.body.appendChild(back);
  };
  ov.appendChild(d);
}
/* ---------- stop an upload, then retry it ---------- */
function stopHere(cid) {
  stopped[cid] = true;
  if (xhrs[cid]) xhrs[cid].abort();
}
function allow(cid) {
  delete stopped[cid];
  if (bc) { try { bc.postMessage({ t: "go", cid: cid }); } catch (e) {} }
}
async function cancel(cid) {
  var item = await idbGet("outbox", cid);
  if (!item || !item.upload) return;   // already uploaded, too late to stop
  stopHere(cid);
  if (bc) { try { bc.postMessage({ t: "stop", cid: cid }); } catch (e) {} }
  await failItem(item, "Stopped");
}
function stopRing(ov, cid) {
     addDel(ov, cid);
  var t = ov.querySelector(".pr-t");
  if (!t) return ov;
  var p = getProg(cid), c = ov.querySelector(".pr-c");
  t.textContent = p + "%";
  if (c) c.style.strokeDashoffset = String(144.5 - 144.5 * p / 100);
  var b = document.createElement("button");
  b.type = "button";
  b.setAttribute("aria-label", "Stop sending");
  b.innerHTML = '<span style="position:relative;top:14px;font-size:9px">\u275A\u275A</span>';
  b.style.cssText = "position:absolute;width:44px;height:44px;border:0;border-radius:50%;background:none;color:#1c2a21;font-size:20px;cursor:pointer;padding:0";
  b.onclick = function (e) { e.stopPropagation(); cancel(cid); };
  t.parentNode.appendChild(b);
  return ov;
}
function retryRing(cid) {
  var ov = document.createElement("div");
  ov.className = "pend-ov";
  ov.setAttribute("data-pcid", cid);
  addDel(ov, cid);
  var b = document.createElement("button");
  b.type = "button";
  b.setAttribute("aria-label", "Retry");
  b.innerHTML = '<span style="font-size:13px;font-weight:600">\u25B6<br>' + getProg(cid) + "%</span>";
  b.style.cssText = "width:56px;height:56px;border:0;border-radius:50%;background:rgba(255,255,255,0.92);color:#1c2a21;display:flex;align-items:center;justify-content:center;cursor:pointer;padding:0";
  b.onclick = function (e) { e.stopPropagation(); retry(cid); };
  ov.appendChild(b);
  return ov;
}

// Delete button on a failed message
async function discard(cid) {
  await removeItem(cid);
  changed();
}
// Retry button on a failed message
async function retry(cid) {
  allow(cid);
  var item = await idbGet("outbox", cid);
  if (!item) return;
  item.status = "waiting";
  item.tries = 0;
  item.nextAt = 0;
  item.err = "";
  await saveItem(item);
  changed();
  flush();
}

// a queued send/poll as a message object for drawing (clock = pending, failed = Retry/Delete buttons)
function toMessage(item, myId, myName) {
  var p = item.payload || {};
  var m = {
    id: localId(item.cid),
    client_id: item.cid,
    sender_id: Number(myId),
    sender_name: myName || "",
    text: String(p.text || ""),
    created_at: item.created,
    reply_to: p.replyTo || null,
    reply_text: (item.meta && item.meta.reply_text) || null,
    reply_sender: (item.meta && item.meta.reply_sender) || null,
    reply_sender_name: (item.meta && item.meta.reply_sender_name) || "",
    forwarded: p.forwarded ? 1 : 0,
    pending: item.status !== "failed",
    failed: item.status === "failed",
    fail_error: item.err || "",
    image_url: null,
    media_url: null,
    media_type: null,
    media_name: null,
    lat: null,
    lng: null,
    loc_label: "",
    reactions: [],
    poll: null
  };
  if (item.event === "poll_create" || item.event === "group_poll_create") {
    m.text = "\uD83D\uDCCA " + String(p.question || "");
  } else if (item.event !== "send_message" && item.event !== "group_send") {
    return null;
  }
  if (p.image) m.image_url = p.image;
  else if (item.upload && item.upload.kind === "image" && item.previewUrl) m.image_url = item.previewUrl;
  if (p.media && p.media.url) {
    m.media_url = p.media.url;
    m.media_type = p.media.type;
    m.media_name = p.media.name || null;
  } else if (item.upload && item.upload.kind !== "image" && item.previewUrl) {
    m.media_url = item.previewUrl;
    m.media_type = item.upload.kind;
    m.media_name = item.upload.name;
  }
  if (p.location) {
    m.lat = Number(p.location.lat);
    m.lng = Number(p.location.lng);
    m.loc_label = p.location.label || "";
  }
  return m;
}

/* ---------- Sending ---------- */
function canSend() { return !!(socket && socket.connected); }

function emitAck(event, payload) {
  return new Promise(function (resolve) {
    if (!canSend()) { resolve({ error: "Not connected yet" }); return; }
    var done = false;
    var t = setTimeout(function () { if (!done) { done = true; resolve({ error: "No answer from server" }); } }, ACK_MS);
    socket.emit(event, payload, function (r) {
      if (done) return;
      done = true;
      clearTimeout(t);
      resolve(r || {});
    });
  });
}

var prog = {};
function getProg(cid) { return prog[cid] || Number(localStorage.getItem("pr:" + cid)) || 0; }
function setProg(cid, p) {
  prog[cid] = p;
  try { localStorage.setItem("pr:" + cid, p); } catch (e) {}
  var els = document.querySelectorAll('[data-pcid="' + cid + '"]');
  for (var i = 0; i < els.length; i++) {
    var c = els[i].querySelector(".pr-c"), t = els[i].querySelector(".pr-t");
    if (c) c.style.strokeDashoffset = String(144.5 - 144.5 * p / 100);
    if (t) t.textContent = p + "%";
  }
}
function uploadBlob(blob, kind, name, cid) {
  return new Promise(function (resolve) {
    try {
      var fd = new FormData();
      fd.append("file", blob, name);
      fd.append("upload_preset", PRESET);
      var x = new XMLHttpRequest();
      x.open("POST", "https://api.cloudinary.com/v1_1/" + CLOUD + "/" + (kind === "image" ? "image" : (kind === "file" ? "raw" : "video")) + "/upload");
      if (x.upload && cid) x.upload.onprogress = function (e) { if (e.lengthComputable) setProg(cid, Math.min(99, Math.round(e.loaded * 100 / e.total))); };
      x.onload = function () {
        var d = {};
        try { d = JSON.parse(x.responseText); } catch (e) {}
        if (x.status >= 200 && x.status < 300 && d.secure_url) { if (cid) setProg(cid, 100); resolve(d.secure_url); }
        else resolve(null);
      };
      x.onerror = function () { resolve(null); };
      x.onabort = function () { resolve(null); };
      if (cid) xhrs[cid] = x;
      x.send(fd);
    } catch (e) { resolve(null); }
  });
}
async function uploadBlobOld(blob, kind, name) {
  try {
    var fd = new FormData();
    fd.append("file", blob, name);
    fd.append("upload_preset", PRESET);
    var res = await fetch("https://api.cloudinary.com/v1_1/" + CLOUD + "/" +
      (kind === "image" ? "image" : (kind === "file" ? "raw" : "video")) + "/upload", { method: "POST", body: fd });
    var d = await res.json();
    return (res.ok && d.secure_url) ? d.secure_url : null;
  } catch (e) {
    return null;
  }
}

var CHUNK = 6 * 1024 * 1024, running = {};
function xhrSend(method, url, body, headers, cid, base, total) {
  return new Promise(function (resolve) {
    var x = xhrs[cid] = new XMLHttpRequest();
    x.open(method, url);
    for (var h in headers) x.setRequestHeader(h, headers[h]);
    x.upload.onprogress = function (e) { setProg(cid, Math.min(99, Math.floor((base + e.loaded) * 100 / total))); };
    x.onload = function () { resolve(x); };
    x.onerror = x.onabort = function () { resolve(null); };
    x.send(body);
  });
}
// normal files over 6 MB: parts, continues where it stopped
async function uploadParts(blob, kind, name, item) {
  var up = item.up || (item.up = { id: newCid(), done: 0 });
  var url = "https://api.cloudinary.com/v1_1/" + CLOUD + "/" + (kind === "image" ? "image" : (kind === "file" ? "raw" : "video")) + "/upload";
  while (up.done < blob.size && !stopped[item.cid]) {
    var end = Math.min(up.done + CHUNK, blob.size), fd = new FormData();
    fd.append("file", blob.slice(up.done, end), name);
    fd.append("upload_preset", PRESET);
    var x = await xhrSend("POST", url, fd, { "X-Unique-Upload-Id": up.id, "Content-Range": "bytes " + up.done + "-" + (end - 1) + "/" + blob.size }, item.cid, up.done, blob.size);
    if (!x || stopped[item.cid]) return null;
    if (x.status >= 300) { item.up = null; return null; }
    if (end === blob.size) { try { return JSON.parse(x.responseText).secure_url || null; } catch (e) { return null; } }
    up.done = end;
    item.tries = 0;
    await saveItem(item);
  }
  return null;
}
async function bigApi(path, body) {
  var r = await fetch("/api/bigfile" + path, { method: body ? "POST" : "GET", headers: { "Content-Type": "application/json", Authorization: "Bearer " + localStorage.getItem("mychat_token") }, body: body ? JSON.stringify(body) : undefined });
  var d = await r.json();
  if (!r.ok) { var err = new Error(d.error || "Upload failed"); err.status = r.status; throw err; }
  return d;
}
// over 25 MB: Backblaze, continues from the last finished part
async function uploadBig(blob, item) {
  var cid = item.cid, u = item.upload;
  if (!u.id) {
    var a = await bigApi("/start", { chatId: item.targetId, group: item.kind === "group", size: blob.size, name: u.name });
    u.id = a.id;
    if (stopped[cid]) return false;
    await saveItem(item);
  }
  var p = await bigApi("/" + u.id + "/parts");
  if (!p.finished) {
    var count = Math.ceil(blob.size / CHUNK);
    for (var n = 1; n <= count; n++) {
      if (stopped[cid]) return false;
      if (p.done.indexOf(n) >= 0) continue;
      var part = await bigApi("/" + u.id + "/part", { n: n });
      if (stopped[cid]) return false;
      var x = await xhrSend("PUT", part.url, blob.slice((n - 1) * CHUNK, n * CHUNK), {}, cid, (n - 1) * CHUNK, blob.size);
      if (!x || x.status >= 300) throw new Error("Upload failed");
      item.tries = 0;
    }
    if (stopped[cid]) return false;
    await bigApi("/" + u.id + "/complete", {});
    await bigApi("/" + u.id + "/done", {});
  }
  var head = "\uD83D\uDCE6 " + u.name.slice(-100) + " (" + (blob.size / 1048576).toFixed(1) + " MB)";
  var cap = String(item.payload.text || "").slice(0, 1500);
  item.payload.text = (cap ? cap + "\n" : "") + head + "\n" + location.origin + "/bigfile.html?id=" + u.id;
  return true;
}
// big files run on their own, so other messages are not blocked
function startBig(item) {
  var cid = item.cid;
  if (running[cid] || saving[cid]) return;
  running[cid] = true;
  var go = function () { return sendItem(item); };
  var p = navigator.locks ? navigator.locks.request("mychat-big-" + cid, { ifAvailable: true }, function (l) { return l ? go() : null; }) : go();
  var end = function () { delete running[cid]; };
  p.then(end, end);
}
async function lockOnce(cid, blob) {
  var old = await idbGet("blobs", "L:" + cid);
  if (old) return old;
  var made = await window.MyChatE2E.lockFile(blob);
  await idbPut("blobs", "L:" + cid, made);
  return made;
}

async function failItem(item, msg) {
  item.status = "failed";
  item.err = msg || "Could not send";
  await saveItem(item);
  changed();
  return "failed";
}
async function retryItem(item, msg) {
  if (!item.idem && msg === "No answer from server") return failItem(item, "Not sure it was sent");
  item.tries++;
var textOnly = !item.upload && !item.payload.image && !item.payload.media && item.idem;
if (!textOnly && item.tries >= MAX_TRIES) return failItem(item, msg || "Could not send");
  item.status = "waiting";
  item.err = msg || "";
  item.nextAt = Date.now() + Math.min(60000, 2000 * Math.pow(2, item.tries - 1));
  await saveItem(item);
  changed();
  return "retry";
}

// one item. gives "ok" | "retry" | "failed" | "net"
async function sendItem(item) {
  if (!navigator.onLine || !canSend()) return "net";
   if (stopped[item.cid]) return failItem(item, "Stopped");
  item.status = "sending";
  await saveItem(item);
  try {
    if (item.upload && item.upload.big) {
      var file = memBlobs[item.cid] || await idbGet("blobs", item.cid);
      if (!file) return failItem(item, "File is missing");
      try {
        if (!(await uploadBig(file, item)) || stopped[item.cid]) return failItem(item, "Stopped");
      } catch (err) {
        if (stopped[item.cid]) return failItem(item, "Stopped");
        if (err.status === 404 || err.status === 410) item.upload.id = 0;
        else if (err.status >= 400 && err.status !== 500) return failItem(item, err.message);
        return retryItem(item, err.message);
      }
      item.upload = null;
      await saveItem(item);
      await idbDel("blobs", item.cid);
    }
    if (item.upload) {
          var blob = memBlobs[item.cid] || await idbGet("blobs", item.cid);
      if (!blob) return failItem(item, "File is missing");
         // voice notes in one-to-one chats are locked before upload
           var voiceKey = "", upKind = item.upload.kind, upName = item.upload.name;
      if (item.event === "send_message" && upKind === "audio" && item.payload.chatId && !item.payload.once &&
          !item.upload.trim && /^voice-/.test(upName) && window.MyChatE2E) {
        var locked = await lockOnce(item.cid, blob);
        voiceKey = "vk1:" + locked.key + ":" + blob.type;
        blob = locked.blob;
        upKind = "file";
        upName = "voice.dat";
      }
          if (item.event === "send_message" && (item.upload.kind === "file" || item.upload.kind === "image") && item.payload.chatId && !item.payload.once) {
        if (!window.MyChatE2E) return failItem(item, "Could not lock the file");
        var short = Array.from(upName);
        while (new TextEncoder().encode(short.join("")).length > 45) short.shift();
        var lockedDoc = await lockOnce(item.cid, blob);
        voiceKey = (item.upload.kind === "image" ? "fp1:" : "fk1:") + lockedDoc.key + ":" + short.join("");
        blob = lockedDoc.blob;
        upKind = "file";
        upName = "file.dat";
      }
     var url = blob.size > CHUNK ? await uploadParts(blob, upKind, upName, item) : await uploadBlob(blob, upKind, upName, item.cid);
           if (stopped[item.cid]) return failItem(item, "Stopped");
       if (!url) {
        if (!navigator.onLine) { item.status = "waiting"; await saveItem(item); return "net"; }
        return retryItem(item, "Upload failed");
      }
      if (item.upload.trim) url = url.replace("/upload/", "/upload/" + item.upload.trim + "/");
      if (url.length > 500) return failItem(item, "Link is too long");
        if (item.upload.kind === "image" && !voiceKey) item.payload.image = url;
      else item.payload.media = { url: url, type: upKind === "file" ? "file" : item.upload.kind, name: voiceKey || item.upload.name };
      item.upload = null;
      await saveItem(item);
      await idbDel("blobs", item.cid);
    }
       if (gone[item.cid]) return "failed";
    var r = await emitAck(item.event, item.payload);
    if (r && r.error) {
      if (TRANSIENT.indexOf(r.error) >= 0) return retryItem(item, r.error);
      return failItem(item, r.error);
    }
    // sent (also when the server says "already received")
    await removeItem(item.cid);
    sentListeners.forEach(function (fn) { try { fn(item, r); } catch (e) {} });
    changed();
    return "ok";
  } catch (e) {
    return retryItem(item, "Error");
  }
}

async function run() {
  var items = (await list()).filter(function (x) { return x.status !== "failed"; });
  var blocked = {};
  for (var i = 0; i < items.length; i++) {
    var it = items[i];
    if (!canSend() || !navigator.onLine) break;
    var k = it.kind + ":" + it.targetId;
    // keep the order inside one chat
     if (blocked[k]) continue;
    if (saving[it.cid]) { blocked[k] = true; continue; }
    if (it.nextAt > Date.now()) { blocked[k] = true; continue; }
    if (it.upload && it.upload.big) { startBig(it); continue; }
    var res = await sendItem(it);
    if (res === "net") break;
    if (res === "retry") blocked[k] = true;
  }
}

function withLock(fn) {
  if (navigator.locks && navigator.locks.request) {
    return navigator.locks.request("mychat-flush", { ifAvailable: true }, function (lock) {
      if (!lock) return;
      return fn();
    });
  }
  return fn();
}

async function flush() {
  if (flushing || !canSend() || !navigator.onLine) return;
  flushing = true;
  try { await withLock(run); } catch (e) {}
  flushing = false;
}

// Background Sync (Android Chrome). The service worker only wakes an open page.
function regSync() {
  try {
    if (navigator.serviceWorker && navigator.serviceWorker.ready) {
      navigator.serviceWorker.ready.then(function (reg) {
        if (reg && reg.sync && reg.sync.register) return reg.sync.register("mychat-outbox");
      }).catch(function () {});
    }
  } catch (e) {}
}

/* ---------- Change events ---------- */
function changed(fromOther) {
  listeners.forEach(function (fn) { try { fn(); } catch (e) {} });
  if (!fromOther && bc) { try { bc.postMessage({ t: "c" }); } catch (e) {} }
  updateBanner();
}
if (bc) bc.onmessage = function (e) {
  var d = e.data || {};
  if (d.t === "stop") stopHere(d.cid);
  else if (d.t === "go") delete stopped[d.cid];
  else changed(true);
};

/* ---------- "No internet" banner ---------- */
var bn = null;
function ensureBanner() {
  if (bn || window.self !== window.top || !document.body) return;
  bn = document.createElement("div");
  bn.id = "mc-offline-banner";
  bn.style.cssText = "position:fixed;left:0;right:0;bottom:calc(60px + env(safe-area-inset-bottom,0px));z-index:99999;background:#3b3b3b;color:#fff;" +
    "font:600 13px system-ui,-apple-system,sans-serif;text-align:center;" +
    "padding:5px 10px;display:none;pointer-events:none";
  document.body.appendChild(bn);
}
async function updateBanner() {
  ensureBanner();
  if (!bn) return;
  var text = "";
  if (!navigator.onLine) text = "No internet";
  else if (socket && !socket.connected && downAt && Date.now() - downAt > 6000) text = "Connecting...";
  if (!text) { bn.style.display = "none"; return; }
  var n = 0;
  try { n = (await list()).filter(function (x) { return x.status !== "failed"; }).length; } catch (e) {}
  bn.textContent = text + (n ? " \u00B7 " + n + " waiting to send" : "");
  bn.style.display = "block";
}

/* ---------- Socket ---------- */
function setSocket(s) {
  if (!s || s === socket) return;
  socket = s;
  s.on("connect", function () { downAt = 0; updateBanner(); flush(); });
  s.on("disconnect", function () { downAt = Date.now(); updateBanner(); });
  if (!s.connected) downAt = Date.now();
  if (s.connected) flush();
}

/* ---------- Start ---------- */
window.addEventListener("online", function () { updateBanner(); flush(); });
window.addEventListener("offline", function () { updateBanner(); });
window.addEventListener("pageshow", function () { updateBanner(); flush(); });
document.addEventListener("visibilitychange", function () {
  if (document.visibilityState === "visible") { updateBanner(); flush(); }
});
if (navigator.serviceWorker) {
  navigator.serviceWorker.addEventListener("message", function (e) {
    if (e.data && e.data.type === "mychat-sync") flush();
  });
}
setInterval(function () { flush(); updateBanner(); }, 10000);
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", updateBanner);
else updateBanner();

// keep the saved data (do not let the browser clean it)
try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) {}

// an item stuck as "sending" (page closed in the middle) goes back to waiting
openDb().then(async function () {
  var all = await idbAll("outbox");
  for (var i = 0; i < all.length; i++) {
    if (all[i] && all[i].status === "sending") {
      all[i].status = "waiting";
      await saveItem(all[i]);
    }
  }
  changed();
});

window.MyChatOffline = {
  ready: openDb(),
  isOnline: function () { return navigator.onLine; },
  setSocket: setSocket,
  // read cache
  getJSON: getJSON,
  cacheGet: cacheGet,
  cacheSet: cacheSet,
  msgKey: msgKey,
  cacheMessage: cacheMessage,
  putMessages: msgPutMany,
  getMessagePage: msgPage,
  patchMessages: patchMessages,
  // queue
  enqueue: enqueue,
  list: list,
  retry: retry,
  stopRing: stopRing,
  retryRing: retryRing,
  discard: discard,
  flush: flush,
  toMessage: toMessage,
  newCid: newCid,
  onChange: function (fn) {
    listeners.push(fn);
    return function () { listeners = listeners.filter(function (x) { return x !== fn; }); };
  },
  onSent: function (fn) {
    sentListeners.push(fn);
    return function () { sentListeners = sentListeners.filter(function (x) { return x !== fn; }); };
  },
  progress: function (cid) { return prog[cid] || 0; },
  pendingCount: async function () {
    return (await list()).filter(function (x) { return x.status !== "failed"; }).length;
  }
};
})();
