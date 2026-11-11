"use strict";
// routes/tasks.js  (NEW FILE)
// Tasks feature: lists, members, tasks, reminders, progress, activity.
const express = require("express");
const jwt = require("jsonwebtoken");
const db = require("../db");
const pushRoutes = require("./push");

const router = express.Router();

// server.js gives us the live connection (Socket.io) with router.setIo(io)
let io = null;
router.setIo = function (x) { io = x; };

const IST_MS = 330 * 60000; // India time = UTC + 5:30
const LABELS = ["Personal", "Work", "Trip", "Other"];
const CANT_REASONS = ["Waiting on someone", "Need help", "Too busy"];
const MAX_LISTS = 30;
const MAX_MEMBERS = 50;
const MAX_TASKS = 500;

/* ---------- Login check ---------- */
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
// Buttons on the notification (no login header, uses a signed key)
router.post("/notif-action", wrap(async function (req, res) {
  let p;
  try {
    p = jwt.verify(String((req.body && req.body.key) || ""), process.env.JWT_SECRET + ":tasknotif");
  } catch (e) {
    return bad(res, "Key expired", 401);
  }
  const id = Number(p.t);
  const me = Number(p.u);
  const action = String((req.body && req.body.action) || "");
  if (action !== "done" && action !== "snooze") return bad(res, "Invalid action");

  const [r] = await db.query(
    "SELECT id, list_id, title, status FROM tasks WHERE id = ? AND assigned_to = ?",
    [id, me]
  );
  if (!r.length) return bad(res, "Task not found", 404);
  const t = r[0];
  const now = Date.now();
  const actor = await nameOf(me);
  let text = "";
  let toast = "";

  if (action === "done") {
    await db.query(
      "UPDATE tasks SET status = 'done', done_at = ?, cant_reason = NULL, snooze_until = NULL WHERE id = ?",
      [now, id]
    );
    text = actor + " finished " + q(t.title);
    toast = text;
  } else {
    if (t.status === "done") return bad(res, "This task is already done");
    await db.query(
      "UPDATE tasks SET status = 'snoozed', snooze_until = ?, cant_reason = NULL WHERE id = ?",
      [now + 3600000, id]
    );
    text = actor + " snoozed " + q(t.title) + " for 1 hour";
    toast = actor + " snoozed " + q(t.title);
  }

  await db.query("UPDATE task_reminders SET answered = 1 WHERE task_id = ? AND fired = 1", [id]);
  await logAct(t.list_id, id, me, me, text);
  emitList(t.list_id, { by: me, text: toast });
  res.json({ ok: true });
}));
router.use(auth);

function wrap(fn) {
  return async function (req, res) {
    try {
      await fn(req, res);
    } catch (e) {
      console.error("Tasks error", e);
      if (!res.headersSent) res.status(500).json({ error: "Server error" });
    }
  };
}

function bad(res, msg, code) {
  return res.status(code || 400).json({ error: msg });
}

/* ---------- Tables (created the first time the server starts) ---------- */
router.ensureTables = async function () {
  try {
    await db.query(
      "CREATE TABLE IF NOT EXISTS task_lists (" +
      "id INT AUTO_INCREMENT PRIMARY KEY, " +
      "name VARCHAR(60) NOT NULL, " +
      "label VARCHAR(10) NOT NULL DEFAULT 'Personal', " +
      "admin_user_id INT NOT NULL, " +
      "is_default TINYINT NOT NULL DEFAULT 0, " +
      "default_for INT NULL, " +
      "created_at BIGINT NOT NULL, " +
      "UNIQUE KEY uq_task_default (default_for), " +
      "INDEX (admin_user_id))"
    );
    await db.query(
      "CREATE TABLE IF NOT EXISTS task_list_members (" +
      "list_id INT NOT NULL, " +
      "user_id INT NOT NULL, " +
      "role VARCHAR(10) NOT NULL DEFAULT 'member', " +
      "added_at BIGINT NOT NULL, " +
      "PRIMARY KEY (list_id, user_id), " +
      "INDEX (user_id))"
    );
    await db.query(
      "CREATE TABLE IF NOT EXISTS tasks (" +
      "id INT AUTO_INCREMENT PRIMARY KEY, " +
      "list_id INT NOT NULL, " +
      "title VARCHAR(200) NOT NULL, " +
      "assigned_to INT NOT NULL, " +
      "due_date VARCHAR(10) NOT NULL, " +
      "due_time VARCHAR(5) NULL, " +
      "due_ms BIGINT NULL, " +
      "note TEXT NULL, " +
      "status VARCHAR(10) NOT NULL DEFAULT 'pending', " +
      "cant_reason VARCHAR(30) NULL, " +
      "snooze_until BIGINT NULL, " +
      "created_by INT NOT NULL, " +
      "done_at BIGINT NULL, " +
      "created_at BIGINT NOT NULL, " +
      "INDEX (list_id), " +
      "INDEX (assigned_to, status), " +
      "INDEX (status, snooze_until))"
    );
    await db.query(
      "CREATE TABLE IF NOT EXISTS task_reminders (" +
      "id INT AUTO_INCREMENT PRIMARY KEY, " +
      "task_id INT NOT NULL, " +
      "kind VARCHAR(10) NOT NULL, " +
      "fire_ms BIGINT NOT NULL, " +
      "fired TINYINT NOT NULL DEFAULT 0, " +
      "answered TINYINT NOT NULL DEFAULT 0, " +
      "fired_at BIGINT NULL, " +
      "created_by INT NOT NULL, " +
      "created_at BIGINT NOT NULL, " +
      "INDEX (fired, fire_ms), " +
      "INDEX (task_id))"
    );
    await db.query(
      "CREATE TABLE IF NOT EXISTS task_activity (" +
      "id INT AUTO_INCREMENT PRIMARY KEY, " +
      "list_id INT NOT NULL, " +
      "task_id INT NULL, " +
      "user_id INT NOT NULL, " +
      "for_user INT NULL, " +
      "text VARCHAR(300) NOT NULL, " +
      "created_at BIGINT NOT NULL, " +
      "INDEX (list_id, id), " +
      "INDEX (for_user))"
    );
        try { await db.query("ALTER TABLE tasks ADD COLUMN repeat_type VARCHAR(10) NOT NULL DEFAULT 'once'"); } catch (e) {}
    try { await db.query("ALTER TABLE tasks ADD COLUMN repeat_days VARCHAR(20) NULL"); } catch (e) {}
  } catch (e) {
    console.error("Could not set up task tables", e);
  }
};

/* ---------- Small helpers ---------- */
function todayIST() {
  return new Date(Date.now() + IST_MS).toISOString().slice(0, 10);
}

function validDate(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ""));
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (y < 2020 || y > 2100) return false;
  const t = new Date(Date.UTC(y, mo - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d;
}

function validTime(s) {
  return /^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(String(s || ""));
}

// Due moment in UTC milliseconds. No time = end of that day (India time).
function dueMs(date, time) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(date || ""));
  if (!m) return null;
  let hh = 23;
  let mm = 59;
  let ss = 59;
  if (time && validTime(time)) {
    hh = Number(String(time).slice(0, 2));
    mm = Number(String(time).slice(3, 5));
    ss = 0;
  }
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), hh, mm, ss) - IST_MS;
}

