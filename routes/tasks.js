"use strict";
// routes/tasks.js
// Tasks feature: lists (groups), members, tasks, reminders, alerts, progress, activity.
const express = require("express");
const jwt = require("jsonwebtoken");
const db = require("../db");
const pushRoutes = require("./push");

const router = express.Router();

// server.js gives us the live connection (Socket.io) with router.setIo(io)
let io = null;
router.setIo = function (x) { io = x; };

const IST_MS = 330 * 60000; // India time = UTC + 5:30
const CANT_REASONS = ["Waiting on someone", "Need help", "Too busy"];
const REMIND_KINDS = ["now", "1h", "at"];
const MAX_LISTS = 30;
const MAX_MEMBERS = 50;
const MAX_TASKS = 500;
const MAX_STEPS = 20;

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
    if (action !== "done" && action !== "snooze" && action !== "ok") return bad(res, "Invalid action");
  if (action === "ok") {
    await db.query("UPDATE task_reminders SET answered = 1 WHERE task_id = ? AND fired = 1", [id]);
    emitIds([me], {});
    return res.json({ ok: true });
  }

  const [r] = await db.query(
    "SELECT t.id, t.list_id, t.title, t.status, l.admin_user_id AS admin_id, l.is_default " +
    "FROM tasks t JOIN task_lists l ON l.id = t.list_id WHERE t.id = ? AND t.assigned_to = ?",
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
    await alertAdmin(t, me, "\u2705", text);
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
  if (action === "snooze") await alertAdmin(t, me, "\u23F0", text);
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
    // Alerts page (one row per alert per person)
    await db.query(
      "CREATE TABLE IF NOT EXISTS task_alerts (" +
      "id INT AUTO_INCREMENT PRIMARY KEY, " +
      "user_id INT NOT NULL, " +
      "list_id INT NULL, " +
      "task_id INT NULL, " +
      "icon VARCHAR(8) NOT NULL, " +
      "text VARCHAR(300) NOT NULL, " +
      "read_flag TINYINT NOT NULL DEFAULT 0, " +
      "created_at BIGINT NOT NULL, " +
      "INDEX (user_id, id), " +
      "INDEX (task_id))"
    );
    // Columns added later (each one is added only the first time)
    try { await db.query("ALTER TABLE tasks ADD COLUMN repeat_type VARCHAR(10) NOT NULL DEFAULT 'once'"); } catch (e) {}
    try { await db.query("ALTER TABLE tasks ADD COLUMN repeat_days VARCHAR(20) NULL"); } catch (e) {}
    try { await db.query("ALTER TABLE tasks ADD COLUMN priority VARCHAR(1) NOT NULL DEFAULT 'm'"); } catch (e) {}
    try { await db.query("ALTER TABLE tasks ADD COLUMN important TINYINT NOT NULL DEFAULT 0"); } catch (e) {}
    try { await db.query("ALTER TABLE tasks ADD COLUMN batch_id VARCHAR(20) NULL"); } catch (e) {}
    try { await db.query("ALTER TABLE tasks ADD COLUMN steps TEXT NULL"); } catch (e) {}
    try { await db.query("ALTER TABLE task_lists ADD COLUMN description VARCHAR(200) NULL"); } catch (e) {}
    try {
      await db.query("ALTER TABLE tasks ADD COLUMN late_alerted TINYINT NOT NULL DEFAULT 0");
      // First time only: tasks that are already late do not send an old "overdue" alert
      await db.query("UPDATE tasks SET late_alerted = 1 WHERE status = 'pending' AND due_ms IS NOT NULL AND due_ms < ?", [Date.now()]);
    } catch (e) {}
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

// Group label: any word the person likes, up to 10 letters
function cleanLabel(v) {
  return cleanTitle(v, 10) || "Personal";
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

// Reminders chosen on the form: any of now, 1h, at
function cleanRems(b) {
  let list = b.reminders;
  if (!Array.isArray(list)) list = b.remind && b.remind !== "none" ? [b.remind] : [];
  const out = [];
  list.forEach(function (x) {
    x = String(x);
    if (REMIND_KINDS.indexOf(x) >= 0 && out.indexOf(x) < 0) out.push(x);
  });
  return out;
}

// Steps (small checklist inside a task). Saved in tasks.steps as JSON: [{"t":"Book hotel","d":0}]
function parseSteps(v) {
  try {
    const a = JSON.parse(String(v || "[]"));
    if (!Array.isArray(a)) return [];
    return a.map(function (x) { return { t: String(x && x.t || "").slice(0, 100), d: x && Number(x.d) === 1 ? 1 : 0 }; })
      .filter(function (x) { return x.t; }).slice(0, MAX_STEPS);
  } catch (e) {
    return [];
  }
}

function cleanSteps(v) {
  const out = [];
  (Array.isArray(v) ? v : []).forEach(function (x) {
    const t = cleanTitle(x && x.t, 100);
    if (t && out.length < MAX_STEPS) out.push({ t: t, d: x && Number(x.d) === 1 ? 1 : 0 });
  });
  return out;
}

function stepsJson(a) {
  return a.length ? JSON.stringify(a) : null;
}

function resetSteps(v) {
  return stepsJson(parseSteps(v).map(function (x) { return { t: x.t, d: 0 }; }));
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

// One alert for one person (shows on the Alerts page)
async function addAlert(uid, listId, taskId, icon, text) {
  try {
    uid = Number(uid);
    if (!uid) return;
    await db.query(
      "INSERT INTO task_alerts (user_id, list_id, task_id, icon, text, read_flag, created_at) VALUES (?, ?, ?, ?, ?, 0, ?)",
      [uid, listId || null, taskId || null, icon, String(text).slice(0, 300), Date.now()]
    );
    await db.query("DELETE FROM task_alerts WHERE user_id = ? AND created_at < ?", [uid, Date.now() - 60 * 86400000]);
  } catch (e) {
    console.error("Alert failed", e);
  }
}

// Tell the admin of a group (if it is not the person who did it)
async function alertAdmin(t, actorId, icon, text) {
  if (Number(t.is_default) === 1) return;
  const adminId = Number(t.admin_id);
  if (!adminId || adminId === Number(actorId)) return;
  await addAlert(adminId, t.list_id, t.id, icon, text);
}

// Alert the task's person and the admin (not the one who did it)
async function alertChange(t, actorId, assignee, icon, text) {
  if (Number(assignee) !== Number(actorId)) await addAlert(assignee, t.list_id, t.id, icon, text);
  if (Number(t.admin_id) !== Number(assignee)) await alertAdmin(t, actorId, icon, text);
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
    "SELECT l.id, l.name, l.label, l.description, l.admin_user_id, l.is_default, m.role " +
    "FROM task_lists l JOIN task_list_members m ON m.list_id = l.id AND m.user_id = ? " +
    "WHERE l.id = ?",
    [uid, listId]
  );
  return r.length ? r[0] : null;
}

// A task, only if I am a member of its list
async function getTaskFor(taskId, uid) {
  const [r] = await db.query(
    "SELECT t.*, m.role, l.name AS list_name, l.is_default, l.admin_user_id AS admin_id FROM tasks t " +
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

// Task columns. The first "?" is "now" (for Late). TASK_FROM has one "?" (me).
const TASK_COLS =
  "t.id, t.list_id, t.title, t.assigned_to, u.username AS assigned_name, t.due_date, t.due_time, " +
  "t.due_ms, t.note, t.status, t.cant_reason, t.snooze_until, t.done_at, t.created_by, " +
  "t.repeat_type, t.repeat_days, t.priority, t.important, t.steps, t.batch_id, " +
  "l.name AS list_name, l.label AS list_label, l.is_default, m.role, " +
  "(t.status = 'pending' AND t.due_ms IS NOT NULL AND t.due_ms < ?) AS late, " +
  "EXISTS (SELECT 1 FROM task_reminders r WHERE r.task_id = t.id AND r.fired = 1 AND r.answered = 0) AS card, " +
  "(SELECT GROUP_CONCAT(DISTINCT r2.kind) FROM task_reminders r2 " +
  "WHERE r2.task_id = t.id AND r2.fired = 0 AND r2.kind IN ('1h', 'at')) AS rems";

const TASK_FROM =
  " FROM tasks t " +
  "JOIN task_lists l ON l.id = t.list_id " +
  "JOIN task_list_members m ON m.list_id = t.list_id AND m.user_id = ? " +
  "LEFT JOIN users u ON u.id = t.assigned_to ";

function shape(r) {
  const status = String(r.status);
  const pr = String(r.priority || "m");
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
    priority: ["h", "m", "l"].indexOf(pr) >= 0 ? pr : "m",
    important: Number(r.important) === 1,
    steps: parseSteps(r.steps),
    batch_id: r.batch_id ? String(r.batch_id) : "",
    reminders: r.rems ? String(r.rems).split(",") : [],
    list_name: r.list_name ? String(r.list_name) : "",
    list_label: r.list_label ? String(r.list_label) : "",
    is_default: Number(r.is_default) === 1,
    role: String(r.role || "member")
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
    "SELECT id, repeat_type, repeat_days, due_time, steps FROM tasks " +
    "WHERE repeat_type <> 'once' AND status = 'done' AND done_at IS NOT NULL AND done_at < ? LIMIT 200",
    [startToday]
  );
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    try {
      const next = nextRepeatDate(r.repeat_type, r.repeat_days, today);
      await db.query(
        "UPDATE tasks SET status = 'pending', done_at = NULL, cant_reason = NULL, snooze_until = NULL, " +
        "late_alerted = 0, steps = ?, due_date = ?, due_ms = ? WHERE id = ? AND status = 'done'",
        [resetSteps(r.steps), next, dueMs(next, r.due_time), r.id]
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
// rows need: id, list_id, title, due_time. One notification + one alert per task.
async function pushTasks(uid, rows, listName) {
  try {
    if (!rows.length) return;
    for (let i = 0; i < rows.length; i++) {
      const t = rows[i];
      await addAlert(uid, t.list_id, t.id, "\u23F0",
        "Reminder: " + q(t.title) + (t.due_time ? " at " + time12(t.due_time) : "") + (listName ? " (" + listName + ")" : ""));
    }
    if (!pushRoutes.notifyReminder) return;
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
      taskId: rows.length === 1 ? String(rows[0].id) : "",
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

// Make a reminder for one task. t needs: id, list_id, assigned_to, due_date, due_time, title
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
          "UPDATE tasks SET status = 'pending', snooze_until = NULL, late_alerted = 0 WHERE id = ? AND status = 'snoozed' AND snooze_until <= ?",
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

    // 3. Tasks that just became late: one "overdue" alert (to the person and the admin)
    const [od] = await db.query(
      "SELECT t.id, t.list_id, t.title, t.assigned_to, l.name AS list_name, l.is_default, l.admin_user_id " +
      "FROM tasks t JOIN task_lists l ON l.id = t.list_id " +
      "WHERE t.status = 'pending' AND t.late_alerted = 0 AND t.due_ms IS NOT NULL AND t.due_ms < ? LIMIT 50",
      [now]
    );
    for (let z = 0; z < od.length; z++) {
      try {
        const o = od[z];
        const [claim3] = await db.query(
          "UPDATE tasks SET late_alerted = 1 WHERE id = ? AND late_alerted = 0 AND status = 'pending'",
          [o.id]
        );
        if (!claim3.affectedRows) continue;
        const isDef = Number(o.is_default) === 1;
        await addAlert(o.assigned_to, o.list_id, o.id, "\uD83D\uDD34",
          q(o.title) + " is overdue" + (isDef ? "" : " (" + o.list_name + ")"));
        if (!isDef && Number(o.admin_user_id) !== Number(o.assigned_to)) {
          const who = await nameOf(Number(o.assigned_to));
          await addAlert(o.admin_user_id, o.list_id, o.id, "\uD83D\uDD34",
            who + "'s task " + q(o.title) + " is overdue (" + o.list_name + ")");
        }
        emitList(o.list_id, {});
      } catch (e) {
        console.error("Overdue alert failed", e);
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
    "SELECT l.id, l.name, l.label, l.description, l.admin_user_id, l.is_default, m.role, au.username AS admin_name, " +
    "(SELECT COUNT(*) FROM task_list_members x WHERE x.list_id = l.id) AS member_count, " +
    "(SELECT COUNT(*) FROM tasks t WHERE t.list_id = l.id) AS total, " +
    "(SELECT COUNT(*) FROM tasks t WHERE t.list_id = l.id AND t.status = 'done') AS done, " +
    "(SELECT COUNT(*) FROM tasks t WHERE t.list_id = l.id AND t.assigned_to = ?) AS my_total, " +
    "(SELECT COUNT(*) FROM tasks t WHERE t.list_id = l.id AND t.assigned_to = ? AND t.status = 'done') AS my_done, " +
        "(SELECT MAX(t.done_at) FROM tasks t WHERE t.list_id = l.id AND t.status = 'done') AS last_done, " +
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
        description: String(r.description || ""),
        role: String(r.role),
        is_default: Number(r.is_default) === 1,
        admin_id: Number(r.admin_user_id),
        admin_name: String(r.admin_name || ""),
        member_count: Number(r.member_count),
        total: Number(r.total),
        done: Number(r.done),
        my_total: Number(r.my_total),
        my_done: Number(r.my_done),
                last_done: Number(r.last_done || 0),
        late: Number(r.late)
      };
    })
  });
}));

/* =====================================================
   MY TASKS: personal tasks + tasks given to me in groups
   ===================================================== */
router.get("/mine", wrap(async function (req, res) {
  const me = Number(req.user.id);
  await ensureDefault(me);
  const [rows] = await db.query(
    "SELECT " + TASK_COLS + TASK_FROM + "WHERE t.assigned_to = ?" + ORDER_TASKS,
    [Date.now(), me, me]
  );
  const tasks = rows.map(shape);
  const done = tasks.filter(function (t) { return t.status === "done"; }).length;
  res.json({ total: tasks.length, done: done, tasks: tasks });
}));

/* =====================================================
   TODAY: my tasks for today and late ones (kept for older pages)
   ===================================================== */
router.get("/today", wrap(async function (req, res) {
  const me = Number(req.user.id);
  await ensureDefault(me);
  const today = todayIST();
  const [rows] = await db.query(
    "SELECT " + TASK_COLS + TASK_FROM +
    "WHERE t.assigned_to = ? AND (t.due_date = ? OR (t.due_date < ? AND t.status <> 'done'))" + ORDER_TASKS,
    [Date.now(), me, me, today, today]
  );
  const tasks = rows.map(shape);
  const done = tasks.filter(function (t) { return t.status === "done"; }).length;
  res.json({ today: today, total: tasks.length, done: done, tasks: tasks });
}));

/* =====================================================
   LISTS (groups)
   ===================================================== */
// Create a group
router.post("/lists", wrap(async function (req, res) {
  const me = Number(req.user.id);
  const b = req.body || {};
  const name = cleanTitle(b.name, 40);
  if (!name) return bad(res, "Type a list name");
  const label = cleanLabel(b.label);
  const desc = cleanTitle(b.description, 200);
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
    "INSERT INTO task_lists (name, label, description, admin_user_id, is_default, default_for, created_at) VALUES (?, ?, ?, ?, 0, NULL, ?)",
    [name, label, desc || null, me, now]
  );
  const lid = Number(ins.insertId);
  const rows = [[lid, me, "admin", now]].concat(ids.map(function (x) { return [lid, x, "member", now]; }));
  await db.query("INSERT INTO task_list_members (list_id, user_id, role, added_at) VALUES ?", [rows]);

  const actor = await nameOf(me);
  await logAct(lid, null, me, null,
    actor + " created the list" + (ids.length ? " and added " + ids.length + (ids.length === 1 ? " person" : " people") : ""));
  for (let i = 0; i < ids.length; i++) {
    await addAlert(ids[i], lid, null, "\uD83D\uDC65", actor + " added you to \"" + name + "\"");
  }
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

  // Admin and members both see every task (members can only change their own)
  const [rows] = await db.query(
    "SELECT " + TASK_COLS + TASK_FROM + "WHERE t.list_id = ?" + ORDER_TASKS,
    [now, me, lid]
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
  } else {
    // Members only see names (no one else's numbers)
    const [ms2] = await db.query(
      "SELECT m.user_id, u.username, m.role FROM task_list_members m JOIN users u ON u.id = m.user_id " +
      "WHERE m.list_id = ? ORDER BY (m.role = 'admin') DESC, u.username ASC",
      [lid]
    );
    members = ms2.map(function (r) {
      return { user_id: Number(r.user_id), name: String(r.username), role: String(r.role) };
    });
  }

  res.json({
    list: {
      id: Number(m.id),
      name: String(m.name),
      label: String(m.label),
      description: String(m.description || ""),
      role: String(m.role),
      is_default: Number(m.is_default) === 1,
      admin_id: Number(m.admin_user_id),
      admin_name: await nameOf(Number(m.admin_user_id))
    },
    total: Number(tot[0].total),
    done: Number(tot[0].done),
    tasks: rows.map(shape),
    members: members
  });
}));

// Rename a list, change its label or description (admin)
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
  const label = b.label !== undefined ? cleanLabel(b.label) : m.label;
  const desc = b.description !== undefined ? cleanTitle(b.description, 200) : String(m.description || "");
  await db.query("UPDATE task_lists SET name = ?, label = ?, description = ? WHERE id = ?", [name, label, desc || null, lid]);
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
// Reopen a finished group: all its done tasks go back to pending (admin)
router.post("/lists/:id/reopen", wrap(async function (req, res) {
  const me = Number(req.user.id);
  const lid = Number(req.params.id);
  const m = await getMember(lid, me);
  if (!m) return bad(res, "List not found", 404);
  if (m.role !== "admin") return bad(res, "Only the admin can reopen the list", 403);
  const td = todayIST();
  await db.query(
    "UPDATE tasks SET due_date = ?, due_time = NULL, due_ms = ? " +
    "WHERE list_id = ? AND status = 'done' AND repeat_type = 'once' AND due_date < ?",
    [td, dueMs(td, ""), lid, td]
  );
  await db.query(
    "UPDATE tasks SET status = 'pending', done_at = NULL, cant_reason = NULL, snooze_until = NULL, late_alerted = 0 " +
    "WHERE list_id = ? AND status = 'done'",
    [lid]
  );
  const actor = await nameOf(me);
  await logAct(lid, null, me, null, actor + " reopened the group");
  const [mem] = await db.query("SELECT user_id FROM task_list_members WHERE list_id = ? AND user_id <> ?", [lid, me]);
  for (let i = 0; i < mem.length; i++) {
    await addAlert(mem[i].user_id, lid, null, "\uD83D\uDD01", actor + " reopened \"" + m.name + "\"");
  }
  emitList(lid, { by: me, text: actor + " reopened \"" + m.name + "\"" });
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
  for (let i = 0; i < fresh.length; i++) {
    await addAlert(fresh[i], lid, null, "\uD83D\uDC65", actor + " added you to \"" + m.name + "\"");
  }
  emitList(lid, { by: me, text: actor + " added you to \"" + m.name + "\"" });
  res.json({ ok: true, added: fresh.length });
}));

// When someone leaves or is removed, their open tasks go back to the admin
async function takeBackTasks(lid, uid, adminId) {
  await db.query(
    "UPDATE tasks SET assigned_to = ?, status = 'pending', cant_reason = NULL, snooze_until = NULL, late_alerted = 0 " +
    "WHERE list_id = ? AND assigned_to = ? AND status <> 'done'",
    [adminId, lid, uid]
  );
  await db.query(
    "UPDATE tasks SET assigned_to = ? WHERE list_id = ? AND assigned_to = ?",
    [adminId, lid, uid]
  );
  // Steps start again for the admin
  const [open] = await db.query(
    "SELECT id, steps FROM tasks WHERE list_id = ? AND assigned_to = ? AND status <> 'done' AND steps IS NOT NULL",
    [lid, adminId]
  );
  for (let i = 0; i < open.length; i++) {
    const st = parseSteps(open[i].steps);
    if (st.some(function (x) { return x.d === 1; })) {
      await db.query("UPDATE tasks SET steps = ? WHERE id = ?", [resetSteps(open[i].steps), open[i].id]);
    }
  }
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
  await addAlert(m.admin_user_id, lid, null, "\uD83D\uDC4B", actor + " left \"" + m.name + "\"");
  emitList(lid, { by: me, text: actor + " left \"" + m.name + "\"" }, [me]);
  res.json({ ok: true });
}));

