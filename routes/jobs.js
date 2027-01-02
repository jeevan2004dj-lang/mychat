const express = require("express");
const jwt = require("jsonwebtoken");
const crypto = require("crypto");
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
  ["govt", "Government Jobs", "\uD83C\uDFDB\uFE0F"],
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
    await db.query(
      "CREATE TABLE IF NOT EXISTS job_actions (" +
      "user_id INT NOT NULL, job_id BIGINT NOT NULL, action VARCHAR(10) NOT NULL, created_ms BIGINT NOT NULL, " +
      "PRIMARY KEY (user_id, job_id), INDEX idx_job_act (job_id, action))"
    );
    await db.query("CREATE TABLE IF NOT EXISTS job_marks (user_id INT NOT NULL, job_id BIGINT NOT NULL, kind VARCHAR(5) NOT NULL, PRIMARY KEY (user_id, job_id, kind))");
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
      "SELECT COUNT(*) AS n FROM jobs j WHERE j.status = 'open' AND j.country IN (?) AND j.created_ms > ?" + cf.sql +
        " AND NOT EXISTS (SELECT 1 FROM job_actions x WHERE x.job_id = j.id AND x.user_id = ? AND x.action IN ('applied','unavail'))",
        [countries, fmap[Number(c.id)]].concat(cf.params, [me])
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

function jobOut(r) {
  return {
    id: Number(r.id), title: r.title, company: r.company, location: r.location, country: r.country,
    qualification: r.qualification, experience: r.experience, skills: r.skills, has_details: Number(r.detail_state) === 1,
    fresher: Number(r.fresher) === 1, remote: Number(r.remote) === 1, internship: Number(r.internship) === 1,
    apply_url: r.apply_url, posted_ms: Number(r.posted_ms),
    expires_ms: r.expiry_known ? Number(r.expires_ms) : 0,
    mine: r.my || "", liked: !!Number(r.liked), saved: !!Number(r.saved)
  };
}

// Splits jobs into: exact match, partial match, no description
function groupJobs(rows, q) {
  const role = String(q.role || "").toLowerCase().slice(0, 60).split(/\s+/).filter(Boolean);
  const skills = String(q.skills || "").slice(0, 200).split(",").map(function (s) { return s.trim(); }).filter(Boolean).slice(0, 15);
  const years = q.exp === undefined || q.exp === "" ? null : Number(q.exp);
  const qual = String(q.qual || "").toLowerCase();
  const g = { exact: [], partial: [], nodesc: [] };
  rows.forEach(function (r) {
    const title = String(r.title).toLowerCase();
    const roleOk = role.every(function (w) { return title.indexOf(w) >= 0; });
    if (Number(r.detail_state) !== 1) {
      if (!role.length || roleOk) g.nodesc.push(jobOut(r));
      return;
    }
    const has = String(r.skills).toLowerCase().split(", ");
    const missing = [];
    let met = 0;
    function check(ok, name) { if (ok) met++; else missing.push(name); }
    if (role.length) check(roleOk, "role");
    skills.forEach(function (s) { check(has.indexOf(s.toLowerCase()) >= 0, s); });
    if (years !== null) {
      const need = Number(r.fresher) === 1 ? 0 : parseInt(r.experience, 10);
      check(need <= years, isNaN(need) ? "experience not mentioned" : "experience");
    }
    if (qual) check(String(r.qualification).toLowerCase().indexOf(qual) >= 0, "qualification");
    if (!met) return;
    const j = jobOut(r);
    j.missing = missing;
    (missing.length ? g.partial : g.exact).push(j);
  });
  g.partial.sort(function (a, b) { return a.missing.length - b.missing.length; });
  return g;
}

