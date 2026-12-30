// MyChat: main phone approval (3 numbers, 90 seconds) and linked devices (max 4)
const express = require("express");
const jwt = require("jsonwebtoken");
const crypto = require("crypto");
const db = require("../db");
const router = express.Router();
const official = require("./official"); // OFFICIAL
const MAX = 4, WAIT = 90000, PER_HOUR = 3;
const sha = v => crypto.createHash("sha256").update(String(v)).digest("hex");
const rid = () => crypto.randomBytes(16).toString("hex");
const fail = (s, m) => Object.assign(new Error(m), { status: s });

let ready;
function tables() {
  if (!ready) ready = (async () => {
    await db.query("CREATE TABLE IF NOT EXISTS link_requests (id CHAR(32) PRIMARY KEY, user_id INT NOT NULL, poll_hash CHAR(64) NOT NULL, num INT NOT NULL, choices VARCHAR(20) NOT NULL, name VARCHAR(60) NOT NULL, pub VARCHAR(200) NOT NULL, phone_pub VARCHAR(200), box TEXT, status VARCHAR(10) NOT NULL, created_ms BIGINT NOT NULL, INDEX (user_id, created_ms))");
    await db.query("CREATE TABLE IF NOT EXISTS linked_devices (id CHAR(32) PRIMARY KEY, user_id INT NOT NULL, name VARCHAR(60) NOT NULL, created_ms BIGINT NOT NULL, seen_ms BIGINT NOT NULL, INDEX (user_id))");
  })().catch(e => { ready = null; throw e; });
  return ready;
}
const safe = fn => async (req, res) => {
  try { await tables(); await fn(req, res); }
  catch (e) {
    if (!e.status) console.error(e);
    res.status(e.status || 500).json({ error: e.status ? e.message : "Server error" });
  }
};
async function count(userId) {
  const [r] = await db.query("SELECT COUNT(*) AS n FROM linked_devices WHERE user_id = ?", [userId]);
  return Number(r[0].n);
}

// Makes a new request. auth.js also uses this after a correct password.
async function start(userId, name, pub) {
  await tables();
  if (!/^[A-Za-z0-9+/=]{80,200}$/.test(String(pub || ""))) throw fail(400, "Please refresh and try again");
  const [m] = await db.query("SELECT user_id FROM main_phones WHERE user_id = ?", [userId]);
  if (!m.length) throw fail(400, "No main phone yet. Log in on your Android app first.");
  if (await count(userId) >= MAX) throw fail(403, "4 devices are already linked. Log one out first.");
  const now = Date.now();
  const [c] = await db.query("SELECT COUNT(*) AS n FROM link_requests WHERE user_id = ? AND num > 0 AND created_ms > ?", [userId, now - 3600000]);
  if (Number(c[0].n) >= PER_HOUR) throw fail(429, "Too many requests. Try again after some time.");
  const set = new Set();
  while (set.size < 3) set.add(crypto.randomInt(10, 100));
  const nums = [...set], num = nums[crypto.randomInt(3)];
  const id = rid(), secret = rid();
  await db.query("UPDATE link_requests SET status = 'denied' WHERE user_id = ? AND status = 'wait'", [userId]);
  await db.query("INSERT INTO link_requests (id, user_id, poll_hash, num, choices, name, pub, status, created_ms) VALUES (?, ?, ?, ?, ?, ?, ?, 'wait', ?)",
    [id, userId, sha(secret), num, nums.join(","), String(name || "New device").slice(0, 60), pub, now]);
  if (router.io) router.io.to("user:" + userId).emit("link_request");
  return { id, secret, number: num, seconds: WAIT / 1000 };
}

// New device: "Send request" with only the mobile number
router.post("/request", safe(async (req, res) => {
  const mobile = String(req.body.mobile || "").trim();
  if (!/^[6-9][0-9]{9}$/.test(mobile)) throw fail(400, "Enter a valid mobile number");
  const [u] = await db.query("SELECT id FROM users WHERE mobile = ?", [mobile]);
  if (!u.length) throw fail(404, "This mobile number is not registered");
  res.json(await start(u[0].id, req.body.name, req.body.pub));
}));

