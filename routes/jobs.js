const express = require("express");
const jwt = require("jsonwebtoken");
const db = require("../db");

// Role channels. "all" and "other" are special: every job is in "all", unmatched jobs go to "other".
const CHANNELS = [
  ["all", "All Jobs", "\uD83D\uDCBC"],
  ["software", "Software Engineer Jobs", "\uD83D\uDCBB"],
  ["data-analyst", "Data Analyst Jobs", "\uD83D\uDCCA"],
  ["data-science", "Data Scientist and AI Jobs", "\uD83E\uDDEA"],
  ["business-analyst", "Business Analyst Jobs", "\uD83D\uDCC8"],
  ["testing-qa", "Testing and QA Jobs", "\uD83D\uDC1E"],
  ["devops-cloud", "DevOps and Cloud Jobs", "\u2601\uFE0F"],
  ["cybersecurity", "Cyber Security Jobs", "\uD83D\uDD12"],
  ["design", "UI UX and Design Jobs", "\uD83C\uDFA8"],
  ["support-it", "IT Support and Network Jobs", "\uD83D\uDDA5\uFE0F"],
  ["hr", "HR and Recruiter Jobs", "\uD83E\uDD1D"],
  ["sales", "Sales and Business Development Jobs", "\uD83D\uDCB0"],
  ["marketing", "Marketing and Content Jobs", "\uD83D\uDCE3"],
  ["finance", "Finance and Accounts Jobs", "\uD83E\uDDFE"],
  ["banking", "Banking and Insurance Jobs", "\uD83C\uDFE6"],
  ["customer-support", "Customer Support and BPO Jobs", "\uD83C\uDFA7"],
  ["operations", "Operations and Supply Chain Jobs", "\uD83D\uDE9A"],
  ["mechanical", "Mechanical and Manufacturing Jobs", "\u2699\uFE0F"],
  ["electrical", "Electrical and Electronics Jobs", "\u26A1"],
  ["civil", "Civil and Construction Jobs", "\uD83C\uDFD7\uFE0F"],
  ["healthcare", "Healthcare and Pharma Jobs", "\uD83E\uDE7A"],
  ["teaching", "Teaching and Education Jobs", "\uD83C\uDF93"],
  ["legal", "Legal and Compliance Jobs", "\u2696\uFE0F"],
  ["hospitality", "Hospitality and Travel Jobs", "\uD83C\uDFE8"],
  ["retail", "Retail and E-commerce Jobs", "\uD83D\uDECD\uFE0F"],
  ["admin", "Admin and Office Jobs", "\uD83D\uDCC1"],
  ["media", "Media and Creative Jobs", "\uD83C\uDFAC"],
  ["freshers", "Fresher Jobs", "\uD83C\uDF31"],
  ["internships", "Internships", "\uD83C\uDF93"],
  ["remote", "Remote Jobs", "\uD83C\uDFE0"],
  ["other", "Other Jobs", "\uD83D\uDCCC"]
];

// Countries to fetch. Adzuna and Jooble both use these codes (add more any time).
const COUNTRIES = ["in", "us", "gb", "ca", "au", "ae", "sg", "de"];

