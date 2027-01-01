require("dotenv").config();
const express = require("express");
const path = require("path");
const http = require("http");
const jwt = require("jsonwebtoken");
const { Server } = require("socket.io");
const db = require("./db");
const timer = require("./timer"); // TIMER
const app = express();
app.use(express.json());
const link = require("./routes/link"); // LINK
app.use("/api", link.guard); // LINK
app.use("/api/link", link); // LINK
app.use("/api/official", require("./routes/official")); // OFFICIAL
const track = require("./routes/track"); // TRACK
track.setup(app, function () { return Object.keys(online); });
app.use(express.static(path.join(__dirname, "public")));
app.get("/drive-config", (req, res) => res.json({ clientId: process.env.GOOGLE_CLIENT_ID, apiKey: process.env.GOOGLE_DRIVE_API_KEY }));
const pushRoutes = require("./routes/push");
const tasksRoutes = require("./routes/tasks");
const groupsRoutes = require("./routes/groups"); // GROUPS
const jobsRoutes = require("./routes/jobs");
app.use("/api/auth", require("./routes/auth"));
app.use("/api/invite", require("./routes/invite")); // INVITE
app.use("/api/chats", require("./routes/chats"));
app.use("/api/keys", require("./routes/keys")); // E2E
app.use("/api/push", pushRoutes);
app.use("/api/tasks", tasksRoutes);
app.use("/api/groups", groupsRoutes); // GROUPS
const safetripRoutes = require("./routes/safetrip"); // SAFETRIP
app.use("/api/safetrip", safetripRoutes); // SAFETRIP
app.use("/api/youtube", require("./routes/youtube"));
app.use("/api/backup", require("./routes/backup"));
const statusRoutes = require("./routes/status"); // STATUS
app.use("/api/status", statusRoutes); // STATUS
app.use("/api/jobs", jobsRoutes);
const broadcastRoutes = require("./routes/broadcast"); // BROADCAST
app.use("/api/broadcast", broadcastRoutes); // BROADCAST
app.use("/api/b2test", require("./routes/b2test")); // B2TEST
app.use("/api/bigfile", require("./routes/bigfile")); // BIGFILE
/* ---------- PIN lock (saved hashed on the server) ---------- */
const nodeCrypto = require("crypto");
let pinTableReady = false;
async function pinTable() {
  if (pinTableReady) return;
  await db.query("CREATE TABLE IF NOT EXISTS lock_pins (user_id INT NOT NULL PRIMARY KEY, kind VARCHAR(8) NOT NULL, pin_hash VARCHAR(200) NOT NULL, tries INT NOT NULL DEFAULT 0, blocked_until BIGINT NOT NULL DEFAULT 0)");
  pinTableReady = true;
}
function pinHash(pin) {
  const salt = nodeCrypto.randomBytes(16).toString("hex");
  return salt + ":" + nodeCrypto.scryptSync(pin, salt, 32).toString("hex");
}
function pinCheck(pin, stored) {
  const p = String(stored).split(":");
  const h = nodeCrypto.scryptSync(String(pin), p[0], 32).toString("hex");
  return h === p[1];
}
function pinValid(kind, v) {
  if (kind === "num") return /^[0-9]{3,12}$/.test(v);
  if (kind === "txt") return /^[A-Za-z]{3,30}$/.test(v);
  if (kind === "both") return v.length >= 3 && v.length <= 30 && /[A-Za-z]/.test(v) && /[0-9]/.test(v);
  return false;
}
// returns "" if the PIN is right, otherwise the error text (5 wrong tries = wait 30 seconds)
async function pinVerify(uid, row, pin) {
  const now = Date.now();
  if (Number(row.blocked_until) > now) {
    return "Too many wrong tries. Wait " + Math.ceil((Number(row.blocked_until) - now) / 1000) + " seconds";
  }
  if (pinCheck(pin, row.pin_hash)) {
    await db.query("UPDATE lock_pins SET tries = 0 WHERE user_id = ?", [uid]);
    return "";
  }
  const t = Number(row.tries) + 1;
  if (t >= 5) {
    await db.query("UPDATE lock_pins SET tries = 0, blocked_until = ? WHERE user_id = ?", [now + 30000, uid]);
    return "Too many wrong tries. Wait 30 seconds";
  }
  await db.query("UPDATE lock_pins SET tries = ? WHERE user_id = ?", [t, uid]);
  return "Wrong PIN or password";
}
async function pinRow(uid) {
  await pinTable();
  const [r] = await db.query("SELECT * FROM lock_pins WHERE user_id = ?", [uid]);
  return r.length ? r[0] : null;
}

