const express = require("express");
const jwt = require("jsonwebtoken");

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
const cache = {}; // key -> { at, data }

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

// ---- Daily limits (kept in memory, reset when Render restarts) ----
const SEARCH_LIMIT_DAY = 95;   // all users together (YouTube allows about 100)
const USER_LIMIT_DAY = 15;     // new searches per user per day
let budget = { day: "", used: 0 };
const userUsed = {};           // "userId:day" -> count

function today() {
  // YouTube quota resets at midnight Pacific time
  return new Date().toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" });
}
function useBudget() {
  const d = today();
  if (budget.day !== d) budget = { day: d, used: 0 };
  if (budget.used >= SEARCH_LIMIT_DAY) throw new Error("Daily limit reached");
  budget.used++;
}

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
  useBudget();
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

function fresh(key, ttl) {
  const c = cache[key];
  return !!(c && Date.now() - c.at < ttl);
}

// Keeps the answer in memory. If YouTube fails, send the old answer.
async function cached(key, ttl, fn) {
  const c = cache[key];
  if (c && Date.now() - c.at < ttl) return c.data;
  try {
    const data = await fn();
    cache[key] = { at: Date.now(), data: data };
    return data;
  } catch (e) {
    if (c) return c.data;
    throw e;
  }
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
    if (!fresh(key, ttl) && !userOk(req.user.id)) {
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
      if (!fresh(skey, 3 * HOUR) && !userOk(req.user.id)) {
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
