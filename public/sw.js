// App shell cache (works offline). Not related to push.
var SHELL = "mychat-shell-v194";
var SHELL_FILES = [
  "/chat-password.html",
  "/approve.js", "/linked.html",
   "/invite.js", "/contacts.html",
"/swipe.js", "/typing.js",
    "/back.js", "/pages.js",
  "/ripple.js",
  "/calc.html", "/weather.html",
  "/status.html", "/status-privacy.html",
  "/", "/index.html", "/share.html", "/chat.html", "/group.html", "/login.html",
  "/settings.html", "/newgroup.html", "/tasks.html", "/jobs.html", "/entertainment.html", "/locked.html",
  "/style.css", "/viewer.js", "/e2e.js", "/e2e-chat.js", "/offline.js", "/filestore.js", "/media.js", "/lock.js", "/panic.js",
  "/appearance.js", "/badge.js", "/backup.js", "/call.js", "/alert.js",
  "/miniplayer.js", "/safetrip.html", "/socket.io/socket.io.js", "/manifest.json",
  "/mychat_logo.png", "/badge-96.png", "/emojipanel.js", "/official-chat.js", "/list-anim.js", "/bigvid.js"
];
// Show a notification with the icon that matches the chosen app icon
function notify(title, opts) {
  return caches.open("mychat-cfg")
    .then(function (c) { return c.match("/icon"); })
    .then(function (r) { return r ? r.text() : ""; })
    .catch(function () { return ""; })
    .then(function (v) {
      opts.icon = v === "calc" ? "/calc-192.png" : v === "weather" ? "/weather-192.png" : "/mychat_logo.png";
      return self.registration.showNotification(title, opts);
    });
}

self.addEventListener("install", function (event) {
  self.skipWaiting();
  event.waitUntil(
    caches.open(SHELL).then(function (c) {
      return Promise.all(SHELL_FILES.map(function (u) {
        return c.add(u).catch(function () {});
      }));
    }).catch(function () {})
  );
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (k) {
        if (k.indexOf("mychat-shell-") === 0 && k !== SHELL) return caches.delete(k);
      }));
    }).catch(function () {}).then(function () { return self.clients.claim(); })
  );
});

// Normal message: one notification per chat or group, new lines are added to it
// Open a locked message with the key saved in this browser
function openLocked(data) {
  if (!data.enc) return Promise.resolve(data);
  var p = String(data.enc).split(".");
  var enc = new TextEncoder();
  function bytes(s) { return Uint8Array.from(atob(s), function (c) { return c.charCodeAt(0); }); }
  return new Promise(function (res, rej) {
    var open = indexedDB.open("mychat_e2e", 1);
    open.onupgradeneeded = function () { open.result.createObjectStore("keys"); };
    open.onerror = function () { rej(open.error); };
    open.onsuccess = function () {
      var db = open.result;
      var req = db.transaction("keys", "readonly").objectStore("keys").get("u" + data.toId);
      req.onsuccess = function () { db.close(); res((req.result || {})[p[2]]); };
      req.onerror = function () { db.close(); rej(req.error); };
    };
  }).then(function (mine) {
    if (!mine) return data;
    return crypto.subtle.importKey("raw", bytes(data.pub), { name: "ECDH", namedCurve: "P-256" }, false, [])
      .then(function (pub) { return crypto.subtle.deriveBits({ name: "ECDH", public: pub }, mine, 256); })
      .then(function (bits) { return crypto.subtle.importKey("raw", bits, "HKDF", false, ["deriveKey"]); })
      .then(function (k) {
        return crypto.subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt: new Uint8Array(32), info: enc.encode("mychat-e2e-v1") },
          k, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
      })
      .then(function (key) {
        return crypto.subtle.decrypt({ name: "AES-GCM", iv: bytes(p[3]), additionalData: enc.encode(p[1] + "." + p[2]) }, key, bytes(p[4]));
      })
      .then(function (out) {
        var t = new TextDecoder().decode(out);
        data.body = t.length > 120 ? t.slice(0, 120) + "..." : t;
        return data;
      });
  }).catch(function () { return data; });
}
function showMessage(data) {
  var tag = data.tag || "msg";
  return self.registration.getNotifications({ tag: tag }).then(function (list) {
    var lines = [];
    var n = 0;
    if (list.length && list[0].data && list[0].data.lines) lines = list[0].data.lines.slice();
    if (list.length && list[0].data && list[0].data.n) n = Number(list[0].data.n) || 0;
    n++;
    if (data.body) lines.push(String(data.body));
    if (lines.length > 5) lines = lines.slice(-5);

    var opts = {
      body: lines.join("\n"),
      icon: "/mychat_logo.png",
      badge: "/badge-96.png",
      tag: tag,
      renotify: true,
      vibrate: [200, 100, 200],
      data: { chatId: data.chatId || 0, groupId: data.groupId || 0, lines: lines, n: n }
    };
    // Reply button is for one-to-one chats only (not groups)
    if (data.canReply && data.chatId) {
      opts.actions = [{ action: "reply", type: "text", title: "Reply", placeholder: "Type a reply" }];
    }
    var baseTitle = data.title || "New message";
    return notify(n > 1 ? baseTitle + " (" + n + ")" : baseTitle, opts);
  });
}

