const express = require("express");
const jwt = require("jsonwebtoken");
const db = require("../db");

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

// My chats list (unread, last message, ticks info, pin, mute)
router.get("/", async (req, res) => {
  try {
    const me = req.user.id;
    const [rows] = await db.query(
      `SELECT c.id, c.created_at, u.id AS other_id, u.username AS other_name,
        COALESCE(p.pinned, 0) AS pinned,
        COALESCE(p.muted, 0) AS muted,
        lm.id AS last_id,
        lm.text AS last_text,
        lm.created_at AS last_time,
        lm.sender_id AS last_sender,
        lm.seen AS last_read,
        lm.delivered AS last_delivered,
        (SELECT COUNT(*) FROM messages m
          WHERE m.chat_id = c.id AND m.sender_id <> ? AND m.seen = 0
            AND m.id > COALESCE(p.cleared_upto, 0)) AS unread
       FROM chats c
       JOIN users u ON u.id = IF(c.user1_id = ?, c.user2_id, c.user1_id)
       LEFT JOIN chat_prefs p ON p.chat_id = c.id AND p.user_id = ?
       LEFT JOIN (SELECT chat_id, MAX(id) AS mid FROM messages GROUP BY chat_id) lmx ON lmx.chat_id = c.id
       LEFT JOIN messages lm ON lm.id = lmx.mid
       WHERE (c.user1_id = ? OR c.user2_id = ?)
         AND (COALESCE(p.cleared_upto, 0) = 0 OR (lm.id IS NOT NULL AND lm.id > p.cleared_upto))`,
      [me, me, me, me, me]
    );
    rows.sort(function (a, b) {
      if (Number(b.pinned) !== Number(a.pinned)) return Number(b.pinned) - Number(a.pinned);
      return new Date(b.last_time || b.created_at) - new Date(a.last_time || a.created_at);
    });
    res.json({ chats: rows });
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

    const [users] = await db.query(
      "SELECT id, username FROM users WHERE username = ?",
      [username]
    );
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
    res.json({ ok: true });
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

// Old messages of one chat (last 200, without the ones I deleted)
router.get("/:id/messages", async (req, res) => {
  try {
    const me = req.user.id;
    const chatId = Number(req.params.id);

    const c = await memberChat(me, chatId);
    if (!c) {
      return res.status(404).json({ error: "Chat not found" });
    }

    const otherId = c.user1_id === me ? c.user2_id : c.user1_id;
    const [o] = await db.query("SELECT username FROM users WHERE id = ?", [otherId]);

    const [pr] = await db.query(
      "SELECT cleared_upto FROM chat_prefs WHERE chat_id = ? AND user_id = ?",
      [chatId, me]
    );
    const cleared = pr.length ? Number(pr[0].cleared_upto) : 0;

    const [msgs] = await db.query(
      `SELECT id, sender_id, text, seen, delivered, created_at FROM (
         SELECT id, sender_id, text, seen, delivered, created_at
         FROM messages WHERE chat_id = ? AND id > ?
         ORDER BY id DESC LIMIT 200
       ) t ORDER BY id ASC`,
      [chatId, cleared]
    );
    res.json({
      me: me,
      other_id: otherId,
      name: o.length ? o[0].username : "Chat",
      messages: msgs
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

module.exports = router;
