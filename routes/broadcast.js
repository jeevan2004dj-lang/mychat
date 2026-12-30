// Broadcast lists: one message goes to many people, each in their own private chat
const express = require("express");
const jwt = require("jsonwebtoken");
const db = require("../db");
const router = express.Router();

const MAX_PEOPLE = 1000;
const live = {};  // messages being sent now
const queue = {}; // one send line for each user
const SCHED_MAX = 5;
const CLOUD = "https://res.cloudinary.com/t2npjdqf/";
const SEND_TYPES = ["image", "video", "audio", "file"];
const SCHED_TYPES = ["image", "video", "audio", "file"];
const IST_MS = 330 * 60000;

let io = null;
let hooks = {};
let dropFiles = null;
const sending = {}; // userId -> true while a broadcast is going out

/* ---------- Tables ---------- */
async function ensureTables() {
  await db.query(
    "CREATE TABLE IF NOT EXISTS broadcast_lists (" +
    "id INT AUTO_INCREMENT PRIMARY KEY, user_id INT NOT NULL, name VARCHAR(100) NOT NULL, " +
    "show_sent TINYINT NOT NULL DEFAULT 1, created_ms BIGINT NOT NULL, INDEX (user_id))"
  );
  await db.query(
    "CREATE TABLE IF NOT EXISTS broadcast_members (" +
    "list_id INT NOT NULL, user_id INT NOT NULL, PRIMARY KEY (list_id, user_id))"
  );
  await db.query(
    "CREATE TABLE IF NOT EXISTS broadcast_messages (" +
    "id INT AUTO_INCREMENT PRIMARY KEY, list_id INT NOT NULL, text TEXT NOT NULL, " +
    "media_url VARCHAR(500) NULL, media_type VARCHAR(10) NULL, media_name VARCHAR(200) NULL, " +
    "sent INT NOT NULL DEFAULT 0, created_ms BIGINT NOT NULL, client_id VARCHAR(40) NULL, " +
    "UNIQUE KEY uq_bc_client (list_id, client_id), INDEX (list_id))"
  );
  await db.query(
    "CREATE TABLE IF NOT EXISTS broadcast_scheduled (" +
    "id INT AUTO_INCREMENT PRIMARY KEY, list_id INT NOT NULL, user_id INT NOT NULL, text TEXT NOT NULL, " +
    "media_url VARCHAR(500) NULL, media_type VARCHAR(10) NULL, media_name VARCHAR(200) NULL, " +
    "send_ms BIGINT NOT NULL, repeat_type VARCHAR(10) NOT NULL DEFAULT 'once', repeat_days VARCHAR(20) NULL, " +
     "INDEX (send_ms), INDEX (list_id))"
  );
  await addCol("broadcast_lists", "hide_chats", "TINYINT NOT NULL DEFAULT 0");
  await addCol("broadcast_messages", "edited", "TINYINT NOT NULL DEFAULT 0");
  await addCol("broadcast_messages", "starred", "TINYINT NOT NULL DEFAULT 0");
  await addCol("messages", "bc_id", "INT NULL");
  await addCol("messages", "bc_hidden", "TINYINT NOT NULL DEFAULT 0");
  try { await db.query("ALTER TABLE messages ADD INDEX idx_bc (bc_id)"); } catch (e) {}
}

async function addCol(table, col, def) {
  const [r] = await db.query(
    "SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?",
    [table, col]
  );
  if (!r.length) await db.query("ALTER TABLE " + table + " ADD COLUMN " + col + " " + def);
}

/* ---------- Helpers ---------- */
function auth(req, res, next) {
  const h = req.headers.authorization || "";
  const token = h.startsWith("Bearer ") ? h.slice(7) : "";
  try {
    req.user = jwt.verify(token, process.env.JWT_SECRET);
    next();
  } catch (e) {
    res.status(401).json({ error: "Please login again" });
  }
}
router.use(auth);

// every route: catch errors in one place
function safe(fn) {
  return async function (req, res) {
    try {
      await fn(req, res, Number(req.user.id));
    } catch (e) {
      console.error("Broadcast error", e);
      res.status(500).json({ error: "Server error" });
    }
  };
}

