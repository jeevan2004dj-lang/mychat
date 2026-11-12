const express = require("express");
const jwt = require("jsonwebtoken");
const db = require("../db");

const router = express.Router();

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
router.use(auth);

// Create the table the first time it is needed
let tableReady = false;
async function ensureTable() {
  if (tableReady) return;
  await db.query(
    "CREATE TABLE IF NOT EXISTS user_backup (" +
    "user_id INT NOT NULL PRIMARY KEY, " +
    "backup_json MEDIUMTEXT NOT NULL, " +
    "updated_at BIGINT NOT NULL)"
  );
  tableReady = true;
}

// Only these phone settings are saved
function allowedKey(k) {
  return k === "mychat_alerts_off" ||
    k === "mychat_tap" ||
    k === "mychat_icon" ||
    k === "mychat_calc_secret" ||
    k === "mychat_weather_secret" ||
    k.indexOf("mychat_lock_cfg_") === 0 ||
    k.indexOf("mychat_draft_") === 0;
}

function clean(d) {
  const out = {};
  if (!d || typeof d !== "object" || Array.isArray(d)) return out;
  let size = 0;
  let count = 0;
  Object.keys(d).forEach(function (k) {
    if (count >= 300 || k.length > 200 || !allowedKey(k)) return;
    const v = d[k];
    if (typeof v !== "string" || v.length > 20000) return;
    if (size + k.length + v.length > 90000) return;
    size += k.length + v.length;
    count++;
    out[k] = v;
  });
  return out;
}

// Get my saved phone settings
router.get("/", async function (req, res) {
  try {
    await ensureTable();
    const [rows] = await db.query(
      "SELECT backup_json, updated_at FROM user_backup WHERE user_id = ?",
      [req.user.id]
    );
    if (!rows.length) return res.json({ data: null });
    let data = null;
    try { data = clean(JSON.parse(rows[0].backup_json)); } catch (e) { data = null; }
    res.json({ data: data, updated: Number(rows[0].updated_at) });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

// Save my phone settings
router.post("/", async function (req, res) {
  try {
    await ensureTable();
    const data = clean(req.body && req.body.data);
    await db.query(
      "INSERT INTO user_backup (user_id, backup_json, updated_at) VALUES (?, ?, ?) " +
      "ON DUPLICATE KEY UPDATE backup_json = VALUES(backup_json), updated_at = VALUES(updated_at)",
      [req.user.id, JSON.stringify(data), Date.now()]
    );
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

module.exports = router;