function time12(hm) {
  const h = Number(String(hm).slice(0, 2));
  return ((h % 12) || 12) + ":" + String(hm).slice(3, 5) + " " + (h >= 12 ? "PM" : "AM");
}

function cleanTitle(v, max) {
  return String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, max);
}

function uniqIds(list) {
  const seen = {};
  const out = [];
  (Array.isArray(list) ? list : []).forEach(function (x) {
    const n = Number(x);
    if (n > 0 && Math.floor(n) === n && !seen[n]) {
      seen[n] = true;
      out.push(n);
    }
  });
  return out.slice(0, 100);
}

function q(title) {
  const t = String(title || "");
  return "\"" + (t.length > 40 ? t.slice(0, 40) + "..." : t) + "\"";
}

async function nameOf(uid) {
  const [r] = await db.query("SELECT username FROM users WHERE id = ?", [uid]);
  return r.length ? String(r[0].username) : "Someone";
}

async function logAct(listId, taskId, userId, forUser, text) {
  try {
    await db.query(
      "INSERT INTO task_activity (list_id, task_id, user_id, for_user, text, created_at) VALUES (?, ?, ?, ?, ?, ?)",
      [listId, taskId || null, userId, forUser || null, String(text).slice(0, 300), Date.now()]
    );
  } catch (e) {
    console.error("Activity log failed", e);
  }
}

// Tell phones that something changed (they refresh the Tasks page)
function emitIds(ids, info) {
  if (!io) return;
  const done = {};
  ids.forEach(function (id) {
    id = Number(id);
    if (!id || done[id]) return;
    done[id] = true;
    io.to("user:" + id).emit("tasks_changed", info || {});
  });
}

async function emitList(listId, info, extraIds) {
  try {
    const [m] = await db.query("SELECT user_id FROM task_list_members WHERE list_id = ?", [listId]);
    const ids = m.map(function (x) { return Number(x.user_id); }).concat(extraIds || []);
    emitIds(ids, Object.assign({ list_id: Number(listId) }, info || {}));
  } catch (e) {
    console.error("Tasks emit failed", e);
  }
}

// Are all these people in my chats? (Only chat contacts can be added)
async function filterContacts(me, ids) {
  if (!ids.length) return [];
  const [r] = await db.query(
    "SELECT IF(user1_id = ?, user2_id, user1_id) AS oid FROM chats " +
    "WHERE (user1_id = ? AND user2_id IN (?)) OR (user2_id = ? AND user1_id IN (?))",
    [me, me, ids, me, ids]
  );
  const seen = {};
  r.forEach(function (x) { seen[Number(x.oid)] = true; });
  return Object.keys(seen).map(Number);
}

// My membership in a list (null = not a member)
async function getMember(listId, uid) {
  const [r] = await db.query(
    "SELECT l.id, l.name, l.label, l.admin_user_id, l.is_default, m.role " +
    "FROM task_lists l JOIN task_list_members m ON m.list_id = l.id AND m.user_id = ? " +
    "WHERE l.id = ?",
    [uid, listId]
  );
  return r.length ? r[0] : null;
}

// A task, only if I am a member of its list
async function getTaskFor(taskId, uid) {
  const [r] = await db.query(
    "SELECT t.*, m.role, l.name AS list_name, l.is_default FROM tasks t " +
    "JOIN task_list_members m ON m.list_id = t.list_id AND m.user_id = ? " +
    "JOIN task_lists l ON l.id = t.list_id " +
    "WHERE t.id = ?",
    [uid, taskId]
  );
  return r.length ? r[0] : null;
}

// Every user has a default list called "My tasks"
async function ensureDefault(uid) {
  const [x] = await db.query("SELECT id FROM task_lists WHERE default_for = ?", [uid]);
  if (x.length) return Number(x[0].id);
  await db.query(
    "INSERT IGNORE INTO task_lists (name, label, admin_user_id, is_default, default_for, created_at) " +
    "VALUES ('My tasks', 'Personal', ?, 1, ?, ?)",
    [uid, uid, Date.now()]
  );
  const [y] = await db.query("SELECT id FROM task_lists WHERE default_for = ?", [uid]);
  const id = Number(y[0].id);
  await db.query(
    "INSERT IGNORE INTO task_list_members (list_id, user_id, role, added_at) VALUES (?, ?, 'admin', ?)",
    [id, uid, Date.now()]
  );
  return id;
}

const TASK_COLS =
  "t.id, t.list_id, t.title, t.assigned_to, u.username AS assigned_name, t.due_date, t.due_time, " +
    "t.due_ms, t.note, t.status, t.cant_reason, t.snooze_until, t.done_at, t.created_by, t.repeat_type, t.repeat_days, " +
  "(t.status = 'pending' AND t.due_ms IS NOT NULL AND t.due_ms < ?) AS late, " +
  "EXISTS (SELECT 1 FROM task_reminders r WHERE r.task_id = t.id AND r.fired = 1 AND r.answered = 0) AS card";

function shape(r) {
  const status = String(r.status);
  return {
    id: Number(r.id),
    list_id: Number(r.list_id),
    title: String(r.title),
    assigned_to: Number(r.assigned_to),
    assigned_name: String(r.assigned_name || ""),
    due_date: String(r.due_date || ""),
    due_time: String(r.due_time || ""),
        repeat_type: String(r.repeat_type || "once"),
    repeat_days: String(r.repeat_days || ""),
    has_note: !!String(r.note || "").trim(),
    note: String(r.note || ""),
    status: status,
    cant_reason: String(r.cant_reason || ""),
    snooze_until: r.snooze_until ? Number(r.snooze_until) : 0,
    done_at: r.done_at ? Number(r.done_at) : 0,
    late: Number(r.late) === 1 && status === "pending",
    card: Number(r.card) === 1 && status === "pending",
    list_name: r.list_name ? String(r.list_name) : "",
    list_label: r.list_label ? String(r.list_label) : ""
  };
}

const ORDER_TASKS =
  " ORDER BY t.due_date ASC, (t.due_time IS NULL) ASC, t.due_time ASC, t.id ASC";
/* ---------- Repeating tasks ---------- */
function addDaysStr(s, n) {
  const p = s.split("-");
  return new Date(Date.UTC(Number(p[0]), Number(p[1]) - 1, Number(p[2]) + n)).toISOString().slice(0, 10);
}

// Days are numbers: Sun=0, Mon=1 ... Sat=6
function readRepeat(b) {
  const type = ["once", "daily", "days"].indexOf(b.repeat_type) >= 0 ? b.repeat_type : "once";
  let days = "";
  if (type === "days") {
    const set = {};
    (Array.isArray(b.repeat_days) ? b.repeat_days : []).forEach(function (x) {
      const n = Number(x);
      if (n >= 0 && n <= 6 && Math.floor(n) === n) set[n] = true;
    });
    days = Object.keys(set).sort().join(",");
    if (!days) return { error: "Pick at least one day" };
  }
  return { type: type, days: days };
}