async function myList(me, id) {
  const [r] = await db.query("SELECT * FROM broadcast_lists WHERE id = ? AND user_id = ?", [Number(id) || 0, me]);
  return r.length ? r[0] : null;
}

// input: [{ id: 5 }, "username", "9876543210"]
async function findPeople(me, input) {
  const found = [];
  const notFound = [];
  const list = Array.isArray(input) ? input.slice(0, MAX_PEOPLE + 1) : [];
  for (const item of list) {
    let rows = [];
    if (item && typeof item === "object") {
      // picked from my chats (or already in the list)
      const id = Number(item.id) || 0;
      [rows] = await db.query(
        "SELECT u.id FROM users u WHERE u.id = ? AND (" +
        "EXISTS (SELECT 1 FROM chats c WHERE (c.user1_id = ? AND c.user2_id = u.id) OR (c.user2_id = ? AND c.user1_id = u.id)) OR " +
        "EXISTS (SELECT 1 FROM broadcast_members m JOIN broadcast_lists l ON l.id = m.list_id WHERE l.user_id = ? AND m.user_id = u.id) OR " +
        "EXISTS (SELECT 1 FROM group_members a JOIN group_members b ON a.group_id = b.group_id WHERE a.user_id = ? AND b.user_id = u.id))",
        [id, me, me, me, me]
      );
    } else {
      const name = String(item || "").trim();
      if (!name) continue;
      const digits = name.replace(/[\s\-]/g, "").replace(/^(\+91|91|0)(?=[6-9][0-9]{9}$)/, "");
      if (/^[6-9][0-9]{9}$/.test(digits)) {
        [rows] = await db.query("SELECT id FROM users WHERE mobile = ?", [digits]);
      }
      if (!rows.length) [rows] = await db.query("SELECT id FROM users WHERE username = ?", [name]);
      if (!rows.length) notFound.push(name);
    }
    if (!rows.length) continue;
    const id = Number(rows[0].id);
    if (id !== me && found.indexOf(id) < 0) found.push(id);
  }
  return { ids: found, notFound: notFound };
}

// text and file sent by the page. Returns { text, url, type, name } or { error }
function readContent(body, types) {
  const text = String((body && body.text) || "").trim();
  if (text.length > 2000) return { error: "Message is too long" };
  const md = body && body.media;
  let url = null, type = null, name = null;
  if (md && md.url) {
    url = String(md.url).trim();
    type = String(md.type || "").trim();
    if (url.indexOf(CLOUD) !== 0 || url.length > 500) return { error: "Invalid file" };
    if (types.indexOf(type) < 0) return { error: "This file type is not allowed here" };
    name = String(md.name || "").slice(0, 200) || null;
  }
  if (!text && !url) return { error: "Type a message or choose a file" };
  return { text: text, url: url, type: type, name: name };
}

function readTime(body) {
  const t = Math.floor(Number(body && body.sendAt) || new Date(String((body && body.sendAt) || "")).getTime());
  if (!t) return { error: "Pick a date and time" };
  if (t <= Date.now() + 20000) return { error: "Pick a time in the future" };
  if (t > Date.now() + 365 * 86400000) return { error: "Pick a date within one year" };
  return { at: t };
}

function readRepeat(body) {
  const type = ["daily", "days"].indexOf(body && body.repeatType) >= 0 ? body.repeatType : "once";
  let days = (Array.isArray(body && body.repeatDays) ? body.repeatDays : []).map(Number)
    .filter(function (n) { return n >= 0 && n <= 6 && Math.floor(n) === n; });
  days = Array.from(new Set(days)).sort();
  if (type === "days" && !days.length) return { error: "Pick at least one day" };
  return { type: type, days: type === "days" ? days.join(",") : null };
}

