// Timer jobs sleep until something is due. Any change to their table wakes them.
const db = require("./db");
const jobs = [];
const raw = db.query.bind(db);
db.query = function (sql) {
  const p = raw.apply(null, arguments);
  const s = typeof sql === "string" ? sql : (sql && sql.sql) || "";
  if (/^\s*(insert|update|delete|replace)/i.test(s)) {
    const wake = () => jobs.forEach(j => { if (j.tables.test(s)) j.dirty = true; });
    p.then(wake, wake);
  }
  return p;
};
// nextSql returns one column "t": next due time in ms, 0 = run now, NULL = nothing
function job(run, tables, backupMin, nextSql) {
  const j = { tables: new RegExp("\\b(" + tables + ")\\b", "i"), dirty: true, next: null, checked: 0 };
  jobs.push(j);
  let busy = false;
  return async function () {
    if (busy) return;
    busy = true;
    try {
      const now = Date.now();
      if (j.dirty || now - j.checked >= backupMin * 60000 - 1000) {
        j.dirty = false;
        j.checked = now;
        try {
          const [r] = await raw(nextSql);
          j.next = r[0] && r[0].t !== null ? Number(r[0].t) : null;
        } catch (e) { console.error("timer check", e.message); j.next = 0; }
      }
      if (j.next !== null && j.next <= Date.now()) {
        await run();
        j.dirty = true;
      }
    } catch (e) { console.error(e); }
    finally { busy = false; }
  };
}
module.exports = { job };