function nextRepeatDate(type, days, from) {
  if (type !== "days") return from;
  const set = String(days || "").split(",").map(Number);
  let d = from;
  for (let i = 0; i < 8; i++) {
    const wd = new Date(d + "T00:00:00Z").getUTCDay();
    if (set.indexOf(wd) >= 0) return d;
    d = addDaysStr(d, 1);
  }
  return from;
}

// A new day: repeating tasks finished on an earlier day come back as Pending
let lastRoll = 0;
async function rollRepeats() {
  if (Date.now() - lastRoll < 10000) return;
  lastRoll = Date.now();
  const today = todayIST();
  const startToday = dueMs(today, "00:00");
  const [rows] = await db.query(
    "SELECT id, repeat_type, repeat_days, due_time FROM tasks " +
    "WHERE repeat_type <> 'once' AND status = 'done' AND done_at IS NOT NULL AND done_at < ? LIMIT 200",
    [startToday]
  );
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    try {
      const next = nextRepeatDate(r.repeat_type, r.repeat_days, today);
      await db.query(
        "UPDATE tasks SET status = 'pending', done_at = NULL, cant_reason = NULL, snooze_until = NULL, " +
        "due_date = ?, due_ms = ? WHERE id = ? AND status = 'done'",
        [next, dueMs(next, r.due_time), r.id]
      );
     await db.query("UPDATE task_reminders SET answered = 1 WHERE task_id = ? AND fired = 1", [r.id]);
if (r.due_time) {
  const newDue = dueMs(next, r.due_time);
  const [ks] = await db.query(
    "SELECT DISTINCT kind FROM task_reminders WHERE task_id = ? AND kind IN ('1h', 'at') AND fired = 1",
    [r.id]
  );
  for (let j = 0; j < ks.length; j++) {
    const kind = ks[j].kind;
    const fire = kind === "1h" ? newDue - 3600000 : newDue;
    if (fire <= Date.now()) continue;
    await db.query("DELETE FROM task_reminders WHERE task_id = ? AND kind = ?", [r.id, kind]);
    await db.query(
      "INSERT INTO task_reminders (task_id, kind, fire_ms, fired, answered, created_by, created_at) " +
      "VALUES (?, ?, ?, 0, 0, ?, ?)",
      [r.id, kind, fire, 0, Date.now()]
    );
  }
}
    } catch (e) {
      console.error("Repeat roll failed", e);
    }
  }
}

router.use(function (req, res, next) {
  rollRepeats().then(function () { next(); }).catch(function (e) {
    console.error("Repeat roll failed", e);
    next();
  });
});
/* ---------- Reminders: sending ---------- */
async function pushTasks(uid, rows, listName) {
  try {
    if (!rows.length || !pushRoutes.notifyReminder) return;
    let body;
    if (rows.length === 1) {
      const t = rows[0];
      body = (listName ? listName + ": " : "") + t.title + (t.due_time ? " - " + time12(t.due_time) : "");
    } else {
      body = rows.length + " tasks need your attention" + (listName ? " in " + listName : "");
    }
    await pushRoutes.notifyReminder(uid, {
      kind: "reminder",
      title: "Task reminder",
      body: body,
      tag: rows.length === 1 ? "task-" + rows[0].id : "tasks-" + uid,
      chatId: 0,
         url: "/tasks.html",
      key: rows.length === 1
        ? jwt.sign({ t: Number(rows[0].id), u: Number(uid) }, process.env.JWT_SECRET + ":tasknotif", { expiresIn: "24h" })
        : ""
    });
  } catch (e) {
    console.error("Task push failed", e);
  }
}

// When must the reminder go off? (1 hour before, or at the time)
function reminderFire(date, time, kind) {
  if (!time) return { error: "Add a time to the task first" };
  const due = dueMs(date, time);
  const fire = kind === "1h" ? due - 3600000 : due;
  if (fire < Date.now() + 30000) {
    return { error: kind === "1h" ? "The task starts in less than 1 hour" : "That time has already passed" };
  }
  return { fire: fire };
}

// Make a reminder for one task. t needs: id, assigned_to, due_date, due_time, title
async function makeReminder(t, kind, byUid, listName) {
  const now = Date.now();

  if (kind === "now") {
    await db.query(
      "INSERT INTO task_reminders (task_id, kind, fire_ms, fired, answered, fired_at, created_by, created_at) " +
      "VALUES (?, 'now', ?, 1, 0, ?, ?, ?)",
      [t.id, now, now, byUid, now]
    );
    await pushTasks(Number(t.assigned_to), [t], listName);
    return { ok: true, sent: true };
  }
  const f = reminderFire(t.due_date, t.due_time, kind);
  if (f.error) return f;
  const [ex] = await db.query(
    "SELECT id FROM task_reminders WHERE task_id = ? AND kind = ? AND fired = 0",
    [t.id, kind]
  );
  if (ex.length) {
    await db.query("UPDATE task_reminders SET fire_ms = ? WHERE id = ?", [f.fire, ex[0].id]);
    return { ok: true };
  }
  await db.query(
    "INSERT INTO task_reminders (task_id, kind, fire_ms, fired, answered, created_by, created_at) " +
    "VALUES (?, ?, ?, 0, 0, ?, ?)",
    [t.id, kind, f.fire, byUid, now]
  );
  return { ok: true };
}

// Remind now for many tasks (grouped: one notification per person)
async function remindMany(rows, byUid) {
  const now = Date.now();
  const byUser = {};
  for (let i = 0; i < rows.length; i++) {
    const t = rows[i];
    await db.query(
      "INSERT INTO task_reminders (task_id, kind, fire_ms, fired, answered, fired_at, created_by, created_at) " +
      "VALUES (?, 'now', ?, 1, 0, ?, ?, ?)",
      [t.id, now, now, byUid, now]
    );
    const k = Number(t.assigned_to);
    if (!byUser[k]) byUser[k] = [];
    byUser[k].push(t);
  }
  const uids = Object.keys(byUser);
  for (let j = 0; j < uids.length; j++) {
    const list = byUser[uids[j]];
    const sameList = list.every(function (x) { return x.list_name === list[0].list_name; });
    await pushTasks(Number(uids[j]), list, sameList ? list[0].list_name : "");
  }
}

/* ---------- Reminders: the timer (server.js calls this every 15 seconds) ---------- */
let remBusy = false;