// next send time of a repeating message (days: 0 = Sun ... 6 = Sat, India time)
function nextAt(prev, type, daysStr) {
  const days = String(daysStr || "").split(",").filter(Boolean).map(Number);
  let t = Number(prev);
  for (let i = 0; i < 400; i++) {
    t += 86400000;
    if (t <= Date.now()) continue;
    if (type === "daily") return t;
    if (days.indexOf(new Date(t + IST_MS).getUTCDay()) >= 0) return t;
  }
  return null;
}

/* ---------- Sending ---------- */
async function sendToOne(me, other, c, bcId, hidden) {
  const [bl] = await db.query(
    "SELECT 1 FROM user_blocks WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?) LIMIT 1",
    [me, other, other, me]
  );
  if (bl.length) return false;

  const u1 = Math.min(me, other);
  const u2 = Math.max(me, other);
  const [found] = await db.query("SELECT id FROM chats WHERE user1_id = ? AND user2_id = ?", [u1, u2]);
  let chatId;
  if (found.length) {
    chatId = Number(found[0].id);
  } else {
    const [made] = await db.query("INSERT INTO chats (user1_id, user2_id) VALUES (?, ?)", [u1, u2]);
    chatId = made.insertId;
  }

  const image = c.type === "image" ? c.url : null;
  const mediaUrl = c.type !== "image" ? c.url : null;
  const mediaType = mediaUrl ? c.type : null;
  const mediaName = mediaUrl ? c.name : null;

  const [ins] = await db.query(
    "INSERT INTO messages (chat_id, sender_id, text, image_url, media_url, media_type, media_name, bc_id, bc_hidden) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    [chatId, me, c.text, image, mediaUrl, mediaType, mediaName, bcId, hidden]
  );
  if (hooks.registerFileNeeds) await hooks.registerFileNeeds(ins.insertId, me, other, !!c.url);
  if (c.forwarded) await db.query("UPDATE messages SET forwarded = 1 WHERE id = ?", [ins.insertId]);
  const msg = {
    id: ins.insertId, chat_id: chatId, sender_id: me, text: c.text,
    image_url: image, media_url: mediaUrl, media_type: mediaType, media_name: mediaName,
    lat: null, lng: null, loc_label: "", poll: null, client_id: null,
    seen: 0, delivered: false, edited: 0, deleted: 0, forwarded: c.forwarded ? 1 : 0,
    reply_to: null, reply_text: null, reply_sender: null, reply_deleted: 0,
    reactions: [], created_at: new Date().toISOString()
  };
  io.to("user:" + me).emit("new_message", Object.assign({ bc_hidden: hidden }, msg));
  io.to("user:" + other).emit("new_message", msg);
  if (hooks.afterNew) hooks.afterNew(msg, { id: chatId, user1_id: u1, user2_id: u2 });
  return true;
}

// Saves the message, then sends to every person in the background
async function broadcast(me, listId, c, clientId) {
  let histId;
  try {
    const [h] = await db.query(
      "INSERT INTO broadcast_messages (list_id, text, media_url, media_type, media_name, created_ms, client_id) VALUES (?, ?, ?, ?, ?, ?, ?)",
      [listId, c.text, c.url, c.type, c.name, Date.now(), clientId || null]
    );
    histId = h.insertId;
  } catch (e) {
    if (e && e.code === "ER_DUP_ENTRY") return { duplicate: true };
    throw e;
  }
  const [mem] = await db.query("SELECT user_id FROM broadcast_members WHERE list_id = ?", [listId]);
  const [ls] = await db.query("SELECT hide_chats FROM broadcast_lists WHERE id = ?", [listId]);
  const hidden = ls.length && Number(ls[0].hide_chats) === 1 ? 1 : 0;
  const job = live[histId] = Object.assign({}, c);
  queue[me] = (queue[me] || Promise.resolve()).then(async function () {
    let sent = 0;
    const save = function () { return db.query("UPDATE broadcast_messages SET sent = ? WHERE id = ?", [sent, histId]); };
    for (const m of mem) {
      if (job.stop) break;
      try {
        if (await sendToOne(me, Number(m.user_id), job, histId, hidden)) {
          sent++;
          if (sent % 25 === 0) await save();
        }
      } catch (e) {
        console.error("Broadcast to one person failed", e);
      }
    }
    await save();
    delete live[histId];
  }).catch(function (e) { console.error(e); });
  return { id: histId, sent: 0, total: mem.length };
}

