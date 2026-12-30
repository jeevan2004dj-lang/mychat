// Usage tracking and feedback for DJ Analytics. Never saves message text, request bodies or lock details.
const express = require("express");
const fs = require("fs");
const path = require("path");
const jwt = require("jsonwebtoken");
const db = require("../db");
const crypto = require("crypto");

// Lock and secret features are saved under a scrambled negative number: countable, but no name
const PRIVATE = /lock|secret|panic|hidden|dummy|disguise|trick|calculator|weather|spot|quick exit|drag|pin (type|pad|screen)|(change|forgot|wrong|new|current) pin/i;
function anon(id) {
  const h = crypto.createHmac("sha256", String(process.env.JWT_SECRET)).update("u" + id).digest();
  return -((h.readUInt32BE(0) % 2000000000) + 1);
}

const PUB = path.join(__dirname, "..", "public");
const NO_PAGE = ["calc.html", "weather.html", "locked.html"]; // lock and disguise pages
const SECRET_API = /\/(lock|lock-[a-z]+|pin-[a-z-]+|panic|disguise[a-z-]*|secret)(\/|$)/;

let ready = null;
function tables() {
  if (!ready) ready = (async function () {
    await db.query("CREATE TABLE IF NOT EXISTS usage_events (id BIGINT AUTO_INCREMENT PRIMARY KEY, user_id INT NOT NULL, kind VARCHAR(10) NOT NULL, name VARCHAR(100) NOT NULL, detail VARCHAR(200) NULL, ms INT NULL, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, INDEX (created_at), INDEX (user_id, created_at))");
    await db.query("CREATE TABLE IF NOT EXISTS feedback (id INT AUTO_INCREMENT PRIMARY KEY, user_id INT NOT NULL, category VARCHAR(20) NOT NULL, message VARCHAR(2000) NOT NULL, done TINYINT NOT NULL DEFAULT 0, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, INDEX (created_at))");
        await db.query("ALTER TABLE feedback ADD COLUMN IF NOT EXISTS photo MEDIUMTEXT NULL");
    await db.query("CREATE TABLE IF NOT EXISTS online_users (user_id INT NOT NULL PRIMARY KEY, seen_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP)");
  })().catch(function (e) { ready = null; throw e; });
  return ready;
}

// Tracking must never break MyChat, so errors are only logged
function save(userId, kind, name, detail, ms) {
  if (PRIVATE.test(String(name))) userId = anon(userId);
  tables().then(function () {
    return db.query("INSERT INTO usage_events (user_id, kind, name, detail, ms) VALUES (?, ?, ?, ?, ?)",
      [userId, kind, String(name).slice(0, 100), detail ? String(detail).slice(0, 200) : null, ms == null ? null : Math.round(ms)]);
  }).catch(function (e) { console.error("track", e.message); });
}

function userOf(req) {
  try {
    const h = String(req.headers.authorization || "");
    return Number(jwt.verify(h.slice(7), process.env.JWT_SECRET).id) || 0;
  } catch (e) { return 0; }
}

const counts = new Map();
function tooMany(id) {
  const now = Date.now();
  let c = counts.get(id);
  if (!c || now - c.t > 60000) { c = { t: now, n: 0 }; counts.set(id, c); }
  return ++c.n > 200;
}

function setup(app, onlineIds) {
  tables().catch(function (e) { console.error("track tables", e.message); });

  // Actions, failures and slow requests
  app.use(function (req, res, next) {
    const url = req.path;
    if (!url.startsWith("/api/") || url.startsWith("/api/track") || url.startsWith("/api/feedback") || SECRET_API.test(url)) return next();
    const start = Date.now();
    res.on("finish", function () {
      const uid = userOf(req);
      if (!uid) return;
      const clean = url.split("/").map(function (p) { return /^\d+$/.test(p) || p.length > 24 ? ":id" : p; }).join("/");
      const name = req.method + " " + clean;
      const ms = Date.now() - start;
      const code = res.statusCode;
      if (code >= 400 && code !== 401) save(uid, "fail", name, String(code), ms);
      else if (code < 400 && req.method !== "GET" && !/delivered|mark-read|\/read$/.test(url)) save(uid, "action", name, null, ms);
      if (ms > 3000) save(uid, "slow", name, null, ms);
    });
    next();
  });

  // Add usage.js to every normal page
  app.use(function (req, res, next) {
    if (req.method !== "GET") return next();
    const file = req.path === "/" ? "index.html" : req.path.slice(1);
    if (!/^[a-z0-9-]+\.html$/.test(file) || NO_PAGE.includes(file)) return next();
    fs.readFile(path.join(PUB, file), "utf8", function (err, html) {
      if (err) return next();
      res.set("Cache-Control", "public, max-age=0");
      res.type("html").send(html.replace("</head>", function () { return '<script src="/usage.js" defer></script>\n</head>'; }));
    });
  });

  app.post("/api/track", express.json(), function (req, res) {
    const uid = userOf(req);
    if (!uid) return res.status(401).end();
    const b = req.body || {};
    const name = String(b.name || "").slice(0, 100);
    const ok = ["open", "section", "tap", "error", "state"].includes(b.kind) && name;
    if (ok && !tooMany(uid)) save(uid, b.kind, name, b.detail);
    res.status(204).end();
  });

  app.post("/api/feedback", express.json(), async function (req, res) {
    const uid = userOf(req);
    if (!uid) return res.status(401).json({ error: "Please login again" });
    const b = req.body || {};
    const category = ["Problem", "Idea", "Other"].includes(b.category) ? b.category : "Other";
    const message = String(b.message || "").trim();
    if (!message || message.length > 2000) return res.status(400).json({ error: "Write 1 to 2000 characters" });
    try {
      await tables();
      const [n] = await db.query("SELECT COUNT(*) AS n FROM feedback WHERE user_id = ? AND created_at > NOW() - INTERVAL 1 DAY", [uid]);
      if (Number(n[0].n) >= 10) return res.status(429).json({ error: "Too much feedback today. Try tomorrow." });
           const photo = /^data:image\/jpeg;base64,[A-Za-z0-9+\/=]+$/.test(b.photo || "") && b.photo.length <= 90000 ? b.photo : null;
      await db.query("INSERT INTO feedback (user_id, category, message, photo) VALUES (?, ?, ?, ?)", [uid, category, message, photo]);
      res.json({ ok: true });
    } catch (e) {
      console.error(e);
      res.status(500).json({ error: "Server error" });
    }
  });

  // Who is online now, saved every 30 seconds for the dashboard
  setInterval(function () {
    const ids = onlineIds().map(Number).filter(Boolean);
    if (!ids.length) return;
    tables().then(function () {
      return db.query("INSERT INTO online_users (user_id, seen_at) VALUES " + ids.map(function () { return "(?, NOW())"; }).join(",") +
        " ON DUPLICATE KEY UPDATE seen_at = NOW()", ids);
    }).catch(function (e) { console.error("online", e.message); });
  }, 120000).unref();

  // Keep 6 months of events
  setInterval(function () {
    db.query("DELETE FROM usage_events WHERE created_at < NOW() - INTERVAL 180 DAY LIMIT 5000").catch(function () {});
  }, 86400000).unref();
}

function call(c, result) {
  const seconds = c.startedAt ? (Date.now() - c.startedAt) : 0;
  save(c.callerId, "call", c.video ? "video" : "audio", result, seconds);
}

module.exports = { setup: setup, call: call };
