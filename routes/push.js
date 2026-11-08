const express = require("express");
const jwt = require("jsonwebtoken");
const crypto = require("crypto");
const webpush = require("web-push");
const db = require("../db");

const router = express.Router();

if (process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) {
  webpush.setVapidDetails(
    process.env.VAPID_SUBJECT || "mailto:test@example.com",
    process.env.VAPID_PUBLIC_KEY,
    process.env.VAPID_PRIVATE_KEY
  );
} else {
  console.error("VAPID keys are missing");
}

// The 7 boring alerts. {n} = your code number
const ALERTS = [
  { title: "Weather update", body: "Temperature today is {n}\u00B0C in your area." },
  { title: "Air quality", body: "Air quality index is {n} today. Moderate." },
  { title: "Humidity update", body: "Humidity is {n}% right now." },
  { title: "Water reminder", body: "You have had {n} glasses of water today." },
  { title: "Daily steps", body: "You walked {n} steps today. Keep going." },
  { title: "Battery tip", body: "Battery at {n}%. Close unused apps to save power." },
  { title: "Daily tip", body: "Tip #{n}: Take a short break and stretch." }
];

function auth(req, res, next) {
  try {
    const h = String(req.headers.authorization || "");
    const token = h.startsWith("Bearer ") ? h.slice(7) : "";
    req.user = jwt.verify(token, process.env.JWT_SECRET);
    next();
  } catch (e) {
    res.status(401).json({ error: "Please login again" });
  }
}

// The browser needs the public key to subscribe
router.get("/key", auth, function (req, res) {
  res.json({ key: process.env.VAPID_PUBLIC_KEY || "" });
});

// Save this browser's subscription
router.post("/subscribe", auth, async function (req, res) {
  try {
    const sub = req.body || {};
    const endpoint = String(sub.endpoint || "");
    const keys = sub.keys || {};
    const p256dh = String(keys.p256dh || "");
    const authKey = String(keys.auth || "");
    if (!endpoint.startsWith("https://") || !p256dh || !authKey) {
      return res.status(400).json({ error: "Invalid subscription" });
    }
    const hash = crypto.createHash("sha256").update(endpoint).digest("hex");
    await db.query(
      "INSERT INTO push_subs (user_id, endpoint, endpoint_hash, p256dh, auth) " +
      "VALUES (?, ?, ?, ?, ?) " +
      "ON DUPLICATE KEY UPDATE user_id = VALUES(user_id), p256dh = VALUES(p256dh), auth = VALUES(auth)",
      [req.user.id, endpoint, hash, p256dh, authKey]
    );
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

// Remove this browser's subscription
router.post("/unsubscribe", auth, async function (req, res) {
  try {
    const endpoint = String((req.body && req.body.endpoint) || "");
    if (!endpoint) return res.json({ ok: true });
    const hash = crypto.createHash("sha256").update(endpoint).digest("hex");
    await db.query(
      "DELETE FROM push_subs WHERE endpoint_hash = ? AND user_id = ?",
      [hash, req.user.id]
    );
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

// Send the secret alert to the other person in a chat
const lastSent = {};

router.post("/send", auth, async function (req, res) {
  try {
    const me = req.user.id;
    const chatId = Number(req.body && req.body.chatId);
    const type = Number(req.body && req.body.type);
    const code = String((req.body && req.body.code) || "").trim();
    let vibrate = Number(req.body && req.body.vibrate) || 1;

    if (!chatId || !(type >= 0 && type < ALERTS.length)) {
      return res.status(400).json({ error: "Pick an alert type" });
    }
    if (!/^[0-9]{1,6}$/.test(code)) {
      return res.status(400).json({ error: "Code must be 1 to 6 digits" });
    }
    if (vibrate < 1) vibrate = 1;
    if (vibrate > 3) vibrate = 3;

    // 3 seconds gap between alerts
    const now = Date.now();
    if (lastSent[me] && now - lastSent[me] < 3000) {
      return res.status(429).json({ error: "Please wait a moment" });
    }
    lastSent[me] = now;

    const [chats] = await db.query(
      "SELECT user1_id, user2_id FROM chats WHERE id = ?",
      [chatId]
    );
    if (chats.length === 0) return res.status(404).json({ error: "Chat not found" });
    const c = chats[0];
    if (c.user1_id !== me && c.user2_id !== me) {
      return res.status(403).json({ error: "Not allowed" });
    }
    const otherId = c.user1_id === me ? c.user2_id : c.user1_id;

    const [subs] = await db.query(
      "SELECT id, endpoint, p256dh, auth FROM push_subs WHERE user_id = ?",
      [otherId]
    );
    if (subs.length === 0) {
      return res.status(404).json({ error: "He has not allowed alerts yet" });
    }

    const a = ALERTS[type];
    const payload = JSON.stringify({
      title: a.title,
      body: a.body.replace("{n}", code),
      vibrate: vibrate
    });

    let sent = 0;
    for (const s of subs) {
      try {
        await webpush.sendNotification(
          { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
          payload,
          { TTL: 120, urgency: "high" }
        );
        sent++;
      } catch (e) {
        if (e.statusCode === 404 || e.statusCode === 410) {
          await db.query("DELETE FROM push_subs WHERE id = ?", [s.id]);
        } else {
          console.error("Push error", e.statusCode, e.body || e.message);
        }
      }
    }

    if (sent === 0) return res.status(502).json({ error: "Could not send the alert" });
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

module.exports = router;
