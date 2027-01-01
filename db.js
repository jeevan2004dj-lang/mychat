require("dotenv").config();
const mysql = require("mysql2/promise");

const pool = mysql.createPool({
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT) || 4000,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  ssl: { minVersion: "TLSv1.2", rejectUnauthorized: true, ca: process.env.DB_CA || undefined },
  waitForConnections: true,
  connectionLimit: 5,
  maxIdle: 2,
  idleTimeout: 30000
});

// MySQL does not support "ADD COLUMN IF NOT EXISTS"
const raw = pool.query.bind(pool);
pool.query = function (sql, ...args) {
  if (typeof sql === "string" && /ADD COLUMN IF NOT EXISTS/i.test(sql)) {
    return raw(sql.replace(/ADD COLUMN IF NOT EXISTS/i, "ADD COLUMN"), ...args)
      .catch(function (e) {
        if (e.errno === 1060) return [[], []]; // column already there
        throw e;
      });
  }
  return raw(sql, ...args);
};

module.exports = pool;
