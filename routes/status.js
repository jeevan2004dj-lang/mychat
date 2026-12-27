const express = require("express");
const jwt = require("jsonwebtoken");
const db = require("../db");

const router = express.Router();
const DAY_MS = 24 * 3600000;
const MAX_ACTIVE = 30;
const CL = "https://res.cloudinary.com/t2npjdqf/";
const POLL_COLORS = ["blue", "yellow", "green", "purple", "pink", "sky", "mint", "lemon", "lavender", "rose", "peach", "aqua", "lilac", "sand", "grey"];
let io = null;
let dropFiles = null;

// server.js calls this once: gives the socket server and the Cloudinary delete function
router.init = function (socketIo, dropFn) {
  io = socketIo;
  dropFiles = dropFn;
};

/* ---------- tables (safe to run again and again) ---------- */
router.ensureTables = async function () {
  try {
    await db.query(
      "CREATE TABLE IF NOT EXISTS status_posts (" +
      "id INT AUTO_INCREMENT PRIMARY KEY, " +
      "user_id INT NOT NULL, " +
      "kind VARCHAR(8) NOT NULL, " +
      "text TEXT NULL, " +
      "media_url VARCHAR(500) NULL, " +
      "bg VARCHAR(10) NULL, " +
      "created_ms BIGINT NOT NULL, " +
      "expires_ms BIGINT NOT NULL, " +
      "INDEX (user_id), INDEX (expires_ms))"
    );
    await db.query(
      "CREATE TABLE IF NOT EXISTS status_views (" +
      "status_id INT NOT NULL, viewer_id INT NOT NULL, viewed_ms BIGINT NOT NULL, " +
      "PRIMARY KEY (status_id, viewer_id), INDEX (viewer_id))"
    );
    await db.query(
      "CREATE TABLE IF NOT EXISTS status_privacy (" +
      "user_id INT NOT NULL PRIMARY KEY, mode VARCHAR(10) NOT NULL DEFAULT 'contacts')"
    );
    await db.query(
      "CREATE TABLE IF NOT EXISTS status_privacy_users (" +
      "user_id INT NOT NULL, other_id INT NOT NULL, kind VARCHAR(10) NOT NULL, " +
      "PRIMARY KEY (user_id, other_id, kind), INDEX (other_id))"
    );
    await db.query("CREATE TABLE IF NOT EXISTS status_likes (status_id INT NOT NULL, user_id INT NOT NULL, liked_ms BIGINT NOT NULL, PRIMARY KEY (status_id, user_id), INDEX (user_id))");
       await db.query("CREATE TABLE IF NOT EXISTS status_downloads (status_id INT NOT NULL, user_id INT NOT NULL, down_ms BIGINT NOT NULL, PRIMARY KEY (status_id, user_id))");
    await db.query("CREATE TABLE IF NOT EXISTS status_shares (status_id INT NOT NULL, user_id INT NOT NULL, shared_ms BIGINT NOT NULL, PRIMARY KEY (status_id, user_id))");
    await db.query("CREATE TABLE IF NOT EXISTS status_scheduled (id INT AUTO_INCREMENT PRIMARY KEY, user_id INT NOT NULL, kind VARCHAR(8) NOT NULL, text TEXT NULL, media_url VARCHAR(500) NULL, bg VARCHAR(10) NULL, send_ms BIGINT NOT NULL, claimed_ms BIGINT NOT NULL DEFAULT 0, INDEX (user_id), INDEX (send_ms))");
    const dlTables = ["status_privacy", "status_posts", "status_scheduled"];
    for (const t of dlTables) {
      try { await db.query("ALTER TABLE " + t + " ADD COLUMN allow_dl TINYINT NOT NULL DEFAULT 0"); } catch (e2) { /* column already exists */ }
    }
    await db.query("CREATE TABLE IF NOT EXISTS status_audience (status_id INT NOT NULL, user_id INT NOT NULL, PRIMARY KEY (status_id, user_id), INDEX (user_id))");
    const newCols = [
      "allow_reply TINYINT NOT NULL DEFAULT 1",
      "aud_mode VARCHAR(10) NOT NULL DEFAULT ''",
      "v_start FLOAT NULL",
      "v_end FLOAT NULL",
      "v_mute TINYINT NOT NULL DEFAULT 0",
      "audio_url VARCHAR(500) NULL",
      "audio_secs FLOAT NULL",
      "allow_share TINYINT NOT NULL DEFAULT 0",
          "allow_like TINYINT NOT NULL DEFAULT 1",
      "reshared TINYINT NOT NULL DEFAULT 0"
    ];
    for (const t2 of ["status_posts", "status_scheduled"]) {
      for (const c of newCols) {
        try { await db.query("ALTER TABLE " + t2 + " ADD COLUMN " + c); } catch (e3) { /* already there */ }
      }
    }
    try { await db.query("ALTER TABLE status_scheduled ADD COLUMN aud_ids TEXT NULL"); } catch (e4) { /* already there */ }
    try { await db.query("ALTER TABLE status_scheduled ADD COLUMN poll_json TEXT NULL"); } catch (e4b) { /* already there */ }
    await db.query("CREATE TABLE IF NOT EXISTS status_mutes (user_id INT NOT NULL, muted_id INT NOT NULL, PRIMARY KEY (user_id, muted_id), INDEX (muted_id))");

    /* poll tables */
    await db.query(
      "CREATE TABLE IF NOT EXISTS status_polls (" +
      "status_id INT NOT NULL PRIMARY KEY, multi TINYINT NOT NULL DEFAULT 0, color VARCHAR(10) NOT NULL DEFAULT 'blue', " +
      "show_bars TINYINT NOT NULL DEFAULT 1, show_crown TINYINT NOT NULL DEFAULT 1, show_before TINYINT NOT NULL DEFAULT 1, " +
      "allow_add TINYINT NOT NULL DEFAULT 0, closes_ms BIGINT NOT NULL DEFAULT 0)"
    );
    await db.query(
      "CREATE TABLE IF NOT EXISTS status_poll_options (" +
      "id INT AUTO_INCREMENT PRIMARY KEY, status_id INT NOT NULL, text VARCHAR(200) NOT NULL, pos INT NOT NULL DEFAULT 0, INDEX (status_id))"
    );
    await db.query(
      "CREATE TABLE IF NOT EXISTS status_poll_votes (" +
      "status_id INT NOT NULL, option_id INT NOT NULL, user_id INT NOT NULL, voted_ms BIGINT NOT NULL, " +
      "PRIMARY KEY (option_id, user_id), INDEX (status_id, user_id))"
    );
  } catch (e) {
    console.error("Could not set up status tables", e);
  }
};

/* ---------- login check ---------- */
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

/* ---------- helpers ---------- */
function tell(ids, event, payload) {
  if (!io) return;
  ids.forEach(function (id) { io.to("user:" + id).emit(event, payload); });
}

function toId(v) {
  const n = Number(v);
  return n > 0 && Math.floor(n) === n ? n : 0;
}

function cleanIds(list) {
  const out = [];
  (Array.isArray(list) ? list : []).forEach(function (x) {
    const n = toId(x);
    if (n && out.indexOf(n) < 0) out.push(n);
  });
  return out.slice(0, 500);
}

// People I have a chat with
async function contactIds(uid) {
  const [r] = await db.query("SELECT user1_id, user2_id FROM chats WHERE user1_id = ? OR user2_id = ?", [uid, uid]);
  const seen = {};
  r.forEach(function (x) {
    const o = Number(x.user1_id) === uid ? Number(x.user2_id) : Number(x.user1_id);
    if (o && o !== uid) seen[o] = true;
  });
  return Object.keys(seen).map(Number);
}

// People who blocked me, or whom I blocked
async function blockedSet(uid) {
  const out = {};
  try {
    const [r] = await db.query("SELECT blocker_id, blocked_id FROM user_blocks WHERE blocker_id = ? OR blocked_id = ?", [uid, uid]);
    r.forEach(function (x) {
      out[Number(x.blocker_id) === uid ? Number(x.blocked_id) : Number(x.blocker_id)] = true;
    });
  } catch (e) {
    console.error(e);
  }
  return out;
}