async function ensureTables() {
  try {
    await db.query(
      "CREATE TABLE IF NOT EXISTS job_channels (" +
      "id INT AUTO_INCREMENT PRIMARY KEY, " +
      "slug VARCHAR(40) NOT NULL, " +
      "name VARCHAR(100) NOT NULL, " +
      "icon VARCHAR(16) NOT NULL DEFAULT '', " +
      "sort_order INT NOT NULL DEFAULT 0, " +
      "UNIQUE KEY uq_job_channel_slug (slug))"
    );

    await db.query(
      "CREATE TABLE IF NOT EXISTS jobs (" +
      "id BIGINT AUTO_INCREMENT PRIMARY KEY, " +
      "source VARCHAR(20) NOT NULL, " +
      "source_id VARCHAR(120) NOT NULL, " +
      "title VARCHAR(200) NOT NULL, " +
      "company VARCHAR(150) NOT NULL DEFAULT '', " +
      "location VARCHAR(150) NOT NULL DEFAULT '', " +
      "country VARCHAR(4) NOT NULL DEFAULT 'in', " +
      "qualification VARCHAR(150) NOT NULL DEFAULT '', " +
      "experience VARCHAR(100) NOT NULL DEFAULT '', " +
      "fresher TINYINT NOT NULL DEFAULT 0, " +
      "remote TINYINT NOT NULL DEFAULT 0, " +
      "internship TINYINT NOT NULL DEFAULT 0, " +
      "description TEXT NULL, " +
      "apply_url VARCHAR(600) NOT NULL, " +
      "channel_id INT NOT NULL, " +
      "posted_ms BIGINT NOT NULL, " +
      "expires_ms BIGINT NULL, " +
      "expiry_known TINYINT NOT NULL DEFAULT 0, " +
      "status VARCHAR(10) NOT NULL DEFAULT 'open', " +
      "closed_ms BIGINT NULL, " +
      "fail_days INT NOT NULL DEFAULT 0, " +
      "last_check_ms BIGINT NOT NULL DEFAULT 0, " +
      "created_ms BIGINT NOT NULL, " +
      "UNIQUE KEY uq_job_source (source, source_id), " +
      "INDEX idx_job_channel (channel_id, status, posted_ms), " +
      "INDEX idx_job_status (status, closed_ms), " +
      "INDEX idx_job_country (country, status, posted_ms))"
    );

    await db.query(
      "CREATE TABLE IF NOT EXISTS job_follows (" +
      "user_id INT NOT NULL, " +
      "channel_id INT NOT NULL, " +
      "last_read_ms BIGINT NOT NULL DEFAULT 0, " +
      "followed_ms BIGINT NOT NULL DEFAULT 0, " +
      "PRIMARY KEY (user_id, channel_id), " +
      "INDEX (channel_id))"
    );

    // Job countries each user wants (empty = India)
    await db.query(
      "CREATE TABLE IF NOT EXISTS job_user_countries (" +
      "user_id INT NOT NULL, " +
      "country VARCHAR(4) NOT NULL, " +
      "PRIMARY KEY (user_id, country))"
    );

    // Channels (only adds the missing ones, never changes existing)
    const rows = CHANNELS.map(function (c, i) { return [c[0], c[1], c[2], i]; });
    await db.query("INSERT IGNORE INTO job_channels (slug, name, icon, sort_order) VALUES ?", [rows]);
    console.log("Job tables ready");
  } catch (e) {
    console.error("Could not set up job tables", e);
  }
}

const router = express.Router();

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
router.use(auth);

function wrap(fn) {
  return async function (req, res) {
    try { await fn(req, res); }
    catch (e) {
      console.error("Jobs error", e);
      if (!res.headersSent) res.status(500).json({ error: "Server error" });
    }
  };
}

// India is always included. Other countries are the ones the user picked.
async function myCountries(uid) {
  const [r] = await db.query("SELECT country FROM job_user_countries WHERE user_id = ?", [uid]);
  const list = r.map(function (x) { return x.country; }).filter(function (c) { return COUNTRIES.indexOf(c) >= 0; });
  if (list.indexOf("in") < 0) list.unshift("in");
  return list;
}

// These 3 channels are filters, not roles
const FLAG = { freshers: "fresher", internships: "internship", remote: "remote" };

async function chanFilter(slug) {
  if (slug === "all") return { sql: "", params: [] };
  if (FLAG[slug]) return { sql: " AND j.`" + FLAG[slug] + "` = 1", params: [] };
  const [c] = await db.query("SELECT id FROM job_channels WHERE slug = ?", [slug]);
  if (!c.length) return null;
  return { sql: " AND j.channel_id = ?", params: [Number(c[0].id)] };
}

// All channels, which ones I follow, and how many new jobs each has
router.get("/channels", wrap(async function (req, res) {
  const me = Number(req.user.id);
  const countries = await myCountries(me);
  const [chs] = await db.query("SELECT id, slug, name, icon FROM job_channels ORDER BY sort_order ASC");
  const [fl] = await db.query("SELECT channel_id, last_read_ms FROM job_follows WHERE user_id = ?", [me]);
  const fmap = {};
  fl.forEach(function (f) { fmap[Number(f.channel_id)] = Number(f.last_read_ms); });

  const out = await Promise.all(chs.map(async function (c) {
    const cf = await chanFilter(c.slug);
    const followed = fmap[Number(c.id)] !== undefined;
    let fresh = 0;
    if (followed && cf) {
      const [n] = await db.query(
        "SELECT COUNT(*) AS n FROM jobs j WHERE j.status = 'open' AND j.country IN (?) AND j.posted_ms > ?" + cf.sql,
        [countries, fmap[Number(c.id)]].concat(cf.params)
      );
      fresh = Number(n[0].n);
    }
    return { id: Number(c.id), slug: c.slug, name: c.name, icon: c.icon, followed: followed, new_count: fresh };
  }));
  res.json({ channels: out });
}));

