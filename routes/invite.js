const express = require("express");
const jwt = require("jsonwebtoken");
const db = require("../db");

const router = express.Router();

const mobileRegex = /^[6-9][0-9]{9}$/;
const CHANNELS = ["sms", "whatsapp", "copy", "qr"];

/* ---------- Tables (created the first time) ---------- */
let ready = false;
async function inviteTables() {
  if (ready) return;
  // Who sent an invite, how, and to which number (if known)
  await db.query("CREATE TABLE IF NOT EXISTS invites (id INT AUTO_INCREMENT PRIMARY KEY, inviter_id INT NOT NULL, mobile VARCHAR(10) NULL, channel VARCHAR(10) NOT NULL, created_ms BIGINT NOT NULL, INDEX (inviter_id), INDEX (mobile))");
  // Invite link opened, or Download button tapped
  await db.query("CREATE TABLE IF NOT EXISTS invite_events (id INT AUTO_INCREMENT PRIMARY KEY, inviter_id INT NOT NULL, kind VARCHAR(10) NOT NULL, created_ms BIGINT NOT NULL, INDEX (inviter_id))");
  // New account that came from an invite
  await db.query("CREATE TABLE IF NOT EXISTS referrals (user_id INT NOT NULL PRIMARY KEY, inviter_id INT NOT NULL, method VARCHAR(10) NOT NULL, created_ms BIGINT NOT NULL, INDEX (inviter_id))");
  ready = true;
}

/* ---------- Simple limit: 60 calls per hour from one network ---------- */
const hits = new Map();
function tooMany(req) {
  const ip = String(req.headers["x-forwarded-for"] || req.socket.remoteAddress || "").split(",")[0].trim();
  const now = Date.now();
  if (hits.size > 5000) hits.clear();
  let h = hits.get(ip);
  if (!h || now - h.start > 3600000) {
    h = { start: now, n: 0 };
    hits.set(ip, h);
  }
  h.n++;
  return h.n > 60;
}

async function findByName(name) {
  const n = String(name || "").trim();
  if (!n || n.length > 30) return null;
  const [rows] = await db.query("SELECT id, username FROM users WHERE username = ?", [n]);
  return rows.length ? rows[0] : null;
}

/* ---------- Invite page (no login needed) ---------- */
async function saveEvent(req, res, kind) {
  try {
    if (tooMany(req)) return res.status(429).json({ error: "Too many requests" });
    await inviteTables();
    const u = await findByName(req.body && req.body.from);
    if (!u) return res.json({ ok: false });
    await db.query("INSERT INTO invite_events (inviter_id, kind, created_ms) VALUES (?, ?, ?)", [u.id, kind, Date.now()]);
    res.json({ ok: true, name: u.username });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
}
router.post("/open", (req, res) => saveEvent(req, res, "open"));
router.post("/download", (req, res) => saveEvent(req, res, "download"));

/* ---------- A logged-in user sent an invite ---------- */
router.post("/sent", async (req, res) => {
  let me;
  try {
    const h = String(req.headers.authorization || "");
    me = jwt.verify(h.startsWith("Bearer ") ? h.slice(7) : "", process.env.JWT_SECRET).id;
  } catch (e) {
    return res.status(401).json({ error: "Please login again" });
  }
  try {
    await inviteTables();
    const channel = String((req.body && req.body.channel) || "");
    if (!CHANNELS.includes(channel)) return res.status(400).json({ error: "Bad request" });
    const raw = String((req.body && req.body.mobile) || "").replace(/[\s\-]/g, "").replace(/^(\+91|91|0)(?=[6-9][0-9]{9}$)/, "");
    const mobile = mobileRegex.test(raw) ? raw : null;

    // Not more than 200 saved invites per user in one day
    const [c] = await db.query("SELECT COUNT(*) AS n FROM invites WHERE inviter_id = ? AND created_ms > ?", [me, Date.now() - 86400000]);
    if (Number(c[0].n) < 200) {
      await db.query("INSERT INTO invites (inviter_id, mobile, channel, created_ms) VALUES (?, ?, ?, ?)", [me, mobile, channel, Date.now()]);
    }
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

/* ---------- Called by signup: save who referred the new user ---------- */
router.recordSignup = async function (userId, mobile, invitedBy) {
  try {
    await inviteTables();
    let inviterId = null;
    let method = "";

    // 1. The name typed in "Invited by"
    const u = await findByName(invitedBy);
    if (u && u.id !== userId) {
      inviterId = u.id;
      method = "typed";
    }

    // 2. Otherwise, someone who invited this mobile number (latest one)
    if (!inviterId) {
      const [rows] = await db.query("SELECT inviter_id FROM invites WHERE mobile = ? AND inviter_id <> ? ORDER BY id DESC LIMIT 1", [mobile, userId]);
      if (rows.length) {
        inviterId = rows[0].inviter_id;
        method = "mobile";
      }
    }

    if (inviterId) {
      await db.query("INSERT IGNORE INTO referrals (user_id, inviter_id, method, created_ms) VALUES (?, ?, ?, ?)", [userId, inviterId, method, Date.now()]);
    }
  } catch (e) {
    // A referral problem must never stop a signup
    console.error("Referral save failed", e);
  }
};
/* ---------- Which of these numbers are on MyChat? Nothing is saved ---------- */
router.post("/match", async (req, res) => {
  let me;
  try {
    const h = String(req.headers.authorization || "");
    me = jwt.verify(h.startsWith("Bearer ") ? h.slice(7) : "", process.env.JWT_SECRET).id;
  } catch (e) {
    return res.status(401).json({ error: "Please login again" });
  }
  try {
    const list = Array.isArray(req.body && req.body.numbers) ? req.body.numbers : [];
    const nums = [...new Set(list.map(String).filter((n) => mobileRegex.test(n)))].slice(0, 5000);
    if (!nums.length) return res.json({ users: [] });
    const [rows] = await db.query("SELECT username, mobile FROM users WHERE mobile IN (?) AND id <> ?", [nums, me]);
    res.json({ users: rows.map((r) => ({ mobile: String(r.mobile), username: r.username })) });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});
module.exports = router;
