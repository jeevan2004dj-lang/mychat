const express = require("express");
const jwt = require("jsonwebtoken");
const db = require("../db");

const router = express.Router();
const MAX_MEMBERS = 50;
let io = null;

/* ---------- schema (runs once, safe to repeat) ---------- */
let schemaReady = null;
async function addCol(table, col, def) {
  const [r] = await db.query(
    "SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?",
    [table, col]
  );
  if (r.length === 0) {
    await db.query("ALTER TABLE " + table + " ADD COLUMN " + col + " " + def);
    console.log("Added column " + table + "." + col);
  }
}
function ensureSchema() {
  if (!schemaReady) {
    schemaReady = (async function () {
      await db.query(
        "CREATE TABLE IF NOT EXISTS group_reads (" +
        "group_id INT NOT NULL, user_id INT NOT NULL, " +
        "last_read_id INT NOT NULL DEFAULT 0, " +
        "PRIMARY KEY (group_id, user_id))"
      );
      await addCol("group_messages", "reply_to", "INT NULL");
      await addCol("group_messages", "edited", "TINYINT NOT NULL DEFAULT 0");
      await addCol("group_messages", "deleted", "TINYINT NOT NULL DEFAULT 0");
      await addCol("group_messages", "forwarded", "TINYINT NOT NULL DEFAULT 0");
      await addCol("group_messages", "image_url", "VARCHAR(500) NULL");
      await addCol("group_messages", "media_url", "VARCHAR(500) NULL");
      await addCol("group_messages", "media_type", "VARCHAR(10) NULL");
      await addCol("group_messages", "media_name", "VARCHAR(200) NULL");
      await db.query(
        "CREATE TABLE IF NOT EXISTS group_message_reactions (" +
        "message_id INT NOT NULL, user_id INT NOT NULL, emoji VARCHAR(16) NOT NULL, " +
        "PRIMARY KEY (message_id, user_id))"
      );
      await db.query(
        "CREATE TABLE IF NOT EXISTS group_message_hidden (" +
        "message_id INT NOT NULL, user_id INT NOT NULL, " +
        "PRIMARY KEY (message_id, user_id))"
      );
    })().catch(function (e) {
      schemaReady = null;
      console.error("Group schema error", e);
      throw e;
    });
  }
  return schemaReady;
}
router.ensureSchema = ensureSchema;

router.setIo = function (socketIo) {
  io = socketIo;
};

// Check login token
router.use(function (req, res, next) {
  try {
    const h = String(req.headers.authorization || "");
    const token = h.startsWith("Bearer ") ? h.slice(7) : "";
    req.user = jwt.verify(token, process.env.JWT_SECRET);
    next();
  } catch (e) {
    res.status(401).json({ error: "Please login again" });
  }
});

// Make sure the new columns and tables exist
router.use(async function (req, res, next) {
  try {
    await ensureSchema();
    next();
  } catch (e) {
    res.status(500).json({ error: "Server error" });
  }
});

/* ---------- helpers ---------- */

// Finds the mobile number column name in users table (only once)
let mobileCol;
async function getMobileCol() {
  if (mobileCol !== undefined) return mobileCol;
  mobileCol = null;
  try {
    const [rows] = await db.query(
      "SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users'"
    );
    const have = {};
    rows.forEach(function (r) { have[String(r.COLUMN_NAME).toLowerCase()] = true; });
    const options = ["mobile", "phone", "mobile_number", "phone_number", "mobile_no"];
    for (let i = 0; i < options.length; i++) {
      if (have[options[i]]) {
        mobileCol = options[i];
        break;
      }
    }
  } catch (e) {
    console.error(e);
  }
  return mobileCol;
}

// Find a user by username or mobile number
async function findUser(text) {
  const clean = String(text || "").trim();
  if (!clean) return null;
  const digits = clean.replace(/[^0-9]/g, "");
  const col = await getMobileCol();
  let rows;
  if (col && digits) {
    [rows] = await db.query(
      "SELECT id, username FROM users WHERE LOWER(username) = LOWER(?) OR `" + col + "` = ? OR `" + col + "` = ? LIMIT 1",
      [clean, clean, digits]
    );
  } else {
    [rows] = await db.query(
      "SELECT id, username FROM users WHERE LOWER(username) = LOWER(?) LIMIT 1",
      [clean]
    );
  }
  return rows.length ? { id: Number(rows[0].id), username: rows[0].username } : null;
}

