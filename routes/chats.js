const express = require("express");
const jwt = require("jsonwebtoken");
const db = require("../db");
const bcrypt = require("bcryptjs");
const router = express.Router();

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

const groupsRoutes = require("./groups");

// Short text for a pinned message
function labelOf(r) {
  const t = String(r.text || "");
  if (r.poll_id) return "📊 " + (t || "Poll");
  if (r.lat !== null && r.lat !== undefined) return "📍 Location";
  if (t) return t.slice(0, 200);
  if (r.image_url) return "📷 Photo";
  if (r.media_type === "video") return "🎥 Video";
  if (r.media_type === "audio") return "🎤 Audio";
  if (r.media_url) return "📎 File";
  return "Message";
}

// Messages up to this id were cleared by me
async function clearedOf(chatId, me) {
  const [r] = await db.query("SELECT cleared_upto FROM chat_prefs WHERE chat_id = ? AND user_id = ?", [chatId, me]);
  return r.length ? Number(r[0].cleared_upto) || 0 : 0;
}

let pinCols = null;
function ensurePinCols() {
  if (!pinCols) {
    pinCols = db.query("ALTER TABLE chat_pins ADD COLUMN IF NOT EXISTS start_ms BIGINT NOT NULL DEFAULT 0")
      .then(function () { return db.query("ALTER TABLE chat_pins ADD COLUMN IF NOT EXISTS end_ms BIGINT NOT NULL DEFAULT 0"); })
      .catch(function (e) { pinCols = null; throw e; });
  }
  return pinCols;
}
// Pinned messages of a chat, newest first
async function getChatPins(chatId, me, cleared) {
  await ensurePinCols();
  const now = Date.now();
  const [rows] = await db.query(
    "SELECT p.message_id, m.text, m.created_at, m.image_url, m.media_url, m.media_type, m.lat, m.poll_id " +
    "FROM chat_pins p JOIN messages m ON m.id = p.message_id " +
    "WHERE p.chat_id = ? AND m.deleted = 0 AND m.id > ? " +
    "AND p.start_ms <= ? AND (p.end_ms = 0 OR p.end_ms > ?) " +
    "AND NOT EXISTS (SELECT 1 FROM message_hidden h WHERE h.message_id = m.id AND h.user_id = ?) " +
    "ORDER BY p.pinned_at DESC, p.message_id DESC",
    [chatId, cleared, now, now, me]
  );
  return rows.map(function (r) {
    return { message_id: Number(r.message_id), text: labelOf(r), sender_name: "", created_at: r.created_at };
  });
}

// Tell both people of a chat that something changed
function tellChat(req, chat, payload) {
  const io = req.app.get("io");
  if (!io) return;
  io.to("user:" + chat.user1_id).emit("chat_update", payload);
  io.to("user:" + chat.user2_id).emit("chat_update", payload);
}

// Is this user a member of this chat?
async function memberChat(me, chatId) {
  const [rows] = await db.query(
    "SELECT id, user1_id, user2_id FROM chats WHERE id = ?",
    [chatId]
  );
  if (rows.length === 0) return null;
  const c = rows[0];
  if (c.user1_id !== me && c.user2_id !== me) return null;
  return c;
}

// GROUPS: which optional columns does group_prefs have? (checked once)
let gpCols = null;
async function groupPrefCols() {
  if (gpCols) return gpCols;
  const [r] = await db.query(
    "SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'group_prefs'"
  );
  const have = {};
  r.forEach(function (x) { have[String(x.COLUMN_NAME).toLowerCase()] = true; });
  if (r.length > 0) gpCols = have;
  return have;
}

// GROUPS: my hidden and locked groups (for the locked page)
async function lockedGroups(me) {
  try {
    const have = await groupPrefCols();
    const cleared = have.cleared_upto ? "COALESCE(p.cleared_upto, 0)" : "0";
    const muted = have.muted ? "COALESCE(p.muted, 0)" : "0";
    const [rows] = await db.query(
      `SELECT g.id, g.name, g.avatar_url, g.created_at,
        ${muted} AS muted,
        lm.id AS last_id,
        CASE WHEN lm.deleted = 1 THEN '🚫 This message was deleted' WHEN lm.media_type = 'video' AND lm.text = '' THEN '🎥 Video' WHEN lm.media_type = 'audio' AND lm.text = '' THEN '🎤 Voice message' WHEN lm.media_name LIKE 'fp1:%' AND lm.text = '' THEN '📷 Photo' WHEN lm.media_type = 'file' AND lm.text = '' THEN CONCAT('📎 ', COALESCE(IF(lm.media_name LIKE 'fk1:%', SUBSTRING(lm.media_name, LOCATE(':', lm.media_name, 5) + 1), lm.media_name), 'File')) WHEN lm.image_url IS NOT NULL AND lm.text = '' THEN '📷 Photo' ELSE lm.text END AS last_text,
        lm.created_at AS last_time,
        lm.sender_id AS last_sender,
        lu.username AS last_sender_name,
        (SELECT COUNT(*) FROM group_messages gm
          WHERE gm.group_id = g.id AND gm.sender_id <> ? AND gm.deleted = 0 AND gm.is_system = 0
            AND gm.id >= COALESCE(m.visible_from, 0) AND gm.id > ${cleared}
            AND NOT EXISTS (SELECT 1 FROM group_receipts r WHERE r.message_id = gm.id AND r.user_id = ? AND r.read_at IS NOT NULL)
            AND NOT EXISTS (SELECT 1 FROM group_message_hidden h WHERE h.message_id = gm.id AND h.user_id = ?)) AS unread
       FROM chat_groups g
       JOIN group_members m ON m.group_id = g.id AND m.user_id = ?
       JOIN group_prefs p ON p.group_id = g.id AND p.user_id = ? AND p.locked = 1
                    LEFT JOIN (
         SELECT gm2.group_id, MAX(gm2.id) AS mid
         FROM group_messages gm2
         LEFT JOIN group_message_hidden h2 ON h2.message_id = gm2.id AND h2.user_id = ?
         WHERE h2.message_id IS NULL
         GROUP BY gm2.group_id
       ) lmx ON lmx.group_id = g.id
       LEFT JOIN group_messages lm ON lm.id = lmx.mid
         AND lm.id >= COALESCE(m.visible_from, 0) AND lm.id > ${cleared}
       LEFT JOIN users lu ON lu.id = lm.sender_id`,
      [me, me, me, me, me, me]
    );
    rows.sort(function (a, b) {
      return new Date(b.last_time || b.created_at) - new Date(a.last_time || a.created_at);
    });
    return rows;
  } catch (e) {
    console.error("Could not load locked groups", e);
    return [];
  }
}

// Indexes so the database finds messages without reading all of them
let indexReady = null;
function chatIndexes() {
  if (!indexReady) indexReady = (async function () {
    for (const sql of [
      "ALTER TABLE messages ADD INDEX idx_msg_last (chat_id, created_at)",
      "ALTER TABLE messages ADD INDEX idx_msg_deliv (delivered, sender_id)"
    ]) {
      try { await db.query(sql); }
      catch (e) { if (e.code !== "ER_DUP_KEYNAME") console.error("index:", e.message); }
    }
  })();
  return indexReady;
}