// Can this viewer see this owner's status? (chat, block and privacy checked)
async function canSee(owner, viewer) {
  if (owner === viewer) return true;
  const [c] = await db.query(
    "SELECT 1 FROM chats WHERE (user1_id = ? AND user2_id = ?) OR (user1_id = ? AND user2_id = ?) LIMIT 1",
    [owner, viewer, viewer, owner]
  );
  if (!c.length) return false;
  const bl = await blockedSet(owner);
  if (bl[viewer]) return false;
  const [p] = await db.query("SELECT mode FROM status_privacy WHERE user_id = ?", [owner]);
  const mode = p.length ? p[0].mode : "contacts";
  if (mode === "contacts") return true;
  const [x] = await db.query(
    "SELECT 1 FROM status_privacy_users WHERE user_id = ? AND other_id = ? AND kind = ? LIMIT 1",
    [owner, viewer, mode]
  );
  return mode === "except" ? x.length === 0 : x.length > 0;
}

// Everyone who may see this owner's statuses
async function viewersOf(owner) {
  const ids = await contactIds(owner);
  if (!ids.length) return [];
  const bl = await blockedSet(owner);
  const [p] = await db.query("SELECT mode FROM status_privacy WHERE user_id = ?", [owner]);
  const mode = p.length ? p[0].mode : "contacts";
  let listed = {};
  if (mode !== "contacts") {
    const [l] = await db.query("SELECT other_id FROM status_privacy_users WHERE user_id = ? AND kind = ?", [owner, mode]);
    l.forEach(function (x) { listed[Number(x.other_id)] = true; });
  }
  return ids.filter(function (id) {
    if (bl[id]) return false;
    if (mode === "except") return !listed[id];
    if (mode === "only") return !!listed[id];
    return true;
  });
}

// Can this viewer see this one status? (its own audience first, else the owner's privacy)
async function canSeePost(s, viewer) {
  const owner = Number(s.user_id);
  if (owner === viewer) return true;
  const am = String(s.aud_mode || "");
  if (!am) return canSee(owner, viewer);
  const [c] = await db.query(
    "SELECT 1 FROM chats WHERE (user1_id = ? AND user2_id = ?) OR (user1_id = ? AND user2_id = ?) LIMIT 1",
    [owner, viewer, viewer, owner]
  );
  if (!c.length) return false;
  const bl = await blockedSet(owner);
  if (bl[viewer]) return false;
  if (am === "contacts") return true;
  const [x] = await db.query("SELECT 1 FROM status_audience WHERE status_id = ? AND user_id = ? LIMIT 1", [Number(s.id), viewer]);
  return am === "except" ? x.length === 0 : x.length > 0;
}

function pickAudience(b, mineIds) {
  const mode = ["contacts", "except", "only"].indexOf(b.audMode) >= 0 ? b.audMode : "";
  const ids = (mode === "except" || mode === "only")
    ? cleanIds(b.audIds).filter(function (x) { return mineIds.indexOf(x) >= 0; })
    : [];
  return { mode: mode, ids: ids };
}

async function saveAudience(statusId, ids) {
  if (!ids || !ids.length) return;
  const rows = ids.map(function (id) { return [statusId, id]; });
  await db.query("INSERT IGNORE INTO status_audience (status_id, user_id) VALUES ?", [rows]);
}

/* ---------- poll helpers ---------- */

// Checks the poll settings sent by the app. Returns { cfg } or { error }
function readPollCfg(c) {
  c = c || {};
  const seen = {};
  const options = [];
  (Array.isArray(c.options) ? c.options : []).forEach(function (o) {
    const t = String(o || "").trim().slice(0, 100);
    const k = t.toLowerCase();
    if (t && !seen[k]) { seen[k] = 1; options.push(t); }
  });
  if (options.length < 2) return { error: "Add at least 2 options" };
  if (options.length > 6) return { error: "Up to 6 options" };
  let closes = Math.floor(Number(c.closesAt));
  if (!(closes > 0)) closes = 0;
  return {
    cfg: {
      options: options,
      multi: c.multi ? 1 : 0,
      color: POLL_COLORS.indexOf(c.color) >= 0 ? c.color : "blue",
      showBars: c.showBars === false ? 0 : 1,
      showCrown: c.showCrown === false ? 0 : 1,
      showBefore: c.showBefore === false ? 0 : 1,
      allowAdd: c.allowAdd ? 1 : 0,
      closesMs: closes
    }
  };
}

async function savePoll(statusId, cfg) {
  await db.query(
    "INSERT INTO status_polls (status_id, multi, color, show_bars, show_crown, show_before, allow_add, closes_ms) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    [statusId, cfg.multi, cfg.color, cfg.showBars, cfg.showCrown, cfg.showBefore, cfg.allowAdd, cfg.closesMs]
  );
  const rows = cfg.options.map(function (t, i) { return [statusId, t, i]; });
  await db.query("INSERT INTO status_poll_options (status_id, text, pos) VALUES ?", [rows]);
}

async function dropPoll(ids) {
  if (!ids || !ids.length) return;
  await db.query("DELETE FROM status_poll_votes WHERE status_id IN (?)", [ids]);
  await db.query("DELETE FROM status_poll_options WHERE status_id IN (?)", [ids]);
  await db.query("DELETE FROM status_polls WHERE status_id IN (?)", [ids]);
}

// The poll as one viewer sees it
async function buildPoll(id, me, owner) {
  const [pr] = await db.query(
    "SELECT p.*, s.text AS q FROM status_polls p JOIN status_posts s ON s.id = p.status_id WHERE p.status_id = ?",
    [id]
  );
  if (!pr.length) return null;
  const p = pr[0];
  const [os] = await db.query("SELECT id, text FROM status_poll_options WHERE status_id = ? ORDER BY pos ASC, id ASC", [id]);
  const [vs] = await db.query("SELECT option_id, user_id FROM status_poll_votes WHERE status_id = ?", [id]);
  const counts = {};
  const voters = {};
  const my = [];
  vs.forEach(function (v) {
    const o = Number(v.option_id);
    counts[o] = (counts[o] || 0) + 1;
    voters[Number(v.user_id)] = true;
    if (Number(v.user_id) === me) my.push(o);
  });
  const isOwner = me === owner;
  const hidden = !isOwner && Number(p.show_before) === 0 && my.length === 0;
  const reveal = isOwner || (!hidden && Number(p.show_bars) === 1);
  return {
    question: p.q || "",
    multi: Number(p.multi) === 1,
    color: p.color,
    show_bars: Number(p.show_bars) === 1,
    show_crown: Number(p.show_crown) === 1,
    show_before: Number(p.show_before) === 1,
    allow_add: Number(p.allow_add) === 1,
    closes_ms: Number(p.closes_ms) > 0 ? Number(p.closes_ms) : null,
    hidden: hidden,
    total: reveal ? Object.keys(voters).length : 0,
    my: my,
    options: os.map(function (o) {
      return { id: Number(o.id), text: o.text, count: reveal ? (counts[Number(o.id)] || 0) : 0 };
    })
  };
}

function pollIsClosed(p) {
  return Number(p.closes_ms) > 0 && Number(p.closes_ms) <= Date.now();
}

async function tellPoll(owner, statusId) {
  try {
    const ids = await viewersOf(owner);
    ids.push(owner);
    tell(ids, "status_poll", { status_id: statusId });
  } catch (e) {
    console.error(e);
  }
}

