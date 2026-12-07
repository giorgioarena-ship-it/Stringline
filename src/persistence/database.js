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
  if (!hasSchema) {
    db.exec(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'));
    seed(db);
  }
  return db;
}

module.exports = { openDatabase };
