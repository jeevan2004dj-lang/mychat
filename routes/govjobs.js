// Government jobs from official websites only
const crypto = require("crypto");

const UPSC_FEED = "https://www.upsc.gov.in/rss-feed/";
const GAP_MS = 6 * 3600000;

function tag(block, name) {
  const m = new RegExp("<" + name + "[^>]*>([\\s\\S]*?)</" + name + ">", "i").exec(block);
  return m ? m[1].replace(/<!\[CDATA\[|\]\]>/g, "").replace(/&amp;/g, "&").trim() : "";
}

async function upsc() {
  const r = await fetch(UPSC_FEED, {
    signal: AbortSignal.timeout(20000),
    headers: { "User-Agent": "Mozilla/5.0 (compatible; MyChatJobs/1.0)" }
  });
  if (!r.ok) throw new Error("HTTP " + r.status);
  const items = (await r.text()).match(/<item>[\s\S]*?<\/item>/gi) || [];
  return items.map(function (x) {
    return { name: tag(x, "description"), url: tag(x, "link"), posted: Date.parse(tag(x, "pubDate")) };
  }).filter(function (j) {
    return j.name && j.url.indexOf("https://www.upsc.gov.in/") === 0;
  });
}

async function run(db) {
  await db.query("CREATE TABLE IF NOT EXISTS job_meta (k VARCHAR(30) NOT NULL PRIMARY KEY, v BIGINT NOT NULL)");
  const [m] = await db.query("SELECT v FROM job_meta WHERE k = 'last_gov'");
  const now = Date.now();
  if (m.length && now - Number(m[0].v) < GAP_MS) return;
  const [c] = await db.query("SELECT id FROM job_channels WHERE slug = 'govt'");
  if (!c.length) return;

  const list = await upsc();
  let added = 0;
  for (let i = 0; i < list.length; i++) {
    const j = list[i];
    const sid = "upsc:" + crypto.createHash("sha1").update(j.url).digest("hex");
    const [r] = await db.query(
      "INSERT IGNORE INTO jobs (source, source_id, title, company, location, country, apply_url, channel_id, posted_ms, created_ms) " +
      "VALUES ('gov', ?, ?, 'UPSC', 'India - verify on official site', 'in', ?, ?, ?, ?)",
      [sid, ("UPSC Recruitment: " + j.name).slice(0, 200), j.url.slice(0, 600), Number(c[0].id), j.posted || now, now]
    );
    added += r.affectedRows;
  }
  await db.query("REPLACE INTO job_meta (k, v) VALUES ('last_gov', ?)", [now]);
  console.log("Govt jobs UPSC: " + list.length + " found, " + added + " new");
}

module.exports = { run: run };
