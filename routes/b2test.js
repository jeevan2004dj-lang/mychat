// routes/b2test.js - small test for Backblaze B2 upload and download
const express = require("express");
const crypto = require("crypto");
const jwt = require("jsonwebtoken");
const router = express.Router();

function login(req, res, next) {
  try {
    req.user = jwt.verify(String(req.headers.authorization || "").slice(7), process.env.JWT_SECRET);
    next();
  } catch (e) { res.status(401).json({ error: "Please login again" }); }
}

const env = (n) => String(process.env[n] || "").trim();
const enc = (s) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase());
const sha = (s) => crypto.createHash("sha256").update(s).digest("hex");
const hmac = (k, s) => crypto.createHmac("sha256", k).update(s).digest();

// Makes a temporary B2 link. The secret key never leaves the server.
function sign(method, key, seconds, extra) {
  const host = env("B2_ENDPOINT").replace(/^https?:\/\//, "").replace(/\/+$/, "");
  const region = host.split(".")[1];
  const date = new Date().toISOString().replace(/[-:]|\.\d{3}/g, "");
  const scope = date.slice(0, 8) + "/" + region + "/s3/aws4_request";
  const path = "/" + env("B2_BUCKET") + "/" + key.split("/").map(enc).join("/");
  const q = Object.assign({
    "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
    "X-Amz-Credential": env("B2_KEY_ID") + "/" + scope,
    "X-Amz-Date": date,
    "X-Amz-Expires": String(seconds),
    "X-Amz-SignedHeaders": "host"
  }, extra);
  const query = Object.keys(q).sort().map((k) => enc(k) + "=" + enc(q[k])).join("&");
  const request = [method, path, query, "host:" + host + "\n", "host", "UNSIGNED-PAYLOAD"].join("\n");
  const text = ["AWS4-HMAC-SHA256", date, scope, sha(request)].join("\n");
  let k = "AWS4" + env("B2_APP_KEY");
  for (const part of [date.slice(0, 8), region, "s3", "aws4_request"]) k = hmac(k, part);
  return "https://" + host + path + "?" + query + "&X-Amz-Signature=" + hmac(k, text).toString("hex");
}

router.use(login, (req, res, next) => {
  const missing = ["B2_KEY_ID", "B2_APP_KEY", "B2_BUCKET", "B2_ENDPOINT"].filter((n) => !env(n));
  if (missing.length) return res.status(500).json({ error: "Missing in Render: " + missing.join(", ") });
  next();
});

// Sets the bucket's upload rule (CORS), once after each server start
let corsDone = false;
async function setCors() {
  if (corsDone) return;
  const id = env("B2_SETUP_KEY_ID") || env("B2_KEY_ID");
  const secret = env("B2_SETUP_APP_KEY") || env("B2_APP_KEY");
  const call = async (url, options) => {
    const r = await fetch(url, options);
    const d = await r.json();
    if (!r.ok) throw new Error(d.code + " " + d.message);
    return d;
  };
  const a = await call("https://api.backblazeb2.com/b2api/v3/b2_authorize_account", { headers: { Authorization: "Basic " + Buffer.from(id + ":" + secret).toString("base64") } });
  const api = (name, body) => call(a.apiInfo.storageApi.apiUrl + "/b2api/v3/" + name, { method: "POST", headers: { Authorization: a.authorizationToken }, body: JSON.stringify(body) });
  const list = await api("b2_list_buckets", { accountId: a.accountId, bucketName: env("B2_BUCKET") });
  if (!list.buckets.length) throw new Error("Bucket not found");
  await api("b2_update_bucket", {
    accountId: a.accountId,
    bucketId: list.buckets[0].bucketId,
    corsRules: [{ corsRuleName: "mychatUpload", allowedOrigins: ["https://mychat-okno.onrender.com"], allowedHeaders: ["*"], allowedOperations: ["s3_put", "s3_get", "s3_head"], maxAgeSeconds: 3600 }]
  });
  corsDone = true;
}

router.post("/upload", async (req, res) => {
  try { await setCors(); } catch (e) { return res.status(500).json({ error: "CORS setup: " + e.message }); }
  const name = String(req.body.name || "file").replace(/[\/\\"\r\n]/g, "_").slice(-100);
  const key = "b2test/" + crypto.randomBytes(12).toString("hex") + "/" + name;
  res.json({ key: key, url: sign("PUT", key, 3600) });
});

router.get("/download", (req, res) => {
  const key = String(req.query.key || "");
  if (!/^b2test\/[a-f0-9]{24}\/[^\/]+$/.test(key)) return res.status(400).json({ error: "Wrong link" });
  const name = key.split("/")[2];
  res.json({ url: sign("GET", key, 600, { "response-content-disposition": "attachment; filename*=UTF-8''" + enc(name) }) });
});

module.exports = router;