/* =====================================================
   TASKS
   ===================================================== */
// Add a task (admin). "people" can be one person, a few, or everyone: each gets their own task row.
router.post("/lists/:id/tasks", wrap(async function (req, res) {
  const me = Number(req.user.id);
  const lid = Number(req.params.id);
  const m = await getMember(lid, me);
  if (!m) return bad(res, "List not found", 404);
  if (m.role !== "admin") return bad(res, "Only the admin can add tasks", 403);

  const b = req.body || {};
  const title = cleanTitle(b.title, 200);
  if (!title) return bad(res, "Type the task name");

  let people = uniqIds(Array.isArray(b.people) && b.people.length ? b.people : (b.assigned_to ? [b.assigned_to] : [me]));
  if (Number(m.is_default) === 1) people = [me];
  if (!people.length) return bad(res, "Pick at least one person");
  const [mm] = await db.query(
    "SELECT user_id FROM task_list_members WHERE list_id = ? AND user_id IN (?)",
    [lid, people]
  );
  if (mm.length !== people.length) return bad(res, "Pick people from this list");

  const rp = readRepeat(b);
  if (rp.error) return bad(res, rp.error);
  const date = rp.type === "once"
    ? (String(b.due_date || "").trim() || todayIST())
    : nextRepeatDate(rp.type, rp.days, todayIST());
  if (!validDate(date)) return bad(res, "Pick a valid day");
  const time = String(b.due_time || "").trim();
  if (time && !validTime(time)) return bad(res, "Pick a valid time");
  const note = String(b.note || "").trim().slice(0, 2000);
  const priority = ["h", "m", "l"].indexOf(b.priority) >= 0 ? b.priority : "m";
  const important = b.important ? 1 : 0;
  // New task: every step starts unticked
  const stepsNew = stepsJson(cleanSteps(b.steps).map(function (x) { return { t: x.t, d: 0 }; }));

  const rems = cleanRems(b);
  for (let i = 0; i < rems.length; i++) {
    if (rems[i] === "now") continue;
    const f = reminderFire(date, time, rems[i]);
    if (f.error) return bad(res, f.error);
  }

  const [cnt] = await db.query("SELECT COUNT(*) AS n FROM tasks WHERE list_id = ?", [lid]);
  if (Number(cnt[0].n) + people.length > MAX_TASKS) return bad(res, "This list is full");

  const now = Date.now();
  const batch = people.length > 1 ? now.toString(36) + Math.floor(Math.random() * 46656).toString(36) : null;
  const isDef = Number(m.is_default) === 1;
  const actor = await nameOf(me);
  const ids = [];

  for (let p = 0; p < people.length; p++) {
    const who = people[p];
    const [ins] = await db.query(
      "INSERT INTO tasks (list_id, title, assigned_to, due_date, due_time, due_ms, note, status, created_by, created_at, " +
      "repeat_type, repeat_days, priority, important, batch_id, steps) " +
      "VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?)",
      [lid, title, who, date, time || null, dueMs(date, time), note || null, me, now,
        rp.type, rp.days || null, priority, important, batch, stepsNew]
    );
    const tid = Number(ins.insertId);
    ids.push(tid);
    const t = { id: tid, list_id: lid, title: title, assigned_to: who, due_date: date, due_time: time };

    for (let r = 0; r < rems.length; r++) {
      const out = await makeReminder(t, rems[r], me, isDef ? "" : m.name);
      if (out.error) console.error("Reminder after add failed", out.error);
    }

    let text;
    if (who === me) {
      text = actor + " added " + q(title);
    } else {
      text = actor + " added " + q(title) + " for " + (await nameOf(who));
      await addAlert(who, lid, tid, "\uD83D\uDCCC", actor + " assigned you: " + q(title) + (isDef ? "" : " (" + m.name + ")"));
    }
    await logAct(lid, tid, me, who, text);
  }

  const others = people.filter(function (x) { return x !== me; });
  if (others.length) emitIds(others, { by: me, list_id: lid, text: actor + " gave you a task: " + q(title) });
  emitList(lid, { by: me, text: "" });
  res.json({ ok: true, id: ids[0], ids: ids });
}));

