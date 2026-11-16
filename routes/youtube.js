const express = require("express");
const jwt = require("jsonwebtoken");
const db = require("../db");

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

const KEY = process.env.YOUTUBE_API_KEY || "";
if (!KEY) console.error("YOUTUBE_API_KEY missing");

const API = "https://www.googleapis.com/youtube/v3/";
const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const cache = {};     // key -> { at, data }   (fast copy in memory)
const pending = {};   // key -> promise        (same search is never started twice)
const fails = {};     // key -> time of the last failed search

const KEEP_DAYS = 90;      // saved videos are kept for 90 days
const RETRY_MS = 10 * MIN; // after a failed search, wait before trying again

const LANGS = {
  te: "Telugu",
  hi: "Hindi",
  en: "English",
  ta: "Tamil"
};
const TOPIC_WORDS = {
  trending: "trending videos",
  songs: "songs",
  comedy: "comedy scenes",
  movies: "movie trailers"
};

// ---- Daily limits ----
// 98 searches x 101 points = 9898 points (YouTube gives 10000 per day)
const SEARCH_LIMIT_DAY = 98;   // all users together
const USER_LIMIT_DAY = 15;     // new searches per user per day
const userUsed = {};           // "userId:day" -> count (memory only)
let memBudget = { day: "", used: 0 }; // used only if the database is not working

function today() {
  // YouTube quota resets at midnight Pacific time
  return new Date().toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" });
}

// ---- Database: saved videos + daily search counter ----
const ready = (async function () {
  try {
    await db.query(
      "CREATE TABLE IF NOT EXISTS yt_saved (" +
      "cache_key VARCHAR(190) NOT NULL PRIMARY KEY, " +
      "videos_json LONGTEXT NOT NULL, " +
      "saved_ms BIGINT NOT NULL)"
    );
    await db.query(
      "CREATE TABLE IF NOT EXISTS yt_budget (" +
      "day_key VARCHAR(10) NOT NULL PRIMARY KEY, " +
      "used_n INT NOT NULL DEFAULT 0)"
    );
    return true;
  } catch (e) {
    console.error("YouTube tables could not be created", e.message);
    return false;
  }
})();

async function dbGet(key) {
  if (!(await ready)) return null;
  try {
    const [rows] = await db.query(
      "SELECT videos_json, saved_ms FROM yt_saved WHERE cache_key = ?",
      [key]
    );
    if (!rows.length) return null;
    return { at: Number(rows[0].saved_ms), data: JSON.parse(rows[0].videos_json) };
  } catch (e) {
    console.error("YouTube saved read failed", e.message);
    return null;
  }
}

async function dbSave(key, data) {
  if (!(await ready)) return;
  try {
    await db.query(
      "INSERT INTO yt_saved (cache_key, videos_json, saved_ms) VALUES (?, ?, ?) " +
      "ON DUPLICATE KEY UPDATE videos_json = VALUES(videos_json), saved_ms = VALUES(saved_ms)",
      [key, JSON.stringify(data), Date.now()]
    );
  } catch (e) {
    console.error("YouTube saved write failed", e.message);
  }
}

// Saved copy of any age: memory first, then the database
async function saved(key) {
  const m = cache[key];
  if (m) return m;
  const s = await dbGet(key);
  if (s) cache[key] = s;
  return s;
}

async function isFresh(key, ttl) {
  const s = await saved(key);
  return !!(s && Date.now() - s.at < ttl);
}

function limitError() {
  const e = new Error("Daily limit reached");
  e.limit = true;
  return e;
}

// Count one new YouTube search. The count is kept in the database,
// so a restart of the server does not reset it.
async function useBudget() {
  const d = today();
  if (await ready) {
    try {
      await db.query("INSERT IGNORE INTO yt_budget (day_key, used_n) VALUES (?, 0)", [d]);
      const [r] = await db.query(
        "UPDATE yt_budget SET used_n = used_n + 1 WHERE day_key = ? AND used_n < ?",
        [d, SEARCH_LIMIT_DAY]
      );
      if (r.affectedRows) return;
      throw limitError();
    } catch (e) {
      if (e.limit) throw e;
      console.error("YouTube counter failed, using memory", e.message);
    }
  }
  if (memBudget.day !== d) memBudget = { day: d, used: 0 };
  if (memBudget.used >= SEARCH_LIMIT_DAY) throw limitError();
  memBudget.used++;
}