/* ---------- Lists ---------- */
router.get("/", safe(async function (req, res, me) {
  const [rows] = await db.query(
    "SELECT l.id, l.name, l.show_sent, l.created_ms, " +
    "(SELECT COUNT(*) FROM broadcast_members m WHERE m.list_id = l.id) AS people, " +
    "(SELECT MAX(b.created_ms) FROM broadcast_messages b WHERE b.list_id = l.id) AS last_ms " +
    "FROM broadcast_lists l WHERE l.user_id = ?",
    [me]
  );
  rows.sort(function (a, b) { return Number(b.last_ms || b.created_ms) - Number(a.last_ms || a.created_ms); });
  res.json({ lists: rows, max: MAX_PEOPLE });
}));
router.post("/find", safe(async function (req, res, me) {
  const p = await findPeople(me, [String((req.body && req.body.q) || "")]);
  if (!p.ids.length) return res.status(404).json({ error: "No one found" });
  const [r] = await db.query(
    "SELECT id, username AS name, IF(priv_photo = 1, avatar_url, NULL) AS avatar FROM users WHERE id = ?",
    [p.ids[0]]
  );
  res.json(r[0]);
}));
router.post("/", safe(async function (req, res, me) {
  const body = req.body || {};
  const name = String(body.name || "").trim().slice(0, 60);
  if (!name) return res.status(400).json({ error: "Type a list name" });
  if (Array.isArray(body.members) && body.members.length > MAX_PEOPLE) {
    return res.status(400).json({ error: "A list can have only " + MAX_PEOPLE + " people" });
  }
  const p = await findPeople(me, body.members);
  if (!p.ids.length) return res.status(400).json({ error: "Pick at least one person", notFound: p.notFound });
  const [ins] = await db.query(
    "INSERT INTO broadcast_lists (user_id, name, show_sent, created_ms) VALUES (?, ?, ?, ?)",
    [me, name, body.showSent === false ? 0 : 1, Date.now()]
  );
  await db.query(
    "INSERT IGNORE INTO broadcast_members (list_id, user_id) VALUES ?",
    [p.ids.map(function (id) { return [ins.insertId, id]; })]
  );
  res.json({ ok: true, id: ins.insertId, notFound: p.notFound });
}));

// One list: its people and (if the toggle is on) the sent messages
router.get("/:id", safe(async function (req, res, me) {
  const list = await myList(me, req.params.id);
  if (!list) return res.status(404).json({ error: "List not found" });
  const [members] = await db.query(
    "SELECT u.id, u.username AS name, IF(u.priv_photo = 1, u.avatar_url, NULL) AS avatar " +
    "FROM broadcast_members m JOIN users u ON u.id = m.user_id WHERE m.list_id = ? ORDER BY u.username",
    [list.id]
  );
  let messages = [];
  if (Number(list.show_sent) === 1) {
    const [rows] = await db.query(
      "SELECT id, text, media_url, media_type, media_name, sent, created_ms, edited, starred FROM broadcast_messages " +
      "WHERE list_id = ? ORDER BY id DESC LIMIT 200",
      [list.id]
    );
    messages = rows.reverse();
    // mark files that were already cleaned from Cloudinary
    const urls = messages.map(function (m) { return m.media_url; }).filter(Boolean);
    if (urls.length) {
      const [gone] = await db.query(
        "SELECT image_url, media_url FROM messages WHERE file_removed = 1 AND sender_id = ? AND (image_url IN (?) OR media_url IN (?))",
        [me, urls, urls]
      );
      const bad = {};
      gone.forEach(function (g) { bad[g.image_url] = true; bad[g.media_url] = true; });
      messages.forEach(function (m) { m.file_removed = bad[m.media_url] ? 1 : 0; });
    }
  }
  res.json({ list: list, members: members, messages: messages, max: MAX_PEOPLE });
}));

