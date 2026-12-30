const express = require("express");
const jwt = require("jsonwebtoken");
const db = require("../db");
const groups = require("./groups");

const router = express.Router();
const CL = "https://res.cloudinary.com/t2npjdqf/";
let io, h, app, ready = null, busy = false;

function ensure() {
  if (!ready) ready = (async function () {
    await groups.ensureSchema();
    await db.query("CREATE TABLE IF NOT EXISTS group_scheduled (id INT AUTO_INCREMENT PRIMARY KEY, group_id INT NOT NULL, user_id INT NOT NULL, text TEXT NOT NULL, media_url VARCHAR(500) NULL, media_type VARCHAR(10) NULL, media_name VARCHAR(200) NULL, send_ms BIGINT NOT NULL, repeat_type VARCHAR(10) NOT NULL DEFAULT 'once', repeat_days VARCHAR(20) NULL, INDEX (send_ms), INDEX (group_id, user_id))");
    const [c] = await db.query("SHOW COLUMNS FROM chat_groups LIKE 'members_schedule'");
    if (!c.length) await db.query("ALTER TABLE chat_groups ADD COLUMN members_schedule TINYINT NOT NULL DEFAULT 1");
  })().catch(function (e) { ready = null; throw e; });
  return ready;
}

async function info(gid, uid) {
  const [r] = await db.query("SELECT g.created_by, g.members_schedule, g.only_admins_send, m.is_admin FROM chat_groups g JOIN group_members m ON m.group_id = g.id AND m.user_id = ? WHERE g.id = ?", [uid, gid]);
  if (!r.length) return null;
  const owner = Number(r[0].created_by) === uid;
  const admin = owner || Number(r[0].is_admin) === 1;
  const allow = Number(r[0].members_schedule) === 1;
  return { owner: owner, admin: admin, allow: allow, max: admin ? 5 : 1, can: admin || (allow && !Number(r[0].only_admins_send)) };
}

function clean(b) {
  const at = Number(b.sendAt);
  const type = ["daily", "days"].indexOf(b.repeatType) >= 0 ? b.repeatType : "once";
  const days = (Array.isArray(b.repeatDays) ? b.repeatDays : []).map(Number).filter(function (n) { return n >= 0 && n <= 6; });
  const text = String(b.text || "").trim();
  if (!(at > Date.now() + 30000) || at > Date.now() + 366 * 86400000) return { error: "Pick a future time within one year" };
  if (text.length > 2000) return { error: "Message is too long" };
  if (type === "days" && !days.length) return { error: "Pick at least one day" };
  return { at: at, type: type, days: type === "days" ? days.join(",") : null, text: text };
}

router.use(function (req, res, next) {
  try {
    req.user = jwt.verify(String(req.headers.authorization || "").slice(7), process.env.JWT_SECRET);
    next();
  } catch (e) { res.status(401).json({ error: "Please login again" }); }
});

function route(fn) {
  return async function (req, res) {
    try {
      await ensure();
      const me = Number(req.user.id), gid = Number(req.params.gid);
      const p = await info(gid, me);
      if (!p) return res.status(403).json({ error: "Not allowed" });
      await fn(req, res, me, gid, p);
    } catch (e) {
      console.error(e);
      res.status(500).json({ error: "Server error" });
    }
  };
}
function fail(res, text) { res.status(400).json({ error: text }); }

router.get("/:gid", route(async function (req, res, me, gid, p) {
  const [rows] = await db.query("SELECT s.*, u.username, (g.created_by = s.user_id OR m.is_admin = 1) AS by_admin FROM group_scheduled s JOIN chat_groups g ON g.id = s.group_id LEFT JOIN users u ON u.id = s.user_id LEFT JOIN group_members m ON m.group_id = s.group_id AND m.user_id = s.user_id WHERE s.group_id = ? ORDER BY s.send_ms", [gid]);
  const items = rows.filter(function (r) { return p.admin || Number(r.user_id) === me; }).map(function (r) {
    const mine = Number(r.user_id) === me;
    return Object.assign(r, { mine: mine, canDelete: mine || p.owner || (p.admin && !Number(r.by_admin)) });
  });
  res.json({ items: items, max: p.max, canSchedule: p.can, isAdmin: p.admin, allow: p.allow });
}));

router.post("/:gid/allow", route(async function (req, res, me, gid, p) {
  if (!p.admin) return fail(res, "Only admins can change this");
  await db.query("UPDATE chat_groups SET members_schedule = ? WHERE id = ?", [req.body.on ? 1 : 0, gid]);
  res.json({ ok: true });
}));