// YouTube itself said "no more today": stop all searches until the reset
async function markFull() {
  const d = today();
  memBudget = { day: d, used: SEARCH_LIMIT_DAY };
  if (!(await ready)) return;
  try {
    await db.query(
      "INSERT INTO yt_budget (day_key, used_n) VALUES (?, ?) " +
      "ON DUPLICATE KEY UPDATE used_n = GREATEST(used_n, ?)",
      [d, SEARCH_LIMIT_DAY, SEARCH_LIMIT_DAY]
    );
  } catch (e) {
    console.error("YouTube counter update failed", e.message);
  }
}

// Remove saved videos older than 90 days (and old counter rows)
async function cleanup() {
  if (!(await ready)) return;
  try {
    await db.query("DELETE FROM yt_saved WHERE saved_ms < ?", [Date.now() - KEEP_DAYS * DAY]);
    const old = new Date(Date.now() - 10 * DAY).toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" });
    await db.query("DELETE FROM yt_budget WHERE day_key < ?", [old]);
  } catch (e) {
    console.error("YouTube cleanup failed", e.message);
  }
}
setTimeout(cleanup, MIN);
setInterval(cleanup, DAY);

async function yt(path, params) {
  const u = new URL(API + path);
  Object.keys(params).forEach(function (k) { u.searchParams.set(k, params[k]); });
  u.searchParams.set("key", KEY);
  const r = await fetch(u);
  const d = await r.json();
  if (!r.ok) {
    const msg = (d && d.error && d.error.message) || "YouTube error";
    const why = d && d.error && d.error.errors && d.error.errors[0] && d.error.errors[0].reason;
    console.error("YouTube API", r.status, why || "", msg);
    if (why === "quotaExceeded" || why === "dailyLimitExceeded") {
      await markFull();
      const le = new Error(msg);
      le.limit = true;
      throw le;
    }
    throw new Error(msg);
  }
  return d;
}

// "PT1M5S" -> 65 seconds
function secs(iso) {
  const m = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(String(iso || ""));
  if (!m) return 0;
  return (Number(m[1]) || 0) * 3600 + (Number(m[2]) || 0) * 60 + (Number(m[3]) || 0);
}

function pick(v) {
  const t = (v.snippet && v.snippet.thumbnails) || {};
  const th = t.medium || t.high || t.default || {};
  return {
    id: v.id,
    title: v.snippet ? v.snippet.title : "",
    channel: v.snippet ? v.snippet.channelTitle : "",
    thumb: th.url || "",
    views: v.statistics ? Number(v.statistics.viewCount) || 0 : 0,
    sec: v.contentDetails ? secs(v.contentDetails.duration) : 0
  };
}

// Search (100 points) + one videos.list (about 1 point) for views and length
async function searched(q, lang, shortOnly) {
  await useBudget();
  const p = {
    part: "snippet",
    q: q,
    type: "video",
    regionCode: "IN",
    relevanceLanguage: lang,
    videoEmbeddable: "true",
    maxResults: shortOnly ? "40" : "50"
  };
  if (shortOnly) p.videoDuration = "short";
  const s = await yt("search", p);
  const ids = (s.items || []).map(function (x) { return x.id && x.id.videoId; }).filter(Boolean);
  if (!ids.length) return [];
  const d = await yt("videos", { part: "snippet,statistics,contentDetails", id: ids.join(",") });
  let out = (d.items || []).map(pick);
  if (shortOnly) out = out.filter(function (v) { return v.sec > 0 && v.sec <= 60; });
  return out;
}

// Gives a fresh saved answer if there is one. If not, it searches YouTube
// and saves the result in the database. If the search fails (for example the
// daily limit is over), it gives the old saved answer instead.
function cached(key, ttl, fn) {
  const m = cache[key];
  if (m && Date.now() - m.at < ttl) return Promise.resolve(m.data);
  if (pending[key]) return pending[key];
  const p = (async function () {
    try {
      const old = await saved(key);
      if (old && Date.now() - old.at < ttl) return old.data;
      if (old && fails[key] && Date.now() - fails[key] < RETRY_MS) return old.data;
      try {
        const data = await fn();
        delete fails[key];
        cache[key] = { at: Date.now(), data: data };
        await dbSave(key, data);
        return data;
      } catch (e) {
        fails[key] = Date.now();
        if (old) return old.data;
        throw e;
      }
    } finally {
      delete pending[key];
    }
  })();
  pending[key] = p;
  return p;
}

function getLang(v) {
  v = String(v || "te").toLowerCase();
  return LANGS[v] ? v : "te";
}

