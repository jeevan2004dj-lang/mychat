const express = require("express");
const jwt = require("jsonwebtoken");
const db = require("../db");
const pushRoutes = require("./push");

const router = express.Router();
let io = null;

/* ======================================================================
   SAFE TRIP (one-to-one chats only)
   States of a trip:
     active   = waiting for the time she set
     alerting = time is up, waiting for her answer (grace time)
     sharing  = no answer: her live location is shown to the receiver
     done     = she tapped "Reached safely"
   "Need more time" puts the trip back to "active" with a new time.

   API (all need the login token):
     GET  /api/safetrip/prefs
     POST /api/safetrip/prefs            { graceSec }
     GET  /api/safetrip/current?chatId=  -> my trip + the other person's trip in this chat
     GET  /api/safetrip/:id
     POST /api/safetrip/create           { chatId, note, dueMs, graceSec, lat, lng }
     POST /api/safetrip/:id/location     { lat, lng }
     POST /api/safetrip/:id/respond      { action: "reached" | "more", minutes }
     POST /api/safetrip/:id/watching     (receiver taps "I'm watching")
   SOCKET events sent to the page:
     safetrip_due     { trip_id, chat_id, role, sender_name, receiver_name, note, grace_sec }
     safetrip_update  { trip_id, chat_id, state }
     safetrip_pos     { trip_id, chat_id, lat, lng, last_ms }
   ====================================================================== */

const OPEN = ["active", "alerting", "sharing"];
const STALE_MS = 90 * 1000;          // no new location for this long = "location stopped"
const MAX_AHEAD_MS = 24 * 3600000;   // the trip time must be within 24 hours
const GRACE_MIN = 60;                // seconds
const GRACE_MAX = 1800;              // seconds

const SEL =
  "SELECT t.*, su.username AS sender_name, ru.username AS receiver_name, " +
  "(SELECT GROUP_CONCAT(CONCAT(b.user_id, ':', b.watching_ms, ':', b.chat_id, ':', bu.username) SEPARATOR ',') FROM safetrip_backups b JOIN users bu ON bu.id = b.user_id WHERE b.trip_id = t.id) AS bk " +
  "FROM safe_trips t " +
  "JOIN users su ON su.id = t.sender_id JOIN users ru ON ru.id = t.receiver_id ";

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

function wrap(fn) {
  return function (req, res) {
    Promise.resolve(fn(req, res)).catch(function (e) {
      console.error(e);
      res.status(500).json({ error: "Server error" });
    });
  };
}

router.setIo = function (x) { io = x; };

function emitTo(uid, ev, payload) {
  if (io) io.to("user:" + uid).emit(ev, payload);
}

/* ---------- Small helpers ---------- */
function toNum(v) {
  if (v === null || v === undefined || v === "") return NaN;
  return Number(v);
}
function validLatLng(lat, lng) {
  return isFinite(lat) && isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
}
function cleanGrace(v, fallback) {
  const g = Math.floor(Number(v));
  return (g >= GRACE_MIN && g <= GRACE_MAX) ? g : fallback;
}
function minText(sec) {
  const m = Math.max(1, Math.round(Number(sec) / 60));
  return m === 1 ? "1 minute" : m + " minutes";
}
// time in India (IST), like "10:42 PM"
function istTime(ms) {
  return new Date(Number(ms)).toLocaleTimeString("en-IN", {
    timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit", hour12: true
  });
}
// website address used in links (taken from the request when the trip is created)
function baseUrl(req) {
  let b = String(process.env.APP_URL || "").trim();
  if (!b) {
    const proto = String(req.headers["x-forwarded-proto"] || req.protocol || "https").split(",")[0].trim();
    const host = String(req.headers.host || "").trim();
    if (host) b = proto + "://" + host;
  }
  b = b.replace(/\/+$/, "");
  if (!/^https?:\/\/[A-Za-z0-9._:\-]+$/.test(b)) return "";
  return b.slice(0, 200);
}
function cardText(kind, t, extra) {
  const lines = [
    "[[safetrip:" + kind + "]]",
    "Name: " + t.sender_name,
    "Trip: " + t.note,
    ((kind === "start" || kind === "edit") ? "Arrives by: " : "Was due: ") + istTime(t.due_ms)
  ];
  if (extra) lines.push(extra);
  return lines.join("\n");
}
function tripUrl(t) {
  return String(t.base_url || "") + "/safetrip.html?trip=" + Number(t.id);
}

function parseBk(t) {
  return String((t && t.bk) || "").split(",").filter(Boolean).map(function (s) {
    const p = s.split(":");
    return { id: Number(p[0]), watching_ms: Number(p[1]) || 0, chat_id: Number(p[2]), name: p.slice(3).join(":") };
  });
}
function allNames(t) {
  return [t.receiver_name].concat(parseBk(t).map(function (x) { return x.name; })).join(", ");
}
function isBackupOf(t, uid) {
  return parseBk(t).some(function (b) { return b.id === Number(uid); });
}
async function eachBackup(t, fn) {
  const sid = Number(t.sender_id);
  const list = parseBk(t);
  for (let i = 0; i < list.length; i++) {
    try {
      if (await blockedEither(sid, list[i].id)) continue;
      await fn(list[i]);
    } catch (e) {
      console.error("Safe Trip backup failed", e);
    }
  }
}
async function getChat(chatId) {
  const [rows] = await db.query("SELECT id, user1_id, user2_id FROM chats WHERE id = ?", [chatId]);
  return rows.length ? rows[0] : null;
}

