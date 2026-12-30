const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const crypto = require("crypto");
const db = require("../db");
const invite = require("./invite"); // INVITE
const link = require("./link"); // LINK
const official = require("./official"); // OFFICIAL

const router = express.Router();

const { google } = require("googleapis");
const APP_PKG = "com.jeevan.mychat";
async function integrityOk(token, hash) {
  try {
    if (!token || !process.env.GOOGLE_SA_JSON) return false;
    const auth = new google.auth.GoogleAuth({
      credentials: JSON.parse(process.env.GOOGLE_SA_JSON),
      scopes: ["https://www.googleapis.com/auth/playintegrity"]
    });
    const pi = google.playintegrity({ version: "v1", auth });
    const r = await pi.v1.decodeIntegrityToken({ packageName: APP_PKG, requestBody: { integrityToken: token } });
    const p = r.data.tokenPayloadExternal || {};
    const rd = p.requestDetails || {};
    if (rd.requestPackageName !== APP_PKG || rd.requestHash !== hash) return false;
    if (Date.now() - Number(rd.timestampMillis) > 300000) return false;
    const v = (p.deviceIntegrity && p.deviceIntegrity.deviceRecognitionVerdict) || [];
    return v.includes("MEETS_DEVICE_INTEGRITY");
  } catch (e) {
    console.error("Integrity check failed", e.message);
    return false;
  }
}

const userRegex = /^[a-zA-Z0-9_ ]{3,30}$/;
const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const mobileRegex = /^[6-9][0-9]{9}$/;

function makeToken(user) {
  return jwt.sign(
    { id: user.id, username: user.username },
    process.env.JWT_SECRET,
    { expiresIn: "7d" }
  );
}

/* ---------- Signup (app only): human check + email OTP + 3 accounts per device ---------- */
const DEVICE_MAX = 3;
const IP_MAX_PER_DAY = 50;
const LIMIT_MSG = "You have reached the maximum limit of 3 accounts on this device.";
let signupReady = false;

async function signupTables() {
  if (signupReady) return;
  await db.query("CREATE TABLE IF NOT EXISTS device_signups (device_id VARCHAR(64) NOT NULL PRIMARY KEY, cnt INT NOT NULL DEFAULT 0)");
  await db.query("CREATE TABLE IF NOT EXISTS device_accounts (user_id INT NOT NULL PRIMARY KEY, device_id VARCHAR(64) NOT NULL, created_ms BIGINT NOT NULL, INDEX (device_id))");
  await db.query("CREATE TABLE IF NOT EXISTS signup_pending (email VARCHAR(255) NOT NULL PRIMARY KEY, username VARCHAR(30) NOT NULL, mobile VARCHAR(10) NOT NULL, pass_hash VARCHAR(100) NOT NULL, device_id VARCHAR(64) NOT NULL, code_hash VARCHAR(100) NOT NULL, expires_ms BIGINT NOT NULL, tries INT NOT NULL DEFAULT 0)");
  await db.query("CREATE TABLE IF NOT EXISTS signup_log (id INT AUTO_INCREMENT PRIMARY KEY, ip VARCHAR(64) NOT NULL, created_ms BIGINT NOT NULL, INDEX (ip, created_ms))");
  signupReady = true;
}

function clientIp(req) {
  return String(req.headers["x-forwarded-for"] || req.socket.remoteAddress || "").split(",")[0].trim().slice(0, 64);
}

async function turnstileOk(token, ip) {
  if (!process.env.TURNSTILE_SECRET || !token) return false;
  try {
    const r = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      body: new URLSearchParams({ secret: process.env.TURNSTILE_SECRET, response: String(token), remoteip: ip })
    });
    const d = await r.json();
    return d.success === true;
  } catch (e) {
    console.error("Turnstile check failed", e);
    return false;
  }
}

async function sendSignupMail(toEmail, code) {
  const key = process.env.BREVO_API_KEY;
  const from = process.env.MAIL_FROM;
  if (!key || !from) {
    console.error("BREVO_API_KEY or MAIL_FROM is missing");
    return false;
  }
  try {
    const r = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: { "api-key": key, "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({
        sender: { name: "MyChat", email: from },
        to: [{ email: toEmail }],
        subject: "Your MyChat signup code",
        htmlContent:
          `<div style="font-family:Arial,sans-serif;max-width:420px;margin:auto;border:1px solid #e0e0e0;border-radius:12px;padding:24px">
            <h2 style="color:#128c7e;margin:0 0 12px">MyChat</h2>
            <p style="font-size:15px;color:#333">Your code to create your MyChat account is:</p>
            <div style="font-size:32px;font-weight:bold;letter-spacing:8px;text-align:center;background:#e9f5ee;border-radius:8px;padding:14px;margin:12px 0">${code}</div>
            <p style="font-size:14px;color:#333">This code is valid for <b>2 minutes</b> only. Do not share it with anyone.</p>
          </div>`
      })
    });
    if (!r.ok) {
      console.error("Brevo error", r.status, await r.text());
      return false;
    }
    return true;
  } catch (e) {
    console.error("Brevo request failed", e);
    return false;
  }
}

// The old direct signup is closed. Signup now has 2 steps (start + verify)
router.post("/signup", (req, res) => {
  res.status(400).json({ error: "Please sign up in the MyChat app" });
});

