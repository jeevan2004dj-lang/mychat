// MyChat Official: only the server writes here, users only read
const express = require("express");
const jwt = require("jsonwebtoken");
const db = require("../db");
const router = express.Router();

let ready;
function table() {
  if (!ready) ready = db.query("CREATE TABLE IF NOT EXISTS official_msgs (id INT AUTO_INCREMENT PRIMARY KEY, user_id INT NOT NULL, body VARCHAR(500) NOT NULL, created_ms BIGINT NOT NULL, seen TINYINT NOT NULL DEFAULT 0, INDEX (user_id, id))")
    .catch(e => { ready = null; throw e; });
  return ready;
}
async function add(userId, text) {
  await db.query("INSERT INTO official_msgs (user_id, body, created_ms) VALUES (?, ?, ?)", [userId, String(text).slice(0, 500), Date.now()]);
  if (router.io) router.io.to("user:" + userId).emit("official");
}
// used by other files; a failure here never breaks login
async function notify(userId, text) {
  try { await table(); await add(userId, text); }
  catch (e) { console.error(e); }
}
const safe = fn => async (req, res) => {
  let me;
  try { me = jwt.verify(String(req.headers.authorization || "").slice(7), process.env.JWT_SECRET).id; }
  catch (e) { return res.status(401).json({ error: "Please login again" }); }
  try { await table(); await fn(res, me, req.body || {}); }
  catch (e) { console.error(e); res.status(500).json({ error: "Server error" }); }
};
let prefReady;
function prefTable() {
  if (!prefReady) prefReady = db.query("CREATE TABLE IF NOT EXISTS official_prefs (user_id INT PRIMARY KEY, pinned TINYINT NOT NULL DEFAULT 0, muted TINYINT NOT NULL DEFAULT 0, archived TINYINT NOT NULL DEFAULT 0, cleared_id INT NOT NULL DEFAULT 0)")
    .catch(e => { prefReady = null; throw e; });
  return prefReady;
}
async function prefs(me) {
  await prefTable();
  await db.query("INSERT IGNORE INTO official_prefs (user_id) VALUES (?)", [me]);
  const [r] = await db.query("SELECT pinned, muted, archived, cleared_id FROM official_prefs WHERE user_id = ?", [me]);
  return r[0];
}
router.post("/prefs", safe(async (res, me, body) => {
  await prefs(me);
  for (const k of ["pinned", "muted", "archived"])
    if (typeof body[k] === "boolean") await db.query("UPDATE official_prefs SET " + k + " = ? WHERE user_id = ?", [body[k] ? 1 : 0, me]);
  if (body.archived === true) await db.query("UPDATE official_prefs SET pinned = 0 WHERE user_id = ?", [me]);
  res.json({ ok: true });
}));
router.post("/clear", safe(async (res, me) => {
  await prefs(me);
  await db.query("UPDATE official_prefs SET pinned = 0, cleared_id = (SELECT COALESCE(MAX(id), 0) FROM official_msgs WHERE user_id = ?) WHERE user_id = ?", [me, me]);
  res.json({ ok: true });
}));
router.get("/", safe(async (res, me) => {
  const [c] = await db.query("SELECT COUNT(*) AS n FROM official_msgs WHERE user_id = ?", [me]);
  if (!Number(c[0].n)) await add(me, "Welcome to MyChat! Only MyChat can send messages here. We never ask for your password or OTP.");
  const p = await prefs(me);
  const [r] = await db.query("SELECT id, body, created_ms, seen FROM official_msgs WHERE user_id = ? AND id > ? ORDER BY id DESC LIMIT 100", [me, p.cleared_id]);
  res.json({ messages: r.reverse(), prefs: p });
}));
router.post("/seen", safe(async (res, me) => {
  await db.query("UPDATE official_msgs SET seen = 1 WHERE user_id = ?", [me]);
  res.json({ ok: true });
}));

module.exports = router;
module.exports.notify = notify;