// Change name, toggle or people
router.post("/:id", safe(async function (req, res, me) {
  const list = await myList(me, req.params.id);
  if (!list) return res.status(404).json({ error: "List not found" });
  const body = req.body || {};
  if (typeof body.name === "string") {
    const name = body.name.trim().slice(0, 60);
    if (!name) return res.status(400).json({ error: "Type a list name" });
    await db.query("UPDATE broadcast_lists SET name = ? WHERE id = ?", [name, list.id]);
  }
  if (typeof body.showSent === "boolean") {
    await db.query("UPDATE broadcast_lists SET show_sent = ? WHERE id = ?", [body.showSent ? 1 : 0, list.id]);
  }
  let notFound = [];
  if (Array.isArray(body.members)) {
    if (body.members.length > MAX_PEOPLE) {
      return res.status(400).json({ error: "A list can have only " + MAX_PEOPLE + " people" });
    }
    const p = await findPeople(me, body.members);
    notFound = p.notFound;
    if (!p.ids.length) return res.status(400).json({ error: "Pick at least one person", notFound: notFound });
    // add the new ones first, then remove the others
    await db.query(
      "INSERT IGNORE INTO broadcast_members (list_id, user_id) VALUES ?",
      [p.ids.map(function (id) { return [list.id, id]; })]
    );
    await db.query("DELETE FROM broadcast_members WHERE list_id = ? AND user_id NOT IN (?)", [list.id, p.ids]);
  }
  res.json({ ok: true, notFound: notFound });
}));

// Delete the list (messages stay in the private chats)
router.delete("/:id", safe(async function (req, res, me) {
  const list = await myList(me, req.params.id);
  if (!list) return res.status(404).json({ error: "List not found" });
  const [sch] = await db.query("SELECT media_url FROM broadcast_scheduled WHERE list_id = ? AND media_url IS NOT NULL", [list.id]);
  await db.query("DELETE FROM broadcast_scheduled WHERE list_id = ?", [list.id]);
  await db.query("DELETE FROM broadcast_messages WHERE list_id = ?", [list.id]);
  await db.query("DELETE FROM broadcast_members WHERE list_id = ?", [list.id]);
  await db.query("DELETE FROM broadcast_lists WHERE id = ?", [list.id]);
  if (dropFiles && sch.length) {
    dropFiles(sch.map(function (r) { return r.media_url; })).catch(function (e) { console.error(e); });
  }
  res.json({ ok: true });
}));

// Clear chat: removes the sent messages from the list only
router.post("/:id/clear", safe(async function (req, res, me) {
  const list = await myList(me, req.params.id);
  if (!list) return res.status(404).json({ error: "List not found" });
  await db.query("DELETE FROM broadcast_messages WHERE list_id = ?", [list.id]);
  res.json({ ok: true });
}));

// Send now
router.post("/:id/send", safe(async function (req, res, me) {
  const list = await myList(me, req.params.id);
  if (!list) return res.status(404).json({ error: "List not found" });
  const c = readContent(req.body, SEND_TYPES);
  if (c.error) return res.status(400).json({ error: c.error });
  if (sending[me]) return res.status(429).json({ error: "Still sending the last one. Wait a moment" });
  sending[me] = true;
  try {
    const clientId = String((req.body && req.body.clientId) || "").slice(0, 40);
    const r = await broadcast(me, list.id, c, clientId);
    res.json(Object.assign({ ok: true }, r));
  } finally {
    delete sending[me];
  }
}));
/* ---------- Message options ---------- */
let theApp = null;

async function myMsg(me, req) {
  const list = await myList(me, req.params.id);
  if (!list) return null;
  const [r] = await db.query("SELECT * FROM broadcast_messages WHERE id = ? AND list_id = ?",
    [Number(req.params.bid) || 0, list.id]);
  return r[0] || null;
}

// the copies of this message in the private chats
async function copies(me, bid) {
  const [r] = await db.query(
    "SELECT m.id, m.chat_id, m.image_url, m.media_url, c.user1_id, c.user2_id FROM messages m " +
    "JOIN chats c ON c.id = m.chat_id WHERE m.bc_id = ? AND m.sender_id = ? AND m.deleted = 0",
    [bid, me]
  );
  return r;
}