async function blockedEither(a, b) {
  try {
    const [r] = await db.query(
      "SELECT 1 FROM user_blocks WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?) LIMIT 1",
      [Number(a), Number(b), Number(b), Number(a)]
    );
    return r.length > 0;
  } catch (e) {
    console.error(e);
    return false;
  }
}

async function getGrace(uid) {
  const [r] = await db.query("SELECT grace_sec FROM safetrip_prefs WHERE user_id = ?", [uid]);
  return r.length ? cleanGrace(r[0].grace_sec, GRACE_MIN) : GRACE_MIN;
}

async function findOne(where, params) {
  const [rows] = await db.query(SEL + where + " ORDER BY t.id DESC LIMIT 1", params);
  return rows.length ? rows[0] : null;
}
function loadTrip(id) {
  return findOne("WHERE t.id = ?", [id]);
}

// What the page gets. The receiver sees her location ONLY while state = "sharing".
function tripView(t, uid) {
  const now = Date.now();
  const role = Number(uid) === Number(t.sender_id) ? "sender" : "receiver";
  const state = String(t.state);
  const open = OPEN.indexOf(state) >= 0;
  const lastMs = Number(t.last_ms) || 0;
  const hasLoc = t.lat !== null && t.lat !== undefined && t.lng !== null && t.lng !== undefined;
  const showLoc = role === "sender" || state === "sharing";
  const bks = parseBk(t);
  let watchMs = Number(t.watching_ms) || 0;
  const mineBk = bks.filter(function (x) { return x.id === Number(uid); })[0];
  if (mineBk) watchMs = mineBk.watching_ms;
  else if (role === "sender") bks.forEach(function (x) { watchMs = Math.max(watchMs, x.watching_ms); });
  return {
    id: Number(t.id),
    chat_id: Number(t.chat_id),
    role: role,
    sender_id: Number(t.sender_id),
    receiver_id: Number(t.receiver_id),
    sender_name: String(t.sender_name || ""),
    receiver_name: String(t.receiver_name || ""),
    note: String(t.note || ""),
    state: state,
    due_ms: Number(t.due_ms),
    grace_sec: Number(t.grace_sec),
    alert_ms: Number(t.alert_ms) || 0,
    share_ms: Number(t.share_ms) || 0,
    ended_ms: Number(t.ended_ms) || 0,
    extend_count: Number(t.extend_count) || 0,
       watching_ms: watchMs,
    backups: role === "sender" ? bks.map(function (x) { return x.name; }) : [],
    lat: showLoc && hasLoc ? Number(t.lat) : null,
    lng: showLoc && hasLoc ? Number(t.lng) : null,
    last_ms: showLoc ? lastMs : 0,
    stale: open && (now - Math.max(lastMs, Number(t.ref_ms) || 0)) > STALE_MS,
    now_ms: now
  };
}

/* ---------- Sending alerts ---------- */
async function pushTo(uid, payload) {
  try {
    if (pushRoutes.notifyReminder) await pushRoutes.notifyReminder(Number(uid), payload);
  } catch (e) {
    console.error("Safe Trip push failed", e);
  }
}

function emitUpdate(t, toReceiver) {
  const p = { trip_id: Number(t.id), chat_id: Number(t.chat_id), state: String(t.state) };
  emitTo(Number(t.sender_id), "safetrip_update", p);
   if (toReceiver) emitTo(Number(t.receiver_id), "safetrip_update", p);
  if (toReceiver) parseBk(t).forEach(function (bk) { emitTo(bk.id, "safetrip_update", p); });
}

function dueInfo(t, role) {
  return {
    trip_id: Number(t.id),
    chat_id: Number(t.chat_id),
    role: role,
    sender_name: String(t.sender_name || ""),
    receiver_name: String(t.receiver_name || ""),
    note: String(t.note || ""),
    grace_sec: Number(t.grace_sec)
  };
}

// A normal chat message sent in her name (shows for both people)
async function postChat(t, text, chatId, toId) {
  if (chatId) t = Object.assign({}, t, { chat_id: chatId, receiver_id: toId });
  try {
    const sid = Number(t.sender_id);
    const rid = Number(t.receiver_id);
    const [result] = await db.query(
      "INSERT INTO messages (chat_id, sender_id, text, reply_to, forwarded, image_url) VALUES (?, ?, ?, ?, ?, ?)",
      [Number(t.chat_id), sid, text, null, 0, null]
    );
    const msg = {
      id: result.insertId,
      chat_id: Number(t.chat_id),
      sender_id: sid,
      text: text,
      image_url: null,
      seen: 0,
      delivered: false,
      edited: 0,
      deleted: 0,
      forwarded: 0,
      reply_to: null,
      reply_text: null,
      reply_sender: null,
      reply_deleted: 0,
      reactions: [],
      created_at: new Date().toISOString()
    };
    emitTo(sid, "new_message", msg);
    if (!(await blockedEither(sid, rid))) emitTo(rid, "new_message", msg);
  } catch (e) {
    console.error("Safe Trip chat message failed", e);
  }
}

