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

  // Call-ring style: long buzz 2 seconds, pause 0.8 second
  var pattern = [];
  for (var i = 0; i < times; i++) {
    if (i > 0) pattern.push(800);
    pattern.push(2000);
  }

  event.waitUntil(
    self.registration.showNotification(title, {
      body: body,
      vibrate: pattern,
      tag: "update",
      renotify: true
    })
  );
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