router.post("/:id/chatlist", safe(async function (req, res, me) {
  const list = await myList(me, req.params.id);
  if (!list) return res.status(404).json({ error: "List not found" });
  await db.query("UPDATE broadcast_lists SET hide_chats = ? WHERE id = ?", [req.body.show ? 0 : 1, list.id]);
  res.json({ ok: true });
}));

router.get("/:id/message/:bid/info", safe(async function (req, res, me) {
  const b = await myMsg(me, req);
  if (!b) return res.status(404).json({ error: "Message not found" });
  const [rows] = await db.query(
    "SELECT u.username AS name, u.mobile, IF(u.priv_photo = 1, u.avatar_url, NULL) AS avatar, " +
    "u.priv_receipts AS r, mu.priv_receipts AS mr, m.seen, m.delivered FROM messages m " +
    "JOIN chats c ON c.id = m.chat_id " +
    "JOIN users u ON u.id = IF(c.user1_id = ?, c.user2_id, c.user1_id) " +
    "JOIN users mu ON mu.id = ? WHERE m.bc_id = ? AND m.sender_id = ? ORDER BY u.username",
    [me, me, b.id, me]
  );
  const q = String(req.query.q || "").trim().toLowerCase();
  const num = q.replace(/\D/g, "").slice(-10);
  const people = rows.filter(function (p) {
    return !q || String(p.name).toLowerCase().indexOf(q) >= 0 || (num.length === 10 && p.mobile === num);
  }).map(function (p) {
    const read = Number(p.seen) === 1 && Number(p.r) === 1 && Number(p.mr) === 1;
    return { name: p.name, avatar: p.avatar, state: read ? "read" : Number(p.delivered) === 1 || Number(p.seen) === 1 ? "delivered" : "waiting" };
  });
  res.json({ people: people });
}));
router.get("/:id/starred", safe(async function (req, res, me) {
  const list = await myList(me, req.params.id);
  if (!list) return res.status(404).json({ error: "List not found" });
  const [rows] = await db.query(
    "SELECT id, text, media_url, media_type, media_name, created_ms FROM broadcast_messages WHERE list_id = ? AND starred = 1 ORDER BY id DESC LIMIT 200",
    [list.id]
  );
  res.json({ messages: rows });
}));
router.post("/:id/message/:bid/star", safe(async function (req, res, me) {
  const b = await myMsg(me, req);
  if (!b) return res.status(404).json({ error: "Message not found" });
  await db.query("UPDATE broadcast_messages SET starred = ? WHERE id = ?", [req.body.starred ? 1 : 0, b.id]);
  res.json({ ok: true });
}));

router.put("/:id/message/:bid", safe(async function (req, res, me) {
  const b = await myMsg(me, req);
  if (!b) return res.status(404).json({ error: "Message not found" });
  if (Date.now() - Number(b.created_ms) > 15 * 60000) return res.status(400).json({ error: "You can edit only for 15 minutes" });
  const text = String(req.body.text || "").trim();
    if (text && text.length <= 2000 && live[b.id]) live[b.id].text = text;
  if (text.length > 2000 || (!text && !b.media_url)) return res.status(400).json({ error: "Type a message" });
  for (const m of await copies(me, b.id)) {
    await db.query("UPDATE messages SET text = ?, edited = 1 WHERE id = ?", [text, m.id]);
    const p = { chat_id: m.chat_id, id: m.id, text: text, edited: 1 };
    io.to("user:" + m.user1_id).emit("message_edited", p);
    io.to("user:" + m.user2_id).emit("message_edited", p);
  }
  await db.query("UPDATE broadcast_messages SET text = ?, edited = 1 WHERE id = ?", [text, b.id]);
  res.json({ ok: true });
}));