// The time is up: ask her, tell the receiver
async function onDue(t) {
  await onDueMain(t);
  await eachBackup(t, async function (bk) {
    await pushTo(bk.id, {
      kind: "reminder",
      title: "Safe Trip: " + t.sender_name,
      body: t.sender_name + "'s time is up. Waiting for a reply.",
      tag: "trip-r-" + t.id,
      url: tripUrl(t)
    });
    emitTo(bk.id, "safetrip_due", Object.assign(dueInfo(t, "receiver"), { chat_id: bk.chat_id }));
  });
}
async function onDueMain(t) {
  const sid = Number(t.sender_id);
  const rid = Number(t.receiver_id);
  const url = tripUrl(t);
  const blocked = await blockedEither(sid, rid);

  await pushTo(sid, {
    kind: "safetrip",
    title: "Safe Trip: are you safe?",
    body: "Your time is up. Answer within " + minText(t.grace_sec) + " or your live location will be shared with " + allNames(t) + ".",
    tag: "trip-" + t.id,
    tripId: Number(t.id),
    url: url,
    actions: true
  });
  emitTo(sid, "safetrip_due", dueInfo(t, "sender"));

  if (!blocked) {
    await pushTo(rid, {
      kind: "reminder",
      title: "Safe Trip: " + t.sender_name,
      body: t.sender_name + "'s time is up. Waiting for a reply.",
      tag: "trip-r-" + t.id,
      url: url
    });
    emitTo(rid, "safetrip_due", dueInfo(t, "receiver"));
  }
  emitUpdate(t, !blocked);
}

// She did not answer in time: push + chat message + live location starts
async function onShare(t) {
  await onShareMain(t);
  const url = tripUrl(t);
  await eachBackup(t, async function (bk) {
    await postChat(t, cardText("alert", t, url), bk.chat_id, bk.id);
    await pushTo(bk.id, {
      kind: "reminder",
      title: "\u26A0\uFE0F " + t.sender_name + " did not respond",
      body: "Live location is being shared. Tap to open the map.",
      tag: "trip-r-" + t.id,
      url: url
    });
  });
}
async function onShareMain(t) {
  const sid = Number(t.sender_id);
  const rid = Number(t.receiver_id);
  const url = tripUrl(t);
  const blocked = await blockedEither(sid, rid);

  await pushTo(sid, {
    kind: "safetrip",
    title: "Safe Trip: your location is being shared",
    body: "You did not answer. " + allNames(t) + " can see your live location. Tap Reached safely to stop.",
    tag: "trip-" + t.id,
    tripId: Number(t.id),
    url: url,
    actions: true
  });
  emitUpdate(t, !blocked);
  if (blocked) return;

  await postChat(t, cardText("alert", t, url));
  await pushTo(rid, {
    kind: "reminder",
    title: "\u26A0\uFE0F " + t.sender_name + " did not respond",
    body: "Live location is being shared. Tap to open the map.",
    tag: "trip-r-" + t.id,
    url: url
  });
}

// She answered (Reached safely / Need more time)
async function afterRespond(t, prev, action, mins) {
  await afterRespondMain(t, prev, action, mins);
  if (action === "more") await db.query("UPDATE safetrip_backups SET watching_ms = 0 WHERE trip_id = ?", [Number(t.id)]);
  if (!(prev === "alerting" || prev === "sharing")) return;
  const wasSharing = prev === "sharing";
  await eachBackup(t, async function (bk) {
    if (action === "reached") {
      if (wasSharing) await postChat(t, cardText("safe", t, "Reached at: " + istTime(Date.now())), bk.chat_id, bk.id);
      await pushTo(bk.id, {
        kind: "reminder",
        title: "\u2705 " + t.sender_name + " is safe",
        body: wasSharing ? "Reached safely. Live location sharing stopped." : "Reached safely.",
        tag: "trip-r-" + t.id,
        url: tripUrl(t)
      });
    } else {
      if (wasSharing) await postChat(t, cardText("more", t, "Extra time: " + mins + " min"), bk.chat_id, bk.id);
      await pushTo(bk.id, {
        kind: "reminder",
        title: t.sender_name + " needs more time",
        body: "Extra " + mins + " min." + (wasSharing ? " Live location sharing stopped." : ""),
        tag: "trip-r-" + t.id,
        url: tripUrl(t)
      });
    }
  });
}
async function afterRespondMain(t, prev, action, mins) {
  const rid = Number(t.receiver_id);
  const sid = Number(t.sender_id);
  const blocked = await blockedEither(sid, rid);
  emitUpdate(t, !blocked);
  const wasAlerted = prev === "alerting" || prev === "sharing";
  if (!wasAlerted || blocked) return;

  const url = tripUrl(t);
  const wasSharing = prev === "sharing";
  if (action === "reached") {
    if (wasSharing) await postChat(t, cardText("safe", t, "Reached at: " + istTime(Date.now())));
    await pushTo(rid, {
      kind: "reminder",
      title: "\u2705 " + t.sender_name + " is safe",
      body: wasSharing ? "Reached safely. Live location sharing stopped." : "Reached safely.",
      tag: "trip-r-" + t.id,
      url: url
    });
  } else {
    if (wasSharing) await postChat(t, cardText("more", t, "Extra time: " + mins + " min"));
    await pushTo(rid, {
      kind: "reminder",
      title: t.sender_name + " needs more time",
      body: "Extra " + mins + " min." + (wasSharing ? " Live location sharing stopped." : ""),
      tag: "trip-r-" + t.id,
      url: url
    });
  }
}

