const express = require("express");
const jwt = require("jsonwebtoken");
const db = require("../db");

const router = express.Router();
const MAX_MEMBERS = 50;
const MAX_PINS = 3;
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

      // my own settings for each group (pin, mute, hide and lock, delete for me, my look)
      await db.query(
        "CREATE TABLE IF NOT EXISTS group_prefs (" +
        "group_id INT NOT NULL, user_id INT NOT NULL, " +
        "pinned TINYINT NOT NULL DEFAULT 0, " +
        "muted TINYINT NOT NULL DEFAULT 0, " +
        "locked TINYINT NOT NULL DEFAULT 0, " +
        "cleared_upto INT NOT NULL DEFAULT 0, " +
        "appearance MEDIUMTEXT NULL, " +
        "PRIMARY KEY (group_id, user_id))"
      );
      // specific people the admin allowed to get older messages
      await db.query(
        "CREATE TABLE IF NOT EXISTS group_older_allowed (" +
        "group_id INT NOT NULL, user_id INT NOT NULL, " +
        "PRIMARY KEY (group_id, user_id))"
      );
      // first message id a member can see (0 = everything; old members keep 0)
      await addCol("group_members", "visible_from", "INT NOT NULL DEFAULT 0");
      // admin switches for older messages and the group's default look
      await addCol("chat_groups", "older_allowed", "TINYINT NOT NULL DEFAULT 0");
      await addCol("chat_groups", "older_mode", "VARCHAR(10) NOT NULL DEFAULT 'all'");
      await addCol("chat_groups", "appearance_default", "MEDIUMTEXT NULL");

      // STEP 1: extra admins, system notices, description, original creator
      await addCol("group_members", "is_admin", "TINYINT NOT NULL DEFAULT 0");
      await addCol("group_messages", "is_system", "TINYINT NOT NULL DEFAULT 0");
      await addCol("chat_groups", "description", "VARCHAR(500) NULL");
      await addCol("chat_groups", "original_creator", "INT NULL");
      await db.query("UPDATE chat_groups SET original_creator = created_by WHERE original_creator IS NULL");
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
    "SELECT id, name, avatar_url, description, original_creator, created_by AS creator_id, created_at, older_allowed, older_mode, " +
    "(appearance_default IS NOT NULL AND appearance_default <> '') AS has_default_look " +
    "FROM chat_groups WHERE id = ?",
    [gid]
  );
  return rows.length ? rows[0] : null;
}

// Owner (created_by) or a member with is_admin = 1
async function isAdminOf(gid, uid) {
  const [r] = await db.query(
    "SELECT 1 FROM chat_groups g WHERE g.id = ? AND (g.created_by = ? OR EXISTS " +
    "(SELECT 1 FROM group_members m WHERE m.group_id = g.id AND m.user_id = ? AND m.is_admin = 1))",
    [gid, uid, uid]
  );
  return r.length > 0;
}

async function userName(uid) {
  const [r] = await db.query("SELECT username FROM users WHERE id = ?", [uid]);
  return r.length ? r[0].username : "Someone";
}

// A system notice ("X added Y") saved as a message and sent to every member
async function addNotice(gid, actorId, text) {
  try {
    const [ins] = await db.query(
      "INSERT INTO group_messages (group_id, sender_id, text, is_system) VALUES (?, ?, ?, 1)",
      [gid, actorId, text]
    );
    const ids = await memberIds(gid);
    tell(ids, "new_group_message", {
      id: ins.insertId,
      group_id: gid,
      sender_id: actorId,
      sender_name: "",
      text: text,
      created_at: new Date().toISOString(),
      edited: 0,
      deleted: 0,
      forwarded: 0,
      reply_to: null,
      reply_text: null,
      reply_sender: null,
      reply_sender_name: "",
      reply_deleted: 0,
      image_url: null,
      media_url: null,
      media_type: null,
      media_name: null,
      reactions: [],
      is_system: 1
    });
  } catch (e) {
    console.error("Could not add notice", e);
  }
}

async function memberIds(gid) {
  const [rows] = await db.query("SELECT user_id FROM group_members WHERE group_id = ?", [gid]);
  return rows.map(function (r) { return Number(r.user_id); });
}

async function isMemberOf(gid, uid) {
  const [rows] = await db.query("SELECT 1 FROM group_members WHERE group_id = ? AND user_id = ?", [gid, uid]);
  return rows.length > 0;
}

// What this member may see: visibleFrom (first allowed message id) and cleared (delete for me)
// low = every message with id <= low is NOT shown to this member
async function viewInfo(gid, uid) {
  const [r] = await db.query(
    "SELECT m.visible_from, COALESCE(p.cleared_upto, 0) AS cleared " +
    "FROM group_members m LEFT JOIN group_prefs p ON p.group_id = m.group_id AND p.user_id = m.user_id " +
    "WHERE m.group_id = ? AND m.user_id = ?",
    [gid, uid]
  );
  if (!r.length) return null;
  const vf = Number(r[0].visible_from) || 0;
  const cl = Number(r[0].cleared) || 0;
  return { visibleFrom: vf, cleared: cl, low: Math.max(vf - 1, cl, 0) };
}