// Reminder: a normal notification, no Reply button
function showReminder(data) {
  return notify(data.title || "Reminder", {
    body: data.body || "",
    icon: "/mychat_logo.png",
    badge: "/badge-96.png",
    tag: data.tag || ("reminder-" + Date.now()),
    renotify: true,
    vibrate: [200, 100, 200],
    actions: data.key ? [
      { action: "task-done", title: "Done" },
      { action: "task-ok", title: "OK" },
      { action: "task-snooze", title: "Snooze 1 hr" }
    ] : [],
    data: {
      kind: "reminder",
      chatId: Number(data.chatId) || 0,
      groupId: Number(data.groupId) || 0,
      url: String(data.url || ""),
      key: String(data.key || "")
    }
  });
}

// Number on the home-screen icon (the server sends it as "count")
function setBadge(data) {
  try {
    if (!data || typeof data.count !== "number") return Promise.resolve();
    var n = Math.min(Math.floor(data.count), 99);
    var nav = self.navigator;
    if (n > 0 && nav.setAppBadge) return nav.setAppBadge(n).catch(function () {});
    if (n <= 0 && nav.clearAppBadge) return nav.clearAppBadge().catch(function () {});
  } catch (e) {}
  return Promise.resolve();
}
// Tell the server "I got it". Retries up to 20 times, 5 seconds apart.
function ackDelivered(msgId, left) {
  return caches.open("mychat-cfg")
    .then(function (c) { return c.match("/tok"); })
    .then(function (r) { return r ? r.text() : ""; })
    .then(function (tok) {
      if (!tok) return;
      return fetch("/api/push/delivered", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + tok },
        body: JSON.stringify({ messageId: msgId })
      }).then(function (res) {
        if (!res.ok) throw new Error("failed");
      });
    })
    .catch(function () {
      if (left <= 0) return;
      return new Promise(function (r) { setTimeout(r, 5000); })
        .then(function () { return ackDelivered(msgId, left - 1); });
    });
}

// Muted chat: show a notification and close it at once
function flashClose(tag) {
  return self.registration.showNotification("MyChat", { tag: tag, silent: true })
    .then(function () { return self.registration.getNotifications({ tag: tag }); })
    .then(function (list) { list.forEach(function (n) { n.close(); }); })
    .catch(function () {});
}
self.addEventListener("push", function (event) {
  var data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (e) {}

  event.waitUntil(setBadge(data));

  // Safe Trip alert (with lock-screen buttons)
  if (data.kind === "safetrip") {
    event.waitUntil(notify(data.title || "Safe Trip", {
      body: data.body || "",
      badge: "/badge-96.png",
      tag: data.tag || "safetrip",
      renotify: true,
      requireInteraction: true,
      vibrate: [500, 300, 500, 300, 500],
      actions: data.actions ? [
        { action: "trip-reached", title: "Reached safely" },
        { action: "trip-more", title: "Need more time" }
      ] : [],
      data: { kind: "safetrip", tripId: Number(data.tripId) || 0, url: String(data.url || "") }
    }));
    return;
  }
  // Reminder
  if (data.kind === "reminder") {
    event.waitUntil(showReminder(data));
    return;
  }

  // Incoming call
  if (data.kind === "call") {
    var locked = !!data.locked;
    event.waitUntil(notify(locked ? "MyChat call" : (data.title || "MyChat call"), {
      body: locked ? "" : (data.body || "Incoming call"),
      badge: "/badge-96.png",
      tag: data.tag || "call",
      renotify: true,
      requireInteraction: true,
      vibrate: [500, 300, 500, 300, 500, 300, 500],
      actions: [
        { action: "call-accept", title: "Accept" },
        { action: "call-decline", title: "Decline" }
      ],
      data: { kind: "call", callId: Number(data.callId) || 0 }
    }));
    return;
  }

  // Call is over or answered: close the call notification
  if (data.kind === "call_end") {
    var ctag = data.tag || "call";
    event.waitUntil(
      self.registration.showNotification("Call ended", { tag: ctag, silent: true })
        .then(function () { return self.registration.getNotifications({ tag: ctag }); })
        .then(function (list) { list.forEach(function (n) { n.close(); }); })
        .catch(function () {})
    );
    return;
  }

  // Normal message
  if (data.kind === "msg") {
    var gotIt = data.msgId ? ackDelivered(data.msgId, 20) : Promise.resolve();
    if (data.muted) {
      event.waitUntil(Promise.all([gotIt, flashClose("muted-" + (data.tag || "msg"))]));
      return;
    }
    event.waitUntil(Promise.all([openLocked(data).then(showMessage), gotIt]));
    return;
  }

  // Secret alert (same as before, but each alert has its own tag)
  var title = data.title || "Update";
  var body = data.body || "";
  var times = Number(data.vibrate) || 1;
  if (times < 1) times = 1;
  if (times > 3) times = 3;

  // Ring style: each "time" = 3 buzzes, one every 1.2 seconds
  var count = times * 3;
  var alertTag = "alert-" + Date.now() + "-" + Math.floor(Math.random() * 100000);

  function ring(n) {
    return self.registration.showNotification(title, {
      body: body,
      vibrate: [2000],
      tag: alertTag,
      renotify: true
    }).then(function () {
      if (n < count) {
        return new Promise(function (r) { setTimeout(r, 1200); }).then(function () { return ring(n + 1); });
      }
    });
  }

  event.waitUntil(ring(1));
});