// New device: make a QR request (no number needed)
router.post("/qr", safe(async (req, res) => {
  const pub = String(req.body.pub || "");
  if (!/^[A-Za-z0-9+/=]{80,200}$/.test(pub)) throw fail(400, "Please refresh and try again");
  const id = rid(), secret = rid(), now = Date.now();
  await db.query("DELETE FROM link_requests WHERE user_id = 0 AND created_ms < ?", [now - 3600000]);
  await db.query("INSERT INTO link_requests (id, user_id, poll_hash, num, choices, name, pub, status, created_ms) VALUES (?, 0, ?, 0, '', ?, ?, 'qr', ?)",
    [id, sha(secret), String(req.body.name || "New device").slice(0, 60), pub, now]);
  res.json({ id, secret, seconds: WAIT / 1000 });
}));

// Main phone: scanned the QR and tapped Link
router.post("/qr/approve", safe(async (req, res) => {
  const me = await mainOnly(req);
  const b = req.body;
  if (await count(me) >= MAX) throw fail(403, "4 devices are already linked. Log one out first.");
  const [r] = await db.query("UPDATE link_requests SET user_id = ?, status = 'ok', box = ?, phone_pub = ? WHERE id = ? AND status = 'qr' AND created_ms > ?",
    [me, String(b.box || "").slice(0, 60000), String(b.phonePub || "").slice(0, 200), String(b.id || ""), Date.now() - WAIT]);
  if (!r.affectedRows) throw fail(400, "This QR code has expired");
  res.json({ ok: true });
}));
router.post("/poll", safe(async (req, res) => {
  const [r] = await db.query("SELECT * FROM link_requests WHERE id = ? AND poll_hash = ?", [String(req.body.id || ""), sha(req.body.secret || "")]);
  const q = r[0];
  if (!q || q.status === "denied" || q.status === "used") return res.json({ status: "denied" });
  if (q.status === "wait" || q.status === "qr") return res.json({ status: Date.now() > Number(q.created_ms) + WAIT ? "expired" : "wait" });
  const [done] = await db.query("UPDATE link_requests SET status = 'used' WHERE id = ? AND status = 'ok'", [q.id]);
  if (!done.affectedRows) return res.json({ status: "denied" });
  if (await count(q.user_id) >= MAX) return res.json({ status: "denied" });
  const [u] = await db.query("SELECT id, username FROM users WHERE id = ?", [q.user_id]);
  const did = rid(), now = Date.now();
  await db.query("INSERT INTO linked_devices (id, user_id, name, created_ms, seen_ms) VALUES (?, ?, ?, ?, ?)", [did, q.user_id, q.name, now, now]);
  const token = jwt.sign({ id: u[0].id, username: u[0].username, did }, process.env.JWT_SECRET, { expiresIn: "7d" });
   await official.notify(q.user_id, "A new device was linked: " + q.name);
  res.json({ status: "ok", token, id: u[0].id, username: u[0].username, box: q.box, phonePub: q.phone_pub });
}));