// Edit a task: name, day, time, note, priority, importance, reminders, or give it to someone else (admin)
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

  if (b.priority !== undefined) {
    const pr = ["h", "m", "l"].indexOf(b.priority) >= 0 ? b.priority : "m";
    if (pr !== String(t.priority || "m")) {
      sets.push("priority = ?");
      vals.push(pr);
      acts.push(actor + " changed the priority of " + q(t.title));
    }
  }
  if (b.important !== undefined) {
    const im = b.important ? 1 : 0;
    if (im !== Number(t.important)) {
      sets.push("important = ?");
      vals.push(im);
      acts.push(actor + (im ? " marked " : " unmarked ") + q(t.title) + " as important");
    }
  }

  // Steps: keep a tick only if the same step is still in the same place
  let stepsEdited = false;
  let stepsFinal = t.steps;
  if (b.steps !== undefined) {
    const old = parseSteps(t.steps);
    const fresh = cleanSteps(b.steps).map(function (x, i) {
      return { t: x.t, d: old[i] && old[i].t === x.t && old[i].d === 1 ? 1 : 0 };
    });
    if (JSON.stringify(fresh) !== JSON.stringify(old)) {
      sets.push("steps = ?");
      vals.push(stepsJson(fresh));
      stepsEdited = true;
      stepsFinal = stepsJson(fresh);
      acts.push(actor + " changed the steps of " + q(t.title));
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
    sets.push("due_date = ?", "due_time = ?", "due_ms = ?", "late_alerted = 0");
    vals.push(newDate, newTime || null, dueMs(newDate, newTime));
    acts.push(actor + " changed the time of " + q(t.title));
  }

  // Reminders: the list sent from the form replaces the old 1h / at reminders
  let rems = null;
  if (b.reminders !== undefined) {
    rems = cleanRems(b);
    for (let i = 0; i < rems.length; i++) {
      if (rems[i] === "now") continue;
      const f = reminderFire(newDate, newTime, rems[i]);
      if (f.error) return bad(res, f.error);
    }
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
      sets.push("assigned_to = ?", "status = 'pending'", "cant_reason = NULL", "snooze_until = NULL", "done_at = NULL", "late_alerted = 0");
      vals.push(a);
      reassigned = true;
      newAssignee = a;
      const from = await nameOf(Number(t.assigned_to));
      const to = await nameOf(a);
      acts.push(actor + " gave " + q(t.title) + " from " + from + " to " + to);
    }
  }

  if (sets.length) {
    vals.push(id);
    await db.query("UPDATE tasks SET " + sets.join(", ") + " WHERE id = ?", vals);
  }
  // Given to someone else: their steps start again
  if (reassigned) {
    await db.query("UPDATE tasks SET steps = ? WHERE id = ?", [resetSteps(stepsFinal), id]);
  }

  const listName = Number(t.is_default) === 1 ? "" : t.list_name;
  const asRow = { id: id, list_id: t.list_id, title: t.title, assigned_to: newAssignee, due_date: newDate, due_time: newTime };
  if (sets.length && b.title !== undefined) asRow.title = cleanTitle(b.title, 200) || t.title;

  if (rems) {
    await db.query("DELETE FROM task_reminders WHERE task_id = ? AND fired = 0 AND kind IN ('1h', 'at')", [id]);
    for (let r = 0; r < rems.length; r++) {
      const out = await makeReminder(asRow, rems[r], me, listName);
      if (out.error) console.error("Reminder after edit failed", out.error);
    }
    if (rems.length) acts.push(actor + " set reminders for " + q(asRow.title));
  } else if (dueChanged) {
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
    if (newAssignee !== me) {
      await addAlert(newAssignee, t.list_id, id, "\uD83D\uDCCC",
        actor + " assigned you: " + q(asRow.title) + (listName ? " (" + listName + ")" : ""));
    }
  }

  for (let i = 0; i < acts.length; i++) {
     await logAct(t.list_id, id, me, newAssignee, acts[i]);
  }
  if (acts.length && !reassigned) await alertChange(t, me, newAssignee, "\u270F\uFE0F", acts[0]);
  emitList(t.list_id, {
    by: me,
    text: reassigned && newAssignee !== me ? actor + " gave you a task: " + q(t.title) : ""
  });
  res.json({ ok: true });
}));