/* ---------- Tables ---------- */
router.ensureTables = async function () {
  try {
    await db.query(
      "CREATE TABLE IF NOT EXISTS safe_trips (" +
      "id INT AUTO_INCREMENT PRIMARY KEY, " +
      "chat_id INT NOT NULL, " +
      "sender_id INT NOT NULL, " +
      "receiver_id INT NOT NULL, " +
      "note VARCHAR(200) NOT NULL DEFAULT '', " +
      "base_url VARCHAR(200) NOT NULL DEFAULT '', " +
      "state VARCHAR(10) NOT NULL DEFAULT 'active', " +
      "due_ms BIGINT NOT NULL, " +
      "grace_sec INT NOT NULL DEFAULT 60, " +
      "alert_ms BIGINT NOT NULL DEFAULT 0, " +
      "share_ms BIGINT NOT NULL DEFAULT 0, " +
      "ended_ms BIGINT NOT NULL DEFAULT 0, " +
      "extend_count INT NOT NULL DEFAULT 0, " +
      "lat DOUBLE NULL, " +
      "lng DOUBLE NULL, " +
      "last_ms BIGINT NOT NULL DEFAULT 0, " +
      "ref_ms BIGINT NOT NULL DEFAULT 0, " +
      "watching_ms BIGINT NOT NULL DEFAULT 0, " +
      "sender_stale TINYINT NOT NULL DEFAULT 0, " +
      "recv_stale TINYINT NOT NULL DEFAULT 0, " +
      "INDEX (state, due_ms), " +
      "INDEX (sender_id, state), " +
      "INDEX (receiver_id, state))"
    );
    await db.query(
      "CREATE TABLE IF NOT EXISTS safetrip_prefs (" +
      "user_id INT NOT NULL PRIMARY KEY, " +
          "grace_sec INT NOT NULL DEFAULT 60)"
    );
    await db.query(
      "CREATE TABLE IF NOT EXISTS safetrip_backups (" +
      "trip_id INT NOT NULL, " +
      "user_id INT NOT NULL, " +
      "chat_id INT NOT NULL, " +
      "watching_ms BIGINT NOT NULL DEFAULT 0, " +
      "PRIMARY KEY (trip_id, user_id))"
    );
  } catch (e) {
    console.error("Could not set up Safe Trip tables", e);
  }
};

/* ---------- Routes ---------- */

// My saved grace time
router.get("/prefs", auth, wrap(async function (req, res) {
  res.json({ grace_sec: await getGrace(Number(req.user.id)) });
}));

// Save my grace time (also used by my trip that is still waiting)
router.post("/prefs", auth, wrap(async function (req, res) {
  const me = Number(req.user.id);
  const g = Math.floor(Number(req.body && req.body.graceSec));
  if (!(g >= GRACE_MIN && g <= GRACE_MAX)) {
    return res.status(400).json({ error: "Pick a grace time between 1 and 30 minutes" });
  }
  await db.query(
    "INSERT INTO safetrip_prefs (user_id, grace_sec) VALUES (?, ?) ON DUPLICATE KEY UPDATE grace_sec = VALUES(grace_sec)",
    [me, g]
  );
  await db.query("UPDATE safe_trips SET grace_sec = ? WHERE sender_id = ? AND state = 'active'", [g, me]);
  res.json({ ok: true, grace_sec: g });
}));