// Jobs of one channel, 20 at a time (newest first). Use ?before=<posted_ms> for "load more".
router.get("/list", wrap(async function (req, res) {
  const me = Number(req.user.id);
  const slug = String(req.query.channel || "all");
  const before = Number(req.query.before) || 0;
  let cf;
  if (slug === "saved" || slug === "liked") {
    cf = { sql: " AND EXISTS (SELECT 1 FROM job_marks s WHERE s.job_id = j.id AND s.kind = ? AND s.user_id = ?)",
      params: [slug === "saved" ? "save" : "like", me] };
  } else if (slug === "applied") {
    cf = { sql: " AND EXISTS (SELECT 1 FROM job_actions x WHERE x.job_id = j.id AND x.user_id = ? AND x.action = 'applied')",
      params: [me] };
  } else {
    cf = await chanFilter(slug);
    if (cf) {
      cf.sql += " AND NOT EXISTS (SELECT 1 FROM job_actions x WHERE x.job_id = j.id AND x.user_id = ? AND x.action IN ('applied','unavail'))";
      cf.params = cf.params.concat([me]);
    }
  }
  if (!cf) return res.status(404).json({ error: "Channel not found" });
  const countries = await myCountries(me);
  const q = req.query, old = q.sort === "old";
  let extra = "";
  const ex = [];
  if (q.city) { extra += " AND j.location LIKE ?"; ex.push("%" + String(q.city).slice(0, 60) + "%"); }
  if (Number(q.days) > 0) { extra += " AND j.posted_ms > ?"; ex.push(Date.now() - Number(q.days) * 86400000); }
  if (q.type === "fresher") extra += " AND j.fresher = 1";
  if (q.type === "internship") extra += " AND j.internship = 1";
  if (q.mode === "remote") extra += " AND j.remote = 1";
  const matching = !!(q.role || q.skills || q.exp || q.qual);
  if (before && !matching) { extra += old ? " AND j.posted_ms > ?" : " AND j.posted_ms < ?"; ex.push(before); }

  const [rows] = await db.query(
    "SELECT j.id, j.title, j.company, j.location, j.country, j.qualification, j.experience, j.skills, j.detail_state, " +
    "j.fresher, j.remote, j.internship, j.apply_url, j.posted_ms, j.expires_ms, j.expiry_known, " +
    "(SELECT a.action FROM job_actions a WHERE a.user_id = ? AND a.job_id = j.id) AS my, " +
    "EXISTS (SELECT 1 FROM job_marks l WHERE l.user_id = ? AND l.job_id = j.id AND l.kind = 'like') AS liked, " +
    "EXISTS (SELECT 1 FROM job_marks v WHERE v.user_id = ? AND v.job_id = j.id AND v.kind = 'save') AS saved " +
    "FROM jobs j WHERE j.status = 'open' AND j.country IN (?)" + cf.sql + extra +
    " AND (SELECT COUNT(*) FROM job_actions u WHERE u.job_id = j.id AND u.action = 'unavail') < 5" +
    " ORDER BY j.posted_ms " + (old ? "ASC" : "DESC") + " LIMIT " + (matching ? 2000 : 21),
    [me, me, me, countries].concat(cf.params, ex)
  );
  if (matching) {
    const g = groupJobs(rows, q);
    return res.json({
      more: false,
      counts: { exact: g.exact.length, partial: g.partial.length, nodesc: g.nodesc.length },
      groups: { exact: g.exact.slice(0, 100), partial: g.partial.slice(0, 100), nodesc: g.nodesc.slice(0, 100) }
    });
  }
  res.json({ more: rows.length > 20, jobs: rows.slice(0, 20).map(jobOut) });
}));

router.post("/react", wrap(async function (req, res) {
  const me = Number(req.user.id);
  const jid = Number(req.body && req.body.jobId);
  const kind = String((req.body && req.body.kind) || "");
  if (!jid || ["like", "save"].indexOf(kind) < 0) return res.status(400).json({ error: "Invalid request" });
  if (req.body.on) await db.query("INSERT IGNORE INTO job_marks (user_id, job_id, kind) VALUES (?, ?, ?)", [me, jid, kind]);
  else await db.query("DELETE FROM job_marks WHERE user_id = ? AND job_id = ? AND kind = ?", [me, jid, kind]);
  res.json({ ok: true });
}));