function who(req) {
  try { return jwt.verify(String(req.headers.authorization || "").slice(7), process.env.JWT_SECRET); }
  catch (e) { throw fail(401, "Please login again"); }
}
// Only the main phone can approve, see and remove devices
async function mainOnly(req) {
  const me = who(req);
  const [r] = await db.query("SELECT secret_hash FROM main_phones WHERE user_id = ?", [me.id]);
  if (me.did || !r.length || r[0].secret_hash !== sha(req.headers["x-device-secret"] || "")) throw fail(403, "Use your main phone");
  return me.id;
}
router.get("/pending", safe(async (req, res) => {
  const me = await mainOnly(req);
  const [r] = await db.query("SELECT id, choices, name, pub, created_ms FROM link_requests WHERE user_id = ? AND status = 'wait' AND created_ms > ? ORDER BY created_ms DESC LIMIT 1", [me, Date.now() - WAIT]);
  const q = r[0];
  res.json({
    count: await count(me),
    request: q ? { id: q.id, name: q.name, pub: q.pub, choices: q.choices.split(",").map(Number), left: Math.ceil((Number(q.created_ms) + WAIT - Date.now()) / 1000) } : null
  });
}));
router.post("/answer", safe(async (req, res) => {
  const me = await mainOnly(req);
  const b = req.body;
  const [r] = await db.query("SELECT num FROM link_requests WHERE id = ? AND user_id = ? AND status = 'wait' AND created_ms > ?", [String(b.id || ""), me, Date.now() - WAIT]);
  if (!r.length) throw fail(400, "This request has ended");
  const ok = Number(b.pick) === r[0].num; // one try only; Deny sends 0
  await db.query("UPDATE link_requests SET status = ?, box = ?, phone_pub = ? WHERE id = ? AND status = 'wait'",
    [ok ? "ok" : "denied", ok ? String(b.box || "").slice(0, 60000) : null, ok ? String(b.phonePub || "").slice(0, 200) : null, b.id]);
  res.json({ ok });
}));
router.get("/devices", safe(async (req, res) => {
  const me = await mainOnly(req);
  const [r] = await db.query("SELECT id, name, created_ms, seen_ms FROM linked_devices WHERE user_id = ? ORDER BY created_ms DESC", [me]);
  res.json({ devices: r });
}));
router.post("/logout", safe(async (req, res) => {
  const me = await mainOnly(req);
  const [gone] = req.body.all
    ? await db.query("SELECT name FROM linked_devices WHERE user_id = ?", [me])
    : await db.query("SELECT name FROM linked_devices WHERE user_id = ? AND id = ?", [me, String(req.body.id || "")]);
  if (req.body.all) await db.query("DELETE FROM linked_devices WHERE user_id = ?", [me]);
  else await db.query("DELETE FROM linked_devices WHERE user_id = ? AND id = ?", [me, String(req.body.id || "")]);
    forget();
  // text before \u001f is shown as the message being replied to
  for (const d of gone) await official.notify(me, "A new device was linked: " + d.name + "\u001f" + d.name + " was logged out from your primary phone.");
  res.json({ ok: true });
}));
// A linked device logging itself out
router.post("/leave", safe(async (req, res) => {
  const me = who(req);
  if (me.did) {
    const [gone] = await db.query("SELECT name FROM linked_devices WHERE id = ? AND user_id = ?", [me.did, me.id]);
    await db.query("DELETE FROM linked_devices WHERE id = ? AND user_id = ?", [me.did, me.id]);
        forget();
    if (gone.length) await official.notify(me.id, "A new device was linked: " + gone[0].name + "\u001f" + gone[0].name + " logged out.");
  }
  res.json({ ok: true });
}));

// server.js uses these to stop logged-out devices
let cutReady = false;
// Remember a good login for 5 minutes, so the database is not asked again
const okCache = new Map();
let okRound = 0;
function forget() { okRound++; okCache.clear(); }
router.forget = forget;
async function alive(user) {
  if (!user) return true;
  const key = user.did || user.id + ":" + user.iat;
  if (okCache.get(key) > Date.now()) return true;
  const round = okRound;
  const ok = await check(user);
  if (ok && round === okRound) okCache.set(key, Date.now() + 5 * 60000);
  return ok;
}
async function check(user) {
  if (!user) return true;
  if (!user.did) {
      if (!cutReady) {
      await db.query("CREATE TABLE IF NOT EXISTS login_cut (user_id INT NOT NULL PRIMARY KEY, cut_s BIGINT NOT NULL)");
      cutReady = true;
    }
    const [c] = await db.query("SELECT cut_s FROM login_cut WHERE user_id = ?", [user.id]);
    return !c.length || Number(user.iat) >= Number(c[0].cut_s);
  }
  await tables();
  const [r] = await db.query("UPDATE linked_devices SET seen_ms = ? WHERE id = ? AND user_id = ?", [Date.now(), user.did, user.id]);
  return r.affectedRows > 0;
}
async function guard(req, res, next) {
  let user = null;
  try { user = jwt.verify(String(req.headers.authorization || "").slice(7), process.env.JWT_SECRET); } catch (e) {}
  try {
    if (await alive(user)) return next();
    res.status(401).json({ error: "Please login again", loggedOut: true });
  } catch (e) { console.error(e); res.status(500).json({ error: "Server error" }); }
}

module.exports = router;
Object.assign(module.exports, { start, alive, guard });
