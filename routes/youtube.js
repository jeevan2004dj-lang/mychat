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
const cache = {}; // key -> { at, data }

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

function pick(v) {
  const t = (v.snippet && v.snippet.thumbnails) || {};
  const th = t.medium || t.high || t.default || {};
  return {
    id: v.id,
    title: v.snippet ? v.snippet.title : "",
    channel: v.snippet ? v.snippet.channelTitle : "",
    thumb: th.url || "",
    views: v.statistics ? Number(v.statistics.viewCount) || 0 : 0
  };
}

// Most popular videos (about 1 point). categoryId is optional.
async function popular(categoryId) {
  const p = {
    part: "snippet,statistics",
    chart: "mostPopular",
    regionCode: "IN",
    maxResults: "24"
  };
  if (categoryId) p.videoCategoryId = categoryId;
  const d = await yt("videos", p);
  return (d.items || []).map(pick);
}

// Search (100 points) + one videos.list call (about 1 point) to get the view counts
async function searched(q, shortOnly) {
  const p = {
    part: "snippet",
    q: q,
    type: "video",
    regionCode: "IN",
    videoEmbeddable: "true",
    maxResults: "20"
  };
  if (shortOnly) p.videoDuration = "short";
  const s = await yt("search", p);
  const ids = (s.items || []).map(function (x) { return x.id && x.id.videoId; }).filter(Boolean);
  if (!ids.length) return [];
  const d = await yt("videos", { part: "snippet,statistics", id: ids.join(",") });
  return (d.items || []).map(pick);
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

const TOPICS = {
  trending: function () { return popular(""); },
  music: function () { return popular("10"); },
  comedy: function () { return popular("23"); },
  movies: function () { return searched("latest movie trailers", false); }
};
const TOPIC_TTL = { trending: 20 * MIN, music: 20 * MIN, comedy: 20 * MIN, movies: 30 * MIN };

router.get("/topic", auth, async function (req, res) {
  try {
    if (!KEY) return res.status(500).json({ error: "YouTube is not set up" });
    const name = String(req.query.name || "trending").toLowerCase();
    if (!TOPICS[name]) return res.status(400).json({ error: "Unknown topic" });
    const items = await cached("topic:" + name, TOPIC_TTL[name], TOPICS[name]);
    res.json({ items: items });
  } catch (e) {
    res.status(502).json({ error: "Could not load videos right now" });
  }
});

router.get("/shorts", auth, async function (req, res) {
  try {
    if (!KEY) return res.status(500).json({ error: "YouTube is not set up" });
    const items = await cached("shorts", 30 * MIN, function () {
      return searched("#shorts", true);
    });
    res.json({ items: items });
  } catch (e) {
    res.status(502).json({ error: "Could not load videos right now" });
  }
});

module.exports = router;