// ?all=1 means delete for everyone
router.delete("/:id/message/:bid", safe(async function (req, res, me) {
  const b = await myMsg(me, req);
  if (!b) return res.status(404).json({ error: "Message not found" });
  const all = req.query.all === "1";
  if (all && Date.now() - Number(b.created_ms) > 2 * 86400000) {
    return res.status(400).json({ error: "Delete for everyone works only for 2 days" });
  }
  if (all) {
    if (live[b.id]) live[b.id].stop = true;
    const urls = [];
    for (const m of await copies(me, b.id)) {
      await db.query(
        "UPDATE messages SET deleted = 1, text = '', image_url = NULL, media_url = NULL, media_type = NULL, media_name = NULL WHERE id = ?",
        [m.id]
      );
      for (const t of ["message_reactions", "chat_stars", "file_saves", "chat_pins"]) {
        await db.query("DELETE FROM " + t + " WHERE message_id = ?", [m.id]);
      }
      const p = { chat_id: m.chat_id, ids: [m.id], for_all: true };
      io.to("user:" + m.user1_id).emit("messages_deleted", p);
      io.to("user:" + m.user2_id).emit("messages_deleted", p);
      const u = m.image_url || m.media_url;
      if (u && urls.indexOf(u) < 0) urls.push(u);
    }
    if (dropFiles) dropFiles(urls).catch(function (e) { console.error(e); });
  }
  await db.query("DELETE FROM broadcast_messages WHERE id = ?", [b.id]);
  res.json({ ok: true });
}));

// forward to chosen chats (all types)
router.post("/:id/message/:bid/forward", safe(async function (req, res, me) {
  const b = await myMsg(me, req);
  if (!b) return res.status(404).json({ error: "Message not found" });
  const ids = (Array.isArray(req.body.chatIds) ? req.body.chatIds : []).slice(0, 5);
  let sent = 0;
  for (const cid of ids) {
    const [c] = await db.query("SELECT user1_id, user2_id FROM chats WHERE id = ? AND (user1_id = ? OR user2_id = ?)",
      [Number(cid) || 0, me, me]);
    if (!c.length) continue;
    const other = Number(c[0].user1_id) === me ? Number(c[0].user2_id) : Number(c[0].user1_id);
    if (other === me) continue;
    const ok = await sendToOne(me, other,
      { text: b.text, url: b.media_url, type: b.media_type, name: b.media_name, forwarded: true }, null, 0);
    if (ok) sent++;
  }
  res.json({ ok: true, sent: sent });
}));
/* ---------- Schedule ---------- */
router.get("/:id/scheduled", safe(async function (req, res, me) {
  const list = await myList(me, req.params.id);
  if (!list) return res.status(404).json({ error: "List not found" });
  const [rows] = await db.query(
    "SELECT id, text, media_url, media_type, media_name, send_ms, repeat_type, repeat_days " +
    "FROM broadcast_scheduled WHERE list_id = ? ORDER BY send_ms, id",
    [list.id]
  );
  res.json({ items: rows, max: SCHED_MAX });
}));

router.post("/:id/scheduled", safe(async function (req, res, me) {
  const list = await myList(me, req.params.id);
  if (!list) return res.status(404).json({ error: "List not found" });
  const c = readContent(req.body, SCHED_TYPES);
  if (c.error) return res.status(400).json({ error: c.error });
  const t = readTime(req.body);
  if (t.error) return res.status(400).json({ error: t.error });
  const rp = readRepeat(req.body);
  if (rp.error) return res.status(400).json({ error: rp.error });
  const [cnt] = await db.query("SELECT COUNT(*) AS n FROM broadcast_scheduled WHERE list_id = ?", [list.id]);
  if (Number(cnt[0].n) >= SCHED_MAX) {
    return res.status(400).json({ error: "Limit reached. You can schedule " + SCHED_MAX + " messages per list" });
  }
  const [ins] = await db.query(
    "INSERT INTO broadcast_scheduled (list_id, user_id, text, media_url, media_type, media_name, send_ms, repeat_type, repeat_days) " +
    "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    [list.id, me, c.text, c.url, c.type, c.name, t.at, rp.type, rp.days]
  );
  res.json({ ok: true, id: ins.insertId });
}));