// Follow or unfollow a channel
router.post("/follow", wrap(async function (req, res) {
  const me = Number(req.user.id);
  const cid = Number(req.body && req.body.channelId);
  const follow = !!(req.body && req.body.follow);
  const [c] = await db.query("SELECT id FROM job_channels WHERE id = ?", [cid]);
  if (!c.length) return res.status(404).json({ error: "Channel not found" });
  if (follow) {
    const now = Date.now();
    await db.query(
      "INSERT IGNORE INTO job_follows (user_id, channel_id, last_read_ms, followed_ms) VALUES (?, ?, ?, ?)",
      [me, cid, now, now]
    );
  } else {
    await db.query("DELETE FROM job_follows WHERE user_id = ? AND channel_id = ?", [me, cid]);
  }
  res.json({ ok: true });
}));

// Jobs of one channel, 20 at a time (newest first). Use ?before=<posted_ms> for "load more".
router.get("/list", wrap(async function (req, res) {
  const me = Number(req.user.id);
  const slug = String(req.query.channel || "all");
  const before = Number(req.query.before) || 0;
  const cf = await chanFilter(slug);
  if (!cf) return res.status(404).json({ error: "Channel not found" });
  let countries = await myCountries(me);
  const only = String(req.query.country || "");
  if (only && countries.indexOf(only) >= 0) countries = [only];

  const [rows] = await db.query(
    "SELECT j.id, j.title, j.company, j.location, j.country, j.qualification, j.experience, " +
    "j.fresher, j.remote, j.internship, j.apply_url, j.posted_ms, j.expires_ms, j.expiry_known " +
    "FROM jobs j WHERE j.status = 'open' AND j.country IN (?)" + cf.sql +
    (before ? " AND j.posted_ms < ?" : "") +
    " ORDER BY j.posted_ms DESC LIMIT 21",
    [countries].concat(cf.params, before ? [before] : [])
  );
  const more = rows.length > 20;
  res.json({
    more: more,
    jobs: rows.slice(0, 20).map(function (r) {
      return {
        id: Number(r.id), title: r.title, company: r.company, location: r.location, country: r.country,
        qualification: r.qualification, experience: r.experience,
        fresher: Number(r.fresher) === 1, remote: Number(r.remote) === 1, internship: Number(r.internship) === 1,
        apply_url: r.apply_url, posted_ms: Number(r.posted_ms),
        expires_ms: r.expiry_known ? Number(r.expires_ms) : 0
      };
    })
  });
}));

// I opened a channel: clear its "new" number
router.post("/read", wrap(async function (req, res) {
  const cid = Number(req.body && req.body.channelId);
  await db.query(
    "UPDATE job_follows SET last_read_ms = ? WHERE user_id = ? AND channel_id = ?",
    [Date.now(), Number(req.user.id), cid]
  );
  res.json({ ok: true });
}));

// My countries (India is always on)
router.get("/countries", wrap(async function (req, res) {
  res.json({ all: COUNTRIES, mine: await myCountries(Number(req.user.id)) });
}));

router.post("/countries", wrap(async function (req, res) {
  const me = Number(req.user.id);
  const want = (Array.isArray(req.body && req.body.countries) ? req.body.countries : [])
    .map(String).filter(function (c) { return COUNTRIES.indexOf(c) >= 0 && c !== "in"; });
  await db.query("DELETE FROM job_user_countries WHERE user_id = ?", [me]);
  if (want.length) {
    await db.query("INSERT IGNORE INTO job_user_countries (user_id, country) VALUES ?",
      [want.map(function (c) { return [me, c]; })]);
  }
  res.json({ ok: true });
}));

router.ensureTables = ensureTables;
router.CHANNELS = CHANNELS;
router.COUNTRIES = COUNTRIES;
module.exports = router;
