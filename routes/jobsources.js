// routes/jobsources.js
// Jobs straight from company career systems (no keys, no signup).
// Every company is tried on its own. If one fails it is skipped.
// Jobs that disappear from a company page are closed, so only live jobs show.

const crypto = require("crypto");

const UA = "Mozilla/5.0 (compatible; MyChatJobs/1.0)";
const GAP_MS = 6 * 3600000;
const INDIA = /\bindia\b|bengaluru|bangalore|hyderabad|pune|chennai|mumbai|new delhi|delhi|gurgaon|gurugram|noida|kolkata|ahmedabad|kochi|cochin|coimbatore|trivandrum|thiruvananthapuram|jaipur|chandigarh|indore|nagpur|vadodara|mysore|mysuru|bhubaneswar|lucknow|visakhapatnam|mohali|vijayawada|mangalore|nashik/i;

/* ---------- company lists: [name, id] ---------- */
const GREENHOUSE = [
  ["Stripe", "stripe"], ["Airbnb", "airbnb"], ["Databricks", "databricks"], ["Cloudflare", "cloudflare"],
  ["Coinbase", "coinbase"], ["Datadog", "datadog"], ["Elastic", "elastic"], ["MongoDB", "mongodb"],
  ["Twilio", "twilio"], ["Okta", "okta"], ["Zscaler", "zscaler"], ["GitLab", "gitlab"],
  ["Dropbox", "dropbox"], ["Pinterest", "pinterest"], ["HubSpot", "hubspot"], ["Postman", "postman"],
  ["BrowserStack", "browserstack"], ["Sprinklr", "sprinklr"], ["Druva", "druva"],
  ["Razorpay", "razorpaysoftwareprivatelimited"], ["Groww", "groww"], ["PhonePe", "phonepe"],
  ["Lyft", "lyft"], ["Squarespace", "squarespace"], ["Samsara", "samsara"], ["Grammarly", "grammarly"],
  ["Rubrik", "rubrik"], ["Confluent", "confluent"], ["Fivetran", "fivetran"], ["Asana", "asana"],
  ["Figma", "figma"], ["Roblox", "roblox"], ["Unity", "unity3d"], ["Toast", "toast"],
  ["Brex", "brex"], ["Carta", "carta"], ["Gusto", "gusto"], ["Amplitude", "amplitude"],
  ["Mixpanel", "mixpanel"], ["New Relic", "newrelic"], ["PagerDuty", "pagerduty"], ["Cohesity", "cohesity"],
  ["Pure Storage", "purestorage"], ["DocuSign", "docusign"], ["Anthropic", "anthropic"], ["Scale AI", "scaleai"],
  ["Instacart", "instacart"], ["DoorDash", "doordash"], ["Robinhood", "robinhood"], ["Reddit", "reddit"],
  ["Discord", "discord"], ["Duolingo", "duolingo"], ["Chime", "chime"], ["Flexport", "flexport"],
  ["Vimeo", "vimeo"], ["Medallia", "medallia"], ["Sumo Logic", "sumologic"], ["Netskope", "netskope"]
];
const LEVER = [
  ["Meesho", "meesho"], ["CRED", "dreamplug"], ["Spotify", "spotify"], ["Palantir", "palantir"],
  ["Mindtickle", "mindtickle"], ["Whatfix", "whatfix"], ["CleverTap", "clevertap"], ["Gojek", "gojek"],
  ["upGrad", "upgrad"], ["Highspot", "highspot"], ["Kong", "kong"], ["Outreach", "outreach"],
  ["Plaid", "plaid"], ["Paytm", "paytm"], ["Zeta", "zeta"], ["ShareChat", "sharechat"]
];
const ASHBY = [
  ["Notion", "notion"], ["Ramp", "ramp"], ["OpenAI", "openai"], ["Linear", "linear"], ["Deel", "deel"],
  ["Zapier", "zapier"], ["Retool", "retool"], ["Supabase", "supabase"], ["Snowflake", "snowflake"],
  ["Vercel", "vercel"], ["Cohere", "cohere"], ["Rippling", "rippling"], ["Replit", "replit"], ["Mercury", "mercury"]
];
const SMART = [
  ["Visa", "Visa"], ["Bosch", "BoschGroup"], ["Ubisoft", "Ubisoft2"], ["Experian", "Experian"],
  ["ServiceNow", "ServiceNow"], ["Skechers", "Skechers"], ["Square", "Square"], ["McDonalds", "McDonalds"],
  ["LVMH", "LVMH"], ["Sodexo", "Sodexo"], ["Equinix", "Equinix"], ["Western Union", "WesternUnion"],
  ["Wipro", "WiproLimited"], ["Infosys", "Infosys"], ["Freshworks", "Freshworks"]
];
// [name, tenant, data centre, site]
const WORKDAY = [
  ["Philips", "philips", "wd3", "jobs-and-careers"],
  ["NVIDIA", "nvidia", "wd5", "NVIDIAExternalCareerSite"],
  ["Salesforce", "salesforce", "wd12", "External_Career_Site"],
  ["Adobe", "adobe", "wd5", "external_experienced"],
  ["Dell", "dell", "wd1", "External"],
  ["Intel", "intel", "wd1", "External"],
  ["Qualcomm", "qualcomm", "wd5", "External"],
  ["Mastercard", "mastercard", "wd1", "CorporateCareers"],
  ["Walmart", "walmart", "wd5", "WalmartExternal"],
  ["Capital One", "capitalone", "wd12", "Capital_One"],
  ["Wells Fargo", "wellsfargo", "wd1", "WellsFargoJobs"],
  ["HP", "hp", "wd5", "ExternalCareerSite"],
  ["PwC", "pwc", "wd3", "Global_Experienced_Careers"],
  ["KPMG", "kpmg", "wd3", "KPMG"],
  ["Workday", "workday", "wd5", "Workday"],
  ["Thomson Reuters", "thomsonreuters", "wd5", "External_Career_Site"],
  ["Autodesk", "autodesk", "wd1", "Ext"],
  ["Honeywell", "honeywell", "wd5", "Honeywell"],
  ["Citi", "citi", "wd5", "2"],
  ["VMware", "vmware", "wd1", "VMware"],
  ["Boeing", "boeing", "wd1", "EXTERNAL_CAREERS"],
  ["NetApp", "netapp", "wd1", "Careers"],
  ["Broadcom", "broadcom", "wd1", "External_Career"],
  ["AMD", "amd", "wd1", "External"],
  ["Micron", "micron", "wd1", "External"],
  ["PayPal", "paypal", "wd1", "jobs"],
  ["Target", "target", "wd5", "targetcareers"],
  ["Cisco", "cisco", "wd5", "Cisco_Careers"],
  ["Fiserv", "fiserv", "wd5", "EXT"],
  ["FIS", "fis", "wd5", "SearchJobs"],
  ["State Street", "statestreet", "wd1", "Global"],
  ["Cadence", "cadence", "wd1", "External_Careers"],
  ["Synopsys", "synopsys", "wd1", "External"],
  ["Emerson", "emerson", "wd1", "Emerson"],
  ["Nutanix", "nutanix", "wd1", "Nutanix_Careers"],
  ["Zebra", "zebra", "wd1", "Zebra_Careers"],
  ["Western Digital", "wdc", "wd1", "WDC"],
  ["Accenture", "accenture", "wd103", "AccentureCareers"],
  ["Deloitte", "deloitteus", "wd1", "DeloitteCareers"],
  ["EY", "ey", "wd3", "EY_External"]
];
/* ---------- more companies ---------- */
GREENHOUSE.push(
  ["Airtable","airtable"],["Webflow","webflow"],["Twitch","twitch"],["Affirm","affirm"],["SoFi","sofi"],
  ["Etsy","etsy"],["Wayfair","wayfair"],["Nextdoor","nextdoor"],["HashiCorp","hashicorp"],["Sentry","sentry"],
  ["LaunchDarkly","launchdarkly"],["Intercom","intercom"],["Contentful","contentful"],["Celonis","celonis"],
  ["Monzo","monzo"],["Revolut","revolut"],["Klaviyo","klaviyo"],["Snyk","snyk"],["SentinelOne","sentinelone"],
  ["Tenable","tenableinc"],["Rapid7","rapid7"],["Verkada","verkada"],["Anduril","andurilindustries"],
  ["Rivian","rivian"],["Epic Games","epicgames"],["Riot Games","riotgames"],["Glassdoor","glassdoor"],
  ["Udemy","udemy"],["Coursera","coursera"],["Chegg","chegg"],["Yext","yext"],["Thoughtworks","thoughtworks"],
  ["InMobi","inmobi"],["Uniphore","uniphore"],["Observe.AI","observeai"],["Chargebee","chargebee"],
  ["Zenoti","zenoti"],["Hasura","hasura"],["Khatabook","khatabook"],["Pocket FM","pocketfm"],
  ["Lenskart","lenskart"],["Delhivery","delhivery"],["Zoomcar","zoomcar"],["Cars24","cars24gh"],
  ["Gupshup","gupshup"],["Yellow.ai","yellowai"],["Darwinbox","darwinbox"],["Capillary","capillarytechnologies"],
  ["Mindbody","mindbody"],["Veeva","veeva"],["Qualtrics","qualtrics"],["Zuora","zuora"],["Anaplan","anaplan"],
  ["Coupa","coupa"],["Medidata","medidata"],["Blend","blend"],["Opendoor","opendoor"],["Peloton","peloton"],
  ["Stitch Fix","stitchfix"],["Scopely","scopely"],["Zynga","zynga"],["Khan Academy","khanacademy"],
  ["Cockroach Labs","cockroachlabs"],["Pendo","pendo"],["Gong","gongio"],["Lucid","lucidsoftware"],
  ["Appian","appian"],["Sprout Social","sproutsocial"],["Zendesk","zendesk"],["Wiz","wizinc"],
  ["Checkmarx","checkmarx"],["Cybereason","cybereason"],["Tanium","tanium"],["Illumio","illumio"],
  ["Arista","aristanetworks"],["Palo Alto","paloaltonetworks"],["Nutanix GH","nutanixgh"],["Moveworks","moveworks"],
  ["Postman GH","postmanhq"],["Rapido","rapido"],["Ather","atherenergy"],["Zepto","zepto"]
);
LEVER.push(
  ["Cars24 LV","cars24"],["Zetwerk","zetwerk"],["Dunzo","dunzo"],["Unacademy","unacademy"],["Vedantu","vedantu"],
  ["Lendingkart","lendingkart"],["Navi","navi"],["Slice","sliceit"],["Jar","jar"],["Wealthfront","wealthfront"],
  ["Affinity","affinity"],["Mattermost","mattermost"],["Toptal","toptal"],["Gopuff","gopuff"],["Nykaa","nykaa"],
  ["PharmEasy","pharmeasy"],["Urban Company","urbancompany"],["Licious","licious"],["Dream11","dreamsports"],
  ["Ola","olacabs"],["Lucidchart","lucid"],["Mural","mural"],["Webflow LV","webflowlv"],["Eightfold","eightfold"],
  ["Innovaccer","innovaccer"],["Nutanix LV","nutanixlv"]
);
ASHBY.push(
  ["Perplexity","perplexity-ai"],["Cursor","anysphere"],["ElevenLabs","elevenlabs"],["Harvey","harvey"],
  ["ClickHouse","clickhouse"],["PostHog","posthog"],["Benchling","benchling"],["Modal","modal"],
  ["Temporal","temporal"],["Neon","neon"],["PlanetScale","planetscale"],["Hightouch","hightouch"],
  ["dbt Labs","dbtlabs"],["Airbyte","airbyte"],["Writer","writer"],["Runway","runway"],["Glean","glean"],
  ["Sierra","sierra"],["Decagon","decagon"],["Cognition","cognition"],["Mistral","mistral"],
  ["Cresta","cresta"],["Abnormal Security","abnormalsecurity"],["Lattice","lattice"],["Ironclad","ironclad"]
);
SMART.push(
  ["Adidas","adidas"],["Publicis","PublicisGroupe"],["Sopra Steria","SopraSteria"],["Atos","Atos"],
  ["Kantar","Kantar"],["Persistent","PersistentSystems"],["Cyient","Cyient"],["Zensar","Zensar"],
  ["Hexaware","Hexaware"],["Mphasis","Mphasis"],["Burberry","Burberry"],["IKEA","IKEA"],
  ["Cushman","CushmanWakefield"],["Nielsen","Nielsen"],["Siemens Energy","SiemensEnergy"]
);
WORKDAY.push(
  ["Pfizer","pfizer","wd1","PfizerCareers"],["Merck","msd","wd5","SearchJobs"],
  ["Novartis","novartis","wd3","Novartis_Careers"],["Sanofi","sanofi","wd3","SanofiCareers"],
  ["AstraZeneca","astrazeneca","wd3","Careers"],["Bristol Myers","bms","wd5","BMS"],
  ["3M","3m","wd1","Search"],["Schneider Electric","schneiderelectric","wd3","careers"],
  ["Medtronic","medtronic","wd1","MedtronicCareers"],["Thermo Fisher","thermofisher","wd5","ThermoFisherCareers"],
  ["Danaher","danaher","wd1","DanaherJobs"],["Johnson Controls","jci","wd5","JCI"],
  ["Lam Research","lamresearch","wd1","LamCareers"],["Applied Materials","amat","wd1","External"],
  ["Analog Devices","analogdevices","wd1","External"],["NXP","nxp","wd3","careers"],
  ["Marvell","marvell","wd1","MarvellCareers"],["Juniper","juniper","wd5","Juniper"],
  ["Splunk","splunk","wd1","Splunk_Careers"],["Genpact","genpact","wd108","genpact"],
  ["Standard Chartered","scb","wd3","External"],["HSBC","hsbc","wd3","External"],
  ["Nomura","nomura","wd3","Nomura"],["Fidelity","fmr","wd1","FidelityCareers"],
  ["Northern Trust","ntrs","wd1","northerntrust"],["BNY","bnymellon","wd1","Global"],
  ["Moody's","moodys","wd5","Moodys_Careers"],["S&P Global","spgi","wd5","SPGI_Careers"],
  ["Verizon","verizon","wd12","verizon-careers"],["Comcast","comcast","wd5","Comcast_Careers"],
  ["Expedia","expedia","wd5","search"],["GM","generalmotors","wd5","Careers_GM"],
  ["Caterpillar","cat","wd5","CaterpillarCareers"],["Cummins","cummins","wd5","Cummins"],
  ["Dolby","dolby","wd1","dolby"],["Ansys","ansys","wd1","ansys"],["Zoetis","zoetis","wd5","zoetis"],
  ["McKesson","mckesson","wd3","External"],["Cigna","cigna","wd5","cignacareers"],
  ["Elevance","elevancehealth","wd1","ANT"],["Kyndryl","kyndryl","wd5","KyndrylProfessionalCareers"],
  ["DXC","dxctechnology","wd1","DXCJobs"],["NTT Data","nttdata","wd3","nttdata-careers"],
  ["Lowe's","lowes","wd5","LWS_External_CS"],["American Express","aexp","wd5","Amex"],
  ["Prudential","pru","wd5","Careers"],["Lloyds","lbg","wd3","External"],
  ["Barclays","barclays","wd3","External"],["Mercer","mercer","wd3","Mercer"],
  ["Aon","aon","wd1","External"],["Marsh","mmc","wd1","MMC"],["Visa WD","visa","wd5","Visa"],
  ["Ford","ford","wd5","FordCareers"],["Lenovo","lenovo","wd3","LenovoCareers"],
  ["Yahoo","yahoo","wd5","careers"],["Uber WD","uber","wd5","Uber"]
);
/* ---------- remove broken companies ---------- */
const BROKEN = [
  "HubSpot","Postman","BrowserStack","Sprinklr","PhonePe","Grammarly","Confluent","Unity",
  "Amplitude","Cohesity","DocuSign","DoorDash","Vimeo","Medallia","Darwinbox","Capillary",
  "Mindbody","Veeva","Coupa","Medidata","Opendoor","Zynga","Zendesk","Checkmarx",
  "Cybereason","Illumio","Arista","Palo Alto","Nutanix GH","Moveworks","Postman GH","Rapido",
  "Ather","Zepto","CRED","Whatfix","CleverTap","Gojek","upGrad","Kong",
  "Plaid","ShareChat","Retool","Rippling","Cars24 LV","Genpact","Wells Fargo","VMware",
  "NetApp","AMD"
];
[GREENHOUSE, LEVER, ASHBY, SMART, WORKDAY].forEach(function (list) {
  for (let i = list.length - 1; i >= 0; i--) {
    if (BROKEN.includes(list[i][0])) list.splice(i, 1);
  }
});