// Step 1: check everything, then email the OTP
router.post("/signup/start", async (req, res) => {
  try {
    await signupTables();
    const username = String(req.body.username || "").trim();
    const email = String(req.body.email || "").trim().toLowerCase();
    const mobile = String(req.body.mobile || "").trim();
    const password = String(req.body.password || "");
    const deviceId = String(req.body.deviceId || "").trim();
    const token = String(req.body.turnstileToken || "");

    if (!/^[A-Za-z0-9]{8,64}$/.test(deviceId)) {
      return res.status(400).json({ error: "Please sign up in the MyChat app" });
    }
    if (!userRegex.test(username)) return res.status(400).json({ error: "Name: 3-30 letters, numbers, spaces or _" });
    if (!emailRegex.test(email)) return res.status(400).json({ error: "Enter a valid email" });
    if (!mobileRegex.test(mobile)) return res.status(400).json({ error: "Mobile must be 10 digits starting with 6-9" });
    if (password.length < 6) return res.status(400).json({ error: "Password must be at least 6 characters" });

    const ip = clientIp(req);
    const [ipc] = await db.query("SELECT COUNT(*) AS n FROM signup_log WHERE ip = ? AND created_ms > ?", [ip, Date.now() - 86400000]);
    if (Number(ipc[0].n) >= IP_MAX_PER_DAY) {
      return res.status(429).json({ error: "Too many signups from this network. Try again tomorrow." });
    }
    if (!(await turnstileOk(token, ip))) {
      return res.status(400).json({ error: "Please complete the human check" });
    }
      const ihash = crypto.createHash("sha256").update(email + "|" + deviceId).digest("hex");
    if (!(await integrityOk(String(req.body.integrityToken || ""), ihash))) {
      return res.status(403).json({ error: "This device is not supported for signup. Use a real phone." });
    }
    await db.query("INSERT INTO signup_log (ip, created_ms) VALUES (?, ?)", [ip, Date.now()]);

    const [dv] = await db.query("SELECT cnt FROM device_signups WHERE device_id = ?", [deviceId]);
    if (dv.length && Number(dv[0].cnt) >= DEVICE_MAX) return res.status(403).json({ error: LIMIT_MSG });

  const [dup] = await db.query("SELECT email, mobile FROM users WHERE email = ? OR mobile = ?", [email, mobile]);
if (dup.some(function (r) { return String(r.mobile) === mobile; })) return res.status(409).json({ error: "Mobile number already used" });
if (dup.length) return res.status(409).json({ error: "Email already used" });

    const [pend] = await db.query("SELECT expires_ms FROM signup_pending WHERE email = ?", [email]);
    if (pend.length && Number(pend[0].expires_ms) > Date.now() + 60000) {
      return res.status(429).json({ error: "Please wait a minute before asking for a new code" });
    }

    const code = String(crypto.randomInt(100000, 1000000));
    const codeHash = await bcrypt.hash(code, 8);
    const passHash = await bcrypt.hash(password, 10);
    await db.query(
      "INSERT INTO signup_pending (email, username, mobile, pass_hash, device_id, code_hash, expires_ms, tries) VALUES (?, ?, ?, ?, ?, ?, ?, 0) " +
      "ON DUPLICATE KEY UPDATE username = VALUES(username), mobile = VALUES(mobile), pass_hash = VALUES(pass_hash), device_id = VALUES(device_id), code_hash = VALUES(code_hash), expires_ms = VALUES(expires_ms), tries = 0",
      [email, username, mobile, passHash, deviceId, codeHash, Date.now() + 120000]
    );

    const sent = await sendSignupMail(email, code);
    if (!sent) {
      await db.query("DELETE FROM signup_pending WHERE email = ?", [email]);
      return res.status(500).json({ error: "Could not send the email. Try again later." });
    }
    res.json({ ok: true, expiresIn: 120 });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

// Step 2: check the OTP, then create the account (device limit is locked inside a transaction)
router.post("/signup/verify", async (req, res) => {
  let conn = null;
  try {
    await signupTables();
    const email = String(req.body.email || "").trim().toLowerCase();
    const code = String(req.body.code || "").trim();
    const deviceId = String(req.body.deviceId || "").trim();
    if (!/^[0-9]{6}$/.test(code)) return res.status(400).json({ error: "Enter the 6-digit code" });
    if (!/^[A-Za-z0-9]{8,64}$/.test(deviceId)) return res.status(400).json({ error: "Please sign up in the MyChat app" });

    const [rows] = await db.query("SELECT * FROM signup_pending WHERE email = ? AND device_id = ?", [email, deviceId]);
    if (!rows.length || Number(rows[0].expires_ms) <= Date.now()) {
      return res.status(400).json({ error: "Code expired. Please go back and try again." });
    }
    const p = rows[0];
    if (Number(p.tries) >= 3) return res.status(400).json({ error: "Too many wrong tries. Please start again." });

    const ok = await bcrypt.compare(code, p.code_hash);
    if (!ok) {
      await db.query("UPDATE signup_pending SET tries = tries + 1 WHERE email = ?", [email]);
      const left = 2 - Number(p.tries);
      if (left <= 0) return res.status(400).json({ error: "Too many wrong tries. Please start again." });
      return res.status(400).json({ error: "Wrong code. " + left + (left === 1 ? " try" : " tries") + " left." });
    }

    conn = await db.getConnection();
    await conn.beginTransaction();
    await conn.query("INSERT IGNORE INTO device_signups (device_id, cnt) VALUES (?, 0)", [deviceId]);
    const [c] = await conn.query("SELECT cnt FROM device_signups WHERE device_id = ? FOR UPDATE", [deviceId]);
    if (Number(c[0].cnt) >= DEVICE_MAX) {
      await conn.rollback();
      return res.status(403).json({ error: LIMIT_MSG });
    }
    const [result] = await conn.query(
      "INSERT INTO users (username, email, mobile, password_hash) VALUES (?, ?, ?, ?)",
      [p.username, p.email, p.mobile, p.pass_hash]
    );
    await conn.query("UPDATE device_signups SET cnt = cnt + 1 WHERE device_id = ?", [deviceId]);
    await conn.query("INSERT INTO device_accounts (user_id, device_id, created_ms) VALUES (?, ?, ?)", [result.insertId, deviceId, Date.now()]);
    await conn.commit();
        await invite.recordSignup(result.insertId, p.mobile, req.body.invitedBy); // INVITE

    await db.query("DELETE FROM signup_pending WHERE email = ?", [email]);
    await saveMainPhone(result.insertId, req.body.deviceSecret);
    const user = { id: result.insertId, username: p.username };
    res.json({ token: makeToken(user), username: p.username, id: user.id });
  } catch (e) {
    if (conn) { try { await conn.rollback(); } catch (e2) {} }
    if (e.code === "ER_DUP_ENTRY") {
      const m = String(e.sqlMessage || e.message || "").toLowerCase();
      if (m.includes("mobile")) return res.status(409).json({ error: "Mobile number already used" });
      if (m.includes("email")) return res.status(409).json({ error: "Email already used" });
      return res.status(409).json({ error: "Name, email or mobile already used" });
    }
    console.error(e);
    res.status(500).json({ error: "Server error" });
  } finally {
    if (conn) conn.release();
  }
});

/* ---------- Login (mobile + password) ---------- */
/* ---------- Block wrong password tries ---------- */
const LOGIN_WAIT = 15 * 60000;
let triesReady = false;
async function countTry(key, span) {
  if (!triesReady) {
    await db.query("CREATE TABLE IF NOT EXISTS login_tries (k VARCHAR(100) NOT NULL PRIMARY KEY, n INT NOT NULL, start_ms BIGINT NOT NULL)");
    triesReady = true;
  }
  const now = Date.now(), old = now - (span || LOGIN_WAIT);
  await db.query(
    "INSERT INTO login_tries (k, n, start_ms) VALUES (?, 1, ?) " +
    "ON DUPLICATE KEY UPDATE n = IF(start_ms < ?, 1, n + 1), start_ms = IF(start_ms < ?, VALUES(start_ms), start_ms)",
    [key, now, old, old]
  );
  const [r] = await db.query("SELECT n FROM login_tries WHERE k = ?", [key]);
  return Number(r[0].n);
}

/* ---------- Main phone: the first Android phone that logs in ---------- */
let mainReady = false;
async function saveMainPhone(userId, secret) {
  try {
    if (!/^[a-f0-9]{64}$/.test(String(secret || ""))) return;
    if (!mainReady) {
      await db.query("CREATE TABLE IF NOT EXISTS main_phones (user_id INT NOT NULL PRIMARY KEY, secret_hash CHAR(64) NOT NULL, created_ms BIGINT NOT NULL)");
      mainReady = true;
    }
    const hash = crypto.createHash("sha256").update(String(secret)).digest("hex");
    await db.query("INSERT IGNORE INTO main_phones (user_id, secret_hash, created_ms) VALUES (?, ?, ?)", [userId, hash, Date.now()]);
  } catch (e) {
    console.error("Main phone not saved", e.message);
  }
}

router.post("/login", async (req, res) => {
  try {
    const mobile = String(req.body.mobile || "").trim();
    const password = String(req.body.password || "");

    if (!mobileRegex.test(mobile)) {
      return res.status(401).json({ error: "Wrong mobile or password" });
    }

    // 5 tries from one network, 20 tries in total for one number
    const here = mobile + "|" + String(clientIp(req)).slice(0, 80);
      const blocked = (await countTry(here)) > 5 ? here : (await countTry(mobile)) > 20 ? mobile : "";
    if (blocked) {
      const [t] = await db.query("SELECT start_ms FROM login_tries WHERE k = ?", [blocked]);
      const wait = Math.max(1, Math.ceil((Number(t[0].start_ms) + LOGIN_WAIT - Date.now()) / 1000));
      return res.status(429).json({ error: "Too many wrong tries. Try again after 15 minutes.", wait: wait });
    }

    const [rows] = await db.query(
      "SELECT id, username, password_hash FROM users WHERE mobile = ?",
      [mobile]
    );
    if (rows.length === 0) {
      return res.status(401).json({ error: "Wrong mobile or password" });
    }

    const ok = await bcrypt.compare(password, rows[0].password_hash);
    if (!ok) {
      return res.status(401).json({ error: "Wrong mobile or password" });
    }

    await db.query("DELETE FROM login_tries WHERE k IN (?, ?)", [here, mobile]);
      await saveMainPhone(rows[0].id, req.body.deviceSecret);
      // LINK: any device other than the main phone needs approval
    const [mp] = await db.query("SELECT secret_hash FROM main_phones WHERE user_id = ?", [rows[0].id])
      .catch(function (e) { if (e.code === "ER_NO_SUCH_TABLE") return [[]]; throw e; });
    if (mp.length && mp[0].secret_hash !== sha(req.body.deviceSecret || "")) {
      const newMain = await isOtherPhone(rows[0].id, req.body.deviceSecret);
      let approve = null, why = "";
      try { approve = await link.start(rows[0].id, req.body.name, req.body.pub); }
      catch (e) { if (!e.status || !newMain) throw e; why = e.message; }
      // this short token works only for "Make this your primary phone"
      const mainToken = newMain ? jwt.sign({ id: rows[0].id }, process.env.JWT_SECRET + ":main", { expiresIn: "15m" }) : undefined;
      return res.json({ approve: approve, why: why, newMain: newMain, token: mainToken });
    }
      await official.notify(rows[0].id, "New login to your account. If this was not you, change your password now.");
    res.json({ token: makeToken(rows[0]), username: rows[0].username, id: rows[0].id });
  } catch (e) {
    if (!e.status) console.error(e);
    res.status(e.status || 500).json({ error: e.status ? e.message : "Server error" });
  }
});

/* ---------- Make this phone the main phone (password login + email code) ---------- */
const sha = function (v) { return crypto.createHash("sha256").update(String(v)).digest("hex"); };
async function isOtherPhone(userId, secret) {
  if (!/^[a-f0-9]{64}$/.test(String(secret || ""))) return false;
  try {
    const [r] = await db.query("SELECT secret_hash FROM main_phones WHERE user_id = ?", [userId]);
    return r.length > 0 && r[0].secret_hash !== sha(secret);
  } catch (e) { return false; }
}
async function mainMail(userId, subject, text, code) {
  const big = code ? '<div style="font-size:32px;font-weight:bold;letter-spacing:8px;text-align:center;background:#e9f5ee;border-radius:8px;padding:14px;margin:12px 0">' + code + '</div>' : '';
  const html = '<div style="font-family:Arial,sans-serif;max-width:420px;margin:auto;border:1px solid #e0e0e0;border-radius:12px;padding:24px">' +
    '<h2 style="color:#128c7e;margin:0 0 12px">MyChat</h2><p style="font-size:15px;color:#333">' + text + '</p>' + big +
    (code ? '<p style="font-size:14px;color:#333">This code is valid for <b>5 minutes</b> only. Do not share it with anyone.</p>' : '') + '</div>';
  const [u] = await db.query("SELECT email FROM users WHERE id = ?", [userId]);
  if (!u.length) return false;
  try {
    const r = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: { "api-key": process.env.BREVO_API_KEY, "content-type": "application/json" },
      body: JSON.stringify({ sender: { name: "MyChat", email: process.env.MAIL_FROM }, to: [{ email: u[0].email }], subject: subject, htmlContent: html })
    });
    return r.ok;
  } catch (e) { console.error(e); return false; }
}
function mainUser(req) {
  try { return jwt.verify(String(req.body.token || ""), process.env.JWT_SECRET + ":main").id; } catch (e) { return null; }
}

router.post("/main/code", async (req, res) => {
  try {
    const me = mainUser(req);
    if (!me) return res.status(401).json({ error: "Please login again" });
    await db.query("CREATE TABLE IF NOT EXISTS main_codes (user_id INT NOT NULL PRIMARY KEY, code_hash VARCHAR(100) NOT NULL, expires_ms BIGINT NOT NULL, tries INT NOT NULL DEFAULT 0)");
    if ((await countTry("main|" + me, 86400000)) > 5) return res.status(429).json({ error: "Daily code limit reached. Try again tomorrow." });
    const code = String(crypto.randomInt(100000, 1000000));
    await db.query("REPLACE INTO main_codes (user_id, code_hash, expires_ms, tries) VALUES (?, ?, ?, 0)", [me, await bcrypt.hash(code, 8), Date.now() + 300000]);
    const sent = await mainMail(me, "Your MyChat primary phone code", "Your code to make this your primary phone is:", code);
    if (!sent) return res.status(500).json({ error: "Could not send the email. Try again later." });
    res.json({ ok: true });
  } catch (e) { console.error(e); res.status(500).json({ error: "Server error" }); }
});

router.post("/main/verify", async (req, res) => {
  try {
    const me = mainUser(req);
    if (!me) return res.status(401).json({ error: "Please login again" });
    const secret = String(req.body.deviceSecret || "");
    if (!/^[a-f0-9]{64}$/.test(secret)) return res.status(400).json({ error: "Use the MyChat app" });
    const [r] = await db.query("SELECT code_hash, expires_ms, tries FROM main_codes WHERE user_id = ?", [me]);
    if (!r.length || Number(r[0].expires_ms) <= Date.now() || Number(r[0].tries) >= 3) return res.status(400).json({ error: "Code expired. Log in again for a new code." });
    await db.query("UPDATE main_codes SET tries = tries + 1 WHERE user_id = ?", [me]);
    if (!(await bcrypt.compare(String(req.body.code || "").trim(), r[0].code_hash))) return res.status(400).json({ error: "Wrong code" });
    await db.query("UPDATE main_phones SET secret_hash = ?, created_ms = ? WHERE user_id = ?", [sha(secret), Date.now(), me]);
    await db.query("DELETE FROM main_codes WHERE user_id = ?", [me]);
    // log out every older login, including the old phone
    await db.query("CREATE TABLE IF NOT EXISTS login_cut (user_id INT NOT NULL PRIMARY KEY, cut_s BIGINT NOT NULL)");
    await db.query("REPLACE INTO login_cut (user_id, cut_s) VALUES (?, ?)", [me, Math.floor(Date.now() / 1000)]);
     await mainMail(me, "Your MyChat primary phone changed", "A new phone is now your primary phone. If this was not you, change your password now.");
    await db.query("DELETE FROM linked_devices WHERE user_id = ?", [me]).catch(function () {});
       link.forget();
    const [u] = await db.query("SELECT id, username FROM users WHERE id = ?", [me]);
       await official.notify(me, "Your primary phone was changed. If this was not you, change your password now.");
    res.json({ ok: true, token: makeToken(u[0]), username: u[0].username, id: u[0].id });
  } catch (e) { console.error(e); res.status(500).json({ error: "Server error" }); }
});

/* ---------- Forgot password helpers ---------- */
async function sendOtpMail(toEmail, code, what) {
  what = what || "password";
  const key = process.env.BREVO_API_KEY;
  const from = process.env.MAIL_FROM;
  if (!key || !from) {
    console.error("BREVO_API_KEY or MAIL_FROM is missing");
    return false;
  }
  try {
    const r = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: {
        "api-key": key,
        "content-type": "application/json",
        accept: "application/json"
      },
      body: JSON.stringify({
        sender: { name: "MyChat", email: from },
        to: [{ email: toEmail }],
              subject: "Your MyChat OTP to reset your " + what,
        htmlContent:
          `<div style="font-family:Arial,sans-serif;max-width:420px;margin:auto;border:1px solid #e0e0e0;border-radius:12px;padding:24px">
            <h2 style="color:#128c7e;margin:0 0 12px">MyChat</h2>
           <p style="font-size:15px;color:#333">Your OTP to reset your ${what} is:</p>
            <div style="font-size:32px;font-weight:bold;letter-spacing:8px;text-align:center;background:#e9f5ee;border-radius:8px;padding:14px;margin:12px 0">${code}</div>
            <p style="font-size:14px;color:#333">This code is valid for <b>2 minutes</b> only. Do not share it with anyone.</p>
            <p style="font-size:14px;color:#d32f2f">Did not request this? Contact support immediately at ${from}.</p>
          </div>`
      })
    });
    if (!r.ok) {
      const t = await r.text();
      console.error("Brevo error", r.status, t);
      return false;
    }
    return true;
  } catch (e) {
    console.error("Brevo request failed", e);
    return false;
  }
}

