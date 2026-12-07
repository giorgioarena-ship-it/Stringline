// <<test>> adapter for the EmailGateway interface (Design Class Model 4).
// SIMULATED: nothing is really emailed. Messages are stored in the outbox table and
// shown on the /outbox page so the demo can follow every email the system "sends".

class FakeEmailGateway {
  constructor(db) {
    this.db = db;
  }
  send(to, subject, body, now = new Date().toISOString()) {
    this.db.prepare('INSERT INTO outbox (to_addr, subject, body, sent_at) VALUES (?, ?, ?, ?)').run(to, subject, body, now);
  }
  all() {
    return this.db.prepare('SELECT id, to_addr AS "to", subject, body, sent_at AS sentAt FROM outbox ORDER BY id DESC').all();
  }
}

module.exports = { FakeEmailGateway };