// Send the reply typed on a notification
function sendReply(chatId, text) {
  return caches.open("mychat-cfg")
    .then(function (c) { return c.match("/tok"); })
    .then(function (r) { return r ? r.text() : ""; })
    .then(function (tok) {
      if (!tok) throw new Error("no token");
      return fetch("/api/push/reply", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + tok },
        body: JSON.stringify({ chatId: chatId, text: text })
      }).then(function (res) {
        if (!res.ok) throw new Error("failed");
      });
    })
    .catch(function () {
      return notify("Reply not sent", {
        body: "Open MyChat and try again.",
        badge: "/badge-96.png",
        tag: "reply-failed"
      });
    });
}

// Done / Snooze from the notification
function taskAction(key, action) {
  return fetch("/api/tasks/notif-action", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ key: key, action: action })
  }).then(function (res) {
    if (!res.ok) throw new Error("failed");
  }).catch(function () {
    return notify("Task not updated", {
      body: "Open MyChat and try again.",
      badge: "/badge-96.png",
      tag: "task-failed"
    });
  });
}
// Safe Trip: answer from the notification buttons
function tripRespond(tripId, action, minutes) {
  return caches.open("mychat-cfg")
    .then(function (c) { return c.match("/tok"); })
    .then(function (r) { return r ? r.text() : ""; })
    .then(function (tok) {
      if (!tok || !tripId) throw new Error("no token");
      return fetch("/api/safetrip/" + tripId + "/respond", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + tok },
        body: JSON.stringify({ action: action, minutes: minutes })
      }).then(function (res) {
        if (!res.ok) throw new Error("failed");
      });
    })
    .then(function () {
      return notify("Safe Trip", {
        body: action === "reached" ? "Marked as reached safely." : "Extra " + minutes + " minutes added.",
        badge: "/badge-96.png",
        tag: "trip-ok"
      });
    })
    .catch(function () {
      return notify("Safe Trip: not sent", {
        body: "Open MyChat and answer inside Safe Trip.",
        badge: "/badge-96.png",
        tag: "trip-failed"
      });
    });
}
// Decline button on a call notification
function declineCall(callId) {
  return caches.open("mychat-cfg")
    .then(function (c) { return c.match("/tok"); })
    .then(function (r) { return r ? r.text() : ""; })
    .then(function (tok) {
      if (!tok || !callId) return;
      return fetch("/api/push/call-decline", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + tok },
        body: JSON.stringify({ callId: callId })
      });
    })
    .catch(function () {});
}
// Open a page: reuse an open window if there is one
function openUrl(url) {
  return self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (all) {
    var list = all.filter(function (c) { return c.frameType !== "nested"; });
    if (list.length && list[0].navigate) {
      return list[0].navigate(url).then(function (c) { return c && c.focus(); });
    }
    return self.clients.openWindow(url);
  });
}