// Reads and checks the body of a new or scheduled status
async function readStatusBody(b, me) {
  const kind = ["text", "image", "video", "poll"].indexOf(b.kind) >= 0 ? b.kind : "";
  if (!kind) return { error: "Invalid status" };
  const text = String(b.text || "").trim().slice(0, kind === "poll" ? 200 : 700);
  let mediaUrl = null;
  let bg = null;
  let vStart = null;
  let vEnd = null;
  let vMute = 0;
  let audioUrl = null;
  let audioSecs = null;
  let poll = null;
  const au = String(b.audioUrl || "").trim();
  if (au) {
    const sec = Number(b.audioSecs);
    if (au.indexOf(CL) !== 0 || au.length > 500 || au.indexOf("/video/upload/") < 0) return { error: "Invalid voice" };
    if (!(sec > 0 && sec <= 61)) return { error: "Voice must be 60 seconds or shorter" };
    audioUrl = au;
    audioSecs = Math.round(sec * 10) / 10;
  }
  if (kind === "text") {
    if (!text && !audioUrl) return { error: "Type something first" };
    bg = /^#[0-9a-fA-F]{6}$/.test(String(b.bg || "")) ? String(b.bg) : "#2f7de1";
  } else if (kind === "poll") {
    if (!text) return { error: "Type a question" };
    const pc = readPollCfg(b.poll);
    if (pc.error) return { error: pc.error };
    poll = pc.cfg;
  } else {
    mediaUrl = String(b.mediaUrl || "").trim();
    const part = kind === "image" ? "/image/upload/" : "/video/upload/";
    if (mediaUrl.indexOf(CL) !== 0 || mediaUrl.length > 500 || mediaUrl.indexOf(part) < 0) return { error: "Invalid file" };
    if (kind === "video") {
      const s = Number(b.trimStart);
      const e = Number(b.trimEnd);
      if (isFinite(s) && isFinite(e) && s >= 0 && e > s) {
        if (e - s > 61) return { error: "Video must be 60 seconds or shorter" };
        vStart = Math.round(s * 10) / 10;
        vEnd = Math.round(e * 10) / 10;
      }
      vMute = b.mute ? 1 : 0;
    }
  }
  const mine = await contactIds(me);
  const aud = pickAudience(b, mine);
  if (aud.mode === "only" && !aud.ids.length) return { error: "Pick at least one person" };
  return {
    kind: kind, text: text, mediaUrl: mediaUrl, bg: bg,
    allowDl: b.allowDl ? 1 : 0,
    allowReply: b.allowReply === false ? 0 : 1,
    allowShare: b.allowShare ? 1 : 0,
    allowLike: b.allowLike === false ? 0 : 1,
    poll: poll,
    vStart: vStart, vEnd: vEnd, vMute: vMute, audioUrl: audioUrl, audioSecs: audioSecs,
    audMode: aud.mode, audIds: aud.ids
  };
}

// Tell contacts who are tagged with @name (only if they can see this status)
async function notifyMentions(owner, text, statusId, audMode) {
  try {
    if (!text || String(text).indexOf("@") < 0) return;
    const ids = await contactIds(owner);
    if (!ids.length) return;
    const [us] = await db.query("SELECT id, username FROM users WHERE id IN (?)", [ids]);
    const [me] = await db.query("SELECT username FROM users WHERE id = ?", [owner]);
    const low = String(text).toLowerCase();
    const from = me.length ? me[0].username : "Someone";
    for (let i = 0; i < us.length; i++) {
      const nm = String(us[i].username || "").toLowerCase();
      if (!nm || low.indexOf("@" + nm) < 0) continue;
      if (!(await canSeePost({ id: statusId, user_id: owner, aud_mode: audMode || "" }, Number(us[i].id)))) continue;
      tell([Number(us[i].id)], "status_mention", { status_id: statusId, from: from });
    }
  } catch (e) {
    console.error(e);
  }
}

function photoOf(row, me) {
  const show = Number(row.id) === me || Number(row.priv_photo) !== 0;
  return show ? (row.avatar_url || null) : null;
}

function item(r, views) {
  return {
    id: Number(r.id),
    kind: r.kind,
    text: r.text || "",
    media_url: r.media_url || null,
    bg: r.bg || "#2f7de1",
    created_ms: Number(r.created_ms),
    expires_ms: Number(r.expires_ms),
    views: views || 0,
    allow_dl: Number(r.allow_dl) === 1,
    allow_reply: r.allow_reply === undefined ? true : Number(r.allow_reply) !== 0,
    allow_share: Number(r.allow_share) === 1,
        reshared: Number(r.reshared) === 1,
    allow_like: r.allow_like === undefined || r.allow_like === null ? true : Number(r.allow_like) !== 0,
    v_start: r.v_start === null || r.v_start === undefined ? null : Number(r.v_start),
    v_end: r.v_end === null || r.v_end === undefined ? null : Number(r.v_end),
    v_mute: Number(r.v_mute) === 1,
    audio_url: r.audio_url || null,
    audio_secs: r.audio_secs === null || r.audio_secs === undefined ? null : Number(r.audio_secs)
  };
}

async function tellOwnerCircle(owner) {
  try {
    const ids = await viewersOf(owner);
    ids.push(owner);
    tell(ids, "status_update", { user_id: owner });
  } catch (e) {
    console.error(e);
  }
}