// My chats list (unread, last message, ticks info, pin, mute)
async function sendChatList(req, res, locked) {
  try {
    const me = req.user.id;
    const [mp] = await db.query("SELECT priv_receipts FROM users WHERE id = ?", [me]);
    const myReceipts = mp.length ? Number(mp[0].priv_receipts) === 1 : true;

    await chatIndexes();
    const [mine] = await db.query("SELECT id FROM chats WHERE user1_id = ? OR user2_id = ?", [me, me]);
    // Read only the newest message of each chat, not every old message
    const lastSql = mine.map(function (c) {
      return `(SELECT m2.chat_id, m2.id AS mid FROM messages m2
         LEFT JOIN message_hidden h ON h.message_id = m2.id AND h.user_id = ${Number(me)}
         WHERE m2.chat_id = ${Number(c.id)} AND h.message_id IS NULL AND NOT (m2.bc_hidden = 1 AND m2.sender_id = ${Number(me)})
         ORDER BY m2.created_at DESC, m2.id DESC LIMIT 1)`;
    }).join(" UNION ALL ") || "SELECT 0 AS chat_id, 0 AS mid";

    let [rows] = await db.query(
      `SELECT c.id, c.created_at, u.id AS other_id, u.username AS other_username, COALESCE(NULLIF(p.nickname, ''), u.username) AS other_name, u.avatar_url AS other_avatar,
        u.priv_photo AS other_photo_on,
        u.priv_receipts AS other_receipts_on,
        COALESCE(p.pinned, 0) AS pinned,
        COALESCE(p.muted, 0) AS muted,
                COALESCE(p.archived, 0) AS archived,
                        COALESCE(p.disap_secs, 0) AS disap_secs,
        lm.id AS last_id,
       CASE WHEN lm.deleted = 1 THEN '🚫 This message was deleted' WHEN lm.media_type = 'video' AND lm.text = '' THEN '🎥 Video' WHEN lm.media_type = 'audio' AND lm.text = '' THEN '🎤 Voice message' WHEN lm.media_name LIKE 'fp1:%' AND lm.text = '' THEN '📷 Photo' WHEN lm.media_type = 'file' AND lm.text = '' AND lm.media_name LIKE 'e2e1.%' THEN lm.media_name WHEN lm.media_type = 'file' AND lm.text = '' THEN CONCAT('📎 ', COALESCE(IF(lm.media_name LIKE 'fk1:%', SUBSTRING(lm.media_name, LOCATE(':', lm.media_name, 5) + 1), lm.media_name), 'File')) WHEN lm.image_url IS NOT NULL AND lm.text = '' THEN '📷 Photo' ELSE lm.text END AS last_text,
        lm.created_at AS last_time,
        lm.sender_id AS last_sender,
        lm.seen AS last_read,
        lm.delivered AS last_delivered
       FROM chats c
       JOIN users u ON u.id = IF(c.user1_id = ?, c.user2_id, c.user1_id)
       LEFT JOIN chat_prefs p ON p.chat_id = c.id AND p.user_id = ?
       LEFT JOIN (${lastSql}) lmx ON lmx.chat_id = c.id
       LEFT JOIN messages lm ON lm.id = lmx.mid
       WHERE (c.user1_id = ? OR c.user2_id = ?)
                 AND (COALESCE(p.cleared_upto, 0) = 0 OR (lm.id IS NOT NULL AND lm.id > p.cleared_upto))
         AND COALESCE(p.locked, 0) = ?`,
      [me, me, me, me, locked]
    );

    // A chat that has only my hidden broadcast messages stays out of the list
    const empty = rows.filter(function (r) { return !r.last_id; }).map(function (r) { return r.id; });
    if (empty.length) {
      const [bc] = await db.query("SELECT DISTINCT chat_id FROM messages WHERE chat_id IN (?) AND bc_hidden = 1 AND sender_id = ?", [empty, me]);
      const skip = new Set(bc.map(function (x) { return Number(x.chat_id); }));
      rows = rows.filter(function (r) { return r.last_id || !skip.has(Number(r.id)); });
    }

    // Unread numbers for all chats in one small query
    const unread = {};
    if (rows.length) {
      const [u] = await db.query(
        `SELECT m.chat_id, COUNT(*) AS n FROM messages m
         LEFT JOIN chat_prefs p ON p.chat_id = m.chat_id AND p.user_id = ?
         WHERE m.chat_id IN (?) AND m.seen = 0 AND m.sender_id <> ? AND m.id > COALESCE(p.cleared_upto, 0)
         GROUP BY m.chat_id`,
        [me, rows.map(function (r) { return r.id; }), me]
      );
      u.forEach(function (x) { unread[x.chat_id] = Number(x.n); });
    }
    rows.forEach(function (r) { r.unread = unread[r.id] || 0; });

    // Privacy: hide the other person's photo, and hide blue ticks if either side turned receipts off
    rows.forEach(function (r) {
          if (Number(r.other_id) === me) r.other_name = "You (Message yourself)";
      if (Number(r.other_photo_on) !== 1 && Number(r.other_id) !== me) r.other_avatar = null;
      const otherReceipts = Number(r.other_receipts_on) === 1;
      if (Number(r.last_sender) === me && (!myReceipts || !otherReceipts)) {
        r.last_read = 0;
      }
      delete r.other_photo_on;
      delete r.other_receipts_on;
    });

    rows.sort(function (a, b) {
      if (Number(b.pinned) !== Number(a.pinned)) return Number(b.pinned) - Number(a.pinned);
      return new Date(b.last_time || b.created_at) - new Date(a.last_time || a.created_at);
    });
    const out = { ok: true, chats: rows };
    if (Number(locked) === 1) out.groups = await lockedGroups(me);
    res.json(out);
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
}

// Normal list: locked chats are never shown here
router.get("/", async function (req, res) {
  try {
    const me = req.user.id;
    await db.query(
      "INSERT INTO chats (user1_id, user2_id) SELECT ?, ? FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM chats WHERE user1_id = ? AND user2_id = ?)",
      [me, me, me, me]
    );
  } catch (e) { console.error(e); }
  return sendChatList(req, res, 0);
});

// All my call lines from all chats (for the Calls page). Locked chats are skipped.
router.get("/calls", async function (req, res) {
  try {
    const me = req.user.id;
    const [rows] = await db.query(
      `SELECT m.id, m.chat_id, m.sender_id, m.text, m.created_at,
              u.id AS other_id,
              COALESCE(NULLIF(p.nickname, ''), u.username) AS other_name,
              IF(u.priv_photo = 1, u.avatar_url, NULL) AS other_avatar
       FROM messages m
       JOIN chats c ON c.id = m.chat_id
       JOIN users u ON u.id = IF(c.user1_id = ?, c.user2_id, c.user1_id)
       LEFT JOIN chat_prefs p ON p.chat_id = c.id AND p.user_id = ?
       WHERE (c.user1_id = ? OR c.user2_id = ?)
         AND m.deleted = 0 AND m.auto_reply = 0
         AND m.id > COALESCE(p.cleared_upto, 0)
         AND COALESCE(p.locked, 0) = 0
         AND (m.text IN ('Missed voice call', 'Missed video call', 'Declined call')
              OR m.text LIKE ? OR m.text LIKE ?)
         AND NOT EXISTS (SELECT 1 FROM message_hidden h WHERE h.message_id = m.id AND h.user_id = ?)
       ORDER BY m.created_at DESC, m.id DESC
       LIMIT 200`,
      [me, me, me, me, "\uD83C\uDFA5 Video call %", "\uD83D\uDCDE Voice call %", me]
    );
      res.json({ calls: rows });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

// My call lines (optionally only some ids). Locked chats are skipped.
async function myCallLines(me, ids) {
  const params = [me, me, me, "\uD83C\uDFA5 Video call %", "\uD83D\uDCDE Voice call %"];
  let sql =
    `SELECT m.id, m.chat_id FROM messages m
     JOIN chats c ON c.id = m.chat_id
     LEFT JOIN chat_prefs p ON p.chat_id = c.id AND p.user_id = ?
     WHERE (c.user1_id = ? OR c.user2_id = ?)
       AND m.deleted = 0 AND m.auto_reply = 0
       AND COALESCE(p.locked, 0) = 0
       AND (m.text IN ('Missed voice call', 'Missed video call', 'Declined call')
            OR m.text LIKE ? OR m.text LIKE ?)`;
  if (ids) {
    sql += " AND m.id IN (?)";
    params.push(ids);
  }
  sql += " LIMIT 5000";
  const [rows] = await db.query(sql, params);
  return rows;
}

// Hide these call lines for me only (they vanish from Calls and from the chat)
async function hideCallLines(req, me, rows) {
  if (!rows.length) return 0;
  await db.query(
    "INSERT IGNORE INTO message_hidden (message_id, user_id) VALUES ?",
    [rows.map(function (r) { return [Number(r.id), me]; })]
  );
  const io = req.app.get("io");
  if (io) {
    const byChat = {};
    rows.forEach(function (r) {
      const k = Number(r.chat_id);
      if (!byChat[k]) byChat[k] = [];
      byChat[k].push(Number(r.id));
    });
    Object.keys(byChat).forEach(function (k) {
      io.to("user:" + me).emit("messages_deleted", {
        chat_id: Number(k),
        ids: byChat[k],
        for_all: false
      });
    });
  }
  return rows.length;
}

// Delete the selected calls (only for me)
router.post("/calls/delete", async function (req, res) {
  try {
    const me = req.user.id;
    const ids = (Array.isArray(req.body && req.body.ids) ? req.body.ids : [])
      .map(Number).filter(function (x) { return x > 0; }).slice(0, 200);
    if (ids.length === 0) return res.status(400).json({ error: "Nothing selected" });
    const rows = await myCallLines(me, ids);
    const n = await hideCallLines(req, me, rows);
    res.json({ ok: true, deleted: n });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

// Clear all my call history (only for me)
router.post("/calls/delete-all", async function (req, res) {
  try {
    const me = req.user.id;
    const rows = await myCallLines(me, null);
    const n = await hideCallLines(req, me, rows);
    res.json({ ok: true, deleted: n });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});
/* ---------- Hide and lock ---------- */

// Does the code match one of my chat names? (not allowed, it would clash with search)
async function codeClashes(me, code) {
  const [rows] = await db.query(
    `SELECT u.username, p.nickname FROM chats c
     JOIN users u ON u.id = IF(c.user1_id = ?, c.user2_id, c.user1_id)
     LEFT JOIN chat_prefs p ON p.chat_id = c.id AND p.user_id = ?
     WHERE c.user1_id = ? OR c.user2_id = ?`,
    [me, me, me, me]
  );
  const low = code.toLowerCase();
  const chatClash = rows.some(function (r) {
    return String(r.username).toLowerCase() === low ||
      String(r.nickname || "").toLowerCase() === low;
  });
  if (chatClash) return true;

  // GROUPS: a group name I am in would clash too (search opens a group by its exact name)
  const [gr] = await db.query(
    `SELECT g.name FROM chat_groups g
     JOIN group_members m ON m.group_id = g.id AND m.user_id = ?`,
    [me]
  );
  return gr.some(function (r) {
    return String(r.name || "").toLowerCase() === low;
  });
}

// Is this the right secret code for this user?
async function codeIsRight(me, code) {
  if (!code) return false;
  const [rows] = await db.query("SELECT code_hash FROM chat_lock_codes WHERE user_id = ?", [me]);
  if (rows.length === 0) return false;
  return bcrypt.compare(code, rows[0].code_hash);
}

// Has the user created a secret code yet?
router.get("/lock/status", async (req, res) => {
  try {
    const [rows] = await db.query("SELECT 1 FROM chat_lock_codes WHERE user_id = ?", [req.user.id]);
    res.json({ hasCode: rows.length > 0 });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

// Create the secret code, or change it (changing needs the old code)
router.post("/lock/set", async (req, res) => {
  try {
    const me = req.user.id;
    const code = String((req.body && req.body.code) || "").trim();
    const oldCode = String((req.body && req.body.oldCode) || "").trim();
    if (code.length < 4 || code.length > 30) {
      return res.status(400).json({ error: "Secret code must be 4 to 30 characters" });
    }
    const [have] = await db.query("SELECT 1 FROM chat_lock_codes WHERE user_id = ?", [me]);
    if (have.length > 0 && !(await codeIsRight(me, oldCode))) {
      return res.status(400).json({ error: "Old secret code is wrong" });
    }
    if (await codeClashes(me, code)) {
      return res.status(400).json({ error: "Choose a code that is not one of your chat names" });
    }
    const hash = await bcrypt.hash(code, 10);
    await db.query(
      "INSERT INTO chat_lock_codes (user_id, code_hash) VALUES (?, ?) " +
      "ON DUPLICATE KEY UPDATE code_hash = VALUES(code_hash)",
      [me, hash]
    );
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

// Open the locked page: right code gives the locked chats, wrong code gives { ok: false }
// (no error and no blocking, so it looks like a normal search)
router.post("/lock/open", async (req, res) => {
  try {
    const code = String((req.body && req.body.code) || "").trim();
    if (!(await codeIsRight(req.user.id, code))) return res.json({ ok: false });
    return sendChatList(req, res, 1);
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

// Unlock one or many chats or groups (from the locked page)
router.post("/lock/unlock", async (req, res) => {
  try {
    const me = req.user.id;
    const code = String((req.body && req.body.code) || "").trim();
    if (!(await codeIsRight(me, code))) return res.status(403).json({ error: "Not allowed" });
    const ids = (Array.isArray(req.body.ids) ? req.body.ids : [])
      .map(Number).filter(function (x) { return x > 0; }).slice(0, 200);
    const gids = (Array.isArray(req.body.groupIds) ? req.body.groupIds : [])
      .map(Number).filter(function (x) { return x > 0; }).slice(0, 200);
    if (ids.length === 0 && gids.length === 0) return res.status(400).json({ error: "Nothing selected" });
    if (ids.length > 0) {
      await db.query(
        "UPDATE chat_prefs SET locked = 0 WHERE user_id = ? AND chat_id IN (?)",
        [me, ids]
      );
    }
    if (gids.length > 0) {
      await db.query(
        "UPDATE group_prefs SET locked = 0 WHERE user_id = ? AND group_id IN (?)",
        [me, gids]
      );
    }
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

// Hide and lock one chat (from the 3 dots menu inside the chat)
router.post("/:id/lock", async (req, res) => {
  try {
    const me = req.user.id;
    const chatId = Number(req.params.id);
    const chat = await memberChat(me, chatId);
    if (!chat) return res.status(404).json({ error: "Chat not found" });
    const [have] = await db.query("SELECT 1 FROM chat_lock_codes WHERE user_id = ?", [me]);
    if (have.length === 0) return res.status(400).json({ error: "Create a secret code first" });
    await db.query("INSERT IGNORE INTO chat_prefs (chat_id, user_id) VALUES (?, ?)", [chatId, me]);
    await db.query(
      "UPDATE chat_prefs SET locked = 1, pinned = 0 WHERE chat_id = ? AND user_id = ?",
      [chatId, me]
    );
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

// Start a chat by username
router.post("/", async (req, res) => {
  try {
    const me = req.user.id;
    const username = String((req.body && req.body.username) || "").trim();
    if (!username) {
      return res.status(400).json({ error: "Enter a username" });
    }

    const digits = username.replace(/[\s\-]/g, "").replace(/^(\+91|91|0)(?=[6-9][0-9]{9}$)/, "");
    let users = [];
    if (/^[6-9][0-9]{9}$/.test(digits)) {
      [users] = await db.query("SELECT id, username FROM users WHERE mobile = ?", [digits]);
    }
    if (users.length === 0) {
      [users] = await db.query("SELECT id, username FROM users WHERE username = ?", [username]);
    }
    if (users.length === 0) {
      return res.status(404).json({ error: "User not found" });
    }
    const other = users[0];
    if (other.id === me) {
      return res.status(400).json({ error: "You cannot chat with yourself" });
    }

    const u1 = Math.min(me, other.id);
    const u2 = Math.max(me, other.id);

    const [found] = await db.query(
      "SELECT id FROM chats WHERE user1_id = ? AND user2_id = ?",
      [u1, u2]
    );
       let chatId;
    if (found.length > 0) {
      const [lk] = await db.query(
        "SELECT 1 FROM chat_prefs WHERE chat_id = ? AND user_id = ? AND locked = 1",
        [found[0].id, me]
      );
      if (lk.length > 0) {
        return res.status(404).json({ error: "User not found" });
      }
      chatId = found[0].id;
    } else {
      const [result] = await db.query(
        "INSERT INTO chats (user1_id, user2_id) VALUES (?, ?)",
        [u1, u2]
      );
      chatId = result.insertId;
    }
    res.json({ chatId: chatId, name: other.username });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

// Pin / mute a chat (only for me)
router.post("/:id/prefs", async (req, res) => {
  try {
    const me = req.user.id;
    const chatId = Number(req.params.id);
    const chat = await memberChat(me, chatId);
    if (!chat) return res.status(404).json({ error: "Chat not found" });

    await db.query(
      "INSERT IGNORE INTO chat_prefs (chat_id, user_id) VALUES (?, ?)",
      [chatId, me]
    );

    const body = req.body || {};
    if (typeof body.pinned === "boolean") {
      await db.query(
        "UPDATE chat_prefs SET pinned = ? WHERE chat_id = ? AND user_id = ?",
        [body.pinned ? 1 : 0, chatId, me]
      );
    }
    if (typeof body.muted === "boolean") {
      await db.query(
        "UPDATE chat_prefs SET muted = ? WHERE chat_id = ? AND user_id = ?",
        [body.muted ? 1 : 0, chatId, me]
      );
    }
        if (typeof body.archived === "boolean") {
      const ar = body.archived ? 1 : 0;
      await db.query(
        "UPDATE chat_prefs SET archived = ?, pinned = IF(? = 1, 0, pinned) WHERE chat_id = ? AND user_id = ?",
        [ar, ar, chatId, me]
      );
    }
    if (typeof body.nickname === "string") {
      const nn = body.nickname.trim().slice(0, 50);
      await db.query(
        "UPDATE chat_prefs SET nickname = ? WHERE chat_id = ? AND user_id = ?",
        [nn || null, chatId, me]
      );
      const oid = chat.user1_id === me ? chat.user2_id : chat.user1_id;
      const [ou] = await db.query("SELECT username FROM users WHERE id = ?", [oid]);
      return res.json({ ok: true, name: nn || (ou.length ? ou[0].username : "Chat") });
    }
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});
// ---------- Disappearing messages (only for me) ----------
const DISAP_OK = [0, 86400, 604800, 7776000];

router.get("/:id/disappear", async (req, res) => {
  try {
    const me = req.user.id;
    const chatId = Number(req.params.id);
    const chat = await memberChat(me, chatId);
    if (!chat) return res.status(404).json({ error: "Chat not found" });
    const [r] = await db.query("SELECT disap_secs FROM chat_prefs WHERE chat_id = ? AND user_id = ?", [chatId, me]);
    res.json({ secs: r.length ? Number(r[0].disap_secs) || 0 : 0 });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

router.post("/:id/disappear", async (req, res) => {
  try {
    const me = req.user.id;
    const chatId = Number(req.params.id);
    const chat = await memberChat(me, chatId);
    if (!chat) return res.status(404).json({ error: "Chat not found" });
    const secs = Number(req.body && req.body.secs);
    if (DISAP_OK.indexOf(secs) < 0) return res.status(400).json({ error: "Invalid time" });
    await db.query("INSERT IGNORE INTO chat_prefs (chat_id, user_id) VALUES (?, ?)", [chatId, me]);
    const [cur] = await db.query("SELECT disap_secs FROM chat_prefs WHERE chat_id = ? AND user_id = ?", [chatId, me]);
    if (cur.length && Number(cur[0].disap_secs) === secs) return res.json({ ok: true, secs: secs });
    const [mx] = await db.query("SELECT COALESCE(MAX(id), 0) AS mx FROM messages WHERE chat_id = ?", [chatId]);
    await db.query(
      "UPDATE chat_prefs SET disap_secs = ?, disap_from = ? WHERE chat_id = ? AND user_id = ?",
      [secs, Number(mx[0].mx), chatId, me]
    );
    res.json({ ok: true, secs: secs });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});
// Delete chat (clears the messages only for me)
router.post("/:id/clear", async (req, res) => {
  try {
    const me = req.user.id;
    const chatId = Number(req.params.id);
    const chat = await memberChat(me, chatId);
    if (!chat) return res.status(404).json({ error: "Chat not found" });

    const [mx] = await db.query(
      "SELECT COALESCE(MAX(id), 0) AS mx FROM messages WHERE chat_id = ?",
      [chatId]
    );

    await db.query(
      "INSERT IGNORE INTO chat_prefs (chat_id, user_id) VALUES (?, ?)",
      [chatId, me]
    );
    await db.query(
      "UPDATE chat_prefs SET cleared_upto = ?, pinned = 0 WHERE chat_id = ? AND user_id = ?",
      [Number(mx[0].mx), chatId, me]
    );
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

// Messages of one chat.
//  - no params: last 200
//  - ?before=ID: 100 older messages than ID
//  - ?before=ID&from=ISO_DATE: all messages from that date up to ID (for the calendar jump)
router.get("/:id/messages", async (req, res) => {
  try {
    const me = req.user.id;
    const chatId = Number(req.params.id);

    const c = await memberChat(me, chatId);
    if (!c) {
      return res.status(404).json({ error: "Chat not found" });
    }

    const otherId = c.user1_id === me ? c.user2_id : c.user1_id;
    const [o] = await db.query(
      "SELECT username, avatar_url, priv_photo, priv_receipts FROM users WHERE id = ?",
      [otherId]
    );
    const [mp] = await db.query("SELECT priv_receipts FROM users WHERE id = ?", [me]);
    const myReceipts = mp.length ? Number(mp[0].priv_receipts) === 1 : true;
    const otherReceipts = o.length ? Number(o[0].priv_receipts) === 1 : true;
    const hideTicks = !myReceipts || !otherReceipts;
    const otherPhotoOn = o.length ? Number(o[0].priv_photo) === 1 : true;

    const [pr] = await db.query(
      "SELECT cleared_upto, nickname FROM chat_prefs WHERE chat_id = ? AND user_id = ?",
      [chatId, me]
    );
    const cleared = pr.length ? Number(pr[0].cleared_upto) : 0;
    const search = String(req.query.search || "").trim().slice(0, 100);
    if (search) {
      const like = "%" + search.replace(/[\\%_]/g, "\\$&") + "%";
      const [sm] = await db.query(
        `SELECT m.id, m.created_at FROM messages m
         WHERE m.chat_id = ? AND m.id > ? AND m.deleted = 0 AND LOWER(m.text) LIKE LOWER(?)
           AND NOT EXISTS (SELECT 1 FROM message_hidden h WHERE h.message_id = m.id AND h.user_id = ?)
                  ORDER BY m.created_at DESC, m.id DESC LIMIT 500`,
        [chatId, cleared, like, me]
      );
      return res.json({ matches: sm });
    }
    const before = Number(req.query.before) || 0;
    const from = req.query.from ? new Date(String(req.query.from)) : null;
    if (req.query.first && from && !isNaN(from.getTime())) {
      const [f] = await db.query(
        `SELECT m.id, m.created_at FROM messages m
         WHERE m.chat_id = ? AND m.id > ? AND m.created_at >= ?
           AND NOT EXISTS (SELECT 1 FROM message_hidden h WHERE h.message_id = m.id AND h.user_id = ?)
         ORDER BY m.created_at ASC, m.id ASC LIMIT 1`,
        [chatId, cleared, from, me]
      );
      return res.json({ first: f.length ? f[0] : null });
    }

    const params = [chatId, cleared, me];
    let cond = "";
    let limit = 200;
        const fwd = Number(req.query.fwd) || 0;
    let dir = "DESC";
    if (fwd) {
      const [fm] = await db.query("SELECT created_at FROM messages WHERE id = ? AND chat_id = ?", [fwd, chatId]);
      if (!fm.length) return res.json({ messages: [], has_older: false, has_newer: false });
      const op = req.query.incl ? ">=" : ">";
      cond += " AND (m.created_at > ? OR (m.created_at = ? AND m.id " + op + " ?))";
      params.push(fm[0].created_at, fm[0].created_at, fwd);
      dir = "ASC";
      limit = 100;
    }
    if (before) {
            const [bm] = await db.query("SELECT created_at FROM messages WHERE id = ? AND chat_id = ?", [before, chatId]);
      if (bm.length) {
        cond += " AND (m.created_at < ? OR (m.created_at = ? AND m.id < ?))";
        params.push(bm[0].created_at, bm[0].created_at, before);
      } else {
        cond += " AND m.id < ?";
        params.push(before);
      }
      if (from && !isNaN(from.getTime())) {
        cond += " AND m.created_at >= ?";
        params.push(from);
        limit = 1000;
      }
    }
    params.push(limit);

        const [msgs] = await db.query(
      `SELECT * FROM (
         SELECT m.id, m.sender_id, m.text, m.seen, m.delivered, m.created_at,
                m.edited, m.deleted, m.forwarded, m.reply_to, IF(m.view_once = 1, NULL, m.image_url) AS image_url, IF(m.view_once = 1, NULL, m.media_url) AS media_url, m.media_type, IF(m.view_once = 1, NULL, m.media_name) AS media_name, m.view_once, m.once_opened, IF(m.view_once = 1, IF(m.media_type IS NULL, 'image', m.media_type), NULL) AS once_kind, m.auto_reply, m.file_removed, m.busy_pic, m.lat, m.lng, m.loc_label, m.poll_id,
             IF(r.lat IS NOT NULL, '📍 Location', IF(r.poll_id IS NOT NULL, CONCAT('📊 ', LEFT(r.text, 150)), IF(r.image_url IS NOT NULL AND r.text = '', '📷 Photo', IF(r.text LIKE 'e2e1.%', r.text, LEFT(r.text, 200))))) AS reply_text,
                r.sender_id AS reply_sender,
                r.deleted AS reply_deleted
         FROM messages m
         LEFT JOIN messages r ON r.id = m.reply_to
         WHERE m.chat_id = ? AND m.id > ?
           AND NOT EXISTS (
             SELECT 1 FROM message_hidden h WHERE h.message_id = m.id AND h.user_id = ?
           )${cond}
                 ORDER BY m.created_at ${dir}, m.id ${dir} LIMIT ?
       ) t ORDER BY created_at ASC, id ASC`,
      params
    );

    // Privacy: if either side turned read receipts off, my messages never show as seen
    if (hideTicks) {
      msgs.forEach(function (m) {
        if (Number(m.sender_id) === me) m.seen = 0;
      });
    }

    // Are there still older messages?
    let hasOlder = false;
    const ref = msgs.length ? Number(msgs[0].id) : before;
       if (ref) {
      let refAt = msgs.length ? msgs[0].created_at : null;
      if (!refAt) {
        const [rb] = await db.query("SELECT created_at FROM messages WHERE id = ?", [ref]);
        refAt = rb.length ? rb[0].created_at : null;
      }
      const [x] = await db.query(
        `SELECT 1 FROM messages m
         WHERE m.chat_id = ? AND m.id > ?
           AND (m.created_at < ? OR (m.created_at = ? AND m.id < ?))
           AND NOT EXISTS (
             SELECT 1 FROM message_hidden h WHERE h.message_id = m.id AND h.user_id = ?
           )
         LIMIT 1`,
        [chatId, cleared, refAt, refAt, ref, me]
      );
      hasOlder = x.length > 0;
    }
    let hasNewer = false;
    if (fwd && msgs.length) {
      const last = msgs[msgs.length - 1];
      const [nx] = await db.query(
        `SELECT 1 FROM messages m
         WHERE m.chat_id = ?
           AND (m.created_at > ? OR (m.created_at = ? AND m.id > ?))
           AND NOT EXISTS (
             SELECT 1 FROM message_hidden h WHERE h.message_id = m.id AND h.user_id = ?
           )
         LIMIT 1`,
        [chatId, last.created_at, last.created_at, last.id, me]
      );
      hasNewer = nx.length > 0;
    }
    // Reactions of these messages
    if (msgs.length) {
      const ids = msgs.map(function (m) { return Number(m.id); });
      const [rx] = await db.query(
        "SELECT message_id, user_id, emoji FROM message_reactions WHERE message_id IN (?)",
        [ids]
      );
      const map = {};
      rx.forEach(function (r) {
        const k = Number(r.message_id);
        if (!map[k]) map[k] = [];
        map[k].push({ user_id: Number(r.user_id), emoji: r.emoji });
      });
      msgs.forEach(function (m) {
        m.reactions = map[Number(m.id)] || [];
      });
    }

    // Polls, stars, blocked, pins
    const pollMap = await groupsRoutes.loadPolls("chat",
      msgs.filter(function (m) { return m.poll_id; }).map(function (m) { return Number(m.id); }));
    msgs.forEach(function (m) { m.poll = pollMap[Number(m.id)] || null; });
    let starredIds = [];
    if (msgs.length) {
      const [st] = await db.query(
        "SELECT message_id FROM chat_stars WHERE user_id = ? AND message_id IN (?)",
        [me, msgs.map(function (m) { return Number(m.id); })]
      );
      starredIds = st.map(function (x) { return Number(x.message_id); });
    }
    const [bl] = await db.query("SELECT 1 FROM user_blocks WHERE blocker_id = ? AND blocked_id = ?", [me, otherId]);

    res.json({
      me: me,
      other_id: otherId,
          name: otherId === me ? "You" : ((pr.length && pr[0].nickname) ? pr[0].nickname : (o.length ? o[0].username : "Chat")),
      other_avatar: (o.length && (otherPhotoOn || otherId === me)) ? o[0].avatar_url : null,
      messages: msgs,
      has_older: hasOlder,
            has_newer: hasNewer,
      blocked: bl.length > 0,
      starred: starredIds,
      pins: await getChatPins(chatId, me, cleared)
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

// My profile photo
router.get("/me", async (req, res) => {
  try {
    const [r] = await db.query("SELECT avatar_url FROM users WHERE id = ?", [req.user.id]);
    res.json({ avatar_url: r.length ? r[0].avatar_url : null });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

// Change my own name
router.post("/me/name", async (req, res) => {
  try {
    const name = String((req.body && req.body.name) || "").trim().replace(/\s+/g, " ");
    if (name.length < 2 || name.length > 30) {
      return res.status(400).json({ error: "Name must be 2 to 30 characters" });
    }
    if (!/^[A-Za-z0-9_ ]+$/.test(name)) {
      return res.status(400).json({ error: "Use only letters, numbers, underscore and space" });
    }
    if (/^[6-9][0-9]{9}$/.test(name.replace(/ /g, ""))) {
      return res.status(400).json({ error: "Name cannot look like a mobile number" });
    }
    const [dup] = await db.query("SELECT id FROM users WHERE username = ? AND id <> ?", [name, req.user.id]);
    if (dup.length > 0) return res.status(400).json({ error: "This name is already taken" });
    await db.query("UPDATE users SET username = ? WHERE id = ?", [name, req.user.id]);
    res.json({ ok: true, name: name });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

router.post("/me/avatar", async (req, res) => {
  try {
    const url = String((req.body && req.body.url) || "").trim();
    if (url && url.indexOf("https://res.cloudinary.com/t2npjdqf/") !== 0) {
      return res.status(400).json({ error: "Invalid image" });
    }
    await db.query("UPDATE users SET avatar_url = ? WHERE id = ?", [url || null, req.user.id]);
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

// ---------- My profile page (About, Status, Cover, Frame, Theme, Song) ----------
const PF_STATUS = ["available", "busy", "studying", "sleeping", "custom", "none"];
const PF_COVERS = ["none", "sunset", "mountain", "flower", "night", "hills", "custom"];
const PF_FRAMES = ["none", "neon", "gold", "flower", "purple", "leaf", "star"];
const PF_THEMES = ["light", "pastel", "dark", "green"];
const PF_CLOUD = "https://res.cloudinary.com/t2npjdqf/";

const PF_PRIV_KEYS = ["about", "status", "song", "cover"];
const PF_PRIV_MODES = ["all", "chats", "none", "some"];
function cleanPriv(v) {
  v = v && typeof v === "object" ? v : {};
  const o = {};
  PF_PRIV_KEYS.forEach(function (k) {
    const x = v[k] && typeof v[k] === "object" ? v[k] : {};
    let m = PF_PRIV_MODES.indexOf(x.m) >= 0 ? x.m : "all";
    let ids = (Array.isArray(x.ids) ? x.ids : []).map(Number).filter(function (n) { return n > 0; }).slice(0, 500);
    ids = Array.from(new Set(ids));
    if (m === "some" && !ids.length) m = "none";
    o[k] = { m: m, ids: m === "some" ? ids : [] };
  });
  return o;
}
// what another person is allowed to see
function viewProfile(p, viewer, owner) {
  if (Number(viewer) === Number(owner)) return p;
  const pv = p.priv || {};
  function ok(k) {
    const x = pv[k] || { m: "all" };
    if (x.m === "none") return false;
    if (x.m === "some") return (x.ids || []).indexOf(Number(viewer)) >= 0;
    return true;
  }
   if (!ok("about") && !ok("status") && !ok("song") && !ok("cover")) return null;
  const o = Object.assign({}, p);
  if (!ok("about")) o.about = "";
  if (!ok("status")) { o.status = "none"; o.status_text = ""; }
  if (!ok("song")) { o.song_url = ""; o.song_name = ""; }
  if (!ok("cover")) { o.cover = "none"; o.cover_url = ""; o.frame = "none"; }
  delete o.priv;
  return o;
}

function cleanProfile(p) {
  p = p && typeof p === "object" ? p : {};
  const out = {
    about: String(p.about || "").trim().replace(/\s+/g, " ").slice(0, 80),
    status: PF_STATUS.indexOf(p.status) >= 0 ? p.status : "available",
    cover: PF_COVERS.indexOf(p.cover) >= 0 ? p.cover : "none",
    cover_url: "",
    frame: PF_FRAMES.indexOf(p.frame) >= 0 ? p.frame : "none",
    theme: PF_THEMES.indexOf(p.theme) >= 0 ? p.theme : "light",
    song_url: "",
    song_name: ""
  };
  out.priv = cleanPriv(p.priv);
  const cu = typeof p.cover_url === "string" ? p.cover_url.trim() : "";
  if (cu && cu.length <= 500 && cu.indexOf(PF_CLOUD) === 0) out.cover_url = cu;
  if (out.cover === "custom" && !out.cover_url) out.cover = "none";
  out.status_text = String(p.status_text || "").trim().replace(/\s+/g, " ").slice(0, 30);
  if (out.status === "custom" && !out.status_text) out.status = "available";
  const su = typeof p.song_url === "string" ? p.song_url.trim() : "";
  if (su && su.length <= 500 && su.indexOf(PF_CLOUD) === 0) {
    out.song_url = su;
    out.song_name = String(p.song_name || "").trim().slice(0, 60);
  }
  return out;
}

function readProfile(v) {
  try { return cleanProfile(v ? JSON.parse(v) : null); } catch (e) { return cleanProfile(null); }
}

router.get("/me/profile", async (req, res) => {
  try {
      const [r] = await db.query("SELECT username, mobile, email, avatar_url, profile_cfg FROM users WHERE id = ?", [req.user.id]);
    if (!r.length) return res.status(404).json({ error: "User not found" });
    res.json({
      username: r[0].username,
      mobile: r[0].mobile || "",
      email: r[0].email || "",
      avatar_url: r[0].avatar_url || null,
      profile: readProfile(r[0].profile_cfg)
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

router.post("/me/profile", async (req, res) => {
  try {
    const p = cleanProfile(req.body && req.body.profile);
    await db.query("UPDATE users SET profile_cfg = ? WHERE id = ?", [JSON.stringify(p), req.user.id]);
    res.json({ ok: true, profile: p });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

// The other person's profile (only for a chat I am in)
router.get("/:id/profile", async (req, res) => {
  try {
    const me = req.user.id;
    const chat = await memberChat(me, Number(req.params.id));
    if (!chat) return res.status(404).json({ error: "Chat not found" });
    const otherId = chat.user1_id === me ? chat.user2_id : chat.user1_id;
    const [r] = await db.query("SELECT avatar_url, priv_photo, profile_cfg FROM users WHERE id = ?", [otherId]);
    if (!r.length) return res.status(404).json({ error: "User not found" });
    const photoOn = Number(r[0].priv_photo) === 1 || otherId === me;
    res.json({
      avatar_url: photoOn ? r[0].avatar_url || null : null,
         profile: r[0].profile_cfg ? viewProfile(readProfile(r[0].profile_cfg), me, otherId) : null
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

// ---------- Privacy settings (blue ticks, last seen, typing, profile photo) ----------
// The page uses short names: receipts, lastseen, typing, photo.
// The database columns are priv_receipts, priv_lastseen, priv_typing, priv_photo.
const PRIV_MAP = {
  receipts: "priv_receipts",
  lastseen: "priv_lastseen",
  typing: "priv_typing",
  photo: "priv_photo"
};

router.get("/me/privacy", async (req, res) => {
  try {
    const [r] = await db.query(
      "SELECT priv_receipts, priv_lastseen, priv_typing, priv_photo FROM users WHERE id = ?",
      [req.user.id]
    );
    const u = r.length ? r[0] : {};
    res.json({
      receipts: Number(u.priv_receipts) !== 0,
           lastseen: Number(u.priv_lastseen) === 1,
      ls: Number(u.priv_lastseen),
      typing: Number(u.priv_typing) !== 0,
      photo: Number(u.priv_photo) !== 0
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

router.post("/me/privacy", async (req, res) => {
  try {
    const body = req.body || {};
    const sets = [];
    const vals = [];
    Object.keys(PRIV_MAP).forEach(function (k) {
      let v = body[k];
      if (v === undefined || v === null) v = body[PRIV_MAP[k]];
      if (v !== undefined && v !== null) {
        const on = v === true || v === 1 || v === "1";
        sets.push(PRIV_MAP[k] + " = ?");
        vals.push(on ? 1 : 0);
      }
    });
        if (body.ls !== undefined && body.ls !== null) {
      const n = Number(body.ls);
      if (n === 0 || n === 1 || n === 2) {
        sets.push("priv_lastseen = ?");
        vals.push(n);
      }
    }
    if (sets.length === 0) return res.status(400).json({ error: "Nothing to save" });
    vals.push(req.user.id);
    await db.query("UPDATE users SET " + sets.join(", ") + " WHERE id = ?", vals);
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});
// ---------- Appearance (theme, font, size, bubbles, wallpaper) ----------
const AP_THEMES = ["light", "dark", "midnight", "ocean", "sunset", "lavender", "rose", "coffee", "aurora", "sunrise", "lagoon", "forest"];
const AP_FONTS = ["default", "Arial", "Verdana", "Georgia", "Times New Roman", "Courier New"];
const AP_WALLS = ["None", "Dots", "Lines", "Waves", "custom"];
const AP_PAGES = ["home", "chats", "lock", "locked", "entertainment", "tasks", "settings"];
const AP_CLOUD = "https://res.cloudinary.com/t2npjdqf/";

function cleanAppearance(a) {
  a = a && typeof a === "object" ? a : {};
  const out = {};
  if (AP_THEMES.indexOf(a.theme) >= 0) out.theme = a.theme;
  if (AP_FONTS.indexOf(a.font) >= 0) out.font = a.font;
  const s = Number(a.size);
  if (s >= 12 && s <= 24) out.size = Math.round(s);
  if (a.mode === "all" || a.mode === "contacts") out.mode = a.mode;
  const b = Number(a.bub);
  if (b >= 1 && b <= 8) out.bub = Math.round(b);
  if (AP_WALLS.indexOf(a.wp) >= 0) out.wp = a.wp;
  const c = typeof a.custom === "string" ? a.custom.trim() : "";
  if (c && c.length <= 500 && c.indexOf(AP_CLOUD) === 0) out.custom = c;
  if (out.wp === "custom" && !out.custom) delete out.wp;
  const d = Number(a.dim);
  if (a.dim !== undefined && a.dim !== null && d >= 0 && d <= 60) out.dim = Math.round(d);
  if (Array.isArray(a.pages)) {
    out.pages = AP_PAGES.filter(function (p) { return a.pages.indexOf(p) >= 0; });
  }
  if (a.pg && typeof a.pg === "object") {
    out.pg = {};
    ["theme", "bub", "size", "font", "wp"].forEach(function (k) {
      if (Array.isArray(a.pg[k])) {
        out.pg[k] = AP_PAGES.filter(function (p) { return a.pg[k].indexOf(p) >= 0; });
      }
    });
  }
  return out;
}

function readAppearance(v) {
  try { return v ? cleanAppearance(JSON.parse(v)) : null; } catch (e) { return null; }
}

// My "all chats" look
router.get("/me/appearance", async (req, res) => {
  try {
    const [r] = await db.query("SELECT appearance FROM users WHERE id = ?", [req.user.id]);
    res.json({ appearance: r.length ? readAppearance(r[0].appearance) : null });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

router.post("/me/appearance", async (req, res) => {
  try {
    const a = cleanAppearance(req.body && req.body.appearance);
    await db.query("UPDATE users SET appearance = ? WHERE id = ?", [JSON.stringify(a), req.user.id]);
    // "Also change chats with their own look": remove every chat's own look
    if (req.body && req.body.overrideOwn === true) {
      await db.query("UPDATE chat_prefs SET appearance = NULL WHERE user_id = ?", [req.user.id]);
    }
    res.json({ ok: true, appearance: a });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

// Look for one contact (never for locked chats)
router.get("/:id/appearance", async (req, res) => {
  try {
    const me = req.user.id;
    const chatId = Number(req.params.id);
    const chat = await memberChat(me, chatId);
    if (!chat) return res.status(404).json({ error: "Chat not found" });
    const [r] = await db.query(
      "SELECT appearance, locked FROM chat_prefs WHERE chat_id = ? AND user_id = ?",
      [chatId, me]
    );
    if (!r.length || Number(r[0].locked) === 1) return res.json({ appearance: null });
    res.json({ appearance: readAppearance(r[0].appearance) });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

router.post("/:id/appearance", async (req, res) => {
  try {
    const me = req.user.id;
    const chatId = Number(req.params.id);
    const chat = await memberChat(me, chatId);
    if (!chat) return res.status(404).json({ error: "Chat not found" });
    await db.query("INSERT IGNORE INTO chat_prefs (chat_id, user_id) VALUES (?, ?)", [chatId, me]);
    const [r] = await db.query(
      "SELECT locked FROM chat_prefs WHERE chat_id = ? AND user_id = ?",
      [chatId, me]
    );
    if (r.length && Number(r[0].locked) === 1) {
      return res.status(404).json({ error: "Chat not found" });
    }
    const a = cleanAppearance(req.body && req.body.appearance);
    const val = Object.keys(a).length ? JSON.stringify(a) : null;
    await db.query(
      "UPDATE chat_prefs SET appearance = ? WHERE chat_id = ? AND user_id = ?",
      [val, chatId, me]
    );
    res.json({ ok: true, appearance: val ? a : null });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

// Reset all my looks to default (the "all chats" look and every contact look)
router.post("/me/appearance/reset", async (req, res) => {
  try {
    await db.query("UPDATE users SET appearance = NULL WHERE id = ?", [req.user.id]);
    await db.query("UPDATE chat_prefs SET appearance = NULL WHERE user_id = ?", [req.user.id]);
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

// ---------- Import a WhatsApp chat (text, photos, videos, voice, files) ----------
const importMobileRegex = /^[6-9][0-9]{9}$/;
const CLOUD_PREFIX = "https://res.cloudinary.com/t2npjdqf/";

async function findByMobile(me, mobile) {
  if (!importMobileRegex.test(mobile)) return { error: "Enter a 10-digit mobile number" };
  const [u] = await db.query("SELECT id, username FROM users WHERE mobile = ?", [mobile]);
  if (u.length === 0) return { error: "No user with this number", code: 404 };
  if (u[0].id === me) return { error: "This is your own number" };
  return { user: u[0] };
}

router.post("/import-check", async (req, res) => {
  try {
    const r = await findByMobile(req.user.id, String((req.body && req.body.mobile) || "").trim());
    if (r.error) return res.status(r.code || 400).json({ error: r.error });
    res.json({ name: r.user.username });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

router.post("/import", async (req, res) => {
  try {
    const me = req.user.id;
    const body = req.body || {};
    const r = await findByMobile(me, String(body.mobile || "").trim());
    if (r.error) return res.status(r.code || 400).json({ error: r.error });
    const other = r.user.id;
    const u1 = Math.min(me, other);
    const u2 = Math.max(me, other);

    let chatId;
    const [found] = await db.query("SELECT id FROM chats WHERE user1_id = ? AND user2_id = ?", [u1, u2]);
    if (found.length) {
      chatId = found[0].id;
    } else {
      const [ins] = await db.query("INSERT INTO chats (user1_id, user2_id) VALUES (?, ?)", [u1, u2]);
      chatId = ins.insertId;
    }

    const list = Array.isArray(body.messages) ? body.messages.slice(0, 500) : [];
    const rows = [];
    list.forEach(function (m) {
      if (!m) return;
      const text = String(m.text || "").slice(0, 4000);
      const at = new Date(String(m.at || ""));
      if (isNaN(at.getTime())) return;
      let image = String(m.image || "").slice(0, 500);
      if (image.indexOf(CLOUD_PREFIX) !== 0) image = "";
      let mu = "", mt = "";
      const md = m.media;
      if (md && typeof md.url === "string" && md.url.indexOf(CLOUD_PREFIX) === 0 &&
          ["video", "audio", "file"].indexOf(md.type) >= 0) {
        mu = md.url.slice(0, 500);
        mt = md.type;
      }
      if (!text && !image && !mu) return;
      rows.push({
        sender: m.mine ? me : other,
        text: text,
        at: at,
        image: image || null,
        mu: mu || null,
        mt: mt || null,
        mn: (image || mu) ? String(m.name || "").slice(0, 200) : ""
      });
    });
    if (rows.length === 0) return res.json({ chatId: chatId, added: 0, skipped: 0 });

    // skip messages that were imported before
    let min = rows[0].at.getTime();
    let max = min;
    rows.forEach(function (x) {
      const t = x.at.getTime();
      if (t < min) min = t;
      if (t > max) max = t;
    });
    const [old] = await db.query(
      "SELECT sender_id, text, created_at, media_name FROM messages WHERE chat_id = ? AND created_at BETWEEN ? AND ?",
      [chatId, new Date(min), new Date(max)]
    );
    const had = {};
    old.forEach(function (o) {
      had[o.sender_id + "|" + new Date(o.created_at).getTime() + "|" + o.text + "|" + (o.media_name || "")] = true;
    });
    const fresh = rows.filter(function (x) {
      return !had[x.sender + "|" + x.at.getTime() + "|" + x.text + "|" + x.mn];
    });

    if (fresh.length) {
      const values = fresh.map(function (x) {
        return [chatId, x.sender, x.text, 1, 1, x.at, x.image, x.mu, x.mt, x.mn || null];
      });
      await db.query(
        "INSERT INTO messages (chat_id, sender_id, text, seen, delivered, created_at, image_url, media_url, media_type, media_name) VALUES ?",
        [values]
      );
    }
    res.json({ chatId: chatId, added: fresh.length, skipped: rows.length - fresh.length });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

// ---------- Scheduled messages (max 5 per chat, per sender) ----------
const SCHED_MAX = 5;
const SCHED_TYPES = ["image", "video", "audio"];

// ISO string -> "YYYY-MM-DD HH:MM:SS" in UTC (stored as UTC)
function toUtcSql(d) {
  return d.toISOString().slice(0, 19).replace("T", " ");
}

// Reads and checks the time from the request. Returns { when } or { error }
function readSendAt(value) {
  const when = new Date(String(value || ""));
  if (isNaN(when.getTime())) return { error: "Pick a date and time" };
  const now = Date.now();
  if (when.getTime() <= now + 20 * 1000) return { error: "Pick a time in the future" };
  if (when.getTime() > now + 365 * 24 * 3600 * 1000) return { error: "Pick a date within one year" };
  return { when: when };
}

// Reads the repeat choice: "once", "daily" or "days" (0 = Sun ... 6 = Sat)
function readRepeat(body) {
  const type = ["daily", "days"].indexOf(body.repeatType) >= 0 ? body.repeatType : "once";
  let days = (Array.isArray(body.repeatDays) ? body.repeatDays : []).map(Number)
    .filter(function (n) { return n >= 0 && n <= 6 && Math.floor(n) === n; });
  days = Array.from(new Set(days)).sort();
  if (type === "days" && days.length === 0) return { error: "Pick at least one day" };
  return { type: type, days: type === "days" ? days.join(",") : null };
}

const SCHED_COLUMNS =
  "id, chat_id, text, media_url, media_type, media_name, repeat_type, repeat_days, " +
  "DATE_FORMAT(send_at, '%Y-%m-%dT%H:%i:%sZ') AS send_at";

// List my pending scheduled messages in this chat
router.get("/:id/scheduled", async (req, res) => {
  try {
    const me = req.user.id;
    const chatId = Number(req.params.id);
    const chat = await memberChat(me, chatId);
    if (!chat) return res.status(404).json({ error: "Chat not found" });

    const [rows] = await db.query(
      "SELECT " + SCHED_COLUMNS + " FROM scheduled_messages " +
      "WHERE chat_id = ? AND sender_id = ? AND status = 'pending' ORDER BY send_at ASC, id ASC",
      [chatId, me]
    );
    res.json({ items: rows, max: SCHED_MAX });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

// Add a scheduled message (text, image, video or audio)
router.post("/:id/scheduled", async (req, res) => {
  try {
    const me = req.user.id;
    const chatId = Number(req.params.id);
    const chat = await memberChat(me, chatId);
    if (!chat) return res.status(404).json({ error: "Chat not found" });

    const body = req.body || {};
    const text = String(body.text || "").trim();
    if (text.length > (text.indexOf("e2e1.") === 0 ? 9000 : 2000)) return res.status(400).json({ error: "Message is too long" });

    let mediaUrl = null;
    let mediaType = null;
    let mediaName = null;
    const md = body.media;
    if (md && md.url) {
      const url = String(md.url).trim();
      const type = String(md.type || "").trim();
      if (url.indexOf(CLOUD_PREFIX) !== 0 || url.length > 500) {
        return res.status(400).json({ error: "Invalid file" });
      }
      if (SCHED_TYPES.indexOf(type) < 0) {
        return res.status(400).json({ error: "Invalid file type" });
      }
      mediaUrl = url;
      mediaType = type;
      mediaName = String(md.name || "").slice(0, 200) || null;
    }
    if (!text && !mediaUrl) return res.status(400).json({ error: "Type a message or choose a file" });

     const t = readSendAt(body.sendAt);
    if (t.error) return res.status(400).json({ error: t.error });

    const rp = readRepeat(body);
    if (rp.error) return res.status(400).json({ error: rp.error });

    const [cnt] = await db.query(
      "SELECT COUNT(*) AS n FROM scheduled_messages WHERE chat_id = ? AND sender_id = ? AND status = 'pending'",
      [chatId, me]
    );
    if (Number(cnt[0].n) >= SCHED_MAX) {
      return res.status(400).json({ error: "Limit reached. You can schedule 5 messages per chat." });
    }

    const [ins] = await db.query(
           "INSERT INTO scheduled_messages (chat_id, sender_id, text, media_url, media_type, media_name, send_at, status, repeat_type, repeat_days) " +
      "VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)",
      [chatId, me, text, mediaUrl, mediaType, mediaName, toUtcSql(t.when), rp.type, rp.days]
    );
    res.json({ ok: true, id: ins.insertId });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

// Edit a scheduled message (text and time) before it is sent
router.put("/:id/scheduled/:sid", async (req, res) => {
  try {
    const me = req.user.id;
    const chatId = Number(req.params.id);
    const sid = Number(req.params.sid);
    const chat = await memberChat(me, chatId);
    if (!chat) return res.status(404).json({ error: "Chat not found" });

    const [rows] = await db.query(
      "SELECT id, media_url FROM scheduled_messages " +
      "WHERE id = ? AND chat_id = ? AND sender_id = ? AND status = 'pending'",
      [sid, chatId, me]
    );
    if (rows.length === 0) {
      return res.status(404).json({ error: "Not found. It may already be sent." });
    }

    const body = req.body || {};
    const text = String(body.text || "").trim();
    if (text.length > (text.indexOf("e2e1.") === 0 ? 9000 : 2000)) return res.status(400).json({ error: "Message is too long" });
    if (!text && !rows[0].media_url) return res.status(400).json({ error: "Type a message" });

    const t = readSendAt(body.sendAt);
    if (t.error) return res.status(400).json({ error: t.error });

       const rp = readRepeat(body);
    if (rp.error) return res.status(400).json({ error: rp.error });

    const [up] = await db.query(
      "UPDATE scheduled_messages SET text = ?, send_at = ?, repeat_type = ?, repeat_days = ? " +
      "WHERE id = ? AND chat_id = ? AND sender_id = ? AND status = 'pending'",
      [text, toUtcSql(t.when), rp.type, rp.days, sid, chatId, me]
    );
    if (!up.affectedRows) return res.status(404).json({ error: "Not found. It may already be sent." });
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

// Cancel a scheduled message before it is sent
router.delete("/:id/scheduled/:sid", async (req, res) => {
  try {
    const me = req.user.id;
    const chatId = Number(req.params.id);
    const sid = Number(req.params.sid);
    const chat = await memberChat(me, chatId);
    if (!chat) return res.status(404).json({ error: "Chat not found" });

        const [old] = await db.query(
      "SELECT media_url FROM scheduled_messages WHERE id = ? AND chat_id = ? AND sender_id = ? AND status = 'pending'",
      [sid, chatId, me]
    );
    const [del] = await db.query(
      "DELETE FROM scheduled_messages WHERE id = ? AND chat_id = ? AND sender_id = ? AND status = 'pending'",
      [sid, chatId, me]
    );
    if (!del.affectedRows) return res.status(404).json({ error: "Not found. It may already be sent." });
    const df = req.app.get("dropFiles");
    if (df && old.length && old[0].media_url) df([old[0].media_url]).catch(function (e) { console.error(e); });
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

// ---------- Block / unblock a contact ----------
router.post("/block-user", async (req, res) => {
  try {
    const me = req.user.id;
    const uid = Number(req.body && req.body.userId);
    const on = !!(req.body && req.body.blocked);
    if (!uid || uid === me) return res.status(400).json({ error: "Invalid user" });
    const [u] = await db.query("SELECT id FROM users WHERE id = ?", [uid]);
    if (!u.length) return res.status(404).json({ error: "User not found" });
    if (on) await db.query("INSERT IGNORE INTO user_blocks (blocker_id, blocked_id) VALUES (?, ?)", [me, uid]);
    else await db.query("DELETE FROM user_blocks WHERE blocker_id = ? AND blocked_id = ?", [me, uid]);
    const io = req.app.get("io");
    if (io) {
      const [c] = await db.query("SELECT id FROM chats WHERE user1_id = ? AND user2_id = ?", [Math.min(me, uid), Math.max(me, uid)]);
      if (c.length) io.to("user:" + me).emit("chat_update", { chat_id: Number(c[0].id), action: "blocked", blocked: on });
    }
    res.json({ ok: true, blocked: on });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

// ---------- Star a message (only for me) ----------
router.post("/:id/messages/:mid/star", async (req, res) => {
  try {
    const me = req.user.id;
    const chatId = Number(req.params.id);
    const mid = Number(req.params.mid);
    const chat = await memberChat(me, chatId);
    if (!chat) return res.status(404).json({ error: "Chat not found" });
    const [m] = await db.query("SELECT id, deleted FROM messages WHERE id = ? AND chat_id = ?", [mid, chatId]);
    if (!m.length) return res.status(404).json({ error: "Message not found" });
    const want = !(req.body && req.body.starred === false);
    if (want) {
      if (Number(m[0].deleted) === 1) return res.status(400).json({ error: "This message cannot be starred" });
      await db.query("INSERT IGNORE INTO chat_stars (user_id, message_id) VALUES (?, ?)", [me, mid]);
    } else {
      await db.query("DELETE FROM chat_stars WHERE user_id = ? AND message_id = ?", [me, mid]);
    }
    res.json({ ok: true, starred: want });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

router.get("/:id/starred", async (req, res) => {
  try {
    const me = req.user.id;
    const chatId = Number(req.params.id);
    const chat = await memberChat(me, chatId);
    if (!chat) return res.status(404).json({ error: "Chat not found" });
    const cleared = await clearedOf(chatId, me);
    const [rows] = await db.query(
      "SELECT m.id, m.sender_id, m.text, m.created_at, m.edited, m.deleted, m.forwarded, m.reply_to, " +
      "m.image_url, m.media_url, m.media_type, m.media_name, m.lat, m.lng, m.loc_label, m.poll_id " +
      "FROM chat_stars s JOIN messages m ON m.id = s.message_id " +
      "WHERE s.user_id = ? AND m.chat_id = ? AND m.deleted = 0 AND m.view_once = 0 AND m.id > ? " +
      "AND NOT EXISTS (SELECT 1 FROM message_hidden h WHERE h.message_id = m.id AND h.user_id = ?) " +
            "ORDER BY m.created_at DESC, m.id DESC LIMIT 200",
      [me, chatId, cleared, me]
    );
    const pollMap = await groupsRoutes.loadPolls("chat",
      rows.filter(function (r) { return r.poll_id; }).map(function (r) { return Number(r.id); }));
    rows.forEach(function (r) { r.poll = pollMap[Number(r.id)] || null; });
    res.json({ messages: rows });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

// ---------- Pinned messages (max 3) ----------
router.get("/:id/pins", async (req, res) => {
  try {
    const me = req.user.id;
    const chatId = Number(req.params.id);
    const chat = await memberChat(me, chatId);
    if (!chat) return res.status(404).json({ error: "Chat not found" });
    res.json({ pins: await getChatPins(chatId, me, await clearedOf(chatId, me)) });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

router.post("/:id/pins", async (req, res) => {
  try {
    const me = req.user.id;
    const chatId = Number(req.params.id);
    const mid = Number(req.body && req.body.messageId);
    const chat = await memberChat(me, chatId);
    if (!chat) return res.status(404).json({ error: "Chat not found" });
    if (!mid) return res.status(400).json({ error: "Invalid request" });
    const [m] = await db.query("SELECT id, deleted FROM messages WHERE id = ? AND chat_id = ?", [mid, chatId]);
    if (!m.length) return res.status(404).json({ error: "Message not found" });
    const want = !(req.body && req.body.pinned === false);
    if (want) {
      if (Number(m[0].deleted) === 1) return res.status(400).json({ error: "This message cannot be pinned" });
           const startMs = Number(req.body.startMs) || 0;
      const endMs = Number(req.body.endMs) || 0;
      if (endMs && (endMs <= Date.now() || endMs <= startMs)) return res.status(400).json({ error: "Invalid time" });
      await ensurePinCols();
      await db.query("DELETE FROM chat_pins WHERE chat_id = ? AND (message_id = ? OR (end_ms > 0 AND end_ms <= ?))", [chatId, mid, Date.now()]);
      const [ex] = await db.query("SELECT 1 FROM chat_pins WHERE chat_id = ? AND message_id = ?", [chatId, mid]);
      if (!ex.length) {
        const [cnt] = await db.query(
          "SELECT COUNT(*) AS n FROM chat_pins p JOIN messages m ON m.id = p.message_id WHERE p.chat_id = ? AND m.deleted = 0",
          [chatId]
        );
        if (Number(cnt[0].n) >= 3) return res.status(400).json({ error: "You can pin only 3 messages. Unpin one first." });
        await db.query(
          "INSERT INTO chat_pins (chat_id, message_id, pinned_by, pinned_at, start_ms, end_ms) VALUES (?, ?, ?, ?, ?, ?)",
                 [chatId, mid, me, new Date(), startMs, endMs]
        );
      }
    } else {
      await db.query("DELETE FROM chat_pins WHERE chat_id = ? AND message_id = ?", [chatId, mid]);
    }
    tellChat(req, chat, { chat_id: chatId, action: "pins" });
    res.json({ ok: true, pinned: want });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

// ---------- Media, links and docs ----------
router.get("/:id/media", async (req, res) => {
  try {
    const me = req.user.id;
    const chatId = Number(req.params.id);
    const chat = await memberChat(me, chatId);
    if (!chat) return res.status(404).json({ error: "Chat not found" });
    const cleared = await clearedOf(chatId, me);
    const type = String(req.query.type || "media");
    let typeCond;
    if (type === "links") {
      typeCond = " AND (m.text LIKE '%http://%' OR m.text LIKE '%https://%' OR m.text LIKE '%www.%')";
    } else if (type === "docs") {
      typeCond = " AND m.media_type IN ('file', 'audio') AND m.media_url IS NOT NULL";
    } else {
      typeCond = " AND (m.image_url IS NOT NULL OR (m.media_type = 'video' AND m.media_url IS NOT NULL))";
    }
    const params = [chatId, cleared, me];
    let sql =
          "SELECT m.id, m.sender_id, m.text, m.created_at, m.image_url, m.media_url, m.media_type, m.media_name, m.file_removed " +
     "FROM messages m WHERE m.chat_id = ? AND m.deleted = 0 AND m.view_once = 0 AND m.id > ? " +
      "AND NOT EXISTS (SELECT 1 FROM message_hidden h WHERE h.message_id = m.id AND h.user_id = ?)" + typeCond;
    const before = Number(req.query.before) || 0;
        if (before) {
      const [bm] = await db.query("SELECT created_at FROM messages WHERE id = ? AND chat_id = ?", [before, chatId]);
      if (bm.length) {
        sql += " AND (m.created_at < ? OR (m.created_at = ? AND m.id < ?))";
        params.push(bm[0].created_at, bm[0].created_at, before);
      } else {
        sql += " AND m.id < ?";
        params.push(before);
      }
    }
    sql += " ORDER BY m.created_at DESC, m.id DESC LIMIT 31";
    const [rows] = await db.query(sql, params);
    res.json({ items: rows.slice(0, 30), has_more: rows.length > 30 });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

// ---------- Export chat (WhatsApp style text, can be imported again) ----------
router.get("/:id/export", async (req, res) => {
  try {
    const me = req.user.id;
    const chatId = Number(req.params.id);
    const chat = await memberChat(me, chatId);
    if (!chat) return res.status(404).json({ error: "Chat not found" });
    const cleared = await clearedOf(chatId, me);
    const [rows] = await db.query(
          "SELECT m.id, m.text, m.created_at, m.image_url, m.media_url, m.file_removed, m.lat, m.lng, m.poll_id, u.username " +
      "FROM messages m JOIN users u ON u.id = m.sender_id " +
           "WHERE m.chat_id = ? AND m.id > ? AND m.deleted = 0 AND m.view_once = 0 " +
      "AND NOT EXISTS (SELECT 1 FROM message_hidden h WHERE h.message_id = m.id AND h.user_id = ?) " +
      "ORDER BY m.created_at ASC, m.id ASC LIMIT 20000",
      [chatId, cleared, me]
    );
    const p2 = function (n) { return n < 10 ? "0" + n : "" + n; };
    const lines = [];
    rows.forEach(function (r) {
      const parts = [];
          if (r.image_url && !r.file_removed) parts.push("<Media: " + r.image_url + ">");
      if (r.media_url && !r.file_removed) parts.push("<Media: " + r.media_url + ">");
      if (r.lat !== null && r.lat !== undefined) parts.push("https://www.google.com/maps?q=" + r.lat + "," + r.lng);
      if (r.poll_id) parts.push("📊 " + String(r.text || ""));
      else if (r.text) parts.push(String(r.text));
      if (!parts.length) return;
      const d = new Date(new Date(r.created_at).getTime() + 330 * 60000);
      let h = d.getUTCHours();
      const ap = h >= 12 ? "pm" : "am";
      h = h % 12 || 12;
      const stamp = p2(d.getUTCDate()) + "/" + p2(d.getUTCMonth() + 1) + "/" + p2(d.getUTCFullYear() % 100) +
        ", " + h + ":" + p2(d.getUTCMinutes()) + " " + ap;
      lines.push(stamp + " - " + r.username + ": " + parts.join("\n"));
    });
    res.type("text/plain; charset=utf-8").send(lines.join("\n"));
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

/* ---------- Chat analytics (numbers only, no message text) ---------- */
let anTz = null;
function anAdd(s, n) {
  const p = String(s).split("-");
  return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2] + n)).toISOString().slice(0, 10);
}
function anDays(a, b) {
  const x = String(a).split("-"), y = String(b).split("-");
  return Math.round((Date.UTC(+y[0], +y[1] - 1, +y[2]) - Date.UTC(+x[0], +x[1] - 1, +x[2])) / 86400000) + 1;
}

router.get("/:id/analytics", async (req, res) => {
  try {
    const me = req.user.id;

    // needs a valid pass from the analytics lock
    try {
      const pz = jwt.verify(String(req.headers["x-an-pass"] || ""), process.env.JWT_SECRET);
      if (!pz || Number(pz.an) !== 1 || Number(pz.id) !== Number(me)) throw new Error("bad");
    } catch (e) {
      return res.status(401).json({ error: "Locked" });
    }
    const chatId = Number(req.params.id);
    const chat = await memberChat(me, chatId);
    if (!chat) return res.status(404).json({ error: "Chat not found" });
    const cleared = await clearedOf(chatId, me);

    // range (India time)
    const today = new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
    const rg = String(req.query.range || "7d");
    let from = anAdd(today, -6), to = today;
    if (rg === "today") { from = today; }
    else if (rg === "30d") { from = anAdd(today, -29); }
    else if (rg === "1y") { from = anAdd(today, -364); }
    else if (rg === "custom") {
      const f = String(req.query.from || ""), t = String(req.query.to || "");
      const ok = /^\d{4}-\d{2}-\d{2}$/;
      if (!ok.test(f) || !ok.test(t)) return res.status(400).json({ error: "Pick both dates" });
      if (f > t) return res.status(400).json({ error: "The first date must be before the second" });
      if (t > today) return res.status(400).json({ error: "The date cannot be in the future" });
      from = f; to = t;
    }
    if (rg === "all") {
      if (anTz === null) {
        const [tz0] = await db.query("SELECT TIMESTAMPDIFF(MINUTE, UTC_TIMESTAMP(), NOW()) AS o");
        anTz = Number(tz0[0].o) || 0;
      }
      const [fm] = await db.query(
        "SELECT DATE_FORMAT(DATE_ADD(MIN(m.created_at), INTERVAL ? MINUTE), '%Y-%m-%d') AS d FROM messages m " +
        "WHERE m.chat_id = ? AND m.id > ? AND m.deleted = 0 AND m.auto_reply = 0 " +
        "AND NOT EXISTS (SELECT 1 FROM message_hidden h WHERE h.message_id = m.id AND h.user_id = ?)",
        [330 - anTz, chatId, cleared, me]
      );
      from = fm.length && fm[0].d ? fm[0].d : today;
      if (from > today) from = today;
    }
    const spanDays = anDays(from, to);
    const startStr = from + " 00:00:00";
    const endStr = anAdd(to, 1) + " 00:00:00";

    // how far the database clock is from UTC (so hours and days come out in India time)
    if (anTz === null) {
      const [tz] = await db.query("SELECT TIMESTAMPDIFF(MINUTE, UTC_TIMESTAMP(), NOW()) AS o");
      anTz = Number(tz[0].o) || 0;
    }
    const shift = 330 - anTz;
    const IST = "DATE_ADD(m.created_at, INTERVAL " + shift + " MINUTE)";
    const BASE =
      "m.chat_id = ? AND m.id > ? AND m.deleted = 0 AND m.auto_reply = 0 " +
      "AND m.created_at >= DATE_SUB(?, INTERVAL " + shift + " MINUTE) " +
      "AND m.created_at < DATE_SUB(?, INTERVAL " + shift + " MINUTE) " +
      "AND NOT EXISTS (SELECT 1 FROM message_hidden h WHERE h.message_id = m.id AND h.user_id = ?)";
    const baseP = [chatId, cleared, startStr, endStr, me];
    const BASE2 = BASE.slice(0, BASE.indexOf(" AND NOT EXISTS"));
    const baseP2 = baseP.slice(0, 4);
    const CALL =
      "(m.text IN ('Missed voice call', 'Missed video call', 'Declined call') " +
      "OR m.text LIKE '🎥 Video call %' OR m.text LIKE '📞 Voice call %')";

    // query 1: all the counts and the 24 hours
    const cols = [];
    const p1 = [];
    cols.push("SUM(CASE WHEN NOT " + CALL + " AND m.sender_id = ? THEN 1 ELSE 0 END) AS sent"); p1.push(me);
    cols.push("SUM(CASE WHEN NOT " + CALL + " AND m.sender_id <> ? THEN 1 ELSE 0 END) AS received"); p1.push(me);
    cols.push("SUM(CASE WHEN NOT " + CALL + " AND m.image_url IS NOT NULL THEN 1 ELSE 0 END) AS images");
    cols.push("SUM(CASE WHEN NOT " + CALL + " AND (m.text LIKE '%http://%' OR m.text LIKE '%https://%' OR m.text LIKE '%www.%') THEN 1 ELSE 0 END) AS links");
    cols.push("SUM(CASE WHEN NOT " + CALL + " AND HOUR(" + IST + ") < 5 THEN 1 ELSE 0 END) AS night");
    cols.push("AVG(CASE WHEN NOT " + CALL + " AND m.sender_id = ? AND m.text <> '' THEN CHAR_LENGTH(m.text) END) AS len_me"); p1.push(me);
    cols.push("AVG(CASE WHEN NOT " + CALL + " AND m.sender_id <> ? AND m.text <> '' THEN CHAR_LENGTH(m.text) END) AS len_them"); p1.push(me);
        cols.push("SUM(CASE WHEN m.media_type = 'audio' AND m.media_url IS NOT NULL AND m.sender_id = ? THEN 1 ELSE 0 END) AS vme"); p1.push(me);
    cols.push("SUM(CASE WHEN m.media_type = 'audio' AND m.media_url IS NOT NULL AND m.sender_id <> ? THEN 1 ELSE 0 END) AS vthem"); p1.push(me);
    cols.push("SUM(CASE WHEN m.text LIKE '🎥 Video call %' AND m.sender_id = ? THEN 1 ELSE 0 END) AS vcme"); p1.push(me);
    cols.push("SUM(CASE WHEN m.text LIKE '🎥 Video call %' AND m.sender_id <> ? THEN 1 ELSE 0 END) AS vcthem"); p1.push(me);
    cols.push("SUM(CASE WHEN m.text = 'Missed video call' THEN 1 ELSE 0 END) AS vcmiss");
    cols.push("SUM(CASE WHEN m.text LIKE '📞 Voice call %' AND m.sender_id = ? THEN 1 ELSE 0 END) AS acme"); p1.push(me);
    cols.push("SUM(CASE WHEN m.text LIKE '📞 Voice call %' AND m.sender_id <> ? THEN 1 ELSE 0 END) AS acthem"); p1.push(me);
    cols.push("SUM(CASE WHEN m.text = 'Missed voice call' THEN 1 ELSE 0 END) AS acmiss");
    for (let h = 0; h < 24; h++) {
      cols.push("SUM(CASE WHEN NOT " + CALL + " AND HOUR(" + IST + ") = " + h + " THEN 1 ELSE 0 END) AS h" + h);
    }
    const q1 = db.query("SELECT " + cols.join(", ") + " FROM messages m WHERE " + BASE, p1.concat(baseP));

    // query 2: messages per day
    const q2 = db.query(
      "SELECT DATE_FORMAT(" + IST + ", '%Y-%m-%d') AS d, COUNT(*) AS n FROM messages m WHERE " + BASE +
      " AND NOT " + CALL + " GROUP BY d",
      baseP
    );

    // query 3: who starts and who ends each day
    const dayKey = "DATE_FORMAT(" + IST + ", '%Y-%m-%d')";
    const q3 = db.query(
      "SELECT SUM(CASE WHEN rf = 1 AND sid = ? THEN 1 ELSE 0 END) AS sm, " +
      "SUM(CASE WHEN rf = 1 AND sid <> ? THEN 1 ELSE 0 END) AS st, " +
      "SUM(CASE WHEN rl = 1 AND sid = ? THEN 1 ELSE 0 END) AS em, " +
      "SUM(CASE WHEN rl = 1 AND sid <> ? THEN 1 ELSE 0 END) AS et FROM (" +
      "SELECT m.sender_id AS sid, " +
      "ROW_NUMBER() OVER (PARTITION BY " + dayKey + " ORDER BY m.created_at, m.id) AS rf, " +
      "ROW_NUMBER() OVER (PARTITION BY " + dayKey + " ORDER BY m.created_at DESC, m.id DESC) AS rl " +
      "FROM messages m WHERE " + BASE + " AND NOT " + CALL + ") t",
      [me, me, me, me].concat(baseP)
    );

    // query 4: reply time (a reply must come within 6 hours)
    const q4 = db.query(
      "SELECT t.sid, AVG(TIMESTAMPDIFF(SECOND, t.pt, t.ct)) AS secs FROM (" +
      "SELECT m.sender_id AS sid, m.created_at AS ct, " +
      "LAG(m.sender_id) OVER (ORDER BY m.created_at, m.id) AS ps, " +
      "LAG(m.created_at) OVER (ORDER BY m.created_at, m.id) AS pt " +
      "FROM messages m WHERE " + BASE + " AND NOT " + CALL + ") t " +
      "WHERE t.ps IS NOT NULL AND t.ps <> t.sid AND TIMESTAMPDIFF(SECOND, t.pt, t.ct) BETWEEN 0 AND 21600 " +
      "GROUP BY t.sid",
      baseP
    );

       const MEDIA = "(m.image_url IS NOT NULL OR (m.media_type = 'video' AND m.media_url IS NOT NULL))";
    const q5 = db.query(
           "SELECT SUM(CASE WHEN m.sender_id = ? AND m.image_url IS NOT NULL THEN 1 ELSE 0 END) AS isent, " +
      "SUM(CASE WHEN m.sender_id <> ? AND m.image_url IS NOT NULL THEN 1 ELSE 0 END) AS irecv, " +
      "SUM(CASE WHEN m.sender_id = ? AND m.media_type = 'video' AND m.media_url IS NOT NULL THEN 1 ELSE 0 END) AS vsent, " +
      "SUM(CASE WHEN m.sender_id <> ? AND m.media_type = 'video' AND m.media_url IS NOT NULL THEN 1 ELSE 0 END) AS vrecv " +
      "FROM messages m WHERE " + BASE2,
      [me, me, me, me].concat(baseP2)
    );
    const q6 = db.query(
      "SELECT SUM(CASE WHEN r.user_id = ? THEN 1 ELSE 0 END) AS given, " +
      "SUM(CASE WHEN r.user_id <> ? AND m.sender_id = ? THEN 1 ELSE 0 END) AS got " +
      "FROM message_reactions r JOIN messages m ON m.id = r.message_id WHERE " + BASE2,
      [me, me, me].concat(baseP2)
    );
    const out = await Promise.all([q1, q2, q3, q4, q5, q6]);
    const mm = out[4][0][0] || {};
    const rx = out[5][0][0] || {};
    const c = out[0][0][0] || {};
    const dayRows = out[1][0];
    const w = out[2][0][0] || {};
    const rr = out[3][0];

    const hours = [];
    for (let h = 0; h < 24; h++) hours.push(Number(c["h" + h]) || 0);

    // days (fill empty days with 0)
    const map = {};
    dayRows.forEach(function (r) { map[r.d] = Number(r.n) || 0; });
    const daily = [];
    for (let i = 0; i < spanDays; i++) {
      const d = anAdd(from, i);
      daily.push({ d: d, n: map[d] || 0 });
    }
    let busiest = null;
    daily.forEach(function (x) {
      if (x.n > 0 && (!busiest || x.n > busiest.count)) busiest = { date: x.d, count: x.n };
    });
    let gran = "day";
    let days = daily;
    if (spanDays > 60) {
      gran = "week";
      days = [];
      for (let i = 0; i < daily.length; i += 7) {
        let sum = 0;
        for (let k = i; k < Math.min(i + 7, daily.length); k++) sum += daily[k].n;
        days.push({ d: daily[i].d, n: sum });
      }
    }

    const reply = { me: null, them: null };
    rr.forEach(function (r) {
      const mins = Number(r.secs) / 60;
      if (Number(r.sid) === Number(me)) reply.me = mins;
      else reply.them = mins;
    });

    res.json({
      sent: Number(c.sent) || 0,
      received: Number(c.received) || 0,
           images: Number(c.images) || 0,
            media: {
        img: { me: Number(mm.isent) || 0, them: Number(mm.irecv) || 0 },
        vid: { me: Number(mm.vsent) || 0, them: Number(mm.vrecv) || 0 }
      },
      reactions: { given: Number(rx.given) || 0, received: Number(rx.got) || 0 },
      links: Number(c.links) || 0,
           voice: { me: Number(c.vme) || 0, them: Number(c.vthem) || 0 },
      daily: daily,
      from: from,
      to: to,
      hours: hours,
      days: days,
      gran: gran,
      reply: reply,
      who: {
        start: { me: Number(w.sm) || 0, them: Number(w.st) || 0 },
        end: { me: Number(w.em) || 0, them: Number(w.et) || 0 }
      },
      busiest: busiest,
      avglen: {
        me: c.len_me === null || c.len_me === undefined ? null : Number(c.len_me),
        them: c.len_them === null || c.len_them === undefined ? null : Number(c.len_them)
      },
      night: Number(c.night) || 0,
        calls: {
        video: { me: Number(c.vcme) || 0, them: Number(c.vcthem) || 0, missed: Number(c.vcmiss) || 0 },
        audio: { me: Number(c.acme) || 0, them: Number(c.acthem) || 0, missed: Number(c.acmiss) || 0 }
      }
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

module.exports = router;
