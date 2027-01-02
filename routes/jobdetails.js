// routes/jobdetails.js
// Gets the full description of company-site jobs and picks out skills,
// experience and qualification. Works in small batches.

const UA = "Mozilla/5.0 (compatible; MyChatJobs/1.0)";
const BATCH = 150;

const SKILLS = [
  "Java", "JavaScript", "TypeScript", "Python", "C++", "C#", "Golang", "Rust", "Ruby", "PHP", "Kotlin", "Swift", "Scala",
  "HTML", "CSS", "React", "Angular", "Vue", "Node.js", "Express", "Spring Boot", "Django", "Flask", ".NET",
  "SQL", "MySQL", "PostgreSQL", "MongoDB", "Redis", "Oracle", "Kafka", "Spark", "Hadoop", "Snowflake",
  "AWS", "Azure", "GCP", "Docker", "Kubernetes", "Terraform", "Jenkins", "Git", "Linux", "CI/CD",
  "REST API", "GraphQL", "Microservices", "Android", "iOS", "Flutter", "React Native",
  "Machine Learning", "Deep Learning", "Data Analysis", "Data Science", "NLP", "Power BI", "Tableau", "Excel",
  "Selenium", "Manual Testing", "Automation Testing", "Figma", "UI/UX", "SAP", "Salesforce",
  "Agile", "Scrum", "Project Management", "Digital Marketing", "SEO", "Sales", "Accounting", "Recruitment",
  "Communication"
];
const SKILL_RE = SKILLS.map(function (s) {
  const p = s.replace(/[.*+?^${}()|[\]\\\/]/g, "\\$&");
  return [s, new RegExp("(^|[^A-Za-z0-9])" + p + "(?![A-Za-z0-9+#])", s === "Excel" || s === "Swift" || s === "Express" || s === "Spark" || s === "Sales" ? "" : "i")];
});
const DEGREES = [
  ["B.Tech / B.E", /\bB\.?\s?Tech\b|\bB\.E\.?(?![A-Za-z])/],
  ["M.Tech", /\bM\.?\s?Tech\b/], ["BCA", /\bBCA\b/], ["MCA", /\bMCA\b/], ["MBA", /\bMBA\b/],
  ["B.Com", /\bB\.?\s?Com\b/], ["B.Sc", /\bB\.?\s?Sc\b/],
  ["Bachelor's degree", /\bbachelor/i], ["Master's degree", /\bmaster(['\u2019]s|s)? (degree|of|in)\b/i],
  ["PhD", /\bph\.?\s?d\b/i], ["Diploma", /\bdiploma\b/i]
];

function text(html) {
  let s = String(html || "");
  s = s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
  s = s.replace(/<\/(p|li|div|h\d|ul|ol)>|<br\s*\/?>/gi, "\n").replace(/<[^>]*>/g, " ");
  s = s.replace(/&nbsp;/g, " ").replace(/&#39;|&rsquo;/g, "'").replace(/&amp;/g, "&");
  return s.replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n").trim();
}

function pick(desc) {
  const skills = SKILL_RE.filter(function (x) { return x[1].test(desc); }).map(function (x) { return x[0]; });
  let exp = "";
  const m = /(\d{1,2})\s*(\+)?\s*(?:(?:-|\u2013|to)\s*(\d{1,2})\s*(\+)?\s*)?(?:years?|yrs?)\b[^.\n]{0,60}?experience/i.exec(desc) ||
    /experience[^.\n]{0,30}?(\d{1,2})\s*(\+)?\s*(?:(?:-|\u2013|to)\s*(\d{1,2})\s*(\+)?\s*)?(?:years?|yrs?)\b/i.exec(desc);
  if (m) exp = m[3] ? m[1] + "-" + m[3] + " years" : m[1] + (m[2] ? "+" : "") + " years";
  const deg = DEGREES.filter(function (x) { return x[1].test(desc); }).map(function (x) { return x[0]; });
  return {
    skills: skills.slice(0, 20).join(", ").slice(0, 400),
    experience: exp,
    qualification: deg.slice(0, 4).join(", ").slice(0, 150)
  };
}

function sleep(ms) { return new Promise(function (ok) { setTimeout(ok, ms); }); }
async function getJson(url) {
  const r = await fetch(url, { signal: AbortSignal.timeout(20000), headers: { "User-Agent": UA, Accept: "application/json" } });
  if (!r.ok) { const e = new Error("HTTP " + r.status); e.status = r.status; throw e; }
  return r.json();
}

// Some systems only give lists, so one list is read once per batch
async function fromList(cache, key, load) {
  if (!cache[key]) cache[key] = load();
  return cache[key];
}
async function amazonList() {
  const map = {};
  for (let off = 0; off < 500; off += 100) {
    const d = await getJson("https://www.amazon.jobs/en/search.json?normalized_country_code%5B%5D=IND&result_limit=100&offset=" + off + "&sort=recent");
    (d.jobs || []).forEach(function (j) {
      map[String(j.id_icims || j.id)] = [j.description, j.basic_qualifications, j.preferred_qualifications].join("\n");
    });
    if ((d.jobs || []).length < 100) break;
    await sleep(300);
  }
  return map;
}
async function ashbyList(name) {
  const d = await getJson("https://api.ashbyhq.com/posting-api/job-board/" + name);
  const map = {};
  (d.jobs || []).forEach(function (j) { map[String(j.id)] = j.descriptionPlain || j.descriptionHtml; });
  return map;
}

async function describe(job, cache) {
  const p = String(job.source_id).split(":");
  const type = p[0], co = p[1], id = p.slice(2).join(":");
  if (type === "gh") {
    return (await getJson("https://boards-api.greenhouse.io/v1/boards/" + co + "/jobs/" + id)).content;
  }
  if (type === "lv") {
    const d = await getJson("https://api.lever.co/v0/postings/" + co + "/" + id);
    const lists = (d.lists || []).map(function (l) { return l.text + "\n" + l.content; });
    return [d.descriptionPlain].concat(lists, d.additionalPlain).join("\n");
  }
  if (type === "ab") {
    return (await fromList(cache, "ab:" + co, function () { return ashbyList(co); }))[id];
  }
  if (type === "sr") {
    const d = await getJson("https://api.smartrecruiters.com/v1/companies/" + co + "/postings/" + id);
    const s = (d.jobAd && d.jobAd.sections) || {};
    return [s.jobDescription, s.qualifications, s.additionalInformation].map(function (x) { return x ? x.text : ""; }).join("\n");
  }
  if (type === "wd") {
    const m = /^https:\/\/([a-z0-9-]+)\.(wd\d+)\.myworkdayjobs\.com\/en-US\/([^/]+)(\/job\/.+)$/i.exec(job.apply_url);
    if (!m) return "";
    await sleep(2500);
    const d = await getJson("https://" + m[1] + "." + m[2] + ".myworkdayjobs.com/wday/cxs/" + m[1] + "/" + m[3] + m[4]);
    return d.jobPostingInfo && d.jobPostingInfo.jobDescription;
  }
  if (p[0] === "amz") {
    return (await fromList(cache, "amz", amazonList))[p[1]];
  }
  if (p[0] === "ms") {
    const d = await getJson("https://gcsservices.careers.microsoft.com/search/api/v1/job/" + p[1] + "?lang=en_us");
    const r = (d.operationResult && d.operationResult.result) || {};
    return [r.description, r.qualifications, r.responsibilities].join("\n");
  }
  return "";
}

async function ensure(db) {
  const cols = [
    "skills VARCHAR(400) NOT NULL DEFAULT ''",
    "detail_state TINYINT NOT NULL DEFAULT 0",
    "detail_tries TINYINT NOT NULL DEFAULT 0"
  ];
  for (let i = 0; i < cols.length; i++) {
    try { await db.query("ALTER TABLE jobs ADD COLUMN " + cols[i]); }
    catch (e) { if (e.code !== "ER_DUP_FIELDNAME") throw e; }
  }
}

let running = false;
async function run(db) {
  if (running) return;
  running = true;
  try {
    const [rows] = await db.query(
      "SELECT id, source_id, apply_url FROM jobs WHERE source = 'ats' AND status = 'open' " +
      "AND detail_state = 0 AND detail_tries < 3 ORDER BY RAND() LIMIT " + BATCH
    );
    const cache = {};
    const busy = {};
    let ok = 0, skipped = 0;
    for (let i = 0; i < rows.length; i++) {
      const job = rows[i];
      const site = job.source_id.split(":").slice(0, 2).join(":");
      if (busy[site]) { skipped++; continue; }
      try {
        const desc = text(await describe(job, cache)).slice(0, 15000);
        if (desc.length < 200) {
          await db.query("UPDATE jobs SET detail_tries = detail_tries + 1 WHERE id = ?", [job.id]);
        } else {
          const f = pick(desc);
          await db.query(
            "UPDATE jobs SET description = ?, skills = ?, experience = ?, qualification = ?, detail_state = 1 WHERE id = ?",
            [desc, f.skills, f.experience, f.qualification, job.id]
          );
          ok++;
        }
      } catch (e) {
        if (e.status === 429 || /not valid JSON/.test(e.message)) { busy[site] = true; console.log("Job details: " + site + " is busy, trying later"); continue; }
        await db.query("UPDATE jobs SET detail_tries = detail_tries + 1 WHERE id = ?", [job.id]);
        console.error("Job details " + job.source_id + " failed: " + e.message);
      }
      await sleep(300);
    }
    console.log("Job details: " + ok + " of " + rows.length + " filled, " + skipped + " left for later");
  } finally {
    running = false;
  }
}

module.exports = { ensure: ensure, run: run, pick: pick, text: text };