// Tick or untick one step (only the person the task is for)
router.post("/tasks/:id/step", wrap(async function (req, res) {
  const me = Number(req.user.id);
  const id = Number(req.params.id);
  const t = await getTaskFor(id, me);
  if (!t) return bad(res, "Task not found", 404);
  if (Number(t.assigned_to) !== me) return bad(res, "Only the person this task is for can tick steps", 403);
  const b = req.body || {};
  const i = Number(b.i);
  const steps = parseSteps(t.steps);
  if (!Number.isInteger(i) || i < 0 || i >= steps.length) return bad(res, "Step not found", 404);
  steps[i].d = b.done ? 1 : 0;
  await db.query("UPDATE tasks SET steps = ? WHERE id = ?", [stepsJson(steps), id]);
  if (b.done) await alertAdmin(t, me, "\u2611", (await nameOf(me)) + " ticked a step in " + q(t.title));
  emitList(t.list_id, { by: me, text: "" });
  res.json({ ok: true });
}));

// Add, edit or delete steps (the person the task is for, or the admin)
router.post("/tasks/:id/steps", wrap(async function (req, res) {
  const me = Number(req.user.id);
  const id = Number(req.params.id);
  const t = await getTaskFor(id, me);
  if (!t) return bad(res, "Task not found", 404);
  const admin = t.role === "admin";
  const mine = Number(t.assigned_to) === me;
  if (!admin && !mine) return bad(res, "Only the person this task is for or the admin can change steps", 403);
  if (t.status === "done") return bad(res, "Reopen the task to change its steps");

  const list = req.body && req.body.steps;
  if (!Array.isArray(list)) return bad(res, "Invalid steps");
  if (list.length > MAX_STEPS) return bad(res, "You can add up to " + MAX_STEPS + " steps");

  // A tick stays only if the same step text was ticked before (a new or renamed step starts unticked)
  const old = parseSteps(t.steps);
  const ticked = old.filter(function (x) { return x.d === 1; }).map(function (x) { return x.t; });
  const fresh = cleanSteps(list).map(function (x) {
    const k = ticked.indexOf(x.t);
    if (k >= 0) {
      ticked.splice(k, 1);
      return { t: x.t, d: 1 };
    }
    return { t: x.t, d: 0 };
  });
  if (JSON.stringify(fresh) === JSON.stringify(old)) return res.json({ ok: true });

  await db.query("UPDATE tasks SET steps = ? WHERE id = ?", [stepsJson(fresh), id]);
  const actor = await nameOf(me);
  const forWho = mine ? "" : " (for " + (await nameOf(Number(t.assigned_to))) + ")";
  await logAct(t.list_id, id, me, Number(t.assigned_to), actor + " changed the steps of " + q(t.title) + forWho);
  await alertChange(t, me, t.assigned_to, "\u2611", actor + " changed the steps of " + q(t.title));
  emitList(t.list_id, { by: me, text: "" });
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
  await alertChange({ id: null, list_id: t.list_id, is_default: t.is_default, admin_id: t.admin_id },
    me, t.assigned_to, "\uD83D\uDDD1", actor + " deleted " + q(t.title));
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
  if (action === "ok") {
    await db.query("UPDATE task_reminders SET answered = 1 WHERE task_id = ? AND fired = 1", [id]);
    emitList(t.list_id, { by: me, text: "" });
    return res.json({ ok: true });
  }
  let text = "";
  let toast = "";

  if (action === "done") {
    await db.query(
      "UPDATE tasks SET status = 'done', done_at = ?, cant_reason = NULL, snooze_until = NULL WHERE id = ?",
      [now, id]
    );
    text = actor + " finished " + q(t.title) + forWho;
    toast = actor + " finished " + q(t.title);
    await alertAdmin(t, me, "\u2705", actor + " finished " + q(t.title) + " (" + t.list_name + ")");
  } else if (action === "undo") {
    let sets = "status = 'pending', done_at = NULL, cant_reason = NULL, snooze_until = NULL, late_alerted = 0";
    const vals = [];
    const td = todayIST();
    if (String(t.repeat_type || "once") === "once" && String(t.due_date) < td) {
      let tm = t.due_time ? String(t.due_time) : "";
      if (tm && dueMs(td, tm) < now) tm = "";
      sets += ", due_date = ?, due_time = ?, due_ms = ?";
      vals.push(td, tm || null, dueMs(td, tm));
    }
    vals.push(id);
    await db.query("UPDATE tasks SET " + sets + " WHERE id = ?", vals);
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
    await alertAdmin(t, me, "\uD83D\uDEAB", actor + " can't do " + q(t.title) + ": " + reason + " (" + t.list_name + ")");
  } else {
    return bad(res, "Invalid action");
  }

  await db.query("UPDATE task_reminders SET answered = 1 WHERE task_id = ? AND fired = 1", [id]);
   await logAct(t.list_id, id, me, Number(t.assigned_to), text);
  if (action === "snooze" || action === "undo") await alertChange(t, me, t.assigned_to, "\u23F0", text);
  else if (!mine) await addAlert(t.assigned_to, t.list_id, null, "\u2705", text);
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
  if (REMIND_KINDS.indexOf(kind) < 0) return bad(res, "Pick when to remind");

  const r = await makeReminder(
    { id: id, list_id: t.list_id, title: t.title, assigned_to: t.assigned_to, due_date: t.due_date, due_time: t.due_time || "" },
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
    "SELECT t.id, t.list_id, t.title, t.assigned_to, t.due_date, t.due_time, l.name AS list_name " +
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
    "SELECT t.id, t.list_id, t.title, t.assigned_to, t.due_date, t.due_time, l.name AS list_name " +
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
   ALERTS
   ===================================================== */
// Unread = not read yet, and the task is not already finished by me or deleted
async function unreadCount(me) {
  const [r] = await db.query(
    "SELECT COUNT(*) AS n FROM task_alerts a LEFT JOIN tasks t ON t.id = a.task_id " +
    "WHERE a.user_id = ? AND a.read_flag = 0 AND " +
    "(a.task_id IS NULL OR (t.id IS NOT NULL AND NOT (t.assigned_to = a.user_id AND t.status = 'done')))",
    [me]
  );
  return Number(r[0].n);
}

router.get("/alerts/count", wrap(async function (req, res) {
  res.json({ unread: await unreadCount(Number(req.user.id)) });
}));

router.get("/alerts", wrap(async function (req, res) {
  const me = Number(req.user.id);
  const filter = ["all", "unread", "read", "done", "deleted"].indexOf(req.query.filter) >= 0 ? req.query.filter : "all";
  const byImp = req.query.sort === "imp";

  const [rows] = await db.query(
    "SELECT a.id, a.icon, a.text, a.created_at, a.read_flag, a.list_id, a.task_id, " +
    "t.id AS tid, t.status AS tstatus, t.assigned_to AS tassigned, t.important, t.priority, l.is_default " +
    "FROM task_alerts a " +
    "LEFT JOIN tasks t ON t.id = a.task_id " +
    "LEFT JOIN task_lists l ON l.id = a.list_id " +
    "WHERE a.user_id = ? ORDER BY a.id DESC LIMIT 300",
    [me]
  );

  const items = rows.map(function (r) {
    let state = "unread";
    if (r.task_id && !r.tid) state = "deleted";
    else if (r.tid && Number(r.tassigned) === me && r.tstatus === "done") state = "done";
    else if (Number(r.read_flag) === 1) state = "read";
    const imp = r.tid && Number(r.important) === 1;
    const weight = r.tid ? { h: 3, m: 2, l: 1 }[String(r.priority || "m")] || 2 : 0;
    return {
      id: Number(r.id),
      icon: String(r.icon),
      text: String(r.text),
      at: Number(r.created_at),
      state: state,
      important: !!imp,
      list_id: r.list_id ? Number(r.list_id) : 0,
      is_default: Number(r.is_default) === 1,
      task_id: r.task_id ? Number(r.task_id) : 0,
      rank: (imp ? 10 : 0) + weight
    };
  });

  const list = items.filter(function (x) { return filter === "all" || x.state === filter; });
  // Unread first, then the rest. Inside each part: newest first, or most important first.
  list.sort(function (a, b) {
    const ua = a.state === "unread" ? 0 : 1;
    const ub = b.state === "unread" ? 0 : 1;
    if (ua !== ub) return ua - ub;
    if (byImp && a.rank !== b.rank) return b.rank - a.rank;
    return b.at - a.at;
  });

  res.json({
    unread: items.filter(function (x) { return x.state === "unread"; }).length,
    alerts: list.slice(0, 100).map(function (x) {
      return {
        id: x.id, icon: x.icon, text: x.text, at: x.at, state: x.state, important: x.important,
        list_id: x.list_id, is_default: x.is_default, task_id: x.task_id
      };
    })
  });
}));

// Mark one alert (id) or all alerts (all: true) as read
router.post("/alerts/read", wrap(async function (req, res) {
  const me = Number(req.user.id);
  const b = req.body || {};
  if (b.all) {
    await db.query("UPDATE task_alerts SET read_flag = 1 WHERE user_id = ?", [me]);
  } else {
    const id = Number(b.id);
    if (!id) return bad(res, "Invalid alert");
    await db.query("UPDATE task_alerts SET read_flag = 1 WHERE id = ? AND user_id = ?", [id, me]);
  }
  res.json({ ok: true });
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
  const showAll = req.query.act === "all";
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

  // Activity: the admin sees everything, a member sees only their own events.
  // Latest 10 first. With act=all the older ones come too.
  const limit = showAll ? 300 : 11;
  const [act] = await db.query(
    "SELECT a.id, a.text, a.created_at, l.name AS list_name FROM task_activity a " +
    "JOIN task_list_members m ON m.list_id = a.list_id AND m.user_id = ? " +
    "JOIN task_lists l ON l.id = a.list_id " +
    "WHERE (m.role = 'admin' OR a.user_id = ? OR a.for_user = ?)" +
    (lid ? " AND a.list_id = ?" : "") +
    " ORDER BY a.id DESC LIMIT " + limit,
    lid ? [me, me, me, lid] : [me, me, me]
  );
  const more = !showAll && act.length > 10;
  const shown = showAll ? act : act.slice(0, 10);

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
    activity: shown.map(function (r) {
      return { id: Number(r.id), text: String(r.text), at: Number(r.created_at), list: String(r.list_name) };
    }),
    more: more
  });
}));

module.exports = router;