// For the page opened from a chat: my trip, and the other person's trip (only when alerting or sharing)
router.get("/current", auth, wrap(async function (req, res) {
  const me = Number(req.user.id);
  const chatId = Number(req.query.chatId);
  if (!chatId) return res.status(400).json({ error: "Invalid chat" });
  const chat = await getChat(chatId);
  if (!chat || (chat.user1_id !== me && chat.user2_id !== me)) {
    return res.status(403).json({ error: "Not allowed" });
  }
  const otherId = chat.user1_id === me ? chat.user2_id : chat.user1_id;
  const [ou] = await db.query("SELECT username FROM users WHERE id = ?", [otherId]);

  const mine = await findOne("WHERE t.sender_id = ? AND t.state IN ('active','alerting','sharing')", [me]);
  let theirs = await findOne(
    "WHERE t.sender_id = ? AND t.receiver_id = ? AND t.chat_id = ? AND t.state IN ('alerting','sharing')",
    [otherId, me, chatId]
  );
  if (theirs && (await blockedEither(me, otherId))) theirs = null;
  if (!theirs) {
    theirs = await findOne(
      "WHERE t.id IN (SELECT trip_id FROM safetrip_backups WHERE user_id = ? AND chat_id = ?) AND t.state IN ('alerting','sharing')",
      [me, chatId]
    );
    if (theirs && (await blockedEither(me, Number(theirs.sender_id)))) theirs = null;
  }

  res.json({
    me_id: me,
    other_id: Number(otherId),
    other_name: ou.length ? String(ou[0].username) : "",
    grace_sec: await getGrace(me),
    mine: mine ? tripView(mine, me) : null,
    theirs: theirs ? tripView(theirs, me) : null
  });
}));

// Start a trip (location is a must)
router.post("/create", auth, wrap(async function (req, res) {
  const me = Number(req.user.id);
  const b = req.body || {};
  const chatId = Number(b.chatId);
  const note = String(b.note || "").trim().slice(0, 100) || "Safe trip";
  const dueMs = Math.floor(Number(b.dueMs));
  const lat = toNum(b.lat);
  const lng = toNum(b.lng);
  const now = Date.now();

  if (!chatId) return res.status(400).json({ error: "Invalid chat" });
  if (!validLatLng(lat, lng)) {
    return res.status(400).json({
      error: "Please turn on your location. If anything goes wrong, your live location will be shown to the receiver.",
      code: "no_location"
    });
  }
  if (!(dueMs >= now + 60000)) return res.status(400).json({ error: "Pick a time at least 1 minute from now" });
  if (dueMs > now + MAX_AHEAD_MS) return res.status(400).json({ error: "Pick a time within the next 24 hours" });

  const chat = await getChat(chatId);
  if (!chat || (chat.user1_id !== me && chat.user2_id !== me)) {
    return res.status(403).json({ error: "Not allowed" });
  }
  const otherId = Number(chat.user1_id === me ? chat.user2_id : chat.user1_id);
  if (await blockedEither(me, otherId)) {
    return res.status(403).json({ error: "Safe Trip cannot be started with this contact" });
  }

  const running = await findOne("WHERE t.sender_id = ? AND t.state IN ('active','alerting','sharing')", [me]);
  if (running) return res.status(400).json({ error: "You already have a Safe Trip running", trip: tripView(running, me) });

  const grace = cleanGrace(b.graceSec, await getGrace(me));
  const [ins] = await db.query(
    "INSERT INTO safe_trips (chat_id, sender_id, receiver_id, note, base_url, state, due_ms, grace_sec, lat, lng, last_ms, ref_ms) " +
    "VALUES (?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, ?, ?)",
    [chatId, me, otherId, note, baseUrl(req), dueMs, grace, lat, lng, now, now]
  );
  await db.query(
    "INSERT INTO safetrip_prefs (user_id, grace_sec) VALUES (?, ?) ON DUPLICATE KEY UPDATE grace_sec = VALUES(grace_sec)",
    [me, grace]
  );
   const rawBk = Array.isArray(b.backups) ? b.backups : [];
  const bkIds = [];
  for (let i = 0; i < rawBk.length && bkIds.length < 3; i++) {
    const uid = Number(rawBk[i]);
    if (!uid || uid === me || uid === otherId || bkIds.indexOf(uid) >= 0) continue;
    const [cr] = await db.query(
      "SELECT id FROM chats WHERE (user1_id = ? AND user2_id = ?) OR (user1_id = ? AND user2_id = ?) LIMIT 1",
      [me, uid, uid, me]
    );
    if (!cr.length || (await blockedEither(me, uid))) continue;
    await db.query("INSERT INTO safetrip_backups (trip_id, user_id, chat_id) VALUES (?, ?, ?)", [ins.insertId, uid, cr[0].id]);
    bkIds.push(uid);
  }
  const t = await loadTrip(ins.insertId);
   emitTo(me, "safetrip_update", { trip_id: Number(t.id), chat_id: chatId, state: "active" });
  await postChat(t, cardText("start", t));
  await eachBackup(t, async function (bk) {
    await postChat(t, cardText("start", t), bk.chat_id, bk.id);
    await pushTo(bk.id, {
      kind: "reminder",
      title: "Safe Trip started: " + t.sender_name,
      body: t.note + ". Arrives by " + istTime(t.due_ms) + ".",
      tag: "trip-r-" + t.id,
      url: tripUrl(t)
    });
  });
  await pushTo(otherId, {
    kind: "reminder",
    title: "Safe Trip started: " + t.sender_name,
    body: t.note + ". Arrives by " + istTime(t.due_ms) + ".",
    tag: "trip-r-" + t.id,
    url: tripUrl(t)
  });
  res.json({ ok: true, trip: tripView(t, me) });
}));