// Edit text and time before it is sent
router.put("/:id/scheduled/:sid", safe(async function (req, res, me) {
  const list = await myList(me, req.params.id);
  if (!list) return res.status(404).json({ error: "List not found" });
  const sid = Number(req.params.sid) || 0;
  const [rows] = await db.query("SELECT media_url FROM broadcast_scheduled WHERE id = ? AND list_id = ?", [sid, list.id]);
  if (!rows.length) return res.status(404).json({ error: "Not found. It may already be sent" });
  const text = String((req.body && req.body.text) || "").trim();
  if (text.length > 2000) return res.status(400).json({ error: "Message is too long" });
  if (!text && !rows[0].media_url) return res.status(400).json({ error: "Type a message" });
  const t = readTime(req.body);
  if (t.error) return res.status(400).json({ error: t.error });
  const rp = readRepeat(req.body);
  if (rp.error) return res.status(400).json({ error: rp.error });
  const [up] = await db.query(
    "UPDATE broadcast_scheduled SET text = ?, send_ms = ?, repeat_type = ?, repeat_days = ? WHERE id = ? AND list_id = ?",
    [text, t.at, rp.type, rp.days, sid, list.id]
  );
  if (!up.affectedRows) return res.status(404).json({ error: "Not found. It may already be sent" });
  res.json({ ok: true });
}));

// Cancel
router.delete("/:id/scheduled/:sid", safe(async function (req, res, me) {
  const list = await myList(me, req.params.id);
  if (!list) return res.status(404).json({ error: "List not found" });
  const sid = Number(req.params.sid) || 0;
  const [old] = await db.query("SELECT media_url FROM broadcast_scheduled WHERE id = ? AND list_id = ?", [sid, list.id]);
  const [del] = await db.query("DELETE FROM broadcast_scheduled WHERE id = ? AND list_id = ?", [sid, list.id]);
  if (!del.affectedRows) return res.status(404).json({ error: "Not found. It may already be sent" });
  if (dropFiles && old.length && old[0].media_url) {
    dropFiles([old[0].media_url]).catch(function (e) { console.error(e); });
  }
  res.json({ ok: true });
}));

// Sends the scheduled messages that are due
let schedBusy = false;
async function runScheduled() {
  if (schedBusy) return;
  schedBusy = true;
  try {
    const [due] = await db.query(
      "SELECT * FROM broadcast_scheduled WHERE send_ms <= ? ORDER BY send_ms, id LIMIT 10",
      [Date.now()]
    );
    for (const s of due) {
      try {
        // claim it first, so it is never sent twice
        const next = s.repeat_type === "once" ? null : nextAt(s.send_ms, s.repeat_type, s.repeat_days);
        const [claim] = next
          ? await db.query("UPDATE broadcast_scheduled SET send_ms = ? WHERE id = ? AND send_ms = ?", [next, s.id, s.send_ms])
          : await db.query("DELETE FROM broadcast_scheduled WHERE id = ? AND send_ms = ?", [s.id, s.send_ms]);
        if (!claim.affectedRows) continue;
        const me = Number(s.user_id);
        await broadcast(me, Number(s.list_id), {
          text: String(s.text || ""), url: s.media_url, type: s.media_type, name: s.media_name
        });
        io.to("user:" + me).emit("broadcast_sent", { list_id: Number(s.list_id) });
      } catch (e) {
        console.error("Scheduled broadcast failed", s.id, e);
      }
    }
  } catch (e) {
    console.error("Broadcast schedule check failed", e);
  }
  schedBusy = false;
}

// Called once from server.js
router.init = function (app, socketServer, helpers) {
  io = socketServer;
  hooks = helpers || {};
   dropFiles = app.get("dropFiles");
  theApp = app;
  ensureTables().then(function () {
    setInterval(require("../timer").job(runScheduled, "broadcast_scheduled", 60, "SELECT MIN(send_ms) AS t FROM broadcast_scheduled"), 60 * 1000);
  }).catch(function (e) {
    console.error("Could not set up broadcast tables", e);
  });
};

module.exports = router;
