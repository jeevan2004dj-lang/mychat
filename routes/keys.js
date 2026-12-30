// Locked chats: stores public keys and the LOCKED copies of secret keys.
// The server never receives the chat PIN, the recovery key or an open secret key.
const express = require("express");
const jwt = require("jsonwebtoken");
const db = require("../db");
const official = require("./official"); // OFFICIAL
const router = express.Router();

let ready = null;
function ensureTable() {
  if (!ready) {
    ready = db.query(
      "CREATE TABLE IF NOT EXISTS user_keys (" +
      "id INT AUTO_INCREMENT PRIMARY KEY, user_id INT NOT NULL, public_key VARCHAR(300) NOT NULL, " +
      "pin_box TEXT NOT NULL, rec_box TEXT NOT NULL, created_ms BIGINT NOT NULL, INDEX (user_id))"
    ).catch(function (e) { ready = null; throw e; });
  }
  return ready;
}

router.use(function (req, res, next) {
  try {
    const h = String(req.headers.authorization || "");
    req.user = jwt.verify(h.startsWith("Bearer ") ? h.slice(7) : "", process.env.JWT_SECRET);
  } catch (e) {
    return res.status(401).json({ error: "Please login again" });
  }
  ensureTable().then(function () { next(); }).catch(function (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  });
});

function safe(fn) {
  return async function (req, res) {
    try {
      await fn(req, res, Number(req.user.id));
    } catch (e) {
      console.error(e);
      res.status(500).json({ error: "Server error" });
    }
  };
}
function okText(v, max) {
  return typeof v === "string" && v.length > 0 && v.length <= max;
}
async function newest(userId) {
  const [r] = await db.query(
    "SELECT id, public_key, pin_box, rec_box FROM user_keys WHERE user_id = ? ORDER BY created_ms DESC, id DESC LIMIT 1",
    [userId]
  );
  return r[0] || null;
}

// my own current key (with the locked boxes)
router.get("/me", safe(async function (req, res, me) {
  res.json({ key: await newest(me) });
}));

// public keys of someone I have a chat with (or my own)
router.get("/user/:id", safe(async function (req, res, me) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: "Invalid request" });
  if (id !== me) {
    const [c] = await db.query(
      "SELECT id FROM chats WHERE (user1_id = ? AND user2_id = ?) OR (user1_id = ? AND user2_id = ?) LIMIT 1",
      [me, id, id, me]
    );
    if (!c.length) return res.status(403).json({ error: "Not allowed" });
  }
  const [r] = await db.query(
    "SELECT id, public_key FROM user_keys WHERE user_id = ? ORDER BY created_ms ASC, id ASC", [id]
  );
  res.json({ keys: r });
}));

// create my key (replace: true is needed if I already have one)
router.post("/", safe(async function (req, res, me) {
  const b = req.body || {};
  if (!okText(b.public_key, 300) || !okText(b.pin_box, 2000) || !okText(b.rec_box, 2000)) {
    return res.status(400).json({ error: "Invalid request" });
  }
  if (!b.replace && (await newest(me))) return res.status(409).json({ error: "You already have a chat PIN" });
  const [ins] = await db.query(
    "INSERT INTO user_keys (user_id, public_key, pin_box, rec_box, created_ms) VALUES (?, ?, ?, ?, ?)",
    [me, b.public_key, b.pin_box, b.rec_box, Date.now()]
  );
  res.json({ id: ins.insertId });
}));

// change my PIN (same key, new locked box)
router.put("/:id/pin", safe(async function (req, res, me) {
  const id = Number(req.params.id);
  const box = req.body && req.body.pin_box;
  if (!Number.isInteger(id) || !okText(box, 2000)) return res.status(400).json({ error: "Invalid request" });
  const [u] = await db.query("UPDATE user_keys SET pin_box = ? WHERE id = ? AND user_id = ?", [box, id, me]);
  if (!u.affectedRows) return res.status(404).json({ error: "Key not found" });
    await official.notify(me, "Your chat password was updated. If this was not you, change your login password now.");
  res.json({ ok: true });
}));
// new recovery key (new locked box)
router.put("/:id/rec", safe(async function (req, res, me) {
  const id = Number(req.params.id);
  const box = req.body && req.body.rec_box;
  if (!Number.isInteger(id) || !okText(box, 2000)) return res.status(400).json({ error: "Invalid request" });
  const [u] = await db.query("UPDATE user_keys SET rec_box = ? WHERE id = ? AND user_id = ?", [box, id, me]);
  if (!u.affectedRows) return res.status(404).json({ error: "Key not found" });
  res.json({ ok: true });
}));
// all my keys, oldest first (to restore older messages)
router.get("/old", safe(async function (req, res, me) {
  const [r] = await db.query(
    "SELECT id, pin_box, created_ms FROM user_keys WHERE user_id = ? ORDER BY created_ms ASC, id ASC", [me]
  );
  res.json({ keys: r });
}));
module.exports = router;