// Finds the user by mobile AND checks the email matches that mobile
async function findUser(mobile, email) {
  if (!mobileRegex.test(mobile)) {
    return { status: 400, error: "Enter a valid 10-digit mobile number" };
  }
  if (!emailRegex.test(email)) {
    return { status: 400, error: "Enter a valid email" };
  }

  const [rows] = await db.query("SELECT id, email FROM users WHERE mobile = ?", [mobile]);
  if (rows.length === 0) {
    return { status: 404, error: "This mobile number is not registered" };
  }
  if (String(rows[0].email).toLowerCase() !== email) {
    return { status: 400, error: "Email does not match this mobile number" };
  }
  return { userId: rows[0].id };
}

// Checks the OTP code for a user. Returns { error } or { userId, rowId }
async function checkOtp(userId, code) {
  const [rows] = await db.query(
    "SELECT id, code_hash, tries FROM password_resets " +
    "WHERE user_id = ? AND expires_at > NOW() ORDER BY id DESC LIMIT 1",
    [userId]
  );
  if (rows.length === 0) return { error: "Code expired. Please resend." };

  const row = rows[0];
  if (row.tries >= 3) return { error: "Too many wrong tries. Please resend the code." };

  const ok = await bcrypt.compare(code, row.code_hash);
  if (!ok) {
    await db.query("UPDATE password_resets SET tries = tries + 1 WHERE id = ?", [row.id]);
    const left = 2 - row.tries;
    if (left <= 0) return { error: "Too many wrong tries. Please resend the code." };
    return { error: "Wrong code. " + left + " " + (left === 1 ? "try" : "tries") + " left." };
  }
  return { userId: userId, rowId: row.id };
}