// Is this member allowed (by the admin) to get older messages?
async function canGetOlder(gid, uid) {
  const [g] = await db.query("SELECT older_allowed, older_mode FROM chat_groups WHERE id = ?", [gid]);
  if (!g.length || Number(g[0].older_allowed) !== 1) return false;
  if (g[0].older_mode !== "some") return true;
  const [x] = await db.query("SELECT 1 FROM group_older_allowed WHERE group_id = ? AND user_id = ?", [gid, uid]);
  return x.length > 0;
}

// Are there older messages hidden from this member (because he joined later)?
async function hasHiddenOlder(gid, uid, vi) {
  if (!vi || vi.visibleFrom <= 0) return false;
  const [x] = await db.query(
    "SELECT 1 FROM group_messages gm WHERE gm.group_id = ? AND gm.id < ? AND gm.id > ?" + notHidden("gm") + " LIMIT 1",
    [gid, vi.visibleFrom, vi.cleared, uid]
  );
  return x.length > 0;
}

// Does this person have "read receipts" turned on?
async function receiptsOn(uid) {
  try {
    const [r] = await db.query("SELECT priv_receipts FROM users WHERE id = ?", [uid]);
    return !r.length || Number(r[0].priv_receipts) !== 0;
  } catch (e) {
    return true;
  }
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

function cleanIdList(v) {
  const out = [];
  (Array.isArray(v) ? v : []).forEach(function (x) {
    const n = toId(x);
    if (n && out.indexOf(n) < 0) out.push(n);
  });
  return out.slice(0, MAX_MEMBERS);
}

// SQL piece: skip messages that I deleted "for me"
function notHidden(alias) {
  return " AND NOT EXISTS (SELECT 1 FROM group_message_hidden hh WHERE hh.message_id = " + alias + ".id AND hh.user_id = ?)";
}

// Save one of my settings (pinned / muted / locked) for a group
async function setPref(gid, uid, col, val) {
  await db.query(
    "INSERT INTO group_prefs (group_id, user_id, " + col + ") VALUES (?, ?, ?) " +
    "ON DUPLICATE KEY UPDATE " + col + " = VALUES(" + col + ")",
    [gid, uid, val]
  );
}

// Look (appearance) text helpers. The look is stored exactly as the page sends it.
function packLook(v) {
  if (v === null || v === undefined || v === "") return null;
  const s = typeof v === "string" ? v : JSON.stringify(v);
  if (s.length > 200000) return "TOO_BIG";
  return s;
}
function parseLook(s) {
  if (!s) return null;
  try { return JSON.parse(s); } catch (e) { return s; }
}

// Remove everything that belongs to a person who left (or was removed)
async function dropMemberStuff(gid, uid) {
  try {
    await db.query("DELETE FROM group_prefs WHERE group_id = ? AND user_id = ?", [gid, uid]);
    await db.query("DELETE FROM group_older_allowed WHERE group_id = ? AND user_id = ?", [gid, uid]);
    await db.query("DELETE FROM reminders WHERE user_id = ? AND chat_id = ? AND is_group = 1", [uid, gid]);
  } catch (e) {
    console.error(e);
  }
}

/* ---------- list of my groups (normal list or locked list) ---------- */
async function buildList(me, lockedFlag) {
  const LASTTXT =
    "CASE WHEN gm.deleted = 1 THEN '🚫 This message was deleted' " +
    "WHEN gm.media_type = 'video' AND gm.text = '' THEN '🎥 Video' " +
    "WHEN gm.media_type = 'audio' AND gm.text = '' THEN '🎤 Voice message' " +
    "WHEN gm.media_type = 'file' AND gm.text = '' THEN '📎 File' " +
    "WHEN gm.image_url IS NOT NULL AND gm.text = '' THEN '📷 Photo' " +
    "ELSE gm.text END";
  // messages with id <= LOW are not for me (joined later, or I deleted the chat for me)
  const LOW = "GREATEST(m.visible_from - 1, COALESCE(p.cleared_upto, 0))";
  const [rows] = await db.query(
    "SELECT g.id, g.name, g.avatar_url, g.created_by AS creator_id, g.created_at, " +
    "COALESCE(p.pinned, 0) AS pinned, COALESCE(p.muted, 0) AS muted, COALESCE(p.locked, 0) AS locked, " +
    "(SELECT COUNT(*) FROM group_members m2 WHERE m2.group_id = g.id) AS member_count, " +
    "(SELECT " + LASTTXT + " FROM group_messages gm WHERE gm.group_id = g.id AND gm.id > " + LOW + notHidden("gm") + " ORDER BY gm.id DESC LIMIT 1) AS last_text, " +
    "(SELECT gm.created_at FROM group_messages gm WHERE gm.group_id = g.id AND gm.id > " + LOW + notHidden("gm") + " ORDER BY gm.id DESC LIMIT 1) AS last_at, " +
    "(SELECT u.username FROM group_messages gm JOIN users u ON u.id = gm.sender_id WHERE gm.group_id = g.id AND gm.id > " + LOW + notHidden("gm") + " ORDER BY gm.id DESC LIMIT 1) AS last_sender, " +
    "(SELECT COUNT(*) FROM group_messages gu WHERE gu.group_id = g.id AND gu.sender_id <> ? AND gu.deleted = 0 AND gu.is_system = 0 AND gu.id > " + LOW + notHidden("gu") +
    " AND gu.id > COALESCE((SELECT r.last_read_id FROM group_reads r WHERE r.group_id = g.id AND r.user_id = ?), 0)) AS unread " +
    "FROM chat_groups g JOIN group_members m ON m.group_id = g.id AND m.user_id = ? " +
    "LEFT JOIN group_prefs p ON p.group_id = g.id AND p.user_id = ? " +
    "WHERE COALESCE(p.locked, 0) = ?",
    [me, me, me, me, me, me, me, me, lockedFlag ? 1 : 0]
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
      pinned: Number(r.pinned) === 1,
      muted: Number(r.muted) === 1,
      locked: Number(r.locked) === 1,
      last_time: r.last_at || r.created_at,
      last_sender_name: r.last_sender || "",
      last_text: r.last_text || "",
      last_sender: r.last_sender || "",
      last_at: r.last_at || r.created_at,
      is_group: true
    };
  });
  groups.sort(function (a, b) {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    return new Date(b.last_at).getTime() - new Date(a.last_at).getTime();
  });
  return groups;
}

