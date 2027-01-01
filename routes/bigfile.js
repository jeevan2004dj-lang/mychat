<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Big file</title>
<style>
:root{color-scheme:light dark}
body{font-family:system-ui,sans-serif;text-align:center;padding:48px 20px}
#name{font-weight:700;word-break:break-all}
button{background:#1a9c5a;color:#fff;border:0;border-radius:24px;padding:14px 32px;font-size:16px}
</style>
</head>
<body>
<h2>📦 Big file</h2>
<p id="name">Loading...</p>
<p id="info"></p>
<button id="btn" hidden>Download</button>
<script>
var id = Number(new URLSearchParams(location.search).get("id"));
var $ = function (x) { return document.getElementById(x); };
async function api(path, method) {
  var r = await fetch("/api/bigfile/" + id + path, { method: method || "GET", headers: { Authorization: "Bearer " + localStorage.getItem("mychat_token") } });
  var d = await r.json();
  if (!r.ok) throw new Error(d.error || "Server error");
  return d;
}
function fail(e) { $("name").textContent = e.message; $("info").textContent = ""; $("btn").hidden = true; }
api("/link").then(function (d) {
  $("name").textContent = d.name;
  $("info").textContent = (d.size / 1048576).toFixed(1) + " MB. Available until " + new Date(d.expires).toLocaleString();
  $("btn").hidden = false;
}).catch(fail);
$("btn").onclick = async function () {
  try {
    var d = await api("/link");
    location.href = d.url;
    await api("/downloaded", "POST");
    $("info").textContent = "Download started. Check your Downloads.";
  } catch (e) { fail(e); }
};
</script>
</body>
</html>
