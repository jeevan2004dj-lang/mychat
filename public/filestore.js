/* MyChat file store (shared by chat.html, media.js and later group.html)
   - Keeps photos, videos, audio and files on THIS device (IndexedDB)
   - Gives each device its own id (the server uses it to know who has saved a file)
   - Downloads a file once, saves it, then tells the page "saved" (the page tells the server)
   - Knows when a file is gone from the server ("no longer available")

   Add to the page BEFORE the page script:  <script src="filestore.js"></script>

   MyChatFiles.deviceId()                     -> this device id (text)
   MyChatFiles.get(url)                       -> Promise<objectUrl | null>   saved copy only
   MyChatFiles.fetchAndSave(url, type, name)  -> Promise<{ ok, url, error }>
        error: "gone" | "offline" | "full" | "failed"
   MyChatFiles.isGone(url)                    -> Promise<boolean>
   MyChatFiles.remove(url)                    -> Promise
   MyChatFiles.onSaved(fn)                    -> fn({ url, type, name, size }) after each new save
   MyChatFiles.usage()                        -> Promise<{ used, quota }> (bytes, may be 0)
*/
(function () {
"use strict";
if (window.MyChatFiles) return;

var DB_NAME = "mychat_files";
var DB_VER = 1;

var dbp = null;
var urls = {};
var inflight = {};
var savedFns = [];

function uid() {
  try { return localStorage.getItem("mychat_user") || ""; } catch (e) { return ""; }
}
function keyOf(url) { return uid() + "|" + url; }

/* ---------- device id (stays the same on this phone or browser) ---------- */
function deviceId() {
  var id = "";
  try { id = localStorage.getItem("mychat_device") || ""; } catch (e) {}
  if (!id) {
    id = "d" + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
    try { localStorage.setItem("mychat_device", id); } catch (e2) {}
  }
  return id;
}

/* ---------- IndexedDB (no memory copy: a file is "saved" only if it is really stored) ---------- */
function openDb() {
  if (dbp) return dbp;
  dbp = new Promise(function (resolve) {
    if (!window.indexedDB) { resolve(null); return; }
    var r;
    try { r = indexedDB.open(DB_NAME, DB_VER); } catch (e) { resolve(null); return; }
    r.onupgradeneeded = function () {
      var d = r.result;
      ["files", "gone"].forEach(function (n) {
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
    if (!d) return undefined;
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
    if (!d) return false;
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
    if (!d) return true;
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

/* ---------- read a saved copy ---------- */
async function get(url) {
  if (!url) return null;
  var k = keyOf(url);
  if (urls[k]) return urls[k];
  var rec = await idbGet("files", k);
  if (!rec || !rec.blob) return null;
  try {
    urls[k] = URL.createObjectURL(rec.blob);
    return urls[k];
  } catch (e) {
    return null;
  }
}

async function isGone(url) {
  if (!url) return false;
  var g = await idbGet("gone", keyOf(url));
  return !!g;
}

/* ---------- download once and save ---------- */
function fetchAndSave(url, type, name) {
  if (!url) return Promise.resolve({ ok: false, error: "failed" });
  var k = keyOf(url);
  if (inflight[k]) return inflight[k];

  var p = (async function () {
    var have = await get(url);
    if (have) return { ok: true, url: have };
    if (await isGone(url)) return { ok: false, error: "gone" };
    if (!navigator.onLine) return { ok: false, error: "offline" };

    var res;
    try {
      res = await fetch(url);
    } catch (e) {
      return { ok: false, error: navigator.onLine ? "failed" : "offline" };
    }
    // the server no longer has the file (deleted for everyone, or older than 30 days)
    if (res.status === 404 || res.status === 410 || res.status === 401 || res.status === 403) {
      await idbPut("gone", k, Date.now());
      return { ok: false, error: "gone" };
    }
    if (!res.ok) return { ok: false, error: "failed" };

    var blob;
    try { blob = await res.blob(); } catch (e2) { return { ok: false, error: "failed" }; }

    var stored = await idbPut("files", k, {
      blob: blob,
      type: type || "",
      name: name || "",
      size: blob.size,
      t: Date.now()
    });
    if (!stored) return { ok: false, error: "full" };

    var local = await get(url);
    if (!local) return { ok: false, error: "failed" };

    var info = { url: url, type: type || "", name: name || "", size: blob.size };
    savedFns.forEach(function (fn) { try { fn(info); } catch (e3) {} });
    return { ok: true, url: local };
  })();

  inflight[k] = p;
  p.then(function () { delete inflight[k]; }, function () { delete inflight[k]; });
  return p;
}

async function remove(url) {
  var k = keyOf(url);
  if (urls[k]) {
    var u = urls[k];
    delete urls[k];
    setTimeout(function () { try { URL.revokeObjectURL(u); } catch (e) {} }, 8000);
  }
  await idbDel("files", k);
  await idbDel("gone", k);
}

function onSaved(fn) {
  savedFns.push(fn);
  return function () { savedFns = savedFns.filter(function (x) { return x !== fn; }); };
}

function usage() {
  try {
    if (navigator.storage && navigator.storage.estimate) {
      return navigator.storage.estimate().then(function (e) {
        return { used: Number(e.usage) || 0, quota: Number(e.quota) || 0 };
      }, function () { return { used: 0, quota: 0 }; });
    }
  } catch (e) {}
  return Promise.resolve({ used: 0, quota: 0 });
}

// ask the browser not to clean the saved files
try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) {}

window.MyChatFiles = {
  deviceId: deviceId,
  get: get,
  fetchAndSave: fetchAndSave,
  isGone: isGone,
  remove: remove,
  onSaved: onSaved,
  usage: usage
};
})();