router.runReminders = async function () {
  if (remBusy) return;
  remBusy = true;
    try {
    const now = Date.now();
    await rollRepeats();

    // 1. Snoozed tasks whose hour is over come back as a reminder
    const [sn] = await db.query(
      "SELECT id FROM tasks WHERE status = 'snoozed' AND snooze_until IS NOT NULL AND snooze_until <= ? LIMIT 50",
      [now]
    );
    for (let i = 0; i < sn.length; i++) {
      try {
        const [claim] = await db.query(
          "UPDATE tasks SET status = 'pending', snooze_until = NULL WHERE id = ? AND status = 'snoozed' AND snooze_until <= ?",
          [sn[i].id, now]
        );
        if (!claim.affectedRows) continue;
        const [tr] = await db.query(
          "SELECT t.*, l.name AS list_name FROM tasks t JOIN task_lists l ON l.id = t.list_id WHERE t.id = ?",
          [sn[i].id]
        );
        if (!tr.length) continue;
        const t = tr[0];
        await db.query(
          "INSERT INTO task_reminders (task_id, kind, fire_ms, fired, answered, fired_at, created_by, created_at) " +
          "VALUES (?, 'snooze', ?, 1, 0, ?, ?, ?)",
          [t.id, now, now, t.assigned_to, now]
        );
        await pushTasks(Number(t.assigned_to), [t], t.list_name);
        emitList(t.list_id, {});
      } catch (e) {
        console.error("Snooze return failed", e);
      }
    }

    // 2. Reminders that are due now
    const [due] = await db.query(
      "SELECT id, task_id FROM task_reminders WHERE fired = 0 AND fire_ms <= ? ORDER BY fire_ms ASC, id ASC LIMIT 50",
      [now]
    );
    for (let k = 0; k < due.length; k++) {
      try {
        const [claim2] = await db.query(
          "UPDATE task_reminders SET fired = 1, fired_at = ? WHERE id = ? AND fired = 0",
          [now, due[k].id]
        );
        if (!claim2.affectedRows) continue;
        const [tr2] = await db.query(
          "SELECT t.*, l.name AS list_name FROM tasks t JOIN task_lists l ON l.id = t.list_id WHERE t.id = ?",
          [due[k].task_id]
        );
        if (!tr2.length || tr2[0].status === "done") {
          await db.query("UPDATE task_reminders SET answered = 1 WHERE id = ?", [due[k].id]);
          continue;
        }
        const t2 = tr2[0];
        await pushTasks(Number(t2.assigned_to), [t2], t2.list_name);
        emitList(t2.list_id, {});
      } catch (e) {
        console.error("Task reminder failed", e);
      }
    }
  } catch (e) {
    console.error("Task reminder check failed", e);
  }
  remBusy = false;
};

/* =====================================================
   HOME: my lists
   ===================================================== */
router.get("/home", wrap(async function (req, res) {
  const me = Number(req.user.id);
  await ensureDefault(me);
  const now = Date.now();
  const [rows] = await db.query(
    "SELECT l.id, l.name, l.label, l.admin_user_id, l.is_default, m.role, au.username AS admin_name, " +
    "(SELECT COUNT(*) FROM task_list_members x WHERE x.list_id = l.id) AS member_count, " +
    "(SELECT COUNT(*) FROM tasks t WHERE t.list_id = l.id) AS total, " +
    "(SELECT COUNT(*) FROM tasks t WHERE t.list_id = l.id AND t.status = 'done') AS done, " +
    "(SELECT COUNT(*) FROM tasks t WHERE t.list_id = l.id AND t.assigned_to = ?) AS my_total, " +
    "(SELECT COUNT(*) FROM tasks t WHERE t.list_id = l.id AND t.assigned_to = ? AND t.status = 'done') AS my_done, " +
    "(SELECT COUNT(*) FROM tasks t WHERE t.list_id = l.id AND t.status = 'pending' AND t.due_ms IS NOT NULL " +
    "AND t.due_ms < ? AND (m.role = 'admin' OR t.assigned_to = ?)) AS late " +
    "FROM task_lists l " +
    "JOIN task_list_members m ON m.list_id = l.id AND m.user_id = ? " +
    "LEFT JOIN users au ON au.id = l.admin_user_id " +
    "ORDER BY l.is_default DESC, l.id ASC",
    [me, me, now, me, me]
  );
  res.json({
    me: me,
    lists: rows.map(function (r) {
      return {
        id: Number(r.id),
        name: String(r.name),
        label: String(r.label),
        role: String(r.role),
        is_default: Number(r.is_default) === 1,
        admin_id: Number(r.admin_user_id),
        admin_name: String(r.admin_name || ""),
        member_count: Number(r.member_count),
        total: Number(r.total),
        done: Number(r.done),
        my_total: Number(r.my_total),
        my_done: Number(r.my_done),
        late: Number(r.late)
      };
    })
  });
}));

/* =====================================================
   TODAY: my tasks from all lists
   ===================================================== */
router.get("/today", wrap(async function (req, res) {
  const me = Number(req.user.id);
  await ensureDefault(me);
  const now = Date.now();
  const today = todayIST();
  const [rows] = await db.query(
    "SELECT " + TASK_COLS + ", l.name AS list_name, l.label AS list_label " +
    "FROM tasks t " +
    "JOIN task_list_members m ON m.list_id = t.list_id AND m.user_id = ? " +
    "JOIN task_lists l ON l.id = t.list_id " +
    "LEFT JOIN users u ON u.id = t.assigned_to " +
    "WHERE t.assigned_to = ? AND (t.due_date = ? OR (t.due_date < ? AND t.status <> 'done'))" +
    ORDER_TASKS,
    [now, me, me, today, today]
  );
  const tasks = rows.map(shape);
  const done = tasks.filter(function (t) { return t.status === "done"; }).length;
  res.json({ today: today, total: tasks.length, done: done, tasks: tasks });
}));

/* =====================================================
   LISTS
   ===================================================== */
// Create a list
router.post("/lists", wrap(async function (req, res) {
  const me = Number(req.user.id);
  const b = req.body || {};
  const name = cleanTitle(b.name, 40);
  if (!name) return bad(res, "Type a list name");
  const label = LABELS.indexOf(b.label) >= 0 ? b.label : "Personal";
  const ids = uniqIds(b.members).filter(function (x) { return x !== me; });
  if (ids.length > MAX_MEMBERS - 1) return bad(res, "Too many people in one list");

  const [c] = await db.query(
    "SELECT COUNT(*) AS n FROM task_lists WHERE admin_user_id = ? AND is_default = 0",
    [me]
  );
  if (Number(c[0].n) >= MAX_LISTS) return bad(res, "You can have up to " + MAX_LISTS + " lists");

  const ok = await filterContacts(me, ids);
  if (ok.length !== ids.length) return bad(res, "You can only add people from your chats");

  const now = Date.now();
  const [ins] = await db.query(
    "INSERT INTO task_lists (name, label, admin_user_id, is_default, default_for, created_at) VALUES (?, ?, ?, 0, NULL, ?)",
    [name, label, me, now]
  );
  const lid = Number(ins.insertId);
  const rows = [[lid, me, "admin", now]].concat(ids.map(function (x) { return [lid, x, "member", now]; }));
  await db.query("INSERT INTO task_list_members (list_id, user_id, role, added_at) VALUES ?", [rows]);

  const actor = await nameOf(me);
  await logAct(lid, null, me, null,
    actor + " created the list" + (ids.length ? " and added " + ids.length + (ids.length === 1 ? " person" : " people") : ""));
  emitList(lid, { by: me, text: ids.length ? actor + " added you to \"" + name + "\"" : "" });
  res.json({ ok: true, id: lid });
}));