/* ---------- Forgot: send OTP (mobile + email must match) ---------- */
router.post("/forgot", async (req, res) => {
  try {
    const mobile = String(req.body.mobile || "").trim();
    const email = String(req.body.email || "").trim().toLowerCase();

    const u = await findUser(mobile, email);
    if (u.error) return res.status(u.status).json({ error: u.error });

    // 60 seconds gap between codes
    const [recent] = await db.query(
      "SELECT id FROM password_resets " +
      "WHERE user_id = ? AND expires_at > DATE_ADD(NOW(), INTERVAL 60 SECOND)",
      [u.userId]
    );
    if (recent.length > 0) {
      return res.status(429).json({ error: "Please wait a minute before asking for a new code" });
    }

    const code = String(crypto.randomInt(100000, 1000000));
    const hash = await bcrypt.hash(code, 8);
    if ((await countTry("reset|" + u.userId, 86400000)) > 5) {
      return res.status(429).json({ error: "Daily code limit reached. Try again tomorrow." });
    }

    await db.query("DELETE FROM password_resets WHERE user_id = ?", [u.userId]);
    const [ins] = await db.query(
      "INSERT INTO password_resets (user_id, code_hash, expires_at, tries) " +
      "VALUES (?, ?, DATE_ADD(NOW(), INTERVAL 2 MINUTE), 0)",
      [u.userId, hash]
    );

    const sent = await sendOtpMail(email, code);
    if (!sent) {
      await db.query("DELETE FROM password_resets WHERE id = ?", [ins.insertId]);
      return res.status(500).json({ error: "Could not send the email. Try again later." });
    }

    res.json({ ok: true, expiresIn: 120 });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

/* ---------- Forgot: check OTP ---------- */
router.post("/verify-otp", async (req, res) => {
  try {
    const mobile = String(req.body.mobile || "").trim();
    const email = String(req.body.email || "").trim().toLowerCase();
    const code = String(req.body.code || "").trim();

    if (!/^[0-9]{6}$/.test(code)) {
      return res.status(400).json({ error: "Enter the 6-digit code" });
    }

    const u = await findUser(mobile, email);
    if (u.error) return res.status(u.status).json({ error: u.error });

    const r = await checkOtp(u.userId, code);
    if (r.error) return res.status(400).json({ error: r.error });

    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

/* ---------- Forgot: set new password ---------- */
router.post("/reset", async (req, res) => {
  try {
    const mobile = String(req.body.mobile || "").trim();
    const email = String(req.body.email || "").trim().toLowerCase();
    const code = String(req.body.code || "").trim();
    const password = String(req.body.password || "");

    if (!/^[0-9]{6}$/.test(code)) {
      return res.status(400).json({ error: "Enter the 6-digit code" });
    }
    if (password.length < 6) {
      return res.status(400).json({ error: "Password must be at least 6 characters" });
    }

    const u = await findUser(mobile, email);
    if (u.error) return res.status(u.status).json({ error: u.error });

    const r = await checkOtp(u.userId, code);
    if (r.error) return res.status(400).json({ error: r.error });

    const hash = await bcrypt.hash(password, 10);
      await db.query("UPDATE users SET password_hash = ? WHERE id = ?", [hash, u.userId]);
    await db.query("DELETE FROM login_tries WHERE k = ? OR k LIKE ?", [mobile, mobile + "|%"]).catch(function () {});
       await official.notify(u.userId, "Your login password was reset. If this was not you, reset it again now.");
    await db.query("DELETE FROM password_resets WHERE user_id = ?", [u.userId]);

    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});
/* ---------- Forgot secret code (for hide and lock) ---------- */

// Reads the logged-in user id from the token (or null)
function tokenUserId(req) {
  try {
    const h = String(req.headers.authorization || "");
    const t = h.startsWith("Bearer ") ? h.slice(7) : "";
    return jwt.verify(t, process.env.JWT_SECRET).id;
  } catch (e) {
    return null;
  }
}

// Checks the OTP for the secret code reset. Returns { error } or { rowId }
async function checkLockOtp(userId, code) {
  const [rows] = await db.query(
    "SELECT id, code_hash, tries FROM chat_lock_resets " +
    "WHERE user_id = ? AND expires_at > NOW() ORDER BY id DESC LIMIT 1",
    [userId]
  );
  if (rows.length === 0) return { error: "Code expired. Please resend." };
  const row = rows[0];
  if (row.tries >= 3) return { error: "Too many wrong tries. Please resend the code." };
  const ok = await bcrypt.compare(code, row.code_hash);
  if (!ok) {
    await db.query("UPDATE chat_lock_resets SET tries = tries + 1 WHERE id = ?", [row.id]);
    const left = 2 - row.tries;
    if (left <= 0) return { error: "Too many wrong tries. Please resend the code." };
    return { error: "Wrong code. " + left + " " + (left === 1 ? "try" : "tries") + " left." };
  }
  return { rowId: row.id };
}

// Step 1: mobile + email must match my account, then the OTP is emailed
router.post("/lock-forgot", async (req, res) => {
  try {
    const me = tokenUserId(req);
    if (!me) return res.status(401).json({ error: "Please login again" });
    const mobile = String(req.body.mobile || "").trim();
    const email = String(req.body.email || "").trim().toLowerCase();

    const u = await findUser(mobile, email);
    if (u.error) return res.status(u.status).json({ error: u.error });
    if (Number(u.userId) !== Number(me)) {
      return res.status(400).json({ error: "This is not your account's mobile number" });
    }

    const [recent] = await db.query(
      "SELECT id FROM chat_lock_resets " +
      "WHERE user_id = ? AND expires_at > DATE_ADD(NOW(), INTERVAL 60 SECOND)",
      [me]
    );
    if (recent.length > 0) {
      return res.status(429).json({ error: "Please wait a minute before asking for a new code" });
    }

    const code = String(crypto.randomInt(100000, 1000000));
    const hash = await bcrypt.hash(code, 8);
    await db.query("DELETE FROM chat_lock_resets WHERE user_id = ?", [me]);
    const [ins] = await db.query(
      "INSERT INTO chat_lock_resets (user_id, code_hash, expires_at, tries) " +
      "VALUES (?, ?, DATE_ADD(NOW(), INTERVAL 2 MINUTE), 0)",
      [me, hash]
    );

    const sent = await sendOtpMail(email, code, "secret code");
    if (!sent) {
      await db.query("DELETE FROM chat_lock_resets WHERE id = ?", [ins.insertId]);
      return res.status(500).json({ error: "Could not send the email. Try again later." });
    }
    res.json({ ok: true, expiresIn: 120 });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

// Step 2: check the OTP
router.post("/lock-verify", async (req, res) => {
  try {
    const me = tokenUserId(req);
    if (!me) return res.status(401).json({ error: "Please login again" });
    const code = String(req.body.code || "").trim();
    if (!/^[0-9]{6}$/.test(code)) return res.status(400).json({ error: "Enter the 6-digit code" });
    const r = await checkLockOtp(me, code);
    if (r.error) return res.status(400).json({ error: r.error });
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

// Step 3: OTP is right, so save the new secret code
router.post("/lock-reset", async (req, res) => {
  try {
    const me = tokenUserId(req);
    if (!me) return res.status(401).json({ error: "Please login again" });
    const code = String(req.body.code || "").trim();
    const newCode = String(req.body.newCode || "").trim();
    if (!/^[0-9]{6}$/.test(code)) return res.status(400).json({ error: "Enter the 6-digit code" });
    if (newCode.length < 4 || newCode.length > 30) {
      return res.status(400).json({ error: "Secret code must be 4 to 30 characters" });
    }

    const r = await checkLockOtp(me, code);
    if (r.error) return res.status(400).json({ error: r.error });

    // The new code must not be one of my chat names
    const [names] = await db.query(
      `SELECT u.username, p.nickname FROM chats c
       JOIN users u ON u.id = IF(c.user1_id = ?, c.user2_id, c.user1_id)
       LEFT JOIN chat_prefs p ON p.chat_id = c.id AND p.user_id = ?
       WHERE c.user1_id = ? OR c.user2_id = ?`,
      [me, me, me, me]
    );
    const low = newCode.toLowerCase();
    const clash = names.some(function (n) {
      return String(n.username).toLowerCase() === low ||
        String(n.nickname || "").toLowerCase() === low;
    });
    if (clash) return res.status(400).json({ error: "Choose a code that is not one of your chat names" });

    const hash = await bcrypt.hash(newCode, 10);
    await db.query(
      "INSERT INTO chat_lock_codes (user_id, code_hash) VALUES (?, ?) " +
      "ON DUPLICATE KEY UPDATE code_hash = VALUES(code_hash)",
      [me, hash]
    );
    await db.query("DELETE FROM chat_lock_resets WHERE user_id = ?", [me]);
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});
/* ---------- Forgot PIN or password: email OTP, login password, 5-day wait ---------- */
let pinRecReady = false;
async function pinRecTable() {
  if (pinRecReady) return;
  await db.query("CREATE TABLE IF NOT EXISTS lock_pins (user_id INT NOT NULL PRIMARY KEY, kind VARCHAR(8) NOT NULL, pin_hash VARCHAR(200) NOT NULL, tries INT NOT NULL DEFAULT 0, blocked_until BIGINT NOT NULL DEFAULT 0)");
  await db.query("CREATE TABLE IF NOT EXISTS lock_pin_recovery (user_id INT NOT NULL PRIMARY KEY, code_hash VARCHAR(100) NULL, expires_ms BIGINT NOT NULL DEFAULT 0, tries INT NOT NULL DEFAULT 0, pw_tries INT NOT NULL DEFAULT 0, pw_blocked BIGINT NOT NULL DEFAULT 0, wait_until BIGINT NOT NULL DEFAULT 0, notice TINYINT NOT NULL DEFAULT 0)");
  pinRecReady = true;
}
async function pinRec(uid) {
  await pinRecTable();
  await db.query("INSERT IGNORE INTO lock_pin_recovery (user_id) VALUES (?)", [uid]);
  const [r] = await db.query("SELECT * FROM lock_pin_recovery WHERE user_id = ?", [uid]);
  return r[0];
}
function pinOk(kind, v) {
    if (kind === "num") return /^[0-9]{3,12}$/.test(v);
  if (kind === "txt") return /^[A-Za-z]{3,30}$/.test(v);
  if (kind === "both") return v.length >= 3 && v.length <= 30 && /[A-Za-z]/.test(v) && /[0-9]/.test(v);
  return false;
}
function pinMakeHash(pin) {
  const salt = crypto.randomBytes(16).toString("hex");
  return salt + ":" + crypto.scryptSync(pin, salt, 32).toString("hex");
}

// Step 1: send the OTP to my email
router.post("/pin-forgot", async (req, res) => {
  try {
    const me = tokenUserId(req);
    if (!me) return res.status(401).json({ error: "Please login again" });
    const mobile = String(req.body.mobile || "").trim();
    const email = String(req.body.email || "").trim().toLowerCase();
    const u = await findUser(mobile, email);
    if (u.error) return res.status(u.status).json({ error: u.error });
    if (Number(u.userId) !== Number(me)) {
      return res.status(400).json({ error: "This is not your account's mobile number" });
    }
    const rec = await pinRec(me);
    if (Number(rec.expires_ms) > Date.now() + 60000) {
      return res.status(429).json({ error: "Please wait a minute before asking for a new code" });
    }
    const code = String(crypto.randomInt(100000, 1000000));
    const hash = await bcrypt.hash(code, 8);
    await db.query(
      "UPDATE lock_pin_recovery SET code_hash = ?, expires_ms = ?, tries = 0 WHERE user_id = ?",
      [hash, Date.now() + 120000, me]
    );
    const sent = await sendOtpMail(email, code, "PIN or password");
    if (!sent) {
      await db.query("UPDATE lock_pin_recovery SET code_hash = NULL, expires_ms = 0 WHERE user_id = ?", [me]);
      return res.status(500).json({ error: "Could not send the email. Try again later." });
    }
    res.json({ ok: true, expiresIn: 120 });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

// Step 2: set a new PIN. method = "otp" (email code) or "password" (login mobile + password)
router.post("/pin-reset", async (req, res) => {
  try {
    const me = tokenUserId(req);
    if (!me) return res.status(401).json({ error: "Please login again" });
    const b = req.body || {};
    const method = b.method === "password" ? "password" : "otp";
    const kind = String(b.kind || "");
    const pin = String(b.pin || "");
    if (!pinOk(kind, pin)) return res.status(400).json({ error: "This PIN or password is not valid" });

    const rec = await pinRec(me);
    const now = Date.now();

    if (method === "otp") {
      const code = String(b.code || "").trim();
      if (!/^[0-9]{6}$/.test(code)) return res.status(400).json({ error: "Enter the 6-digit code" });
      if (!rec.code_hash || Number(rec.expires_ms) <= now) {
        return res.status(400).json({ error: "Code expired. Please resend." });
      }
      if (Number(rec.tries) >= 3) {
        return res.status(400).json({ error: "Too many wrong tries. Please resend the code." });
      }
      const ok = await bcrypt.compare(code, rec.code_hash);
      if (!ok) {
        await db.query("UPDATE lock_pin_recovery SET tries = tries + 1 WHERE user_id = ?", [me]);
        const left = 2 - Number(rec.tries);
        if (left <= 0) return res.status(400).json({ error: "Too many wrong tries. Please resend the code." });
        return res.status(400).json({ error: "Wrong code. " + left + (left === 1 ? " try" : " tries") + " left." });
      }
    } else {
      if (Number(rec.pw_blocked) > now) {
        return res.status(429).json({ error: "Too many wrong tries. Wait " + Math.ceil((Number(rec.pw_blocked) - now) / 1000) + " seconds" });
      }
      const mobile = String(b.mobile || "").trim();
      const password = String(b.password || "");
      const [us] = await db.query("SELECT mobile, password_hash FROM users WHERE id = ?", [me]);
      const good = us.length && String(us[0].mobile) === mobile && await bcrypt.compare(password, us[0].password_hash);
      if (!good) {
        const t = Number(rec.pw_tries) + 1;
        if (t >= 5) {
          await db.query("UPDATE lock_pin_recovery SET pw_tries = 0, pw_blocked = ? WHERE user_id = ?", [now + 30000, me]);
          return res.status(429).json({ error: "Too many wrong tries. Wait 30 seconds" });
        }
        await db.query("UPDATE lock_pin_recovery SET pw_tries = ? WHERE user_id = ?", [t, me]);
        return res.status(400).json({ error: "Wrong mobile number or password" });
      }
    }

    await db.query(
      "INSERT INTO lock_pins (user_id, kind, pin_hash, tries, blocked_until) VALUES (?, ?, ?, 0, 0) " +
      "ON DUPLICATE KEY UPDATE kind = VALUES(kind), pin_hash = VALUES(pin_hash), tries = 0, blocked_until = 0",
      [me, kind, pinMakeHash(pin)]
    );
    await db.query(
      "UPDATE lock_pin_recovery SET code_hash = NULL, expires_ms = 0, tries = 0, pw_tries = 0, pw_blocked = 0, wait_until = 0, notice = 1 WHERE user_id = ?",
      [me]
    );
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

// Last way: start the 5-day wait
router.post("/pin-wait-start", async (req, res) => {
  try {
    const me = tokenUserId(req);
    if (!me) return res.status(401).json({ error: "Please login again" });
    const rec = await pinRec(me);
    let w = Number(rec.wait_until);
    if (!(w > Date.now())) {
      w = Date.now() + 5 * 86400000;
      await db.query("UPDATE lock_pin_recovery SET wait_until = ? WHERE user_id = ?", [w, me]);
    }
    res.json({ ok: true, wait_until: w });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

// Is a wait running? If the 5 days are over, the lock is removed now.
router.get("/pin-wait", async (req, res) => {
  try {
    const me = tokenUserId(req);
    if (!me) return res.status(401).json({ error: "Please login again" });
    const rec = await pinRec(me);
    const w = Number(rec.wait_until);
    if (w > 0 && w <= Date.now()) {
      await db.query("DELETE FROM lock_pins WHERE user_id = ?", [me]);
      await db.query("UPDATE lock_pin_recovery SET wait_until = 0, notice = 1 WHERE user_id = ?", [me]);
      return res.json({ wait_until: 0, removed: true });
    }
    res.json({ wait_until: w > 0 ? w : 0 });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

// He remembered the PIN: cancel the wait
router.post("/pin-wait-cancel", async (req, res) => {
  try {
    const me = tokenUserId(req);
    if (!me) return res.status(401).json({ error: "Please login again" });
    await pinRec(me);
    await db.query("UPDATE lock_pin_recovery SET wait_until = 0 WHERE user_id = ?", [me]);
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

// "Your lock was reset" message: true only once
router.get("/pin-notice", async (req, res) => {
  try {
    const me = tokenUserId(req);
    if (!me) return res.status(401).json({ error: "Please login again" });
    const rec = await pinRec(me);
    const show = Number(rec.notice) === 1;
    if (show) await db.query("UPDATE lock_pin_recovery SET notice = 0 WHERE user_id = ?", [me]);
    res.json({ reset: show });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

/* ---------- Icon secret and dummy pages: the app reports them, the browser can remove them ---------- */
let disgReady = false;
async function disgRow(uid) {
  if (!disgReady) {
    await db.query("CREATE TABLE IF NOT EXISTS lock_disguise (user_id INT NOT NULL PRIMARY KEY, icon_on TINYINT NOT NULL DEFAULT 0, dummy_on TINYINT NOT NULL DEFAULT 0, icon_rm TINYINT NOT NULL DEFAULT 0, dummy_rm TINYINT NOT NULL DEFAULT 0)");
    disgReady = true;
  }
  await db.query("INSERT IGNORE INTO lock_disguise (user_id) VALUES (?)", [uid]);
  const [r] = await db.query("SELECT * FROM lock_disguise WHERE user_id = ?", [uid]);
  return r[0];
}
router.get("/disguise", async (req, res) => {
  try {
    const me = tokenUserId(req);
    if (!me) return res.status(401).json({ error: "Please login again" });
    const r = await disgRow(me);
    res.json({ icon_on: !!r.icon_on, dummy_on: !!r.dummy_on, icon_rm: !!r.icon_rm, dummy_rm: !!r.dummy_rm });
  } catch (e) { console.error(e); res.status(500).json({ error: "Server error" }); }
});
router.post("/disguise-sync", async (req, res) => {
  try {
    const me = tokenUserId(req);
    if (!me) return res.status(401).json({ error: "Please login again" });
    await disgRow(me);
    await db.query("UPDATE lock_disguise SET icon_on = ?, dummy_on = ? WHERE user_id = ?", [req.body.icon ? 1 : 0, req.body.dummy ? 1 : 0, me]);
    res.json({ ok: true });
  } catch (e) { console.error(e); res.status(500).json({ error: "Server error" }); }
});
router.post("/disguise-remove", async (req, res) => {
  try {
    const me = tokenUserId(req);
    if (!me) return res.status(401).json({ error: "Please login again" });
    const w = req.body.which === "dummy" ? "dummy" : "icon";
    await disgRow(me);
    await db.query("UPDATE lock_disguise SET " + w + "_on = 0, " + w + "_rm = 1 WHERE user_id = ?", [me]);
    res.json({ ok: true });
  } catch (e) { console.error(e); res.status(500).json({ error: "Server error" }); }
});
router.post("/disguise-ack", async (req, res) => {
  try {
    const me = tokenUserId(req);
    if (!me) return res.status(401).json({ error: "Please login again" });
    const w = req.body.which === "dummy" ? "dummy" : "icon";
    await db.query("UPDATE lock_disguise SET " + w + "_rm = 0 WHERE user_id = ?", [me]);
    res.json({ ok: true });
  } catch (e) { console.error(e); res.status(500).json({ error: "Server error" }); }
});

module.exports = router;
