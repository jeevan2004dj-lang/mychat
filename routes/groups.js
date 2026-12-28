const express = require("express");
const jwt = require("jsonwebtoken");
const crypto = require("crypto");
const db = require("../db");

const router = express.Router();
const MAX_MEMBERS = 50;
const MAX_PINS = 3;
const MAX_MESSAGE_PINS = 3;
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
      await addCol("group_messages", "client_id", "VARCHAR(40) NULL");
      const [cix] = await db.query(
        "SELECT 1 FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'group_messages' AND INDEX_NAME = 'uq_gm_client' LIMIT 1"
      );
      if (cix.length === 0) {
        await db.query("ALTER TABLE group_messages ADD UNIQUE INDEX uq_gm_client (sender_id, client_id)");
      }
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

      // extra admins, system notices, description, original creator
      await addCol("group_members", "is_admin", "TINYINT NOT NULL DEFAULT 0");
      await addCol("group_messages", "is_system", "TINYINT NOT NULL DEFAULT 0");
      await addCol("chat_groups", "description", "VARCHAR(500) NULL");
      await addCol("chat_groups", "original_creator", "INT NULL");
      await db.query("UPDATE chat_groups SET original_creator = created_by WHERE original_creator IS NULL");

      // permissions, join approval, invite link
      await addCol("chat_groups", "only_admins_send", "TINYINT NOT NULL DEFAULT 0");
      await addCol("chat_groups", "only_admins_edit", "TINYINT NOT NULL DEFAULT 0");
      await addCol("chat_groups", "only_admins_add", "TINYINT NOT NULL DEFAULT 0");
      await addCol("chat_groups", "only_admins_pin", "TINYINT NOT NULL DEFAULT 0");
      await addCol("chat_groups", "join_approval", "TINYINT NOT NULL DEFAULT 0");
      await addCol("chat_groups", "invite_code", "VARCHAR(32) NULL");
      const [ix] = await db.query(
        "SELECT 1 FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'chat_groups' AND INDEX_NAME = 'uq_group_invite' LIMIT 1"
      );
      if (ix.length === 0) {
        await db.query("ALTER TABLE chat_groups ADD UNIQUE INDEX uq_group_invite (invite_code)");
      }

      // mute for a time
      await addCol("group_prefs", "muted_until", "DATETIME NULL");
            await addCol("group_prefs", "archived", "TINYINT NOT NULL DEFAULT 0");

      // location and poll on a message
      await addCol("group_messages", "lat", "DOUBLE NULL");
      await addCol("group_messages", "lng", "DOUBLE NULL");
      await addCol("group_messages", "loc_label", "VARCHAR(200) NULL");
      await addCol("group_messages", "poll_id", "INT NULL");

      // star, pin message, join requests
      await db.query(
        "CREATE TABLE IF NOT EXISTS group_stars (" +
        "user_id INT NOT NULL, message_id INT NOT NULL, " +
        "PRIMARY KEY (user_id, message_id))"
      );
      await db.query(
        "CREATE TABLE IF NOT EXISTS group_pins (" +
        "group_id INT NOT NULL, message_id INT NOT NULL, pinned_by INT NOT NULL, " +
        "pinned_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, " +
        "PRIMARY KEY (group_id, message_id))"
      );
      await db.query(
        "CREATE TABLE IF NOT EXISTS group_join_requests (" +
        "group_id INT NOT NULL, user_id INT NOT NULL, " +
        "created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, " +
        "PRIMARY KEY (group_id, user_id))"
      );

      // polls (shared by groups and one-to-one chats)
      await db.query(
        "CREATE TABLE IF NOT EXISTS polls (" +
        "id INT AUTO_INCREMENT PRIMARY KEY, " +
        "scope VARCHAR(10) NOT NULL, target_id INT NOT NULL, message_id INT NULL, " +
        "question VARCHAR(300) NOT NULL, multi TINYINT NOT NULL DEFAULT 0, " +
        "INDEX (scope, message_id))"
      );
      await db.query(
        "CREATE TABLE IF NOT EXISTS poll_options (" +
        "id INT AUTO_INCREMENT PRIMARY KEY, poll_id INT NOT NULL, text VARCHAR(200) NOT NULL, " +
        "INDEX (poll_id))"
      );
      await db.query(
        "CREATE TABLE IF NOT EXISTS poll_votes (" +
        "poll_id INT NOT NULL, option_id INT NOT NULL, user_id INT NOT NULL, " +
        "PRIMARY KEY (poll_id, option_id, user_id))"
      );
      // poll timer, members can add options, who added an option
      await addCol("polls", "closes_ms", "BIGINT NULL");
      await addCol("polls", "allow_add", "TINYINT NOT NULL DEFAULT 0");
      await addCol("poll_options", "added_by", "INT NULL");
            await addCol("polls", "color", "VARCHAR(10) NOT NULL DEFAULT 'blue'");
      await addCol("polls", "edited", "TINYINT NOT NULL DEFAULT 0");
      await addCol("polls", "reopened_ms", "BIGINT NULL");
      // blocked contacts
      await db.query(
        "CREATE TABLE IF NOT EXISTS user_blocks (" +
        "blocker_id INT NOT NULL, blocked_id INT NOT NULL, " +
        "created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, " +
        "PRIMARY KEY (blocker_id, blocked_id))"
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

// The 5 permission switches of a group (0 or 1)
async function getPerms(gid) {
  const [r] = await db.query(
    "SELECT only_admins_send, only_admins_edit, only_admins_add, only_admins_pin, join_approval FROM chat_groups WHERE id = ?",
    [gid]
  );
  const x = r.length ? r[0] : {};
  return {
    only_admins_send: Number(x.only_admins_send) === 1 ? 1 : 0,
    only_admins_edit: Number(x.only_admins_edit) === 1 ? 1 : 0,
    only_admins_add: Number(x.only_admins_add) === 1 ? 1 : 0,
    only_admins_pin: Number(x.only_admins_pin) === 1 ? 1 : 0,
    join_approval: Number(x.join_approval) === 1 ? 1 : 0
  };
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

async function adminIds(gid) {
  const [rows] = await db.query(
    "SELECT m.user_id FROM group_members m JOIN chat_groups g ON g.id = m.group_id " +
    "WHERE m.group_id = ? AND (m.is_admin = 1 OR m.user_id = g.created_by)",
    [gid]
  );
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

// Muted now? (muted flag and the time has not passed)
function isMutedNow(muted, until) {
  if (Number(muted) !== 1) return false;
  if (!until) return true;
  const t = new Date(until).getTime();
  return isNaN(t) ? true : t > Date.now();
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
    await db.query(
      "DELETE s FROM group_stars s JOIN group_messages gm ON gm.id = s.message_id WHERE s.user_id = ? AND gm.group_id = ?",
      [uid, gid]
    );
    await db.query("DELETE FROM group_join_requests WHERE group_id = ? AND user_id = ?", [gid, uid]);
  } catch (e) {
    console.error(e);
  }
}

// Delete a group and everything inside it
async function wipeGroup(gid) {
  const q = function (sql) {
    return db.query(sql, [gid]).catch(function (e) { console.error("wipeGroup", e.message); });
  };
  await q("DELETE r FROM group_message_reactions r JOIN group_messages gm ON gm.id = r.message_id WHERE gm.group_id = ?");
  await q("DELETE h FROM group_message_hidden h JOIN group_messages gm ON gm.id = h.message_id WHERE gm.group_id = ?");
  await q("DELETE s FROM group_stars s JOIN group_messages gm ON gm.id = s.message_id WHERE gm.group_id = ?");
  await q("DELETE v FROM poll_votes v JOIN polls p ON p.id = v.poll_id WHERE p.scope = 'group' AND p.target_id = ?");
  await q("DELETE o FROM poll_options o JOIN polls p ON p.id = o.poll_id WHERE p.scope = 'group' AND p.target_id = ?");
  await q("DELETE FROM polls WHERE scope = 'group' AND target_id = ?");
   await q("DELETE f FROM group_file_saves f JOIN group_messages gm ON gm.id = f.message_id WHERE gm.group_id = ?");
  await q("DELETE FROM group_pins WHERE group_id = ?");
  await q("DELETE FROM group_join_requests WHERE group_id = ?");
  await q("DELETE FROM group_receipts WHERE group_id = ?");
  await q("DELETE FROM group_reads WHERE group_id = ?");
  await q("DELETE FROM group_prefs WHERE group_id = ?");
  await q("DELETE FROM group_older_allowed WHERE group_id = ?");
  await q("DELETE FROM reminders WHERE is_group = 1 AND chat_id = ?");
  await q("DELETE FROM group_messages WHERE group_id = ?");
  await q("DELETE FROM group_members WHERE group_id = ?");
  await q("DELETE FROM chat_groups WHERE id = ?");
}

// Polls of some messages: { messageId: { id, question, multi, options:[{ id, text, voters:[{ id, name }] }] } }
async function loadPolls(scope, mids) {
  const map = {};
  if (!mids || !mids.length) return map;
  const [ps] = await db.query(
    "SELECT id, message_id, question, multi, closes_ms, allow_add, color, edited, reopened_ms, hide_votes, remind_ms FROM polls WHERE scope = ? AND message_id IN (?)",
    [scope, mids]
  );
  if (!ps.length) return map;
  const pids = ps.map(function (p) { return Number(p.id); });
  const [os] = await db.query("SELECT id, poll_id, text FROM poll_options WHERE poll_id IN (?) ORDER BY id ASC", [pids]);
  const [vs] = await db.query(
    "SELECT v.poll_id, v.option_id, v.user_id, u.username FROM poll_votes v JOIN users u ON u.id = v.user_id WHERE v.poll_id IN (?)",
    [pids]
  );
  const byPoll = {};
  ps.forEach(function (p) {
    byPoll[Number(p.id)] = {
      id: Number(p.id),
      question: p.question,
           multi: Number(p.multi) === 1 ? 1 : 0,
      closes_ms: p.closes_ms ? Number(p.closes_ms) : null,
      allow_add: Number(p.allow_add) === 1 ? 1 : 0,
            color: p.color || "blue",
      edited: Number(p.edited) === 1 ? 1 : 0,
      reopened_ms: p.reopened_ms ? Number(p.reopened_ms) : null,
      hide_votes: Number(p.hide_votes) === 1 ? 1 : 0,
      remind_ms: p.remind_ms ? Number(p.remind_ms) : null,
      options: []
    };
    map[Number(p.message_id)] = byPoll[Number(p.id)];
  });
  const byOpt = {};
  os.forEach(function (o) {
    const po = byPoll[Number(o.poll_id)];
    if (!po) return;
    const x = { id: Number(o.id), text: o.text, voters: [] };
    byOpt[x.id] = x;
    po.options.push(x);
  });
  vs.forEach(function (v) {
    const x = byOpt[Number(v.option_id)];
    if (x) x.voters.push({ id: Number(v.user_id), name: v.username });
  });
  return map;
}
async function getPoll(scope, messageId) {
  const m = await loadPolls(scope, [Number(messageId)]);
  return m[Number(messageId)] || null;
}
router.loadPolls = loadPolls;

// hide votes: other members see only their own vote and the counts
function maskPolls(pollMap, rows, me, iAmAdmin) {
  rows.forEach(function (r) {
    const p = pollMap[Number(r.id)];
    if (!p || !p.hide_votes || iAmAdmin || Number(r.sender_id) === me) return;
    const seen = {};
    p.options.forEach(function (o) { o.voters.forEach(function (v) { seen[v.id] = true; }); });
    p.total_voters = Object.keys(seen).length;
    p.options.forEach(function (o) {
      o.count = o.voters.length;
      o.voters = o.voters.filter(function (v) { return Number(v.id) === me; });
    });
  });
}
router.getPoll = getPoll;
router.isAdminOf = isAdminOf;
router.getPerms = getPerms;
router.addNotice = addNotice;
router.memberIds = memberIds;

// Short text for pins when the message has no text
function labelOf(r) {
  const t = String(r.text || "");
  if (r.poll_id) return "\uD83D\uDCCA " + (t || "Poll");
  if (r.lat !== null && r.lat !== undefined) return "\uD83D\uDCCD Location";
  if (t) return t.slice(0, 200);
  if (r.image_url) return "\uD83D\uDCF7 Photo";
  if (r.media_type === "video") return "\uD83C\uDFA5 Video";
  if (r.media_type === "audio") return "\uD83C\uDFA4 Audio";
  if (r.media_url) return "\uD83D\uDCCE File";
  return "Message";
}

let pinCols = null;
function ensurePinCols() {
  if (!pinCols) {
    pinCols = db.query("ALTER TABLE group_pins ADD COLUMN IF NOT EXISTS start_ms BIGINT NOT NULL DEFAULT 0")
      .then(function () { return db.query("ALTER TABLE group_pins ADD COLUMN IF NOT EXISTS end_ms BIGINT NOT NULL DEFAULT 0"); })
      .catch(function (e) { pinCols = null; throw e; });
  }
  return pinCols;
}
// Pinned messages of a group that I can see, newest first
async function getPins(gid, me, vi) {
  await ensurePinCols();
  const now = Date.now();
  const [rows] = await db.query(
    "SELECT p.message_id, p.pinned_at, gm.text, gm.created_at, gm.image_url, gm.media_url, gm.media_type, gm.lat, gm.poll_id, u.username AS sender_name " +
    "FROM group_pins p JOIN group_messages gm ON gm.id = p.message_id " +
    "LEFT JOIN users u ON u.id = gm.sender_id " +
    "WHERE p.group_id = ? AND p.start_ms <= ? AND (p.end_ms = 0 OR p.end_ms > ?) AND gm.deleted = 0 AND gm.id > ?" + notHidden("gm") +
    " ORDER BY p.pinned_at DESC, p.message_id DESC",
    [gid, now, now, vi.low, me]
  );
  return rows.map(function (r) {
    return {
      message_id: Number(r.message_id),
      text: labelOf(r),
      sender_name: r.sender_name || "",
      created_at: r.created_at
    };
  });
}

function mapMessage(r, pollMap, rxMap) {
  const id = Number(r.id);
  return {
    id: id,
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
       client_id: r.client_id || null,
    file_removed: Number(r.file_removed) || 0,
    lat: r.lat === null || r.lat === undefined ? null : Number(r.lat),
    lng: r.lng === null || r.lng === undefined ? null : Number(r.lng),
    loc_label: r.loc_label || "",
    poll: (pollMap && pollMap[id]) || null,
    reactions: (rxMap && rxMap[id]) || []
  };
}

/* ---------- list of my groups (normal list or locked list) ---------- */
async function buildList(me, lockedFlag) {
  const LASTTXT =
    "CASE WHEN gm.deleted = 1 THEN '🚫 This message was deleted' " +
    "WHEN gm.poll_id IS NOT NULL THEN CONCAT('📊 ', gm.text) " +
    "WHEN gm.lat IS NOT NULL THEN '📍 Location' " +
    "WHEN gm.media_type = 'video' AND gm.text = '' THEN '🎥 Video' " +
    "WHEN gm.media_type = 'audio' AND gm.text = '' THEN '🎤 Voice message' " +
    "WHEN gm.media_type = 'file' AND gm.text = '' THEN '📎 File' " +
    "WHEN gm.image_url IS NOT NULL AND gm.text = '' THEN '📷 Photo' " +
    "ELSE gm.text END";
  // messages with id <= LOW are not for me (joined later, or I deleted the chat for me)
  const LOW = "GREATEST(m.visible_from - 1, COALESCE(p.cleared_upto, 0))";
  const [rows] = await db.query(
    "SELECT g.id, g.name, g.avatar_url, g.created_by AS creator_id, g.created_at, m.is_admin AS my_admin, g.only_admins_send, " +
    "COALESCE(p.pinned, 0) AS pinned, COALESCE(p.muted, 0) AS muted, p.muted_until AS muted_until, COALESCE(p.locked, 0) AS locked, " +
       "COALESCE(p.archived, 0) AS archived, " +
        "COALESCE(p.disap_secs, 0) AS disap_secs, " +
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
      is_admin: Number(r.creator_id) === me || Number(r.my_admin) === 1,
      avatar_url: r.avatar_url || null,
      member_count: Number(r.member_count),
      unread: Number(r.unread) || 0,
      pinned: Number(r.pinned) === 1,
      muted: isMutedNow(r.muted, r.muted_until),
      locked: Number(r.locked) === 1,
            archived: Number(r.archived) === 1,
            disap_secs: Number(r.disap_secs) || 0,
      last_time: r.last_at || r.created_at,
      last_sender_name: r.last_sender || "",
      last_text: r.last_text || "",
      last_sender: r.last_sender || "",
      last_at: r.last_at || r.created_at,
        is_group: true,
      can_send: Number(r.only_admins_send) !== 1 || Number(r.creator_id) === me || Number(r.my_admin) === 1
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
      let u = null;
      let txt = "";
      if (raw && typeof raw === "object" && toId(raw.id)) {
        // picked from my chats: look up by user id
        txt = String(raw.id);
        const [ur] = await db.query("SELECT id, username FROM users WHERE id = ?", [toId(raw.id)]);
        if (ur.length) u = { id: Number(ur[0].id), username: ur[0].username };
      } else {
        // typed username or mobile number
        txt = raw && typeof raw === "object" ? (raw.username || raw.mobile || "") : raw;
        if (!String(txt || "").trim()) continue;
        u = await findUser(txt);
      }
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

/* ---------- invite link: join page ---------- */
router.get("/join/:code", async function (req, res) {
  try {
    const me = Number(req.user.id);
    const code = String(req.params.code || "");
    if (!/^[A-Za-z0-9_-]{6,64}$/.test(code)) return res.status(404).json({ error: "Link not valid" });
    const [g] = await db.query(
      "SELECT id, name, avatar_url, join_approval FROM chat_groups WHERE invite_code = ?",
      [code]
    );
    if (!g.length) return res.status(404).json({ error: "This invite link is broken or was reset. Ask the admin for a new link." });
    const gid = Number(g[0].id);
    const [cnt] = await db.query("SELECT COUNT(*) AS n FROM group_members WHERE group_id = ?", [gid]);
    const member = await isMemberOf(gid, me);
    const [pend] = await db.query("SELECT 1 FROM group_join_requests WHERE group_id = ? AND user_id = ?", [gid, me]);
    res.json({
      id: gid,
      name: g[0].name,
      avatar_url: g[0].avatar_url || null,
      member_count: Number(cnt[0].n),
      approval: Number(g[0].join_approval) === 1,
      already_member: member,
      pending: pend.length > 0
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

router.post("/join/:code", async function (req, res) {
  try {
    const me = Number(req.user.id);
    const code = String(req.params.code || "");
    if (!/^[A-Za-z0-9_-]{6,64}$/.test(code)) return res.status(404).json({ error: "Link not valid" });
    const [g] = await db.query("SELECT id, name, join_approval FROM chat_groups WHERE invite_code = ?", [code]);
    if (!g.length) return res.status(404).json({ error: "This invite link is broken or was reset" });
    const gid = Number(g[0].id);

    const ids = await memberIds(gid);
    if (ids.indexOf(me) >= 0) return res.json({ ok: true, joined: true, id: gid });

    if (Number(g[0].join_approval) === 1) {
      const [ins] = await db.query(
        "INSERT IGNORE INTO group_join_requests (group_id, user_id) VALUES (?, ?)",
        [gid, me]
      );
      if (ins.affectedRows) {
        tell(await adminIds(gid), "group_update", { group_id: gid, action: "requests" });
      }
      return res.json({ ok: true, requested: true });
    }

    if (ids.length >= MAX_MEMBERS) return res.status(400).json({ error: "This group is full" });
    await db.query(
      "INSERT INTO group_members (group_id, user_id, visible_from) " +
      "SELECT ?, ?, COALESCE(MAX(id), 0) + 1 FROM group_messages WHERE group_id = ?",
      [gid, me, gid]
    );
    ids.push(me);
    tell(ids, "group_update", { group_id: gid, action: "added", user_id: me });
    await addNotice(gid, me, (await userName(me)) + " joined using the invite link");
    res.json({ ok: true, joined: true, id: gid });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

/* ---------- group info (members) ---------- */
// ?limit=10&offset=0 gives the members page by page. Without limit, all members come.
// ?q=text filters the members by name.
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

    const q = String(req.query.q || "").trim().slice(0, 60);
    const like = q ? "%" + q.replace(/[\\%_]/g, "\\$&") + "%" : "";

    let sql =
      "SELECT u.id, u.username, u.avatar_url, u.priv_photo, m.joined_at, m.is_admin, " +
      "(SELECT 1 FROM user_blocks b WHERE b.blocker_id = ? AND b.blocked_id = u.id LIMIT 1) AS blk " +
      "FROM group_members m JOIN users u ON u.id = m.user_id " +
      "WHERE m.group_id = ?";
    const params = [me, gid];
    if (q) {
      sql += " AND u.username LIKE ?";
      params.push(like);
    }
    sql += " ORDER BY m.joined_at ASC, u.id ASC";
    if (limit) {
      sql += " LIMIT ? OFFSET ?";
      params.push(limit, offset);
    }
    const [rows] = await db.query(sql, params);

    let filteredTotal = total;
    if (q) {
      const [ft] = await db.query(
        "SELECT COUNT(*) AS n FROM group_members m JOIN users u ON u.id = m.user_id WHERE m.group_id = ? AND u.username LIKE ?",
        [gid, like]
      );
      filteredTotal = Number(ft[0].n);
    }

    const members = rows.map(function (r) {
      const showPhoto = Number(r.id) === me || Number(r.priv_photo) !== 0;
      return {
        id: Number(r.id),
        user_id: Number(r.id),
        username: r.username,
        avatar_url: showPhoto ? (r.avatar_url || null) : null,
        joined_at: r.joined_at,
        is_admin: Number(r.id) === Number(g.creator_id) || Number(r.is_admin) === 1,
        is_owner: Number(r.id) === Number(g.creator_id),
        blocked: Number(r.blk) === 1
      };
    });

    const iAmAdmin = await isAdminOf(gid, me);
    const [cb] = await db.query("SELECT username FROM users WHERE id = ?", [g.original_creator || g.creator_id]);

    // my own settings
    const [pp] = await db.query(
      "SELECT pinned, muted, muted_until, locked FROM group_prefs WHERE group_id = ? AND user_id = ?",
      [gid, me]
    );
    const mine = pp.length ? pp[0] : {};
    const mutedNow = isMutedNow(mine.muted, mine.muted_until);

    // older messages
    let olderUsers = [];
    if (iAmAdmin) {
      const [ou] = await db.query("SELECT user_id FROM group_older_allowed WHERE group_id = ?", [gid]);
      olderUsers = ou.map(function (r) { return Number(r.user_id); });
    }
    const hidden = await hasHiddenOlder(gid, me, vi);
    const canGet = hidden ? await canGetOlder(gid, me) : false;

    let requestCount = 0;
    if (iAmAdmin) {
      const [rc] = await db.query("SELECT COUNT(*) AS n FROM group_join_requests WHERE group_id = ?", [gid]);
      requestCount = Number(rc[0].n);
    }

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
      has_more: limit ? offset + members.length < filteredTotal : false,
      members: members,
      me: me,
      perms: await getPerms(gid),
      request_count: requestCount,
      pinned: Number(mine.pinned) === 1,
      muted: mutedNow,
      muted_until: mutedNow && mine.muted_until ? mine.muted_until : null,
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
        "WHERE gm.group_id = ? AND gm.deleted = 0 AND gm.is_system = 0 AND LOWER(gm.text) LIKE LOWER(?)" + notHidden("gm") +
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

    // where I stopped reading (before the page tells the server it read everything)
    const [lr] = await db.query("SELECT last_read_id FROM group_reads WHERE group_id = ? AND user_id = ?", [gid, me]);
    const lastReadId = lr.length ? Number(lr[0].last_read_id) : 0;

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
          "gm.lat, gm.lng, gm.loc_label, gm.poll_id, gm.client_id, gm.file_removed, " +
      "IF(r.lat IS NOT NULL, '📍 Location', IF(r.poll_id IS NOT NULL, CONCAT('📊 ', LEFT(r.text, 150)), " +
      "IF(r.text = '' AND r.image_url IS NOT NULL, '📷 Photo', IF(r.text = '' AND r.media_url IS NOT NULL, '📎 File', LEFT(r.text, 200))))) AS reply_text, " +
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

    // Reactions, polls and stars of these messages
    const map = {};
    let pollMap = {};
    let starredIds = [];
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
      const pollIds = rows.filter(function (r) { return r.poll_id; }).map(function (r) { return Number(r.id); });
           pollMap = await loadPolls("group", pollIds);
      maskPolls(pollMap, rows, me, await isAdminOf(gid, me));
      const [st] = await db.query(
        "SELECT message_id FROM group_stars WHERE user_id = ? AND message_id IN (?)",
        [me, mids]
      );
      starredIds = st.map(function (r) { return Number(r.message_id); });
    }

    const messages = rows.map(function (r) { return mapMessage(r, pollMap, map); });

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
      perms: await getPerms(gid),
      pins: await getPins(gid, me, vi),
      starred: starredIds,
      last_read_id: lastReadId,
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
      "SELECT x.user_id, x.emoji, u.username, u.avatar_url, u.priv_photo " +
      "FROM group_message_reactions x JOIN users u ON u.id = x.user_id " +
      "WHERE x.message_id = ? ORDER BY x.emoji ASC, u.username ASC",
      [mid]
    );
    res.json({
      people: rows.map(function (r) {
        const showPhoto = Number(r.user_id) === me || Number(r.priv_photo) !== 0;
        return {
          user_id: Number(r.user_id),
          username: r.username,
          avatar_url: showPhoto ? (r.avatar_url || null) : null,
          emoji: r.emoji
        };
      })
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

/* ---------- star a message (only for me) ---------- */
// body: { starred: true/false }
router.post("/:id/messages/:msgId/star", async function (req, res) {
  try {
    const me = Number(req.user.id);
    const gid = toId(req.params.id);
    const mid = toId(req.params.msgId);
    if (!gid || !mid) return res.status(400).json({ error: "Invalid request" });
    const vi = await viewInfo(gid, me);
    if (!vi) return res.status(403).json({ error: "Not allowed" });

    const [mm] = await db.query(
      "SELECT id, deleted, is_system FROM group_messages WHERE id = ? AND group_id = ?",
      [mid, gid]
    );
    if (!mm.length) return res.status(404).json({ error: "Message not found" });

    const want = !(req.body && req.body.starred === false);
    if (want) {
      if (Number(mm[0].deleted) === 1 || Number(mm[0].is_system) === 1) {
        return res.status(400).json({ error: "This message cannot be starred" });
      }
      await db.query("INSERT IGNORE INTO group_stars (user_id, message_id) VALUES (?, ?)", [me, mid]);
    } else {
      await db.query("DELETE FROM group_stars WHERE user_id = ? AND message_id = ?", [me, mid]);
    }
    res.json({ ok: true, starred: want });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

// My starred messages of this group
router.get("/:id/starred", async function (req, res) {
  try {
    const me = Number(req.user.id);
    const gid = toId(req.params.id);
    if (!gid) return res.status(400).json({ error: "Invalid group" });
    const vi = await viewInfo(gid, me);
    if (!vi) return res.status(403).json({ error: "Not allowed" });

    const [rows] = await db.query(
      "SELECT gm.id, gm.group_id, gm.sender_id, u.username AS sender_name, gm.text, gm.created_at, " +
      "gm.edited, gm.deleted, gm.is_system, gm.forwarded, gm.reply_to, gm.image_url, gm.media_url, gm.media_type, gm.media_name, " +
     "gm.lat, gm.lng, gm.loc_label, gm.poll_id, gm.file_removed " +
      "FROM group_stars s JOIN group_messages gm ON gm.id = s.message_id " +
      "LEFT JOIN users u ON u.id = gm.sender_id " +
      "WHERE s.user_id = ? AND gm.group_id = ? AND gm.deleted = 0 AND gm.id > ?" + notHidden("gm") +
      " ORDER BY gm.id DESC LIMIT 200",
      [me, gid, vi.low, me]
    );
    const pollIds = rows.filter(function (r) { return r.poll_id; }).map(function (r) { return Number(r.id); });
        const pollMap = await loadPolls("group", pollIds);
    maskPolls(pollMap, rows, me, await isAdminOf(gid, me));
    res.json({ messages: rows.map(function (r) { return mapMessage(r, pollMap, null); }) });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

/* ---------- pinned messages (inside the chat) ---------- */
router.get("/:id/pins", async function (req, res) {
  try {
    const me = Number(req.user.id);
    const gid = toId(req.params.id);
    if (!gid) return res.status(400).json({ error: "Invalid group" });
    const vi = await viewInfo(gid, me);
    if (!vi) return res.status(403).json({ error: "Not allowed" });
    res.json({ pins: await getPins(gid, me, vi) });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

// body: { messageId, pinned: true/false }. Max 3 pinned messages. Admins only when the group says so.
router.post("/:id/pins", async function (req, res) {
  try {
    const me = Number(req.user.id);
    const gid = toId(req.params.id);
    const mid = toId(req.body && req.body.messageId);
    if (!gid || !mid) return res.status(400).json({ error: "Invalid request" });
    const vi = await viewInfo(gid, me);
    if (!vi) return res.status(403).json({ error: "Not allowed" });

    const perms = await getPerms(gid);
    if (perms.only_admins_pin && !(await isAdminOf(gid, me))) {
      return res.status(403).json({ error: "Only admins can pin messages" });
    }

    const [mm] = await db.query(
      "SELECT id, deleted, is_system FROM group_messages WHERE id = ? AND group_id = ?",
      [mid, gid]
    );
    if (!mm.length) return res.status(404).json({ error: "Message not found" });

    const want = !(req.body && req.body.pinned === false);
    if (want) {
      if (Number(mm[0].deleted) === 1 || Number(mm[0].is_system) === 1) {
        return res.status(400).json({ error: "This message cannot be pinned" });
      }
        const startMs = Number(req.body.startMs) || 0;
      const endMs = Number(req.body.endMs) || 0;
      if (endMs && (endMs <= Date.now() || endMs <= startMs)) return res.status(400).json({ error: "Invalid time" });
      await ensurePinCols();
      await db.query("DELETE FROM group_pins WHERE group_id = ? AND (message_id = ? OR (end_ms > 0 AND end_ms <= ?))", [gid, mid, Date.now()]);
      const [ex] = await db.query("SELECT 1 FROM group_pins WHERE group_id = ? AND message_id = ?", [gid, mid]);
      if (!ex.length) {
        const [cnt] = await db.query(
          "SELECT COUNT(*) AS n FROM group_pins p JOIN group_messages gm ON gm.id = p.message_id " +
          "WHERE p.group_id = ? AND gm.deleted = 0",
          [gid]
        );
        if (Number(cnt[0].n) >= MAX_MESSAGE_PINS) {
          return res.status(400).json({ error: "You can pin only " + MAX_MESSAGE_PINS + " messages. Unpin one first." });
        }
        await db.query(
          "INSERT INTO group_pins (group_id, message_id, pinned_by, pinned_at, start_ms, end_ms) VALUES (?, ?, ?, ?, ?, ?)",
          [gid, mid, me, new Date(), startMs, endMs]
        );
        tell(await memberIds(gid), "group_update", { group_id: gid, action: "pins" });
        await addNotice(gid, me, (await userName(me)) + " pinned a message");
      }
    } else {
      await db.query("DELETE FROM group_pins WHERE group_id = ? AND message_id = ?", [gid, mid]);
      tell(await memberIds(gid), "group_update", { group_id: gid, action: "pins" });
    }
    res.json({ ok: true, pinned: want });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

/* ---------- media, links and docs ---------- */
// ?type=media|links|docs&before=ID  -> 30 items, has_more tells if there are more
router.get("/:id/media", async function (req, res) {
  try {
    const me = Number(req.user.id);
    const gid = toId(req.params.id);
    if (!gid) return res.status(400).json({ error: "Invalid group" });
    const vi = await viewInfo(gid, me);
    if (!vi) return res.status(403).json({ error: "Not allowed" });

    const type = String(req.query.type || "media");
    let typeCond;
    if (type === "links") {
      typeCond = " AND (gm.text LIKE '%http://%' OR gm.text LIKE '%https://%' OR gm.text LIKE '%www.%')";
    } else if (type === "docs") {
      typeCond = " AND gm.media_type IN ('file', 'audio') AND gm.media_url IS NOT NULL";
    } else {
      typeCond = " AND (gm.image_url IS NOT NULL OR (gm.media_type = 'video' AND gm.media_url IS NOT NULL))";
    }

    const params = [gid, vi.low, me];
    let sql =
      "SELECT gm.id, gm.sender_id, u.username AS sender_name, gm.text, gm.created_at, " +
     "gm.image_url, gm.media_url, gm.media_type, gm.media_name, gm.file_removed " +
      "FROM group_messages gm LEFT JOIN users u ON u.id = gm.sender_id " +
      "WHERE gm.group_id = ? AND gm.deleted = 0 AND gm.is_system = 0 AND gm.id > ?" + notHidden("gm") + typeCond;
    const before = Number(req.query.before) || 0;
    if (before) {
      sql += " AND gm.id < ?";
      params.push(before);
    }
    sql += " ORDER BY gm.id DESC LIMIT 31";
    const [rows] = await db.query(sql, params);
    const more = rows.length > 30;
    const items = rows.slice(0, 30).map(function (r) {
      return {
        id: Number(r.id),
        sender_id: Number(r.sender_id),
        sender_name: r.sender_name || "",
        text: r.text,
        created_at: r.created_at,
        image_url: r.image_url || null,
        media_url: r.media_url || null,
        media_type: r.media_type || null,
               media_name: r.media_name || null,
        file_removed: Number(r.file_removed) || 0
           };
    });
    res.json({ items: items, has_more: more });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

/* ---------- pin / mute / hide and lock / delete for me ---------- */
// body: { archived: true/false }
router.post("/:id/archive", async function (req, res) {
  try {
    const me = Number(req.user.id);
    const gid = toId(req.params.id);
    if (!gid) return res.status(400).json({ error: "Invalid group" });
    if (!(await isMemberOf(gid, me))) return res.status(403).json({ error: "Not allowed" });
    const want = !!(req.body && req.body.archived);
    await setPref(gid, me, "archived", want ? 1 : 0);
    if (want) await setPref(gid, me, "pinned", 0);
    tell([me], "group_update", { group_id: gid, action: "prefs" });
    res.json({ ok: true, archived: want });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});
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

// body: { muted: true/false, until: ISO date or null (null = always) }
router.post("/:id/mute", async function (req, res) {
  try {
    const me = Number(req.user.id);
    const gid = toId(req.params.id);
    if (!gid) return res.status(400).json({ error: "Invalid group" });
    if (!(await isMemberOf(gid, me))) return res.status(403).json({ error: "Not allowed" });

    const [cur] = await db.query("SELECT muted, muted_until FROM group_prefs WHERE group_id = ? AND user_id = ?", [gid, me]);
    const was = cur.length && isMutedNow(cur[0].muted, cur[0].muted_until);
    const b = req.body || {};
    const want = typeof b.muted === "undefined" ? !was : !!b.muted;

    let until = null;
    if (want && b.until) {
      const d = new Date(String(b.until));
      if (isNaN(d.getTime()) || d.getTime() <= Date.now()) {
        return res.status(400).json({ error: "Pick a time in the future" });
      }
      if (d.getTime() > Date.now() + 366 * 86400000) {
        return res.status(400).json({ error: "Pick a time within one year" });
      }
      until = d;
    }

    await db.query(
      "INSERT INTO group_prefs (group_id, user_id, muted, muted_until) VALUES (?, ?, ?, ?) " +
      "ON DUPLICATE KEY UPDATE muted = VALUES(muted), muted_until = VALUES(muted_until)",
      [gid, me, want ? 1 : 0, want ? until : null]
    );
    tell([me], "group_update", { group_id: gid, action: "prefs" });
    res.json({ ok: true, muted: want, until: want && until ? until.toISOString() : null });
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
/* ---------- Disappearing messages (only for me) ---------- */
const DISAP_OK = [0, 86400, 604800, 7776000];

router.get("/:id/disappear", async function (req, res) {
  try {
    const me = Number(req.user.id);
    const gid = toId(req.params.id);
    if (!gid) return res.status(400).json({ error: "Invalid group" });
    if (!(await isMemberOf(gid, me))) return res.status(403).json({ error: "Not allowed" });
    const [r] = await db.query("SELECT disap_secs FROM group_prefs WHERE group_id = ? AND user_id = ?", [gid, me]);
    res.json({ secs: r.length ? Number(r[0].disap_secs) || 0 : 0 });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

router.post("/:id/disappear", async function (req, res) {
  try {
    const me = Number(req.user.id);
    const gid = toId(req.params.id);
    if (!gid) return res.status(400).json({ error: "Invalid group" });
    if (!(await isMemberOf(gid, me))) return res.status(403).json({ error: "Not allowed" });
    const secs = Number(req.body && req.body.secs);
    if (DISAP_OK.indexOf(secs) < 0) return res.status(400).json({ error: "Invalid time" });
    const [cur] = await db.query("SELECT disap_secs FROM group_prefs WHERE group_id = ? AND user_id = ?", [gid, me]);
    if (cur.length && Number(cur[0].disap_secs) === secs) return res.json({ ok: true, secs: secs });
    const [mx] = await db.query("SELECT COALESCE(MAX(id), 0) AS n FROM group_messages WHERE group_id = ?", [gid]);
    await db.query(
      "INSERT INTO group_prefs (group_id, user_id, disap_secs, disap_from) VALUES (?, ?, ?, ?) " +
      "ON DUPLICATE KEY UPDATE disap_secs = VALUES(disap_secs), disap_from = VALUES(disap_from)",
      [gid, me, secs, Number(mx[0].n)]
    );
    res.json({ ok: true, secs: secs });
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

/* ---------- change group name, photo or description ---------- */
// body: { name } and/or { avatar_url } ("" removes the photo) and/or { description }
// Admins always. Other members only when "Only admins can edit group info" is off.
router.post("/:id/edit", async function (req, res) {
  try {
    const me = Number(req.user.id);
    const gid = toId(req.params.id);
    if (!gid) return res.status(400).json({ error: "Invalid group" });

    const g = await getGroup(gid);
    if (!g) return res.status(404).json({ error: "Group not found" });
    if (!(await isMemberOf(gid, me))) return res.status(403).json({ error: "Not allowed" });
    const perms = await getPerms(gid);
    if (perms.only_admins_edit && !(await isAdminOf(gid, me))) {
      return res.status(403).json({ error: "Only admins can change this" });
    }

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

/* ---------- permissions (admins) ---------- */
// body: { only_admins_send, only_admins_edit, only_admins_add, only_admins_pin, join_approval } (0/1)
router.post("/:id/permissions", async function (req, res) {
  try {
    const me = Number(req.user.id);
    const gid = toId(req.params.id);
    if (!gid) return res.status(400).json({ error: "Invalid group" });
    const g = await getGroup(gid);
    if (!g) return res.status(404).json({ error: "Group not found" });
    if (!(await isAdminOf(gid, me))) return res.status(403).json({ error: "Only admins can change this" });

    const b = req.body || {};
    const f = function (v) { return v === true || v === 1 || v === "1" ? 1 : 0; };
    await db.query(
      "UPDATE chat_groups SET only_admins_send = ?, only_admins_edit = ?, only_admins_add = ?, only_admins_pin = ?, join_approval = ? WHERE id = ?",
      [f(b.only_admins_send), f(b.only_admins_edit), f(b.only_admins_add), f(b.only_admins_pin), f(b.join_approval), gid]
    );
    tell(await memberIds(gid), "group_update", { group_id: gid, action: "perms" });
    res.json({ ok: true, perms: await getPerms(gid) });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

/* ---------- invite link (admins) ---------- */
async function makeCode() {
  for (let i = 0; i < 5; i++) {
    const code = crypto.randomBytes(12).toString("hex");
    const [x] = await db.query("SELECT 1 FROM chat_groups WHERE invite_code = ?", [code]);
    if (!x.length) return code;
  }
  return crypto.randomBytes(16).toString("hex");
}

router.get("/:id/invite", async function (req, res) {
  try {
    const me = Number(req.user.id);
    const gid = toId(req.params.id);
    if (!gid) return res.status(400).json({ error: "Invalid group" });
    const g = await getGroup(gid);
    if (!g) return res.status(404).json({ error: "Group not found" });
    if (!(await isAdminOf(gid, me))) return res.status(403).json({ error: "Only admins can see the link" });

    const [r] = await db.query("SELECT invite_code FROM chat_groups WHERE id = ?", [gid]);
    let code = r.length ? r[0].invite_code : null;
    if (!code) {
      code = await makeCode();
      await db.query("UPDATE chat_groups SET invite_code = ? WHERE id = ?", [code, gid]);
    }
    res.json({ ok: true, code: code });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

router.post("/:id/invite/reset", async function (req, res) {
  try {
    const me = Number(req.user.id);
    const gid = toId(req.params.id);
    if (!gid) return res.status(400).json({ error: "Invalid group" });
    const g = await getGroup(gid);
    if (!g) return res.status(404).json({ error: "Group not found" });
    if (!(await isAdminOf(gid, me))) return res.status(403).json({ error: "Only admins can reset the link" });

    const code = await makeCode();
    await db.query("UPDATE chat_groups SET invite_code = ? WHERE id = ?", [code, gid]);
    res.json({ ok: true, code: code });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

/* ---------- join requests (admins) ---------- */
router.get("/:id/requests", async function (req, res) {
  try {
    const me = Number(req.user.id);
    const gid = toId(req.params.id);
    if (!gid) return res.status(400).json({ error: "Invalid group" });
    if (!(await isAdminOf(gid, me))) return res.status(403).json({ error: "Only admins can see requests" });

    const [rows] = await db.query(
      "SELECT r.user_id, r.created_at, u.username, u.avatar_url, u.priv_photo " +
      "FROM group_join_requests r JOIN users u ON u.id = r.user_id " +
      "WHERE r.group_id = ? ORDER BY r.created_at ASC",
      [gid]
    );
    res.json({
      requests: rows.map(function (r) {
        return {
          user_id: Number(r.user_id),
          username: r.username,
          avatar_url: Number(r.priv_photo) !== 0 ? (r.avatar_url || null) : null,
          created_at: r.created_at
        };
      })
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

// body: { approve: true/false }
router.post("/:id/requests/:uid", async function (req, res) {
  try {
    const me = Number(req.user.id);
    const gid = toId(req.params.id);
    const uid = toId(req.params.uid);
    if (!gid || !uid) return res.status(400).json({ error: "Invalid request" });
    const g = await getGroup(gid);
    if (!g) return res.status(404).json({ error: "Group not found" });
    if (!(await isAdminOf(gid, me))) return res.status(403).json({ error: "Only admins can do this" });

    const [rq] = await db.query("SELECT 1 FROM group_join_requests WHERE group_id = ? AND user_id = ?", [gid, uid]);
    if (!rq.length) return res.status(404).json({ error: "Request not found" });

    const approve = !!(req.body && req.body.approve);
    if (!approve) {
      await db.query("DELETE FROM group_join_requests WHERE group_id = ? AND user_id = ?", [gid, uid]);
      tell(await adminIds(gid), "group_update", { group_id: gid, action: "requests" });
      return res.json({ ok: true });
    }

    const ids = await memberIds(gid);
    if (ids.indexOf(uid) < 0) {
      if (ids.length >= MAX_MEMBERS) {
        return res.status(400).json({ error: "A group can have only " + MAX_MEMBERS + " members" });
      }
      await db.query(
        "INSERT INTO group_members (group_id, user_id, visible_from) " +
        "SELECT ?, ?, COALESCE(MAX(id), 0) + 1 FROM group_messages WHERE group_id = ?",
        [gid, uid, gid]
      );
      ids.push(uid);
    }
    await db.query("DELETE FROM group_join_requests WHERE group_id = ? AND user_id = ?", [gid, uid]);
    tell(ids, "group_update", { group_id: gid, action: "added", user_id: uid });
    await addNotice(gid, me, (await userName(uid)) + " joined using the invite link");
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

/* ---------- add a person ---------- */
// body: { username: "name or mobile" }
// A new person sees only messages from now on (older ones only if the admin allows).
router.post("/:id/members", async function (req, res) {
  try {
    const me = Number(req.user.id);
    const gid = toId(req.params.id);
    if (!gid) return res.status(400).json({ error: "Invalid group" });

    const g = await getGroup(gid);
    if (!g) return res.status(404).json({ error: "Group not found" });
    if (!(await isMemberOf(gid, me))) return res.status(403).json({ error: "Not allowed" });
    const perms = await getPerms(gid);
    if (perms.only_admins_add && !(await isAdminOf(gid, me))) {
      return res.status(403).json({ error: "Only admins can add people" });
    }

    const b = req.body || {};
      const txt = b.username || b.mobile || b.member || b.identifier || b.query || "";
    let u = null;
    if (toId(b.chatId)) {
      const [c] = await db.query(
        "SELECT u.id, u.username FROM chats c JOIN users u ON u.id = IF(c.user1_id = ?, c.user2_id, c.user1_id) WHERE c.id = ? AND (c.user1_id = ? OR c.user2_id = ?)",
        [me, toId(b.chatId), me, me]
      );
      if (c.length) u = { id: Number(c[0].id), username: c[0].username };
    } else {
      u = await findUser(txt);
    }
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
    await db.query("DELETE FROM group_join_requests WHERE group_id = ? AND user_id = ?", [gid, u.id]);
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
      await wipeGroup(gid);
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

/* ---------- delete the whole group (owner only) ---------- */
router.post("/:id/delete-group", async function (req, res) {
  try {
    const me = Number(req.user.id);
    const gid = toId(req.params.id);
    if (!gid) return res.status(400).json({ error: "Invalid group" });

    const g = await getGroup(gid);
    if (!g) return res.status(404).json({ error: "Group not found" });
    if (Number(g.creator_id) !== me) return res.status(403).json({ error: "Only the owner can delete the group" });

    const ids = await memberIds(gid);
    await wipeGroup(gid);
    tell(ids, "group_update", { group_id: gid, action: "deleted" });
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

module.exports = router;