// One list: tasks, progress, members
router.get("/lists/:id", wrap(async function (req, res) {
  const me = Number(req.user.id);
  const lid = Number(req.params.id);
  if (!lid) return bad(res, "Invalid list");
  const m = await getMember(lid, me);
  if (!m) return bad(res, "List not found", 404);
  const admin = m.role === "admin";
  const now = Date.now();

  const where = admin ? "t.list_id = ?" : "t.list_id = ? AND t.assigned_to = ?";
  const params = admin ? [now, lid] : [now, lid, me];
  const [rows] = await db.query(
    "SELECT " + TASK_COLS + " FROM tasks t LEFT JOIN users u ON u.id = t.assigned_to WHERE " + where + ORDER_TASKS,
    params
  );

  const [tot] = await db.query(
    "SELECT COUNT(*) AS total, COALESCE(SUM(status = 'done'), 0) AS done FROM tasks WHERE list_id = ?",
    [lid]
  );

  let members = [];
  if (admin) {
    const [ms] = await db.query(
      "SELECT m.user_id, u.username, m.role, COUNT(t.id) AS total, " +
      "COALESCE(SUM(t.status = 'done'), 0) AS done, " +
      "COALESCE(SUM(t.status = 'pending' AND t.due_ms IS NOT NULL AND t.due_ms < ?), 0) AS late, " +
      "COALESCE(SUM(t.status = 'cant'), 0) AS stuck " +
      "FROM task_list_members m " +
      "JOIN users u ON u.id = m.user_id " +
      "LEFT JOIN tasks t ON t.list_id = m.list_id AND t.assigned_to = m.user_id " +
      "WHERE m.list_id = ? " +
      "GROUP BY m.user_id, u.username, m.role " +
      "ORDER BY (m.role = 'admin') DESC, u.username ASC",
      [now, lid]
    );
    members = ms.map(function (r) {
      return {
        user_id: Number(r.user_id),
        name: String(r.username),
        role: String(r.role),
        total: Number(r.total),
        done: Number(r.done),
        late: Number(r.late),
        stuck: Number(r.stuck)
      };
    });
  }

  res.json({
    list: {
      id: Number(m.id),
      name: String(m.name),
      label: String(m.label),
      role: String(m.role),
      is_default: Number(m.is_default) === 1,
      admin_id: Number(m.admin_user_id)
    },
    total: Number(tot[0].total),
    done: Number(tot[0].done),
    tasks: rows.map(shape),
    members: members
  });
}));

// Rename a list or change its label (admin)
router.put("/lists/:id", wrap(async function (req, res) {
  const me = Number(req.user.id);
  const lid = Number(req.params.id);
  const m = await getMember(lid, me);
  if (!m) return bad(res, "List not found", 404);
  if (m.role !== "admin") return bad(res, "Only the admin can change the list", 403);
  if (Number(m.is_default) === 1) return bad(res, "This list cannot be changed");
  const b = req.body || {};
  const name = cleanTitle(b.name, 40);
  if (!name) return bad(res, "Type a list name");
  const label = LABELS.indexOf(b.label) >= 0 ? b.label : m.label;
  await db.query("UPDATE task_lists SET name = ?, label = ? WHERE id = ?", [name, label, lid]);
  emitList(lid, {});
  res.json({ ok: true });
}));

// Delete a list (admin)
router.delete("/lists/:id", wrap(async function (req, res) {
  const me = Number(req.user.id);
  const lid = Number(req.params.id);
  const m = await getMember(lid, me);
  if (!m) return bad(res, "List not found", 404);
  if (m.role !== "admin") return bad(res, "Only the admin can delete the list", 403);
  if (Number(m.is_default) === 1) return bad(res, "My tasks cannot be deleted");

  const [mem] = await db.query("SELECT user_id FROM task_list_members WHERE list_id = ?", [lid]);
  const ids = mem.map(function (x) { return Number(x.user_id); });
  await db.query(
    "DELETE r FROM task_reminders r JOIN tasks t ON t.id = r.task_id WHERE t.list_id = ?",
    [lid]
  );
  await db.query("DELETE FROM tasks WHERE list_id = ?", [lid]);
  await db.query("DELETE FROM task_activity WHERE list_id = ?", [lid]);
  await db.query("DELETE FROM task_list_members WHERE list_id = ?", [lid]);
  await db.query("DELETE FROM task_lists WHERE id = ?", [lid]);
  const actor = await nameOf(me);
  emitIds(ids, { by: me, text: actor + " deleted the list \"" + m.name + "\"" });
  res.json({ ok: true });
}));

// Add people to a list (admin)
router.post("/lists/:id/members", wrap(async function (req, res) {
  const me = Number(req.user.id);
  const lid = Number(req.params.id);
  const m = await getMember(lid, me);
  if (!m) return bad(res, "List not found", 404);
  if (m.role !== "admin") return bad(res, "Only the admin can add people", 403);
  if (Number(m.is_default) === 1) return bad(res, "Create a new list to add people");

  const ids = uniqIds(req.body && req.body.userIds).filter(function (x) { return x !== me; });
  if (!ids.length) return bad(res, "Pick at least one person");
  const ok = await filterContacts(me, ids);
  if (ok.length !== ids.length) return bad(res, "You can only add people from your chats");

  const [have] = await db.query("SELECT user_id FROM task_list_members WHERE list_id = ?", [lid]);
  const haveMap = {};
  have.forEach(function (x) { haveMap[Number(x.user_id)] = true; });
  const fresh = ids.filter(function (x) { return !haveMap[x]; });
  if (!fresh.length) return res.json({ ok: true, added: 0 });
  if (have.length + fresh.length > MAX_MEMBERS) return bad(res, "Too many people in one list");

  const now = Date.now();
  await db.query(
    "INSERT IGNORE INTO task_list_members (list_id, user_id, role, added_at) VALUES ?",
    [fresh.map(function (x) { return [lid, x, "member", now]; })]
  );
  const actor = await nameOf(me);
  await logAct(lid, null, me, null,
    actor + " added " + fresh.length + (fresh.length === 1 ? " person" : " people"));
  emitList(lid, { by: me, text: actor + " added you to \"" + m.name + "\"" });
  res.json({ ok: true, added: fresh.length });
}));

// When someone leaves or is removed, their open tasks go back to the admin
async function takeBackTasks(lid, uid, adminId) {
  await db.query(
    "UPDATE tasks SET assigned_to = ?, status = 'pending', cant_reason = NULL, snooze_until = NULL " +
    "WHERE list_id = ? AND assigned_to = ? AND status <> 'done'",
    [adminId, lid, uid]
  );
  await db.query(
    "UPDATE tasks SET assigned_to = ? WHERE list_id = ? AND assigned_to = ?",
    [adminId, lid, uid]
  );
}