/* ---------- helpers ---------- */
async function getJson(url, body) {
  const wd = url.includes("myworkdayjobs.com");
  const ms = url.includes("gcsservices.careers.microsoft.com");
  if (wd) await sleep(1500);
  try {
    return await getOnce(url, body);
  } catch (e) {
    if (wd && e.message === "HTTP 429") await sleep(20000);
    else if (ms) await sleep(3000);
    else throw e;
    return getOnce(url, body);
  }
}
function getOnce(url, body) {
  const o = { signal: AbortSignal.timeout(20000), headers: { "User-Agent": UA, Accept: "application/json" } };
  if (body) {
    o.method = "POST";
    o.headers["Content-Type"] = "application/json";
    o.body = JSON.stringify(body);
  }
  return fetch(url, o).then(function (r) {
    if (!r.ok) throw new Error("HTTP " + r.status);
    return r.json();
  });
}
function sleep(ms) { return new Promise(function (ok) { setTimeout(ok, ms); }); }
function clean(s, max) {
  return String(s || "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}
function wdPosted(t, now) {
  t = String(t || "");
  if (/today/i.test(t)) return now;
  if (/yesterday/i.test(t)) return now - 86400000;
  const m = /(\d+)\+?\s*day/i.exec(t);
  return m ? now - Number(m[1]) * 86400000 : now;
}

/* ---------- one fetcher per system. Each gives { jobs: [{id,title,location,url,posted}], complete } ---------- */
async function fGreenhouse(token) {
  const d = await getJson("https://boards-api.greenhouse.io/v1/boards/" + token + "/jobs");
  const jobs = [];
  (d.jobs || []).forEach(function (j) {
    const loc = j.location && j.location.name ? j.location.name : "";
    if (!INDIA.test(loc)) return;
    jobs.push({ id: String(j.id), title: j.title, location: loc, url: j.absolute_url, posted: Date.parse(j.updated_at) });
  });
  return { jobs: jobs, complete: true };
}
async function fLever(slug) {
  const d = await getJson("https://api.lever.co/v0/postings/" + slug + "?mode=json");
  const jobs = [];
  (Array.isArray(d) ? d : []).forEach(function (j) {
    const c = j.categories || {};
    const loc = [c.location].concat(c.allLocations || []).filter(Boolean).join(", ");
    if (!INDIA.test(loc)) return;
    jobs.push({ id: String(j.id), title: j.text, location: loc, url: j.hostedUrl, posted: Number(j.createdAt) });
  });
  return { jobs: jobs, complete: true };
}
async function fAshby(name) {
  const d = await getJson("https://api.ashbyhq.com/posting-api/job-board/" + name);
  const jobs = [];
  (d.jobs || []).forEach(function (j) {
    const loc = [j.location].concat((j.secondaryLocations || []).map(function (x) { return x.location; })).filter(Boolean).join(", ");
    if (!INDIA.test(loc)) return;
    jobs.push({ id: String(j.id), title: j.title, location: loc, url: j.jobUrl || j.applyUrl, posted: Date.parse(j.publishedAt) });
  });
  return { jobs: jobs, complete: true };
}
async function fSmart(id) {
  const jobs = [];
  let total = 0;
  for (let off = 0; off < 500; off += 100) {
    const d = await getJson("https://api.smartrecruiters.com/v1/companies/" + id + "/postings?limit=100&offset=" + off + "&country=in");
    total = Number(d.totalFound) || 0;
    (d.content || []).forEach(function (j) {
      const l = j.location || {};
      jobs.push({
        id: String(j.id), title: j.name, location: [l.city, "India"].filter(Boolean).join(", "),
        url: "https://jobs.smartrecruiters.com/" + id + "/" + j.id, posted: Date.parse(j.releasedDate)
      });
    });
    if (off + 100 >= total) break;
    await sleep(300);
  }
  return { jobs: jobs, complete: jobs.length >= total };
}
async function fWorkday(t, dc, site) {
  const host = t + "." + dc + ".myworkdayjobs.com";
  const jobs = [];
  const now = Date.now();
  let total = 0;
  for (let p = 0; p < 15; p++) {
    const d = await getJson("https://" + host + "/wday/cxs/" + t + "/" + site + "/jobs",
      { appliedFacets: {}, limit: 20, offset: p * 20, searchText: "India" });
    if (p === 0) total = Number(d.total) || 0;
    const list = d.jobPostings || [];
    list.forEach(function (j) {
      const loc = String(j.locationsText || "");
      if (!(INDIA.test(loc) || /\d+\s+locations?/i.test(loc))) return;
      jobs.push({
        id: crypto.createHash("sha1").update(String(j.externalPath)).digest("hex").slice(0, 20),
        title: j.title, location: loc,
        url: "https://" + host + "/en-US/" + site + j.externalPath,
        posted: wdPosted(j.postedOn, now)
      });
    });
    if (list.length < 20 || (p + 1) * 20 >= total) return { jobs: jobs, complete: true };
    await sleep(300);
  }
  return { jobs: jobs, complete: false };
}
async function fMicrosoft() {
  const jobs = [];
  let total = 0;
  for (let pg = 1; pg <= 10; pg++) {
    const d = await getJson("https://gcsservices.careers.microsoft.com/search/api/v1/search?lc=India&l=en_us&pg=" + pg + "&pgSz=20&o=Recent&flt=true");
    const r = d && d.operationResult && d.operationResult.result ? d.operationResult.result : {};
    total = Number(r.totalJobs) || 0;
    const list = r.jobs || [];
    list.forEach(function (j) {
      const locs = j.properties && j.properties.locations ? j.properties.locations : [];
      jobs.push({
        id: String(j.jobId), title: j.title, location: locs.join(", ") || "India",
        url: "https://jobs.careers.microsoft.com/global/en/job/" + j.jobId, posted: Date.parse(j.postingDate)
      });
    });
    if (list.length < 20 || jobs.length >= total) break;
    await sleep(300);
  }
  return { jobs: jobs, complete: jobs.length >= total };
}
async function fAmazon() {
  const jobs = [];
  let total = 0;
  for (let off = 0; off < 500; off += 100) {
    const d = await getJson("https://www.amazon.jobs/en/search.json?normalized_country_code%5B%5D=IND&result_limit=100&offset=" + off + "&sort=recent");
    total = Number(d.hits) || 0;
    const list = d.jobs || [];
    list.forEach(function (j) {
      jobs.push({
        id: String(j.id_icims || j.id), title: j.title, location: j.normalized_location || j.location || "India",
        url: "https://www.amazon.jobs" + j.job_path, posted: Date.parse(j.posted_date)
      });
    });
    if (list.length < 100 || jobs.length >= total) break;
    await sleep(300);
  }
  return { jobs: jobs, complete: jobs.length >= total };
}
const JIBE = [];
async function fJibe(host) {
  const jobs = [];
  let total = 0;
  let all = false;
  for (let pg = 1; pg <= 20; pg++) {
    const d = await getJson("https://" + host + "/api/jobs?country=India&limit=100&page=" + pg);
    total = Number(d.totalCount) || 0;
    const list = d.jobs || [];
    list.forEach(function (x) {
      const j = x.data || x;
      const loc = j.location_name || [j.city, j.state, j.country].filter(Boolean).join(", ");
      if (!INDIA.test(loc + " " + (j.country || ""))) return;
      const id = String(j.slug || j.req_id || "");
      if (!id) return;
      jobs.push({ id: id, title: j.title, location: loc, url: "https://" + host + "/jobs/" + id, posted: Date.parse(j.posted_date || j.update_date) });
    });
    if (list.length < 100 || pg * 100 >= total) { all = true; break; }
    await sleep(300);
  }
  return { jobs: jobs, complete: all };
}
// Jooble by company name: [name, search words, company name match]
const JOOBLE_CO = [
  ["TCS", "Tata Consultancy Services", /tata consultancy|\btcs\b/i],
  ["Google", "Google", /^google\b/i],
  ["Capgemini", "Capgemini", /capgemini/i],
  ["HCLTech", "HCLTech", /\bhcl/i],
  ["Tech Mahindra", "Tech Mahindra", /tech mahindra/i]
];
async function fJoobleCo(key, words, re) {
  const jobs = [];
  for (let pg = 1; pg <= 2; pg++) {
    const d = await getJson("https://jooble.org/api/" + key, { keywords: words, location: "India", page: pg });
    const list = Array.isArray(d && d.jobs) ? d.jobs : [];
       console.log("Jooble " + words + " p" + pg + ": " + list.length + " results, e.g. " + list.slice(0, 3).map(function (x) { return x.company; }).join(" | "));
    list.forEach(function (j) {
      if (!re.test(String(j.company || ""))) return;
      const link = String(j.link || "").trim();
      if (!link) return;
      const id = j.id ? String(j.id) : crypto.createHash("sha1").update(link).digest("hex");
      jobs.push({ id: id, title: j.title, location: j.location, url: link, posted: Date.parse(j.updated) });
    });
    if (list.length < 10) break;
    await sleep(1500);
  }
  return { jobs: jobs, complete: false };
}
let runningCo = false;
async function runCo(db, classify) {
  if (runningCo) return;
  runningCo = true;
  try {
    const key = process.env.JOOBLE_API_KEY;
    if (!key) return;
    await db.query("CREATE TABLE IF NOT EXISTS job_meta (k VARCHAR(30) NOT NULL PRIMARY KEY, v BIGINT NOT NULL)");
    const [m] = await db.query("SELECT v FROM job_meta WHERE k = 'last_jco2'");
    const now = Date.now();
    if (m.length && now - Number(m[0].v) < 24 * 3600000) return;
    await db.query("REPLACE INTO job_meta (k, v) VALUES ('last_jco2', ?)", [now]);
    console.log("Company search started");
    const [chs] = await db.query("SELECT id, slug FROM job_channels");
    const ids = {};
    chs.forEach(function (c) { ids[c.slug] = Number(c.id); });
    for (let i = 0; i < JOOBLE_CO.length; i++) {
      const c = JOOBLE_CO[i];
      try {
        const res = await fJoobleCo(key, c[1], c[2]);
        const sv = await save(db, classify, ids, c[0], "jo:" + c[0].toLowerCase().replace(/\W/g, "") + ":", res.jobs, now);
        console.log("Company " + c[0] + ": " + sv.seen.length + " jobs, " + sv.added + " new");
      } catch (e) {
        console.error("Company " + c[0] + " failed: " + e.message);
        if (/429|403|401/.test(e.message)) break;
      }
      await sleep(1500);
    }
  } catch (e) {
    console.error("Company search failed", e);
  } finally {
    runningCo = false;
  }
}
/* ---------- save and close ---------- */
async function save(db, classify, ids, company, prefix, list, now) {
  const seen = [];
  const rows = [];
  list.forEach(function (j) {
    const title = clean(j.title, 200);
    const url = String(j.url || "").trim();
    if (!title || !url || url.length > 600 || j.id === undefined || j.id === "undefined") return;
    let sid = prefix + j.id;
    if (sid.length > 120) sid = prefix + crypto.createHash("sha1").update(String(j.id)).digest("hex");
    seen.push(sid);
    let posted = Number(j.posted);
    if (!posted || posted > now) posted = now;
    const loc = clean(j.location, 150);
    const slug = classify(title);
    rows.push([
      "ats", sid, title, company, loc, "in",
      /fresher|graduate|entry.level|trainee|campus|new grad|early career/i.test(title) ? 1 : 0,
      /remote|work from home/i.test(title + " " + loc) ? 1 : 0,
      /intern/i.test(title) ? 1 : 0,
      "", url, ids[slug] || ids.other, posted, now
    ]);
  });
  let added = 0;
  for (let i = 0; i < rows.length; i += 200) {
    const [r] = await db.query(
      "INSERT IGNORE INTO jobs (source, source_id, title, company, location, country, fresher, remote, internship, " +
      "description, apply_url, channel_id, posted_ms, created_ms) VALUES ?",
      [rows.slice(i, i + 200)]
    );
    added += r.affectedRows;
  }
  return { added: added, seen: seen };
}
async function closeGone(db, prefix, seen, now) {
  if (!seen.length) return 0;
  const [r] = await db.query(
    "UPDATE jobs SET status = 'closed', closed_ms = ? WHERE source = 'ats' AND source_id LIKE ? AND status = 'open' AND source_id NOT IN (?)",
    [now, prefix + "%", seen]
  );
  return r.affectedRows;
}

/* ---------- main run ---------- */
let running = false;
async function run(db, classify) {
  if (running) return;
  running = true;
  try {
    await db.query("CREATE TABLE IF NOT EXISTS job_meta (k VARCHAR(30) NOT NULL PRIMARY KEY, v BIGINT NOT NULL)");
    const [m] = await db.query("SELECT v FROM job_meta WHERE k = 'last_src2'");
    const now = Date.now();
    if (m.length && now - Number(m[0].v) < GAP_MS) return;
    await db.query("REPLACE INTO job_meta (k, v) VALUES ('last_src2', ?)", [now]);
    console.log("Careers fetch started");

    const [chs] = await db.query("SELECT id, slug FROM job_channels");
    const ids = {};
    chs.forEach(function (c) { ids[c.slug] = Number(c.id); });

    const tasks = [
      { name: "Microsoft", prefix: "ms:", fn: fMicrosoft },
      { name: "Amazon", prefix: "amz:", fn: fAmazon }
    ];
    WORKDAY.forEach(function (c) { tasks.push({ name: c[0], prefix: "wd:" + c[1] + ":", fn: function () { return fWorkday(c[1], c[2], c[3]); } }); });
    GREENHOUSE.forEach(function (c) { tasks.push({ name: c[0], prefix: "gh:" + c[1] + ":", fn: function () { return fGreenhouse(c[1]); } }); });
    LEVER.forEach(function (c) { tasks.push({ name: c[0], prefix: "lv:" + c[1] + ":", fn: function () { return fLever(c[1]); } }); });
    ASHBY.forEach(function (c) { tasks.push({ name: c[0], prefix: "ab:" + c[1] + ":", fn: function () { return fAshby(c[1]); } }); });
    SMART.forEach(function (c) { tasks.push({ name: c[0], prefix: "sr:" + c[1] + ":", fn: function () { return fSmart(c[1]); } }); });
    JIBE.forEach(function (c) { tasks.push({ name: c[0], prefix: "jb:" + c[1] + ":", fn: function () { return fJibe(c[1]); } }); });
    let totalNew = 0, withJobs = 0, failed = 0, closedAll = 0;
    for (let i = 0; i < tasks.length; i++) {
      const t = tasks[i];
      try {
        const res = await t.fn();
        const sv = await save(db, classify, ids, t.name, t.prefix, res.jobs, now);
        let closed = 0;
        if (res.complete && sv.seen.length) closed = await closeGone(db, t.prefix, sv.seen, now);
        totalNew += sv.added;
        closedAll += closed;
        if (sv.seen.length) withJobs++;
        console.log("Careers " + t.name + ": " + sv.seen.length + " India jobs, " + sv.added + " new" + (closed ? ", " + closed + " closed" : ""));
      } catch (e) {
        failed++;
        console.error("Careers " + t.name + " failed: " + e.message);
      }
      await sleep(300);
    }
      try {
      const [dd] = await db.query(
        "UPDATE jobs j JOIN jobs a ON a.source = 'ats' AND a.status = 'open' AND LOWER(a.title) = LOWER(j.title) " +
        "AND (LOWER(j.company) LIKE CONCAT(LOWER(a.company), '%') OR LOWER(a.company) LIKE CONCAT(LOWER(j.company), '%')) " +
        "SET j.status = 'closed', j.closed_ms = ? WHERE j.source = 'jooble' AND j.status = 'open' AND j.company <> ''",
        [now]
      );
      console.log("Duplicates hidden: " + dd.affectedRows);
    } catch (e) {
      console.error("Duplicate check failed: " + e.message);
    }
    console.log("Careers done: " + totalNew + " new, " + closedAll + " closed, " + withJobs + " of " + tasks.length + " companies gave jobs, " + failed + " failed");
  } catch (e) {
    console.error("Careers fetch failed", e);
  } finally {
    running = false;
  }
}

module.exports = { run: run, runCo: runCo };