async function getGroup(gid) {
  const [rows] = await db.query(
    "SELECT id, name, avatar_url, created_by AS creator_id, created_at FROM chat_groups WHERE id = ?",
    [gid]
  );
  return rows.length ? rows[0] : null;
}

async function memberIds(gid) {
  const [rows] = await db.query("SELECT user_id FROM group_members WHERE group_id = ?", [gid]);
  return rows.map(function (r) { return Number(r.user_id); });
}

function tell(ids, event, payload) {
  if (!io) return;
  ids.forEach(function (id) {
    io.to("user:" + id).emit(event, payload);
  });
}

function toId(v) {
  const n = Number(v);
  return n > 0 && Math.floor(n) === n ? n : 0;
}

// SQL piece: skip messages that I deleted "for me"
function notHidden(alias) {
  return " AND NOT EXISTS (SELECT 1 FROM group_message_hidden hh WHERE hh.message_id = " + alias + ".id AND hh.user_id = ?)";
}

/* ---------- create a group ---------- */
// body: { name: "Family", members: ["username or mobile", ...] }
router.post("/", async function (req, res) {
  try {
    const me = Number(req.user.id);
    const name = String((req.body && req.body.name) || "").trim().slice(0, 60);
    if (!name) return res.status(400).json({ error: "Type a group name" });

    let list = req.body && (req.body.members || req.body.usernames || []);
    if (!Array.isArray(list)) list = [];

    const ids = [me];
    for (let i = 0; i < list.length; i++) {
      const raw = list[i];
      const txt = raw && typeof raw === "object" ? (raw.username || raw.mobile || raw.id) : raw;
      if (!String(txt || "").trim()) continue;
      const u = await findUser(txt);
      if (!u) return res.status(400).json({ error: "User not found: " + String(txt).trim() });
      if (ids.indexOf(u.id) < 0) ids.push(u.id);
    }
    if (ids.length > MAX_MEMBERS) {
      return res.status(400).json({ error: "A group can have only " + MAX_MEMBERS + " members" });
    }

    const [ins] = await db.query(
      "INSERT INTO chat_groups (name, created_by) VALUES (?, ?)",
      [name, me]
    );
    const gid = ins.insertId;
    // creator first, so he is the oldest member
    for (let i = 0; i < ids.length; i++) {
      await db.query("INSERT IGNORE INTO group_members (group_id, user_id) VALUES (?, ?)", [gid, ids[i]]);
    }

    tell(ids, "group_update", { group_id: gid, action: "created" });
    res.json({ ok: true, id: gid, groupId: gid, name: name, group: { id: gid, name: name, creator_id: me } });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

/* ---------- my groups (for the chat list) ---------- */
router.get("/", async function (req, res) {
  try {
    const me = Number(req.user.id);
    const LASTTXT =
      "CASE WHEN gm.deleted = 1 THEN '🚫 This message was deleted' " +
      "WHEN gm.media_type = 'video' AND gm.text = '' THEN '🎥 Video' " +
      "WHEN gm.media_type = 'audio' AND gm.text = '' THEN '🎤 Voice message' " +
      "WHEN gm.media_type = 'file' AND gm.text = '' THEN '📎 File' " +
      "WHEN gm.image_url IS NOT NULL AND gm.text = '' THEN '📷 Photo' " +
      "ELSE gm.text END";
    const [rows] = await db.query(
      "SELECT g.id, g.name, g.avatar_url, g.created_by AS creator_id, g.created_at, " +
      "(SELECT COUNT(*) FROM group_members m2 WHERE m2.group_id = g.id) AS member_count, " +
      "(SELECT " + LASTTXT + " FROM group_messages gm WHERE gm.group_id = g.id" + notHidden("gm") + " ORDER BY gm.id DESC LIMIT 1) AS last_text, " +
      "(SELECT gm.created_at FROM group_messages gm WHERE gm.group_id = g.id" + notHidden("gm") + " ORDER BY gm.id DESC LIMIT 1) AS last_at, " +
      "(SELECT u.username FROM group_messages gm JOIN users u ON u.id = gm.sender_id WHERE gm.group_id = g.id" + notHidden("gm") + " ORDER BY gm.id DESC LIMIT 1) AS last_sender, " +
      "(SELECT COUNT(*) FROM group_messages gu WHERE gu.group_id = g.id AND gu.sender_id <> ? AND gu.deleted = 0" + notHidden("gu") +
      " AND gu.id > COALESCE((SELECT r.last_read_id FROM group_reads r WHERE r.group_id = g.id AND r.user_id = ?), 0)) AS unread " +
      "FROM chat_groups g JOIN group_members m ON m.group_id = g.id AND m.user_id = ?",
      [me, me, me, me, me, me, me]
    );
    const groups = rows.map(function (r) {
      return {
        id: Number(r.id),
        name: r.name,
        creator_id: Number(r.creator_id),
        is_admin: Number(r.creator_id) === me,
        avatar_url: r.avatar_url || null,
        member_count: Number(r.member_count),
        unread: Number(r.unread) || 0,
        last_time: r.last_at || r.created_at,
        last_sender_name: r.last_sender || "",
        last_text: r.last_text || "",
        last_sender: r.last_sender || "",
        last_at: r.last_at || r.created_at,
        is_group: true
      };
    });
    groups.sort(function (a, b) {
      return new Date(b.last_at).getTime() - new Date(a.last_at).getTime();
    });
    res.json({ groups: groups });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

/* ---------- group info (members) ---------- */
router.get("/:id", async function (req, res) {
  try {
    const me = Number(req.user.id);
    const gid = toId(req.params.id);
    if (!gid) return res.status(400).json({ error: "Invalid group" });

    const g = await getGroup(gid);
    if (!g) return res.status(404).json({ error: "Group not found" });

    const [rows] = await db.query(
      "SELECT u.id, u.username, u.avatar_url, m.joined_at " +
      "FROM group_members m JOIN users u ON u.id = m.user_id " +
      "WHERE m.group_id = ? ORDER BY m.joined_at ASC, u.id ASC",
      [gid]
    );
    const members = rows.map(function (r) {
      return {
        id: Number(r.id),
        user_id: Number(r.id),
        username: r.username,
        avatar_url: r.avatar_url || null,
        joined_at: r.joined_at,
        is_admin: Number(r.id) === Number(g.creator_id)
      };
    });
    const isMember = members.some(function (m) { return m.id === me; });
    if (!isMember) return res.status(403).json({ error: "Not allowed" });

    res.json({
      id: Number(g.id),
      name: g.name,
      avatar_url: g.avatar_url || null,
      creator_id: Number(g.creator_id),
      admin_id: Number(g.creator_id),
      is_admin: Number(g.creator_id) === me,
      max_members: MAX_MEMBERS,
      members: members
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

/* ---------- messages of a group ---------- */
//  - no params: last 200
//  - ?before=ID: 100 older messages than ID
//  - ?before=ID&from=ISO_DATE: all messages from that date up to ID (calendar jump)
//  - ?first=1&from=ISO_DATE: first message on or after that date
//  - ?search=text: ids of matching messages
router.get("/:id/messages", async function (req, res) {
  try {
    const me = Number(req.user.id);
    const gid = toId(req.params.id);
    if (!gid) return res.status(400).json({ error: "Invalid group" });

    const ids = await memberIds(gid);
    if (ids.indexOf(me) < 0) return res.status(403).json({ error: "Not allowed" });

    const search = String(req.query.search || "").trim().slice(0, 100);
    if (search) {
      const like = "%" + search.replace(/[\\%_]/g, "\\$&") + "%";
      const [sm] = await db.query(
        "SELECT gm.id, gm.created_at FROM group_messages gm " +
        "WHERE gm.group_id = ? AND gm.deleted = 0 AND gm.text LIKE ?" + notHidden("gm") +
        " ORDER BY gm.id DESC LIMIT 500",
        [gid, like, me]
      );
      return res.json({ matches: sm });
    }

    const before = Number(req.query.before) || 0;
    const from = req.query.from ? new Date(String(req.query.from)) : null;
    if (req.query.first && from && !isNaN(from.getTime())) {
      const [f] = await db.query(
        "SELECT gm.id, gm.created_at FROM group_messages gm " +
        "WHERE gm.group_id = ? AND gm.created_at >= ?" + notHidden("gm") +
        " ORDER BY gm.created_at ASC, gm.id ASC LIMIT 1",
        [gid, from, me]
      );
      return res.json({ first: f.length ? f[0] : null });
    }

    const params = [gid, me];
    let cond = "";
    let limit = before ? 100 : 200;
    if (before) {
      cond += " AND gm.id < ?";
      params.push(before);
      if (from && !isNaN(from.getTime())) {
        cond += " AND gm.created_at >= ?";
        params.push(from);
        limit = 1000;
      }
    }
    params.push(limit);

    const [rows] = await db.query(
      "SELECT * FROM (" +
      "SELECT gm.id, gm.group_id, gm.sender_id, u.username AS sender_name, gm.text, gm.created_at, " +
      "gm.edited, gm.deleted, gm.forwarded, gm.reply_to, gm.image_url, gm.media_url, gm.media_type, gm.media_name, " +
      "IF(r.text = '' AND r.image_url IS NOT NULL, '📷 Photo', IF(r.text = '' AND r.media_url IS NOT NULL, '📎 File', LEFT(r.text, 200))) AS reply_text, " +
      "r.sender_id AS reply_sender, ru.username AS reply_sender_name, r.deleted AS reply_deleted " +
      "FROM group_messages gm " +
      "LEFT JOIN users u ON u.id = gm.sender_id " +
      "LEFT JOIN group_messages r ON r.id = gm.reply_to " +
      "LEFT JOIN users ru ON ru.id = r.sender_id " +
      "WHERE gm.group_id = ?" + notHidden("gm") + cond +
      " ORDER BY gm.id DESC LIMIT ?" +
      ") t ORDER BY t.id ASC",
      params
    );

    // Are there still older messages?
    let hasOlder = false;
    const ref = rows.length ? Number(rows[0].id) : before;
    if (ref) {
      const [x] = await db.query(
        "SELECT 1 FROM group_messages gm WHERE gm.group_id = ? AND gm.id < ?" + notHidden("gm") + " LIMIT 1",
        [gid, ref, me]
      );
      hasOlder = x.length > 0;
    }

    // Reactions of these messages
    const map = {};
    if (rows.length) {
      const mids = rows.map(function (r) { return Number(r.id); });
      const [rx] = await db.query(
        "SELECT message_id, user_id, emoji FROM group_message_reactions WHERE message_id IN (?)",
        [mids]
      );
      rx.forEach(function (r) {
        const k = Number(r.message_id);
        if (!map[k]) map[k] = [];
        map[k].push({ user_id: Number(r.user_id), emoji: r.emoji });
      });
    }

    const messages = rows.map(function (r) {
      return {
        id: Number(r.id),
        group_id: Number(r.group_id),
        sender_id: Number(r.sender_id),
        sender_name: r.sender_name || "",
        text: r.text,
        created_at: r.created_at,
        edited: Number(r.edited) || 0,
        deleted: Number(r.deleted) || 0,
        forwarded: Number(r.forwarded) || 0,
        reply_to: r.reply_to ? Number(r.reply_to) : null,
        reply_text: r.reply_text || null,
        reply_sender: r.reply_sender ? Number(r.reply_sender) : null,
        reply_sender_name: r.reply_sender_name || "",
        reply_deleted: Number(r.reply_deleted) || 0,
        image_url: r.image_url || null,
        media_url: r.media_url || null,
        media_type: r.media_type || null,
        media_name: r.media_name || null,
        reactions: map[Number(r.id)] || []
      };
    });

    const g = await getGroup(gid);
    res.json({
      me: me,
      admin_id: g ? Number(g.creator_id) : 0,
      name: g ? g.name : "",
      avatar_url: g ? (g.avatar_url || null) : null,
      has_older: hasOlder,
      messages: messages
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

/* ---------- mark group as read ---------- */
router.post("/:id/read", async function (req, res) {
  try {
    const me = Number(req.user.id);
    const gid = toId(req.params.id);
    if (!gid) return res.status(400).json({ error: "Invalid group" });

    const ids = await memberIds(gid);
    if (ids.indexOf(me) < 0) return res.status(403).json({ error: "Not allowed" });

    const nowR = new Date();
    await db.query(
      "INSERT INTO group_receipts (group_id, message_id, user_id, delivered_at, read_at) " +
      "SELECT gm.group_id, gm.id, ?, ?, ? FROM group_messages gm " +
      "WHERE gm.group_id = ? AND gm.sender_id <> ? " +
      "AND gm.id > COALESCE((SELECT r.last_read_id FROM group_reads r WHERE r.group_id = gm.group_id AND r.user_id = ?), 0) " +
      "ON DUPLICATE KEY UPDATE delivered_at = COALESCE(delivered_at, VALUES(delivered_at)), read_at = COALESCE(read_at, VALUES(read_at))",
      [me, nowR, nowR, gid, me, me]
    );
    await db.query(
      "INSERT INTO group_reads (group_id, user_id, last_read_id) " +
      "SELECT ?, ?, COALESCE(MAX(id), 0) FROM group_messages WHERE group_id = ? " +
      "ON DUPLICATE KEY UPDATE last_read_id = VALUES(last_read_id)",
      [gid, me, gid]
    );
    tell(ids, "group_receipt", { group_id: gid });
    if (io) io.to("user:" + me).emit("group_read", { group_id: gid });
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

/* ---------- who got / read a message ---------- */
// Sender: only for own messages. Admin: for any message.
router.get("/:id/messages/:msgId/info", async function (req, res) {
  try {
    const me = Number(req.user.id);
    const gid = toId(req.params.id);
    const mid = toId(req.params.msgId);
    if (!gid || !mid) return res.status(400).json({ error: "Invalid request" });

    const ids = await memberIds(gid);
    if (ids.indexOf(me) < 0) return res.status(403).json({ error: "Not allowed" });

    const g = await getGroup(gid);
    if (!g) return res.status(404).json({ error: "Group not found" });
    const iAmAdmin = Number(g.creator_id) === me;

    const [mm] = await db.query(
      "SELECT sender_id FROM group_messages WHERE id = ? AND group_id = ?",
      [mid, gid]
    );
    if (!mm.length) return res.status(404).json({ error: "Message not found" });
    const senderId = Number(mm[0].sender_id);
    if (senderId !== me && !iAmAdmin) {
      return res.status(403).json({ error: "Only for your own messages" });
    }

    const [rows] = await db.query(
      "SELECT u.id, u.username, r.delivered_at, r.read_at " +
      "FROM group_members m JOIN users u ON u.id = m.user_id " +
      "LEFT JOIN group_receipts r ON r.message_id = ? AND r.user_id = m.user_id " +
      "WHERE m.group_id = ? AND m.user_id <> ? ORDER BY u.username ASC",
      [mid, gid, senderId]
    );
    res.json({
      people: rows.map(function (r) {
        return {
          user_id: Number(r.id),
          username: r.username,
          delivered_at: r.delivered_at || null,
          read_at: r.read_at || null
        };
      })
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

/* ---------- change group name or photo (admin only) ---------- */
// body: { name: "New name" } and/or { avatar_url: "https://res.cloudinary.com/..." } ("" removes the photo)
router.post("/:id/edit", async function (req, res) {
  try {
    const me = Number(req.user.id);
    const gid = toId(req.params.id);
    if (!gid) return res.status(400).json({ error: "Invalid group" });

    const g = await getGroup(gid);
    if (!g) return res.status(404).json({ error: "Group not found" });
    if (Number(g.creator_id) !== me) return res.status(403).json({ error: "Only the admin can change this" });

    const b = req.body || {};
    let name = g.name;
    let avatar = g.avatar_url || null;

    if (typeof b.name === "string") {
      name = b.name.trim().slice(0, 60);
      if (!name) return res.status(400).json({ error: "Type a group name" });
    }
    if (typeof b.avatar_url === "string") {
      const u = b.avatar_url.trim();
      if (u && (u.indexOf("https://res.cloudinary.com/t2npjdqf/") !== 0 || u.length > 500)) {
        return res.status(400).json({ error: "Invalid image" });
      }
      avatar = u || null;
    }

    await db.query("UPDATE chat_groups SET name = ?, avatar_url = ? WHERE id = ?", [name, avatar, gid]);
    const ids = await memberIds(gid);
    tell(ids, "group_update", { group_id: gid, action: "edited" });
    res.json({ ok: true, name: name, avatar_url: avatar });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

/* ---------- add a person (admin only) ---------- */
// body: { username: "name or mobile" }
router.post("/:id/members", async function (req, res) {
  try {
    const me = Number(req.user.id);
    const gid = toId(req.params.id);
    if (!gid) return res.status(400).json({ error: "Invalid group" });

    const g = await getGroup(gid);
    if (!g) return res.status(404).json({ error: "Group not found" });
    if (Number(g.creator_id) !== me) return res.status(403).json({ error: "Only the admin can add people" });

    const b = req.body || {};
    const txt = b.username || b.mobile || b.member || b.identifier || b.query || "";
    const u = await findUser(txt);
    if (!u) return res.status(404).json({ error: "User not found" });

    const ids = await memberIds(gid);
    if (ids.indexOf(u.id) >= 0) return res.status(400).json({ error: u.username + " is already in the group" });
    if (ids.length >= MAX_MEMBERS) {
      return res.status(400).json({ error: "A group can have only " + MAX_MEMBERS + " members" });
    }

    await db.query("INSERT INTO group_members (group_id, user_id) VALUES (?, ?)", [gid, u.id]);
    ids.push(u.id);
    tell(ids, "group_update", { group_id: gid, action: "added", user_id: u.id });
    res.json({ ok: true, user: u });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

/* ---------- remove a person (admin only) ---------- */
router.delete("/:id/members/:userId", async function (req, res) {
  try {
    const me = Number(req.user.id);
    const gid = toId(req.params.id);
    const uid = toId(req.params.userId);
    if (!gid || !uid) return res.status(400).json({ error: "Invalid request" });

    const g = await getGroup(gid);
    if (!g) return res.status(404).json({ error: "Group not found" });
    if (Number(g.creator_id) !== me) return res.status(403).json({ error: "Only the admin can remove people" });
    if (uid === me) return res.status(400).json({ error: "Use Leave group to leave" });

    const ids = await memberIds(gid);
    if (ids.indexOf(uid) < 0) return res.status(404).json({ error: "Not in this group" });

    await db.query("DELETE FROM group_members WHERE group_id = ? AND user_id = ?", [gid, uid]);
    tell(ids, "group_update", { group_id: gid, action: "removed", user_id: uid });
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

/* ---------- leave the group ---------- */
router.post("/:id/leave", async function (req, res) {
  try {
    const me = Number(req.user.id);
    const gid = toId(req.params.id);
    if (!gid) return res.status(400).json({ error: "Invalid group" });

    const g = await getGroup(gid);
    if (!g) return res.status(404).json({ error: "Group not found" });

    const ids = await memberIds(gid);
    if (ids.indexOf(me) < 0) return res.status(403).json({ error: "Not allowed" });

    await db.query("DELETE FROM group_members WHERE group_id = ? AND user_id = ?", [gid, me]);
    const left = ids.filter(function (x) { return x !== me; });

    if (left.length === 0) {
      // last person left: remove the group and everything in it
      await db.query("DELETE r FROM group_message_reactions r JOIN group_messages gm ON gm.id = r.message_id WHERE gm.group_id = ?", [gid]);
      await db.query("DELETE h FROM group_message_hidden h JOIN group_messages gm ON gm.id = h.message_id WHERE gm.group_id = ?", [gid]);
      await db.query("DELETE FROM group_receipts WHERE group_id = ?", [gid]);
      await db.query("DELETE FROM group_reads WHERE group_id = ?", [gid]);
      await db.query("DELETE FROM group_messages WHERE group_id = ?", [gid]);
      await db.query("DELETE FROM chat_groups WHERE id = ?", [gid]);
    } else if (Number(g.creator_id) === me) {
      // admin left: the oldest member becomes admin
      const [oldest] = await db.query(
        "SELECT user_id FROM group_members WHERE group_id = ? ORDER BY joined_at ASC, user_id ASC LIMIT 1",
        [gid]
      );
      if (oldest.length) {
        await db.query("UPDATE chat_groups SET created_by = ? WHERE id = ?", [oldest[0].user_id, gid]);
      }
    }

    tell(ids, "group_update", { group_id: gid, action: "left", user_id: me });
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

module.exports = router;