/* ---------- feed: my statuses + my contacts' statuses ---------- */
router.get("/feed", async function (req, res) {
  try {
    const me = Number(req.user.id);
    const now = Date.now();

    const [mr] = await db.query("SELECT username, avatar_url FROM users WHERE id = ?", [me]);
    const meInfo = {
      id: me,
      username: mr.length ? mr[0].username : "",
      avatar_url: mr.length ? (mr[0].avatar_url || null) : null
    };
    const [pd] = await db.query("SELECT allow_dl FROM status_privacy WHERE user_id = ?", [me]);
    meInfo.allow_dl = pd.length ? Number(pd[0].allow_dl) === 1 : false;
    const [mineRows] = await db.query(
      "SELECT id, kind, text, media_url, bg, allow_dl, allow_reply, allow_like, aud_mode, v_start, v_end, v_mute, audio_url, audio_secs, allow_share, reshared, created_ms, expires_ms FROM status_posts WHERE user_id = ? AND expires_ms > ? ORDER BY id ASC",
      [me, now]
    );
    const counts = {};
    if (mineRows.length) {
      const [vc] = await db.query(
        "SELECT status_id, COUNT(*) AS n FROM status_views WHERE status_id IN (?) GROUP BY status_id",
        [mineRows.map(function (r) { return Number(r.id); })]
      );
      vc.forEach(function (r) { counts[Number(r.status_id)] = Number(r.n); });
    }
    const lcounts = {};
    if (mineRows.length) {
      const [lc0] = await db.query(
        "SELECT status_id, COUNT(*) AS n FROM status_likes WHERE status_id IN (?) GROUP BY status_id",
        [mineRows.map(function (r) { return Number(r.id); })]
      );
      lc0.forEach(function (r) { lcounts[Number(r.status_id)] = Number(r.n); });
    }
    const audMine = {};
    const audMineIds = mineRows.filter(function (r) { return r.aud_mode === "except" || r.aud_mode === "only"; }).map(function (r) { return Number(r.id); });
    if (audMineIds.length) {
      const [am0] = await db.query("SELECT status_id, user_id FROM status_audience WHERE status_id IN (?)", [audMineIds]);
      am0.forEach(function (r) { (audMine[Number(r.status_id)] = audMine[Number(r.status_id)] || []).push(Number(r.user_id)); });
    }
    const mine = mineRows.map(function (r) {
      const it0 = item(r, counts[Number(r.id)] || 0);
      it0.aud_mode = String(r.aud_mode || "");
      it0.aud_ids = audMine[Number(r.id)] || [];
      it0.likes = lcounts[Number(r.id)] || 0;
      return it0;
    });
     for (const it1 of mine) {
      const [sh0] = await db.query("SELECT COUNT(*) AS n FROM status_shares h JOIN status_views v ON v.status_id = h.status_id AND v.viewer_id = h.user_id WHERE h.status_id = ?", [it1.id]);
      const [rp0] = await db.query(
        "SELECT COUNT(DISTINCT m.sender_id) AS n FROM messages m JOIN chats c ON c.id = m.chat_id JOIN status_views v ON v.status_id = ? AND v.viewer_id = m.sender_id " +
        "WHERE (c.user1_id = ? OR c.user2_id = ?) AND m.sender_id <> ? AND m.deleted = 0 AND m.forwarded = 0 AND m.text LIKE ?",
        [it1.id, me, me, me, "%[[status:%#" + it1.id + "|%"]
      );
      it1.shared = Number(sh0[0].n);
           it1.replied = Number(rp0[0].n);
    }
    for (let mi = 0; mi < mine.length; mi++) {
      if (mine[mi].kind === "poll") mine[mi].poll = await buildPoll(mine[mi].id, me, me);
    }

    let ids = await contactIds(me);
    const bl = await blockedSet(me);
    ids = ids.filter(function (id) { return !bl[id]; });
    const mutedSet = {};
    try {
      const [mu] = await db.query("SELECT muted_id FROM status_mutes WHERE user_id = ?", [me]);
      mu.forEach(function (r) { mutedSet[Number(r.muted_id)] = true; });
    } catch (e9) { /* table not ready */ }

    const contacts = [];
    if (ids.length) {
      const [posts] = await db.query(
        "SELECT id, user_id, kind, text, media_url, bg, allow_dl, allow_reply, allow_like, aud_mode, v_start, v_end, v_mute, audio_url, audio_secs, allow_share, reshared, created_ms, expires_ms FROM status_posts WHERE user_id IN (?) AND expires_ms > ? ORDER BY id ASC",
        [ids, now]
      );
      if (posts.length) {
        const owners = [];
        posts.forEach(function (p) { if (owners.indexOf(Number(p.user_id)) < 0) owners.push(Number(p.user_id)); });

        const [prs] = await db.query("SELECT user_id, mode FROM status_privacy WHERE user_id IN (?)", [owners]);
        const modes = {};
        prs.forEach(function (r) { modes[Number(r.user_id)] = r.mode; });
        const [lst] = await db.query(
          "SELECT user_id, kind FROM status_privacy_users WHERE other_id = ? AND user_id IN (?)",
          [me, owners]
        );
        const listed = {};
        lst.forEach(function (r) { listed[Number(r.user_id) + ":" + r.kind] = true; });

        const allowed = {};
        owners.forEach(function (o) {
          const mode = modes[o] || "contacts";
          if (mode === "except") allowed[o] = !listed[o + ":except"];
          else if (mode === "only") allowed[o] = !!listed[o + ":only"];
          else allowed[o] = true;
        });

        const audMe = {};
        const audIds = posts.filter(function (p) { return p.aud_mode === "except" || p.aud_mode === "only"; }).map(function (p) { return Number(p.id); });
        if (audIds.length) {
          const [au] = await db.query("SELECT status_id FROM status_audience WHERE user_id = ? AND status_id IN (?)", [me, audIds]);
          au.forEach(function (r) { audMe[Number(r.status_id)] = true; });
        }
        const visible = posts.filter(function (p) {
          const am = String(p.aud_mode || "");
          if (!am) return allowed[Number(p.user_id)];
          if (am === "contacts") return true;
          if (am === "except") return !audMe[Number(p.id)];
          return !!audMe[Number(p.id)];
        });
        if (visible.length) {
          const [vw] = await db.query(
            "SELECT status_id FROM status_views WHERE viewer_id = ? AND status_id IN (?)",
            [me, visible.map(function (p) { return Number(p.id); })]
          );
          const viewed = {};
          vw.forEach(function (r) { viewed[Number(r.status_id)] = true; });
          const [lk] = await db.query(
            "SELECT status_id FROM status_likes WHERE user_id = ? AND status_id IN (?)",
            [me, visible.map(function (p) { return Number(p.id); })]
          );
          const likedMap = {};
          lk.forEach(function (r) { likedMap[Number(r.status_id)] = true; });

          const vOwners = [];
          visible.forEach(function (p) { if (vOwners.indexOf(Number(p.user_id)) < 0) vOwners.push(Number(p.user_id)); });
          const [us] = await db.query("SELECT id, username, avatar_url, priv_photo FROM users WHERE id IN (?)", [vOwners]);
          const info = {};
          us.forEach(function (u) { info[Number(u.id)] = u; });

          const by = {};
          for (let vi = 0; vi < visible.length; vi++) {
            const p = visible[vi];
            const o = Number(p.user_id);
            if (!by[o]) {
              const u = info[o] || {};
              by[o] = {
                user_id: o,
                username: u.username || "User",
                avatar_url: u.id ? photoOf(u, me) : null,
                items: [],
                latest_ms: 0,
                muted: !!mutedSet[o]
              };
              contacts.push(by[o]);
            }
            const it = item(p, 0);
            it.viewed = !!viewed[it.id];
            it.liked = !!likedMap[it.id];
            if (it.kind === "poll") it.poll = await buildPoll(it.id, me, o);
            by[o].items.push(it);
            by[o].latest_ms = Math.max(by[o].latest_ms, it.created_ms);
          }
          contacts.sort(function (a, b) { return b.latest_ms - a.latest_ms; });
        }
      }
    }

    res.json({ me: meInfo, mine: mine, contacts: contacts });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

/* ---------- my contacts (for the privacy page) ---------- */
router.get("/contacts", async function (req, res) {
  try {
    const me = Number(req.user.id);
    const ids = await contactIds(me);
    if (!ids.length) return res.json({ contacts: [] });
    const [us] = await db.query(
      "SELECT id, username, avatar_url, priv_photo FROM users WHERE id IN (?) ORDER BY username ASC",
      [ids]
    );
    res.json({
      contacts: us.map(function (u) {
        return { id: Number(u.id), username: u.username, avatar_url: photoOf(u, me) };
      })
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

/* ---------- privacy ---------- */
router.get("/privacy", async function (req, res) {
  try {
    const me = Number(req.user.id);
    const [p] = await db.query("SELECT mode, allow_dl FROM status_privacy WHERE user_id = ?", [me]);
    const [l] = await db.query("SELECT other_id, kind FROM status_privacy_users WHERE user_id = ?", [me]);
    const out = { mode: p.length ? p[0].mode : "contacts", allow_dl: p.length ? Number(p[0].allow_dl) === 1 : false, except: [], only: [] };
    l.forEach(function (r) {
      if (r.kind === "except") out.except.push(Number(r.other_id));
      else if (r.kind === "only") out.only.push(Number(r.other_id));
    });
    res.json(out);
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

// body: { mode: "contacts" | "except" | "only", except: [ids], only: [ids] }
router.post("/privacy", async function (req, res) {
  try {
    const me = Number(req.user.id);
    const b = req.body || {};
    const mode = ["contacts", "except", "only"].indexOf(b.mode) >= 0 ? b.mode : "contacts";
    const mine = await contactIds(me);
    const ex = cleanIds(b.except).filter(function (x) { return mine.indexOf(x) >= 0; });
    const on = cleanIds(b.only).filter(function (x) { return mine.indexOf(x) >= 0; });
    if (mode === "only" && on.length === 0) return res.status(400).json({ error: "Pick at least one person" });

    await db.query(
      "INSERT INTO status_privacy (user_id, mode, allow_dl) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE mode = VALUES(mode), allow_dl = VALUES(allow_dl)",
      [me, mode, b.allowDl ? 1 : 0]
    );
    await db.query("DELETE FROM status_privacy_users WHERE user_id = ?", [me]);
    const rows = [];
    ex.forEach(function (id) { rows.push([me, id, "except"]); });
    on.forEach(function (id) { rows.push([me, id, "only"]); });
    if (rows.length) {
      await db.query("INSERT IGNORE INTO status_privacy_users (user_id, other_id, kind) VALUES ?", [rows]);
    }
    tellOwnerCircle(me);
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

/* ---------- post a status ---------- */
// body: { kind: "text" | "image" | "video" | "poll", text, mediaUrl, bg, poll }
router.post("/", async function (req, res) {
  try {
    const me = Number(req.user.id);
    const p = await readStatusBody(req.body || {}, me);
    if (p.error) return res.status(400).json({ error: p.error });

    const now = Date.now();
    const [cnt] = await db.query("SELECT COUNT(*) AS n FROM status_posts WHERE user_id = ? AND expires_ms > ?", [me, now]);
    if (Number(cnt[0].n) >= MAX_ACTIVE) {
      return res.status(400).json({ error: "You can have only " + MAX_ACTIVE + " status updates at a time" });
    }

    const [ins] = await db.query(
      "INSERT INTO status_posts (user_id, kind, text, media_url, bg, allow_dl, allow_reply, aud_mode, v_start, v_end, v_mute, created_ms, expires_ms) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      [me, p.kind, p.text, p.mediaUrl, p.bg, p.allowDl, p.allowReply, p.audMode, p.vStart, p.vEnd, p.vMute, now, now + DAY_MS]
    );
    await saveAudience(ins.insertId, p.audIds);
    if (p.allowShare) await db.query("UPDATE status_posts SET allow_share = 1 WHERE id = ?", [ins.insertId]);
    if (!p.allowLike) await db.query("UPDATE status_posts SET allow_like = 0 WHERE id = ?", [ins.insertId]);
    if (p.audioUrl) await db.query("UPDATE status_posts SET audio_url = ?, audio_secs = ? WHERE id = ?", [p.audioUrl, p.audioSecs, ins.insertId]);
    if (p.kind === "poll") await savePoll(ins.insertId, p.poll);
    tellOwnerCircle(me);
    notifyMentions(me, p.text, ins.insertId, p.audMode);
    res.json({ ok: true, id: ins.insertId });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

/* ---------- I viewed a status ---------- */
router.post("/:id/view", async function (req, res) {
  try {
    const me = Number(req.user.id);
    const id = toId(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid request" });
    const [s] = await db.query("SELECT id, user_id, expires_ms, aud_mode FROM status_posts WHERE id = ?", [id]);
    if (!s.length || Number(s[0].expires_ms) <= Date.now()) return res.status(404).json({ error: "Status not found" });
    const owner = Number(s[0].user_id);
    if (owner === me) return res.json({ ok: true });
    if (!(await canSeePost(s[0], me))) return res.status(403).json({ error: "Not allowed" });

    // like chats: if my read receipts are off, my view is not saved
    let receipts = true;
    try {
      const [rr] = await db.query("SELECT priv_receipts FROM users WHERE id = ?", [me]);
      receipts = !rr.length || Number(rr[0].priv_receipts) !== 0;
    } catch (e2) {
      receipts = true;
    }
    if (!receipts) return res.json({ ok: true, skipped: true });

    const [ins] = await db.query(
      "INSERT IGNORE INTO status_views (status_id, viewer_id, viewed_ms) VALUES (?, ?, ?)",
      [id, me, Date.now()]
    );
    if (ins.affectedRows) tell([owner], "status_viewed", { status_id: id, viewer_id: me });
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

/* ---------- who viewed my status (owner only) ---------- */
router.get("/:id/views", async function (req, res) {
  try {
    const me = Number(req.user.id);
    const id = toId(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid request" });
    const [s] = await db.query("SELECT user_id FROM status_posts WHERE id = ?", [id]);
    if (!s.length) return res.status(404).json({ error: "Status not found" });
    if (Number(s[0].user_id) !== me) return res.status(403).json({ error: "Not allowed" });

    const [rows] = await db.query(
      "SELECT u.id, u.username, u.avatar_url, u.priv_photo, v.viewed_ms, (SELECT MAX(l.liked_ms) FROM status_likes l WHERE l.status_id = v.status_id AND l.user_id = v.viewer_id) AS liked_ms " +
            ", (SELECT d.down_ms FROM status_downloads d WHERE d.status_id = v.status_id AND d.user_id = v.viewer_id) AS down_ms " +
      ", (SELECT h.shared_ms FROM status_shares h WHERE h.status_id = v.status_id AND h.user_id = v.viewer_id) AS shared_ms " +
      "FROM status_views v JOIN users u ON u.id = v.viewer_id " +
      "WHERE v.status_id = ? ORDER BY v.viewed_ms DESC",
      [id]
    );
        const [rep] = await db.query(
      "SELECT m.sender_id, m.text, UNIX_TIMESTAMP(m.created_at) * 1000 AS ms FROM messages m JOIN chats c ON c.id = m.chat_id " +
      "WHERE (c.user1_id = ? OR c.user2_id = ?) AND m.sender_id <> ? AND m.deleted = 0 AND m.forwarded = 0 AND m.text LIKE ? ORDER BY m.id",
      [me, me, me, "%[[status:%#" + id + "|%"]
    );
    res.json({
      views: rows.map(function (r) {
        return {
          user_id: Number(r.id),
          username: r.username,
          avatar_url: photoOf(r, me),
          viewed_ms: Number(r.viewed_ms),
          liked: Number(r.liked_ms) > 0,
                   liked_ms: Number(r.liked_ms) || 0,
          down_ms: Number(r.down_ms) || 0,
          shared_ms: Number(r.shared_ms) || 0,
          replies: rep.filter(function (m) { return Number(m.sender_id) === Number(r.id); })
            .map(function (m) { return { text: String(m.text).split("\n[[status:")[0], ms: Number(m.ms) }; })
        };
      })
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

/* ---------- like or unlike a status ---------- */
router.post("/:id/like", async function (req, res) {
  try {
    const me = Number(req.user.id);
    const id = toId(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid request" });
    const [s] = await db.query("SELECT id, user_id, expires_ms, aud_mode, allow_like FROM status_posts WHERE id = ?", [id]);
    if (!s.length || Number(s[0].expires_ms) <= Date.now()) return res.status(404).json({ error: "Status not found" });
    const owner = Number(s[0].user_id);
    if (owner === me) return res.status(400).json({ error: "You cannot like your own status" });
    if (Number(s[0].allow_like) === 0) return res.status(403).json({ error: "Likes are turned off" });
    if (!(await canSeePost(s[0], me))) return res.status(403).json({ error: "Not allowed" });
    const want = !!(req.body && req.body.liked);
    if (want) {
      const [ins] = await db.query(
        "INSERT IGNORE INTO status_likes (status_id, user_id, liked_ms) VALUES (?, ?, ?)",
        [id, me, Date.now()]
      );
      if (ins.affectedRows) {
        const [vi] = await db.query("INSERT IGNORE INTO status_views (status_id, viewer_id, viewed_ms) VALUES (?, ?, ?)", [id, me, Date.now()]);
        if (vi.affectedRows) tell([owner], "status_viewed", { status_id: id, viewer_id: me });
      }
    } else {
      await db.query("DELETE FROM status_likes WHERE status_id = ? AND user_id = ?", [id, me]);
    }
    res.json({ ok: true, liked: want });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});
/* ---------- note who downloaded a status ---------- */
router.post("/:id/download", async function (req, res) {
  try {
    const me = Number(req.user.id);
    const id = toId(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid request" });
    const [s] = await db.query("SELECT id, user_id, expires_ms, aud_mode, allow_dl FROM status_posts WHERE id = ?", [id]);
    if (!s.length || Number(s[0].expires_ms) <= Date.now()) return res.status(404).json({ error: "Status not found" });
    if (Number(s[0].user_id) === me || Number(s[0].allow_dl) !== 1 || !(await canSeePost(s[0], me))) return res.json({ ok: true });
    await db.query("INSERT IGNORE INTO status_downloads (status_id, user_id, down_ms) VALUES (?, ?, ?)", [id, me, Date.now()]);
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});
/* ---------- reply to a status (goes to our chat) ---------- */
router.post("/:id/reply", async function (req, res) {
  try {
    const me = Number(req.user.id);
    const id = toId(req.params.id);
    const text = String((req.body && req.body.text) || "").trim().slice(0, 1000);
    if (!id || !text) return res.status(400).json({ error: "Type a reply" });
    const [s] = await db.query("SELECT id, user_id, kind, text, media_url, bg, expires_ms, aud_mode, allow_reply FROM status_posts WHERE id = ?", [id]);
    if (!s.length || Number(s[0].expires_ms) <= Date.now()) return res.status(404).json({ error: "Status not found" });
    const owner = Number(s[0].user_id);
    if (owner === me) return res.status(400).json({ error: "Invalid request" });
    if (Number(s[0].allow_reply) === 0) return res.status(403).json({ error: "Replies are turned off" });
    if (!(await canSeePost(s[0], me))) return res.status(403).json({ error: "Not allowed" });
    const [c] = await db.query(
      "SELECT id FROM chats WHERE (user1_id = ? AND user2_id = ?) OR (user1_id = ? AND user2_id = ?) LIMIT 1",
      [owner, me, me, owner]
    );
    if (!c.length) return res.status(403).json({ error: "Not allowed" });
    const send = req.app.get("sendReply");
    if (!send) return res.status(500).json({ error: "Server error" });
    const kind = String(s[0].kind);
    const pv = String(s[0].text || "").replace(/[\[\]|\r\n]+/g, " ").trim().slice(0, 60);
    const thumb = (kind === "text" || kind === "poll") ? String(s[0].bg || "#2f7de1") : String(s[0].media_url || "");
    const full = text + "\n[[status:" + kind + "#" + id + "|" + thumb + "|" + pv + "]]";
    const r = await send(me, Number(c[0].id), full, "\u21A9\uFE0F Status reply: " + text);
    if (r.error) return res.status(r.status || 400).json({ error: r.error });
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

/* ---------- is this status still available? ---------- */
router.get("/:id/check", async function (req, res) {
  try {
    const me = Number(req.user.id);
    const id = toId(req.params.id);
    if (!id) return res.json({ ok: false });
    const [s] = await db.query("SELECT id, user_id, expires_ms, aud_mode FROM status_posts WHERE id = ?", [id]);
    if (!s.length || Number(s[0].expires_ms) <= Date.now()) return res.json({ ok: false });
    const owner = Number(s[0].user_id);
    if (owner !== me && !(await canSeePost(s[0], me))) return res.json({ ok: false });
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

/* ---------- poll: current state ---------- */
router.get("/:id/poll", async function (req, res) {
  try {
    const me = Number(req.user.id);
    const id = toId(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid request" });
    const [s] = await db.query("SELECT id, user_id, kind, expires_ms, aud_mode FROM status_posts WHERE id = ?", [id]);
    if (!s.length || Number(s[0].expires_ms) <= Date.now() || s[0].kind !== "poll") return res.status(404).json({ error: "Poll not found" });
    const owner = Number(s[0].user_id);
    if (!(await canSeePost(s[0], me))) return res.status(403).json({ error: "Not allowed" });
    res.json({ poll: await buildPoll(id, me, owner) });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

/* ---------- poll: vote (body: { optionIds: [ids] }, empty list removes my vote) ---------- */
router.post("/:id/vote", async function (req, res) {
  try {
    const me = Number(req.user.id);
    const id = toId(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid request" });
    const [s] = await db.query("SELECT id, user_id, kind, expires_ms, aud_mode FROM status_posts WHERE id = ?", [id]);
    if (!s.length || Number(s[0].expires_ms) <= Date.now() || s[0].kind !== "poll") return res.status(404).json({ error: "Poll not found" });
    const owner = Number(s[0].user_id);
    if (!(await canSeePost(s[0], me))) return res.status(403).json({ error: "Not allowed" });
    const [pr] = await db.query("SELECT multi, closes_ms FROM status_polls WHERE status_id = ?", [id]);
    if (!pr.length) return res.status(404).json({ error: "Poll not found" });
    if (pollIsClosed(pr[0])) return res.status(400).json({ error: "This poll is closed" });
    let want = cleanIds(req.body && req.body.optionIds);
    if (Number(pr[0].multi) !== 1) want = want.slice(0, 1);
    if (want.length) {
      const [ok] = await db.query("SELECT id FROM status_poll_options WHERE status_id = ? AND id IN (?)", [id, want]);
      const valid = ok.map(function (r) { return Number(r.id); });
      want = want.filter(function (x) { return valid.indexOf(x) >= 0; });
    }
    await db.query("DELETE FROM status_poll_votes WHERE status_id = ? AND user_id = ?", [id, me]);
    if (want.length) {
      const now = Date.now();
      const rows = want.map(function (o) { return [id, o, me, now]; });
      await db.query("INSERT IGNORE INTO status_poll_votes (status_id, option_id, user_id, voted_ms) VALUES ?", [rows]);
    }
    tellPoll(owner, id);
    res.json({ ok: true, poll: await buildPoll(id, me, owner) });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

/* ---------- poll: who voted for what (owner only) ---------- */
router.get("/:id/poll-votes", async function (req, res) {
  try {
    const me = Number(req.user.id);
    const id = toId(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid request" });
    const [s] = await db.query("SELECT user_id, kind FROM status_posts WHERE id = ?", [id]);
    if (!s.length || s[0].kind !== "poll") return res.status(404).json({ error: "Poll not found" });
    if (Number(s[0].user_id) !== me) return res.status(403).json({ error: "Not allowed" });
    const [os] = await db.query("SELECT id, text FROM status_poll_options WHERE status_id = ? ORDER BY pos ASC, id ASC", [id]);
    const [vs] = await db.query(
      "SELECT v.option_id, u.id, u.username, u.avatar_url, u.priv_photo FROM status_poll_votes v JOIN users u ON u.id = v.user_id WHERE v.status_id = ? ORDER BY v.voted_ms ASC",
      [id]
    );
    const by = {};
    vs.forEach(function (r) {
      const o = Number(r.option_id);
      (by[o] = by[o] || []).push({ user_id: Number(r.id), username: r.username, avatar_url: photoOf(r, me) });
    });
    res.json({
      options: os.map(function (o) {
        return { id: Number(o.id), text: o.text, voters: by[Number(o.id)] || [] };
      })
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

/* ---------- poll: close now (owner only) ---------- */
router.post("/:id/poll-close", async function (req, res) {
  try {
    const me = Number(req.user.id);
    const id = toId(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid request" });
    const [s] = await db.query("SELECT user_id, kind, expires_ms FROM status_posts WHERE id = ?", [id]);
    if (!s.length || Number(s[0].expires_ms) <= Date.now() || s[0].kind !== "poll") return res.status(404).json({ error: "Poll not found" });
    if (Number(s[0].user_id) !== me) return res.status(403).json({ error: "Not allowed" });
    await db.query("UPDATE status_polls SET closes_ms = ? WHERE status_id = ?", [Date.now(), id]);
    tellPoll(me, id);
    res.json({ ok: true, poll: await buildPoll(id, me, me) });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

/* ---------- poll: viewer adds an option (only if the owner allowed it) ---------- */
router.post("/:id/poll-option", async function (req, res) {
  try {
    const me = Number(req.user.id);
    const id = toId(req.params.id);
    const t = String((req.body && req.body.text) || "").trim().slice(0, 100);
    if (!id || !t) return res.status(400).json({ error: "Type an option" });
    const [s] = await db.query("SELECT id, user_id, kind, expires_ms, aud_mode FROM status_posts WHERE id = ?", [id]);
    if (!s.length || Number(s[0].expires_ms) <= Date.now() || s[0].kind !== "poll") return res.status(404).json({ error: "Poll not found" });
    const owner = Number(s[0].user_id);
    if (!(await canSeePost(s[0], me))) return res.status(403).json({ error: "Not allowed" });
    const [pr] = await db.query("SELECT allow_add, closes_ms FROM status_polls WHERE status_id = ?", [id]);
    if (!pr.length) return res.status(404).json({ error: "Poll not found" });
    if (owner !== me && Number(pr[0].allow_add) !== 1) return res.status(403).json({ error: "Adding options is turned off" });
    if (pollIsClosed(pr[0])) return res.status(400).json({ error: "This poll is closed" });
    const [os] = await db.query("SELECT text FROM status_poll_options WHERE status_id = ?", [id]);
    if (os.length >= 6) return res.status(400).json({ error: "Up to 6 options" });
    const low = t.toLowerCase();
    if (os.some(function (o) { return String(o.text).toLowerCase() === low; })) return res.status(400).json({ error: "That option already exists" });
    await db.query("INSERT INTO status_poll_options (status_id, text, pos) VALUES (?, ?, ?)", [id, t, os.length]);
    tellPoll(owner, id);
    res.json({ ok: true, poll: await buildPoll(id, me, owner) });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

/* ---------- edit my status ---------- */
router.patch("/:id", async function (req, res) {
  try {
    const me = Number(req.user.id);
    const id = toId(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid request" });
    const b = req.body || {};
    const [s] = await db.query("SELECT id, user_id, kind, text, media_url, audio_url, created_ms, expires_ms FROM status_posts WHERE id = ?", [id]);
    if (!s.length || Number(s[0].expires_ms) <= Date.now()) return res.status(404).json({ error: "Status not found" });
    if (Number(s[0].user_id) !== me) return res.status(403).json({ error: "Not allowed" });
    const isPoll = s[0].kind === "poll";
    let text = String(b.text || "").trim().slice(0, isPoll ? 200 : 700);
    if (s[0].kind === "text" && !text && !s[0].audio_url) return res.status(400).json({ error: "Type something first" });
    let newPoll = null;
    if (isPoll) {
      if (!text) return res.status(400).json({ error: "Type a question" });
      const [vc] = await db.query("SELECT COUNT(DISTINCT user_id) AS n FROM status_poll_votes WHERE status_id = ?", [id]);
      const locked = Number(vc[0].n) > 0;
      if (locked && Date.now() - Number(s[0].created_ms) > 900000) text = String(s[0].text || "");
            if (!locked && b.poll) {
        const pc = readPollCfg(b.poll);
        if (pc.error) return res.status(400).json({ error: pc.error });
        newPoll = pc.cfg;
      } else if (locked && b.poll) {
        const c = b.poll;
        await db.query(
          "UPDATE status_polls SET color = ?, show_bars = ?, show_crown = ?, show_before = ?, allow_add = ? WHERE status_id = ?",
          [POLL_COLORS.indexOf(c.color) >= 0 ? c.color : "blue", c.showBars === false ? 0 : 1, c.showCrown === false ? 0 : 1, c.showBefore === false ? 0 : 1, c.allowAdd ? 1 : 0, id]
        );
      }
    }
    const bg = s[0].kind === "text" && /^#[0-9a-fA-F]{6}$/.test(String(b.bg || "")) ? String(b.bg) : null;
    const mine = await contactIds(me);
    const aud = pickAudience(b, mine);
    if (aud.mode === "only" && !aud.ids.length) return res.status(400).json({ error: "Pick at least one person" });
    await db.query(
      "UPDATE status_posts SET text = ?, bg = COALESCE(?, bg), allow_dl = ?, allow_reply = ?, aud_mode = ? WHERE id = ?",
      [text, bg, b.allowDl ? 1 : 0, b.allowReply === false ? 0 : 1, aud.mode, id]
    );
    await db.query("DELETE FROM status_audience WHERE status_id = ?", [id]);
    await saveAudience(id, aud.ids);
    await db.query("UPDATE status_posts SET allow_share = ? WHERE id = ?", [b.allowShare ? 1 : 0, id]);
    if (b.allowLike !== undefined) await db.query("UPDATE status_posts SET allow_like = ? WHERE id = ?", [b.allowLike === false ? 0 : 1, id]);
    if (newPoll) {
      await dropPoll([id]);
      await savePoll(id, newPoll);
    }
    const mu = String(b.mediaUrl || "").trim();
    if (mu) {
      if (s[0].kind !== "image" || mu.indexOf(CL) !== 0 || mu.length > 500 || mu.indexOf("/image/upload/") < 0) return res.status(400).json({ error: "Invalid file" });
      await db.query("UPDATE status_posts SET media_url = ? WHERE id = ?", [mu, id]);
      if (s[0].media_url && s[0].media_url !== mu && dropFiles) dropFiles([s[0].media_url]).catch(function (e) { console.error(e); });
    }
    tellOwnerCircle(me);
    const out = { ok: true };
    if (isPoll) {
      out.poll = await buildPoll(id, me, me);
      tellPoll(me, id);
    }
    res.json(out);
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

/* ---------- mute or unmute a contact's status (only for me) ---------- */
router.post("/mute", async function (req, res) {
  try {
    const me = Number(req.user.id);
    const uid = toId(req.body && req.body.userId);
    const want = !!(req.body && req.body.muted);
    if (!uid || uid === me) return res.status(400).json({ error: "Invalid request" });
    const mine = await contactIds(me);
    if (mine.indexOf(uid) < 0) return res.status(403).json({ error: "Not allowed" });
    if (want) await db.query("INSERT IGNORE INTO status_mutes (user_id, muted_id) VALUES (?, ?)", [me, uid]);
    else await db.query("DELETE FROM status_mutes WHERE user_id = ? AND muted_id = ?", [me, uid]);
    tell([me], "status_update", { user_id: uid });
    res.json({ ok: true, muted: want });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

/* ---------- share a status to my chats (sends the photo, video or text itself) ---------- */
function shareVideoUrl(s) {
  const url = String(s.media_url || "");
  const o = [];
  const a = s.v_start === null || s.v_start === undefined ? null : Number(s.v_start);
  const b = s.v_end === null || s.v_end === undefined ? null : Number(s.v_end);
  if (a !== null && b !== null && b > a) { o.push("so_" + a); o.push("eo_" + b); }
  if (Number(s.v_mute) === 1) o.push("ac_none");
  const out = o.length ? url.replace("/upload/", "/upload/" + o.join(",") + "/") : url;
  return out.length <= 500 ? out : url;
}

router.post("/:id/share", async function (req, res) {
  try {
    const me = Number(req.user.id);
    const id = toId(req.params.id);
    const chatIds = cleanIds(req.body && req.body.chatIds).slice(0, 20);
    if (!id || !chatIds.length) return res.status(400).json({ error: "Pick at least one chat" });
    const [s] = await db.query(
      "SELECT id, user_id, kind, text, media_url, v_start, v_end, v_mute, expires_ms, aud_mode, allow_share FROM status_posts WHERE id = ?",
      [id]
    );
    if (!s.length || Number(s[0].expires_ms) <= Date.now()) return res.status(404).json({ error: "Status not found" });
    const st = s[0];
    if (Number(st.user_id) !== me) {
      if (!(await canSeePost(st, me))) return res.status(403).json({ error: "Not allowed" });
      if (Number(st.allow_share) !== 1) return res.status(403).json({ error: "Sharing is turned off for this status" });
    }
    const send = req.app.get("sendForward");
    if (!send) return res.status(500).json({ error: "Server error" });
    const text = String(st.text || "");
    let image = "";
    let media = null;
    if (st.kind === "image") image = String(st.media_url || "");
    else if (st.kind === "video") media = { url: shareVideoUrl(st), type: "video", name: "status.mp4" };
    else if (!text) return res.status(400).json({ error: "Nothing to share" });
    let done = 0;
    let lastErr = "";
    for (let i = 0; i < chatIds.length; i++) {
      const r = await send(me, chatIds[i], text, image, media);
      if (r && r.ok) done++;
      else lastErr = (r && r.error) || "Could not share";
    }
    if (!done) return res.status(400).json({ error: lastErr || "Could not share" });
    if (Number(st.user_id) !== me) {
      try {
        await db.query("INSERT IGNORE INTO status_shares (status_id, user_id, shared_ms) VALUES (?, ?, ?)", [id, me, Date.now()]);
      } catch (e7) { console.error(e7); }
    }
    res.json({ ok: true, sent: done, failed: chatIds.length - done });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});router.post("/:id/reshare", async function (req, res) {
  try {
    const me = Number(req.user.id);
    const id = toId(req.params.id);
    const now = Date.now();
    const [s] = await db.query("SELECT * FROM status_posts WHERE id = ?", [id]);
    if (!s.length || Number(s[0].expires_ms) <= now) return res.status(404).json({ error: "Status not found" });
    const st = s[0];
    if (Number(st.user_id) === me || st.kind === "poll" || Number(st.allow_share) !== 1 || !(await canSeePost(st, me))) {
      return res.status(403).json({ error: "Not allowed" });
    }
    const [cnt] = await db.query("SELECT COUNT(*) AS n FROM status_posts WHERE user_id = ? AND expires_ms > ?", [me, now]);
    if (Number(cnt[0].n) >= MAX_ACTIVE) return res.status(400).json({ error: "You have too many statuses" });
    await db.query(
      "INSERT INTO status_posts (user_id, kind, text, media_url, bg, v_start, v_end, v_mute, audio_url, audio_secs, reshared, created_ms, expires_ms) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)",
      [me, st.kind, st.text, st.media_url, st.bg, st.v_start, st.v_end, st.v_mute, st.audio_url, st.audio_secs, now, now + DAY_MS]
    );
    await db.query("INSERT IGNORE INTO status_shares (status_id, user_id, shared_ms) VALUES (?, ?, ?)", [id, me, now]);
    tellOwnerCircle(me);
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

/* ---------- delete my status ---------- */
router.delete("/:id", async function (req, res) {
  try {
    const me = Number(req.user.id);
    const id = toId(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid request" });
    const [s] = await db.query("SELECT user_id, media_url, audio_url FROM status_posts WHERE id = ?", [id]);
    if (!s.length) return res.json({ ok: true });
    if (Number(s[0].user_id) !== me) return res.status(403).json({ error: "Not allowed" });

    await db.query("DELETE FROM status_views WHERE status_id = ?", [id]);
    await db.query("DELETE FROM status_likes WHERE status_id = ?", [id]);
        await db.query("DELETE FROM status_downloads WHERE status_id = ?", [id]);
    await db.query("DELETE FROM status_audience WHERE status_id = ?", [id]);
    await db.query("DELETE FROM status_shares WHERE status_id = ?", [id]);
    await dropPoll([id]);
    await db.query("DELETE FROM status_posts WHERE id = ?", [id]);
    if (s[0].audio_url && dropFiles) dropFiles([s[0].audio_url]).catch(function (e) { console.error(e); });
    if (s[0].media_url && dropFiles) dropFiles([s[0].media_url]).catch(function (e) { console.error(e); });
    tellOwnerCircle(me);
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

/* ---------- every 5 minutes: remove statuses older than 24 hours ---------- */
let cleanBusy = false;
router.cleanup = async function () {
  if (cleanBusy) return;
  cleanBusy = true;
  try {
    const [rows] = await db.query(
      "SELECT id, user_id, media_url, audio_url FROM status_posts WHERE expires_ms <= ? ORDER BY id ASC LIMIT 200",
      [Date.now()]
    );
    if (rows.length) {
      const ids = rows.map(function (r) { return Number(r.id); });
      await db.query("DELETE FROM status_views WHERE status_id IN (?)", [ids]);
      await db.query("DELETE FROM status_likes WHERE status_id IN (?)", [ids]);
      await db.query("DELETE FROM status_downloads WHERE status_id IN (?)", [ids]);
      await db.query("DELETE FROM status_shares WHERE status_id IN (?)", [ids]);
      await db.query("DELETE FROM status_audience WHERE status_id IN (?)", [ids]);
      await dropPoll(ids);
      await db.query("DELETE FROM status_posts WHERE id IN (?)", [ids]);
      const urls = [];
      rows.forEach(function (r) { if (r.media_url && urls.indexOf(r.media_url) < 0) urls.push(r.media_url); });
      rows.forEach(function (r) { if (r.audio_url && urls.indexOf(r.audio_url) < 0) urls.push(r.audio_url); });
      if (urls.length && dropFiles) await dropFiles(urls);
      const owners = [];
      rows.forEach(function (r) { if (owners.indexOf(Number(r.user_id)) < 0) owners.push(Number(r.user_id)); });
      for (let i = 0; i < owners.length; i++) await tellOwnerCircle(owners[i]);
    }
  } catch (e) {
    console.error("Status cleanup failed", e);
  }
  cleanBusy = false;
};

/* ---------- scheduled status ---------- */
const MAX_SCHEDULED = 7;

router.get("/scheduled", async function (req, res) {
  try {
    const [rows] = await db.query(
      "SELECT id, kind, text, media_url, bg, send_ms FROM status_scheduled WHERE user_id = ? ORDER BY send_ms ASC",
      [Number(req.user.id)]
    );
    res.json({ max: MAX_SCHEDULED, items: rows.map(function (r) {
      return { id: Number(r.id), kind: r.kind, text: r.text || "", send_ms: Number(r.send_ms) };
    }) });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

router.post("/scheduled", async function (req, res) {
  try {
    const me = Number(req.user.id);
    const b = req.body || {};
    const p = await readStatusBody(b, me);
    if (p.error) return res.status(400).json({ error: p.error });
    const now = Date.now();
    const at = Math.floor(Number(b.sendAt));
    if (!(at > now - 10 * 60000 && at <= now + 7 * DAY_MS + 60000)) {
      return res.status(400).json({ error: "Pick a time within the next 7 days" });
    }
    const [cnt] = await db.query("SELECT COUNT(*) AS n FROM status_scheduled WHERE user_id = ?", [me]);
    if (Number(cnt[0].n) >= MAX_SCHEDULED) {
      return res.status(400).json({ error: "Only " + MAX_SCHEDULED + " statuses can wait at a time" });
    }
    await db.query(
      "INSERT INTO status_scheduled (user_id, kind, text, media_url, bg, allow_dl, allow_reply, allow_like, aud_mode, aud_ids, v_start, v_end, v_mute, send_ms, audio_url, audio_secs, allow_share, poll_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      [me, p.kind, p.text, p.mediaUrl, p.bg, p.allowDl, p.allowReply, p.allowLike, p.audMode, JSON.stringify(p.audIds), p.vStart, p.vEnd, p.vMute, at, p.audioUrl, p.audioSecs, p.allowShare, p.poll ? JSON.stringify(p.poll) : null]
    );
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

router.delete("/scheduled/:id", async function (req, res) {
  try {
    const me = Number(req.user.id);
    const id = toId(req.params.id);
    const [s] = await db.query("SELECT media_url, audio_url FROM status_scheduled WHERE id = ? AND user_id = ?", [id, me]);
    if (!s.length) return res.json({ ok: true });
    const [del] = await db.query("DELETE FROM status_scheduled WHERE id = ? AND user_id = ? AND claimed_ms < ?", [id, me, Date.now() - 60000]);
    if (!del.affectedRows) return res.status(409).json({ error: "It is posting now" });
    if (s[0].audio_url && dropFiles) dropFiles([s[0].audio_url]).catch(function (e) { console.error(e); });
    if (s[0].media_url && dropFiles) dropFiles([s[0].media_url]).catch(function (e) { console.error(e); });
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

// server.js calls this every 15 seconds: post the statuses whose time has come
let schedBusy = false;
router.runScheduled = async function () {
  if (schedBusy) return;
  schedBusy = true;
  try {
    const [rows] = await db.query(
      "SELECT id, user_id, kind, text, media_url, bg, allow_dl, allow_reply, allow_like, aud_mode, aud_ids, v_start, v_end, v_mute, audio_url, audio_secs, allow_share, poll_json FROM status_scheduled WHERE send_ms <= ? AND claimed_ms < ? ORDER BY send_ms ASC LIMIT 50",
      [Date.now(), Date.now() - 60000]
    );
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      const now = Date.now();
      const [cnt] = await db.query("SELECT COUNT(*) AS n FROM status_posts WHERE user_id = ? AND expires_ms > ?", [r.user_id, now]);
      if (Number(cnt[0].n) >= MAX_ACTIVE) continue;
      // lock the row first, so it cannot post two times
      const [lock] = await db.query("UPDATE status_scheduled SET claimed_ms = ? WHERE id = ? AND claimed_ms < ?", [now, r.id, now - 60000]);
      if (!lock.affectedRows) continue;
      const [ins] = await db.query(
        "INSERT INTO status_posts (user_id, kind, text, media_url, bg, allow_dl, allow_reply, aud_mode, v_start, v_end, v_mute, created_ms, expires_ms) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        [r.user_id, r.kind, r.text, r.media_url, r.bg, r.allow_dl ? 1 : 0, r.allow_reply ? 1 : 0, r.aud_mode || "", r.v_start, r.v_end, r.v_mute ? 1 : 0, now, now + DAY_MS]
      );
      let aids = [];
      try { aids = JSON.parse(r.aud_ids || "[]"); } catch (e5) { aids = []; }
      await saveAudience(ins.insertId, cleanIds(aids));
      if (Number(r.allow_share) === 1) await db.query("UPDATE status_posts SET allow_share = 1 WHERE id = ?", [ins.insertId]);
      if (r.allow_like !== null && r.allow_like !== undefined && Number(r.allow_like) === 0) await db.query("UPDATE status_posts SET allow_like = 0 WHERE id = ?", [ins.insertId]);
      if (r.audio_url) await db.query("UPDATE status_posts SET audio_url = ?, audio_secs = ? WHERE id = ?", [r.audio_url, r.audio_secs, ins.insertId]);
      if (r.kind === "poll" && r.poll_json) {
        try { await savePoll(ins.insertId, JSON.parse(r.poll_json)); } catch (e6) { console.error("Scheduled poll failed", e6); }
      }
      await db.query("DELETE FROM status_scheduled WHERE id = ?", [r.id]);
      notifyMentions(Number(r.user_id), r.text, ins.insertId, r.aud_mode || "");
      await tellOwnerCircle(Number(r.user_id));
    }
  } catch (e) {
    console.error("Scheduled status failed", e);
  }
  schedBusy = false;
};

module.exports = router;