// All my contacts (also locked chats) for the "Add people" popup
router.get("/contacts", auth, wrap(async function (req, res) {
  const me = Number(req.user.id);
  const chatId = Number(req.query.chatId) || 0;
  const [rows] = await db.query(
    "SELECT c.id AS chat_id, u.id AS other_id, u.username AS other_name FROM chats c " +
    "JOIN users u ON u.id = IF(c.user1_id = ?, c.user2_id, c.user1_id) " +
    "WHERE (c.user1_id = ? OR c.user2_id = ?) AND u.id <> ? AND c.id <> ? " +
    "ORDER BY u.username ASC",
    [me, me, me, me, chatId]
  );
  const seen = {};
  const out = [];
  for (let i = 0; i < rows.length; i++) {
    const oid = Number(rows[i].other_id);
    if (seen[oid]) continue;
    seen[oid] = true;
    if (await blockedEither(me, oid)) continue;
    out.push({ other_id: oid, other_name: String(rows[i].other_name) });
  }
  res.json({ contacts: out });
}));

// One trip (sender or receiver)
router.get("/:id", auth, wrap(async function (req, res) {
  const me = Number(req.user.id);
  const id = Number(req.params.id);
  const t = id ? await loadTrip(id) : null;
  if (!t || (Number(t.sender_id) !== me && Number(t.receiver_id) !== me && !isBackupOf(t, me))) {
    return res.status(404).json({ error: "Trip not found" });
  }
  if (Number(t.sender_id) !== me && (await blockedEither(me, Number(t.sender_id)))) {
    return res.status(403).json({ error: "Not allowed" });
  }
  res.json({ trip: tripView(t, me) });
}));

// Her phone sends her position (while the page is open)
router.post("/:id/location", auth, wrap(async function (req, res) {
  const me = Number(req.user.id);
  const id = Number(req.params.id);
  const lat = toNum(req.body && req.body.lat);
  const lng = toNum(req.body && req.body.lng);
  if (!id || !validLatLng(lat, lng)) return res.status(400).json({ error: "Invalid location" });

  const now = Date.now();
  const [r] = await db.query(
    "UPDATE safe_trips SET lat = ?, lng = ?, last_ms = ?, sender_stale = 0, recv_stale = 0 " +
    "WHERE id = ? AND sender_id = ? AND state IN ('active','alerting','sharing') AND last_ms <= ?",
    [lat, lng, now, id, me, now - 2500]
  );
  const t = await loadTrip(id);
  if (!t || Number(t.sender_id) !== me) return res.status(404).json({ error: "Trip not found" });

  if (r.affectedRows && t.state === "sharing") {
    const bl = parseBk(t);
    for (let i = 0; i < bl.length; i++) {
      if (!(await blockedEither(me, bl[i].id))) {
        emitTo(bl[i].id, "safetrip_pos", { trip_id: Number(t.id), chat_id: Number(t.chat_id), lat: lat, lng: lng, last_ms: now });
      }
    }
  }
  if (r.affectedRows && t.state === "sharing" && !(await blockedEither(me, Number(t.receiver_id)))) {
    emitTo(Number(t.receiver_id), "safetrip_pos", {
      trip_id: Number(t.id), chat_id: Number(t.chat_id), lat: lat, lng: lng, last_ms: now
    });
  }
  res.json({ ok: true, trip: tripView(t, me) });
}));

// Her answer: "Reached safely" or "Need more time"
router.post("/:id/respond", auth, wrap(async function (req, res) {
  const me = Number(req.user.id);
  const id = Number(req.params.id);
  const action = String((req.body && req.body.action) || "");
  if (!id || (action !== "reached" && action !== "more")) {
    return res.status(400).json({ error: "Invalid request" });
  }
  const t = await loadTrip(id);
  if (!t || Number(t.sender_id) !== me) return res.status(403).json({ error: "Not allowed" });

  const prev = String(t.state);
  if (OPEN.indexOf(prev) < 0) {
    return res.status(400).json({ error: "This trip has already ended", trip: tripView(t, me) });
  }

  const now = Date.now();
  let mins = 0;
  let r;
  if (action === "reached") {
    r = (await db.query(
      "UPDATE safe_trips SET state = 'done', ended_ms = ? WHERE id = ? AND state = ?",
      [now, id, prev]
    ))[0];
  } else {
    mins = Math.floor(Number(req.body && req.body.minutes));
    if (!(mins >= 1 && mins <= 240)) return res.status(400).json({ error: "Pick the extra time" });
    // before the time is up the extra time is added to her time, after that it starts from now
    const newDue = prev === "active" ? Number(t.due_ms) + mins * 60000 : now + mins * 60000;
    r = (await db.query(
      "UPDATE safe_trips SET state = 'active', due_ms = ?, alert_ms = 0, share_ms = 0, watching_ms = 0, " +
      "extend_count = extend_count + 1, sender_stale = 0, recv_stale = 0, ref_ms = ? WHERE id = ? AND state = ?",
      [newDue, now, id, prev]
    ))[0];
  }
  if (!r.affectedRows) {
    const cur = await loadTrip(id);
    return res.status(409).json({ error: "The trip just changed. Please check again", trip: tripView(cur, me) });
  }

  const t2 = await loadTrip(id);
  try {
    await afterRespond(t2, prev, action, mins);
  } catch (e) {
    console.error("Safe Trip afterRespond failed", e);
  }
  res.json({ ok: true, trip: tripView(t2, me) });
}));

