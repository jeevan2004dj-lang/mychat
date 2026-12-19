const db = require("../db");

// Role channels. "all" and "other" are special: every job is in "all", unmatched jobs go to "other".
const CHANNELS = [
  ["all", "All Jobs", "\uD83D\uDCBC"],
  ["software", "Software Engineer Jobs", "\uD83D\uDCBB"],
  ["data-analyst", "Data Analyst Jobs", "\uD83D\uDCCA"],
  ["data-science", "Data Scientist and AI Jobs", "\uD83E\uDDEA"],
  ["business-analyst", "Business Analyst Jobs", "\uD83D\uDCC8"],
  ["testing-qa", "Testing and QA Jobs", "\uD83D\uDC1E"],
  ["devops-cloud", "DevOps and Cloud Jobs", "\u2601\uFE0F"],
  ["cybersecurity", "Cyber Security Jobs", "\uD83D\uDD12"],
  ["design", "UI UX and Design Jobs", "\uD83C\uDFA8"],
  ["support-it", "IT Support and Network Jobs", "\uD83D\uDDA5\uFE0F"],
  ["hr", "HR and Recruiter Jobs", "\uD83E\uDD1D"],
  ["sales", "Sales and Business Development Jobs", "\uD83D\uDCB0"],
  ["marketing", "Marketing and Content Jobs", "\uD83D\uDCE3"],
  ["finance", "Finance and Accounts Jobs", "\uD83E\uDDFE"],
  ["banking", "Banking and Insurance Jobs", "\uD83C\uDFE6"],
  ["customer-support", "Customer Support and BPO Jobs", "\uD83C\uDFA7"],
  ["operations", "Operations and Supply Chain Jobs", "\uD83D\uDE9A"],
  ["mechanical", "Mechanical and Manufacturing Jobs", "\u2699\uFE0F"],
  ["electrical", "Electrical and Electronics Jobs", "\u26A1"],
  ["civil", "Civil and Construction Jobs", "\uD83C\uDFD7\uFE0F"],
  ["healthcare", "Healthcare and Pharma Jobs", "\uD83E\uDE7A"],
  ["teaching", "Teaching and Education Jobs", "\uD83C\uDF93"],
  ["legal", "Legal and Compliance Jobs", "\u2696\uFE0F"],
  ["hospitality", "Hospitality and Travel Jobs", "\uD83C\uDFE8"],
  ["retail", "Retail and E-commerce Jobs", "\uD83D\uDECD\uFE0F"],
  ["admin", "Admin and Office Jobs", "\uD83D\uDCC1"],
  ["media", "Media and Creative Jobs", "\uD83C\uDFAC"],
  ["freshers", "Fresher Jobs", "\uD83C\uDF31"],
  ["internships", "Internships", "\uD83C\uDF93"],
  ["remote", "Remote Jobs", "\uD83C\uDFE0"],
  ["other", "Other Jobs", "\uD83D\uDCCC"]
];

// Countries to fetch. Adzuna and Jooble both use these codes (add more any time).
const COUNTRIES = ["in", "us", "gb", "ca", "au", "ae", "sg", "de"];

async function ensureTables() {
  try {
    await db.query(
      "CREATE TABLE IF NOT EXISTS job_channels (" +
      "id INT AUTO_INCREMENT PRIMARY KEY, " +
      "slug VARCHAR(40) NOT NULL, " +
      "name VARCHAR(100) NOT NULL, " +
      "icon VARCHAR(16) NOT NULL DEFAULT '', " +
      "sort_order INT NOT NULL DEFAULT 0, " +
      "UNIQUE KEY uq_job_channel_slug (slug))"
    );

    await db.query(
      "CREATE TABLE IF NOT EXISTS jobs (" +
      "id BIGINT AUTO_INCREMENT PRIMARY KEY, " +
      "source VARCHAR(20) NOT NULL, " +
      "source_id VARCHAR(120) NOT NULL, " +
      "title VARCHAR(200) NOT NULL, " +
      "company VARCHAR(150) NOT NULL DEFAULT '', " +
      "location VARCHAR(150) NOT NULL DEFAULT '', " +
      "country VARCHAR(4) NOT NULL DEFAULT 'in', " +
      "qualification VARCHAR(150) NOT NULL DEFAULT '', " +
      "experience VARCHAR(100) NOT NULL DEFAULT '', " +
      "fresher TINYINT NOT NULL DEFAULT 0, " +
      "remote TINYINT NOT NULL DEFAULT 0, " +
      "internship TINYINT NOT NULL DEFAULT 0, " +
      "description TEXT NULL, " +
      "apply_url VARCHAR(600) NOT NULL, " +
      "channel_id INT NOT NULL, " +
      "posted_ms BIGINT NOT NULL, " +
      "expires_ms BIGINT NULL, " +
      "expiry_known TINYINT NOT NULL DEFAULT 0, " +
      "status VARCHAR(10) NOT NULL DEFAULT 'open', " +
      "closed_ms BIGINT NULL, " +
      "fail_days INT NOT NULL DEFAULT 0, " +
      "last_check_ms BIGINT NOT NULL DEFAULT 0, " +
      "created_ms BIGINT NOT NULL, " +
      "UNIQUE KEY uq_job_source (source, source_id), " +
      "INDEX idx_job_channel (channel_id, status, posted_ms), " +
      "INDEX idx_job_status (status, closed_ms), " +
      "INDEX idx_job_country (country, status, posted_ms))"
    );

    await db.query(
      "CREATE TABLE IF NOT EXISTS job_follows (" +
      "user_id INT NOT NULL, " +
      "channel_id INT NOT NULL, " +
      "last_read_ms BIGINT NOT NULL DEFAULT 0, " +
      "followed_ms BIGINT NOT NULL DEFAULT 0, " +
      "PRIMARY KEY (user_id, channel_id), " +
      "INDEX (channel_id))"
    );

    // Job countries each user wants (empty = India)
    await db.query(
      "CREATE TABLE IF NOT EXISTS job_user_countries (" +
      "user_id INT NOT NULL, " +
      "country VARCHAR(4) NOT NULL, " +
      "PRIMARY KEY (user_id, country))"
    );

    // Channels (only adds the missing ones, never changes existing)
    const rows = CHANNELS.map(function (c, i) { return [c[0], c[1], c[2], i]; });
    await db.query("INSERT IGNORE INTO job_channels (slug, name, icon, sort_order) VALUES ?", [rows]);
    console.log("Job tables ready");
  } catch (e) {
    console.error("Could not set up job tables", e);
  }
}

module.exports = { ensureTables, CHANNELS, COUNTRIES };