router.post("/:gid", route(async function (req, res, me, gid, p) {
  if (!p.can) return fail(res, "Scheduling is turned off for you");
  const c = clean(req.body);
  if (c.error) return fail(res, c.error);
  const md = req.body.media || {};
  const url = String(md.url || "");
  if (url && (url.indexOf(CL) !== 0 || url.length > 500 || ["image", "video", "audio"].indexOf(md.type) < 0)) return fail(res, "Invalid file");
  if (!c.text && !url) return fail(res, "Type a message or pick a file");
  const [n] = await db.query("SELECT COUNT(*) AS n FROM group_scheduled WHERE group_id = ? AND user_id = ?", [gid, me]);
  if (n[0].n >= p.max) return fail(res, "You can have only " + p.max + " waiting message(s)");
  await db.query("INSERT INTO group_scheduled (group_id, user_id, text, media_url, media_type, media_name, send_ms, repeat_type, repeat_days) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    [gid, me, c.text, url || null, url ? md.type : null, url ? String(md.name || "").slice(0, 200) : null, c.at, c.type, c.days]);
  res.json({ ok: true });
}));

router.put("/:gid/:id", route(async function (req, res, me, gid, p) {
  if (!p.can) return fail(res, "Scheduling is turned off for you");
  const c = clean(req.body);
  if (c.error) return fail(res, c.error);
  const [r] = await db.query("UPDATE group_scheduled SET text = ?, send_ms = ?, repeat_type = ?, repeat_days = ? WHERE id = ? AND group_id = ? AND user_id = ? AND (? <> '' OR media_url IS NOT NULL)",
    [c.text, c.at, c.type, c.days, Number(req.params.id), gid, me, c.text]);
  if (!r.affectedRows) return fail(res, "Could not save");
  res.json({ ok: true });
}));

async function remove(row) {
  await db.query("DELETE FROM group_scheduled WHERE id = ?", [row.id]);
  if (row.media_url) app.get("dropFiles")([row.media_url]).catch(console.error);
}

router.delete("/:gid/:id", route(async function (req, res, me, gid, p) {
  const [r] = await db.query("SELECT * FROM group_scheduled WHERE id = ? AND group_id = ?", [Number(req.params.id), gid]);
  if (!r.length) return fail(res, "Already sent or deleted");
  const own = Number(r[0].user_id) === me;
  const other = await info(gid, Number(r[0].user_id));
  if (!own && !p.owner && !(p.admin && !(other && other.admin))) return fail(res, "Not allowed");
  await remove(r[0]);
  res.json({ ok: true });
}));

async function run() {
  if (busy) return;
  busy = true;
  try {
    await ensure();
    const [due] = await db.query("SELECT * FROM group_scheduled WHERE send_ms <= ? ORDER BY send_ms LIMIT 50", [Date.now()]);
    for (const s of due) {
      try {
        const gid = Number(s.group_id), uid = Number(s.user_id);
        const p = await info(gid, uid);
        if (!p || !p.can) { await remove(s); continue; }
        const next = s.repeat_type === "once" ? null : h.next(new Date(Number(s.send_ms)).toISOString(), s.repeat_type, s.repeat_days);
        const [claim] = next
          ? await db.query("UPDATE group_scheduled SET send_ms = ? WHERE id = ? AND send_ms = ?", [next, s.id, s.send_ms])
          : await db.query("DELETE FROM group_scheduled WHERE id = ? AND send_ms = ?", [s.id, s.send_ms]);
        if (!claim.affectedRows) continue;
        const img = s.media_type === "image";
        const msg = {
          group_id: gid, sender_id: uid, text: s.text,
          image_url: img ? s.media_url : null,
          media_url: img ? null : s.media_url,
          media_type: img ? null : s.media_type,
          media_name: s.media_name
        };
        const [ins] = await db.query("INSERT INTO group_messages SET ?", [msg]);
        const [u] = await db.query("SELECT username FROM users WHERE id = ?", [uid]);
        Object.assign(msg, { id: ins.insertId, sender_name: u.length ? u[0].username : "", created_at: new Date().toISOString(), reactions: [] });
        const ids = await groups.memberIds(gid);
        ids.forEach(function (id) { io.to("user:" + id).emit("new_group_message", msg); });
        await h.sent(msg, ids);
      } catch (e) { console.error("Group schedule failed", s.id, e); }
    }
  } catch (e) { console.error(e); }
  busy = false;
}

router.init = function (a, socketIo, helpers) {
  app = a; io = socketIo; h = helpers;
  ensure().catch(console.error);
 setInterval(require("../timer").job(run, "group_scheduled", 60, "SELECT MIN(send_ms) AS t FROM group_scheduled"), 60000);
};
module.exports = router;