// Receiver taps "I'm watching"
router.post("/:id/watching", auth, wrap(async function (req, res) {
  const me = Number(req.user.id);
  const id = Number(req.params.id);
  const t = id ? await loadTrip(id) : null;
   const isPrimary = !!t && Number(t.receiver_id) === me;
  if (!t || (!isPrimary && !isBackupOf(t, me))) return res.status(404).json({ error: "Trip not found" });
  if (t.state !== "alerting" && t.state !== "sharing") {
    return res.status(400).json({ error: "This trip is not active now", trip: tripView(t, me) });
  }
  if (await blockedEither(me, Number(t.sender_id))) return res.status(403).json({ error: "Not allowed" });

  const mineBk = parseBk(t).filter(function (x) { return x.id === me; })[0];
  const who = isPrimary ? t.receiver_name : (mineBk ? mineBk.name : "");
  const first = isPrimary ? !(Number(t.watching_ms) > 0) : !(mineBk && mineBk.watching_ms > 0);
  if (isPrimary) {
    await db.query(
      "UPDATE safe_trips SET watching_ms = ? WHERE id = ? AND state IN ('alerting','sharing')",
      [Date.now(), id]
    );
  } else {
    await db.query("UPDATE safetrip_backups SET watching_ms = ? WHERE trip_id = ? AND user_id = ?", [Date.now(), id, me]);
  }
  const t2 = await loadTrip(id);
  emitUpdate(t2, true);
  if (first) {
    await pushTo(Number(t2.sender_id), {
      kind: "reminder",
      title: "Safe Trip",
      body: who + " is watching your trip.",
      tag: "trip-w-" + t2.id,
      url: tripUrl(t2)
    });
  }
  res.json({ ok: true, trip: tripView(t2, me) });
}));
// Edit my trip (only before the time is up)
router.post("/:id/edit", auth, wrap(async function (req, res) {
  const me = Number(req.user.id);
  const id = Number(req.params.id);
  const b = req.body || {};
  const note = String(b.note || "").trim().slice(0, 100) || "Safe trip";
  const dueMs = Math.floor(Number(b.dueMs));
  const grace = cleanGrace(b.graceSec, 0);
  const now = Date.now();
  if (!id || !grace) return res.status(400).json({ error: "Invalid request" });
  if (!(dueMs >= now + 60000)) return res.status(400).json({ error: "Pick a time at least 1 minute from now" });
  if (dueMs > now + MAX_AHEAD_MS) return res.status(400).json({ error: "Pick a time within the next 24 hours" });
  const [r] = await db.query(
    "UPDATE safe_trips SET note = ?, due_ms = ?, grace_sec = ? WHERE id = ? AND sender_id = ? AND state = 'active'",
    [note, dueMs, grace, id, me]
  );
  const t = await loadTrip(id);
  if (!t || Number(t.sender_id) !== me) return res.status(404).json({ error: "Trip not found" });
  if (!r.affectedRows) return res.status(400).json({ error: "The time is up. This trip cannot be edited now", trip: tripView(t, me) });
  if (!(await blockedEither(me, Number(t.receiver_id)))) {
    await postChat(t, cardText("edit", t));
    await eachBackup(t, async function (bk) {
      await postChat(t, cardText("edit", t), bk.chat_id, bk.id);
      await pushTo(bk.id, {
        kind: "reminder",
        title: "Safe Trip updated: " + t.sender_name,
        body: t.note + ". Arrives by " + istTime(t.due_ms) + ".",
        tag: "trip-r-" + t.id,
        url: tripUrl(t)
      });
    });
    await pushTo(Number(t.receiver_id), {
      kind: "reminder",
      title: "Safe Trip updated: " + t.sender_name,
      body: t.note + ". Arrives by " + istTime(t.due_ms) + ".",
      tag: "trip-r-" + t.id,
      url: tripUrl(t)
    });
  }
  res.json({ ok: true, trip: tripView(t, me) });
}));