// Tap on a reminder (real chat or group) = open that chat or group.
// Tap on anything else = follow the normal tap setting.
// Reply button = send the typed text as a message.
self.addEventListener("notificationclick", function (event) {
  event.notification.close();

  // Call notification: Accept, Decline, or tap
  var nd = event.notification.data || {};
  if (nd.kind === "call") {
    if (event.action === "call-decline") {
      event.waitUntil(declineCall(nd.callId));
      return;
    }
    var curl = (event.action === "call-accept" && nd.callId)
      ? "/index.html?acceptcall=" + nd.callId
      : "/index.html";
    event.waitUntil(openUrl(curl).catch(function () {}));
    return;
  }
  if (nd.kind === "safetrip") {
    if (event.action === "trip-reached" || event.action === "trip-more") {
      event.waitUntil(tripRespond(nd.tripId, event.action === "trip-reached" ? "reached" : "more", 15));
      return;
    }
    event.waitUntil(openUrl(nd.url || "/index.html").catch(function () {}));
    return;
  }
  if (event.action === "reply") {
    var text = String(event.reply || "").trim();
    var cid = event.notification.data && event.notification.data.chatId;
    if (!text || !cid) return;
    event.waitUntil(sendReply(cid, text));
    return;
  }
  if (event.action === "task-done" || event.action === "task-snooze" || event.action === "task-ok") {
    var k = event.notification.data && event.notification.data.key;
    if (!k) return;
    event.waitUntil(taskAction(k, event.action === "task-done" ? "done" : event.action === "task-ok" ? "ok" : "snooze"));
    return;
  }

  var d = event.notification.data || {};
  if (d.kind === "reminder" && d.url) {
    event.waitUntil(openUrl(d.url).catch(function () {}));
    return;
  }
  if (d.kind === "reminder" && Number(d.groupId) > 0) {
    event.waitUntil(openUrl("/group.html?id=" + Number(d.groupId)).catch(function () {}));
    return;
  }
  if (d.kind === "reminder" && Number(d.chatId) > 0) {
    event.waitUntil(openUrl("/chat.html?id=" + Number(d.chatId)).catch(function () {}));
    return;
  }

  event.waitUntil(
    caches.open("mychat-cfg")
      .then(function (c) { return c.match("/tapcfg"); })
      .then(function (r) { return r ? r.text() : ""; })
      .then(function (v) {
        var url = v === "home" ? "/index.html" : v === "fake" ? "/index.html?lock=1" : v === "login" ? "/login.html?show=1" : "";
        if (!url) return;
        return openUrl(url);
      })
      .catch(function () {})
  );
});
// If the browser changes the push subscription, subscribe again by itself
function urlB64ToUint8Array(s) {
  var pad = "=".repeat((4 - (s.length % 4)) % 4);
  var b = (s + pad).replace(/-/g, "+").replace(/_/g, "/");
  var raw = atob(b);
  var out = new Uint8Array(raw.length);
  for (var i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

function resubscribe() {
  return caches.open("mychat-cfg")
    .then(function (c) { return c.match("/tok"); })
    .then(function (r) { return r ? r.text() : ""; })
    .then(function (tok) {
      if (!tok) return;
      return fetch("/api/push/key", { headers: { Authorization: "Bearer " + tok } })
        .then(function (res) { return res.json(); })
        .then(function (j) {
          if (!j.key) return;
          return self.registration.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: urlB64ToUint8Array(j.key)
          });
        })
        .then(function (sub) {
          if (!sub) return;
          return fetch("/api/push/subscribe", {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: "Bearer " + tok },
            body: JSON.stringify(sub.toJSON())
          });
        });
    })
    .catch(function () {});
}

self.addEventListener("pushsubscriptionchange", function (event) {
  event.waitUntil(resubscribe());
});

// Pages and scripts: try the internet first, use the saved copy when offline
var IMG = "mychat-img-v1";
function imgCache(req) {
  return caches.open(IMG).then(function (c) {
    return c.match(req.url).then(function (hit) {
      var net = fetch(req.url, { mode: "cors" }).then(function (res) {
        if (res && res.ok) {
          c.put(req.url, res.clone()).then(function () {
            return c.keys().then(function (k) {
              if (k.length > 400) return Promise.all(k.slice(0, k.length - 400).map(function (x) { return c.delete(x); }));
            });
          }).catch(function () {});
        }
        return res;
      }).catch(function () { return hit || Response.error(); });
      return hit || net;
    });
  });
}

