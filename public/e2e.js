/* MyChat locked chats. Text is locked and unlocked only on the phone.
   Use: await MyChatE2E.status(), setup(pin), unlock(pin), unlockWithRecovery(code),
        changePin(pin), encrypt(otherId, text), decrypt(otherId, text), forget() */
(function () {
  var PREFIX = "e2e1.";
  var ROUNDS = 600000;
  var MIN_PIN = 8;
  var LOCKED = "\uD83D\uDD12 Locked message";
  var enc = new TextEncoder(), dec = new TextDecoder();
  var publics = {}, shared = {};

  function token() { return localStorage.getItem("mychat_token") || ""; }
  function myId() {
    var p = token().split(".")[1] || "";
    p = p.replace(/-/g, "+").replace(/_/g, "/");
    return Number(JSON.parse(atob(p)).id);
  }
  function b64(buf) {
    var a = new Uint8Array(buf), s = "";
    for (var i = 0; i < a.length; i += 8192) s += String.fromCharCode.apply(null, a.subarray(i, i + 8192));
    return btoa(s);
  }
  function bytes(s) {
    return Uint8Array.from(atob(s), function (c) { return c.charCodeAt(0); });
  }
  function api(method, path, body) {
    return fetch("/api/keys" + path, {
      method: method,
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + token() },
      body: body ? JSON.stringify(body) : undefined
    }).then(function (r) {
      return r.json().then(function (d) {
        if (!r.ok) throw new Error(d.error || "Server error");
        return d;
      });
    });
  }

  /* ---------- saved on this phone ---------- */
  function store(mode, fn) {
    return new Promise(function (res, rej) {
      var open = indexedDB.open("mychat_e2e", 1);
      open.onupgradeneeded = function () { open.result.createObjectStore("keys"); };
      open.onerror = function () { rej(open.error); };
      open.onsuccess = function () {
        var db = open.result;
        var tx = db.transaction("keys", mode);
        var req = fn(tx.objectStore("keys"));
        tx.oncomplete = function () { db.close(); res(req.result); };
        tx.onerror = function () { db.close(); rej(tx.error); };
      };
    });
  }
  function localKeys() {
    return store("readonly", function (s) { return s.get("u" + myId()); }).then(function (v) { return v || {}; });
  }
  function saveLocal(kid, key) {
    return localKeys().then(function (all) {
      all[kid] = key;
    return store("readwrite", function (s) { return s.put(all, "u" + myId()); })
        .then(function (r) { syncPhone(); return r; });
    });
  }
  // Android app: give the keys to the phone, so notifications can show the text
  function syncPhone() {
    if (!window.MCKeys) return;
    Promise.resolve().then(function () {
      var id = myId();
      return localKeys().then(function (all) {
        var out = {};
        return Promise.all(Object.keys(all).map(function (kid) {
          return crypto.subtle.exportKey("pkcs8", all[kid]).then(function (raw) { out[kid] = b64(raw); });
        })).then(function () { window.MCKeys.save(String(id), JSON.stringify(out)); });
      });
    }).catch(function () {});
  }
  setTimeout(syncPhone, 1500);
  /* ---------- locking the secret key with PIN or recovery key ---------- */
  function fromSecret(secret, salt) {
    return crypto.subtle.importKey("raw", enc.encode(secret), "PBKDF2", false, ["deriveKey"]).then(function (k) {
      return crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt: salt, iterations: ROUNDS },
        k, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
    });
  }
  function makeBox(raw, secret) {
    var salt = crypto.getRandomValues(new Uint8Array(16));
    var iv = crypto.getRandomValues(new Uint8Array(12));
    return fromSecret(secret, salt).then(function (k) {
      return crypto.subtle.encrypt({ name: "AES-GCM", iv: iv }, k, raw);
    }).then(function (ct) { return [b64(salt), b64(iv), b64(ct)].join("."); });
  }
  function openBox(box, secret) {
    var p = box.split(".");
    return fromSecret(secret, bytes(p[0])).then(function (k) {
      return crypto.subtle.decrypt({ name: "AES-GCM", iv: bytes(p[1]) }, k, bytes(p[2]));
    });
  }
  function importSecret(raw) {
    return crypto.subtle.importKey("pkcs8", raw, { name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  }
  function newRecoveryCode() {
    var abc = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    var r = crypto.getRandomValues(new Uint8Array(20)), s = "";
    for (var i = 0; i < 20; i++) s += (i && i % 4 === 0 ? "-" : "") + abc[r[i] % 32];
    return s;
  }
  function cleanCode(c) { return String(c || "").toUpperCase().replace(/[^A-Z0-9]/g, ""); }
  function checkPin(pin) {
    if (String(pin || "").length < MIN_PIN) throw new Error("Use at least " + MIN_PIN + " characters");
  }

  /* ---------- setup and unlock ---------- */
  function status() {
    return Promise.all([api("GET", "/me"), localKeys()]).then(function (r) {
      if (!r[0].key) return "need-setup";
      return r[1][r[0].key.id] ? "ready" : "need-pin";
    });
  }
  // replace = true only when the user forgot both PIN and recovery key
  function setup(pin, replace) {
    var pair, raw, pub, pinBox, code = newRecoveryCode();
    return Promise.resolve().then(function () {
      checkPin(pin);
      return crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
    }).then(function (p) {
      pair = p;
      return Promise.all([crypto.subtle.exportKey("pkcs8", p.privateKey), crypto.subtle.exportKey("raw", p.publicKey)]);
    }).then(function (x) {
      raw = x[0]; pub = b64(x[1]);
      return makeBox(raw, String(pin));
    }).then(function (box) {
      pinBox = box;
      return makeBox(raw, cleanCode(code));
    }).then(function (recBox) {
      return api("POST", "", { public_key: pub, pin_box: pinBox, rec_box: recBox, replace: !!replace });
    }).then(function (d) {
      delete publics[myId()];
            return saveLocal(d.id, pair.privateKey);
    }).then(function () { return code; });
  }
  function openWith(field, secret, wrongText) {
    var row;
    return api("GET", "/me").then(function (d) {
      row = d.key;
      if (!row) throw new Error("No chat PIN yet");
      return openBox(row[field], secret).catch(function () { throw new Error(wrongText); });
    }).then(importSecret).then(function (key) { return saveLocal(row.id, key); });
  }
  function unlock(pin) {
    return openWith("pin_box", String(pin || ""), "Wrong PIN").then(function () {
      return openOthers(pin).catch(function () {});
    });
  }
  /* ---------- older keys ---------- */
  function allKeys() { return api("GET", "/old").then(function (d) { return d.keys; }); }
  // older keys that this phone cannot open yet
  function hidden() {
    return Promise.all([allKeys(), localKeys()]).then(function (r) {
      return r[0].map(function (k, i) {
        var next = r[0][i + 1];
        return { id: k.id, pin_box: k.pin_box, from: Number(k.created_ms), to: next ? Number(next.created_ms) : Date.now() };
      }).filter(function (k) { return !r[1][k.id]; });
    });
  }
  function openOld(row, pin) {
    return openBox(row.pin_box, String(pin || "")).then(importSecret).then(function (key) {
      return saveLocal(row.id, key).then(function () { return key; });
    });
  }
  function openOthers(pin) {
    return hidden().then(function (list) {
      return list.reduce(function (p, row) {
        return p.then(function () { return openOld(row, pin).catch(function () {}); });
      }, Promise.resolve());
    });
  }
  // lock a key again with the current password
  function relock(kid, key, pin) {
    return crypto.subtle.exportKey("pkcs8", key)
      .then(function (raw) { return makeBox(raw, String(pin)); })
      .then(function (box) { return api("PUT", "/" + kid + "/pin", { pin_box: box }); });
  }
  function restore(id, oldPin, pin) {
    return withPin(pin).then(hidden).then(function (list) {
      var row = list.filter(function (k) { return k.id === id; })[0];
      if (!row) return;
      return openOld(row, oldPin)
        .catch(function () { throw new Error("Wrong old password"); })
        .then(function (key) { return relock(row.id, key, pin); });
    });
  }
  function unlockWithRecovery(code) { return openWith("rec_box", cleanCode(code), "Wrong recovery key"); }
  // works while this phone still has the key, even if the old PIN is forgotten
  function changePin(pin) {
    var kid;
    return Promise.resolve().then(function () {
      checkPin(pin);
      return Promise.all([api("GET", "/me"), localKeys()]);
    }).then(function (r) {
      kid = r[0].key && r[0].key.id;
      if (!kid || !r[1][kid]) throw new Error("This phone does not have your key");
      return crypto.subtle.exportKey("pkcs8", r[1][kid]);
    }).then(function (raw) { return makeBox(raw, String(pin)); })
         .then(function (box) { return api("PUT", "/" + kid + "/pin", { pin_box: box }); })
      .then(function () {
        // restored older keys get the new password too
        return Promise.all([allKeys(), localKeys()]).then(function (r) {
          return r[0].reduce(function (p, k) {
            if (k.id === kid || !r[1][k.id]) return p;
            return p.then(function () { return relock(k.id, r[1][k.id], pin); });
          }, Promise.resolve());
        });
      });
  }
  /* ---------- recovery key kept on this phone ---------- */
  function saveCode(kid, code) {
    return store("readwrite", function (s) { return s.put({ kid: kid, code: code }, "c" + myId()); });
  }
  function withPin(pin) {
    var row;
    return api("GET", "/me").then(function (d) {
      row = d.key;
      if (!row) throw new Error("No chat PIN yet");
      return openBox(row.pin_box, String(pin || "")).catch(function () { throw new Error("Wrong PIN"); });
    }).then(function (raw) { return { row: row, raw: raw }; });
  }
  // returns "" when this phone does not have the current key saved
  function showCode(pin) {
    return withPin(pin).then(function (x) {
      return store("readonly", function (s) { return s.get("c" + myId()); }).then(function (v) {
        return v && v.kid === x.row.id ? v.code : "";
      });
    });
  }
  // makes a new recovery key; the old one stops working
  function newCode(pin) {
    var code = newRecoveryCode();
    return withPin(pin).then(function (x) {
      return makeBox(x.raw, cleanCode(code)).then(function (box) {
        return api("PUT", "/" + x.row.id + "/rec", { rec_box: box });
      }).then(function () { return saveCode(x.row.id, code); });
    }).then(function () { return code; });
  }
  /* ---------- messages ---------- */
  function publicKeys(userId, fresh) {
    if (!publics[userId] || fresh) {
      publics[userId] = api("GET", "/user/" + userId).then(function (d) { return d.keys; });
      publics[userId].catch(function () { delete publics[userId]; });
    }
    return publics[userId];
  }
  function chatKey(mine, myKid, userId, theirKid) {
    var name = myKid + ":" + theirKid;
    if (shared[name]) return shared[name];
    function find(keys) { return keys.filter(function (k) { return k.id === theirKid; })[0]; }
    shared[name] = publicKeys(userId).then(function (keys) {
      return find(keys) || publicKeys(userId, true).then(find);
    }).then(function (row) {
      return crypto.subtle.importKey("raw", bytes(row.public_key), { name: "ECDH", namedCurve: "P-256" }, false, []);
    }).then(function (pub) {
      return crypto.subtle.deriveBits({ name: "ECDH", public: pub }, mine, 256);
    }).then(function (bits) {
      return crypto.subtle.importKey("raw", bits, "HKDF", false, ["deriveKey"]);
    }).then(function (k) {
      return crypto.subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt: new Uint8Array(32), info: enc.encode("mychat-e2e-v1") },
        k, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
    });
    shared[name].catch(function () { delete shared[name]; });
    return shared[name];
  }
  // returns null when a locked message cannot be made (one side has no PIN yet)
  function encrypt(otherId, text) {
    return Promise.all([api("GET", "/me"), localKeys(), publicKeys(Number(otherId), true)]).then(function (r) {
      var me = r[0].key, theirs = r[2][r[2].length - 1];
      if (!me || !r[1][me.id] || !theirs) return null;
      var head = me.id + "." + theirs.id;
      var iv = crypto.getRandomValues(new Uint8Array(12));
      return chatKey(r[1][me.id], me.id, Number(otherId), theirs.id).then(function (k) {
        return crypto.subtle.encrypt({ name: "AES-GCM", iv: iv, additionalData: enc.encode(head) }, k, enc.encode(text));
      }).then(function (ct) { return PREFIX + head + "." + b64(iv) + "." + b64(ct); });
    });
  }
  function isLocked(text) { return String(text || "").indexOf(PREFIX) === 0; }
  function decrypt(otherId, text) {
    if (!isLocked(text)) return Promise.resolve(text);
    var p = text.split("."), from = Number(p[1]), to = Number(p[2]);
    return localKeys().then(function (all) {
      var myKid = all[from] ? from : to;
      if (!all[myKid]) return LOCKED;
      return chatKey(all[myKid], myKid, Number(otherId), myKid === from ? to : from).then(function (k) {
        return crypto.subtle.decrypt({ name: "AES-GCM", iv: bytes(p[3]), additionalData: enc.encode(from + "." + to) }, k, bytes(p[4]));
      }).then(function (out) { return dec.decode(out); });
    }).catch(function () { return LOCKED; });
  }
  function forget() {
    shared = {}; publics = {};
       if (window.MCKeys) try { window.MCKeys.clear(String(myId())); } catch (e) {}
    return store("readwrite", function (s) { s.delete("c" + myId()); return s.delete("u" + myId()); });
  }

  /* ---------- lock photos and files ---------- */
  // each file gets its own key; the key will travel inside the locked message
  function lockFile(blob) {
    var raw = crypto.getRandomValues(new Uint8Array(32)), iv = crypto.getRandomValues(new Uint8Array(12));
    return Promise.all([crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt"]), blob.arrayBuffer()])
      .then(function (r) { return crypto.subtle.encrypt({ name: "AES-GCM", iv: iv }, r[0], r[1]); })
      .then(function (ct) { return { blob: new Blob([iv, ct]), key: b64(raw) }; });
  }
  function unlockFile(blob, key, type) {
    return Promise.all([crypto.subtle.importKey("raw", bytes(key), "AES-GCM", false, ["decrypt"]), blob.arrayBuffer()])
      .then(function (r) { return crypto.subtle.decrypt({ name: "AES-GCM", iv: new Uint8Array(r[1], 0, 12) }, r[0], new Uint8Array(r[1], 12)); })
      .then(function (out) { return new Blob([out], { type: type || "" }); });
  }
  window.MyChatE2E = {
    lockFile: lockFile, unlockFile: unlockFile,
    status: status, setup: setup, unlock: unlock, unlockWithRecovery: unlockWithRecovery,
    changePin: changePin, showCode: showCode, newCode: newCode, encrypt: encrypt, decrypt: decrypt, isLocked: isLocked, forget: forget, hidden: hidden, restore: restore
  };
})();