// Cancel my trip (only before the time is up). The receiver is not told.
router.post("/:id/cancel", auth, wrap(async function (req, res) {
  const me = Number(req.user.id);
  const id = Number(req.params.id);
  if (!id) return res.status(400).json({ error: "Invalid request" });
  const [r] = await db.query(
    "UPDATE safe_trips SET state = 'cancelled', ended_ms = ? WHERE id = ? AND sender_id = ? AND state = 'active'",
    [Date.now(), id, me]
  );
  const t = await loadTrip(id);
  if (!t || Number(t.sender_id) !== me) return res.status(404).json({ error: "Trip not found" });
  if (!r.affectedRows) return res.status(400).json({ error: "The time is up. This trip cannot be cancelled now", trip: tripView(t, me) });
  emitTo(me, "safetrip_update", { trip_id: id, chat_id: Number(t.chat_id), state: "cancelled" });
  res.json({ ok: true, trip: tripView(t, me) });
}));
/* ---------- The timer (server.js runs it every 15 seconds) ---------- */
let timerBusy = false;

async function stepDue() {
  const now = Date.now();
  const [rows] = await db.query(
    "SELECT id FROM safe_trips WHERE state = 'active' AND due_ms <= ? ORDER BY due_ms ASC LIMIT 50",
    [now]
  );
  for (let i = 0; i < rows.length; i++) {
    try {
      // claim it first, so it can never fire twice
      const [c] = await db.query(
        "UPDATE safe_trips SET state = 'alerting', alert_ms = ?, watching_ms = 0 WHERE id = ? AND state = 'active' AND due_ms <= ?",
        [now, rows[i].id, now]
      );
      if (!c.affectedRows) continue;
      const t = await loadTrip(rows[i].id);
      if (t) await onDue(t);
    } catch (e) {
      console.error("Safe Trip due failed", rows[i].id, e);
    }
  }
}

async function stepGrace() {
  const now = Date.now();
  const [rows] = await db.query(
    "SELECT id FROM safe_trips WHERE state = 'alerting' AND alert_ms + grace_sec * 1000 <= ? ORDER BY alert_ms ASC LIMIT 50",
    [now]
  );
  for (let i = 0; i < rows.length; i++) {
    try {
      const [c] = await db.query(
        "UPDATE safe_trips SET state = 'sharing', share_ms = ?, recv_stale = 0 " +
        "WHERE id = ? AND state = 'alerting' AND alert_ms + grace_sec * 1000 <= ?",
        [now, rows[i].id, now]
      );
      if (!c.affectedRows) continue;
      const t = await loadTrip(rows[i].id);
      if (t) await onShare(t);
    } catch (e) {
      console.error("Safe Trip share failed", rows[i].id, e);
    }
  }
}

// Her location stopped coming (location off, internet off, phone locked)
async function stepStale() {
  const now = Date.now();
  const [rows] = await db.query(
    "SELECT id, state, sender_stale, recv_stale FROM safe_trips " +
    "WHERE state IN ('active','alerting','sharing') AND GREATEST(last_ms, ref_ms) <= ? " +
    "AND (sender_stale = 0 OR (state = 'sharing' AND recv_stale = 0)) LIMIT 100",
    [now - STALE_MS]
  );
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    try {
      if (Number(r.sender_stale) === 0) {
        const [c] = await db.query("UPDATE safe_trips SET sender_stale = 1 WHERE id = ? AND sender_stale = 0", [r.id]);
        if (c.affectedRows) {
          const t = await loadTrip(r.id);
          if (t) {
            await pushTo(Number(t.sender_id), {
              kind: "reminder",
              title: "Safe Trip: location is not updating",
              body: "Turn on your location and data, then open Safe Trip.",
              tag: "trip-s-" + t.id,
              url: tripUrl(t)
            });
          }
        }
      }
      if (r.state === "sharing" && Number(r.recv_stale) === 0) {
        const [c2] = await db.query(
          "UPDATE safe_trips SET recv_stale = 1 WHERE id = ? AND state = 'sharing' AND recv_stale = 0",
          [r.id]
        );
        if (c2.affectedRows) {
                 const t2 = await loadTrip(r.id);
          if (t2) {
            await eachBackup(t2, async function (bk) {
              await pushTo(bk.id, {
                kind: "reminder",
                title: "\u26A0\uFE0F " + t2.sender_name + "'s location stopped",
                body: "Location or internet may be off. Tap to see the last location.",
                tag: "trip-r-" + t2.id,
                url: tripUrl(t2)
              });
            });
          }
          if (t2 && !(await blockedEither(Number(t2.sender_id), Number(t2.receiver_id)))) {
            await pushTo(Number(t2.receiver_id), {
              kind: "reminder",
              title: "\u26A0\uFE0F " + t2.sender_name + "'s location stopped",
              body: "Location or internet may be off. Last seen " + istTime(Math.max(Number(t2.last_ms), Number(t2.ref_ms))) + ". Tap to see the last location.",
              tag: "trip-r-" + t2.id,
              url: tripUrl(t2)
            });
            emitUpdate(t2, true);
          }
        }
      }
    } catch (e) {
      console.error("Safe Trip stale check failed", r.id, e);
    }
  }
}

router.runTimer = async function () {
  if (timerBusy) return;
  timerBusy = true;
  try {
    await stepDue();
    await stepGrace();
    await stepStale();
  } catch (e) {
    console.error("Safe Trip timer failed", e);
  }
  timerBusy = false;
};

module.exports = router;
