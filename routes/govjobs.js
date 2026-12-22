// Government jobs from official websites only
const crypto = require("crypto");

const LIVE = false; // true = show the new sites to users
const GAP_MS = 6 * 3600000;
const UPSC_FEED = "https://www.upsc.gov.in/rss-feed/";

// [name, state, page]
const SITES = [
  ["IBPS", "All India", "https://www.ibps.in/"],
  ["ISRO", "All India", "https://www.isro.gov.in/Careers.html"],
  ["India Post", "All India", "https://www.indiapost.gov.in/"],
  ["NCS", "All India", "https://www.ncs.gov.in/"],
  ["AIIMS", "All India", "https://www.aiimsexams.ac.in/"],
  ["BARC", "All India", "https://www.barc.gov.in/"],
  ["ONGC", "All India", "https://ongcindia.com/"],
  ["Coal India", "All India", "https://www.coalindia.in/"],
  ["TGPSC", "Telangana", "https://websitenew.tgpsc.gov.in/directRecruitment"],
  ["Singareni", "Telangana", "https://scclmines.com/"],
  ["AP High Court", "Andhra Pradesh", "https://aphc.gov.in/"],
  ["BPSC", "Bihar", "https://bpsc.bihar.gov.in/"],
  ["JPSC", "Jharkhand", "https://jpsc.gov.in/"],
  ["Kerala PSC", "Kerala", "https://www.keralapsc.gov.in/"],
  ["Manipur PSC", "Manipur", "https://mpscmanipur.gov.in/"],
  ["UPPSC", "Uttar Pradesh", "https://uppsc.up.nic.in/"],
  ["Meghalaya PSC", "Meghalaya", "https://mpsc.meghalaya.gov.in/advertisements.html"],
  ["DSSSB", "Delhi", "https://dsssb.delhi.gov.in/"]
];

const GOOD = /recruit|advertis|advt|vacanc|notification/i;
const BAD = /result|admit|hall ?ticket|answer key|tender|syllabus|selection list|merit|interview|cut ?off|marks|web ?note|medical board|verification|cancel|corrigendum|schedule|shortlist/i;

async function get(url) {
  const r = await fetch(url, {
    signal: AbortSignal.timeout(20000),
    headers: { "User-Agent": "Mozilla/5.0 (compatible; MyChatJobs/1.0)" }
  });
  if (!r.ok) throw new Error("HTTP " + r.status);
  return { text: await r.text(), url: r.url };
}
function clean(s) {
  return String(s || "").replace(/<!\[CDATA\[|\]\]>/g, "").replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
}
function official(link, page) {
  try {
    const u = new URL(link);
    const h = u.hostname.replace(/^www\./, "");
    const own = new URL(page).hostname.replace(/^www\./, "");
    return /^https?:$/.test(u.protocol) && (h === own || /\.(gov|nic)\.in$/.test(h));
  } catch (e) { return false; }
}

async function readSite(site) {
  const d = await get(site[2]);
  const year = new Date().getFullYear();
  const now = new RegExp("\\b(" + year + "|" + (year + 1) + ")\\b");
  const re = /<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  const out = [], seen = {};
  let m;
  while ((m = re.exec(d.text)) && out.length < 15) {
    const title = clean(m[2]);
    let link = "";
    try { link = new URL(m[1].replace(/&amp;/g, "&"), d.url).href; } catch (e) { continue; }
    if (title.length < 25 || !GOOD.test(title) || BAD.test(title) || !now.test(title + " " + link)) continue;
    if (seen[link] || !official(link, d.url)) continue;
    seen[link] = true;
    out.push({ name: title, url: link });
  }
  return out;
}

async function upsc() {
  const d = await get(UPSC_FEED);
  const items = d.text.match(/<item>[\s\S]*?<\/item>/gi) || [];
  function tag(x, n) {
    const m = new RegExp("<" + n + "[^>]*>([\\s\\S]*?)</" + n + ">", "i").exec(x);
    return m ? clean(m[1]) : "";
  }
  return items.map(function (x) {
    return { name: "UPSC Recruitment: " + tag(x, "description"), url: tag(x, "link"), posted: Date.parse(tag(x, "pubDate")) };
  }).filter(function (j) { return j.url.indexOf("https://www.upsc.gov.in/") === 0; });
}

async function save(db, cid, company, state, list) {
  const now = Date.now();
  let added = 0;
  for (let i = 0; i < list.length; i++) {
    const j = list[i];
    const sid = company.toLowerCase().replace(/\W/g, "") + ":" + crypto.createHash("sha1").update(j.url).digest("hex");
    const [r] = await db.query(
      "INSERT IGNORE INTO jobs (source, source_id, title, company, location, country, apply_url, channel_id, posted_ms, created_ms) " +
      "VALUES ('gov', ?, ?, ?, ?, 'in', ?, ?, ?, ?)",
      [sid, j.name.slice(0, 200), company, state + " - verify on official site", j.url.slice(0, 600), cid, j.posted || now, now]
    );
    added += r.affectedRows;
  }
  return added;
}

async function run(db) {
  await db.query("CREATE TABLE IF NOT EXISTS job_meta (k VARCHAR(30) NOT NULL PRIMARY KEY, v BIGINT NOT NULL)");
  const key = LIVE ? "last_gov_all" : "last_gov";
  const [m] = await db.query("SELECT v FROM job_meta WHERE k = ?", [key]);
  const now = Date.now();
  if (m.length && now - Number(m[0].v) < GAP_MS) return;
  const [c] = await db.query("SELECT id FROM job_channels WHERE slug = 'govt'");
  if (!c.length) return;
  await db.query("REPLACE INTO job_meta (k, v) VALUES (?, ?)", [key, now]);
  const cid = Number(c[0].id);

  try {
    console.log("Govt UPSC: " + await save(db, cid, "UPSC", "All India", await upsc()) + " new");
  } catch (e) { console.error("Govt UPSC failed: " + e.message); }

  if (!LIVE) return;
  for (let i = 0; i < SITES.length; i++) {
    const s = SITES[i];
    try {
      console.log("Govt " + s[0] + ": " + await save(db, cid, s[0], s[1], await readSite(s)) + " new");
    } catch (e) { console.error("Govt " + s[0] + " failed: " + e.message); }
  }
}

// shows what would be added, saves nothing
async function preview() {
  const out = await Promise.all(SITES.map(async function (s) {
    try {
      const list = await readSite(s);
      return "== " + s[0] + ": " + list.length + list.slice(0, 5).map(function (j) { return "\n- " + j.name.slice(0, 120); }).join("");
    } catch (e) { return "== " + s[0] + ": FAIL " + e.message; }
  }));
  return out.join("\n");
}

module.exports = { run: run, preview: preview };