app.get("/api/lock/pin/status", apiAuth, async function (req, res) {
  try {
    const row = await pinRow(Number(req.user.id));
    res.json({ on: !!row, kind: row ? row.kind : "num" });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

app.post("/api/lock/pin/set", apiAuth, async function (req, res) {
  try {
    const me = Number(req.user.id);
    const kind = String((req.body && req.body.kind) || "");
    const pin = String((req.body && req.body.pin) || "");
    const oldPin = String((req.body && req.body.oldPin) || "");
    if (!pinValid(kind, pin)) return res.status(400).json({ error: "This PIN or password is not valid" });
    const row = await pinRow(me);
    if (row) {
      const er = await pinVerify(me, row, oldPin);
      if (er) return res.status(400).json({ error: er });
    }
    await db.query(
      "INSERT INTO lock_pins (user_id, kind, pin_hash, tries, blocked_until) VALUES (?, ?, ?, 0, 0) " +
      "ON DUPLICATE KEY UPDATE kind = VALUES(kind), pin_hash = VALUES(pin_hash), tries = 0, blocked_until = 0",
      [me, kind, pinHash(pin)]
    );
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

app.post("/api/lock/pin/verify", apiAuth, async function (req, res) {
  try {
    const me = Number(req.user.id);
    const row = await pinRow(me);
    if (!row) return res.json({ ok: true });
    const er = await pinVerify(me, row, String((req.body && req.body.pin) || ""));
    if (er) return res.status(400).json({ error: er });
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

app.post("/api/lock/pin/off", apiAuth, async function (req, res) {
  try {
    const me = Number(req.user.id);
    const row = await pinRow(me);
    if (!row) return res.json({ ok: true });
    const er = await pinVerify(me, row, String((req.body && req.body.pin) || ""));
    if (er) return res.status(400).json({ error: er });
    await db.query("DELETE FROM lock_pins WHERE user_id = ?", [me]);
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

/* ---------- Chat analytics lock ---------- */
const bcryptAn = require("bcryptjs");
let anTableReady = false;
async function anTable() {
  if (anTableReady) return;
  await db.query("CREATE TABLE IF NOT EXISTS lock_an_tries (user_id INT NOT NULL PRIMARY KEY, tries INT NOT NULL DEFAULT 0, blocked_until BIGINT NOT NULL DEFAULT 0)");
  anTableReady = true;
}
function anPass(uid) {
  return jwt.sign({ id: Number(uid), an: 1 }, process.env.JWT_SECRET, { expiresIn: "5m" });
}
// login password check: 5 wrong tries = wait 30 seconds. Returns "" if right, else the error text
async function anCheckPassword(uid, password) {
  await anTable();
  await db.query("INSERT IGNORE INTO lock_an_tries (user_id) VALUES (?)", [uid]);
  const [t] = await db.query("SELECT tries, blocked_until FROM lock_an_tries WHERE user_id = ?", [uid]);
  const now = Date.now();
  if (Number(t[0].blocked_until) > now) {
    return "Too many wrong tries. Wait " + Math.ceil((Number(t[0].blocked_until) - now) / 1000) + " seconds";
  }
  const [us] = await db.query("SELECT password_hash FROM users WHERE id = ?", [uid]);
  if (us.length && password && await bcryptAn.compare(String(password), us[0].password_hash)) {
    await db.query("UPDATE lock_an_tries SET tries = 0 WHERE user_id = ?", [uid]);
    return "";
  }
  const n = Number(t[0].tries) + 1;
  if (n >= 5) {
    await db.query("UPDATE lock_an_tries SET tries = 0, blocked_until = ? WHERE user_id = ?", [now + 30000, uid]);
    return "Too many wrong tries. Wait 30 seconds";
  }
  await db.query("UPDATE lock_an_tries SET tries = ? WHERE user_id = ?", [n, uid]);
  return "Wrong password";
}

// Open: PIN if I have a PIN lock, else my login password. Gives a short pass.
app.post("/api/lock/an/open", apiAuth, async function (req, res) {
  try {
    const me = Number(req.user.id);
    const row = await pinRow(me);
    let er;
    if (row) er = await pinVerify(me, row, String((req.body && req.body.pin) || ""));
    else er = await anCheckPassword(me, String((req.body && req.body.password) || ""));
    if (er) return res.status(400).json({ error: er });
    res.json({ ok: true, pass: anPass(me) });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

// Renew the pass quietly (only while the old pass is still valid)
app.post("/api/lock/an/renew", apiAuth, function (req, res) {
  try {
    const p = jwt.verify(String(req.headers["x-an-pass"] || ""), process.env.JWT_SECRET);
    if (!p.an || Number(p.id) !== Number(req.user.id)) throw new Error("bad");
    res.json({ ok: true, pass: anPass(req.user.id) });
  } catch (e) {
    res.status(401).json({ error: "Locked" });
  }
});

// Forgot PIN: login password is right, so save the new PIN (it also becomes the App lock PIN)
app.post("/api/lock/an/reset", apiAuth, async function (req, res) {
  try {
    const me = Number(req.user.id);
    const kind = String((req.body && req.body.kind) || "");
    const pin = String((req.body && req.body.pin) || "");
    if (!pinValid(kind, pin)) return res.status(400).json({ error: "This PIN or password is not valid" });
    const er = await anCheckPassword(me, String((req.body && req.body.password) || ""));
    if (er) return res.status(400).json({ error: er });
    await pinTable();
    await db.query(
      "INSERT INTO lock_pins (user_id, kind, pin_hash, tries, blocked_until) VALUES (?, ?, ?, 0, 0) " +
      "ON DUPLICATE KEY UPDATE kind = VALUES(kind), pin_hash = VALUES(pin_hash), tries = 0, blocked_until = 0",
      [me, kind, pinHash(pin)]
    );
    res.json({ ok: true, pass: anPass(me) });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

/* ---------- Google Meet (group video calls) ---------- */
const GOOGLE_REDIRECT = "https://mychat-okno.onrender.com/google/callback";
let gTokReady = false;
async function gTokTable() {
  if (gTokReady) return;
  await db.query("CREATE TABLE IF NOT EXISTS google_tokens (id INT NOT NULL PRIMARY KEY, refresh_token TEXT NOT NULL)");
  gTokReady = true;
}
// Open once in Chrome: /google/connect?key=YOUR_SETUP_WORD
app.get("/google/connect", function (req, res) {
  if (!process.env.GOOGLE_SETUP_KEY || req.query.key !== process.env.GOOGLE_SETUP_KEY) return res.status(403).send("Wrong key");
  const state = jwt.sign({ g: 1 }, process.env.JWT_SECRET, { expiresIn: "10m" });
  res.redirect("https://accounts.google.com/o/oauth2/v2/auth?" + new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID,
    redirect_uri: GOOGLE_REDIRECT,
    response_type: "code",
    scope: "https://www.googleapis.com/auth/meetings.space.created",
    access_type: "offline",
    prompt: "consent",
    state: state
  }).toString());
});
app.get("/google/callback", async function (req, res) {
  try {
    jwt.verify(String(req.query.state || ""), process.env.JWT_SECRET);
    const r = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      body: new URLSearchParams({
        code: String(req.query.code || ""),
        client_id: process.env.GOOGLE_CLIENT_ID,
        client_secret: process.env.GOOGLE_CLIENT_SECRET,
        redirect_uri: GOOGLE_REDIRECT,
        grant_type: "authorization_code"
      })
    });
    const d = await r.json();
    if (!d.refresh_token) return res.status(400).send("Google gave no refresh token. Try /google/connect again.");
    await gTokTable();
    await db.query("REPLACE INTO google_tokens (id, refresh_token) VALUES (1, ?)", [d.refresh_token]);
    res.send("Google connected. You can close this page.");
  } catch (e) {
    console.error(e);
    res.status(400).send("Failed. Try /google/connect again.");
  }
});
// Group member taps the video button: make a Meet link
app.post("/api/meet/create", apiAuth, async function (req, res) {
  try {
    const gid = Number(req.body && req.body.groupId);
    const [mem] = await db.query("SELECT 1 FROM group_members WHERE group_id = ? AND user_id = ?", [gid, Number(req.user.id)]);
    if (!gid || !mem.length) return res.status(403).json({ error: "Not allowed" });
    await gTokTable();
    const [t] = await db.query("SELECT refresh_token FROM google_tokens WHERE id = 1");
    if (!t.length) return res.status(400).json({ error: "Google is not connected yet" });
    const tr = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      body: new URLSearchParams({
        client_id: process.env.GOOGLE_CLIENT_ID,
        client_secret: process.env.GOOGLE_CLIENT_SECRET,
        refresh_token: t[0].refresh_token,
        grant_type: "refresh_token"
      })
    });
    const td = await tr.json();
    if (!td.access_token) return res.status(400).json({ error: "Google login expired. Connect again" });
    const sr = await fetch("https://meet.googleapis.com/v2/spaces", {
      method: "POST",
      headers: { Authorization: "Bearer " + td.access_token, "Content-Type": "application/json" },
      body: JSON.stringify({ config: { accessType: "OPEN" } })
    });
    const sd = await sr.json();
    if (!sd.meetingUri) { console.error("Meet error", JSON.stringify(sd)); return res.status(400).json({ error: "Could not make the call" }); }
    res.json({ ok: true, url: sd.meetingUri });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});
app.get("/api/health", async (req, res) => {
  try {
    await db.query("SELECT 1");
    res.json({ ok: true, database: "connected" });
  } catch (e) {
    res.status(500).json({ ok: false, database: "not connected" });
  }
});

const server = http.createServer(app);

// Check every 5 seconds, so "net off" is noticed fast
const io = new Server(server, {
  pingInterval: 5000,
  pingTimeout: 5000
});
app.set("io", io);
tasksRoutes.setIo(io);
groupsRoutes.setIo(io); // GROUPS
safetripRoutes.setIo(io); // SAFETRIP
statusRoutes.init(io, dropFiles); // STATUS

// userId -> number of open connections (phone + laptop = 2)
const online = {};
// chatId -> chat row (to avoid asking the database again and again)
const chatCache = {};

/* ---------- Privacy settings (read receipts, last seen, typing, photo) ---------- */
const PRIV_COLUMNS = ["priv_receipts", "priv_lastseen", "priv_typing", "priv_photo"];
const PRIV_DEFAULT = { receipts: true, lastseen: true, ls: 1, typing: true, photo: true };
// userId -> privacy settings (cleared when the user changes them)
const privCache = {};

// Adds the 4 privacy columns to the users table (only the first time)
async function ensurePrivacyColumns() {
  try {
    const [rows] = await db.query(
      "SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users'"
    );
    const have = {};
    rows.forEach(function (r) { have[String(r.COLUMN_NAME).toLowerCase()] = true; });
    for (let i = 0; i < PRIV_COLUMNS.length; i++) {
      const col = PRIV_COLUMNS[i];
      if (!have[col]) {
        await db.query("ALTER TABLE users ADD COLUMN " + col + " TINYINT(1) NOT NULL DEFAULT 1");
        console.log("Added column users." + col);
      }
    }
  } catch (e) {
    console.error("Could not check privacy columns", e);
  }
}
// Hide and lock chat: adds the "locked" column and 2 tables (only the first time)
async function ensureHideTables() {
  try {
    const [cols] = await db.query(
      "SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'chat_prefs' AND COLUMN_NAME = 'locked'"
    );
    if (cols.length === 0) {
      await db.query("ALTER TABLE chat_prefs ADD COLUMN locked TINYINT(1) NOT NULL DEFAULT 0");
      console.log("Added column chat_prefs.locked");
    }
        const [ac] = await db.query(
      "SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'chat_prefs' AND COLUMN_NAME = 'archived'"
    );
    if (ac.length === 0) {
      await db.query("ALTER TABLE chat_prefs ADD COLUMN archived TINYINT(1) NOT NULL DEFAULT 0");
      console.log("Added column chat_prefs.archived");
    }
    await db.query(
      "CREATE TABLE IF NOT EXISTS chat_lock_codes (" +
      "user_id INT NOT NULL PRIMARY KEY, " +
      "code_hash VARCHAR(100) NOT NULL, " +
      "tries INT NOT NULL DEFAULT 0, " +
      "blocked_until DATETIME NULL)"
    );
    await db.query(
      "CREATE TABLE IF NOT EXISTS chat_lock_resets (" +
      "id INT AUTO_INCREMENT PRIMARY KEY, " +
      "user_id INT NOT NULL, " +
      "code_hash VARCHAR(100) NOT NULL, " +
      "expires_at DATETIME NOT NULL, " +
      "tries INT NOT NULL DEFAULT 0, " +
      "INDEX (user_id))"
    );
  } catch (e) {
    console.error("Could not set up hide and lock tables", e);
  }
}
// Message notifications setting: 1 = name and message, 2 = name only, 3 = nothing (only the first time)
async function ensureNotifColumn() {
  try {
    const [cols] = await db.query(
      "SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'msg_notif'"
    );
    if (cols.length === 0) {
      await db.query("ALTER TABLE users ADD COLUMN msg_notif TINYINT NOT NULL DEFAULT 1");
      console.log("Added column users.msg_notif");
    }
  } catch (e) {
    console.error("Could not set up notification column", e);
  }
}

// Panic button, Reminder and Busy mode: new columns and tables (only the first time)
async function ensureFeatureTables() {
  try {
    // users: panic_cfg (JSON text), busy_cfg (JSON text), busy_on (1 = busy mode is armed)
    const [ucols] = await db.query(
      "SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users'"
    );
    const haveU = {};
    ucols.forEach(function (r) { haveU[String(r.COLUMN_NAME).toLowerCase()] = true; });
    if (!haveU.panic_cfg) {
      await db.query("ALTER TABLE users ADD COLUMN panic_cfg TEXT NULL");
      console.log("Added column users.panic_cfg");
    }
    if (!haveU.busy_cfg) {
      await db.query("ALTER TABLE users ADD COLUMN busy_cfg TEXT NULL");
      console.log("Added column users.busy_cfg");
    }
    if (!haveU.busy_on) {
      await db.query("ALTER TABLE users ADD COLUMN busy_on TINYINT NOT NULL DEFAULT 0");
      console.log("Added column users.busy_on");
    }

    // messages: auto_reply (1 = sent by Busy mode)
    const [mcols] = await db.query(
      "SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'messages' AND COLUMN_NAME = 'auto_reply'"
    );
    if (mcols.length === 0) {
      await db.query("ALTER TABLE messages ADD COLUMN auto_reply TINYINT NOT NULL DEFAULT 0");
      console.log("Added column messages.auto_reply");
    }
    const [pcols] = await db.query(
      "SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'messages' AND COLUMN_NAME = 'busy_pic'"
    );
    if (pcols.length === 0) {
      await db.query("ALTER TABLE messages ADD COLUMN busy_pic TINYINT NULL");
      console.log("Added column messages.busy_pic");
    }

    // Reminders (remind_ms = time in UTC milliseconds)
    await db.query(
      "CREATE TABLE IF NOT EXISTS reminders (" +
      "id INT AUTO_INCREMENT PRIMARY KEY, " +
      "user_id INT NOT NULL, " +
      "chat_id INT NOT NULL, " +
      "message_id INT NOT NULL, " +
      "remind_ms BIGINT NOT NULL, " +
      "status VARCHAR(10) NOT NULL DEFAULT 'pending', " +
      "INDEX (status, remind_ms), " +
      "INDEX (user_id, chat_id))"
    );

    // Busy mode: who was already answered in which busy period
    await db.query(
      "CREATE TABLE IF NOT EXISTS busy_replied (" +
      "user_id INT NOT NULL, " +
      "other_id INT NOT NULL, " +
      "period_key VARCHAR(32) NOT NULL, " +
      "PRIMARY KEY (user_id, other_id, period_key))"
    );
  } catch (e) {
    console.error("Could not set up feature tables", e);
  }
}

async function getPriv(uid) {
  uid = Number(uid);
  if (privCache[uid]) return privCache[uid];
  try {
    const [rows] = await db.query(
      "SELECT priv_receipts, priv_lastseen, priv_typing, priv_photo FROM users WHERE id = ?",
      [uid]
    );
    if (rows.length === 0) return PRIV_DEFAULT;
    const r = rows[0];
    const p = {
      receipts: Number(r.priv_receipts) !== 0,
            lastseen: Number(r.priv_lastseen) === 1,
      ls: Number(r.priv_lastseen),
      typing: Number(r.priv_typing) !== 0,
      photo: Number(r.priv_photo) !== 0
    };
    privCache[uid] = p;
    return p;
  } catch (e) {
    console.error(e);
    return PRIV_DEFAULT;
  }
}

// Tell everyone that this user is online / offline.
// If the user (or the person watching) hid last seen, only a "hidden" signal is sent.
async function emitPresence(uid, isOnline, lastSeen) {
  const p = await getPriv(uid);
  const viewers = {};
  io.sockets.sockets.forEach(function (s) {
    if (s.user) viewers[s.user.id] = true;
  });
  const ids = Object.keys(viewers).map(Number);
  for (let i = 0; i < ids.length; i++) {
    const vid = ids[i];
    const vp = vid === uid ? p : await getPriv(vid);
       const hidden = vid !== uid && (p.ls !== 1 || vp.ls === 0);
    const payload = hidden ? { user_id: uid, hidden: true } : { user_id: uid, online: isOnline };
    if (!hidden && lastSeen) payload.last_seen = lastSeen;
    io.to("user:" + vid).emit("presence", payload);
  }
}

async function getChat(chatId) {
  if (chatCache[chatId]) return chatCache[chatId];
  const [rows] = await db.query(
    "SELECT id, user1_id, user2_id FROM chats WHERE id = ?",
    [chatId]
  );
  if (rows.length === 0) return null;
  chatCache[chatId] = rows[0];
  return rows[0];
}

function otherOf(chat, me) {
  return chat.user1_id === me ? chat.user2_id : chat.user1_id;
}

function isMember(chat, me) {
  return chat.user1_id === me || chat.user2_id === me;
}

// Blocked contacts: gives the list of people who blocked the other one (empty = nobody)
async function blockedBetween(a, b) {
  try {
    const [r] = await db.query(
      "SELECT blocker_id FROM user_blocks WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)",
      [Number(a), Number(b), Number(b), Number(a)]
    );
    return r.map(function (x) { return Number(x.blocker_id); });
  } catch (e) {
    console.error(e);
    return [];
  }
}

// Location sent by the page: { lat, lng, label } or null
function cleanLoc(l) {
  if (!l || typeof l !== "object") return null;
  const lat = Number(l.lat);
  const lng = Number(l.lng);
  if (!isFinite(lat) || !isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat: lat, lng: lng, label: String(l.label || "").trim().slice(0, 100) };
}

// Poll sent by the page: { question, options[], multi, closesAt, color, allowAdd }
function cleanPollInput(data) {
  const question = String((data && data.question) || "").trim().slice(0, 200);
  const raw = Array.isArray(data && data.options) ? data.options : [];
  const options = raw.map(function (x) { return String(x || "").trim().slice(0, 100); })
    .filter(Boolean).slice(0, 12);
  if (!question) return { error: "Type a question" };
  if (options.length < 2) return { error: "Add at least 2 options" };

  let closes = null;
  const at = Number(data && data.closesAt);
  if (at > 0) {
    if (at < Date.now() + 20000) return { error: "Pick a future closing time" };
    closes = Math.floor(at);
  } else {
    const hrs = Number(data && data.hours);
    closes = [1, 8, 24, 72].indexOf(hrs) >= 0 ? Date.now() + hrs * 3600000 : null;
  }

  const colors = ["blue", "yellow", "green", "purple", "pink"];
    const color = colors.indexOf(data && data.color) >= 0 ? data.color : "blue";

  // remind people who have not voted (group polls): exact time in ms
  let remind = null;
  const rat = Number(data && data.remindAt);
  if (rat > 0) {
    if (rat < Date.now() + 20000) return { error: "Pick a future reminder time" };
    if (closes && rat >= closes) return { error: "Reminder must be before the poll closes" };
    remind = Math.floor(rat);
  }

  return {
    question: question,
    options: options,
    multi: !!(data && data.multi),
    closes_ms: closes,
    allow_add: !!(data && data.allowAdd),
    color: color,
    hide_votes: !!(data && data.hideVotes),
    remind_ms: remind
  };
}
// Live location: send an event to both people (skip the other one if he blocked me)
const LIVE_MAX_MS = 7 * 86400000;
async function liveEmit(chat, me, ev, payload) {
  io.to("user:" + me).emit(ev, payload);
  const bl = await blockedBetween(me, otherOf(chat, me));
  if (bl.length === 0) io.to("user:" + otherOf(chat, me)).emit(ev, payload);
}
function cleanIds(list) {
  return (Array.isArray(list) ? list : [])
    .map(Number)
    .filter(function (x) { return x > 0; })
    .slice(0, 100);
}

/* ---------- Notifications for normal messages ---------- */
// Is this user looking at this exact chat right now (app visible + chat open)?
function isViewing(uid, chatId) {
  uid = Number(uid);
  chatId = Number(chatId);
  let yes = false;
  io.sockets.sockets.forEach(function (s) {
    if (s.user && Number(s.user.id) === uid && s.visible && s.openChat === chatId) yes = true;
  });
  return yes;
}

// GROUPS EDIT 2: is this user looking at this exact group right now (app visible + group open)?
function isViewingGroup(uid, groupId) {
  uid = Number(uid);
  groupId = Number(groupId);
  let yes = false;
  io.sockets.sockets.forEach(function (s) {
    if (s.user && Number(s.user.id) === uid && s.visible && s.openGroup === groupId) yes = true;
  });
  return yes;
}

// GROUPS EDIT 2: send a notification for a new group message to every member
// (not the sender, and not a member who is looking at this group right now)
async function notifyNewGroup(msg, memberIds) {
  try {
    for (let i = 0; i < memberIds.length; i++) {
      const uid = Number(memberIds[i]);
      if (uid === Number(msg.sender_id)) continue;
      if (isViewingGroup(uid, msg.group_id)) continue;
      await pushRoutes.notifyGroupMessage(uid, msg);
    }
  } catch (e) {
    console.error("Group notify failed", e);
  }
}

// Send a notification for a new message (unless he is looking at the same chat)
async function notifyNew(msg, chat) {
  try {
    const to = otherOf(chat, Number(msg.sender_id));
       if (isViewing(to, msg.chat_id)) {
      // He may have just lost his net. After 8 seconds, if the message
      // is still not delivered or seen, send the notification anyway.
      setTimeout(async function () {
        try {
          const [r] = await db.query("SELECT delivered, seen FROM messages WHERE id = ?", [Number(msg.id)]);
          if (r.length && Number(r[0].delivered) === 0 && Number(r[0].seen) === 0) {
            await pushRoutes.notifyMessage(to, msg);
          }
        } catch (e) {
          console.error("Late notify failed", e);
        }
      }, 8000);
      return;
    }
    await pushRoutes.notifyMessage(to, msg);
  } catch (e) {
    console.error("Notify failed", e);
  }
}

/* ---------- Busy mode (auto-reply) ---------- */
// India time (IST) is UTC + 5:30. All busy times are in IST.
const IST_MS = 330 * 60000;
const BUSY_DEFAULT = {
  enabled: false,
  message: "",
  start: "09:00",
  end: "18:00",
  repeat: "daily",
  days: [1, 2, 3, 4, 5],
  once_start: 0,
  date: "",
  stopped: "",
  gender: ""
};
// userId -> key of the busy period that is active now (or null). Used to tell the phone when it starts or ends.
const busyState = {};

function parseCfg(s) {
  try {
    const c = JSON.parse(s || "null");
    return c && typeof c === "object" ? c : null;
  } catch (e) {
    return null;
  }
}

function parseHM(s) {
  const m = /^([01]?[0-9]|2[0-3]):([0-5][0-9])$/.exec(String(s || ""));
  return m ? Number(m[1]) * 60 + Number(m[2]) : -1;
}

function busyFull(cfg) {
  return Object.assign({}, BUSY_DEFAULT, cfg || {});
}

// "2026-11-12" -> how many days from today (IST): 0 = today, 1 = tomorrow ... 30.
// Returns null if the text is not a real date, or is not within today..30 days ahead.
function dayOffsetIST(s, nowMs) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ""));
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const mid = Date.UTC(y, mo - 1, d);
  const chk = new Date(mid);
  if (chk.getUTCFullYear() !== y || chk.getUTCMonth() !== mo - 1 || chk.getUTCDate() !== d) return null;
  const ist = new Date(nowMs + IST_MS);
  const today = Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate());
  const diff = Math.round((mid - today) / 86400000);
  return diff >= 0 && diff <= 30 ? diff : null;
}

// "Only once" with a chosen day: the start moment (UTC ms) of that day + start time (IST)
function onceStartFromDate(dateStr, startHM) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr || ""));
  if (!m) return 0;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) + parseHM(startHM) * 60000 - IST_MS;
}

// The busy period (start key + end time) that covers "now" by schedule only
function busyWindow(c, nowMs) {
  const sm = parseHM(c.start);
  const em = parseHM(c.end);
  if (sm < 0 || em < 0 || sm === em) return null;
  const dur = (em > sm ? em - sm : em + 1440 - sm) * 60000;

  if (c.repeat === "once") {
    const s = Number(c.once_start) || 0;
    if (s && nowMs >= s && nowMs < s + dur) return { key: String(s), end: s + dur };
    return null;
  }

  const ist = new Date(nowMs + IST_MS);
  for (let back = 0; back <= 1; back++) {
    const dayMid = Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate() - back);
    const wd = new Date(dayMid).getUTCDay();
    if (c.repeat === "days" && (c.days || []).indexOf(wd) < 0) continue;
    const s = dayMid + sm * 60000 - IST_MS;
    if (nowMs >= s && nowMs < s + dur) return { key: String(s), end: s + dur };
  }
  return null;
}

// The busy period that is really ON now (armed, has a message, and not turned off for this period)
function busyActive(c, nowMs) {
  if (!c.enabled) return null;
  if (!String(c.message || "").trim()) return null;
  const w = busyWindow(c, nowMs);
  if (!w) return null;
  if (String(c.stopped || "") === w.key) return null;
  return w;
}

// For "Only once" (no day chosen): the start of the busy period that is running now, or the next one
function nextOnceStart(c, nowMs) {
  const sm = parseHM(c.start);
  const em = parseHM(c.end);
  const dur = (em > sm ? em - sm : em + 1440 - sm) * 60000;
  const ist = new Date(nowMs + IST_MS);
  let s = 0;
  for (let off = -1; off <= 1; off++) {
    const dayMid = Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate() + off);
    s = dayMid + sm * 60000 - IST_MS;
    if (s + dur > nowMs) return s;
  }
  return s;
}

// What the phone needs to draw the Busy mode page and the home banner
function busyView(cfg, nowMs) {
  const c = busyFull(cfg);
  const w = busyActive(c, nowMs);
  const raw = c.enabled ? busyWindow(c, nowMs) : null;
  return {
    enabled: !!c.enabled,
    message: c.message,
    start: c.start,
    end: c.end,
    repeat: c.repeat,
    days: c.days,
    date: c.date || "",
    gender: c.gender || "",
    active: !!w,
    until: w ? w.end : null,
    paused: !!(raw && !w && String(c.message || "").trim())
  };
}

function tellBusy(uid) {
  io.to("user:" + uid).emit("busy_update", {});
}

// Someone wrote to a busy user: send the auto-reply (only once per person per busy period)
async function maybeAutoReply(msg, chat) {
  try {
    if (msg.auto_reply) return;
    const sender = Number(msg.sender_id);
    const busyId = Number(otherOf(chat, sender));
    if (!busyId || busyId === sender) return;

    const [us] = await db.query("SELECT busy_on, busy_cfg FROM users WHERE id = ?", [busyId]);
    if (!us.length || Number(us[0].busy_on) !== 1) return;
    const cfg = busyFull(parseCfg(us[0].busy_cfg));
    const w = busyActive(cfg, Date.now());
    if (!w) return;

    const text = String(cfg.message || "").trim().slice(0, 2000);
    if (!text) return;

    // Only once per person in this busy period
    const [ins] = await db.query(
      "INSERT IGNORE INTO busy_replied (user_id, other_id, period_key) VALUES (?, ?, ?)",
      [busyId, sender, w.key]
    );
    if (!ins.affectedRows) return;

    const chatId = Number(msg.chat_id);
    const [pc] = await db.query(
      "SELECT COUNT(*) AS n FROM messages WHERE sender_id = ? AND auto_reply = 1",
      [busyId]
    );
    const pn = Number(pc[0].n) % 6;
    const pic = cfg.gender === "boy" ? 7 + pn : 1 + pn;
    const [result] = await db.query(
      "INSERT INTO messages (chat_id, sender_id, text, reply_to, forwarded, image_url, auto_reply, busy_pic) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      [chatId, busyId, text, null, 0, null, 1, pic]
    );
    const base = {
      id: result.insertId,
      chat_id: chatId,
      sender_id: busyId,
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
    // The busy person sees the label, the other person sees a normal message
    io.to("user:" + sender).emit("new_message", Object.assign({}, base, { auto_reply: 1, busy_pic: pic }));
    io.to("user:" + busyId).emit("new_message", Object.assign({}, base, { auto_reply: 1, busy_pic: pic }));
    notifyNew(Object.assign({}, base, { auto_reply: 0 }), chat);
  } catch (e) {
    console.error("Auto-reply failed", e);
  }
}

// Called after every new message: notification + Busy mode auto-reply
function afterNew(msg, chat) {
  notifyNew(msg, chat);
  maybeAutoReply(msg, chat);
}

// Reply typed on a notification: sends a normal text message
async function sendReply(me, chatId, text, notifyText) {
  me = Number(me);
  chatId = Number(chatId);
  text = String(text || "").trim();
  if (!chatId || !text || text.length > 2000) return { error: "Invalid message", status: 400 };

  const chat = await getChat(chatId);
  if (!chat) return { error: "Chat not found", status: 404 };
  if (!isMember(chat, me)) return { error: "Not allowed", status: 403 };

  const [lk] = await db.query(
    "SELECT locked FROM chat_prefs WHERE chat_id = ? AND user_id = ? AND locked = 1",
    [chatId, me]
  );
  if (lk.length) return { error: "Not allowed", status: 403 };

  const blockers = await blockedBetween(me, otherOf(chat, me));
  if (blockers.indexOf(me) >= 0) return { error: "You blocked this contact", status: 403 };

  const [result] = await db.query(
    "INSERT INTO messages (chat_id, sender_id, text, reply_to, forwarded, image_url) VALUES (?, ?, ?, ?, ?, ?)",
    [chatId, me, text, null, 0, null]
  );

  const msg = {
    id: result.insertId,
    chat_id: chatId,
    sender_id: me,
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

  io.to("user:" + me).emit("new_message", msg);
  if (blockers.length === 0) {
    io.to("user:" + otherOf(chat, me)).emit("new_message", msg);
     afterNew(notifyText ? Object.assign({}, msg, { text: notifyText }) : msg, chat);
  }
  return { ok: true };
}
app.set("sendReply", sendReply);

// Share a status: sends the photo, video or text itself as a forwarded message
async function sendForward(me, chatId, text, image, media) {
  me = Number(me);
  chatId = Number(chatId);
  text = String(text || "").trim();
  image = String(image || "").trim();
  const CLF = "https://res.cloudinary.com/t2npjdqf/";
  let mediaUrl = null;
  let mediaType = null;
  let mediaName = null;
  if (image && (image.indexOf(CLF) !== 0 || image.length > 500)) return { error: "Invalid image", status: 400 };
  if (media && media.url) {
    const mu = String(media.url).trim();
    if (mu.indexOf(CLF) !== 0 || mu.length > 500 || String(media.type || "") !== "video") return { error: "Invalid file", status: 400 };
    mediaUrl = mu;
    mediaType = "video";
    mediaName = String(media.name || "").slice(0, 200) || null;
  }
  if (!chatId || (!text && !image && !mediaUrl) || text.length > 2000) return { error: "Invalid message", status: 400 };

  const chat = await getChat(chatId);
  if (!chat) return { error: "Chat not found", status: 404 };
  if (!isMember(chat, me)) return { error: "Not allowed", status: 403 };

  const [lk] = await db.query(
    "SELECT locked FROM chat_prefs WHERE chat_id = ? AND user_id = ? AND locked = 1",
    [chatId, me]
  );
  if (lk.length) return { error: "Not allowed", status: 403 };

  const blockers = await blockedBetween(me, otherOf(chat, me));
  if (blockers.indexOf(me) >= 0) return { error: "You blocked this contact", status: 403 };

  const [result] = await db.query(
    "INSERT INTO messages (chat_id, sender_id, text, reply_to, forwarded, image_url, media_url, media_type, media_name) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    [chatId, me, text, null, 1, image || null, mediaUrl, mediaType, mediaName]
  );
  await registerFileNeeds(result.insertId, me, otherOf(chat, me), !!(image || mediaUrl));

  const msg = {
    id: result.insertId,
    chat_id: chatId,
    sender_id: me,
    text: text,
    image_url: image || null,
    media_url: mediaUrl,
    media_type: mediaType,
    media_name: mediaName,
    lat: null,
    lng: null,
    loc_label: "",
    poll: null,
    client_id: null,
    seen: 0,
    delivered: false,
    edited: 0,
    deleted: 0,
    forwarded: 1,
    reply_to: null,
    reply_text: null,
    reply_sender: null,
    reply_deleted: 0,
    reactions: [],
    created_at: new Date().toISOString()
  };
  io.to("user:" + me).emit("new_message", msg);
  if (blockers.length === 0) {
    io.to("user:" + otherOf(chat, me)).emit("new_message", msg);
    afterNew(msg, chat);
  }
  return { ok: true };
}
app.set("sendForward", sendForward);

// The phone got the notification: mark the message as delivered and tell the sender
async function markDelivered(me, messageId) {
  me = Number(me);
  messageId = Number(messageId);
  if (!messageId) return;
  const [rows] = await db.query(
    "SELECT id, chat_id, sender_id FROM messages WHERE id = ?",
    [messageId]
  );
  if (!rows.length) return;
  const m = rows[0];
  const chat = await getChat(Number(m.chat_id));
  if (!chat || !isMember(chat, me)) return;
  if (Number(m.sender_id) === me) return;
  await db.query("UPDATE messages SET delivered = 1 WHERE id = ?", [messageId]);
  io.to("user:" + Number(m.sender_id)).emit("message_delivered", {
    chat_id: Number(m.chat_id),
    id: messageId
  });
}
app.set("markDelivered", markDelivered);
// Mark as read button on the notification: same effect as the socket "mark_seen"
async function markSeen(me, chatId) {
  me = Number(me);
  chatId = Number(chatId);
  const chat = await getChat(chatId);
  if (!chat || !isMember(chat, me)) return;
  await db.query(
    "UPDATE messages SET seen = 1, delivered = 1 WHERE chat_id = ? AND sender_id <> ? AND seen = 0",
    [chatId, me]
  );
  const otherId = otherOf(chat, me);
  const mine = await getPriv(me);
  const theirs = await getPriv(otherId);
  if (mine.receipts && theirs.receipts) {
    io.to("user:" + otherId).emit("messages_seen", { chat_id: chatId });
  }
  io.to("user:" + me).emit("unread_cleared", { chat_id: chatId });
}
app.set("markSeen", markSeen);

// Group reply typed on a notification: sends a normal group text message
async function sendGroupReply(me, groupId, text) {
  me = Number(me);
  groupId = Number(groupId);
  text = String(text || "").trim();
  if (!groupId || !text || text.length > 2000) return { error: "Invalid message", status: 400 };

  const [mem] = await db.query("SELECT user_id FROM group_members WHERE group_id = ?", [groupId]);
  const ids = mem.map(function (r) { return Number(r.user_id); });
  if (ids.indexOf(me) < 0) return { error: "Not allowed", status: 403 };

  const [lk] = await db.query(
    "SELECT locked FROM group_prefs WHERE group_id = ? AND user_id = ? AND locked = 1",
    [groupId, me]
  );
  if (lk.length) return { error: "Not allowed", status: 403 };

  const gp = await groupsRoutes.getPerms(groupId);
  if (gp.only_admins_send && !(await groupsRoutes.isAdminOf(groupId, me))) {
    return { error: "Only admins can send messages", status: 403 };
  }

  const [result] = await db.query(
    "INSERT INTO group_messages (group_id, sender_id, text) VALUES (?, ?, ?)",
    [groupId, me, text]
  );
  const [u] = await db.query("SELECT username FROM users WHERE id = ?", [me]);

  const msg = {
    id: result.insertId,
    group_id: groupId,
    sender_id: me,
    sender_name: u.length ? u[0].username : "",
    text: text,
    created_at: new Date().toISOString(),
    edited: 0,
    deleted: 0,
    forwarded: 0,
    reply_to: null,
    reply_text: null,
    reply_sender: null,
    reply_sender_name: "",
    reply_deleted: 0,
    image_url: null,
    media_url: null,
    media_type: null,
    media_name: null,
    lat: null,
    lng: null,
    loc_label: "",
    poll: null,
    client_id: null,
    reactions: []
  };
  ids.forEach(function (id) { io.to("user:" + id).emit("new_group_message", msg); });
  notifyNewGroup(msg, ids);

  try {
    const nowD = new Date();
    for (let i = 0; i < ids.length; i++) {
      const uid = ids[i];
      if (uid === me || !online[uid]) continue;
      await db.query(
        "INSERT IGNORE INTO group_receipts (group_id, message_id, user_id, delivered_at) VALUES (?, ?, ?, ?)",
        [groupId, result.insertId, uid, nowD]
      );
    }
    io.to("user:" + me).emit("group_receipt", { group_id: groupId });
  } catch (e2) {
    console.error(e2);
  }
  return { ok: true };
}
app.set("sendGroupReply", sendGroupReply);

// Group Mark as read button on the notification: same effect as opening the group
async function markGroupSeen(me, groupId) {
  me = Number(me);
  groupId = Number(groupId);
  if (!groupId) return;
  const [vm] = await db.query(
    "SELECT visible_from FROM group_members WHERE group_id = ? AND user_id = ?",
    [groupId, me]
  );
  if (!vm.length) return;
  const vf = Number(vm[0].visible_from) || 0;
  const ids = await groupsRoutes.memberIds(groupId);

  let on = true;
  try {
    const [rr] = await db.query("SELECT priv_receipts FROM users WHERE id = ?", [me]);
    on = !rr.length || Number(rr[0].priv_receipts) !== 0;
  } catch (e1) {
    on = true;
  }

  const nowR = new Date();
  await db.query(
    "INSERT INTO group_receipts (group_id, message_id, user_id, delivered_at, read_at) " +
    "SELECT gm.group_id, gm.id, ?, ?, ? FROM group_messages gm " +
    "WHERE gm.group_id = ? AND gm.sender_id <> ? AND gm.id > ? " +
    "AND gm.id > COALESCE((SELECT r.last_read_id FROM group_reads r WHERE r.group_id = gm.group_id AND r.user_id = ?), 0) " +
    "ON DUPLICATE KEY UPDATE delivered_at = COALESCE(delivered_at, VALUES(delivered_at)), read_at = COALESCE(read_at, VALUES(read_at))",
    [me, nowR, on ? nowR : null, groupId, me, Math.max(vf - 1, 0), me]
  );
  await db.query(
    "INSERT INTO group_reads (group_id, user_id, last_read_id) " +
    "SELECT ?, ?, COALESCE(MAX(id), 0) FROM group_messages WHERE group_id = ? " +
    "ON DUPLICATE KEY UPDATE last_read_id = VALUES(last_read_id)",
    [groupId, me, groupId]
  );
  ids.forEach(function (id) { io.to("user:" + id).emit("group_receipt", { group_id: groupId }); });
  io.to("user:" + me).emit("group_read", { group_id: groupId });
}
app.set("markGroupSeen", markGroupSeen);
// When a user comes online, all messages waiting for him become "delivered"
async function markPendingDelivered(me) {
  const [rows] = await db.query(
    `SELECT m.id, m.chat_id, m.sender_id
     FROM messages m
     JOIN chats c ON c.id = m.chat_id
     WHERE m.delivered = 0 AND m.sender_id <> ?
       AND (c.user1_id = ? OR c.user2_id = ?)`,
    [me, me, me]
  );
  if (rows.length === 0) return;

  await db.query(
    "UPDATE messages SET delivered = 1 WHERE id IN (?)",
    [rows.map(function (r) { return r.id; })]
  );

  const sent = {};
  rows.forEach(function (r) {
    const k = r.sender_id + ":" + r.chat_id;
    if (sent[k]) return;
    sent[k] = true;
    io.to("user:" + r.sender_id).emit("messages_delivered", { chat_id: r.chat_id });
  });
}
/* ---------- Calls (1-to-1 audio and video) ---------- */
const RING_MS = 30000;
const calls = {};      // callId -> call
const userCall = {};   // userId -> callId (one call per person)
let callSeq = Date.now();

function callFmt(sec) {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  const p = function (n) { return (n < 10 ? "0" : "") + n; };
  return (h > 0 ? p(h) + ":" : "") + p(m) + ":" + p(s);
}

function callVisible(uid) {
  uid = Number(uid);
  let yes = false;
  io.sockets.sockets.forEach(function (s) {
    if (s.user && Number(s.user.id) === uid && s.visible) yes = true;
  });
  return yes;
}

// Call line in the chat = a normal message from the caller
async function callLog(c, text, seen) {
  try {
    const [result] = await db.query(
      "INSERT INTO messages (chat_id, sender_id, text, reply_to, forwarded, image_url, seen, delivered) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      [c.chatId, c.callerId, text, null, 0, null, seen, seen]
    );
    const msg = {
      id: result.insertId,
      chat_id: c.chatId,
      sender_id: c.callerId,
      text: text,
      image_url: null,
      seen: seen,
      delivered: !!seen,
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
    io.to("user:" + c.callerId).emit("new_message", msg);
    if (!c.blockedMe) {
      io.to("user:" + c.calleeId).emit("new_message", msg);
      if (!seen) {
        const chat = await getChat(c.chatId);
        if (chat) notifyNew(msg, chat);
      }
    }
  } catch (e) {
    console.error("Call log failed", e);
  }
}

// kind: "missed" | "declined" | "done" | "none"
async function callFinish(c, reasonCaller, reasonCallee, kind) {
  if (!c || c.over) return;
  c.over = true;
  track.call(c, reasonCaller === "cancelled" ? "cancelled" : kind); // TRACK
  clearTimeout(c.ringTimer);
  clearTimeout(c.graceTimer);
  delete calls[c.id];
  if (userCall[c.callerId] === c.id) delete userCall[c.callerId];
  if (userCall[c.calleeId] === c.id) delete userCall[c.calleeId];

  io.to("user:" + c.callerId).emit("call_ended", { callId: c.id, reason: reasonCaller });
  if (!c.blockedMe) {
    io.to("user:" + c.calleeId).emit("call_ended", { callId: c.id, reason: reasonCallee });
    if (c.state === "ringing") {
      pushRoutes.notifyCall(c.calleeId, { kind: "call_end", tag: "call-" + c.id });
    }
  }

  const word = c.video ? "video" : "voice";
  let text = "";
  let seen = 1;
  if (kind === "missed") { text = "Missed " + word + " call"; seen = 0; }
  else if (kind === "declined") { text = "Declined call"; }
  else if (kind === "done") {
    const sec = Math.max(0, Math.round((Date.now() - c.startedAt) / 1000));
    text = (c.video ? "\uD83C\uDFA5 Video call " : "\uD83D\uDCDE Voice call ") + callFmt(sec);
  }
  if (text) await callLog(c, text, seen);
}

// What the callee sees (a locked chat stays private)
async function callPayload(c) {
  const [pr] = await db.query(
    "SELECT locked, nickname FROM chat_prefs WHERE chat_id = ? AND user_id = ?",
    [c.chatId, c.calleeId]
  );
  const p = pr.length ? pr[0] : {};
  const locked = Number(p.locked) === 1;
  let name = "MyChat";
  let avatar = "";
  if (!locked) {
    const [u] = await db.query("SELECT username, avatar_url FROM users WHERE id = ?", [c.callerId]);
    name = String(p.nickname || "").trim() || (u.length ? String(u[0].username) : "MyChat");
    const pv = await getPriv(c.callerId);
    avatar = (u.length && pv.photo && u[0].avatar_url) ? u[0].avatar_url : "";
  }
  return {
    callId: c.id,
    chatId: locked ? 0 : c.chatId,
    fromId: locked ? 0 : c.callerId,
    fromName: name,
    fromAvatar: avatar,
    video: c.video,
    locked: locked
  };
}

async function callRing(c) {
  const d = await callPayload(c);
  if (c.over) return;
  io.to("user:" + c.calleeId).emit("call_incoming", {
    callId: d.callId, chatId: d.chatId, fromId: d.fromId,
    fromName: d.fromName, fromAvatar: d.fromAvatar, video: d.video
  });
  if (true) {
    pushRoutes.notifyCall(c.calleeId, {
      kind: "call",
      title: d.locked ? "MyChat call" : d.fromName,
      body: c.video ? "Video call" : "Voice call",
      tag: "call-" + c.id,
      callId: c.id,
      chatId: d.chatId,
      video: c.video,
      locked: d.locked
    });
  }
}

async function callInvite(me, data) {
  me = Number(me);
  const chatId = Number(data && data.chatId);
  const video = !!(data && data.video);
  if (!chatId) return { error: "Invalid call" };
  const chat = await getChat(chatId);
  if (!chat || !isMember(chat, me)) return { error: "Not allowed" };
  const to = Number(otherOf(chat, me));
  if (!to || to === me) return { error: "Invalid call" };

  const blockers = await blockedBetween(me, to);
  if (blockers.indexOf(me) >= 0) return { error: "You blocked this contact" };
  const blockedMe = blockers.length > 0;

  // checked after the waiting above, so two calls can never slip in together
  if (userCall[me]) return { error: "You are already in a call" };
  if (!blockedMe && userCall[to]) return { error: "User is busy" };

  const id = ++callSeq;
  const c = {
    id: id, chatId: chatId, callerId: me, calleeId: to, video: video,
    state: "ringing", ringTimer: null, graceTimer: null, startedAt: 0,
    blockedMe: blockedMe, over: false
  };
  calls[id] = c;
  userCall[me] = id;
  if (!blockedMe) userCall[to] = id;

  c.ringTimer = setTimeout(function () {
    callFinish(c, "missed", "missed", "missed").catch(function (e) { console.error(e); });
  }, RING_MS);

  if (!blockedMe) {
    callRing(c).catch(function (e) { console.error("Call ring failed", e); });
  }
  setTimeout(function () {
    if (!c.over) io.to("user:" + me).emit("call_ringing", { callId: id });
  }, 300);
  return { ok: true, callId: id };
}

async function callAccept(me, data, socket) {
  me = Number(me);
  const c = calls[Number(data && data.callId)];
  if (!c || c.over || c.blockedMe || c.calleeId !== me) return { error: "Call ended" };
  if (c.state !== "ringing") return { error: "Call already answered" };
  c.state = "active";
  c.startedAt = Date.now();
  clearTimeout(c.ringTimer);
  io.to("user:" + c.callerId).emit("call_accepted", { callId: c.id });
  socket.to("user:" + me).emit("call_ended", { callId: c.id, reason: "other" });
  pushRoutes.notifyCall(me, { kind: "call_end", tag: "call-" + c.id });
  return { ok: true };
}

async function callDecline(me, data) {
  me = Number(me);
  const c = calls[Number(data && data.callId)];
  if (!c || c.over || c.blockedMe || c.calleeId !== me || c.state !== "ringing") return;
  if (data && data.busy) await callFinish(c, "busy", "other", "missed");
  else await callFinish(c, "declined", "other", "declined");
}

async function callEnd(me, data) {
  me = Number(me);
  const c = calls[Number(data && data.callId)];
  if (!c || c.over) return;
  if (me !== c.callerId && me !== c.calleeId) return;
  if (c.state === "ringing") {
    if (me === c.callerId) await callFinish(c, "ended", "cancelled", "missed");
    else if (!c.blockedMe) await callFinish(c, "declined", "other", "declined");
    return;
  }
  await callFinish(c, "ended", "ended", "done");
}

function callSignal(me, data) {
  me = Number(me);
  const c = calls[Number(data && data.callId)];
  if (!c || c.over || c.state !== "active") return;
  if (me !== c.callerId && me !== c.calleeId) return;
  if (!data || !data.data) return;
  let size = 0;
  try { size = JSON.stringify(data.data).length; } catch (e) { return; }
  if (size > 60000) return;
  const other = me === c.callerId ? c.calleeId : c.callerId;
  io.to("user:" + other).emit("call_signal", { callId: c.id, data: data.data });
}

// He connected: if a call is still ringing for him, ring again
async function callRering(me, socket) {
  me = Number(me);
  const c = calls[userCall[me]];
  if (!c || c.over) return;
  if (c.state === "active") { clearTimeout(c.graceTimer); return; }
  if (c.state !== "ringing" || c.calleeId !== me || c.blockedMe) return;
  const d = await callPayload(c);
  if (c.over || c.state !== "ringing") return;
  socket.emit("call_incoming", {
    callId: d.callId, chatId: d.chatId, fromId: d.fromId,
    fromName: d.fromName, fromAvatar: d.fromAvatar, video: d.video
  });
}

// His last connection closed: end his call after a short wait
function callDropped(me) {
  me = Number(me);
  const c = calls[userCall[me]];
  if (!c || c.over) return;
  if (c.state === "ringing") {
    if (c.callerId === me) callFinish(c, "ended", "cancelled", "missed").catch(function (e) { console.error(e); });
    return;
  }
  clearTimeout(c.graceTimer);
  c.graceTimer = setTimeout(function () {
    if (c.over || online[me]) return;
    callFinish(c, "ended", "ended", "done").catch(function (e) { console.error(e); });
  }, 8000);
}

// the notification Decline button uses this
app.set("callDecline", function (uid, callId) {
  return callDecline(uid, { callId: callId });
});
// Check login token for every live connection
io.use(async function (socket, next) {
  try {
    const token = socket.handshake.auth && socket.handshake.auth.token;
    socket.user = jwt.verify(token, process.env.JWT_SECRET);
        socket.deviceId = String((socket.handshake.auth && socket.handshake.auth.deviceId) || "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 64);
    if (!(await link.alive(socket.user))) return next(new Error("Please login again")); // LINK
    next();
  } catch (e) {
    next(new Error("Please login again"));
  }
});

// LINK: cut off devices that were logged out
// TIMER: tell the app at once, so it does not keep asking
link.io = io;
require("./routes/official").io = io;
setInterval(function () {
  io.sockets.sockets.forEach(function (s) {
    link.alive(s.user).then(function (ok) { if (!ok) s.disconnect(true); }).catch(function () {});
  });
}, 30000);

io.on("connection", function (socket) {
  const me = socket.user.id;

  // What this screen is doing (used to decide about notifications)
  socket.visible = true;
  socket.openChat = null;
  socket.openGroup = null; // GROUPS EDIT 1

  // Private room for this user
  socket.join("user:" + me);
    if (socket.deviceId) {
    db.query("INSERT IGNORE INTO user_devices (user_id, device_id, first_seen) VALUES (?, ?, ?)", [me, socket.deviceId, Date.now()])
      .catch(function (e) { console.error(e); });
  }

  // Online
  online[me] = (online[me] || 0) + 1;
  if (online[me] === 1) {
    emitPresence(me, true).catch(function (e) {
      console.error(e);
    });
  }

  markPendingDelivered(me).catch(function (e) {
    console.error(e);
  });
  markPendingGroupDelivered(me);
    // again after 2 seconds: catches messages sent while his old connection was dying
  setTimeout(function () {
    if (!socket.connected) return;
    markPendingDelivered(me).catch(function (e) { console.error(e); });
  }, 2000);

  // Calls
  callRering(me, socket).catch(function (e) { console.error(e); });

  socket.on("call_invite", async function (d, ack) {
    let r;
    try { r = await callInvite(me, d); }
    catch (e) { console.error(e); r = { error: "Server error" }; }
    if (typeof ack === "function") ack(r);
  });
  socket.on("call_accept", async function (d, ack) {
    let r;
    try { r = await callAccept(me, d, socket); }
    catch (e) { console.error(e); r = { error: "Server error" }; }
    if (typeof ack === "function") ack(r);
  });
  socket.on("call_decline", async function (d) {
    try { await callDecline(me, d); } catch (e) { console.error(e); }
  });
  socket.on("call_end", async function (d) {
    try { await callEnd(me, d); } catch (e) { console.error(e); }
  });
  socket.on("call_signal", function (d) {
    try { callSignal(me, d); } catch (e) { console.error(e); }
  });
  socket.on("disconnect", function () {
    setTimeout(async function () {
      online[me] = (online[me] || 1) - 1;
      if (online[me] <= 0) {
        delete online[me];
                callDropped(me);
        const now = new Date();
        try {
          await db.query("UPDATE users SET last_seen = ? WHERE id = ?", [now, me]);
        } catch (e) {
          console.error(e);
        }
        emitPresence(me, false, now.toISOString()).catch(function (e) {
          console.error(e);
        });
      }
    }, 4000);
  });
  // This device downloaded or saved a file
  socket.on("file_saved", async function (data) {
    try {
      const chatId = Number(data && data.chatId);
      const mid = Number(data && data.messageId);
      if (!chatId || !mid || !socket.deviceId) return;
      const chat = await getChat(chatId);
      if (!chat || !isMember(chat, Number(me))) return;
      const [r] = await db.query(
        "UPDATE file_saves fs JOIN messages m ON m.id = fs.message_id SET fs.saved = 1 " +
        "WHERE fs.message_id = ? AND fs.user_id = ? AND fs.device_id = ? AND m.chat_id = ?",
        [mid, Number(me), socket.deviceId, chatId]
      );
      if (!r.affectedRows) return;
      await checkAllSaved(mid, chat);
    } catch (e) {
      console.error(e);
    }
  });
  // This screen opened (or closed) a chat
   // GROUPS: this device saved a group file
  socket.on("group_file_saved", async function (data) {
    try {
      const gId = Number(data && data.groupId);
      const mid = Number(data && data.messageId);
      if (!gId || !mid || !socket.deviceId) return;
      const done = await markGroupSaved(Number(me), socket.deviceId, gId, mid);
      if (!done) {
        setTimeout(function () {
          markGroupSaved(Number(me), socket.deviceId, gId, mid).catch(function (e) { console.error(e); });
        }, 3000);
      }
    } catch (e) {
      console.error(e);
    }
  });
  socket.on("chat_open", function (data) {
    const id = Number(data && data.chatId);
    socket.openChat = id > 0 ? id : null;
  });

  // GROUPS EDIT 1: this screen opened (or closed) a group
  socket.on("group_open", function (data) {
    const id = Number(data && data.groupId);
    socket.openGroup = id > 0 ? id : null;
  });

  // This screen is visible or hidden (app in background)
  socket.on("app_visible", function (data) {
    socket.visible = !!(data && data.visible);
        if (socket.visible) markPendingDelivered(me).catch(function (e) { console.error(e); });
  });

  // Ask: is this user online? last seen?
  socket.on("get_presence", async function (data, ack) {
    try {
      const uid = Number(data && data.userId);
      if (!uid) return ack && ack({ error: "Invalid" });

      // If either person hid last seen, nothing is shown (like WhatsApp)
      if (uid !== me) {
        const mine = await getPriv(me);
        const theirs = await getPriv(uid);
               if (mine.ls === 0 || theirs.ls !== 1) return ack && ack({ hidden: true });
        // A blocked contact never sees my online status
        const bl = await blockedBetween(me, uid);
        if (bl.length) return ack && ack({ hidden: true });
      }

      if (online[uid]) return ack && ack({ online: true });
      const [rows] = await db.query("SELECT last_seen FROM users WHERE id = ?", [uid]);
      const ls = rows.length && rows[0].last_seen ? new Date(rows[0].last_seen).toISOString() : null;
      if (ack) ack({ online: false, last_seen: ls });
    } catch (e) {
      console.error(e);
      if (ack) ack({ error: "Server error" });
    }
  });

  // My profile photo changed: tell everyone (unless I hid my photo)
  socket.on("avatar_changed", async function () {
    try {
      const p = await getPriv(me);
      const [r] = await db.query("SELECT avatar_url FROM users WHERE id = ?", [me]);
      io.emit("avatar_update", {
        user_id: me,
        avatar_url: (r.length && p.photo) ? r[0].avatar_url : null
      });
    } catch (e) {
      console.error(e);
    }
  });

  // I changed my name: tell everyone to refresh the name
  socket.on("name_changed", function () {
    io.emit("name_update", { user_id: me });
  });

  // I changed my privacy settings: refresh the saved copy and tell everyone to refresh
  socket.on("privacy_changed", async function () {
    try {
      delete privCache[me];
      const p = await getPriv(me);
      io.emit("privacy_update", { user_id: me });
      const [r] = await db.query("SELECT avatar_url FROM users WHERE id = ?", [me]);
      io.emit("avatar_update", {
        user_id: me,
        avatar_url: (r.length && p.photo) ? r[0].avatar_url : null
      });
    } catch (e) {
      console.error(e);
    }
  });

  // Typing indicator (not sent when I turned it off, or when we blocked each other)
  socket.on("typing", async function (data) {
    try {
      const chatId = Number(data && data.chatId);
      const chat = await getChat(chatId);
      if (!chat || !isMember(chat, me)) return;
      const p = await getPriv(me);
      if (!p.typing) return;
      const bl = await blockedBetween(me, otherOf(chat, me));
      if (bl.length) return;
      io.to("user:" + otherOf(chat, me)).emit("typing", {
        chat_id: chatId,
        typing: !!(data && data.typing)
      });
    } catch (e) {
      console.error(e);
    }
  });

  // Send message (also used for reply, forward and location)
  socket.on("send_message", async function (data, ack) {
    try {
      const chatId = Number(data && data.chatId);
      const text = String((data && data.text) || "").trim();
      const image = String((data && data.image) || "").trim();
      const CLM = "https://res.cloudinary.com/t2npjdqf/";
      const md = data && data.media;
      const loc = cleanLoc(data && data.location);
      let mediaUrl = null, mediaType = null, mediaName = null;
      if (image && (image.indexOf(CLM) !== 0 || image.length > 500)) {
        return ack && ack({ error: "Invalid image" });
      }
      if (md && md.url) {
        const mu = String(md.url).trim();
        const mt = String(md.type || "").trim();
        if (mu.indexOf(CLM) !== 0 || mu.length > 500 || ["video", "audio", "file"].indexOf(mt) < 0) {
          return ack && ack({ error: "Invalid file" });
        }
        mediaUrl = mu;
        mediaType = mt;
        mediaName = String(md.name || "").slice(0, 200) || null;
      }
      if (!chatId || (!text && !image && !mediaUrl && !loc) || text.length > (text.indexOf("e2e1.") === 0 ? 9000 : 2000)) {
        return ack && ack({ error: "Invalid message" });
      }

      const chat = await getChat(chatId);
      if (!chat) return ack && ack({ error: "Chat not found" });
      if (!isMember(chat, me)) return ack && ack({ error: "Not allowed" });

      // Blocked: I blocked him = error. He blocked me = it looks sent, but he never gets it.
      const blockers = await blockedBetween(me, otherOf(chat, me));
      if (blockers.indexOf(Number(me)) >= 0) return ack && ack({ error: "You blocked this contact" });
      const blockedMe = blockers.length > 0;

      // Reply: find the message being replied to (must be in the same chat)
      let replyTo = Number(data && data.replyTo) || null;
      let reply = null;
      if (replyTo) {
        const [rr] = await db.query(
          "SELECT id, sender_id, text, deleted FROM messages WHERE id = ? AND chat_id = ?",
          [replyTo, chatId]
        );
        if (rr.length) reply = rr[0];
        else replyTo = null;
      }
      const forwarded = data && data.forwarded ? 1 : 0;

            const cid = String((data && data.client_id) || "").slice(0, 40) || null;
      if (cid) {
        const [dup] = await db.query("SELECT id FROM messages WHERE sender_id = ? AND client_id = ?", [me, cid]);
        if (dup.length) return ack && ack({ ok: true, duplicate: true });
      }
      const [result] = await db.query(
               "INSERT INTO messages (chat_id, sender_id, text, reply_to, forwarded, image_url, media_url, media_type, media_name, lat, lng, loc_label, client_id, view_once) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, " + (data && data.once && (image || mediaUrl) && mediaType !== "file" ? 1 : 0) + ")",
        [chatId, me, text, replyTo, forwarded, image || null, mediaUrl, mediaType, mediaName,
          loc ? loc.lat : null, loc ? loc.lng : null, loc ? loc.label : null, cid]
      );

      const otherId = otherOf(chat, me);

        const once = !!(data && data.once && (image || mediaUrl) && mediaType !== "file");
      if (!once) await registerFileNeeds(result.insertId, Number(me), otherId, !!(image || mediaUrl));

      // delivered stays false until the other phone says "I got it"
      const msg = {
        id: result.insertId,
        chat_id: chatId,
        sender_id: me,
        text: text,
        image_url: image || null,
        media_url: mediaUrl,
        media_type: mediaType,
        media_name: mediaName,
        lat: loc ? loc.lat : null,
        lng: loc ? loc.lng : null,
        loc_label: loc ? loc.label : "",
        poll: null,
        client_id: cid,
        seen: 0,
        delivered: false,
        edited: 0,
        deleted: 0,
        forwarded: forwarded,
        reply_to: replyTo,
        reply_text: reply ? String(reply.text || "").slice(0, String(reply.text || "").indexOf("e2e1.") === 0 ? 9000 : 200) : null,
        reply_sender: reply ? reply.sender_id : null,
        reply_deleted: reply ? reply.deleted : 0,
        reactions: [],
        created_at: new Date().toISOString()
      };

           if (once) {
        msg.view_once = 1;
        msg.once_opened = 0;
        msg.once_kind = image ? "image" : mediaType;
        msg.image_url = null;
        msg.media_url = null;
        msg.media_name = null;
      }
      io.to("user:" + me).emit("new_message", msg);
      if (!blockedMe) {
        io.to("user:" + otherId).emit("new_message", msg);
        afterNew(msg, chat);
      }

      if (ack) ack({ ok: true });
    } catch (e) {
      console.error(e);
      if (ack) ack({ error: "Server error" });
    }
  });

  /* ---------- GROUPS ---------- */

  // GROUPS: typing indicator
   socket.on("group_typing", async function (data) {
    try {
      console.log("GROUP_TYPING from user", me, JSON.stringify(data));
      const gid = Number(data && data.groupId);
      if (!gid) return;
      const [mem] = await db.query("SELECT user_id FROM group_members WHERE group_id = ?", [gid]);
      const ids = mem.map(function (r) { return Number(r.user_id); });
      if (ids.indexOf(Number(me)) < 0) return;
      const p = await getPriv(me);
      if (!p.typing) return;
      const [u] = await db.query("SELECT username FROM users WHERE id = ?", [me]);
      ids.forEach(function (id) {
        if (id === Number(me)) return;
        io.to("user:" + id).emit("group_typing", {
          group_id: gid,
          user_id: Number(me),
          name: u.length ? u[0].username : "",
          typing: !!(data && data.typing)
        });
      });
    } catch (e) {
      console.error(e);
    }
  });

  // GROUPS: helpers
  async function gMembers(gid) {
    const [mem] = await db.query("SELECT user_id FROM group_members WHERE group_id = ?", [gid]);
    return mem.map(function (r) { return Number(r.user_id); });
  }
  // The owner, or a member with is_admin = 1
  async function gIsAdmin(gid, uid) {
    const [r] = await db.query(
      "SELECT 1 FROM chat_groups g WHERE g.id = ? AND (g.created_by = ? OR EXISTS " +
      "(SELECT 1 FROM group_members m WHERE m.group_id = g.id AND m.user_id = ? AND m.is_admin = 1))",
      [gid, uid, uid]
    );
    return r.length > 0;
  }
  // The message being replied to (must be in the same group)
  async function gFindReply(groupId, replyTo) {
    if (!replyTo) return null;
    const [rr] = await db.query(
      "SELECT gm.id, gm.sender_id, gm.text, gm.deleted, gm.image_url, gm.media_url, gm.lat, gm.poll_id, u.username " +
      "FROM group_messages gm LEFT JOIN users u ON u.id = gm.sender_id WHERE gm.id = ? AND gm.group_id = ?",
      [replyTo, groupId]
    );
    return rr.length ? rr[0] : null;
  }
  function gReplyText(reply) {
    if (!reply) return null;
    const rt = String(reply.text || "");
    if (reply.lat !== null && reply.lat !== undefined) return "\uD83D\uDCCD Location";
    if (reply.poll_id) return "\uD83D\uDCCA " + rt.slice(0, 150);
    return rt ? rt.slice(0, 200) : (reply.image_url ? "\uD83D\uDCF7 Photo" : (reply.media_url ? "\uD83D\uDCCE File" : ""));
  }
  // Delivered marks for members who are online right now
  async function gReceipts(groupId, messageId, ids) {
    try {
      const nowD = new Date();
      for (let i = 0; i < ids.length; i++) {
        const uid = ids[i];
        if (uid === Number(me) || !online[uid]) continue;
        await db.query(
          "INSERT IGNORE INTO group_receipts (group_id, message_id, user_id, delivered_at) VALUES (?, ?, ?, ?)",
          [groupId, messageId, uid, nowD]
        );
      }
      io.to("user:" + me).emit("group_receipt", { group_id: groupId });
    } catch (e2) {
      console.error(e2);
    }
  }

  // GROUPS: send (text, photo, video, audio, file, location, reply, forward)
  socket.on("group_send", async function (data, ack) {
    try {
      const CL = "https://res.cloudinary.com/t2npjdqf/";
      const groupId = Number(data && data.groupId);
      const text = String((data && data.text) || "").trim();
      const image = String((data && data.image) || "").trim();
      const md = data && data.media;
      const loc = cleanLoc(data && data.location);
      let mediaUrl = null, mediaType = null, mediaName = null;

      if (image && (image.indexOf(CL) !== 0 || image.length > 500)) return ack && ack({ error: "Invalid image" });
      if (md && md.url) {
        const u = String(md.url).trim();
        const t = String(md.type || "").trim();
        if (u.indexOf(CL) !== 0 || u.length > 500 || ["video", "audio", "file"].indexOf(t) < 0) {
          return ack && ack({ error: "Invalid file" });
        }
        mediaUrl = u;
        mediaType = t;
        mediaName = String(md.name || "").slice(0, 200) || null;
      }
      if (!groupId || (!text && !image && !mediaUrl && !loc) || text.length > 2000) {
        return ack && ack({ error: "Invalid message" });
      }

      const ids = await gMembers(groupId);
      if (ids.indexOf(Number(me)) < 0) return ack && ack({ error: "Not allowed" });

      // "Only admins can send messages"
      const gp = await groupsRoutes.getPerms(groupId);
      if (gp.only_admins_send && !(await gIsAdmin(groupId, me))) {
        return ack && ack({ error: "Only admins can send messages" });
      }

      // reply: must be in the same group
      let replyTo = Number(data && data.replyTo) || null;
      const reply = await gFindReply(groupId, replyTo);
      if (!reply) replyTo = null;
      const forwarded = data && data.forwarded ? 1 : 0;

            const cid = String((data && data.client_id) || "").slice(0, 40) || null;
      if (cid) {
        const [dup] = await db.query("SELECT id FROM group_messages WHERE sender_id = ? AND client_id = ?", [me, cid]);
        if (dup.length) return ack && ack({ ok: true, duplicate: true });
      }
      const [result] = await db.query(
        "INSERT INTO group_messages (group_id, sender_id, text, reply_to, forwarded, image_url, media_url, media_type, media_name, lat, lng, loc_label, client_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        [groupId, me, text, replyTo, forwarded, image || null, mediaUrl, mediaType, mediaName,
          loc ? loc.lat : null, loc ? loc.lng : null, loc ? loc.label : null, cid]
      );
      const [u] = await db.query("SELECT username FROM users WHERE id = ?", [me]);

      const msg = {
        id: result.insertId,
        group_id: groupId,
        sender_id: Number(me),
        sender_name: u.length ? u[0].username : "",
        text: text,
        created_at: new Date().toISOString(),
        edited: 0,
        deleted: 0,
        forwarded: forwarded,
        reply_to: replyTo,
        reply_text: gReplyText(reply),
        reply_sender: reply ? Number(reply.sender_id) : null,
        reply_sender_name: reply ? (reply.username || "") : "",
        reply_deleted: reply ? Number(reply.deleted) : 0,
        image_url: image || null,
        media_url: mediaUrl,
        media_type: mediaType,
        media_name: mediaName,
        lat: loc ? loc.lat : null,
        lng: loc ? loc.lng : null,
                loc_label: loc ? loc.label : "",
        poll: null,
        client_id: cid,
        reactions: []
      };
      ids.forEach(function (id) { io.to("user:" + id).emit("new_group_message", msg); });
      if (ack) ack({ ok: true });

      // GROUPS EDIT 3: push notification (muted groups and the group he is looking at are skipped)
      notifyNewGroup(msg, ids);
     gReceipts(groupId, result.insertId, ids);
      registerGroupFileNeeds(result.insertId, ids, !!(image || mediaUrl)).catch(function (e) { console.error(e); });
    } catch (e) {
      console.error(e);
      if (ack) ack({ error: "Server error" });
    }
  });

  // GROUPS: create a poll
  socket.on("group_poll_create", async function (data, ack) {
    try {
      const groupId = Number(data && data.groupId);
      if (!groupId) return ack && ack({ error: "Invalid" });
      const pi = cleanPollInput(data);
      if (pi.error) return ack && ack({ error: pi.error });

      const ids = await gMembers(groupId);
      if (ids.indexOf(Number(me)) < 0) return ack && ack({ error: "Not allowed" });
      const gp = await groupsRoutes.getPerms(groupId);
      if (gp.only_admins_send && !(await gIsAdmin(groupId, me))) {
        return ack && ack({ error: "Only admins can send messages" });
      }

      let replyTo = Number(data && data.replyTo) || null;
      const reply = await gFindReply(groupId, replyTo);
      if (!reply) replyTo = null;

            const cid = String((data && data.client_id) || "").slice(0, 40) || null;
      if (cid) {
        const [dup] = await db.query("SELECT id FROM group_messages WHERE sender_id = ? AND client_id = ?", [me, cid]);
        if (dup.length) return ack && ack({ ok: true, duplicate: true });
      }
      const [result] = await db.query(
        "INSERT INTO group_messages (group_id, sender_id, text, reply_to, client_id) VALUES (?, ?, ?, ?, ?)",
        [groupId, me, pi.question, replyTo, cid]
      );
      const mid = result.insertId;
          const [pr] = await db.query(
               "INSERT INTO polls (scope, target_id, message_id, question, multi, closes_ms, allow_add, color, hide_votes, remind_ms) VALUES ('group', ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        [groupId, mid, pi.question, pi.multi ? 1 : 0, pi.closes_ms, pi.allow_add ? 1 : 0, pi.color, pi.hide_votes ? 1 : 0, pi.remind_ms]
      );
      await db.query(
        "INSERT INTO poll_options (poll_id, text) VALUES ?",
        [pi.options.map(function (t) { return [pr.insertId, t]; })]
      );
      await db.query("UPDATE group_messages SET poll_id = ? WHERE id = ?", [pr.insertId, mid]);
      const poll = await groupsRoutes.getPoll("group", mid);
      const [u] = await db.query("SELECT username FROM users WHERE id = ?", [me]);

      const msg = {
        id: mid,
        group_id: groupId,
        sender_id: Number(me),
        sender_name: u.length ? u[0].username : "",
        text: pi.question,
        created_at: new Date().toISOString(),
        edited: 0,
        deleted: 0,
        forwarded: 0,
        reply_to: replyTo,
        reply_text: gReplyText(reply),
        reply_sender: reply ? Number(reply.sender_id) : null,
        reply_sender_name: reply ? (reply.username || "") : "",
        reply_deleted: reply ? Number(reply.deleted) : 0,
        image_url: null,
        media_url: null,
        media_type: null,
        media_name: null,
        lat: null,
        lng: null,
        loc_label: "",
                poll: poll,
        client_id: cid,
        reactions: []
      };
      ids.forEach(function (id) { io.to("user:" + id).emit("new_group_message", msg); });
      if (ack) ack({ ok: true });
      notifyNewGroup(Object.assign({}, msg, { text: "\uD83D\uDCCA " + pi.question }), ids);
      gReceipts(groupId, mid, ids);
    } catch (e) {
      console.error(e);
      if (ack) ack({ error: "Server error" });
    }
  });

  // GROUPS: vote in a poll (optionIds = my choices, empty = remove my vote)
  socket.on("group_poll_vote", async function (data, ack) {
    try {
      const groupId = Number(data && data.groupId);
      const pollId = Number(data && data.pollId);
      if (!groupId || !pollId) return ack && ack({ error: "Invalid" });
      const ids = await gMembers(groupId);
      if (ids.indexOf(Number(me)) < 0) return ack && ack({ error: "Not allowed" });

           const [cl] = await db.query("SELECT 1 FROM polls WHERE id = ? AND closes_ms IS NOT NULL AND closes_ms <= ?", [pollId, Date.now()]);
      if (cl.length) return ack && ack({ error: "This poll is closed" });

      const [p] = await db.query(
        "SELECT p.id, p.message_id, p.multi, gm.deleted FROM polls p " +
        "JOIN group_messages gm ON gm.id = p.message_id " +
        "WHERE p.id = ? AND p.scope = 'group' AND p.target_id = ?",
        [pollId, groupId]
      );
      if (!p.length || Number(p[0].deleted) === 1) return ack && ack({ error: "Poll not found" });

      const want = cleanIds(data && data.optionIds);
      let valid = [];
      if (want.length) {
        const [os] = await db.query("SELECT id FROM poll_options WHERE poll_id = ? AND id IN (?)", [pollId, want]);
        valid = os.map(function (r) { return Number(r.id); });
      }
      if (Number(p[0].multi) !== 1 && valid.length > 1) return ack && ack({ error: "Pick only one option" });

      await db.query("DELETE FROM poll_votes WHERE poll_id = ? AND user_id = ?", [pollId, me]);
      if (valid.length) {
        await db.query(
          "INSERT IGNORE INTO poll_votes (poll_id, option_id, user_id) VALUES ?",
          [valid.map(function (oid) { return [pollId, oid, me]; })]
        );
      }
           await gPollSend(groupId, Number(p[0].message_id), ids);
      if (ack) ack({ ok: true });
    } catch (e) {
      console.error(e);
      if (ack) ack({ error: "Server error" });
    }
  });

   // GROUPS: poll helpers
  async function gPollInfo(groupId, pollId) {
    const [p] = await db.query(
      "SELECT p.id, p.message_id, p.allow_add, p.closes_ms, p.reopened_ms, gm.sender_id, gm.deleted, " +
      "TIMESTAMPDIFF(SECOND, gm.created_at, NOW()) AS age FROM polls p " +
      "JOIN group_messages gm ON gm.id = p.message_id " +
      "WHERE p.id = ? AND p.scope = 'group' AND p.target_id = ?",
      [pollId, groupId]
    );
    return p.length && Number(p[0].deleted) !== 1 ? p[0] : null;
  }
   // hide votes: others see only their own vote + the counts
  function maskPoll(poll, uid, canSee) {
    if (!poll || !Number(poll.hide_votes) || canSee) return poll;
    const seen = {};
    poll.options.forEach(function (o) { o.voters.forEach(function (v) { seen[v.id] = true; }); });
    const copy = Object.assign({}, poll);
    copy.total_voters = Object.keys(seen).length;
    copy.options = poll.options.map(function (o) {
      return Object.assign({}, o, {
        count: o.voters.length,
        voters: o.voters.filter(function (v) { return Number(v.id) === Number(uid); })
      });
    });
    return copy;
  }
  async function gPollSend(groupId, mid, ids) {
    const poll = await groupsRoutes.getPoll("group", mid);
    if (!poll) return;
    const [cr] = await db.query("SELECT sender_id FROM group_messages WHERE id = ?", [mid]);
    const creator = cr.length ? Number(cr[0].sender_id) : 0;
    const [ad] = await db.query(
      "SELECT m.user_id FROM group_members m JOIN chat_groups g ON g.id = m.group_id " +
      "WHERE m.group_id = ? AND (m.is_admin = 1 OR m.user_id = g.created_by)",
      [groupId]
    );
    const admins = ad.map(function (r) { return Number(r.user_id); });
    ids.forEach(function (id) {
      const see = id === creator || admins.indexOf(id) >= 0;
      io.to("user:" + id).emit("group_poll_update", {
        group_id: groupId,
        message_id: mid,
        poll: maskPoll(poll, id, see)
      });
    });
  }

  // GROUPS: add an option (only if the creator allowed it)
  socket.on("group_poll_add_option", async function (data, ack) {
    try {
      const groupId = Number(data && data.groupId);
      const pollId = Number(data && data.pollId);
      const text = String((data && data.text) || "").trim().slice(0, 100);
      if (!groupId || !pollId || !text) return ack && ack({ error: "Type an option" });
      const ids = await gMembers(groupId);
      if (ids.indexOf(Number(me)) < 0) return ack && ack({ error: "Not allowed" });
      const p = await gPollInfo(groupId, pollId);
      if (!p) return ack && ack({ error: "Poll not found" });
      if (Number(p.allow_add) !== 1) return ack && ack({ error: "Adding options is not allowed" });
      if (p.closes_ms && Number(p.closes_ms) <= Date.now()) return ack && ack({ error: "This poll is closed" });
      const [cnt] = await db.query("SELECT COUNT(*) AS n FROM poll_options WHERE poll_id = ?", [pollId]);
      if (Number(cnt[0].n) >= 12) return ack && ack({ error: "Maximum 12 options" });
      const [dup] = await db.query("SELECT 1 FROM poll_options WHERE poll_id = ? AND LOWER(text) = LOWER(?)", [pollId, text]);
      if (dup.length) return ack && ack({ error: "This option already exists" });
      await db.query("INSERT INTO poll_options (poll_id, text, added_by) VALUES (?, ?, ?)", [pollId, text, me]);
      await gPollSend(groupId, Number(p.message_id), ids);
      if (ack) ack({ ok: true });
    } catch (e) {
      console.error(e);
      if (ack) ack({ error: "Server error" });
    }
  });

  // GROUPS: creator closes the poll now
  socket.on("group_poll_close", async function (data, ack) {
    try {
      const groupId = Number(data && data.groupId);
      const pollId = Number(data && data.pollId);
      if (!groupId || !pollId) return ack && ack({ error: "Invalid" });
      const ids = await gMembers(groupId);
      if (ids.indexOf(Number(me)) < 0) return ack && ack({ error: "Not allowed" });
      const p = await gPollInfo(groupId, pollId);
      if (!p) return ack && ack({ error: "Poll not found" });
      if (Number(p.sender_id) !== Number(me)) return ack && ack({ error: "Only the creator can close" });
      if (p.closes_ms && Number(p.closes_ms) <= Date.now()) return ack && ack({ error: "Already closed" });
      await db.query("UPDATE polls SET closes_ms = ? WHERE id = ?", [Date.now(), pollId]);
      await gPollSend(groupId, Number(p.message_id), ids);
      if (ack) ack({ ok: true });
    } catch (e) {
      console.error(e);
      if (ack) ack({ error: "Server error" });
    }
  });

  // GROUPS: creator edits only the question (15 minutes, even after votes)
  socket.on("group_poll_edit_question", async function (data, ack) {
    try {
      const groupId = Number(data && data.groupId);
      const pollId = Number(data && data.pollId);
      const question = String((data && data.question) || "").trim().slice(0, 200);
      if (!groupId || !pollId || !question) return ack && ack({ error: "Type a question" });
      const ids = await gMembers(groupId);
      if (ids.indexOf(Number(me)) < 0) return ack && ack({ error: "Not allowed" });
      const p = await gPollInfo(groupId, pollId);
      if (!p) return ack && ack({ error: "Poll not found" });
      if (Number(p.sender_id) !== Number(me)) return ack && ack({ error: "Only the creator can edit" });
      if (Number(p.age) > 900) return ack && ack({ error: "The question can be edited only for 15 minutes" });
      const mid = Number(p.message_id);
      await db.query("UPDATE polls SET question = ?, edited = 1 WHERE id = ?", [question, pollId]);
      await db.query("UPDATE group_messages SET text = ? WHERE id = ?", [question, mid]);
      await gPollSend(groupId, mid, ids);
      if (ack) ack({ ok: true });
    } catch (e) {
      console.error(e);
      if (ack) ack({ error: "Server error" });
    }
  });

  // GROUPS: edit my own poll before any vote, or reopen a closed poll (all votes are deleted)
  socket.on("group_poll_edit", async function (data, ack) {
    try {
      const groupId = Number(data && data.groupId);
      const pollId = Number(data && data.pollId);
      if (!groupId || !pollId) return ack && ack({ error: "Invalid" });
      const pi = cleanPollInput(data);
      if (pi.error) return ack && ack({ error: pi.error });
      const ids = await gMembers(groupId);
      if (ids.indexOf(Number(me)) < 0) return ack && ack({ error: "Not allowed" });
      const p = await gPollInfo(groupId, pollId);
      if (!p) return ack && ack({ error: "Poll not found" });
      if (Number(p.sender_id) !== Number(me)) return ack && ack({ error: "Only the creator can edit" });

      const mid = Number(p.message_id);
      const closed = !!(p.closes_ms && Number(p.closes_ms) <= Date.now());
      const [vc] = await db.query("SELECT COUNT(*) AS n FROM poll_votes WHERE poll_id = ?", [pollId]);
      if (!closed && Number(vc[0].n) > 0) {
        return ack && ack({ error: "Voting has started. This poll cannot be edited" });
      }
      const reopened = closed ? Date.now() : (p.reopened_ms ? Number(p.reopened_ms) : null);

      const conn = await db.getConnection();
      try {
        await conn.beginTransaction();
        await conn.query("DELETE FROM poll_votes WHERE poll_id = ?", [pollId]);
        await conn.query("DELETE FROM poll_options WHERE poll_id = ?", [pollId]);
        await conn.query(
          "INSERT INTO poll_options (poll_id, text) VALUES ?",
          [pi.options.map(function (t) { return [pollId, t]; })]
        );
        await conn.query(
                   "UPDATE polls SET question = ?, multi = ?, closes_ms = ?, allow_add = ?, color = ?, hide_votes = ?, remind_ms = ?, reminded = 0, edited = 1, reopened_ms = ? WHERE id = ?",
          [pi.question, pi.multi ? 1 : 0, pi.closes_ms, pi.allow_add ? 1 : 0, pi.color, pi.hide_votes ? 1 : 0, pi.remind_ms, reopened, pollId]
        );
        await conn.query("UPDATE group_messages SET text = ? WHERE id = ?", [pi.question, mid]);
        await conn.commit();
      } catch (e2) {
        await conn.rollback();
        throw e2;
      } finally {
        conn.release();
      }
      await gPollSend(groupId, mid, ids);
      if (ack) ack({ ok: true });
    } catch (e) {
      console.error(e);
      if (ack) ack({ error: "Server error" });
    }
  });

  // GROUPS: edit my own message (a photo, video or file message may get a caption, or lose it)
  socket.on("group_edit", async function (data, ack) {
    try {
      const groupId = Number(data && data.groupId);
      const messageId = Number(data && data.messageId);
      const text = String((data && data.text) || "").trim();
      if (!groupId || !messageId || text.length > 2000) return ack && ack({ error: "Invalid message" });
      const ids = await gMembers(groupId);
      if (ids.indexOf(Number(me)) < 0) return ack && ack({ error: "Not allowed" });

      // notices, polls and locations cannot be edited
      const [own] = await db.query(
        "SELECT id, image_url, media_url FROM group_messages WHERE id = ? AND group_id = ? AND sender_id = ? AND deleted = 0 AND is_system = 0 AND poll_id IS NULL AND lat IS NULL",
        [messageId, groupId, me]
      );
      if (own.length === 0) return ack && ack({ error: "Cannot edit this message" });

      // GROUPS EDIT 4: only a message with a photo or file may have an empty text
      const hasFile = !!(own[0].image_url || own[0].media_url);
      if (!text && !hasFile) return ack && ack({ error: "Invalid message" });

      await db.query("UPDATE group_messages SET text = ?, edited = 1 WHERE id = ?", [text, messageId]);
      const payload = { group_id: groupId, id: messageId, text: text, edited: 1 };
      ids.forEach(function (id) { io.to("user:" + id).emit("group_message_edited", payload); });
      if (ack) ack({ ok: true });
    } catch (e) {
      console.error(e);
      if (ack) ack({ error: "Server error" });
    }
  });

  // GROUPS: delete. For everyone: my own messages, or any message if I am an admin.
  socket.on("group_delete", async function (data, ack) {
    try {
      const groupId = Number(data && data.groupId);
      const dids = cleanIds(data && data.ids);
      const forAll = !!(data && data.forAll);
      if (!groupId || dids.length === 0) return ack && ack({ error: "Invalid" });
      const ids = await gMembers(groupId);
      if (ids.indexOf(Number(me)) < 0) return ack && ack({ error: "Not allowed" });

      if (forAll) {
        const iAmAdmin = await gIsAdmin(groupId, me);
        let rows;
        if (iAmAdmin) {
          [rows] = await db.query(
            "SELECT id FROM group_messages WHERE group_id = ? AND is_system = 0 AND id IN (?)",
            [groupId, dids]
          );
        } else {
          [rows] = await db.query(
            "SELECT id FROM group_messages WHERE group_id = ? AND is_system = 0 AND sender_id = ? AND id IN (?)",
            [groupId, me, dids]
          );
        }
       const okIds = rows.map(function (r) { return Number(r.id); });
        const [gfl] = await db.query("SELECT image_url, media_url FROM group_messages WHERE id IN (?) AND file_removed = 0", [okIds.length ? okIds : [0]]);
        const gFileUrls = [];
        gfl.forEach(function (r) {
          [r.image_url, r.media_url].forEach(function (u) { if (u && gFileUrls.indexOf(u) < 0) gFileUrls.push(u); });
        });
        if (okIds.length === 0) return ack && ack({ error: "Not allowed" });

        await db.query(
          "UPDATE group_messages SET deleted = 1, text = '', image_url = NULL, media_url = NULL, media_type = NULL, media_name = NULL, lat = NULL, lng = NULL, loc_label = NULL, poll_id = NULL WHERE group_id = ? AND id IN (?)",
          [groupId, okIds]
        );
             await db.query("DELETE FROM group_message_reactions WHERE message_id IN (?)", [okIds]);
        await db.query("DELETE FROM group_file_saves WHERE message_id IN (?)", [okIds]);
        dropFiles(gFileUrls).catch(function (e) { console.error(e); });
        await db.query("DELETE FROM group_stars WHERE message_id IN (?)", [okIds]);
        const [dp] = await db.query("DELETE FROM group_pins WHERE group_id = ? AND message_id IN (?)", [groupId, okIds]);
        const payload = { group_id: groupId, ids: okIds, for_all: true };
        ids.forEach(function (id) { io.to("user:" + id).emit("group_messages_deleted", payload); });
        if (dp && dp.affectedRows) {
          ids.forEach(function (id) { io.to("user:" + id).emit("group_update", { group_id: groupId, action: "pins" }); });
        }
      } else {
        const [found] = await db.query(
          "SELECT id FROM group_messages WHERE group_id = ? AND id IN (?)",
          [groupId, dids]
        );
        const okIds = found.map(function (r) { return Number(r.id); });
        if (okIds.length > 0) {
          await db.query(
            "INSERT IGNORE INTO group_message_hidden (message_id, user_id) VALUES ?",
            [okIds.map(function (id) { return [id, me]; })]
          );
        }
        io.to("user:" + me).emit("group_messages_deleted", { group_id: groupId, ids: okIds, for_all: false });
      }
      if (ack) ack({ ok: true });
    } catch (e) {
      console.error(e);
      if (ack) ack({ error: "Server error" });
    }
  });

  // GROUPS: react (same emoji again removes it)
  socket.on("group_react", async function (data, ack) {
    try {
      const groupId = Number(data && data.groupId);
      const messageId = Number(data && data.messageId);
      const emoji = String((data && data.emoji) || "").trim().slice(0, 16);
      if (!groupId || !messageId || !emoji) return ack && ack({ error: "Invalid" });
      const ids = await gMembers(groupId);
      if (ids.indexOf(Number(me)) < 0) return ack && ack({ error: "Not allowed" });

      const [m] = await db.query(
        "SELECT id FROM group_messages WHERE id = ? AND group_id = ? AND deleted = 0 AND is_system = 0",
        [messageId, groupId]
      );
      if (m.length === 0) return ack && ack({ error: "Message not found" });

      const [cur] = await db.query(
        "SELECT emoji FROM group_message_reactions WHERE message_id = ? AND user_id = ?",
        [messageId, me]
      );
      if (cur.length && cur[0].emoji === emoji) {
        await db.query("DELETE FROM group_message_reactions WHERE message_id = ? AND user_id = ?", [messageId, me]);
      } else {
        await db.query(
          "INSERT INTO group_message_reactions (message_id, user_id, emoji) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE emoji = VALUES(emoji)",
          [messageId, me, emoji]
        );
      }
      const [rx] = await db.query(
        "SELECT user_id, emoji FROM group_message_reactions WHERE message_id = ?",
        [messageId]
      );
      const payload = {
        group_id: groupId,
        message_id: messageId,
        reactions: rx.map(function (r) { return { user_id: Number(r.user_id), emoji: r.emoji }; })
      };
      ids.forEach(function (id) { io.to("user:" + id).emit("group_reaction_update", payload); });
      if (ack) ack({ ok: true });
    } catch (e) {
      console.error(e);
      if (ack) ack({ error: "Server error" });
    }
  });

  /* ---------- end GROUPS ---------- */

  // CHAT: create a poll
  socket.on("poll_create", async function (data, ack) {
    try {
      const chatId = Number(data && data.chatId);
      if (!chatId) return ack && ack({ error: "Invalid" });
      const pi = cleanPollInput(data);
      if (pi.error) return ack && ack({ error: pi.error });

      const chat = await getChat(chatId);
      if (!chat) return ack && ack({ error: "Chat not found" });
      if (!isMember(chat, me)) return ack && ack({ error: "Not allowed" });

      const blockers = await blockedBetween(me, otherOf(chat, me));
      if (blockers.indexOf(Number(me)) >= 0) return ack && ack({ error: "You blocked this contact" });
      const blockedMe = blockers.length > 0;

      let replyTo = Number(data && data.replyTo) || null;
      let reply = null;
      if (replyTo) {
        const [rr] = await db.query(
          "SELECT id, sender_id, text, deleted FROM messages WHERE id = ? AND chat_id = ?",
          [replyTo, chatId]
        );
        if (rr.length) reply = rr[0];
        else replyTo = null;
      }

           const cid = String((data && data.client_id) || "").slice(0, 40) || null;
      if (cid) {
        const [dup] = await db.query("SELECT id FROM messages WHERE sender_id = ? AND client_id = ?", [me, cid]);
        if (dup.length) return ack && ack({ ok: true, duplicate: true });
      }
      const [result] = await db.query(
        "INSERT INTO messages (chat_id, sender_id, text, reply_to, client_id) VALUES (?, ?, ?, ?, ?)",
        [chatId, me, pi.question, replyTo, cid]
      );
      const mid = result.insertId;
      const [pr] = await db.query(
                        "INSERT INTO polls (scope, target_id, message_id, question, multi, closes_ms, allow_add, color) VALUES ('chat', ?, ?, ?, ?, ?, ?, ?)",
        [chatId, mid, pi.question, pi.multi ? 1 : 0, pi.closes_ms, pi.allow_add ? 1 : 0, pi.color]
      );
      await db.query(
        "INSERT INTO poll_options (poll_id, text) VALUES ?",
        [pi.options.map(function (t) { return [pr.insertId, t]; })]
      );
      await db.query("UPDATE messages SET poll_id = ? WHERE id = ?", [pr.insertId, mid]);
      const poll = await groupsRoutes.getPoll("chat", mid);

      const msg = {
        id: mid,
        chat_id: chatId,
        sender_id: me,
        text: pi.question,
        image_url: null,
        media_url: null,
        media_type: null,
        media_name: null,
        lat: null,
        lng: null,
        loc_label: "",
        poll: poll,
        client_id: cid,
        seen: 0,
        delivered: false,
        edited: 0,
        deleted: 0,
        forwarded: 0,
        reply_to: replyTo,
        reply_text: reply ? String(reply.text || "").slice(0, 200) : null,
        reply_sender: reply ? reply.sender_id : null,
        reply_deleted: reply ? reply.deleted : 0,
        reactions: [],
        created_at: new Date().toISOString()
      };
      io.to("user:" + me).emit("new_message", msg);
      if (!blockedMe) {
        io.to("user:" + otherOf(chat, me)).emit("new_message", msg);
        afterNew(Object.assign({}, msg, { text: "\uD83D\uDCCA " + pi.question }), chat);
      }
      if (ack) ack({ ok: true });
    } catch (e) {
      console.error(e);
      if (ack) ack({ error: "Server error" });
    }
  });

  // CHAT: vote in a poll
  socket.on("poll_vote", async function (data, ack) {
    try {
      const chatId = Number(data && data.chatId);
      const pollId = Number(data && data.pollId);
      if (!chatId || !pollId) return ack && ack({ error: "Invalid" });
      const chat = await getChat(chatId);
      if (!chat || !isMember(chat, me)) return ack && ack({ error: "Not allowed" });

      const blockers = await blockedBetween(me, otherOf(chat, me));
         if (blockers.length) return ack && ack({ error: "Cannot vote in this chat" });
      const [cl] = await db.query("SELECT 1 FROM polls WHERE id = ? AND closes_ms IS NOT NULL AND closes_ms <= ?", [pollId, Date.now()]);
      if (cl.length) return ack && ack({ error: "This poll is closed" });

      const [p] = await db.query(
        "SELECT p.id, p.message_id, p.multi, m.deleted FROM polls p " +
        "JOIN messages m ON m.id = p.message_id " +
        "WHERE p.id = ? AND p.scope = 'chat' AND p.target_id = ?",
        [pollId, chatId]
      );
      if (!p.length || Number(p[0].deleted) === 1) return ack && ack({ error: "Poll not found" });

      const want = cleanIds(data && data.optionIds);
      let valid = [];
      if (want.length) {
        const [os] = await db.query("SELECT id FROM poll_options WHERE poll_id = ? AND id IN (?)", [pollId, want]);
        valid = os.map(function (r) { return Number(r.id); });
      }
      if (Number(p[0].multi) !== 1 && valid.length > 1) return ack && ack({ error: "Pick only one option" });

      await db.query("DELETE FROM poll_votes WHERE poll_id = ? AND user_id = ?", [pollId, me]);
      if (valid.length) {
        await db.query(
          "INSERT IGNORE INTO poll_votes (poll_id, option_id, user_id) VALUES ?",
          [valid.map(function (oid) { return [pollId, oid, me]; })]
        );
      }
      const poll = await groupsRoutes.getPoll("chat", Number(p[0].message_id));
      const payload = { chat_id: chatId, message_id: Number(p[0].message_id), poll: poll };
      io.to("user:" + otherOf(chat, me)).emit("poll_update", payload);
      io.to("user:" + me).emit("poll_update", payload);
      if (ack) ack({ ok: true });
    } catch (e) {
      console.error(e);
      if (ack) ack({ error: "Server error" });
    }
  });
  // CHAT: add an option to a poll (only if the creator allowed it)
  socket.on("poll_add_option", async function (data, ack) {
    try {
      const chatId = Number(data && data.chatId);
      const pollId = Number(data && data.pollId);
      const text = String((data && data.text) || "").trim().slice(0, 100);
      if (!chatId || !pollId || !text) return ack && ack({ error: "Type an option" });
      const chat = await getChat(chatId);
      if (!chat || !isMember(chat, me)) return ack && ack({ error: "Not allowed" });
      const blockers = await blockedBetween(me, otherOf(chat, me));
      if (blockers.length) return ack && ack({ error: "Cannot change this poll" });

      const [p] = await db.query(
        "SELECT p.id, p.message_id, p.allow_add, p.closes_ms, m.deleted FROM polls p " +
        "JOIN messages m ON m.id = p.message_id " +
        "WHERE p.id = ? AND p.scope = 'chat' AND p.target_id = ?",
        [pollId, chatId]
      );
      if (!p.length || Number(p[0].deleted) === 1) return ack && ack({ error: "Poll not found" });
      if (Number(p[0].allow_add) !== 1) return ack && ack({ error: "Adding options is not allowed" });
      if (p[0].closes_ms && Number(p[0].closes_ms) <= Date.now()) return ack && ack({ error: "This poll is closed" });

      const [cnt] = await db.query("SELECT COUNT(*) AS n FROM poll_options WHERE poll_id = ?", [pollId]);
            if (Number(cnt[0].n) >= 12) return ack && ack({ error: "Maximum 12 options" });
      const [dup] = await db.query("SELECT 1 FROM poll_options WHERE poll_id = ? AND LOWER(text) = LOWER(?)", [pollId, text]);
      if (dup.length) return ack && ack({ error: "This option already exists" });

      await db.query("INSERT INTO poll_options (poll_id, text, added_by) VALUES (?, ?, ?)", [pollId, text, me]);
      const poll = await groupsRoutes.getPoll("chat", Number(p[0].message_id));
      const payload = { chat_id: chatId, message_id: Number(p[0].message_id), poll: poll };
      io.to("user:" + otherOf(chat, me)).emit("poll_update", payload);
      io.to("user:" + me).emit("poll_update", payload);
      if (ack) ack({ ok: true });
    } catch (e) {
      console.error(e);
      if (ack) ack({ error: "Server error" });
    }
  });
    // CHAT: edit my own poll (before any vote), or reopen a closed poll (all votes are deleted)
   // CHAT: creator closes the poll now
  socket.on("poll_close", async function (data, ack) {
    try {
      const chatId = Number(data && data.chatId);
      const pollId = Number(data && data.pollId);
      if (!chatId || !pollId) return ack && ack({ error: "Invalid" });
      const chat = await getChat(chatId);
      if (!chat || !isMember(chat, me)) return ack && ack({ error: "Not allowed" });
      const [p] = await db.query(
        "SELECT p.id, p.message_id, p.closes_ms, m.sender_id, m.deleted FROM polls p " +
        "JOIN messages m ON m.id = p.message_id " +
        "WHERE p.id = ? AND p.scope = 'chat' AND p.target_id = ?",
        [pollId, chatId]
      );
      if (!p.length || Number(p[0].deleted) === 1) return ack && ack({ error: "Poll not found" });
      if (Number(p[0].sender_id) !== Number(me)) return ack && ack({ error: "Only the creator can close" });
      if (p[0].closes_ms && Number(p[0].closes_ms) <= Date.now()) return ack && ack({ error: "Already closed" });
      await db.query("UPDATE polls SET closes_ms = ? WHERE id = ?", [Date.now(), pollId]);
      const poll = await groupsRoutes.getPoll("chat", Number(p[0].message_id));
      const payload = { chat_id: chatId, message_id: Number(p[0].message_id), poll: poll };
      io.to("user:" + otherOf(chat, me)).emit("poll_update", payload);
      io.to("user:" + me).emit("poll_update", payload);
      if (ack) ack({ ok: true });
    } catch (e) {
      console.error(e);
      if (ack) ack({ error: "Server error" });
    }
  });

  // CHAT: creator edits only the question (allowed for 15 minutes, even after votes)
  socket.on("poll_edit_question", async function (data, ack) {
    try {
      const chatId = Number(data && data.chatId);
      const pollId = Number(data && data.pollId);
      const question = String((data && data.question) || "").trim().slice(0, 200);
      if (!chatId || !pollId || !question) return ack && ack({ error: "Type a question" });
      const chat = await getChat(chatId);
      if (!chat || !isMember(chat, me)) return ack && ack({ error: "Not allowed" });
      const [p] = await db.query(
        "SELECT p.id, p.message_id, m.sender_id, m.deleted, TIMESTAMPDIFF(SECOND, m.created_at, NOW()) AS age FROM polls p " +
        "JOIN messages m ON m.id = p.message_id " +
        "WHERE p.id = ? AND p.scope = 'chat' AND p.target_id = ?",
        [pollId, chatId]
      );
      if (!p.length || Number(p[0].deleted) === 1) return ack && ack({ error: "Poll not found" });
      if (Number(p[0].sender_id) !== Number(me)) return ack && ack({ error: "Only the creator can edit" });
      if (Number(p[0].age) > 900) return ack && ack({ error: "The question can be edited only for 15 minutes" });
      const mid = Number(p[0].message_id);
      await db.query("UPDATE polls SET question = ?, edited = 1 WHERE id = ?", [question, pollId]);
      await db.query("UPDATE messages SET text = ? WHERE id = ?", [question, mid]);
      const poll = await groupsRoutes.getPoll("chat", mid);
      const payload = { chat_id: chatId, message_id: mid, poll: poll };
      io.to("user:" + otherOf(chat, me)).emit("poll_update", payload);
      io.to("user:" + me).emit("poll_update", payload);
      if (ack) ack({ ok: true });
    } catch (e) {
      console.error(e);
      if (ack) ack({ error: "Server error" });
    }
  });

  socket.on("poll_edit", async function (data, ack) {
    try {
      const chatId = Number(data && data.chatId);
      const pollId = Number(data && data.pollId);
      if (!chatId || !pollId) return ack && ack({ error: "Invalid" });
      const pi = cleanPollInput(data);
      if (pi.error) return ack && ack({ error: pi.error });

      const chat = await getChat(chatId);
      if (!chat || !isMember(chat, me)) return ack && ack({ error: "Not allowed" });
      const blockers = await blockedBetween(me, otherOf(chat, me));
      if (blockers.length) return ack && ack({ error: "Cannot change this poll" });

      const [p] = await db.query(
        "SELECT p.id, p.message_id, p.closes_ms, p.reopened_ms, m.sender_id, m.deleted FROM polls p " +
        "JOIN messages m ON m.id = p.message_id " +
        "WHERE p.id = ? AND p.scope = 'chat' AND p.target_id = ?",
        [pollId, chatId]
      );
      if (!p.length || Number(p[0].deleted) === 1) return ack && ack({ error: "Poll not found" });
      if (Number(p[0].sender_id) !== Number(me)) return ack && ack({ error: "Only the creator can edit" });

      const mid = Number(p[0].message_id);
      const closed = !!(p[0].closes_ms && Number(p[0].closes_ms) <= Date.now());
      const [vc] = await db.query("SELECT COUNT(*) AS n FROM poll_votes WHERE poll_id = ?", [pollId]);
      if (!closed && Number(vc[0].n) > 0) {
        return ack && ack({ error: "Voting has started. This poll cannot be edited" });
      }
      const reopened = closed ? Date.now() : (p[0].reopened_ms ? Number(p[0].reopened_ms) : null);

      const conn = await db.getConnection();
      try {
        await conn.beginTransaction();
        await conn.query("DELETE FROM poll_votes WHERE poll_id = ?", [pollId]);
        await conn.query("DELETE FROM poll_options WHERE poll_id = ?", [pollId]);
        await conn.query(
          "INSERT INTO poll_options (poll_id, text) VALUES ?",
          [pi.options.map(function (t) { return [pollId, t]; })]
        );
        await conn.query(
          "UPDATE polls SET question = ?, multi = ?, closes_ms = ?, allow_add = ?, color = ?, edited = 1, reopened_ms = ? WHERE id = ?",
          [pi.question, pi.multi ? 1 : 0, pi.closes_ms, pi.allow_add ? 1 : 0, pi.color, reopened, pollId]
        );
        await conn.query("UPDATE messages SET text = ? WHERE id = ?", [pi.question, mid]);
        await conn.commit();
      } catch (e2) {
        await conn.rollback();
        throw e2;
      } finally {
        conn.release();
      }

      const poll = await groupsRoutes.getPoll("chat", mid);
      const payload = { chat_id: chatId, message_id: mid, poll: poll };
      io.to("user:" + otherOf(chat, me)).emit("poll_update", payload);
      io.to("user:" + me).emit("poll_update", payload);
      if (ack) ack({ ok: true });
    } catch (e) {
      console.error(e);
      if (ack) ack({ error: "Server error" });
    }
  });
    // LIVE LOCATION: start
  socket.on("live_start", async function (data, ack) {
    try {
      const chatId = Number(data && data.chatId);
      const lat = Number(data && data.lat);
      const lng = Number(data && data.lng);
      const endsAt = Math.floor(Number(data && data.endsAt));
      if (!chatId || !isFinite(lat) || !isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
        return ack && ack({ error: "Invalid location" });
      }
      const nowMs = Date.now();
      if (!(endsAt >= nowMs + 60000)) return ack && ack({ error: "Pick a future time" });
      if (endsAt > nowMs + LIVE_MAX_MS) return ack && ack({ error: "Live location can be shared for 7 days at most" });

      const chat = await getChat(chatId);
      if (!chat) return ack && ack({ error: "Chat not found" });
      if (!isMember(chat, me)) return ack && ack({ error: "Not allowed" });
      const blockers = await blockedBetween(me, otherOf(chat, me));
      if (blockers.indexOf(Number(me)) >= 0) return ack && ack({ error: "You blocked this contact" });
      const blockedMe = blockers.length > 0;

      let replyTo = Number(data && data.replyTo) || null;
      let reply = null;
      if (replyTo) {
        const [rr] = await db.query(
          "SELECT id, sender_id, text, deleted FROM messages WHERE id = ? AND chat_id = ?",
          [replyTo, chatId]
        );
        if (rr.length) reply = rr[0];
        else replyTo = null;
      }

      const [result] = await db.query(
        "INSERT INTO messages (chat_id, sender_id, text, reply_to, lat, lng, loc_label) VALUES (?, ?, '', ?, ?, ?, '')",
        [chatId, me, replyTo, lat, lng]
      );
      const mid = result.insertId;
      await db.query(
        "INSERT INTO live_shares (message_id, chat_id, user_id, ends_ms, stopped, last_ms) VALUES (?, ?, ?, ?, 0, ?)",
        [mid, chatId, me, endsAt, nowMs]
      );

      const msg = {
        id: mid,
        chat_id: chatId,
        sender_id: me,
        text: "",
        image_url: null,
        media_url: null,
        media_type: null,
        media_name: null,
        lat: lat,
        lng: lng,
        loc_label: "",
        poll: null,
        live: { ends_ms: endsAt, stopped: 0, last_ms: nowMs },
        seen: 0,
        delivered: false,
        edited: 0,
        deleted: 0,
        forwarded: 0,
        reply_to: replyTo,
        reply_text: reply ? String(reply.text || "").slice(0, 200) : null,
        reply_sender: reply ? reply.sender_id : null,
        reply_deleted: reply ? reply.deleted : 0,
        reactions: [],
        created_at: new Date().toISOString()
      };
      io.to("user:" + me).emit("new_message", msg);
      if (!blockedMe) {
        io.to("user:" + otherOf(chat, me)).emit("new_message", msg);
        afterNew(Object.assign({}, msg, { text: "\uD83D\uDCCD Live location" }), chat);
      }
      if (ack) ack({ ok: true });
    } catch (e) {
      console.error(e);
      if (ack) ack({ error: "Server error" });
    }
  });

  // LIVE LOCATION: my phone sends a new position
  socket.on("live_update", async function (data) {
    try {
      const chatId = Number(data && data.chatId);
      const mid = Number(data && data.messageId);
      const lat = Number(data && data.lat);
      const lng = Number(data && data.lng);
      if (!chatId || !mid || !isFinite(lat) || !isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return;
      const chat = await getChat(chatId);
      if (!chat || !isMember(chat, me)) return;
      const nowMs = Date.now();
      const [r] = await db.query(
        "UPDATE live_shares s JOIN messages m ON m.id = s.message_id " +
        "SET s.last_ms = ?, m.lat = ?, m.lng = ? " +
        "WHERE s.message_id = ? AND s.chat_id = ? AND s.user_id = ? AND s.stopped = 0 " +
        "AND s.ends_ms > ? AND m.deleted = 0 AND s.last_ms <= ?",
        [nowMs, lat, lng, mid, chatId, me, nowMs, nowMs - 3000]
      );
      if (!r.affectedRows) return;
      await liveEmit(chat, me, "live_pos", { chat_id: chatId, message_id: mid, lat: lat, lng: lng, last_ms: nowMs });
    } catch (e) {
      console.error(e);
    }
  });

  // LIVE LOCATION: stop now
  socket.on("live_stop", async function (data, ack) {
    try {
      const chatId = Number(data && data.chatId);
      const mid = Number(data && data.messageId);
      const chat = chatId ? await getChat(chatId) : null;
      if (!chat || !isMember(chat, me) || !mid) return ack && ack({ error: "Not allowed" });
      const [r] = await db.query(
        "UPDATE live_shares SET stopped = 1 WHERE message_id = ? AND chat_id = ? AND user_id = ? AND stopped = 0 AND ends_ms > ?",
        [mid, chatId, me, Date.now()]
      );
      if (!r.affectedRows) return ack && ack({ error: "Already ended" });
      const [s] = await db.query("SELECT ends_ms, last_ms FROM live_shares WHERE message_id = ?", [mid]);
      await liveEmit(chat, me, "live_state", {
        chat_id: chatId, message_id: mid, ends_ms: Number(s[0].ends_ms), stopped: 1, last_ms: Number(s[0].last_ms)
      });
      if (ack) ack({ ok: true });
    } catch (e) {
      console.error(e);
      if (ack) ack({ error: "Server error" });
    }
  });

  // LIVE LOCATION: extend the end time
  socket.on("live_extend", async function (data, ack) {
    try {
      const chatId = Number(data && data.chatId);
      const mid = Number(data && data.messageId);
      const endsAt = Math.floor(Number(data && data.endsAt));
      const nowMs = Date.now();
      const chat = chatId ? await getChat(chatId) : null;
      if (!chat || !isMember(chat, me) || !mid) return ack && ack({ error: "Not allowed" });
      if (!(endsAt > nowMs)) return ack && ack({ error: "Pick a future time" });
      if (endsAt > nowMs + LIVE_MAX_MS) return ack && ack({ error: "Live location can be shared for 7 days at most" });
      const [r] = await db.query(
        "UPDATE live_shares SET ends_ms = ? WHERE message_id = ? AND chat_id = ? AND user_id = ? " +
        "AND stopped = 0 AND ends_ms > ? AND ends_ms < ?",
        [endsAt, mid, chatId, me, nowMs, endsAt]
      );
      if (!r.affectedRows) return ack && ack({ error: "Cannot extend. The sharing may have ended" });
      const [s] = await db.query("SELECT ends_ms, last_ms FROM live_shares WHERE message_id = ?", [mid]);
      await liveEmit(chat, me, "live_state", {
        chat_id: chatId, message_id: mid, ends_ms: Number(s[0].ends_ms), stopped: 0, last_ms: Number(s[0].last_ms)
      });
      if (ack) ack({ ok: true });
    } catch (e) {
      console.error(e);
      if (ack) ack({ error: "Server error" });
    }
  });
   // VIEW ONCE: the receiver opens it and gets the link one time only
  socket.on("once_open", async function (data, ack) {
    try {
      const chatId = Number(data && data.chatId);
      const mid = Number(data && data.messageId);
      const chat = chatId ? await getChat(chatId) : null;
      if (!chat || !isMember(chat, Number(me)) || !mid) return ack && ack({ error: "Not allowed" });
      const [rows] = await db.query(
        "SELECT id, sender_id, image_url, media_url, media_type FROM messages WHERE id = ? AND chat_id = ? AND view_once = 1 AND deleted = 0",
        [mid, chatId]
      );
      if (!rows.length) return ack && ack({ error: "Not available" });
      const r = rows[0];
      if (Number(r.sender_id) === Number(me)) return ack && ack({ error: "Only the receiver can open this" });
      const url = r.image_url || r.media_url;
      if (!url) return ack && ack({ error: "Already opened" });
      const [up] = await db.query(
        "UPDATE messages SET once_opened = 1, once_at = ? WHERE id = ? AND once_opened = 0",
        [Date.now(), mid]
      );
      if (!up.affectedRows) return ack && ack({ error: "Already opened" });
      const pl = { chat_id: chatId, message_id: mid };
      io.to("user:" + me).emit("once_opened", pl);
      io.to("user:" + otherOf(chat, Number(me))).emit("once_opened", pl);
      if (ack) ack({ ok: true, url: url, kind: r.image_url ? "image" : r.media_type });
      // the file is deleted 10 minutes later (time to watch or listen)
      setTimeout(async function () {
        try {
          if (await cloudDelete(url)) {
            await db.query("UPDATE messages SET image_url = NULL, media_url = NULL WHERE id = ?", [mid]);
          }
        } catch (e2) {
          console.error(e2);
        }
      }, 10 * 60000);
    } catch (e) {
      console.error(e);
      if (ack) ack({ error: "Server error" });
    }
  });

  // Edit my own message
  socket.on("edit_message", async function (data, ack) {
    try {
      const chatId = Number(data && data.chatId);
      const messageId = Number(data && data.messageId);
      const text = String((data && data.text) || "").trim();
           if (!chatId || !messageId || !text || text.length > (text.indexOf("e2e1.") === 0 ? 9000 : 2000)) {
        return ack && ack({ error: "Invalid message" });
      }
      const chat = await getChat(chatId);
      if (!chat || !isMember(chat, me)) return ack && ack({ error: "Not allowed" });

      // polls and locations cannot be edited
      const [own] = await db.query(
        "SELECT id FROM messages WHERE id = ? AND chat_id = ? AND sender_id = ? AND deleted = 0 AND poll_id IS NULL AND lat IS NULL",
        [messageId, chatId, me]
      );
      if (own.length === 0) return ack && ack({ error: "Cannot edit this message" });

      await db.query("UPDATE messages SET text = ?, edited = 1 WHERE id = ?", [text, messageId]);

      const payload = { chat_id: chatId, id: messageId, text: text, edited: 1 };
      io.to("user:" + otherOf(chat, me)).emit("message_edited", payload);
      io.to("user:" + me).emit("message_edited", payload);
      if (ack) ack({ ok: true });
    } catch (e) {
      console.error(e);
      if (ack) ack({ error: "Server error" });
    }
  });

  // Delete messages: for me only, or for everyone (only my own messages)
  socket.on("delete_messages", async function (data, ack) {
    try {
      const chatId = Number(data && data.chatId);
      const ids = cleanIds(data && data.ids);
      const forAll = !!(data && data.forAll);
      if (!chatId || ids.length === 0) return ack && ack({ error: "Invalid" });

      const chat = await getChat(chatId);
      if (!chat || !isMember(chat, me)) return ack && ack({ error: "Not allowed" });

      if (forAll) {
        const [mine] = await db.query(
          "SELECT id FROM messages WHERE chat_id = ? AND sender_id = ? AND id IN (?)",
          [chatId, me, ids]
        );
                const okIds = mine.map(function (r) { return Number(r.id); });
        const [fl] = await db.query("SELECT image_url, media_url FROM messages WHERE id IN (?) AND file_removed = 0", [okIds.length ? okIds : [0]]);
        const fileUrls = [];
        fl.forEach(function (r) {
          [r.image_url, r.media_url].forEach(function (u) { if (u && fileUrls.indexOf(u) < 0) fileUrls.push(u); });
        });
        if (okIds.length === 0) return ack && ack({ error: "Not allowed" });

        await db.query(
                    "UPDATE messages SET deleted = 1, text = '', image_url = NULL, media_url = NULL, media_type = NULL, media_name = NULL, lat = NULL, lng = NULL, loc_label = NULL, poll_id = NULL WHERE chat_id = ? AND id IN (?)",
          [chatId, okIds]
        );
        await db.query("DELETE FROM message_reactions WHERE message_id IN (?)", [okIds]);
              await db.query("DELETE FROM chat_stars WHERE message_id IN (?)", [okIds]);
        await db.query("DELETE FROM file_saves WHERE message_id IN (?)", [okIds]);
        dropFiles(fileUrls).catch(function (e) { console.error(e); });
        const [dp] = await db.query("DELETE FROM chat_pins WHERE chat_id = ? AND message_id IN (?)", [chatId, okIds]);

        const payload = { chat_id: chatId, ids: okIds, for_all: true };
        io.to("user:" + otherOf(chat, me)).emit("messages_deleted", payload);
        io.to("user:" + me).emit("messages_deleted", payload);
        if (dp && dp.affectedRows) {
          const up = { chat_id: chatId, action: "pins" };
          io.to("user:" + otherOf(chat, me)).emit("chat_update", up);
          io.to("user:" + me).emit("chat_update", up);
        }
      } else {
        const [found] = await db.query(
          "SELECT id FROM messages WHERE chat_id = ? AND id IN (?)",
          [chatId, ids]
        );
        const okIds = found.map(function (r) { return Number(r.id); });
        if (okIds.length > 0) {
          await db.query(
            "INSERT IGNORE INTO message_hidden (message_id, user_id) VALUES ?",
            [okIds.map(function (id) { return [id, me]; })]
          );
        }
        io.to("user:" + me).emit("messages_deleted", {
          chat_id: chatId,
          ids: okIds,
          for_all: false
        });
      }
      if (ack) ack({ ok: true });
    } catch (e) {
      console.error(e);
      if (ack) ack({ error: "Server error" });
    }
  });

  // React with an emoji (same emoji again removes it)
  socket.on("react", async function (data, ack) {
    try {
      const chatId = Number(data && data.chatId);
      const messageId = Number(data && data.messageId);
      const emoji = String((data && data.emoji) || "").trim().slice(0, 16);
      if (!chatId || !messageId || !emoji) return ack && ack({ error: "Invalid" });

      const chat = await getChat(chatId);
      if (!chat || !isMember(chat, me)) return ack && ack({ error: "Not allowed" });

      const [m] = await db.query(
        "SELECT id, text FROM messages WHERE id = ? AND chat_id = ? AND deleted = 0",
        [messageId, chatId]
      );
      if (m.length === 0) return ack && ack({ error: "Message not found" });
      let added = true;

      const [cur] = await db.query(
        "SELECT emoji FROM message_reactions WHERE message_id = ? AND user_id = ?",
        [messageId, me]
      );
      if (cur.length && cur[0].emoji === emoji) {
        added = false;
        await db.query(
          "DELETE FROM message_reactions WHERE message_id = ? AND user_id = ?",
          [messageId, me]
        );
      } else {
        await db.query(
          "INSERT INTO message_reactions (message_id, user_id, emoji) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE emoji = VALUES(emoji)",
          [messageId, me, emoji]
        );
      }

      const [rx] = await db.query(
        "SELECT user_id, emoji FROM message_reactions WHERE message_id = ?",
        [messageId]
      );
      const payload = {
        chat_id: chatId,
        message_id: messageId,
        reactions: rx,
        by: me,
        added: added,
        emoji: emoji,
        msg_text: String(m[0].text || "").indexOf("e2e1.") === 0 ? "Message" : String(m[0].text || "").slice(0, 40)
      };
      io.to("user:" + otherOf(chat, me)).emit("reaction_update", payload);
      io.to("user:" + me).emit("reaction_update", payload);
      if (ack) ack({ ok: true });
    } catch (e) {
      console.error(e);
      if (ack) ack({ error: "Server error" });
    }
  });

  // The receiver's phone got the message (2 ticks)
  socket.on("delivered", async function (data) {
    try {
      const chatId = Number(data && data.chatId);
      const messageId = Number(data && data.messageId);
      const chat = await getChat(chatId);
      if (!chat || !isMember(chat, me) || !messageId) return;

      await db.query(
        "UPDATE messages SET delivered = 1 WHERE id = ? AND chat_id = ? AND sender_id <> ?",
        [messageId, chatId, me]
      );

      io.to("user:" + otherOf(chat, me)).emit("message_delivered", {
        chat_id: chatId,
        id: messageId
      });
    } catch (e) {
      console.error(e);
    }
  });

  // Mark messages as seen.
  // The unread count always clears. Blue ticks are shown to the sender
  // only when BOTH people have read receipts turned on (like WhatsApp).
  socket.on("mark_seen", async function (data) {
    try {
      const chatId = Number(data && data.chatId);
      const chat = await getChat(chatId);
      if (!chat || !isMember(chat, me)) return;

      await db.query(
        "UPDATE messages SET seen = 1, delivered = 1 WHERE chat_id = ? AND sender_id <> ? AND seen = 0",
        [chatId, me]
      );

      const otherId = otherOf(chat, me);
      const mine = await getPriv(me);
      const theirs = await getPriv(otherId);
      if (mine.receipts && theirs.receipts) {
        io.to("user:" + otherId).emit("messages_seen", { chat_id: chatId });
      }
      io.to("user:" + me).emit("unread_cleared", { chat_id: chatId });
    } catch (e) {
      console.error(e);
    }
  });
});

/* ---------- Busy mode: settings API ---------- */
function apiAuth(req, res, next) {
  try {
    const h = String(req.headers.authorization || "");
    const token = h.startsWith("Bearer ") ? h.slice(7) : "";
    req.user = jwt.verify(token, process.env.JWT_SECRET);
    next();
  } catch (e) {
    res.status(401).json({ error: "Please login again" });
  }
}

async function loadBusyCfg(uid) {
  const [rows] = await db.query("SELECT busy_cfg FROM users WHERE id = ?", [uid]);
  return rows.length ? parseCfg(rows[0].busy_cfg) : null;
}

// Read my Busy mode settings and whether it is on right now
app.get("/api/busy", apiAuth, async function (req, res) {
  try {
    const cfg = await loadBusyCfg(Number(req.user.id));
    res.json(busyView(cfg, Date.now()));
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

// Save my Busy mode settings
app.post("/api/busy", apiAuth, async function (req, res) {
  try {
    const me = Number(req.user.id);
    const b = req.body || {};
    const enabled = !!b.enabled;
    const message = String(b.message || "").trim().slice(0, 500);
    const start = String(b.start || "09:00");
    const end = String(b.end || "18:00");
    const repeat = ["once", "daily", "days"].indexOf(b.repeat) >= 0 ? b.repeat : "daily";
    const gender = (b.gender === "girl" || b.gender === "boy") ? b.gender : "";
    let days = (Array.isArray(b.days) ? b.days : []).map(Number).filter(function (n) {
      return n >= 0 && n <= 6 && Math.floor(n) === n;
    });
    days = Array.from(new Set(days)).sort(function (a, c) { return a - c; });

    // The chosen day (only used for "Only once"), like 2026-11-12
    const dateRaw = String(b.date || "").trim();
    const dateVal = (repeat === "once" && /^\d{4}-\d{2}-\d{2}$/.test(dateRaw)) ? dateRaw : "";

    if (parseHM(start) < 0 || parseHM(end) < 0) {
      return res.status(400).json({ error: "Pick a valid start and end time" });
    }
    if (enabled) {
      if (!gender) return res.status(400).json({ error: "Select the gender first" });
     if (!message) return res.status(400).json({ error: "Type your auto-reply message" });
      if (start === end || parseHM(start) === parseHM(end)) {
        return res.status(400).json({ error: "Start and end time cannot be the same" });
      }
      if (repeat === "days" && days.length === 0) {
        return res.status(400).json({ error: "Pick at least one day" });
      }
      if (repeat === "once" && dateVal && dayOffsetIST(dateVal, Date.now()) === null) {
        return res.status(400).json({ error: "Pick a day from today up to 30 days ahead" });
      }
    }

    const prev = busyFull(await loadBusyCfg(me));
    const same = prev.enabled && enabled && prev.start === start && prev.end === end &&
      prev.repeat === repeat && JSON.stringify(prev.days) === JSON.stringify(days) &&
      String(prev.date || "") === dateVal;

    const c = {
      enabled: enabled,
      message: message,
      start: start,
      end: end,
      repeat: repeat,
      days: days,
      once_start: same ? prev.once_start : 0,
      date: dateVal,
      stopped: same ? prev.stopped : "",
      gender: gender
    };
    if (enabled && repeat === "once" && !c.once_start) {
      if (dateVal) {
        c.once_start = onceStartFromDate(dateVal, start);
        const sm = parseHM(start);
        const em = parseHM(end);
        const dur = (em > sm ? em - sm : em + 1440 - sm) * 60000;
        if (c.once_start + dur <= Date.now()) {
          return res.status(400).json({ error: "That time has already passed. Pick a later time or day" });
        }
      } else {
        c.once_start = nextOnceStart(c, Date.now());
      }
    }

    await db.query("UPDATE users SET busy_cfg = ?, busy_on = ? WHERE id = ?", [
      JSON.stringify(c), enabled ? 1 : 0, me
    ]);
    const w = busyActive(c, Date.now());
    busyState[me] = w ? w.key : null;
    tellBusy(me);
    res.json(busyView(c, Date.now()));
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

// "Turn off" on the home banner: stops Busy mode now
app.post("/api/busy/stop", apiAuth, async function (req, res) {
  try {
    const me = Number(req.user.id);
    const c = busyFull(await loadBusyCfg(me));
    if (c.enabled) {
      if (c.repeat === "once") {
        c.enabled = false;
      } else {
        const w = busyWindow(c, Date.now());
        if (w) c.stopped = w.key;
      }
      await db.query("UPDATE users SET busy_cfg = ?, busy_on = ? WHERE id = ?", [
        JSON.stringify(c), c.enabled ? 1 : 0, me
      ]);
    }
    const w2 = busyActive(c, Date.now());
    busyState[me] = w2 ? w2.key : null;
    tellBusy(me);
    res.json(busyView(c, Date.now()));
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});
/* ---------- Groups in common ---------- */
app.get("/api/common-groups/:chatId", apiAuth, async function (req, res) {
  try {
    const me = Number(req.user.id);
    const chat = await getChat(Number(req.params.chatId) || 0);
    if (!chat || !isMember(chat, me)) return res.status(403).json({ error: "Not allowed" });
    const other = Number(otherOf(chat, me));
    if (other === me) return res.json({ groups: [] });
    const [groups] = await db.query(
      "SELECT g.id, g.name, g.avatar_url FROM chat_groups g " +
      "JOIN group_members a ON a.group_id = g.id AND a.user_id = ? " +
      "JOIN group_members b ON b.group_id = g.id AND b.user_id = ? " +
      "WHERE NOT EXISTS (SELECT 1 FROM group_prefs p WHERE p.group_id = g.id AND p.user_id = ? AND p.locked = 1) " +
      "ORDER BY g.name",
      [me, other, me]
    );
       await Promise.all(groups.map(async function (g) {
      const [m] = await db.query(
        "SELECT u.username FROM group_members gm JOIN users u ON u.id = gm.user_id " +
        "WHERE gm.group_id = ? AND u.id <> ? ORDER BY u.username LIMIT 10",
        [g.id, me]
      );
      g.members = m.map(function (x) { return x.username; }).concat("You").join(", ");
    }));
    res.json({ groups: groups });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

/* ---------- Reports ---------- */
let reportReady = false;
async function reportTable() {
  if (reportReady) return;
  await db.query(
    "CREATE TABLE IF NOT EXISTS reports (id INT AUTO_INCREMENT PRIMARY KEY, reporter_id INT NOT NULL, " +
    "user_id INT NULL, group_id INT NULL, reason VARCHAR(20) NOT NULL, body TEXT NULL, " +
    "done TINYINT NOT NULL DEFAULT 0, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)"
  );
  reportReady = true;
}
async function isOwner(uid) {
  const [r] = await db.query("SELECT username FROM users WHERE id = ?", [uid]);
  return !!process.env.ADMIN_USERNAME && r.length > 0 && r[0].username === process.env.ADMIN_USERNAME;
}

app.post("/api/report", apiAuth, async function (req, res) {
  try {
    const me = Number(req.user.id);
    const b = req.body || {};
    const chatId = Number(b.chatId) || 0;
    const groupId = Number(b.groupId) || 0;
    const mid = Number(b.messageId) || 0;
    if (["Spam", "Abuse", "Scam", "Other"].indexOf(b.reason) < 0) return res.status(400).json({ error: "Pick a reason" });
    let uid = null, rows = null;

    if (chatId) {
      const chat = await getChat(chatId);
      if (!chat || !isMember(chat, me)) return res.status(403).json({ error: "Not allowed" });
      uid = Number(otherOf(chat, me));
      if (uid === me) return res.status(400).json({ error: "You cannot report yourself" });
      if (mid) {
        [rows] = await db.query(
          "SELECT text, IF(view_once = 1, NULL, COALESCE(image_url, media_url)) AS file FROM messages " +
          "WHERE id = ? AND chat_id = ? AND sender_id = ? AND deleted = 0",
          [mid, chatId, uid]
        );
      }
    } else {
      const [gm] = await db.query("SELECT visible_from FROM group_members WHERE group_id = ? AND user_id = ?", [groupId, me]);
      if (!gm.length) return res.status(403).json({ error: "Not allowed" });
      if (mid) {
        [rows] = await db.query(
          "SELECT sender_id, text, COALESCE(image_url, media_url) AS file FROM group_messages " +
          "WHERE id = ? AND group_id = ? AND sender_id <> ? AND id >= ? AND deleted = 0 AND is_system = 0",
          [mid, groupId, me, Number(gm[0].visible_from) || 0]
        );
        if (rows.length) uid = Number(rows[0].sender_id);
      }
    }
    if (mid && !(rows && rows.length)) return res.status(404).json({ error: "Message not found" });

    await reportTable();
    const [n] = await db.query(
      "SELECT COUNT(*) AS n FROM reports WHERE reporter_id = ? AND created_at > DATE_SUB(NOW(), INTERVAL 1 DAY)",
      [me]
    );
    if (Number(n[0].n) >= 10) return res.status(429).json({ error: "Too many reports today" });

    const body = mid ? [rows[0].text, rows[0].file].filter(Boolean).join("\n") : null;
    await db.query(
      "INSERT INTO reports (reporter_id, user_id, group_id, reason, body) VALUES (?, ?, ?, ?, ?)",
      [me, uid, groupId || null, b.reason, body]
    );
    res.json({ ok: true, userId: uid });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

app.get("/api/reports", apiAuth, async function (req, res) {
  try {
    if (!(await isOwner(Number(req.user.id)))) return res.status(403).json({ error: "Not allowed" });
    await reportTable();
    const [rows] = await db.query(
      "SELECT r.id, r.reason, r.body, r.created_at, a.username AS reporter, u.username AS reported, g.name AS group_name " +
      "FROM reports r LEFT JOIN users a ON a.id = r.reporter_id LEFT JOIN users u ON u.id = r.user_id " +
      "LEFT JOIN chat_groups g ON g.id = r.group_id WHERE r.done = 0 ORDER BY r.id DESC LIMIT 100"
    );
    res.json({ items: rows });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

app.post("/api/reports/:id/done", apiAuth, async function (req, res) {
  try {
    if (!(await isOwner(Number(req.user.id)))) return res.status(403).json({ error: "Not allowed" });
    await db.query("UPDATE reports SET done = 1 WHERE id = ?", [Number(req.params.id) || 0]);
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

/* ---------- Live location: shares of one chat ---------- */
app.get("/api/live/:chatId", apiAuth, async function (req, res) {
  try {
    const me = Number(req.user.id);
    const chatId = Number(req.params.chatId);
    const chat = chatId ? await getChat(chatId) : null;
    if (!chat || !isMember(chat, me)) return res.status(403).json({ error: "Not allowed" });
    const [rows] = await db.query(
      "SELECT s.message_id, s.ends_ms, s.stopped, s.last_ms FROM live_shares s " +
      "JOIN messages m ON m.id = s.message_id WHERE s.chat_id = ? AND m.deleted = 0 " +
      "ORDER BY s.message_id DESC LIMIT 300",
      [chatId]
    );
    res.json({ items: rows });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});
/* ---------- Reminders ("Remind me"): API ---------- */
const REMIND_MAX = 3;

function previewText(m) {
  const t = String(m.text || "").trim();
    if (t.indexOf("e2e1.") === 0) return "\uD83D\uDD12 Message";
  if (t) return t.length > 120 ? t.slice(0, 120) + "..." : t;
  if (m.image_url) return "Photo";
  if (m.media_type === "video") return "Video";
  if (m.media_type === "audio") return "Voice message";
  if (m.media_url) return "File";
  return "Message";
}

function reminderItems(rows) {
  return rows.map(function (r) {
    return {
      id: Number(r.id),
      message_id: Number(r.message_id),
      remind_ms: Number(r.remind_ms),
      from: r.from_name || "",
      preview: (!r.text && !r.image_url && !r.media_url && Number(r.deleted) !== 0) || Number(r.deleted) === 1
        ? "This message was deleted"
        : previewText(r)
    };
  });
}

// My pending reminders in one chat or group (?isGroup=1 for groups)
app.get("/api/reminders", apiAuth, async function (req, res) {
  try {
    const me = Number(req.user.id);
    const chatId = Number(req.query.chatId);
    const isGroup = req.query.isGroup === "1" || req.query.isGroup === "true";
    if (!chatId) return res.status(400).json({ error: "Invalid chat" });

    if (isGroup) {
      const [gm] = await db.query("SELECT 1 FROM group_members WHERE group_id = ? AND user_id = ?", [chatId, me]);
      if (!gm.length) return res.status(403).json({ error: "Not allowed" });
      const [grows] = await db.query(
        "SELECT r.id, r.message_id, r.remind_ms, m.text, m.image_url, m.media_url, m.media_type, m.deleted, IF(m.sender_id = ?, 'You', u.username) AS from_name " +
        "FROM reminders r LEFT JOIN group_messages m ON m.id = r.message_id LEFT JOIN users u ON u.id = m.sender_id " +
        "WHERE r.user_id = ? AND r.chat_id = ? AND r.is_group = 1 AND r.status = 'pending' " +
        "ORDER BY r.remind_ms ASC, r.id ASC",
        [me, me, chatId]
      );
      return res.json({ items: reminderItems(grows), max: REMIND_MAX });
    }

    const chat = await getChat(chatId);
    if (!chat || !isMember(chat, me)) return res.status(403).json({ error: "Not allowed" });

    const [rows] = await db.query(
      "SELECT r.id, r.message_id, r.remind_ms, m.text, m.image_url, m.media_url, m.media_type, m.deleted, IF(m.sender_id = ?, 'You', u.username) AS from_name " +
      "FROM reminders r LEFT JOIN messages m ON m.id = r.message_id LEFT JOIN users u ON u.id = m.sender_id " +
      "WHERE r.user_id = ? AND r.chat_id = ? AND r.is_group = 0 AND r.status = 'pending' " +
      "ORDER BY r.remind_ms ASC, r.id ASC",
      [me, me, chatId]
    );
    res.json({ items: reminderItems(rows), max: REMIND_MAX });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

// Set a reminder on one message (chat or group)
app.post("/api/reminders", apiAuth, async function (req, res) {
  try {
    const me = Number(req.user.id);
    const chatId = Number(req.body && req.body.chatId);
    const messageId = Number(req.body && req.body.messageId);
    const isGroup = !!(req.body && (req.body.isGroup === true || req.body.isGroup === 1 || req.body.isGroup === "1"));
    const at = new Date(req.body && req.body.remindAt).getTime();
    if (!chatId || !messageId || isNaN(at)) return res.status(400).json({ error: "Invalid request" });

    if (isGroup) {
      const [gm] = await db.query("SELECT 1 FROM group_members WHERE group_id = ? AND user_id = ?", [chatId, me]);
      if (!gm.length) return res.status(403).json({ error: "Not allowed" });
    } else {
      const chat = await getChat(chatId);
      if (!chat || !isMember(chat, me)) return res.status(403).json({ error: "Not allowed" });
    }

    // My alerts must be on
    const [subs] = await db.query("SELECT (SELECT COUNT(*) FROM push_subs WHERE user_id = ?) + (SELECT COUNT(*) FROM fcm_tokens WHERE user_id = ?) AS n", [me, me]);
    if (!Number(subs[0].n)) {
      return res.status(400).json({ error: "Turn on alerts first", code: "alerts_off" });
    }

    const now = Date.now();
    if (at < now + 30000) return res.status(400).json({ error: "Pick a time in the future" });
    if (at > now + 366 * 86400000) return res.status(400).json({ error: "Pick a time within one year" });

    const [m] = isGroup
      ? await db.query("SELECT id, deleted FROM group_messages WHERE id = ? AND group_id = ?", [messageId, chatId])
      : await db.query("SELECT id, deleted FROM messages WHERE id = ? AND chat_id = ?", [messageId, chatId]);
    if (!m.length) return res.status(404).json({ error: "Message not found" });
    if (Number(m[0].deleted) === 1) return res.status(400).json({ error: "This message was deleted" });

    const [cnt] = await db.query(
      "SELECT COUNT(*) AS n FROM reminders WHERE user_id = ? AND chat_id = ? AND is_group = ? AND status = 'pending'",
      [me, chatId, isGroup ? 1 : 0]
    );
    if (Number(cnt[0].n) >= REMIND_MAX) {
      return res.status(400).json({ error: "You can set only " + REMIND_MAX + " reminders in this chat", code: "limit" });
    }

    const [ins] = await db.query(
      "INSERT INTO reminders (user_id, chat_id, message_id, remind_ms, status, is_group) VALUES (?, ?, ?, ?, 'pending', ?)",
      [me, chatId, messageId, at, isGroup ? 1 : 0]
    );
    res.json({ ok: true, id: ins.insertId });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

// Cancel one of my reminders
app.delete("/api/reminders/:id", apiAuth, async function (req, res) {
  try {
    const id = Number(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid request" });
    await db.query(
      "DELETE FROM reminders WHERE id = ? AND user_id = ? AND status = 'pending'",
      [id, Number(req.user.id)]
    );
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

/* ---------- Scheduled messages: send the ones that are due ---------- */
// Next time a repeating message is sent (days: 0 = Sun ... 6 = Sat, India time)
function nextRepeatAt(prevIso, type, daysStr) {
  const IST = 330 * 60000;
  const days = String(daysStr || "").split(",").filter(Boolean).map(Number);
  let t = new Date(prevIso).getTime();
  if (isNaN(t)) return null;
  for (let i = 0; i < 400; i++) {
    t += 86400000;
    if (t <= Date.now()) continue;
    if (type === "daily") return t;
    if (days.indexOf(new Date(t + IST).getUTCDay()) >= 0) return t;
  }
  return null;
}
/* ---------- Cloudinary file cleanup ---------- */
function cloudParse(url) {
  const m = /^https:\/\/res\.cloudinary\.com\/t2npjdqf\/(image|video|raw)\/upload\/(.+)$/.exec(String(url || ""));
  if (!m) return null;
  const parts = m[2].split("/");
  let vi = -1;
  for (let i = 0; i < parts.length; i++) { if (/^v\d+$/.test(parts[i])) { vi = i; break; } }
  if (vi < 0) return null;
  let id = decodeURIComponent(parts.slice(vi + 1).join("/"));
  if (m[1] !== "raw") id = id.replace(/\.[^./]+$/, "");
  return { type: m[1], id: id };
}

// true = file is gone (or not ours). false = failed, try again later
async function cloudDelete(url) {
  const p = cloudParse(url);
  if (!p) return true;
  const key = process.env.CLOUDINARY_API_KEY;
  const secret = process.env.CLOUDINARY_API_SECRET;
  if (!key || !secret) { console.error("Cloudinary keys are missing"); return false; }
  try {
    const ts = Math.floor(Date.now() / 1000);
    const sig = nodeCrypto.createHash("sha1").update("public_id=" + p.id + "&timestamp=" + ts + secret).digest("hex");
    const res = await fetch("https://api.cloudinary.com/v1_1/t2npjdqf/" + p.type + "/destroy", {
      method: "POST",
      body: new URLSearchParams({ public_id: p.id, timestamp: String(ts), api_key: key, signature: sig })
    });
    const d = await res.json().catch(function () { return {}; });
    return d.result === "ok" || d.result === "not found";
  } catch (e) {
    console.error("Cloudinary delete failed", e);
    return false;
  }
}

// Is this file still needed by something else? (on any error: yes, keep it)
async function fileInUse(url, selfId, cut, selfGid) {
  try {
    let sql = "SELECT 1 FROM messages WHERE (image_url = ? OR media_url = ?) AND deleted = 0 AND file_removed = 0 AND id <> ?";
    const p = [url, url, Number(selfId) || 0];
    if (cut) {
      sql += " AND NOT ((files_saved_at IS NOT NULL AND files_saved_at <= ?) OR (file_sent_at IS NOT NULL AND file_sent_at <= ?))";
      p.push(cut.saved, cut.old);
    }
    const [a] = await db.query(sql + " LIMIT 1", p);
    if (a.length) return true;
    const like = "%" + url + "%";
    const checks = [
           ["SELECT 1 FROM group_messages WHERE (image_url = ? OR media_url = ?) AND deleted = 0 AND file_removed = 0 AND id <> ? " +
        (cut ? "AND NOT ((files_saved_at IS NOT NULL AND files_saved_at <= ?) OR (file_sent_at IS NOT NULL AND file_sent_at <= ?)) " : "") + "LIMIT 1",
        cut ? [url, url, Number(selfGid) || 0, cut.saved, cut.old] : [url, url, Number(selfGid) || 0]],
           ["SELECT 1 FROM scheduled_messages WHERE media_url = ? AND status = 'pending' LIMIT 1", [url]],
    ["SELECT 1 FROM broadcast_scheduled WHERE media_url = ? LIMIT 1", [url]], // BROADCAST
    ["SELECT 1 FROM group_scheduled WHERE media_url = ? LIMIT 1", [url]],
     ["SELECT 1 FROM status_posts WHERE media_url = ? LIMIT 1", [url]],
            ["SELECT 1 FROM status_posts WHERE audio_url = ? LIMIT 1", [url]],
      ["SELECT 1 FROM status_scheduled WHERE media_url = ? LIMIT 1", [url]],
      ["SELECT 1 FROM users WHERE avatar_url = ? LIMIT 1", [url]],
      ["SELECT 1 FROM chat_groups WHERE avatar_url = ? LIMIT 1", [url]],
      ["SELECT 1 FROM users WHERE appearance LIKE ? LIMIT 1", [like]],
      ["SELECT 1 FROM chat_prefs WHERE appearance LIKE ? LIMIT 1", [like]]
    ];
    for (let i = 0; i < checks.length; i++) {
      const [r] = await db.query(checks[i][0], checks[i][1]);
      if (r.length) return true;
    }
    return false;
  } catch (e) {
    console.error(e);
    return true;
  }
}

// File is gone from Cloudinary: mark the messages and tell the phones
async function markRemoved(url) {
  await markGroupRemoved(url).catch(function (e) { console.error(e); });
  const [rs] = await db.query("SELECT id, chat_id FROM messages WHERE (image_url = ? OR media_url = ?) AND file_removed = 0", [url, url]);
  if (!rs.length) return;
  const ids = rs.map(function (r) { return Number(r.id); });
  await db.query("UPDATE messages SET file_removed = 1 WHERE id IN (?)", [ids]);
  await db.query("DELETE FROM file_saves WHERE message_id IN (?)", [ids]);
  const by = {};
  rs.forEach(function (r) { (by[r.chat_id] = by[r.chat_id] || []).push(Number(r.id)); });
  const keys = Object.keys(by);
  for (let i = 0; i < keys.length; i++) {
    const chat = await getChat(Number(keys[i]));
    if (!chat) continue;
    const pl = { chat_id: Number(keys[i]), ids: by[keys[i]] };
    io.to("user:" + chat.user1_id).emit("files_removed", pl);
    io.to("user:" + chat.user2_id).emit("files_removed", pl);
  }
}

// Delete now (delete for everyone, deleted scheduled message), unless still used
async function dropFiles(urls) {
  for (let i = 0; i < urls.length; i++) {
    if (!urls[i]) continue;
    if (await fileInUse(urls[i], 0, null)) continue;
    if (await cloudDelete(urls[i])) await markRemoved(urls[i]);
  }
}
app.set("dropFiles", dropFiles);
broadcastRoutes.init(app, io, { registerFileNeeds: registerFileNeeds, afterNew: afterNew }); // BROADCAST
const groupSched = require("./routes/group-schedule");
app.use("/api/group-schedule", groupSched);
groupSched.init(app, io, {
  next: nextRepeatAt,
  sent: async function (msg, ids) {
    notifyNewGroup(msg, ids);
    await registerGroupFileNeeds(msg.id, ids, !!(msg.image_url || msg.media_url));
    for (const uid of ids) {
      if (uid === msg.sender_id || !online[uid]) continue;
      await db.query("INSERT IGNORE INTO group_receipts (group_id, message_id, user_id, delivered_at) VALUES (?, ?, ?, ?)", [msg.group_id, msg.id, uid, new Date()]);
    }
  }
});

// A message with a file was sent: remember which devices must save it
async function registerFileNeeds(messageId, senderId, otherId, hasFile) {
  if (!hasFile) return;
  try {
    await db.query("UPDATE messages SET file_sent_at = ? WHERE id = ?", [Date.now(), messageId]);
    await db.query(
      "INSERT IGNORE INTO file_saves (message_id, user_id, device_id, saved) " +
      "SELECT ?, user_id, device_id, 0 FROM user_devices WHERE user_id IN (?, ?)",
      [messageId, Number(senderId), Number(otherId)]
    );
  } catch (e) {
    console.error("File register failed", e);
  }
}

// GROUPS: a group message with a file was sent: remember which devices must save it
async function registerGroupFileNeeds(messageId, memberIdList, hasFile) {
  if (!hasFile) return;
  try {
    await db.query("UPDATE group_messages SET file_sent_at = ? WHERE id = ?", [Date.now(), messageId]);
    await db.query(
      "INSERT IGNORE INTO group_file_saves (message_id, user_id, device_id, saved) " +
      "SELECT ?, user_id, device_id, 0 FROM user_devices WHERE user_id IN (?)",
      [messageId, memberIdList.map(Number)]
    );
  } catch (e) {
    console.error("Group file register failed", e);
  }
}

// GROUPS: all current members saved it? (members who left are not counted)
async function checkAllSavedGroup(mid, gid) {
  const [x] = await db.query(
    "SELECT COUNT(*) AS n, SUM(fs.saved = 0) AS open_n, COUNT(DISTINCT fs.user_id) AS u " +
    "FROM group_file_saves fs JOIN group_members gm ON gm.group_id = ? AND gm.user_id = fs.user_id " +
    "WHERE fs.message_id = ?",
    [gid, mid]
  );
  const [nd] = await db.query("SELECT COUNT(*) AS n FROM group_members WHERE group_id = ? AND visible_from <= ?", [gid, mid]);
  if (Number(x[0].n) > 0 && Number(x[0].open_n) === 0 && Number(x[0].u) >= Number(nd[0].n)) {
    await db.query("UPDATE group_messages SET files_saved_at = ? WHERE id = ? AND files_saved_at IS NULL", [Date.now(), mid]);
  }
}

// GROUPS: this device saved a file. Returns false when the row is not there yet.
async function markGroupSaved(uid, deviceId, gid, mid) {
  const [mm] = await db.query("SELECT 1 FROM group_members WHERE group_id = ? AND user_id = ?", [gid, uid]);
  if (!mm.length) return true;
  const [r] = await db.query(
    "UPDATE group_file_saves fs JOIN group_messages m ON m.id = fs.message_id SET fs.saved = 1 " +
    "WHERE fs.message_id = ? AND fs.user_id = ? AND fs.device_id = ? AND m.group_id = ?",
    [mid, uid, deviceId, gid]
  );
  if (!r.affectedRows) return false;
  await checkAllSavedGroup(mid, gid);
  return true;
}

// GROUPS: file is gone from Cloudinary: mark the messages and tell the members
async function markGroupRemoved(url) {
  const [rs] = await db.query("SELECT id, group_id FROM group_messages WHERE (image_url = ? OR media_url = ?) AND file_removed = 0", [url, url]);
  if (!rs.length) return;
  const ids = rs.map(function (r) { return Number(r.id); });
  await db.query("UPDATE group_messages SET file_removed = 1 WHERE id IN (?)", [ids]);
  await db.query("DELETE FROM group_file_saves WHERE message_id IN (?)", [ids]);
  const by = {};
  rs.forEach(function (r) { (by[r.group_id] = by[r.group_id] || []).push(Number(r.id)); });
  const keys = Object.keys(by);
  for (let i = 0; i < keys.length; i++) {
    const [mem] = await db.query("SELECT user_id FROM group_members WHERE group_id = ?", [Number(keys[i])]);
    const pl = { group_id: Number(keys[i]), ids: by[keys[i]] };
    mem.forEach(function (m) { io.to("user:" + m.user_id).emit("group_files_removed", pl); });
  }
}

// GROUPS: every hour, 48 hours after all saved, or 30 days after sending
let groupCleanBusy = false;
async function cleanupGroupFiles() {
  if (groupCleanBusy) return;
  groupCleanBusy = true;
  try {
    // check again (a member may have left since the last save)
    const [pend] = await db.query(
      "SELECT id, group_id FROM group_messages WHERE file_removed = 0 AND deleted = 0 AND file_sent_at IS NOT NULL " +
      "AND files_saved_at IS NULL AND (image_url IS NOT NULL OR media_url IS NOT NULL) ORDER BY id LIMIT 200"
    );
    for (let p = 0; p < pend.length; p++) {
      await checkAllSavedGroup(Number(pend[p].id), Number(pend[p].group_id));
    }
    const now = Date.now();
    const cut = { saved: now - 48 * 3600000, old: now - 30 * 86400000 };
    const [rows] = await db.query(
      "SELECT id, image_url, media_url FROM group_messages WHERE file_removed = 0 AND deleted = 0 AND file_sent_at IS NOT NULL " +
      "AND (image_url IS NOT NULL OR media_url IS NOT NULL) " +
      "AND ((files_saved_at IS NOT NULL AND files_saved_at <= ?) OR file_sent_at <= ?) ORDER BY id LIMIT 100",
      [cut.saved, cut.old]
    );
    for (let i = 0; i < rows.length; i++) {
      const urls = [rows[i].image_url, rows[i].media_url].filter(Boolean);
      for (let k = 0; k < urls.length; k++) {
        if (await fileInUse(urls[k], 0, cut, rows[i].id)) continue;
        if (await cloudDelete(urls[k])) await markRemoved(urls[k]);
      }
    }
  } catch (e) {
    console.error("Group file cleanup failed", e);
  }
  groupCleanBusy = false;
}

async function checkAllSaved(mid, chat) {
  const [x] = await db.query(
    "SELECT COUNT(*) AS n, SUM(saved = 0) AS open_n, COUNT(DISTINCT user_id) AS u FROM file_saves WHERE message_id = ?",
    [mid]
  );
  const need = Number(chat.user1_id) === Number(chat.user2_id) ? 1 : 2;
  if (Number(x[0].n) > 0 && Number(x[0].open_n) === 0 && Number(x[0].u) >= need) {
    await db.query("UPDATE messages SET files_saved_at = ? WHERE id = ? AND files_saved_at IS NULL", [Date.now(), mid]);
  }
}

// Every hour: 48 hours after all saved, or 30 days after sending
let fileCleanBusy = false;
async function cleanupFiles() {
  if (fileCleanBusy) return;
  fileCleanBusy = true;
  try {
    const now = Date.now();
    const cut = { saved: now - 48 * 3600000, old: now - 30 * 86400000 };
    const [rows] = await db.query(
      "SELECT id, image_url, media_url FROM messages WHERE file_removed = 0 AND deleted = 0 AND file_sent_at IS NOT NULL " +
      "AND (image_url IS NOT NULL OR media_url IS NOT NULL) " +
      "AND ((files_saved_at IS NOT NULL AND files_saved_at <= ?) OR file_sent_at <= ?) ORDER BY id LIMIT 100",
      [cut.saved, cut.old]
    );
    for (let i = 0; i < rows.length; i++) {
      const urls = [rows[i].image_url, rows[i].media_url].filter(Boolean);
      for (let k = 0; k < urls.length; k++) {
        if (await fileInUse(urls[k], rows[i].id, cut)) continue;
        if (await cloudDelete(urls[k])) await markRemoved(urls[k]);
      }
    }
  } catch (e) {
    console.error("File cleanup failed", e);
  }
  fileCleanBusy = false;
}
let schedBusy = false;

async function deliverDueScheduled() {
  if (schedBusy) return;
  schedBusy = true;
  try {
    const [due] = await db.query(
      "SELECT id, chat_id, sender_id, text, media_url, media_type, media_name, repeat_type, repeat_days, " +
      "DATE_FORMAT(send_at, '%Y-%m-%dT%H:%i:%sZ') AS send_at_iso " +
      "FROM scheduled_messages " +
      "WHERE status = 'pending' AND send_at <= UTC_TIMESTAMP() " +
      "ORDER BY send_at ASC, id ASC LIMIT 50"
    );

    for (let i = 0; i < due.length; i++) {
      const s = due[i];
      try {
        // Claim it first, so it can never be sent twice or after a cancel
        const nextAt = (s.repeat_type === "daily" || s.repeat_type === "days")
          ? nextRepeatAt(s.send_at_iso, s.repeat_type, s.repeat_days) : null;
        let claim;
        if (nextAt) {
          // repeating: keep it pending and move it to the next day
          [claim] = await db.query(
            "UPDATE scheduled_messages SET send_at = ? WHERE id = ? AND status = 'pending' AND send_at <= UTC_TIMESTAMP()",
            [new Date(nextAt).toISOString().slice(0, 19).replace("T", " "), s.id]
          );
        } else {
          [claim] = await db.query(
            "UPDATE scheduled_messages SET status = 'sent' WHERE id = ? AND status = 'pending'",
            [s.id]
          );
        }
        if (!claim.affectedRows) continue;

        const chat = await getChat(Number(s.chat_id));
        if (!chat || !isMember(chat, Number(s.sender_id))) continue;

        // A blocked contact gets nothing
        const sblock = await blockedBetween(Number(s.sender_id), otherOf(chat, Number(s.sender_id)));
        if (sblock.length) continue;

        // Photos use image_url. Video and audio use media_url + media_type.
        const isImage = s.media_type === "image";
        const imageUrl = isImage ? s.media_url : null;
        const mediaUrl = !isImage && s.media_url ? s.media_url : null;
        const mediaType = !isImage && s.media_url ? s.media_type : null;
        const mediaName = s.media_url ? (s.media_name || null) : null;
        const text = String(s.text || "");

        const [result] = await db.query(
          "INSERT INTO messages (chat_id, sender_id, text, image_url, media_url, media_type, media_name) VALUES (?, ?, ?, ?, ?, ?, ?)",
          [s.chat_id, s.sender_id, text, imageUrl, mediaUrl, mediaType, mediaName]
        );

        const msg = {
          id: result.insertId,
          chat_id: Number(s.chat_id),
          sender_id: Number(s.sender_id),
          text: text,
          image_url: imageUrl,
          media_url: mediaUrl,
          media_type: mediaType,
          media_name: mediaName,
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

               await registerFileNeeds(result.insertId, Number(s.sender_id), otherOf(chat, Number(s.sender_id)), !!(imageUrl || mediaUrl));
        const otherId = otherOf(chat, Number(s.sender_id));
        io.to("user:" + otherId).emit("new_message", msg);
        io.to("user:" + s.sender_id).emit("new_message", msg);
        io.to("user:" + s.sender_id).emit("scheduled_sent", {
          chat_id: Number(s.chat_id),
          id: Number(s.id)
        });

        afterNew(msg, chat);
      } catch (e) {
        console.error("Scheduled send failed", s.id, e);
      }
    }
  } catch (e) {
    console.error("Scheduled check failed", e);
  }
  schedBusy = false;
}
/* ---------- Reminders: send the ones that are due ---------- */
let remBusy = false;

async function deliverDueReminders() {
  if (remBusy) return;
  remBusy = true;
  try {
    const [due] = await db.query(
      "SELECT id, user_id, chat_id, message_id, is_group FROM reminders " +
      "WHERE status = 'pending' AND remind_ms <= ? " +
      "ORDER BY remind_ms ASC, id ASC LIMIT 50",
      [Date.now()]
    );

    for (let i = 0; i < due.length; i++) {
      const r = due[i];
      try {
        // Claim it first, so it can never fire twice or after a cancel
        const [claim] = await db.query(
          "UPDATE reminders SET status = 'sent' WHERE id = ? AND status = 'pending'",
          [r.id]
        );
        if (!claim.affectedRows) continue;

        const uid = Number(r.user_id);
        const cid = Number(r.chat_id);

        // Group reminder
        if (Number(r.is_group) === 1) {
          const [gm] = await db.query("SELECT 1 FROM group_members WHERE group_id = ? AND user_id = ?", [cid, uid]);
          if (!gm.length) continue;

          // GROUPS EDIT 5: is this group hidden and locked for him?
          let gLocked = false;
          try {
            const [gp] = await db.query(
              "SELECT locked FROM group_prefs WHERE group_id = ? AND user_id = ?",
              [cid, uid]
            );
            gLocked = gp.length > 0 && Number(gp[0].locked) === 1;
          } catch (e3) {
            gLocked = false;
          }

          let gpayload;
          if (gLocked) {
            // Hidden or locked group: private notification, no text, tap does not open the group
            gpayload = {
              kind: "reminder",
              title: "Reminder",
              body: "",
              tag: "rem-" + r.id,
              chatId: 0,
              groupId: 0
            };
          } else {
            const [gg] = await db.query("SELECT name FROM chat_groups WHERE id = ?", [cid]);
            const [gmsg] = await db.query(
              "SELECT text, image_url, media_url, media_type, deleted FROM group_messages WHERE id = ?",
              [r.message_id]
            );
            const [ghid] = await db.query(
              "SELECT 1 AS x FROM group_message_hidden WHERE message_id = ? AND user_id = ?",
              [r.message_id, uid]
            );
            let gbody;
            if (!gmsg.length || Number(gmsg[0].deleted) === 1 || ghid.length) gbody = "This message was deleted";
            else gbody = previewText(gmsg[0]);
            const gname = gg.length ? String(gg[0].name) : "";
            gpayload = {
              kind: "reminder",
              title: gname ? "Reminder: " + gname : "Reminder",
              body: gbody,
              tag: "rem-" + r.id,
              chatId: 0,
              groupId: cid
            };
          }
          if (pushRoutes.notifyReminder) await pushRoutes.notifyReminder(uid, gpayload);
          io.to("user:" + uid).emit("reminder_sent", { chat_id: cid, id: Number(r.id), is_group: true });
          continue;
        }

        const chat = await getChat(cid);
        if (!chat || !isMember(chat, uid)) continue;

        const [pr] = await db.query(
          "SELECT locked, nickname FROM chat_prefs WHERE chat_id = ? AND user_id = ?",
          [cid, uid]
        );
        const p = pr.length ? pr[0] : {};
        const locked = Number(p.locked) === 1;

        let payload;
        if (locked) {
          // Hidden or locked chat: private notification, no text, tap does not open the chat
          payload = {
            kind: "reminder",
            title: "Reminder",
            body: "",
            tag: "rem-" + r.id,
            chatId: 0
          };
        } else {
          const [mm] = await db.query(
            "SELECT text, image_url, media_url, media_type, deleted FROM messages WHERE id = ?",
            [r.message_id]
          );
          const [hid] = await db.query(
            "SELECT 1 AS x FROM message_hidden WHERE message_id = ? AND user_id = ?",
            [r.message_id, uid]
          );
          let body;
          if (!mm.length || Number(mm[0].deleted) === 1 || hid.length) body = "This message was deleted";
          else body = previewText(mm[0]);

          let name = String(p.nickname || "").trim();
          if (!name) {
            const [su] = await db.query("SELECT username FROM users WHERE id = ?", [otherOf(chat, uid)]);
            name = su.length ? String(su[0].username) : "";
          }
          payload = {
            kind: "reminder",
            title: name ? "Reminder: " + name : "Reminder",
            body: body,
            tag: "rem-" + r.id,
            chatId: cid
          };
        }

        if (pushRoutes.notifyReminder) await pushRoutes.notifyReminder(uid, payload);
        io.to("user:" + uid).emit("reminder_sent", { chat_id: cid, id: Number(r.id) });
      } catch (e) {
        console.error("Reminder failed", r.id, e);
      }
    }
  } catch (e) {
    console.error("Reminder check failed", e);
  }
  remBusy = false;
}

/* ---------- Group polls: remind people who have not voted ---------- */
let pollRemBusy = false;

async function deliverDuePollReminders() {
  if (pollRemBusy) return;
  pollRemBusy = true;
  try {
    const now = Date.now();
    const [due] = await db.query(
      "SELECT p.id, p.message_id, p.target_id, p.question, gm.sender_id FROM polls p " +
      "JOIN group_messages gm ON gm.id = p.message_id " +
      "WHERE p.scope = 'group' AND p.reminded = 0 AND p.remind_ms IS NOT NULL AND p.remind_ms <= ? " +
      "AND (p.closes_ms IS NULL OR p.closes_ms > ?) AND gm.deleted = 0 LIMIT 20",
      [now, now]
    );
    for (let i = 0; i < due.length; i++) {
      const p = due[i];
      try {
        const [claim] = await db.query("UPDATE polls SET reminded = 1 WHERE id = ? AND reminded = 0", [p.id]);
        if (!claim.affectedRows) continue;
        const gid = Number(p.target_id);
        const [gg] = await db.query("SELECT name FROM chat_groups WHERE id = ?", [gid]);
        const gname = gg.length ? String(gg[0].name) : "";
        const [who] = await db.query(
          "SELECT m.user_id FROM group_members m WHERE m.group_id = ? AND m.visible_from <= ? AND m.user_id <> ? " +
          "AND NOT EXISTS (SELECT 1 FROM poll_votes v WHERE v.poll_id = ? AND v.user_id = m.user_id)",
          [gid, Number(p.message_id), Number(p.sender_id), p.id]
        );
        for (let k = 0; k < who.length; k++) {
          const uid = Number(who[k].user_id);
          let locked = false;
          try {
            const [lp] = await db.query("SELECT locked FROM group_prefs WHERE group_id = ? AND user_id = ?", [gid, uid]);
            locked = lp.length > 0 && Number(lp[0].locked) === 1;
          } catch (e3) {
            locked = false;
          }
          const payload = locked
            ? { kind: "reminder", title: "Reminder", body: "", tag: "pollrem-" + p.id, chatId: 0, groupId: 0 }
            : {
                kind: "reminder",
                title: gname ? "Vote reminder: " + gname : "Vote reminder",
                body: "\uD83D\uDCCA " + String(p.question || "").slice(0, 120),
                tag: "pollrem-" + p.id,
                chatId: 0,
                groupId: gid
              };
          if (pushRoutes.notifyReminder) await pushRoutes.notifyReminder(uid, payload);
        }
      } catch (e2) {
        console.error("Poll reminder failed", p.id, e2);
      }
    }
  } catch (e) {
    console.error("Poll reminder check failed", e);
  }
  pollRemBusy = false;
}
/* ---------- Disappearing messages: hide old messages for the person who turned it on ---------- */
let disapBusy = false;
async function runDisappear() {
  if (disapBusy) return;
  disapBusy = true;
  try {
    const [rows] = await db.query(
      "SELECT m.id, m.chat_id, p.user_id FROM chat_prefs p " +
      "JOIN messages m ON m.chat_id = p.chat_id " +
      "WHERE p.disap_secs > 0 AND m.id > p.disap_from " +
      "AND m.created_at < DATE_SUB(NOW(), INTERVAL p.disap_secs SECOND) " +
      "AND NOT EXISTS (SELECT 1 FROM message_hidden h WHERE h.message_id = m.id AND h.user_id = p.user_id) " +
      "LIMIT 500"
    );
    if (rows.length) {
      await db.query(
        "INSERT IGNORE INTO message_hidden (message_id, user_id) VALUES ?",
        [rows.map(function (r) { return [Number(r.id), Number(r.user_id)]; })]
      );
      const by = {};
      rows.forEach(function (r) {
        const k = r.user_id + ":" + r.chat_id;
        if (!by[k]) by[k] = { u: Number(r.user_id), c: Number(r.chat_id), ids: [] };
        by[k].ids.push(Number(r.id));
      });
      Object.keys(by).forEach(function (k) {
        io.to("user:" + by[k].u).emit("messages_deleted", { chat_id: by[k].c, ids: by[k].ids, for_all: false });
      });
    }

    const [grows] = await db.query(
      "SELECT gm.id, gm.group_id, p.user_id FROM group_prefs p " +
      "JOIN group_messages gm ON gm.group_id = p.group_id " +
      "WHERE p.disap_secs > 0 AND gm.id > p.disap_from " +
      "AND gm.created_at < DATE_SUB(NOW(), INTERVAL p.disap_secs SECOND) " +
      "AND NOT EXISTS (SELECT 1 FROM group_message_hidden h WHERE h.message_id = gm.id AND h.user_id = p.user_id) " +
      "LIMIT 500"
    );
    if (grows.length) {
      await db.query(
        "INSERT IGNORE INTO group_message_hidden (message_id, user_id) VALUES ?",
        [grows.map(function (r) { return [Number(r.id), Number(r.user_id)]; })]
      );
      const gby = {};
      grows.forEach(function (r) {
        const k = r.user_id + ":" + r.group_id;
        if (!gby[k]) gby[k] = { u: Number(r.user_id), g: Number(r.group_id), ids: [] };
        gby[k].ids.push(Number(r.id));
      });
      Object.keys(gby).forEach(function (k) {
        io.to("user:" + gby[k].u).emit("group_messages_deleted", { group_id: gby[k].g, ids: gby[k].ids, for_all: false });
      });
    }
  } catch (e) {
    console.error("Disappear failed", e);
  }
  disapBusy = false;
}
/* ---------- Busy mode: tell phones when a busy period starts or ends ---------- */
let busyTimerBusy = false;

async function checkBusy() {
  if (busyTimerBusy) return;
  busyTimerBusy = true;
  try {
    const now = Date.now();
    const [rows] = await db.query("SELECT id, busy_cfg FROM users WHERE busy_on = 1");
    const seen = {};
    for (let i = 0; i < rows.length; i++) {
      const uid = Number(rows[i].id);
      seen[uid] = true;
      const c = busyFull(parseCfg(rows[i].busy_cfg));

      // "Only once": after the busy period is over, switch it off for good
      if (c.repeat === "once" && c.enabled && Number(c.once_start)) {
        const sm = parseHM(c.start);
        const em = parseHM(c.end);
        if (sm >= 0 && em >= 0 && sm !== em) {
          const dur = (em > sm ? em - sm : em + 1440 - sm) * 60000;
          if (now >= Number(c.once_start) + dur) {
            c.enabled = false;
            await db.query("UPDATE users SET busy_cfg = ?, busy_on = 0 WHERE id = ?", [JSON.stringify(c), uid]);
            busyState[uid] = null;
            tellBusy(uid);
            continue;
          }
        }
      }

      const w = busyActive(c, now);
      const key = w ? w.key : null;
      if ((busyState[uid] || null) !== key) {
        busyState[uid] = key;
        tellBusy(uid);
      }
    }
    Object.keys(busyState).forEach(function (k) {
      if (!seen[k]) delete busyState[k];
    });
  } catch (e) {
    console.error("Busy check failed", e);
  }
  busyTimerBusy = false;
}
// GROUPS
async function ensureGroupTables() {
  try {
    await db.query(
      "CREATE TABLE IF NOT EXISTS chat_groups (" +
      "id INT AUTO_INCREMENT PRIMARY KEY, " +
      "name VARCHAR(100) NOT NULL, " +
      "created_by INT NOT NULL, " +
      "created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)"
    );
    await db.query(
      "CREATE TABLE IF NOT EXISTS group_members (" +
      "group_id INT NOT NULL, " +
      "user_id INT NOT NULL, " +
      "joined_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, " +
      "PRIMARY KEY (group_id, user_id))"
    );
    await db.query(
      "CREATE TABLE IF NOT EXISTS group_messages (" +
      "id INT AUTO_INCREMENT PRIMARY KEY, " +
      "group_id INT NOT NULL, " +
      "sender_id INT NOT NULL, " +
      "text TEXT NOT NULL, " +
      "created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, " +
      "INDEX (group_id))"
    );
    await db.query(
      "CREATE TABLE IF NOT EXISTS group_receipts (" +
      "group_id INT NOT NULL, " +
      "message_id INT NOT NULL, " +
      "user_id INT NOT NULL, " +
      "delivered_at DATETIME NULL, " +
      "read_at DATETIME NULL, " +
      "PRIMARY KEY (message_id, user_id), " +
      "INDEX (group_id, user_id))"
    );
    const [gcols] = await db.query(
      "SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'chat_groups' AND COLUMN_NAME = 'avatar_url'"
    );
    if (gcols.length === 0) {
      await db.query("ALTER TABLE chat_groups ADD COLUMN avatar_url VARCHAR(500) NULL");
      console.log("Added column chat_groups.avatar_url");
    }
    // new group message columns and tables (from routes/groups.js)
    await groupsRoutes.ensureSchema();
    // poll: hide votes, reminder time, reminder already sent
    await addColTo("polls", "hide_votes", "TINYINT NOT NULL DEFAULT 0");
    await addColTo("polls", "remind_ms", "BIGINT NULL");
    await addColTo("polls", "reminded", "TINYINT NOT NULL DEFAULT 0");
    // reminders can now belong to a group
    const [rcols] = await db.query(
      "SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'reminders' AND COLUMN_NAME = 'is_group'"
    );
    if (rcols.length === 0) {
      await db.query("ALTER TABLE reminders ADD COLUMN is_group TINYINT NOT NULL DEFAULT 0");
      console.log("Added column reminders.is_group");
    }
  } catch (e) {
    console.error("Could not set up group tables", e);
  }
}

// One-to-one chats: location, poll, star, pin (polls and blocks tables come from routes/groups.js)
async function addColTo(table, col, def) {
  const [r] = await db.query(
    "SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?",
    [table, col]
  );
  if (r.length === 0) {
    await db.query("ALTER TABLE " + table + " ADD COLUMN " + col + " " + def);
    console.log("Added column " + table + "." + col);
  }
}
async function ensureChatExtras() {
  try {
    await groupsRoutes.ensureSchema();
  await addColTo("messages", "lat", "DOUBLE NULL");
        await addColTo("chat_prefs", "disap_secs", "INT NOT NULL DEFAULT 0");
    await addColTo("chat_prefs", "disap_from", "INT NOT NULL DEFAULT 0");
    await addColTo("group_prefs", "disap_secs", "INT NOT NULL DEFAULT 0");
    await addColTo("group_prefs", "disap_from", "INT NOT NULL DEFAULT 0");
    await addColTo("users", "profile_cfg", "TEXT NULL");
        await addColTo("messages", "file_removed", "TINYINT NOT NULL DEFAULT 0");
    await addColTo("messages", "files_saved_at", "BIGINT NULL");
       await addColTo("messages", "file_sent_at", "BIGINT NULL");
    await addColTo("messages", "view_once", "TINYINT NOT NULL DEFAULT 0");
    await addColTo("messages", "once_opened", "TINYINT NOT NULL DEFAULT 0");
    await addColTo("messages", "once_at", "BIGINT NULL");
    await db.query("CREATE TABLE IF NOT EXISTS user_devices (user_id INT NOT NULL, device_id VARCHAR(64) NOT NULL, first_seen BIGINT NOT NULL, PRIMARY KEY (user_id, device_id))");
    await db.query("CREATE TABLE IF NOT EXISTS file_saves (message_id INT NOT NULL, user_id INT NOT NULL, device_id VARCHAR(64) NOT NULL, saved TINYINT NOT NULL DEFAULT 0, PRIMARY KEY (message_id, user_id, device_id), INDEX (message_id))");
      await addColTo("messages", "lng", "DOUBLE NULL");
    await addColTo("group_messages", "file_removed", "TINYINT NOT NULL DEFAULT 0");
    await addColTo("group_messages", "files_saved_at", "BIGINT NULL");
    await addColTo("group_messages", "file_sent_at", "BIGINT NULL");
    await db.query("CREATE TABLE IF NOT EXISTS group_file_saves (message_id INT NOT NULL, user_id INT NOT NULL, device_id VARCHAR(64) NOT NULL, saved TINYINT NOT NULL DEFAULT 0, PRIMARY KEY (message_id, user_id, device_id), INDEX (message_id))");
    await addColTo("messages", "loc_label", "VARCHAR(200) NULL");
    await addColTo("scheduled_messages", "repeat_type", "VARCHAR(10) NOT NULL DEFAULT 'once'");
    await addColTo("scheduled_messages", "repeat_days", "VARCHAR(20) NULL");
    await addColTo("messages", "poll_id", "INT NULL");
    await addColTo("messages", "client_id", "VARCHAR(40) NULL");
    const [mcix] = await db.query(
      "SELECT 1 FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'messages' AND INDEX_NAME = 'uq_msg_client' LIMIT 1"
    );
    if (mcix.length === 0) {
      await db.query("ALTER TABLE messages ADD UNIQUE INDEX uq_msg_client (sender_id, client_id)");
    }
    await db.query(
      "CREATE TABLE IF NOT EXISTS chat_stars (" +
      "user_id INT NOT NULL, message_id INT NOT NULL, " +
      "PRIMARY KEY (user_id, message_id))"
    );
    await db.query(
      "CREATE TABLE IF NOT EXISTS chat_pins (" +
      "chat_id INT NOT NULL, message_id INT NOT NULL, pinned_by INT NOT NULL, " +
      "pinned_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, " +
      "PRIMARY KEY (chat_id, message_id))"
    );
    await db.query(
      "CREATE TABLE IF NOT EXISTS live_shares (" +
      "message_id INT NOT NULL PRIMARY KEY, chat_id INT NOT NULL, user_id INT NOT NULL, " +
      "ends_ms BIGINT NOT NULL, stopped TINYINT NOT NULL DEFAULT 0, last_ms BIGINT NOT NULL DEFAULT 0, " +
      "INDEX (chat_id))"
    );
  } catch (e) {
    console.error("Could not set up chat extras", e);
  }
}

// GROUPS: messages that waited for this person become "delivered" (last 3 days only)
async function markPendingGroupDelivered(uid) {
  try {
    const nowD = new Date();
    const since = new Date(Date.now() - 3 * 86400000);
    // GROUPS EDIT 6: messages from before he joined (visible_from) are not his, so they are skipped
    const [rows] = await db.query(
      "SELECT gm.id, gm.group_id, gm.sender_id FROM group_messages gm " +
      "JOIN group_members m ON m.group_id = gm.group_id AND m.user_id = ? " +
      "LEFT JOIN group_receipts r ON r.message_id = gm.id AND r.user_id = ? " +
      "WHERE gm.sender_id <> ? AND gm.created_at > ? AND r.message_id IS NULL " +
      "AND gm.id >= m.visible_from",
      [uid, uid, uid, since]
    );
    if (!rows.length) return;
    await db.query(
      "INSERT IGNORE INTO group_receipts (group_id, message_id, user_id, delivered_at) VALUES ?",
      [rows.map(function (r) { return [r.group_id, r.id, uid, nowD]; })]
    );
    const sent = {};
    rows.forEach(function (r) {
      const k = r.sender_id + ":" + r.group_id;
      if (sent[k]) return;
      sent[k] = true;
      io.to("user:" + r.sender_id).emit("group_receipt", { group_id: Number(r.group_id) });
    });
  } catch (e) {
    console.error(e);
  }
}

const PORT = process.env.PORT || 3000;
ensurePrivacyColumns().then(ensureHideTables).then(ensureNotifColumn).then(ensureFeatureTables).then(tasksRoutes.ensureTables).then(ensureGroupTables).then(ensureChatExtras).then(safetripRoutes.ensureTables).then(statusRoutes.ensureTables).then(jobsRoutes.ensureTables).then(function () {
  server.listen(PORT, () => {
    console.log("MyChat running on http://localhost:" + PORT);
           setInterval(timer.job(deliverDueScheduled, "scheduled_messages", 60, "SELECT TIMESTAMPDIFF(SECOND, '1970-01-01', MIN(send_at)) * 1000 AS t FROM scheduled_messages WHERE status = 'pending'"), 60 * 1000);
    setInterval(timer.job(deliverDueReminders, "reminders", 60, "SELECT MIN(remind_ms) AS t FROM reminders WHERE status = 'pending'"), 60 * 1000);
    setInterval(timer.job(deliverDuePollReminders, "polls", 5, "SELECT MIN(p.remind_ms) AS t FROM polls p JOIN group_messages gm ON gm.id = p.message_id WHERE p.scope = 'group' AND p.reminded = 0 AND gm.deleted = 0 AND (p.closes_ms IS NULL OR p.closes_ms > UNIX_TIMESTAMP() * 1000)"), 60 * 1000);
    setInterval(timer.job(checkBusy, "users", 60, "SELECT IF(COUNT(*) > 0, 0, NULL) AS t FROM users WHERE busy_on = 1"), 60 * 1000);
    setInterval(timer.job(runDisappear, "chat_prefs|group_prefs", 60, "SELECT IF(EXISTS(SELECT 1 FROM chat_prefs WHERE disap_secs > 0) OR EXISTS(SELECT 1 FROM group_prefs WHERE disap_secs > 0), 0, NULL) AS t"), 60 * 1000);
    setInterval(cleanupFiles, 60 * 60 * 1000);
        setTimeout(cleanupFiles, 120000);
    setInterval(cleanupGroupFiles, 60 * 60 * 1000);
    setTimeout(cleanupGroupFiles, 150000);
    setInterval(timer.job(tasksRoutes.runReminders, "tasks|task_reminders", 5, "SELECT LEAST(COALESCE((SELECT MIN(fire_ms) FROM task_reminders WHERE fired = 0), 9e15), COALESCE((SELECT MIN(snooze_until) FROM tasks WHERE status = 'snoozed'), 9e15), UNIX_TIMESTAMP() * 1000 + 300000) AS t"), 60 * 1000);
    setInterval(timer.job(safetripRoutes.runTimer, "safe_trips", 1, "SELECT IF(COUNT(*) > 0, 0, NULL) AS t FROM safe_trips WHERE state IN ('active','alerting','sharing')"), 15 * 1000);
    setInterval(timer.job(statusRoutes.cleanup, "status_posts", 60, "SELECT MIN(expires_ms) AS t FROM status_posts"), 5 * 60 * 1000); // STATUS
    setInterval(timer.job(statusRoutes.runScheduled, "status_scheduled", 60, "SELECT MIN(send_ms) AS t FROM status_scheduled"), 60 * 1000); // STATUS
        setInterval(jobsRoutes.runFetch, 10 * 60 * 1000);
    setTimeout(jobsRoutes.runFetch, 90000);
    if (process.env.RENDER_EXTERNAL_URL) {
      setInterval(function () {
        fetch(process.env.RENDER_EXTERNAL_URL + "/appversion.json").catch(function () {});
      }, 4 * 60 * 1000);
    }
  });
});
