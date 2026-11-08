require("dotenv").config();
const express = require("express");
const path = require("path");
const db = require("./db");

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

app.use("/api/auth", require("./routes/auth"));

app.get("/api/health", async (req, res) => {
  try {
    await db.query("SELECT 1");
    res.json({ ok: true, database: "connected" });
  } catch (e) {
    res.status(500).json({ ok: false, database: "not connected" });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log("MyChat running on http://localhost:" + PORT);
});
