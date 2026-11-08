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

// My chats list (with unread count)
router.get("/", async (req, res) => {
  try {
    const me = req.user.id;
    const [rows] = await db.query(
      `SELECT c.id, c.created_at, u.id AS other_id, u.username AS other_name,
        (SELECT text FROM messages m WHERE m.chat_id = c.id ORDER BY m.id DESC LIMIT 1) AS last_text,
        (SELECT created_at FROM messages m WHERE m.chat_id = c.id ORDER BY m.id DESC LIMIT 1) AS last_time,
        (SELECT COUNT(*) FROM messages m WHERE m.chat_id = c.id AND m.sender_id <> ? AND m.seen = 0) AS unread
       FROM chats c
       JOIN users u ON u.id = IF(c.user1_id = ?, c.user2_id, c.user1_id)
       WHERE c.user1_id = ? OR c.user2_id = ?`,
      [me, me, me, me]
    );
    rows.sort(function (a, b) {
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

// Old messages of one chat
router.get("/:id/messages", async (req, res) => {
  try {
    const me = req.user.id;
    const chatId = Number(req.params.id);

    const [chats] = await db.query(
      "SELECT id, user1_id, user2_id FROM chats WHERE id = ?",
      [chatId]
    );
    if (chats.length === 0) {
      return res.status(404).json({ error: "Chat not found" });
    }
    const c = chats[0];
    if (c.user1_id !== me && c.user2_id !== me) {
      return res.status(403).json({ error: "Not allowed" });
    }

    const otherId = c.user1_id === me ? c.user2_id : c.user1_id;
    const [o] = await db.query("SELECT username FROM users WHERE id = ?", [otherId]);

    const [msgs] = await db.query(
      "SELECT id, sender_id, text, seen, created_at FROM messages WHERE chat_id = ? ORDER BY id ASC LIMIT 200",
      [chatId]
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