// Remove a person (admin)
router.delete("/lists/:id/members/:uid", wrap(async function (req, res) {
  const me = Number(req.user.id);
  const lid = Number(req.params.id);
  const uid = Number(req.params.uid);
  const m = await getMember(lid, me);
  if (!m) return bad(res, "List not found", 404);
  if (m.role !== "admin") return bad(res, "Only the admin can remove people", 403);
  if (!uid || uid === Number(m.admin_user_id)) return bad(res, "The admin cannot be removed");

  const [del] = await db.query(
    "DELETE FROM task_list_members WHERE list_id = ? AND user_id = ? AND role <> 'admin'",
    [lid, uid]
  );
  if (!del.affectedRows) return bad(res, "Person not found", 404);
  await takeBackTasks(lid, uid, Number(m.admin_user_id));
  const actor = await nameOf(me);
  const who = await nameOf(uid);
  await logAct(lid, null, me, null, actor + " removed " + who);
  emitList(lid, { by: me, text: "" }, [uid]);
  res.json({ ok: true });
}));

// Leave a list (member)
router.post("/lists/:id/leave", wrap(async function (req, res) {
  const me = Number(req.user.id);
  const lid = Number(req.params.id);
  const m = await getMember(lid, me);
  if (!m) return bad(res, "List not found", 404);
  if (m.role === "admin") return bad(res, "The admin cannot leave. Delete the list instead");
  await db.query("DELETE FROM task_list_members WHERE list_id = ? AND user_id = ?", [lid, me]);
  await takeBackTasks(lid, me, Number(m.admin_user_id));
  const actor = await nameOf(me);
  await logAct(lid, null, me, null, actor + " left the list");
  emitList(lid, { by: me, text: actor + " left \"" + m.name + "\"" }, [me]);
  res.json({ ok: true });
}));

/* =====================================================
   TASKS
   ===================================================== */
// Add a task (admin)
router.post("/lists/:id/tasks", wrap(async function (req, res) {
  const me = Number(req.user.id);
  const lid = Number(req.params.id);
  const m = await getMember(lid, me);
  if (!m) return bad(res, "List not found", 404);
  if (m.role !== "admin") return bad(res, "Only the admin can add tasks", 403);

  const b = req.body || {};
  const title = cleanTitle(b.title, 200);
  if (!title) return bad(res, "Type the task name");

  let assigned = Number(b.assigned_to) || me;
  if (Number(m.is_default) === 1) assigned = me;
  const [mm] = await db.query(
    "SELECT 1 AS x FROM task_list_members WHERE list_id = ? AND user_id = ?",
    [lid, assigned]
  );
  if (!mm.length) return bad(res, "Pick a person from this list");

    const rp = readRepeat(b);
  if (rp.error) return bad(res, rp.error);
  const date = rp.type === "once"
    ? (String(b.due_date || "").trim() || todayIST())
    : nextRepeatDate(rp.type, rp.days, todayIST());
  if (!validDate(date)) return bad(res, "Pick a valid day");
  const time = String(b.due_time || "").trim();
  if (time && !validTime(time)) return bad(res, "Pick a valid time");
  const note = String(b.note || "").trim().slice(0, 2000);

  const remind = ["none", "now", "1h", "at"].indexOf(b.remind) >= 0 ? b.remind : "none";
  if (remind === "1h" || remind === "at") {
    const f = reminderFire(date, time, remind);
    if (f.error) return bad(res, f.error);
  }

  const [cnt] = await db.query("SELECT COUNT(*) AS n FROM tasks WHERE list_id = ?", [lid]);
  if (Number(cnt[0].n) >= MAX_TASKS) return bad(res, "This list is full");

  const now = Date.now();
  const [ins] = await db.query(
        "INSERT INTO tasks (list_id, title, assigned_to, due_date, due_time, due_ms, note, status, created_by, created_at, repeat_type, repeat_days) " +
    "VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?)",
    [lid, title, assigned, date, time || null, dueMs(date, time), note || null, me, now, rp.type, rp.days || null]
  );
  const tid = Number(ins.insertId);
  const t = { id: tid, title: title, assigned_to: assigned, due_date: date, due_time: time };

  if (remind !== "none") {
    const r = await makeReminder(t, remind, me, Number(m.is_default) === 1 ? "" : m.name);
    if (r.error) console.error("Reminder after add failed", r.error);
  }

  const actor = await nameOf(me);
  let text;
  if (assigned === me) {
    text = actor + " added " + q(title);
  } else {
    const who = await nameOf(assigned);
    text = actor + " added " + q(title) + " for " + who;
  }
  await logAct(lid, tid, me, assigned, text);
  emitList(lid, { by: me, text: assigned !== me ? actor + " gave you a task: " + q(title) : "" });
  res.json({ ok: true, id: tid });
}));