// Used by routes/chats.js (after it checked the lock code)
router.lockedGroups = async function (uid) {
  await ensureSchema();
  return buildList(Number(uid), 1);
};
router.unlockGroups = async function (uid, groupIds) {
  await ensureSchema();
  uid = Number(uid);
  const list = cleanIdList(groupIds);
  if (!list.length) return 0;
  const [r] = await db.query(
    "UPDATE group_prefs SET locked = 0 WHERE user_id = ? AND group_id IN (?)",
    [uid, list]
  );
  tell([uid], "group_update", { group_id: 0, action: "prefs" });
  return r.affectedRows || 0;
};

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
      "INSERT INTO chat_groups (name, created_by, original_creator) VALUES (?, ?, ?)",
      [name, me, me]
    );
    const gid = ins.insertId;
    // creator first, so he is the oldest member
    for (let i = 0; i < ids.length; i++) {
      await db.query("INSERT IGNORE INTO group_members (group_id, user_id) VALUES (?, ?)", [gid, ids[i]]);
    }

    tell(ids, "group_update", { group_id: gid, action: "created" });
    await addNotice(gid, me, (await userName(me)) + ' created group "' + name + '"');
    res.json({ ok: true, id: gid, groupId: gid, name: name, group: { id: gid, name: name, creator_id: me } });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