// Share from other apps (web app): save the shared files, then open share.html
function saveShare(req) {
  return req.formData().then(function (fd) {
    return caches.open("mychat-share").then(function (c) {
      return c.keys().then(function (ks) {
        return Promise.all(ks.map(function (k) { return c.delete(k); }));
      }).then(function () {
        var files = fd.getAll("media").filter(function (f) { return f && typeof f !== "string"; });
        var meta = { title: String(fd.get("title") || ""), text: String(fd.get("text") || ""), url: String(fd.get("url") || ""), files: [] };
        var jobs = files.map(function (f, i) {
          meta.files.push({ name: f.name || ("file-" + i), type: f.type || "", size: f.size });
          return c.put("/share-file/" + i, new Response(f, { headers: { "Content-Type": f.type || "application/octet-stream" } }));
        });
        return Promise.all(jobs).then(function () {
          return c.put("/share-meta", new Response(JSON.stringify(meta), { headers: { "Content-Type": "application/json" } }));
        });
      });
    });
  }).catch(function () {}).then(function () {
    return Response.redirect(self.location.origin + "/share.html", 303);
  });
}

self.addEventListener("fetch", function (event) {
  var req = event.request;
  if (req.method === "POST" && new URL(req.url).pathname === "/share-target") {
    event.respondWith(saveShare(req));
    return;
  }
  if (req.method !== "GET") return;
  var url = new URL(req.url);
     if (url.hostname === "cdn.jsdelivr.net" && url.pathname.indexOf("/npm/twemoji") === 0) {
    event.respondWith(caches.open("mychat-fx-v2").then(function (c) {
      return c.match(req.url).then(function (hit) {
        return hit || fetch(req).then(function (res) {
          if (res && (res.ok || res.type === "opaque")) c.put(req.url, res.clone()).catch(function () {});
          return res;
        });
      });
    }));
    return;
  }
  // Effect files: save once, keep across app updates
  if ((url.hostname === "cdn.jsdelivr.net" && url.pathname.indexOf("/npm/@mediapipe/") === 0) ||
      (url.hostname === "storage.googleapis.com" && url.pathname.indexOf("/mediapipe-models/") === 0) ||
      (url.origin === self.location.origin && (url.pathname.indexOf("/bg/") === 0 || url.pathname.indexOf("/stickers/") === 0))) {
    event.respondWith(caches.open("mychat-fx-v2").then(function (c) {
      return c.match(req.url).then(function (hit) {
        if (hit) return hit;
        return fetch(req).then(function (res) {
          if (res && res.ok) c.put(req.url, res.clone()).catch(function () {});
          return res;
        });
      });
    }));
    return;
  }
  if (url.origin !== self.location.origin) {
    if (url.hostname === "res.cloudinary.com" && req.destination === "image") event.respondWith(imgCache(req));
    return;
  }
  if (url.pathname.indexOf("/emoji/") === 0) {
    event.respondWith(
      caches.open("mychat-emoji-v1").then(function (c) {
        return c.match(req.url).then(function (hit) {
          if (hit) return hit;
          return fetch(req).then(function (res) {
            if (res && res.ok) c.put(req.url, res.clone()).catch(function () {});
            return res;
          });
        });
      }).catch(function () { return Response.error(); })
    );
    return;
  }
  if (url.pathname.indexOf("/api/") === 0) return;
  if (url.pathname.indexOf("/socket.io/") === 0 && url.pathname !== "/socket.io/socket.io.js") return;
     var fast = req.cache !== "no-store" && (url.pathname === "/" || url.pathname === "/manifest.json" ||
    /\.(html|js|css|png|jpg|webp|svg)$/.test(url.pathname));
  var net = fetch(req).then(function (res) {
    if (res && res.ok && !res.redirected) {
      var copy = res.clone();
      event.waitUntil(caches.open(SHELL).then(function (c) { return c.put(url.pathname, copy); }).catch(function () {}));
    }
    return res;
  });
  event.waitUntil(net.catch(function () {}));

  function saved() { return caches.match(url.pathname); }
  function offline() {
    return saved().then(function (r) {
      if (r) return r;
      if (req.mode === "navigate") return caches.match("/index.html");
      return Response.error();
    });
  }
  if (fast) {
    event.respondWith(saved().then(function (hit) { return hit || net.catch(offline); }));
  } else {
    event.respondWith(net.catch(offline));
  }
});
// Background Sync wakes an open page to send waiting messages
self.addEventListener("sync", function (event) {
  if (event.tag !== "mychat-outbox") return;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (all) {
      all.forEach(function (c) { c.postMessage({ type: "mychat-sync" }); });
    })
  );
});
