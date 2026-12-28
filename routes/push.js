const express = require("express");
const jwt = require("jsonwebtoken");
const crypto = require("crypto");
const webpush = require("web-push");
const db = require("../db");

const router = express.Router();

let fcm = null;
try {
  if (process.env.FIREBASE_SERVICE_ACCOUNT) {
    const admin = require("firebase-admin");
    admin.initializeApp({
      credential: admin.credential.cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT))
    });
    fcm = admin.messaging();
  }
} catch (e) {
  console.error("Firebase start failed", e.message);
}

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

// Unread messages for the icon number
router.get("/unread", auth, async function (req, res) {
  try {
    res.json({ count: await unreadTotal(req.user.id) });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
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

/* ---------- Phone (APK) push ---------- */
router.post("/fcm-token", auth, async function (req, res) {
  try {
    const token = String((req.body && req.body.token) || "").trim();
    if (!token || token.length > 255) return res.status(400).json({ error: "Invalid token" });
    await db.query(
      "INSERT INTO fcm_tokens (user_id, token) VALUES (?, ?) ON DUPLICATE KEY UPDATE user_id = VALUES(user_id)",
      [req.user.id, token]
    );
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

router.post("/fcm-remove", auth, async function (req, res) {
  try {
    const token = String((req.body && req.body.token) || "").trim();
    if (token) await db.query("DELETE FROM fcm_tokens WHERE token = ? AND user_id = ?", [token, req.user.id]);
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

async function sendFcm(toId, p) {
  if (!fcm) return;
  try {
    const [rows] = await db.query("SELECT id, token FROM fcm_tokens WHERE user_id = ?", [toId]);
    if (rows.length === 0) return;
    const data = {};
    Object.keys(p || {}).forEach(function (k) { data[k] = String(p[k]); });
    for (const r of rows) {
      try {
               await fcm.send({
          token: r.token,
          data: data,
          android: { priority: "high", ttl: data.kind === "call" ? 30000 : 2419200000 }
        });
      } catch (e) {
        const c = String(e.code || "");
        if (c.indexOf("not-registered") >= 0 || c.indexOf("invalid") >= 0) {
          await db.query("DELETE FROM fcm_tokens WHERE id = ?", [r.id]);
        } else {
          console.error("FCM error", c);
        }
      }
    }
  } catch (e) {
    console.error("sendFcm failed", e);
  }
}
router.sendFcm = sendFcm;

async function hasFcm(uid) {
  if (!fcm) return false;
  try {
    const [r] = await db.query("SELECT id FROM fcm_tokens WHERE user_id = ? LIMIT 1", [uid]);
    return r.length > 0;
  } catch (e) { return false; }
}

/* ---------- Normal message notifications ---------- */

// Read my "Message notifications" setting (1, 2 or 3)
router.get("/msgsetting", auth, async function (req, res) {
  try {
    const [rows] = await db.query("SELECT msg_notif FROM users WHERE id = ?", [req.user.id]);
    let mode = rows.length ? Number(rows[0].msg_notif) : 1;
    if (mode !== 1 && mode !== 2 && mode !== 3) mode = 1;
    res.json({ mode: mode });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

// Save my "Message notifications" setting
router.post("/msgsetting", auth, async function (req, res) {
  try {
    const mode = Number(req.body && req.body.mode);
    if (mode !== 1 && mode !== 2 && mode !== 3) {
      return res.status(400).json({ error: "Invalid choice" });
    }
    await db.query("UPDATE users SET msg_notif = ? WHERE id = ?", [mode, req.user.id]);
    res.json({ ok: true, mode: mode });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

/* ---------- Panic button settings ---------- */

const PANIC_KINDS = ["url", "lock", "both", "lockclose", "logout"];

// Clean the panic settings (5 URLs, no dynIdx)
function cleanPanic(c) {
  c = c && typeof c === "object" ? c : {};
  const urls = [];
  const raw = Array.isArray(c.urls) ? c.urls : [];
  for (let i = 0; i < 5; i++) {
    urls.push(String(raw[i] || "").trim().slice(0, 500));
  }
  let staticIdx = Math.floor(Number(c.staticIdx));
  if (!(staticIdx >= 0 && staticIdx <= 4)) staticIdx = 0;
  return {
    on: c.on === true,
    urls: urls,
    mode: c.mode === "dynamic" ? "dynamic" : "static",
    staticIdx: staticIdx,
    up: PANIC_KINDS.indexOf(c.up) >= 0 ? c.up : "url",
    down: PANIC_KINDS.indexOf(c.down) >= 0 ? c.down : "lock"
  };
}

router.get("/panic", auth, async function (req, res) {
  try {
    const [rows] = await db.query("SELECT panic_cfg FROM users WHERE id = ?", [req.user.id]);
    let cfg = null;
    if (rows.length && rows[0].panic_cfg) {
      try { cfg = cleanPanic(JSON.parse(rows[0].panic_cfg)); } catch (e) { cfg = null; }
    }
    res.json({ cfg: cfg });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

router.post("/panic", auth, async function (req, res) {
  try {
    const cfg = cleanPanic(req.body && req.body.cfg);
    await db.query("UPDATE users SET panic_cfg = ? WHERE id = ?", [JSON.stringify(cfg), req.user.id]);
    res.json({ ok: true, cfg: cfg });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

// Reply typed on a notification
router.post("/reply", auth, async function (req, res) {
  try {
    const chatId = Number(req.body && req.body.chatId);
    const text = String((req.body && req.body.text) || "").trim();
    if (!chatId || !text || text.length > 2000) {
      return res.status(400).json({ error: "Invalid message" });
    }
    const fn = req.app.get("sendReply");
    if (!fn) return res.status(500).json({ error: "Server error" });
    const r = await fn(req.user.id, chatId, text);
    if (r && r.error) return res.status(r.status || 400).json({ error: r.error });
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

// The phone got the notification: mark the message as delivered (2 grey ticks)
router.post("/delivered", auth, async function (req, res) {
  try {
    const messageId = Number(req.body && req.body.messageId);
    if (!messageId) return res.json({ ok: true });
    const fn = req.app.get("markDelivered");
    if (fn) await fn(req.user.id, messageId);
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});
// Mark as read button on the notification
router.post("/mark-read", auth, async function (req, res) {
  try {
    const chatId = Number(req.body && req.body.chatId);
    if (!chatId) return res.json({ ok: true });
    const fn = req.app.get("markSeen");
    if (fn) await fn(req.user.id, chatId);
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});
// Group reply typed on a notification
router.post("/group-reply", auth, async function (req, res) {
  try {
    const groupId = Number(req.body && req.body.groupId);
    const text = String((req.body && req.body.text) || "").trim();
    if (!groupId || !text || text.length > 2000) {
      return res.status(400).json({ error: "Invalid message" });
    }
    const fn = req.app.get("sendGroupReply");
    if (!fn) return res.status(500).json({ error: "Server error" });
    const r = await fn(req.user.id, groupId, text);
    if (r && r.error) return res.status(r.status || 400).json({ error: r.error });
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

// Group Mark as read button on the notification
router.post("/group-mark-read", auth, async function (req, res) {
  try {
    const groupId = Number(req.body && req.body.groupId);
    if (!groupId) return res.json({ ok: true });
    const fn = req.app.get("markGroupSeen");
    if (fn) await fn(req.user.id, groupId);
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});// Locked text is sent along, so the receiver's own device can open it
async function lockedParts(toId, msg) {
  try {
    const text = String(msg.text || "");
    if (text.indexOf("e2e1.") !== 0 || text.length > 2500) return {};
    const [r] = await db.query("SELECT public_key FROM user_keys WHERE id = ? AND user_id = ?",
      [Number(text.split(".")[1]), Number(msg.sender_id)]);
    return r.length ? { enc: text, pub: r[0].public_key, toId: String(toId) } : {};
  } catch (e) {
    return {};
  }
}
function previewOf(msg) {
  const t = String(msg.text || "").trim();
    if (t.indexOf("e2e1.") === 0) return "\uD83D\uDD12 New message";
  if (t) return t.length > 120 ? t.slice(0, 120) + "..." : t;
  if (msg.image_url) return "Photo";
  if (msg.media_type === "video") return "Video";
  if (msg.media_type === "audio") return "Voice message";
  if (msg.media_url) return "File";
  return "New message";
}

// Total unread MESSAGES for the icon number (max 99).
// Muted and hidden/locked chats and groups are NOT counted.
async function unreadTotal(uid) {
  uid = Number(uid);
  let total = 0;
  try {
    const [c] = await db.query(
      "SELECT COUNT(*) AS n FROM messages m " +
          "JOIN chats ch ON ch.id = m.chat_id " +
      "JOIN users u1 ON u1.id = ch.user1_id " +
      "JOIN users u2 ON u2.id = ch.user2_id " +
      "LEFT JOIN chat_prefs p ON p.chat_id = m.chat_id AND p.user_id = ? " +
      "WHERE (ch.user1_id = ? OR ch.user2_id = ?) " +
      "AND m.sender_id <> ? AND m.seen = 0 AND m.deleted = 0 " +
      "AND m.id > COALESCE(p.cleared_upto, 0) " +
      "AND COALESCE(p.muted, 0) = 0 AND COALESCE(p.locked, 0) = 0 " +
      "AND NOT EXISTS (SELECT 1 FROM message_hidden h WHERE h.message_id = m.id AND h.user_id = ?) " +
      "AND NOT EXISTS (SELECT 1 FROM user_blocks b WHERE b.blocker_id = ? AND b.blocked_id = m.sender_id)",
      [uid, uid, uid, uid, uid, uid]
    );
    total += Number(c[0].n) || 0;
  } catch (e) {
    console.error("unread chats failed", e);
  }
  try {
    const [g] = await db.query(
      "SELECT COUNT(*) AS n FROM group_messages gm " +
          "JOIN group_members mm ON mm.group_id = gm.group_id AND mm.user_id = ? " +
      "JOIN chat_groups g ON g.id = gm.group_id " +
      "LEFT JOIN group_prefs p ON p.group_id = gm.group_id AND p.user_id = ? " +
      "WHERE gm.sender_id <> ? AND gm.deleted = 0 AND gm.is_system = 0 " +
      "AND gm.id >= mm.visible_from " +
      "AND gm.id > COALESCE(p.cleared_upto, 0) " +
      "AND gm.id > COALESCE((SELECT r.last_read_id FROM group_reads r WHERE r.group_id = gm.group_id AND r.user_id = ?), 0) " +
      "AND COALESCE(p.locked, 0) = 0 " +
      "AND NOT (COALESCE(p.muted, 0) = 1 AND (p.muted_until IS NULL OR p.muted_until > ?)) " +
      "AND NOT EXISTS (SELECT 1 FROM group_message_hidden h WHERE h.message_id = gm.id AND h.user_id = ?)",
      [uid, uid, uid, uid, new Date(), uid]
    );
    total += Number(g[0].n) || 0;
  } catch (e) {
    console.error("unread groups failed", e);
  }
  return Math.min(total, 99);
}

// Called by server.js when a new message is created.
// toId = the person who receives the message.
async function notifyMessage(toId, msg) {
  try {
    const chatId = Number(msg.chat_id);

    // No subscription = his alerts are off
    const [subs] = await db.query(
      "SELECT id, endpoint, p256dh, auth FROM push_subs WHERE user_id = ?",
      [toId]
    );
      if (subs.length === 0 && !(await hasFcm(toId))) return;

    // Muted or locked chat
    const [prefs] = await db.query(
      "SELECT muted, locked, nickname FROM chat_prefs WHERE chat_id = ? AND user_id = ?",
      [chatId, toId]
    );
    const pr = prefs.length ? prefs[0] : {};
        const muted = Number(pr.muted) === 1;
    const locked = Number(pr.locked) === 1;

    // His notification choice
    const [us] = await db.query("SELECT msg_notif FROM users WHERE id = ?", [toId]);
    let mode = us.length ? Number(us[0].msg_notif) : 1;
    if (mode !== 1 && mode !== 2 && mode !== 3) mode = 1;

    let title = "New message";
    let body = "";
       if (!locked && !muted && mode !== 3) {
      let name = String(pr.nickname || "").trim();
      if (!name) {
        const [su] = await db.query("SELECT username FROM users WHERE id = ?", [Number(msg.sender_id)]);
        name = su.length ? String(su[0].username) : "New message";
      }
      title = name;
      body = mode === 1 ? previewOf(msg) : "New message";
    }

       const count = await unreadTotal(toId);
    const payload = JSON.stringify({
      kind: "msg",
      count: count,
      title: title,
      body: body,
           tag: "chat-" + chatId,
      chatId: locked ? 0 : chatId,
            canReply: !locked && !muted,
      muted: muted,
       msgId: Number(msg.id),
      ...(mode === 1 && !locked && !muted ? await lockedParts(toId, msg) : {})
    });
    if (!muted) sendFcm(toId, JSON.parse(payload));

    for (const s of subs) {
      try {
        await webpush.sendNotification(
          { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
          payload,
          { TTL: 2419200, urgency: "high" }
        );
      } catch (e) {
        if (e.statusCode === 404 || e.statusCode === 410) {
          await db.query("DELETE FROM push_subs WHERE id = ?", [s.id]);
        } else {
          console.error("Push error", e.statusCode, e.body || e.message);
        }
      }
    }
  } catch (e) {
    console.error("notifyMessage failed", e);
  }
}

router.notifyMessage = notifyMessage;

// GROUPS: notification for a new group message.
// toId = the member who receives it. msg = the group message (needs group_id, sender_name, text...).
// Skips muted groups. A locked group is private: "New message", no text, tap opens nothing.
async function notifyGroupMessage(toId, msg) {
  try {
    const groupId = Number(msg.group_id);
    if (!groupId) return;

    // No subscription = his alerts are off
    const [subs] = await db.query(
      "SELECT id, endpoint, p256dh, auth FROM push_subs WHERE user_id = ?",
      [toId]
    );
      if (subs.length === 0 && !(await hasFcm(toId))) return;

        // Muted or locked group
    let pr = {};
    try {
      const [prefs] = await db.query(
        "SELECT muted, muted_until, locked FROM group_prefs WHERE group_id = ? AND user_id = ?",
        [groupId, toId]
      );
      pr = prefs.length ? prefs[0] : {};
    } catch (e0) {
      pr = {};
    }
   const [mu] = await db.query("SELECT username FROM users WHERE id = ?", [toId]);
const tagged = mu.length > 0 && new RegExp("@" + mu[0].username.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(?![A-Za-z0-9_])", "i").test(String(msg.text || ""));
if (!tagged && Number(pr.muted) === 1 && (!pr.muted_until || new Date(pr.muted_until).getTime() > Date.now())) return;
    const locked = Number(pr.locked) === 1;

    // His notification choice
    const [us] = await db.query("SELECT msg_notif FROM users WHERE id = ?", [toId]);
    let mode = us.length ? Number(us[0].msg_notif) : 1;
    if (mode !== 1 && mode !== 2 && mode !== 3) mode = 1;

    let title = "New message";
    let body = "";
    if (!locked && mode !== 3) {
      const [gr] = await db.query("SELECT name FROM chat_groups WHERE id = ?", [groupId]);
      const gname = gr.length ? String(gr[0].name) : "Group";
      const who = String(msg.sender_name || "").trim() || "Someone";
      title = gname;
      body = mode === 1 ? previewOf(msg) : "sent a message";
      if (tagged) body = who + " mentioned you" + (mode === 1 ? ": " + previewOf(msg) : "");
    }

        const count = await unreadTotal(toId);
    const payload = JSON.stringify({
      kind: "msg",
      count: count,
      title: title,
      body: body,
            tag: "group-" + groupId,
      sender: (!locked && mode !== 3) ? (String(msg.sender_name || "").trim() || "Someone") : "",
      chatId: 0,
      groupId: locked ? 0 : groupId,
       canReply: !locked,
      msgId: 0
    });
    sendFcm(toId, JSON.parse(payload));

    for (const s of subs) {
      try {
        await webpush.sendNotification(
          { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
          payload,
          { TTL: 2419200, urgency: "high" }
        );
      } catch (e) {
        if (e.statusCode === 404 || e.statusCode === 410) {
          await db.query("DELETE FROM push_subs WHERE id = ?", [s.id]);
        } else {
          console.error("Push error", e.statusCode, e.body || e.message);
        }
      }
    }
  } catch (e) {
    console.error("notifyGroupMessage failed", e);
  }
}

router.notifyGroupMessage = notifyGroupMessage;

// Called by server.js when a reminder is due.
// payload = { kind: "reminder", title, body, tag, chatId, groupId }
async function notifyReminder(toId, payload) {
  try {
    const [subs] = await db.query(
      "SELECT id, endpoint, p256dh, auth FROM push_subs WHERE user_id = ?",
      [toId]
    );
       if (subs.length === 0 && !(await hasFcm(toId))) return;

    const out = Object.assign({}, payload || {}, { count: await unreadTotal(toId) });
    const data = JSON.stringify(out);
    sendFcm(toId, out);
    for (const s of subs) {
      try {
        await webpush.sendNotification(
          { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
          data,
          { TTL: 3600, urgency: "high" }
        );
      } catch (e) {
        if (e.statusCode === 404 || e.statusCode === 410) {
          await db.query("DELETE FROM push_subs WHERE id = ?", [s.id]);
        } else {
          console.error("Push error", e.statusCode, e.body || e.message);
        }
      }
    }
  } catch (e) {
    console.error("notifyReminder failed", e);
  }
}

router.notifyReminder = notifyReminder;
// Called by server.js for an incoming call, and to close the call notification.
// payload = { kind: "call" | "call_end", title, body, tag, callId, chatId, video, locked }
async function notifyCall(toId, payload) {
  try {
    const [subs] = await db.query(
      "SELECT id, endpoint, p256dh, auth FROM push_subs WHERE user_id = ?",
      [toId]
    );
       if (subs.length === 0 && !(await hasFcm(toId))) return;

    const data = JSON.stringify(payload || {});
    sendFcm(toId, payload);
    for (const s of subs) {
      try {
        await webpush.sendNotification(
          { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
          data,
          { TTL: 30, urgency: "high" }
        );
      } catch (e) {
        if (e.statusCode === 404 || e.statusCode === 410) {
          await db.query("DELETE FROM push_subs WHERE id = ?", [s.id]);
        } else {
          console.error("Push error", e.statusCode, e.body || e.message);
        }
      }
    }
  } catch (e) {
    console.error("notifyCall failed", e);
  }
}

router.notifyCall = notifyCall;

// Decline button on the call notification
router.post("/call-decline", auth, async function (req, res) {
  try {
    const callId = Number(req.body && req.body.callId);
    if (!callId) return res.json({ ok: true });
    const fn = req.app.get("callDecline");
    if (fn) await fn(req.user.id, callId);
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});
module.exports = router;
