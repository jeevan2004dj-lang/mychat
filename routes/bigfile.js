// routes/bigfile.js - big files in Backblaze B2
// Removed 2 days after everyone downloads, or 5 days after sending
const express = require("express");
const crypto = require("crypto");
const jwt = require("jsonwebtoken");
const db = require("../db");
const router = express.Router();

const DAY = 86400000;
const MAX_FILE = 2 * 1024 * 1024 * 1024;   // 2 GB for one file
const MAX_ALL = 9.5 * 1024 * 1024 * 1024;  // stay inside the free 10 GB

const env = (n) => String(process.env[n] || "").trim();
const enc = (s) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase());
const sha = (s) => crypto.createHash("sha256").update(s).digest("hex");
const hmac = (k, s) => crypto.createHmac("sha256", k).update(s).digest();

// Makes a temporary B2 link. The secret key never leaves the server.
function sign(method, key, seconds, extra) {
  const host = env("B2_ENDPOINT").replace(/^https?:\/\//, "").replace(/\/+$/, "");
  const region = host.split(".")[1];
  const date = new Date().toISOString().replace(/[-:]|\.\d{3}/g, "");
  const scope = date.slice(0, 8) + "/" + region + "/s3/aws4_request";
  const path = "/" + env("B2_BUCKET") + "/" + key.split("/").map(enc).join("/");
  const q = Object.assign({
    "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
    "X-Amz-Credential": env("B2_KEY_ID") + "/" + scope,
    "X-Amz-Date": date,
    "X-Amz-Expires": String(seconds),
    "X-Amz-SignedHeaders": "host"
  }, extra);
  const query = Object.keys(q).sort().map((k) => enc(k) + "=" + enc(q[k])).join("&");
  const request = [method, path, query, "host:" + host + "\n", "host", "UNSIGNED-PAYLOAD"].join("\n");
  const text = ["AWS4-HMAC-SHA256", date, scope, sha(request)].join("\n");
  let k = "AWS4" + env("B2_APP_KEY");
  for (const part of [date.slice(0, 8), region, "s3", "aws4_request"]) k = hmac(k, part);
  return "https://" + host + path + "?" + query + "&X-Amz-Signature=" + hmac(k, text).toString("hex");
}

router.use((req, res, next) => {
  const missing = ["B2_KEY_ID", "B2_APP_KEY", "B2_BUCKET", "B2_ENDPOINT"].filter((n) => !env(n));
  if (missing.length) return res.status(500).json({ error: "Missing in Render: " + missing.join(", ") });
  next();
});

let ready = null;
function tables() {
  if (!ready) ready = (async () => {
    await db.query("CREATE TABLE IF NOT EXISTS big_files (id INT AUTO_INCREMENT PRIMARY KEY, obj_key VARCHAR(300) NOT NULL, owner_id INT NOT NULL, chat_id INT NOT NULL, is_group TINYINT NOT NULL, name VARCHAR(200) NOT NULL, size BIGINT NOT NULL, done TINYINT NOT NULL DEFAULT 0, delete_at BIGINT NOT NULL, removed TINYINT NOT NULL DEFAULT 0)");
    await db.query("CREATE TABLE IF NOT EXISTS big_file_saves (file_id INT NOT NULL, user_id INT NOT NULL, PRIMARY KEY (file_id, user_id))");
    await db.query("CREATE TABLE IF NOT EXISTS big_uploads (file_id INT PRIMARY KEY, upload_id VARCHAR(300) NOT NULL)");
  })().catch((e) => { ready = null; throw e; });
  return ready;
}

async function members(chatId, group) {
  if (group) {
    const [r] = await db.query("SELECT user_id FROM group_members WHERE group_id = ?", [chatId]);
    return r.map((x) => Number(x.user_id));
  }
  const [r] = await db.query("SELECT user1_id, user2_id FROM chats WHERE id = ?", [chatId]);
  return r.length ? [Number(r[0].user1_id), Number(r[0].user2_id)] : [];
}

// Deletes old files from B2
async function sweep() {
  await tables();
  const [rows] = await db.query("SELECT id, obj_key FROM big_files WHERE removed = 0 AND delete_at < ? LIMIT 50", [Date.now()]);
  for (const f of rows) {
    const r = await fetch(sign("DELETE", f.obj_key, 600), { method: "DELETE" });
       const [u] = await db.query("SELECT upload_id FROM big_uploads WHERE file_id = ?", [f.id]);
    if (u.length) await fetch(sign("DELETE", f.obj_key, 600, { uploadId: u[0].upload_id }), { method: "DELETE" });
    if (r.ok || r.status === 404) await db.query("UPDATE big_files SET removed = 1 WHERE id = ?", [f.id]);
  }
}
const clean = () => sweep().catch((e) => console.error("bigfile sweep", e.message));
setTimeout(clean, 30000).unref();
setInterval(clean, 3600000).unref();

// Login check for every route here
router.use(async (req, res, next) => {
  try { req.me = Number(jwt.verify(String(req.headers.authorization || "").slice(7), process.env.JWT_SECRET).id); }
  catch (e) { return res.status(401).json({ error: "Please login again" }); }
  try { await tables(); next(); } catch (e) { console.error(e); res.status(500).json({ error: "Server error" }); }
});

const safe = (fn) => (req, res) => fn(req, res).catch((e) => { console.error(e); res.status(500).json({ error: "Server error" }); });

// Finds the file and checks that this user is in that chat
async function find(req, res) {
  const [r] = await db.query("SELECT * FROM big_files WHERE id = ?", [Number(req.params.id) || 0]);
  const f = r[0];
  const list = f ? await members(f.chat_id, f.is_group) : [];
  if (!f || !list.includes(req.me)) { res.status(404).json({ error: "File not found" }); return null; }
  if (f.removed || Number(f.delete_at) < Date.now()) { res.status(410).json({ error: "Expired, ask to send again" }); return null; }
  f.members = list;
  return f;
}

router.post("/start", safe(async (req, res) => {
  const chatId = Number(req.body.chatId) || 0;
  const group = req.body.group ? 1 : 0;
  const size = Number(req.body.size) || 0;
  const name = String(req.body.name || "file").replace(/[\/\\"\r\n]/g, "_").slice(-100);
  if (!(await members(chatId, group)).includes(req.me)) return res.status(403).json({ error: "Not your chat" });
  if (size <= 0 || size > MAX_FILE) return res.status(400).json({ error: "File must be under 2 GB" });
  const [u] = await db.query("SELECT COALESCE(SUM(size), 0) AS used FROM big_files WHERE removed = 0");
  if (Number(u[0].used) + size > MAX_ALL) return res.status(507).json({ error: "Storage full, try later" });
  const key = "big/" + crypto.randomBytes(12).toString("hex") + "/" + name;
  const [ins] = await db.query("INSERT INTO big_files (obj_key, owner_id, chat_id, is_group, name, size, delete_at) VALUES (?, ?, ?, ?, ?, ?, ?)", [key, req.me, chatId, group, name, size, Date.now() + DAY]);
  const x = await (await fetch(sign("POST", key, 600, { uploads: "" }), { method: "POST" })).text();
  const up = (x.match(/<UploadId>([^<]+)/) || [])[1];
  if (!up) return res.status(502).json({ error: "Storage did not start" });
  await db.query("INSERT INTO big_uploads (file_id, upload_id) VALUES (?, ?)", [ins.insertId, up]);
  res.json({ id: ins.insertId });
}));
// Upload in parts, so it can stop and continue
async function mine(req, res) {
  const f = await find(req, res);
  if (!f) return null;
  if (Number(f.owner_id) !== req.me) { res.status(403).json({ error: "Not allowed" }); return null; }
  const [u] = await db.query("SELECT upload_id FROM big_uploads WHERE file_id = ?", [f.id]);
  f.upload = u.length ? u[0].upload_id : "";
  return f;
}
async function listParts(f) {
  const r = await fetch(sign("GET", f.obj_key, 600, { uploadId: f.upload }));
  if (!r.ok) return null;
  const x = await r.text();
  return (x.match(/<Part>[\s\S]*?<\/Part>/g) || []).map((p) => ({ n: Number(p.match(/<PartNumber>(\d+)/)[1]), tag: p.match(/<ETag>([^<]+)/)[1] }));
}
router.get("/:id/parts", safe(async (req, res) => {
  const f = await mine(req, res);
  if (!f) return;
  if (f.done) return res.json({ finished: true });
  const parts = await listParts(f);
  if (!parts) return res.status(404).json({ error: "Upload lost, starting again" });
  res.json({ done: parts.map((p) => p.n) });
}));
router.post("/:id/part", safe(async (req, res) => {
  const f = await mine(req, res);
  if (!f) return;
  const n = Number(req.body.n) || 0;
  if (f.done || n < 1 || n > 400) return res.status(400).json({ error: "Bad part" });
  res.json({ url: sign("PUT", f.obj_key, 3600, { partNumber: String(n), uploadId: f.upload }) });
}));
router.post("/:id/complete", safe(async (req, res) => {
  const f = await mine(req, res);
  if (!f) return;
  const parts = await listParts(f);
  if (!parts || !parts.length) return res.status(404).json({ error: "Upload lost, starting again" });
  const xml = "<CompleteMultipartUpload>" + parts.map((p) => "<Part><PartNumber>" + p.n + "</PartNumber><ETag>" + p.tag + "</ETag></Part>").join("") + "</CompleteMultipartUpload>";
  const r = await fetch(sign("POST", f.obj_key, 600, { uploadId: f.upload }), { method: "POST", body: xml });
  const t = await r.text();
  if (!r.ok || t.includes("<Error>")) return res.status(500).json({ error: "Could not join the file" });
  res.json({ ok: true });
}));
// Called after the upload finishes: saves the real size, starts the 5 days
router.post("/:id/done", safe(async (req, res) => {
  const f = await find(req, res);
  if (!f) return;
  if (Number(f.owner_id) !== req.me || f.done) return res.status(403).json({ error: "Not allowed" });
  const h = await fetch(sign("HEAD", f.obj_key, 600), { method: "HEAD" });
  const size = Number(h.headers.get("content-length"));
  if (!h.ok || !size) return res.status(400).json({ error: "Upload not finished" });
  const over = size > MAX_FILE;
  await db.query("UPDATE big_files SET done = 1, size = ?, delete_at = ? WHERE id = ?", [size, over ? 0 : Date.now() + 5 * DAY, f.id]);
  if (over) return res.status(400).json({ error: "File must be under 2 GB" });
  res.json({ ok: true });
}));

router.get("/:id/link", safe(async (req, res) => {
  const f = await find(req, res);
  if (!f) return;
  res.json({ name: f.name, size: Number(f.size), expires: Number(f.delete_at), url: sign("GET", f.obj_key, 3600, { "response-content-disposition": "attachment; filename*=UTF-8''" + enc(f.name) }) });
}));

// Called after a download: when all have it, delete in 2 days
router.post("/:id/downloaded", safe(async (req, res) => {
  const f = await find(req, res);
  if (!f) return;
  await db.query("INSERT IGNORE INTO big_file_saves (file_id, user_id) VALUES (?, ?)", [f.id, req.me]);
  const [s] = await db.query("SELECT user_id FROM big_file_saves WHERE file_id = ?", [f.id]);
  const got = s.map((x) => Number(x.user_id));
  const all = f.members.every((id) => id === Number(f.owner_id) || got.includes(id));
  if (all) await db.query("UPDATE big_files SET delete_at = LEAST(delete_at, ?) WHERE id = ?", [Date.now() + 2 * DAY, f.id]);
  res.json({ ok: true });
}));

module.exports = router;