// How many jobs I saved and liked
router.get("/counts", wrap(async function (req, res) {
  const [m] = await db.query("SELECT s.kind, COUNT(*) AS n FROM job_marks s JOIN jobs j ON j.id = s.job_id WHERE s.user_id = ? AND j.status = 'open' GROUP BY s.kind", [Number(req.user.id)]);
  const o = { saved: 0, liked: 0, applied: 0 };
  const [ap] = await db.query("SELECT COUNT(*) AS n FROM job_actions a JOIN jobs j ON j.id = a.job_id WHERE a.user_id = ? AND a.action = 'applied' AND j.status = 'open'", [Number(req.user.id)]);
  o.applied = Number(ap[0].n);
  m.forEach(function (r) { if (r.kind === "save") o.saved = Number(r.n); if (r.kind === "like") o.liked = Number(r.n); });
  res.json(o);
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

// Applied / Not available. 5 different people saying "unavail" hides the job for everyone.
router.post("/mark", wrap(async function (req, res) {
  const me = Number(req.user.id);
  const jid = Number(req.body && req.body.jobId);
  const act = String((req.body && req.body.action) || "");
  if (!jid || ["applied", "unavail", "clear"].indexOf(act) < 0) return res.status(400).json({ error: "Invalid request" });
  const [j] = await db.query("SELECT id FROM jobs WHERE id = ?", [jid]);
  if (!j.length) return res.status(404).json({ error: "Job not found" });
  if (act === "clear") {
    await db.query("DELETE FROM job_actions WHERE user_id = ? AND job_id = ?", [me, jid]);
  } else {
    await db.query("REPLACE INTO job_actions (user_id, job_id, action, created_ms) VALUES (?, ?, ?, ?)", [me, jid, act, Date.now()]);
  }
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

/* ---------- Job fetcher (Jooble, India only, every 8 hours) ---------- */
// [channel, search words, words in the title that match this channel]
const SEARCHES = [
  ["software", "software engineer", /software|developer|programmer|full ?stack|backend|frontend|java|python|react|node/i],
  ["data-analyst", "data analyst", /data analyst|analytics|power ?bi|tableau/i],
  ["data-science", "data scientist", /data scien|machine learning|\bai\b|\bml\b|nlp/i],
  ["business-analyst", "business analyst", /business analyst/i],
  ["testing-qa", "software tester qa", /tester|\bqa\b|quality assurance|automation test/i],
  ["devops-cloud", "devops cloud engineer", /devops|cloud|aws|azure|sre\b/i],
  ["cybersecurity", "cyber security", /security|soc analyst|penetration/i],
  ["design", "ui ux designer", /ui|ux|designer|graphic/i],
  ["support-it", "it support network engineer", /it support|network|system admin|helpdesk|desktop support/i],
  ["hr", "hr recruiter", /\bhr\b|recruit|talent|human resource/i],
  ["sales", "sales business development", /sales|business development|\bbdm?\b/i],
  ["marketing", "digital marketing content", /marketing|seo|content|social media/i],
  ["finance", "accountant finance", /account|finance|audit|tax/i],
  ["banking", "banking insurance", /bank|insurance|loan|credit/i],
  ["customer-support", "customer support bpo", /customer|bpo|call cent|voice process|support executive/i],
  ["operations", "operations supply chain", /operations|supply chain|logistics|warehouse|procurement/i],
  ["mechanical", "mechanical engineer manufacturing", /mechanical|manufactur|production|maintenance/i],
  ["electrical", "electrical electronics engineer", /electrical|electronic|embedded|\bvlsi\b/i],
  ["civil", "civil engineer construction", /civil|construction|site engineer|architect/i],
  ["healthcare", "healthcare pharma nurse", /nurse|pharma|doctor|medical|clinical|hospital/i],
  ["teaching", "teacher lecturer", /teacher|lecturer|professor|tutor|faculty|trainer/i],
  ["legal", "legal compliance", /legal|lawyer|advocate|compliance/i],
  ["hospitality", "hotel hospitality travel", /hotel|hospitality|travel|chef|front office/i],
  ["retail", "retail ecommerce", /retail|e-?commerce|store|merchandis/i],
  ["admin", "admin office executive", /admin|office|receptionist|data entry|secretary/i],
  ["freshers", "fresher", null],
  ["internships", "internship", null],
  ["remote", "remote work from home", null]
];

function classify(title) {
  for (let i = 0; i < 25; i++) {
    if (SEARCHES[i][2].test(title)) return SEARCHES[i][0];
  }
  return "other";
}

function cleanText(s, max) {
  return String(s || "").replace(/<[^>]*>/g, " ").replace(/&nbsp;|&amp;/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}

let fetching = false;
const FETCH_GAP_MS = 8 * 3600000;

async function runFetch() {
  if (fetching) return;
  fetching = true;
  try {
    const key = process.env.JOOBLE_API_KEY;
    if (!key) { console.error("JOOBLE_API_KEY is missing"); return; }
    await db.query("CREATE TABLE IF NOT EXISTS job_meta (k VARCHAR(30) NOT NULL PRIMARY KEY, v BIGINT NOT NULL)");
    const [m] = await db.query("SELECT v FROM job_meta WHERE k = 'last_fetch'");
    const now = Date.now();
    if (m.length && now - Number(m[0].v) < FETCH_GAP_MS) return;
    console.log("Job fetch started");

    const [chs] = await db.query("SELECT id, slug FROM job_channels");
    const ids = {};
    chs.forEach(function (c) { ids[c.slug] = Number(c.id); });

    let requests = 0;
    let added = 0;
    for (let i = 0; i < SEARCHES.length; i++) {
      const s = SEARCHES[i];
      let data;
      try {
        const r = await fetch("https://jooble.org/api/" + key, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ keywords: s[1], location: "India", page: 1 })
        });
        requests++;
        if (r.status === 429 || r.status === 403 || r.status === 401) {
          console.error("Jooble stopped the run, status " + r.status);
          break;
        }
        if (!r.ok) continue;
        data = await r.json();
      } catch (e) {
        console.error("Jooble request failed", e.message);
        continue;
      }

      const jobs = Array.isArray(data && data.jobs) ? data.jobs : [];
      const isFlag = s[2] === null;
      for (let k = 0; k < jobs.length; k++) {
        try {
          const j = jobs[k];
          const link = String(j.link || "").trim();
          const title = cleanText(j.title, 200);
          if (!title || !link || link.length > 600) continue;
          const sid = j.id ? String(j.id).slice(0, 120) : crypto.createHash("sha1").update(link).digest("hex");
          const slug = isFlag ? classify(title) : s[0];
          let posted = Date.parse(j.updated);
          if (!posted || posted > now) posted = now;
          const fresher = s[0] === "freshers" || /fresher/i.test(title) ? 1 : 0;
          const intern = s[0] === "internships" || /intern/i.test(title) ? 1 : 0;
          const remote = s[0] === "remote" || /remote|work from home/i.test(title) ? 1 : 0;
          const [ins] = await db.query(
            "INSERT IGNORE INTO jobs (source, source_id, title, company, location, country, fresher, remote, internship, " +
            "description, apply_url, channel_id, posted_ms, created_ms) VALUES ('jooble', ?, ?, ?, ?, 'in', ?, ?, ?, ?, ?, ?, ?, ?)",
            [sid, title, cleanText(j.company, 150), cleanText(j.location, 150), fresher, remote, intern,
              cleanText(j.snippet, 1000), link, ids[slug] || ids.other, posted, now]
          );
          added += ins.affectedRows;
        } catch (e) {
          console.error("Job save failed", e.message);
        }
      }
      await new Promise(function (ok) { setTimeout(ok, 1500); });
    }
    console.log("Jobs fetched: " + added + " new, " + requests + " requests");
    if (requests > 0) await db.query("REPLACE INTO job_meta (k, v) VALUES ('last_fetch', ?)", [Date.now()]);
  } catch (e) {
    console.error("Job fetch failed", e);
  } finally {
    fetching = false;
  }
}

const jobsources = require("./jobsources");
const jobdetails = require("./jobdetails");
const govjobs = require("./govjobs");
router.runFetch = async function () {
  try { await govjobs.run(db); } catch (e) { console.error("Govt jobs failed: " + e.message); }
  try { await runFetch(); } catch (e) { console.error(e); }
  try { await jobsources.run(db, classify); } catch (e) { console.error(e); }
  try { await jobsources.runCo(db, classify); } catch (e) { console.error(e); }
};
router.ensureTables = function () { return ensureTables().then(function () { return jobdetails.ensure(db); }); };
setInterval(function () { jobdetails.run(db).catch(function (e) { console.error(e); }); }, 10 * 60 * 1000);
router.CHANNELS = CHANNELS;
router.COUNTRIES = COUNTRIES;
module.exports = router;
