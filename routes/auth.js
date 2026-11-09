const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const crypto = require("crypto");
const db = require("../db");

const router = express.Router();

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

/* ---------- Signup ---------- */
router.post("/signup", async (req, res) => {
  try {
    const username = String(req.body.username || "").trim();
    const email = String(req.body.email || "").trim().toLowerCase();
    const mobile = String(req.body.mobile || "").trim();
    const password = String(req.body.password || "");

    if (!userRegex.test(username)) {
      return res.status(400).json({ error: "Name: 3-30 letters, numbers, spaces or _" });
    }
    if (!emailRegex.test(email)) {
      return res.status(400).json({ error: "Enter a valid email" });
    }
    if (!mobileRegex.test(mobile)) {
      return res.status(400).json({ error: "Mobile must be 10 digits starting with 6-9" });
    }
    if (password.length < 6) {
      return res.status(400).json({ error: "Password must be at least 6 characters" });
    }

    const hash = await bcrypt.hash(password, 10);
    const [result] = await db.query(
      "INSERT INTO users (username, email, mobile, password_hash) VALUES (?, ?, ?, ?)",
      [username, email, mobile, hash]
    );

    const user = { id: result.insertId, username: username };
    res.json({ token: makeToken(user), username: username, id: user.id });
  } catch (e) {
    if (e.code === "ER_DUP_ENTRY") {
      const m = String(e.sqlMessage || e.message || "").toLowerCase();
      if (m.includes("mobile")) {
        return res.status(409).json({ error: "Mobile number already used" });
      }
      if (m.includes("email")) {
        return res.status(409).json({ error: "Email already used" });
      }
      return res.status(409).json({ error: "Name, email or mobile already used" });
    }
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

/* ---------- Login (mobile + password) ---------- */
router.post("/login", async (req, res) => {
  try {
    const mobile = String(req.body.mobile || "").trim();
    const password = String(req.body.password || "");

    if (!mobileRegex.test(mobile)) {
      return res.status(401).json({ error: "Wrong mobile or password" });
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

    res.json({ token: makeToken(rows[0]), username: rows[0].username, id: rows[0].id });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

/* ---------- Forgot password helpers ---------- */
async function sendOtpMail(toEmail, code) {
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
        subject: "Your MyChat OTP to reset your password",
        htmlContent:
          `<div style="font-family:Arial,sans-serif;max-width:420px;margin:auto;border:1px solid #e0e0e0;border-radius:12px;padding:24px">
            <h2 style="color:#128c7e;margin:0 0 12px">MyChat</h2>
            <p style="font-size:15px;color:#333">Your OTP to reset your password is:</p>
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
    await db.query("DELETE FROM password_resets WHERE user_id = ?", [u.userId]);

    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

module.exports = router;