// each user may start only a few NEW searches a day (saved copies are free)
function userOk(uid) {
  const k = uid + ":" + today();
  userUsed[k] = (userUsed[k] || 0) + 1;
  return userUsed[k] <= USER_LIMIT_DAY;
}

// Chips: Trending, Songs, Comedy, Movies
router.get("/topic", auth, async function (req, res) {
  try {
    if (!KEY) return res.status(500).json({ error: "YouTube is not set up" });
    let name = String(req.query.name || "trending").toLowerCase();
    if (name === "music") name = "songs";
    if (!TOPIC_WORDS[name]) return res.status(400).json({ error: "Unknown topic" });
    const lang = getLang(req.query.lang);
    const q = (LANGS[lang] + " " + TOPIC_WORDS[name]).toLowerCase();
    const items = await cached("t:" + lang + ":" + name, 6 * HOUR, function () {
      return searched(q, lang, false);
    });
    res.json({ items: items });
  } catch (e) {
    res.status(502).json({ error: "Could not load videos right now" });
  }
});

// Search box
router.get("/search", auth, async function (req, res) {
  try {
    if (!KEY) return res.status(500).json({ error: "YouTube is not set up" });
    const lang = getLang(req.query.lang);
    const q = String(req.query.q || "").toLowerCase().replace(/\s+/g, " ").trim().slice(0, 60);
    if (q.length < 2) return res.status(400).json({ error: "Type at least 2 letters" });
    const key = "s:" + lang + ":" + q;
    const ttl = 3 * HOUR;
    if (!(await isFresh(key, ttl)) && !userOk(req.user.id)) {
      const old = await saved(key);
      if (old) return res.json({ items: old.data });
      return res.status(429).json({ error: "Search limit reached for today" });
    }
    const items = await cached(key, ttl, function () {
      return searched(LANGS[lang].toLowerCase() + " " + q, lang, false);
    });
    res.json({ items: items });
  } catch (e) {
    res.status(502).json({ error: "Could not load videos right now" });
  }
});

// Shorts: videos of 60 seconds or less (with optional search words)
router.get("/shorts", auth, async function (req, res) {
  try {
    if (!KEY) return res.status(500).json({ error: "YouTube is not set up" });
    const lang = getLang(req.query.lang);
    const q = String(req.query.q || "").toLowerCase().replace(/\s+/g, " ").trim().slice(0, 60);
    if (q.length >= 2) {
      const skey = "shq:" + lang + ":" + q;
      if (!(await isFresh(skey, 3 * HOUR)) && !userOk(req.user.id)) {
        const sold = await saved(skey);
        if (sold) return res.json({ items: sold.data });
        return res.status(429).json({ error: "Search limit reached for today" });
      }
      const sitems = await cached(skey, 3 * HOUR, function () {
        return searched(LANGS[lang].toLowerCase() + " " + q + " shorts", lang, true);
      });
      return res.json({ items: sitems });
    }
    const seen = {};
    const all = [];
    const names = Object.keys(TOPIC_WORDS);
    for (const name of names) {
      try {
        const items = await cached("sh:" + lang + ":" + name, 6 * HOUR, function () {
          return searched(LANGS[lang].toLowerCase() + " " + TOPIC_WORDS[name] + " shorts", lang, true);
        });
        items.forEach(function (v) {
          if (!seen[v.id]) { seen[v.id] = 1; all.push(v); }
        });
      } catch (e) {}
    }
    if (!all.length) return res.status(502).json({ error: "Could not load videos right now" });
    res.json({ items: all });
  } catch (e) {
    res.status(502).json({ error: "Could not load videos right now" });
  }
});

// Home feed: mix of all 4 topics (uses the same saved copies)
router.get("/feed", auth, async function (req, res) {
  try {
    if (!KEY) return res.status(500).json({ error: "YouTube is not set up" });
    const lang = getLang(req.query.lang);
    const seen = {};
    const all = [];
    const names = Object.keys(TOPIC_WORDS);
    for (const name of names) {
      try {
        const q = (LANGS[lang] + " " + TOPIC_WORDS[name]).toLowerCase();
        const items = await cached("t:" + lang + ":" + name, 6 * HOUR, function () {
          return searched(q, lang, false);
        });
        items.forEach(function (v) {
          if (!seen[v.id]) { seen[v.id] = 1; all.push(v); }
        });
      } catch (e) {}
    }
    if (!all.length) return res.status(502).json({ error: "Could not load videos right now" });
    res.json({ items: all });
  } catch (e) {
    res.status(502).json({ error: "Could not load videos right now" });
  }
});

module.exports = router;
