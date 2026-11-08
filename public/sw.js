self.addEventListener("install", function () {
  self.skipWaiting();
});

self.addEventListener("activate", function (event) {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("push", function (event) {
  var data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (e) {}

  var title = data.title || "Update";
  var body = data.body || "";
  var times = Number(data.vibrate) || 1;
  if (times < 1) times = 1;
  if (times > 3) times = 3;

  // Ring style: each "time" = 3 buzzes, one every 1.2 seconds
  var count = times * 3;

  function ring(n) {
    return self.registration.showNotification(title, {
      body: body,
      vibrate: [2000],
      tag: "update",
      renotify: true
    }).then(function () {
      if (n < count) {
        return new Promise(function (r) { setTimeout(r, 1200); }).then(function () { return ring(n + 1); });
      }
    });
  }

  event.waitUntil(ring(1));
});

// Tap = only close. The app does not open.
self.addEventListener("notificationclick", function (event) {
  event.notification.close();
  event.waitUntil(
    caches.open("mychat-cfg")
      .then(function (c) { return c.match("/tapcfg"); })
      .then(function (r) { return r ? r.text() : ""; })
      .then(function (v) {
        var url = v === "home" ? "/index.html" : v === "fake" ? "/index.html?lock=1" : v === "login" ? "/login.html?show=1" : "";
        if (!url) return;
        return self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (list) {
          if (list.length && list[0].navigate) {
            return list[0].navigate(url).then(function (c) { return c && c.focus(); });
          }
          return self.clients.openWindow(url);
        });
      })
      .catch(function () {})
  );
});