/* ---------- my groups (for the chat list) ---------- */
// Locked groups are NOT here. They come only through the locked page.
router.get("/", async function (req, res) {
  try {
    const me = Number(req.user.id);
    const groups = await buildList(me, 0);
    res.json({ groups: groups });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

/* ---------- group info (members) ---------- */
// ?limit=10&offset=0 gives the members page by page. Without limit, all members come.
router.get("/:id", async function (req, res) {
  try {
    const me = Number(req.user.id);
    const gid = toId(req.params.id);
    if (!gid) return res.status(400).json({ error: "Invalid group" });

    const g = await getGroup(gid);
    if (!g) return res.status(404).json({ error: "Group not found" });

    const vi = await viewInfo(gid, me);
    if (!vi) return res.status(403).json({ error: "Not allowed" });

    const [tot] = await db.query("SELECT COUNT(*) AS n FROM group_members WHERE group_id = ?", [gid]);
    const total = Number(tot[0].n);

    const offset = Math.max(0, Number(req.query.offset) || 0);
    let limit = Number(req.query.limit) || 0;
    if (limit < 0) limit = 0;
    if (limit > 100) limit = 100;

    let sql =
      "SELECT u.id, u.username, u.avatar_url, m.joined_at, m.is_admin " +
      "FROM group_members m JOIN users u ON u.id = m.user_id " +
      "WHERE m.group_id = ? ORDER BY m.joined_at ASC, u.id ASC";
    const params = [gid];
    if (limit) {
      sql += " LIMIT ? OFFSET ?";
      params.push(limit, offset);
    }
    const [rows] = await db.query(sql, params);
    const members = rows.map(function (r) {
      return {
        id: Number(r.id),
        user_id: Number(r.id),
        username: r.username,
        avatar_url: r.avatar_url || null,
        joined_at: r.joined_at,
        is_admin: Number(r.id) === Number(g.creator_id) || Number(r.is_admin) === 1,
        is_owner: Number(r.id) === Number(g.creator_id)
      };
    });

    const iAmAdmin = await isAdminOf(gid, me);
    const [cb] = await db.query("SELECT username FROM users WHERE id = ?", [g.original_creator || g.creator_id]);

    // my own settings
    const [pp] = await db.query(
      "SELECT pinned, muted, locked FROM group_prefs WHERE group_id = ? AND user_id = ?",
      [gid, me]
    );
    const mine = pp.length ? pp[0] : {};

    // older messages
    let olderUsers = [];
    if (iAmAdmin) {
      const [ou] = await db.query("SELECT user_id FROM group_older_allowed WHERE group_id = ?", [gid]);
      olderUsers = ou.map(function (r) { return Number(r.user_id); });
    }
    const hidden = await hasHiddenOlder(gid, me, vi);
    const canGet = hidden ? await canGetOlder(gid, me) : false;

    res.json({
      id: Number(g.id),
      name: g.name,
      avatar_url: g.avatar_url || null,
      description: g.description || "",
      created_at: g.created_at,
      created_by_name: cb.length ? cb[0].username : "",
      creator_id: Number(g.creator_id),
      admin_id: Number(g.creator_id),
      is_admin: iAmAdmin,
      max_members: MAX_MEMBERS,
      member_total: total,
      has_more: limit ? offset + members.length < total : false,
      members: members,
      pinned: Number(mine.pinned) === 1,
      muted: Number(mine.muted) === 1,
      locked: Number(mine.locked) === 1,
      older_allowed: Number(g.older_allowed) === 1,
      older_mode: g.older_mode === "some" ? "some" : "all",
      older_users: olderUsers,
      has_hidden_older: hidden,
      can_get_older: canGet,
      has_default_look: Number(g.has_default_look) === 1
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
// A member never gets messages from before he joined (unless he used "Get older messages"),
// and never gets messages he deleted with "Delete" on the whole group.
router.get("/:id/messages", async function (req, res) {
  try {
    const me = Number(req.user.id);
    const gid = toId(req.params.id);
    if (!gid) return res.status(400).json({ error: "Invalid group" });

    const vi = await viewInfo(gid, me);
    if (!vi) return res.status(403).json({ error: "Not allowed" });

    const search = String(req.query.search || "").trim().slice(0, 100);
    if (search) {
      const like = "%" + search.replace(/[\\%_]/g, "\\$&") + "%";
      const [sm] = await db.query(
        "SELECT gm.id, gm.created_at FROM group_messages gm " +
        "WHERE gm.group_id = ? AND gm.deleted = 0 AND gm.text LIKE ?" + notHidden("gm") +
        " AND gm.id > ? ORDER BY gm.id DESC LIMIT 500",
        [gid, like, me, vi.low]
      );
      return res.json({ matches: sm });
    }

    const before = Number(req.query.before) || 0;
    const from = req.query.from ? new Date(String(req.query.from)) : null;
    if (req.query.first && from && !isNaN(from.getTime())) {
      const [f] = await db.query(
        "SELECT gm.id, gm.created_at FROM group_messages gm " +
        "WHERE gm.group_id = ? AND gm.created_at >= ?" + notHidden("gm") +
        " AND gm.id > ? ORDER BY gm.created_at ASC, gm.id ASC LIMIT 1",
        [gid, from, me, vi.low]
      );
      return res.json({ first: f.length ? f[0] : null });
    }

    const params = [gid, me, vi.low];
    let cond = " AND gm.id > ?";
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
      "gm.edited, gm.deleted, gm.is_system, gm.forwarded, gm.reply_to, gm.image_url, gm.media_url, gm.media_type, gm.media_name, " +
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

    // Are there still older messages (that I am allowed to see)?
    let hasOlder = false;
    const ref = rows.length ? Number(rows[0].id) : before;
    if (ref) {
      const [x] = await db.query(
        "SELECT 1 FROM group_messages gm WHERE gm.group_id = ? AND gm.id < ?" + notHidden("gm") +
        " AND gm.id > ? LIMIT 1",
        [gid, ref, me, vi.low]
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
        is_system: Number(r.is_system) || 0,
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

    // Older messages that are hidden because I joined later (for the "Get older messages" button)
    const hiddenOlder = await hasHiddenOlder(gid, me, vi);
    const canGet = hiddenOlder ? await canGetOlder(gid, me) : false;

    const g = await getGroup(gid);
    res.json({
      me: me,
      admin_id: g ? Number(g.creator_id) : 0,
      is_admin: await isAdminOf(gid, me),
      name: g ? g.name : "",
      avatar_url: g ? (g.avatar_url || null) : null,
      has_older: hasOlder,
      has_hidden_older: hiddenOlder,
      can_get_older: canGet,
      messages: messages
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

/* ---------- Get older messages (one tap = all of them, only if the admin allowed) ---------- */
router.post("/:id/older", async function (req, res) {
  try {
    const me = Number(req.user.id);
    const gid = toId(req.params.id);
    if (!gid) return res.status(400).json({ error: "Invalid group" });

    const vi = await viewInfo(gid, me);
    if (!vi) return res.status(403).json({ error: "Not allowed" });
    if (vi.visibleFrom <= 0) return res.json({ ok: true });

    const ok = await canGetOlder(gid, me);
    if (!ok) return res.status(403).json({ error: "The admin has not allowed older messages", code: "not_allowed" });

    await db.query("UPDATE group_members SET visible_from = 0 WHERE group_id = ? AND user_id = ?", [gid, me]);
    tell([me], "group_update", { group_id: gid, action: "older" });
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

/* ---------- Older messages switch (admins) ---------- */
// body: { allowed: true/false, mode: "all" | "some", userIds: [ids] }
router.post("/:id/older-settings", async function (req, res) {
  try {
    const me = Number(req.user.id);
    const gid = toId(req.params.id);
    if (!gid) return res.status(400).json({ error: "Invalid group" });

    const g = await getGroup(gid);
    if (!g) return res.status(404).json({ error: "Group not found" });
    if (!(await isAdminOf(gid, me))) return res.status(403).json({ error: "Only admins can change this" });

    const b = req.body || {};
    const allowed = !!b.allowed;
    const mode = b.mode === "some" ? "some" : "all";
    const members = await memberIds(gid);
    const picked = cleanIdList(b.userIds || b.user_ids).filter(function (x) { return members.indexOf(x) >= 0; });
    if (allowed && mode === "some" && picked.length === 0) {
      return res.status(400).json({ error: "Pick at least one person" });
    }

    await db.query("UPDATE chat_groups SET older_allowed = ?, older_mode = ? WHERE id = ?", [allowed ? 1 : 0, mode, gid]);
    await db.query("DELETE FROM group_older_allowed WHERE group_id = ?", [gid]);
    if (allowed && mode === "some") {
      await db.query(
        "INSERT IGNORE INTO group_older_allowed (group_id, user_id) VALUES ?",
        [picked.map(function (id) { return [gid, id]; })]
      );
    }
    tell(members, "group_update", { group_id: gid, action: "older_settings" });
    res.json({
      ok: true,
      older_allowed: allowed,
      older_mode: mode,
      older_users: allowed && mode === "some" ? picked : []
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

/* ---------- mark group as read ---------- */
// The unread count always clears. "Read" time is saved only if my read receipts are ON.
router.post("/:id/read", async function (req, res) {
  try {
    const me = Number(req.user.id);
    const gid = toId(req.params.id);
    if (!gid) return res.status(400).json({ error: "Invalid group" });

    const vi = await viewInfo(gid, me);
    if (!vi) return res.status(403).json({ error: "Not allowed" });
    const ids = await memberIds(gid);

    const on = await receiptsOn(me);
    const nowR = new Date();
    await db.query(
      "INSERT INTO group_receipts (group_id, message_id, user_id, delivered_at, read_at) " +
      "SELECT gm.group_id, gm.id, ?, ?, ? FROM group_messages gm " +
      "WHERE gm.group_id = ? AND gm.sender_id <> ? AND gm.id > ? " +
      "AND gm.id > COALESCE((SELECT r.last_read_id FROM group_reads r WHERE r.group_id = gm.group_id AND r.user_id = ?), 0) " +
      "ON DUPLICATE KEY UPDATE delivered_at = COALESCE(delivered_at, VALUES(delivered_at)), read_at = COALESCE(read_at, VALUES(read_at))",
      [me, nowR, on ? nowR : null, gid, me, Math.max(vi.visibleFrom - 1, 0), me]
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
// Sender: only for own messages. Admins: for any message.
// If my own read receipts are OFF, I do not see who read it (like chats).
router.get("/:id/messages/:msgId/info", async function (req, res) {
  try {
    const me = Number(req.user.id);
    const gid = toId(req.params.id);
    const mid = toId(req.params.msgId);
    if (!gid || !mid) return res.status(400).json({ error: "Invalid request" });

    if (!(await isMemberOf(gid, me))) return res.status(403).json({ error: "Not allowed" });

    const g = await getGroup(gid);
    if (!g) return res.status(404).json({ error: "Group not found" });
    const iAmAdmin = await isAdminOf(gid, me);

    const [mm] = await db.query(
      "SELECT sender_id FROM group_messages WHERE id = ? AND group_id = ?",
      [mid, gid]
    );
    if (!mm.length) return res.status(404).json({ error: "Message not found" });
    const senderId = Number(mm[0].sender_id);
    if (senderId !== me && !iAmAdmin) {
      return res.status(403).json({ error: "Only for your own messages" });
    }

    const showRead = await receiptsOn(me);
    const [rows] = await db.query(
      "SELECT u.id, u.username, r.delivered_at, r.read_at " +
      "FROM group_members m JOIN users u ON u.id = m.user_id " +
      "LEFT JOIN group_receipts r ON r.message_id = ? AND r.user_id = m.user_id " +
      "WHERE m.group_id = ? AND m.user_id <> ? AND m.visible_from <= ? ORDER BY u.username ASC",
      [mid, gid, senderId, mid]
    );
    res.json({
      people: rows.map(function (r) {
        return {
          user_id: Number(r.id),
          username: r.username,
          delivered_at: r.delivered_at || null,
          read_at: showRead ? (r.read_at || null) : null
        };
      })
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

/* ---------- who reacted with what ---------- */
router.get("/:id/messages/:msgId/reactions", async function (req, res) {
  try {
    const me = Number(req.user.id);
    const gid = toId(req.params.id);
    const mid = toId(req.params.msgId);
    if (!gid || !mid) return res.status(400).json({ error: "Invalid request" });

    if (!(await isMemberOf(gid, me))) return res.status(403).json({ error: "Not allowed" });

    const [mm] = await db.query("SELECT id FROM group_messages WHERE id = ? AND group_id = ?", [mid, gid]);
    if (!mm.length) return res.status(404).json({ error: "Message not found" });

    const [rows] = await db.query(
      "SELECT x.user_id, x.emoji, u.username, u.avatar_url " +
      "FROM group_message_reactions x JOIN users u ON u.id = x.user_id " +
      "WHERE x.message_id = ? ORDER BY x.emoji ASC, u.username ASC",
      [mid]
    );
    res.json({
      people: rows.map(function (r) {
        return {
          user_id: Number(r.user_id),
          username: r.username,
          avatar_url: r.avatar_url || null,
          emoji: r.emoji
        };
      })
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

/* ---------- pin / mute / hide and lock / delete for me ---------- */

// body: { pinned: true/false } (max 3 pins, counted together with chats)
router.post("/:id/pin", async function (req, res) {
  try {
    const me = Number(req.user.id);
    const gid = toId(req.params.id);
    if (!gid) return res.status(400).json({ error: "Invalid group" });
    if (!(await isMemberOf(gid, me))) return res.status(403).json({ error: "Not allowed" });

    const [cur] = await db.query("SELECT pinned FROM group_prefs WHERE group_id = ? AND user_id = ?", [gid, me]);
    const wasPinned = cur.length && Number(cur[0].pinned) === 1;
    const b = req.body || {};
    const want = typeof b.pinned === "undefined" ? !wasPinned : !!b.pinned;

    if (want && !wasPinned) {
      const [gc] = await db.query("SELECT COUNT(*) AS n FROM group_prefs WHERE user_id = ? AND pinned = 1", [me]);
      let total = Number(gc[0].n);
      try {
        const [cc] = await db.query("SELECT COUNT(*) AS n FROM chat_prefs WHERE user_id = ? AND COALESCE(pinned, 0) <> 0", [me]);
        total += Number(cc[0].n);
      } catch (e2) {
        console.error(e2);
      }
      if (total >= MAX_PINS) {
        return res.status(400).json({ error: "You can pin only " + MAX_PINS + " chats", code: "limit" });
      }
    }

    await setPref(gid, me, "pinned", want ? 1 : 0);
    tell([me], "group_update", { group_id: gid, action: "prefs" });
    res.json({ ok: true, pinned: want });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

// body: { muted: true/false }
router.post("/:id/mute", async function (req, res) {
  try {
    const me = Number(req.user.id);
    const gid = toId(req.params.id);
    if (!gid) return res.status(400).json({ error: "Invalid group" });
    if (!(await isMemberOf(gid, me))) return res.status(403).json({ error: "Not allowed" });

    const [cur] = await db.query("SELECT muted FROM group_prefs WHERE group_id = ? AND user_id = ?", [gid, me]);
    const was = cur.length && Number(cur[0].muted) === 1;
    const b = req.body || {};
    const want = typeof b.muted === "undefined" ? !was : !!b.muted;

    await setPref(gid, me, "muted", want ? 1 : 0);
    tell([me], "group_update", { group_id: gid, action: "prefs" });
    res.json({ ok: true, muted: want });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

// Hide and lock this group (needs a lock code already set). Unlocking is done from the locked page (routes/chats.js checks the code).
router.post("/:id/lock", async function (req, res) {
  try {
    const me = Number(req.user.id);
    const gid = toId(req.params.id);
    if (!gid) return res.status(400).json({ error: "Invalid group" });
    if (!(await isMemberOf(gid, me))) return res.status(403).json({ error: "Not allowed" });

    let hasCode = false;
    try {
      const [c] = await db.query("SELECT 1 FROM chat_lock_codes WHERE user_id = ?", [me]);
      hasCode = c.length > 0;
    } catch (e2) {
      console.error(e2);
    }
    if (!hasCode) return res.status(400).json({ error: "Set a lock code first", code: "no_code" });

    await setPref(gid, me, "locked", 1);
    await setPref(gid, me, "pinned", 0);
    tell([me], "group_update", { group_id: gid, action: "prefs" });
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

// Delete the group chat for me only: clears my messages, I stay in the group
router.post("/:id/clear", async function (req, res) {
  try {
    const me = Number(req.user.id);
    const gid = toId(req.params.id);
    if (!gid) return res.status(400).json({ error: "Invalid group" });
    if (!(await isMemberOf(gid, me))) return res.status(403).json({ error: "Not allowed" });

    const [mx] = await db.query("SELECT COALESCE(MAX(id), 0) AS n FROM group_messages WHERE group_id = ?", [gid]);
    await setPref(gid, me, "cleared_upto", Number(mx[0].n));
    tell([me], "group_update", { group_id: gid, action: "cleared" });
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

/* ---------- appearance (look) of this group ---------- */
// Priority: my own look > admin's group look > my normal "all chats" look (the page falls back to that when effective is null)
router.get("/:id/appearance", async function (req, res) {
  try {
    const me = Number(req.user.id);
    const gid = toId(req.params.id);
    if (!gid) return res.status(400).json({ error: "Invalid group" });
    if (!(await isMemberOf(gid, me))) return res.status(403).json({ error: "Not allowed" });

    const [g] = await db.query("SELECT created_by, appearance_default FROM chat_groups WHERE id = ?", [gid]);
    if (!g.length) return res.status(404).json({ error: "Group not found" });
    const [p] = await db.query("SELECT appearance FROM group_prefs WHERE group_id = ? AND user_id = ?", [gid, me]);

    const own = p.length ? parseLook(p[0].appearance) : null;
    const def = parseLook(g[0].appearance_default);
    res.json({
      own: own,
      default: def,
      effective: own || def || null,
      is_admin: await isAdminOf(gid, me)
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

// Save MY look for this group. body: { appearance: {...} }  (null removes my look)
router.post("/:id/appearance", async function (req, res) {
  try {
    const me = Number(req.user.id);
    const gid = toId(req.params.id);
    if (!gid) return res.status(400).json({ error: "Invalid group" });
    if (!(await isMemberOf(gid, me))) return res.status(403).json({ error: "Not allowed" });

    const b = req.body || {};
    const raw = typeof b.appearance !== "undefined" ? b.appearance : b.look;
    if (typeof raw === "undefined") return res.status(400).json({ error: "Nothing to save" });
    const packed = packLook(raw);
    if (packed === "TOO_BIG") return res.status(400).json({ error: "Look is too big" });

    await setPref(gid, me, "appearance", packed);
    tell([me], "group_update", { group_id: gid, action: "appearance" });
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

// Admins: "Apply my look to everyone in this group".
// body: { appearance: {...}, override: true/false }  (override = also replace members' own looks; null look removes the group look)
router.post("/:id/appearance/default", async function (req, res) {
  try {
    const me = Number(req.user.id);
    const gid = toId(req.params.id);
    if (!gid) return res.status(400).json({ error: "Invalid group" });

    const g = await getGroup(gid);
    if (!g) return res.status(404).json({ error: "Group not found" });
    if (!(await isAdminOf(gid, me))) return res.status(403).json({ error: "Only admins can do this" });

    const b = req.body || {};
    const raw = typeof b.appearance !== "undefined" ? b.appearance : b.look;
    if (typeof raw === "undefined") return res.status(400).json({ error: "Nothing to save" });
    const packed = packLook(raw);
    if (packed === "TOO_BIG") return res.status(400).json({ error: "Look is too big" });

    await db.query("UPDATE chat_groups SET appearance_default = ? WHERE id = ?", [packed, gid]);
    if (packed) {
      // the admin's own look is the same look
      await setPref(gid, me, "appearance", packed);
      if (b.override === true || b.override === 1 || b.override === "1") {
        await db.query("UPDATE group_prefs SET appearance = NULL WHERE group_id = ? AND user_id <> ?", [gid, me]);
      }
    }
    const ids = await memberIds(gid);
    tell(ids, "group_update", { group_id: gid, action: "appearance" });
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

/* ---------- change group name, photo or description (admins) ---------- */
// body: { name } and/or { avatar_url } ("" removes the photo) and/or { description }
router.post("/:id/edit", async function (req, res) {
  try {
    const me = Number(req.user.id);
    const gid = toId(req.params.id);
    if (!gid) return res.status(400).json({ error: "Invalid group" });

    const g = await getGroup(gid);
    if (!g) return res.status(404).json({ error: "Group not found" });
    if (!(await isAdminOf(gid, me))) return res.status(403).json({ error: "Only admins can change this" });

    const b = req.body || {};
    let name = g.name;
    let avatar = g.avatar_url || null;
    let desc = g.description || "";
    const notes = [];
    const who = await userName(me);

    if (typeof b.name === "string") {
      name = b.name.trim().slice(0, 60);
      if (!name) return res.status(400).json({ error: "Type a group name" });
      if (name !== g.name) notes.push(who + ' changed the group name to "' + name + '"');
    }
    if (typeof b.avatar_url === "string") {
      const u = b.avatar_url.trim();
      if (u && (u.indexOf("https://res.cloudinary.com/t2npjdqf/") !== 0 || u.length > 500)) {
        return res.status(400).json({ error: "Invalid image" });
      }
      avatar = u || null;
      if ((avatar || "") !== (g.avatar_url || "")) {
        notes.push(who + (avatar ? " changed the group photo" : " removed the group photo"));
      }
    }
    if (typeof b.description === "string") {
      desc = b.description.trim().slice(0, 500);
      if (desc !== (g.description || "")) notes.push(who + " changed the group description");
    }

    await db.query(
      "UPDATE chat_groups SET name = ?, avatar_url = ?, description = ? WHERE id = ?",
      [name, avatar, desc || null, gid]
    );
    const ids = await memberIds(gid);
    tell(ids, "group_update", { group_id: gid, action: "edited" });
    for (let i = 0; i < notes.length; i++) await addNotice(gid, me, notes[i]);
    res.json({ ok: true, name: name, avatar_url: avatar, description: desc });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

/* ---------- add a person (admins) ---------- */
// body: { username: "name or mobile" }
// A new person sees only messages from now on (older ones only if the admin allows).
router.post("/:id/members", async function (req, res) {
  try {
    const me = Number(req.user.id);
    const gid = toId(req.params.id);
    if (!gid) return res.status(400).json({ error: "Invalid group" });

    const g = await getGroup(gid);
    if (!g) return res.status(404).json({ error: "Group not found" });
    if (!(await isAdminOf(gid, me))) return res.status(403).json({ error: "Only admins can add people" });

    const b = req.body || {};
    const txt = b.username || b.mobile || b.member || b.identifier || b.query || "";
    const u = await findUser(txt);
    if (!u) return res.status(404).json({ error: "User not found" });

    const ids = await memberIds(gid);
    if (ids.indexOf(u.id) >= 0) return res.status(400).json({ error: u.username + " is already in the group" });
    if (ids.length >= MAX_MEMBERS) {
      return res.status(400).json({ error: "A group can have only " + MAX_MEMBERS + " members" });
    }

    await db.query(
      "INSERT INTO group_members (group_id, user_id, visible_from) " +
      "SELECT ?, ?, COALESCE(MAX(id), 0) + 1 FROM group_messages WHERE group_id = ?",
      [gid, u.id, gid]
    );
    ids.push(u.id);
    tell(ids, "group_update", { group_id: gid, action: "added", user_id: u.id });
    await addNotice(gid, me, (await userName(me)) + " added " + u.username);
    res.json({ ok: true, user: u });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

/* ---------- remove a person (admins) ---------- */
router.delete("/:id/members/:userId", async function (req, res) {
  try {
    const me = Number(req.user.id);
    const gid = toId(req.params.id);
    const uid = toId(req.params.userId);
    if (!gid || !uid) return res.status(400).json({ error: "Invalid request" });

    const g = await getGroup(gid);
    if (!g) return res.status(404).json({ error: "Group not found" });
    if (!(await isAdminOf(gid, me))) return res.status(403).json({ error: "Only admins can remove people" });
    if (uid === me) return res.status(400).json({ error: "Use Leave group to leave" });
    if (uid === Number(g.creator_id)) return res.status(400).json({ error: "The owner cannot be removed" });
    if ((await isAdminOf(gid, uid)) && Number(g.creator_id) !== me) {
      return res.status(403).json({ error: "Only the owner can remove an admin" });
    }

    const ids = await memberIds(gid);
    if (ids.indexOf(uid) < 0) return res.status(404).json({ error: "Not in this group" });

    const rname = await userName(uid);
    await db.query("DELETE FROM group_members WHERE group_id = ? AND user_id = ?", [gid, uid]);
    await dropMemberStuff(gid, uid);
    tell(ids, "group_update", { group_id: gid, action: "removed", user_id: uid });
    await addNotice(gid, me, (await userName(me)) + " removed " + rname);
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

/* ---------- make or remove an admin ---------- */
// body: { userId, admin: true/false }
// Any admin can make a member an admin. Only the owner can remove another admin.
router.post("/:id/admins", async function (req, res) {
  try {
    const me = Number(req.user.id);
    const gid = toId(req.params.id);
    const uid = toId(req.body && req.body.userId);
    const make = !!(req.body && req.body.admin);
    if (!gid || !uid) return res.status(400).json({ error: "Invalid request" });

    const g = await getGroup(gid);
    if (!g) return res.status(404).json({ error: "Group not found" });
    if (!(await isAdminOf(gid, me))) return res.status(403).json({ error: "Only admins can do this" });
    if (uid === Number(g.creator_id)) return res.status(400).json({ error: "The owner is always an admin" });
    if (!(await isMemberOf(gid, uid))) return res.status(404).json({ error: "Not in this group" });
    if (!make && uid !== me && Number(g.creator_id) !== me) {
      return res.status(403).json({ error: "Only the owner can remove an admin" });
    }

    await db.query(
      "UPDATE group_members SET is_admin = ? WHERE group_id = ? AND user_id = ?",
      [make ? 1 : 0, gid, uid]
    );
    const who = await userName(me);
    const name = await userName(uid);
    tell(await memberIds(gid), "group_update", { group_id: gid, action: "admins" });
    await addNotice(gid, me, make ? who + " made " + name + " an admin" : who + " removed " + name + " as admin");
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

    const myName = await userName(me);
    await db.query("DELETE FROM group_members WHERE group_id = ? AND user_id = ?", [gid, me]);
    await dropMemberStuff(gid, me);
    const left = ids.filter(function (x) { return x !== me; });

    if (left.length === 0) {
      // last person left: remove the group and everything in it
      await db.query("DELETE r FROM group_message_reactions r JOIN group_messages gm ON gm.id = r.message_id WHERE gm.group_id = ?", [gid]);
      await db.query("DELETE h FROM group_message_hidden h JOIN group_messages gm ON gm.id = h.message_id WHERE gm.group_id = ?", [gid]);
      await db.query("DELETE FROM group_receipts WHERE group_id = ?", [gid]);
      await db.query("DELETE FROM group_reads WHERE group_id = ?", [gid]);
      await db.query("DELETE FROM group_prefs WHERE group_id = ?", [gid]);
      await db.query("DELETE FROM group_older_allowed WHERE group_id = ?", [gid]);
      await db.query("DELETE FROM group_messages WHERE group_id = ?", [gid]);
      await db.query("DELETE FROM chat_groups WHERE id = ?", [gid]);
    } else {
      let note = myName + " left";
      if (Number(g.creator_id) === me) {
        // owner left: an admin (oldest first) becomes owner, else the oldest member
        const [nx] = await db.query(
          "SELECT m.user_id, u.username FROM group_members m JOIN users u ON u.id = m.user_id " +
          "WHERE m.group_id = ? ORDER BY m.is_admin DESC, m.joined_at ASC, m.user_id ASC LIMIT 1",
          [gid]
        );
        if (nx.length) {
          await db.query("UPDATE chat_groups SET created_by = ? WHERE id = ?", [nx[0].user_id, gid]);
          note += ". " + nx[0].username + " is now the owner";
        }
      }
      await addNotice(gid, me, note);
    }

    tell(ids, "group_update", { group_id: gid, action: "left", user_id: me });
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

module.exports = router;
