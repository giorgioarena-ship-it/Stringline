// Opens the SQLite database and creates + seeds it on first run.

const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');
const { seed } = require('./seed');

function openDatabase(file = path.join(__dirname, '..', '..', 'data', 'stringline.db'), { reset = false } = {}) {
  if (file !== ':memory:') {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    if (reset && fs.existsSync(file)) fs.unlinkSync(file);
  }
  const db = new Database(file);
  db.pragma('foreign_keys = ON');
  const hasSchema = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='settings'").get();
  if (!hasSchema) createAndSeed(db);
  return db;
}

function createAndSeed(db) {
  db.exec(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'));
  seed(db);
}

// Puts the open database back to the seeded demo data: every estimate, quote, job, email
// and history entry is removed, and numbering starts again at 1. Runs as one transaction,
// so a failure leaves the data exactly as it was.
function resetDemoData(db) {
  const tables = db
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")
    .all()
    .map((t) => t.name);
  db.pragma('foreign_keys = OFF');
  try {
    db.transaction(() => {
      tables.forEach((t) => db.exec(`DROP TABLE IF EXISTS "${t}"`));
      createAndSeed(db);
    })();
  } finally {
    db.pragma('foreign_keys = ON');
  }
}

module.exports = { openDatabase, resetDemoData };