// Edit a task: name, day, time, note, or give it to someone else (admin)
router.put("/tasks/:id", wrap(async function (req, res) {
  const me = Number(req.user.id);
  const id = Number(req.params.id);
  const t = await getTaskFor(id, me);
  if (!t) return bad(res, "Task not found", 404);
  if (t.role !== "admin") return bad(res, "Only the admin can change tasks", 403);

  const b = req.body || {};
  const sets = [];
  const vals = [];
  const acts = [];
  const actor = await nameOf(me);

  if (b.title !== undefined) {
    const ti = cleanTitle(b.title, 200);
    if (!ti) return bad(res, "Type the task name");
    if (ti !== t.title) {
      sets.push("title = ?");
      vals.push(ti);
      acts.push(actor + " renamed " + q(t.title) + " to " + q(ti));
    }
  }

    let rpNew = null;
  let repChanged = false;
  if (b.repeat_type !== undefined) {
    rpNew = readRepeat(b);
    if (rpNew.error) return bad(res, rpNew.error);
    repChanged = rpNew.type !== String(t.repeat_type || "once") || rpNew.days !== String(t.repeat_days || "");
    if (repChanged) {
      sets.push("repeat_type = ?", "repeat_days = ?");
      vals.push(rpNew.type, rpNew.days || null);
      acts.push(actor + " changed the repeat of " + q(t.title));
    }
  }
  const effType = rpNew ? rpNew.type : String(t.repeat_type || "once");
  const effDays = rpNew ? rpNew.days : String(t.repeat_days || "");

  let newDate = String(t.due_date);
  let newTime = String(t.due_time || "");
  let dueChanged = false;
   if ((b.due_date !== undefined && effType === "once") || (repChanged && effType !== "once")) {
    const d = effType !== "once" ? nextRepeatDate(effType, effDays, todayIST()) : String(b.due_date).trim();
    if (!validDate(d)) return bad(res, "Pick a valid day");
    if (d !== newDate) { newDate = d; dueChanged = true; }
  }
  if (b.due_time !== undefined) {
    const tm = String(b.due_time).trim();
    if (tm && !validTime(tm)) return bad(res, "Pick a valid time");
    if (tm !== newTime) { newTime = tm; dueChanged = true; }
  }
  if (dueChanged) {
    sets.push("due_date = ?", "due_time = ?", "due_ms = ?");
    vals.push(newDate, newTime || null, dueMs(newDate, newTime));
    acts.push(actor + " changed the time of " + q(t.title));
  }

  if (b.note !== undefined) {
    const n = String(b.note || "").trim().slice(0, 2000);
    if (n !== String(t.note || "")) {
      sets.push("note = ?");
      vals.push(n || null);
      acts.push(actor + (String(t.note || "").trim() ? " updated the note on " : " added a note to ") + q(t.title));
    }
  }

  let reassigned = false;
  let newAssignee = Number(t.assigned_to);
  if (b.assigned_to !== undefined && Number(t.is_default) !== 1) {
    const a = Number(b.assigned_to);
    if (a && a !== Number(t.assigned_to)) {
      const [mm] = await db.query(
        "SELECT 1 AS x FROM task_list_members WHERE list_id = ? AND user_id = ?",
        [t.list_id, a]
      );
      if (!mm.length) return bad(res, "Pick a person from this list");
      sets.push("assigned_to = ?", "status = 'pending'", "cant_reason = NULL", "snooze_until = NULL", "done_at = NULL");
      vals.push(a);
      reassigned = true;
      newAssignee = a;
      const from = await nameOf(Number(t.assigned_to));
      const to = await nameOf(a);
      acts.push(actor + " gave " + q(t.title) + " from " + from + " to " + to);
    }
  }

  if (!sets.length) return res.json({ ok: true });
  vals.push(id);
  await db.query("UPDATE tasks SET " + sets.join(", ") + " WHERE id = ?", vals);

  if (dueChanged) {
    const now = Date.now();
    if (!newTime) {
      await db.query(
        "DELETE FROM task_reminders WHERE task_id = ? AND fired = 0 AND kind IN ('1h', 'at')",
        [id]
      );
    } else {
      const due = dueMs(newDate, newTime);
      await db.query("UPDATE task_reminders SET fire_ms = ? WHERE task_id = ? AND fired = 0 AND kind = 'at'", [due, id]);
      await db.query("UPDATE task_reminders SET fire_ms = ? WHERE task_id = ? AND fired = 0 AND kind = '1h'", [due - 3600000, id]);
      await db.query(
        "DELETE FROM task_reminders WHERE task_id = ? AND fired = 0 AND kind IN ('1h', 'at') AND fire_ms < ?",
        [id, now]
      );
    }
  }
  if (reassigned) {
    await db.query("UPDATE task_reminders SET answered = 1 WHERE task_id = ? AND fired = 1", [id]);
  }

  for (let i = 0; i < acts.length; i++) {
    await logAct(t.list_id, id, me, newAssignee, acts[i]);
  }
  emitList(t.list_id, {
    by: me,
    text: reassigned && newAssignee !== me ? actor + " gave you a task: " + q(t.title) : ""
  });
  res.json({ ok: true });
}));

// Delete a task (admin)
router.delete("/tasks/:id", wrap(async function (req, res) {
  const me = Number(req.user.id);
  const id = Number(req.params.id);
  const t = await getTaskFor(id, me);
  if (!t) return bad(res, "Task not found", 404);
  if (t.role !== "admin") return bad(res, "Only the admin can delete tasks", 403);
  await db.query("DELETE FROM task_reminders WHERE task_id = ?", [id]);
  await db.query("DELETE FROM tasks WHERE id = ?", [id]);
  const actor = await nameOf(me);
  await logAct(t.list_id, null, me, Number(t.assigned_to), actor + " deleted " + q(t.title));
  emitList(t.list_id, { by: me, text: "" });
  res.json({ ok: true });
}));

// Reply to a task: done, undo, snooze 1 hour, or can't do (with a reason)
router.post("/tasks/:id/status", wrap(async function (req, res) {
  const me = Number(req.user.id);
  const id = Number(req.params.id);
  const t = await getTaskFor(id, me);
  if (!t) return bad(res, "Task not found", 404);
  const admin = t.role === "admin";
  const mine = Number(t.assigned_to) === me;
  if (!admin && !mine) return bad(res, "Not allowed", 403);

  const b = req.body || {};
  const action = String(b.action || "");
  const now = Date.now();
  const actor = await nameOf(me);
  const forWho = mine ? "" : " (for " + (await nameOf(Number(t.assigned_to))) + ")";
  let text = "";
  let toast = "";

  if (action === "done") {
    await db.query(
      "UPDATE tasks SET status = 'done', done_at = ?, cant_reason = NULL, snooze_until = NULL WHERE id = ?",
      [now, id]
    );
    text = actor + " finished " + q(t.title) + forWho;
    toast = actor + " finished " + q(t.title);
  } else if (action === "undo") {
    await db.query(
      "UPDATE tasks SET status = 'pending', done_at = NULL, cant_reason = NULL, snooze_until = NULL WHERE id = ?",
      [id]
    );
    text = actor + " marked " + q(t.title) + " as not done" + forWho;
  } else if (action === "snooze") {
    if (t.status === "done") return bad(res, "This task is already done");
    await db.query(
      "UPDATE tasks SET status = 'snoozed', snooze_until = ?, cant_reason = NULL WHERE id = ?",
      [now + 3600000, id]
    );
    text = actor + " snoozed " + q(t.title) + " for 1 hour" + forWho;
    toast = actor + " snoozed " + q(t.title);
  } else if (action === "cant") {
    if (t.status === "done") return bad(res, "This task is already done");
    const reason = String(b.reason || "");
    if (CANT_REASONS.indexOf(reason) < 0) return bad(res, "Pick a reason");
    await db.query(
      "UPDATE tasks SET status = 'cant', cant_reason = ?, snooze_until = NULL WHERE id = ?",
      [reason, id]
    );
    text = actor + " can't do " + q(t.title) + ": " + reason + forWho;
    toast = actor + " can't do " + q(t.title) + ": " + reason;
  } else {
    return bad(res, "Invalid action");
  }

  await db.query("UPDATE task_reminders SET answered = 1 WHERE task_id = ? AND fired = 1", [id]);
  await logAct(t.list_id, id, me, Number(t.assigned_to), text);
  emitList(t.list_id, { by: me, text: toast });
  res.json({ ok: true });
}));

