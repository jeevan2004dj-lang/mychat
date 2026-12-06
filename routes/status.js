const express = require("express");
const jwt = require("jsonwebtoken");
const db = require("../db");

const router = express.Router();
const DAY_MS = 24 * 3600000;
const MAX_ACTIVE = 30;
const CL = "https://res.cloudinary.com/t2npjdqf/";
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
      await db.query("CREATE TABLE IF NOT EXISTS status_scheduled (id INT AUTO_INCREMENT PRIMARY KEY, user_id INT NOT NULL, kind VARCHAR(8) NOT NULL, text TEXT NULL, media_url VARCHAR(500) NULL, bg VARCHAR(10) NULL, send_ms BIGINT NOT NULL, claimed_ms BIGINT NOT NULL DEFAULT 0, INDEX (user_id), INDEX (send_ms))");
    const dlTables = ["status_privacy", "status_posts", "status_scheduled"];
    for (const t of dlTables) {
      try { await db.query("ALTER TABLE " + t + " ADD COLUMN allow_dl TINYINT NOT NULL DEFAULT 0"); } catch (e2) { /* column already exists */ }
    }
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
    allow_dl: Number(r.allow_dl) === 1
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
      "SELECT id, kind, text, media_url, bg, allow_dl, created_ms, expires_ms FROM status_posts WHERE user_id = ? AND expires_ms > ? ORDER BY id ASC",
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
    const mine = mineRows.map(function (r) {
      const it0 = item(r, counts[Number(r.id)] || 0);
      it0.likes = lcounts[Number(r.id)] || 0;
      return it0;
    });

    let ids = await contactIds(me);
    const bl = await blockedSet(me);
    ids = ids.filter(function (id) { return !bl[id]; });

    const contacts = [];
    if (ids.length) {
      const [posts] = await db.query(
        "SELECT id, user_id, kind, text, media_url, bg, allow_dl, created_ms, expires_ms FROM status_posts WHERE user_id IN (?) AND expires_ms > ? ORDER BY id ASC",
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

        const visible = posts.filter(function (p) { return allowed[Number(p.user_id)]; });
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
          visible.forEach(function (p) {
            const o = Number(p.user_id);
            if (!by[o]) {
              const u = info[o] || {};
              by[o] = {
                user_id: o,
                username: u.username || "User",
                avatar_url: u.id ? photoOf(u, me) : null,
                items: [],
                latest_ms: 0
              };
              contacts.push(by[o]);
            }
            const it = item(p, 0);
                   it.viewed = !!viewed[it.id];
            it.liked = !!likedMap[it.id];
            by[o].items.push(it);
            by[o].latest_ms = Math.max(by[o].latest_ms, it.created_ms);
          });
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
// body: { kind: "text" | "image" | "video", text, mediaUrl, bg }
router.post("/", async function (req, res) {
  try {
    const me = Number(req.user.id);
    const b = req.body || {};
    const kind = ["text", "image", "video"].indexOf(b.kind) >= 0 ? b.kind : "";
    if (!kind) return res.status(400).json({ error: "Invalid status" });
    const text = String(b.text || "").trim().slice(0, 700);
    let mediaUrl = null;
    let bg = null;

    if (kind === "text") {
      if (!text) return res.status(400).json({ error: "Type something first" });
      bg = /^#[0-9a-fA-F]{6}$/.test(String(b.bg || "")) ? String(b.bg) : "#2f7de1";
    } else {
      mediaUrl = String(b.mediaUrl || "").trim();
      const part = kind === "image" ? "/image/upload/" : "/video/upload/";
      if (mediaUrl.indexOf(CL) !== 0 || mediaUrl.length > 500 || mediaUrl.indexOf(part) < 0) {
        return res.status(400).json({ error: "Invalid file" });
      }
    }

    const now = Date.now();
    const [cnt] = await db.query("SELECT COUNT(*) AS n FROM status_posts WHERE user_id = ? AND expires_ms > ?", [me, now]);
    if (Number(cnt[0].n) >= MAX_ACTIVE) {
      return res.status(400).json({ error: "You can have only " + MAX_ACTIVE + " status updates at a time" });
    }

    const [ins] = await db.query(
         "INSERT INTO status_posts (user_id, kind, text, media_url, bg, allow_dl, created_ms, expires_ms) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      [me, kind, text, mediaUrl, bg, b.allowDl ? 1 : 0, now, now + DAY_MS]
    );
    tellOwnerCircle(me);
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
    const [s] = await db.query("SELECT id, user_id, expires_ms FROM status_posts WHERE id = ?", [id]);
    if (!s.length || Number(s[0].expires_ms) <= Date.now()) return res.status(404).json({ error: "Status not found" });
    const owner = Number(s[0].user_id);
    if (owner === me) return res.json({ ok: true });
    if (!(await canSee(owner, me))) return res.status(403).json({ error: "Not allowed" });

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
      "FROM status_views v JOIN users u ON u.id = v.viewer_id " +
      "WHERE v.status_id = ? ORDER BY v.viewed_ms DESC",
      [id]
    );
    res.json({
      views: rows.map(function (r) {
        return {
          user_id: Number(r.id),
          username: r.username,
          avatar_url: photoOf(r, me),
           viewed_ms: Number(r.viewed_ms),
                  liked: Number(r.liked_ms) > 0,
          liked_ms: Number(r.liked_ms) || 0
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
    const [s] = await db.query("SELECT id, user_id, expires_ms FROM status_posts WHERE id = ?", [id]);
    if (!s.length || Number(s[0].expires_ms) <= Date.now()) return res.status(404).json({ error: "Status not found" });
    const owner = Number(s[0].user_id);
    if (owner === me) return res.status(400).json({ error: "You cannot like your own status" });
    if (!(await canSee(owner, me))) return res.status(403).json({ error: "Not allowed" });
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

/* ---------- reply to a status (goes to our chat) ---------- */
router.post("/:id/reply", async function (req, res) {
  try {
    const me = Number(req.user.id);
    const id = toId(req.params.id);
    const text = String((req.body && req.body.text) || "").trim().slice(0, 1000);
    if (!id || !text) return res.status(400).json({ error: "Type a reply" });
    const [s] = await db.query("SELECT id, user_id, kind, text, media_url, bg, expires_ms FROM status_posts WHERE id = ?", [id]);
    if (!s.length || Number(s[0].expires_ms) <= Date.now()) return res.status(404).json({ error: "Status not found" });
    const owner = Number(s[0].user_id);
    if (owner === me) return res.status(400).json({ error: "Invalid request" });
    if (!(await canSee(owner, me))) return res.status(403).json({ error: "Not allowed" });
    const [c] = await db.query(
      "SELECT id FROM chats WHERE (user1_id = ? AND user2_id = ?) OR (user1_id = ? AND user2_id = ?) LIMIT 1",
      [owner, me, me, owner]
    );
    if (!c.length) return res.status(403).json({ error: "Not allowed" });
    const send = req.app.get("sendReply");
    if (!send) return res.status(500).json({ error: "Server error" });
          const kind = String(s[0].kind);
    const pv = String(s[0].text || "").replace(/[\[\]|\r\n]+/g, " ").trim().slice(0, 60);
    const thumb = kind === "text" ? String(s[0].bg || "#2f7de1") : String(s[0].media_url || "");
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
    const [s] = await db.query("SELECT user_id, expires_ms FROM status_posts WHERE id = ?", [id]);
    if (!s.length || Number(s[0].expires_ms) <= Date.now()) return res.json({ ok: false });
    const owner = Number(s[0].user_id);
    if (owner !== me && !(await canSee(owner, me))) return res.json({ ok: false });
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
    const [s] = await db.query("SELECT user_id, media_url FROM status_posts WHERE id = ?", [id]);
    if (!s.length) return res.json({ ok: true });
    if (Number(s[0].user_id) !== me) return res.status(403).json({ error: "Not allowed" });

      await db.query("DELETE FROM status_views WHERE status_id = ?", [id]);
    await db.query("DELETE FROM status_likes WHERE status_id = ?", [id]);
    await db.query("DELETE FROM status_posts WHERE id = ?", [id]);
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
      "SELECT id, user_id, media_url FROM status_posts WHERE expires_ms <= ? ORDER BY id ASC LIMIT 200",
      [Date.now()]
    );
    if (rows.length) {
      const ids = rows.map(function (r) { return Number(r.id); });
       await db.query("DELETE FROM status_views WHERE status_id IN (?)", [ids]);
      await db.query("DELETE FROM status_likes WHERE status_id IN (?)", [ids]);
      await db.query("DELETE FROM status_posts WHERE id IN (?)", [ids]);
      const urls = [];
      rows.forEach(function (r) { if (r.media_url && urls.indexOf(r.media_url) < 0) urls.push(r.media_url); });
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
    const kind = ["text", "image", "video"].indexOf(b.kind) >= 0 ? b.kind : "";
    if (!kind) return res.status(400).json({ error: "Invalid status" });
    const text = String(b.text || "").trim().slice(0, 700);
    let mediaUrl = null;
    let bg = null;
    if (kind === "text") {
      if (!text) return res.status(400).json({ error: "Type something first" });
      bg = /^#[0-9a-fA-F]{6}$/.test(String(b.bg || "")) ? String(b.bg) : "#2f7de1";
    } else {
      mediaUrl = String(b.mediaUrl || "").trim();
      const part = kind === "image" ? "/image/upload/" : "/video/upload/";
      if (mediaUrl.indexOf(CL) !== 0 || mediaUrl.length > 500 || mediaUrl.indexOf(part) < 0) {
        return res.status(400).json({ error: "Invalid file" });
      }
    }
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
         "INSERT INTO status_scheduled (user_id, kind, text, media_url, bg, allow_dl, send_ms) VALUES (?, ?, ?, ?, ?, ?, ?)",
      [me, kind, text, mediaUrl, bg, b.allowDl ? 1 : 0, at]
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
    const [s] = await db.query("SELECT media_url FROM status_scheduled WHERE id = ? AND user_id = ?", [id, me]);
    if (!s.length) return res.json({ ok: true });
    const [del] = await db.query("DELETE FROM status_scheduled WHERE id = ? AND user_id = ? AND claimed_ms < ?", [id, me, Date.now() - 60000]);
    if (!del.affectedRows) return res.status(409).json({ error: "It is posting now" });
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
      "SELECT id, user_id, kind, text, media_url, bg, allow_dl FROM status_scheduled WHERE send_ms <= ? AND claimed_ms < ? ORDER BY send_ms ASC LIMIT 50",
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
      await db.query(
               "INSERT INTO status_posts (user_id, kind, text, media_url, bg, allow_dl, created_ms, expires_ms) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        [r.user_id, r.kind, r.text, r.media_url, r.bg, r.allow_dl ? 1 : 0, now, now + DAY_MS]
      );
      await db.query("DELETE FROM status_scheduled WHERE id = ?", [r.id]);
      await tellOwnerCircle(Number(r.user_id));
    }
  } catch (e) {
    console.error("Scheduled status failed", e);
  }
  schedBusy = false;
};

module.exports = router;