// Send a reminder for one task (admin): now, 1 hour before, or at the time
router.post("/tasks/:id/remind", wrap(async function (req, res) {
  const me = Number(req.user.id);
  const id = Number(req.params.id);
  const t = await getTaskFor(id, me);
  if (!t) return bad(res, "Task not found", 404);
  if (t.role !== "admin") return bad(res, "Only the admin can send reminders", 403);
  if (t.status === "done") return bad(res, "This task is already done");
  const kind = String((req.body && req.body.mode) || "");
  if (["now", "1h", "at"].indexOf(kind) < 0) return bad(res, "Pick when to remind");

  const r = await makeReminder(
    { id: id, title: t.title, assigned_to: t.assigned_to, due_date: t.due_date, due_time: t.due_time || "" },
    kind, me, Number(t.is_default) === 1 ? "" : t.list_name
  );
  if (r.error) return bad(res, r.error);

  const actor = await nameOf(me);
  const label = kind === "now" ? "sent a reminder for " : kind === "1h" ? "set a 1 hour before reminder for " : "set an at-the-time reminder for ";
  await logAct(t.list_id, id, me, Number(t.assigned_to), actor + " " + label + q(t.title));
  emitList(t.list_id, { by: me, text: "" });
  res.json({ ok: true, sent: !!r.sent });
}));

// Remind everyone who is late in this list (admin)
router.post("/lists/:id/remind-late", wrap(async function (req, res) {
  const me = Number(req.user.id);
  const lid = Number(req.params.id);
  const m = await getMember(lid, me);
  if (!m) return bad(res, "List not found", 404);
  if (m.role !== "admin") return bad(res, "Only the admin can send reminders", 403);
  const [rows] = await db.query(
    "SELECT t.id, t.title, t.assigned_to, t.due_date, t.due_time, l.name AS list_name " +
    "FROM tasks t JOIN task_lists l ON l.id = t.list_id " +
    "WHERE t.list_id = ? AND t.status = 'pending' AND t.due_ms IS NOT NULL AND t.due_ms < ? LIMIT 100",
    [lid, Date.now()]
  );
  if (!rows.length) return bad(res, "No late tasks");
  await remindMany(rows, me);
  const actor = await nameOf(me);
  await logAct(lid, null, me, null, actor + " reminded about " + rows.length + " late " + (rows.length === 1 ? "task" : "tasks"));
  emitList(lid, { by: me, text: "" });
  res.json({ ok: true, count: rows.length });
}));

// Remind one person about their open tasks (admin)
router.post("/lists/:id/remind-user", wrap(async function (req, res) {
  const me = Number(req.user.id);
  const lid = Number(req.params.id);
  const uid = Number(req.body && req.body.user_id);
  const m = await getMember(lid, me);
  if (!m) return bad(res, "List not found", 404);
  if (m.role !== "admin") return bad(res, "Only the admin can send reminders", 403);
  if (!uid) return bad(res, "Pick a person");
  const [rows] = await db.query(
    "SELECT t.id, t.title, t.assigned_to, t.due_date, t.due_time, l.name AS list_name " +
    "FROM tasks t JOIN task_lists l ON l.id = t.list_id " +
    "WHERE t.list_id = ? AND t.assigned_to = ? AND t.status IN ('pending', 'snoozed', 'cant') AND t.due_date <= ? LIMIT 30",
    [lid, uid, todayIST()]
  );
  if (!rows.length) return bad(res, "Nothing pending for this person today");
  await remindMany(rows, me);
  const actor = await nameOf(me);
  const who = await nameOf(uid);
  await logAct(lid, null, me, uid, actor + " reminded " + who);
  emitList(lid, { by: me, text: "" });
  res.json({ ok: true, count: rows.length });
}));

/* =====================================================
   PROGRESS and ACTIVITY
   ===================================================== */
router.get("/progress", wrap(async function (req, res) {
  const me = Number(req.user.id);
  await ensureDefault(me);
  const lid = Number(req.query.list_id) || 0;
  if (lid) {
    const m = await getMember(lid, me);
    if (!m) return bad(res, "List not found", 404);
  }
  const now = Date.now();
  const lateExpr = "t.status = 'pending' AND t.due_ms IS NOT NULL AND t.due_ms < ?";

  // My own tasks
  const [mine] = await db.query(
    "SELECT COUNT(*) AS total, COALESCE(SUM(t.status = 'done'), 0) AS done, " +
    "COALESCE(SUM(t.status <> 'done'), 0) AS notdone, COALESCE(SUM(" + lateExpr + "), 0) AS late " +
    "FROM tasks t JOIN task_list_members m ON m.list_id = t.list_id AND m.user_id = ? " +
    "WHERE t.assigned_to = ?" + (lid ? " AND t.list_id = ?" : ""),
    lid ? [now, me, me, lid] : [now, me, me]
  );

  // Progress of each list I am in
  const [byList] = await db.query(
    "SELECT l.id, l.name, l.label, COUNT(t.id) AS total, COALESCE(SUM(t.status = 'done'), 0) AS done " +
    "FROM task_lists l " +
    "JOIN task_list_members m ON m.list_id = l.id AND m.user_id = ? " +
    "LEFT JOIN tasks t ON t.list_id = l.id " +
    (lid ? "WHERE l.id = ? " : "") +
    "GROUP BY l.id, l.name, l.label, l.is_default " +
    "ORDER BY l.is_default DESC, l.id ASC",
    lid ? [me, lid] : [me]
  );

  // Who did how much (lists where I am the admin)
  const [people] = await db.query(
    "SELECT u.id, u.username, COUNT(t.id) AS total, COALESCE(SUM(t.status = 'done'), 0) AS done, " +
    "COALESCE(SUM(" + lateExpr + "), 0) AS late " +
    "FROM tasks t " +
    "JOIN task_list_members m ON m.list_id = t.list_id AND m.user_id = ? AND m.role = 'admin' " +
    "JOIN users u ON u.id = t.assigned_to " +
    (lid ? "WHERE t.list_id = ? " : "") +
    "GROUP BY u.id, u.username " +
    "ORDER BY done DESC, u.username ASC",
    lid ? [now, me, lid] : [now, me]
  );

  // Activity: the admin sees everything, a member sees only their own events
  const [act] = await db.query(
    "SELECT a.id, a.text, a.created_at, l.name AS list_name FROM task_activity a " +
    "JOIN task_list_members m ON m.list_id = a.list_id AND m.user_id = ? " +
    "JOIN task_lists l ON l.id = a.list_id " +
    "WHERE (m.role = 'admin' OR a.user_id = ? OR a.for_user = ?)" +
    (lid ? " AND a.list_id = ?" : "") +
    " ORDER BY a.id DESC LIMIT 60",
    lid ? [me, me, me, lid] : [me, me, me]
  );

  const mm = mine[0];
  res.json({
    mine: {
      total: Number(mm.total),
      done: Number(mm.done),
      notdone: Number(mm.notdone),
      late: Number(mm.late)
    },
    by_list: byList.map(function (r) {
      return { id: Number(r.id), name: String(r.name), label: String(r.label), total: Number(r.total), done: Number(r.done) };
    }),
    people: people.map(function (r) {
      return { id: Number(r.id), name: String(r.username), total: Number(r.total), done: Number(r.done), late: Number(r.late) };
    }),
    activity: act.map(function (r) {
      return { id: Number(r.id), text: String(r.text), at: Number(r.created_at), list: String(r.list_name) };
    })
  });
}));

module.exports = router;
