// SQLite adapters for the repository interfaces in Design Class Model 4
// (QuoteRepository, JobRepository, ...). Control classes only see these methods,
// never SQL, so the database could be swapped without touching the services.

const { QuoteVersion } = require('../domain/QuoteVersion');
const { Job, Crew } = require('../domain/Job');
const { ReadinessChecklist } = require('../domain/ReadinessChecklist');

const json = (s) => (s ? JSON.parse(s) : null);

class PriceBookRepository {
  constructor(db) {
    this.db = db;
  }
  settings() {
    const rows = this.db.prepare('SELECT key, value FROM settings').all();
    const s = Object.fromEntries(rows.map((r) => [r.key, r.value]));
    return {
      companyName: s.company_name,
      officeManagerEmail: s.office_manager_email,
      hstRate: Number(s.hst_rate),
      depositRate: Number(s.deposit_rate),
      quoteValidityDays: Number(s.quote_validity_days),
      permitHeightMm: Number(s.permit_height_mm),
      permitAreaSqFt: s.permit_area_sqft ? Number(s.permit_area_sqft) : null,
      workingDays: s.working_days.split(',').map(Number),
    };
  }
  load() {
    const materials = new Map(
      this.db
        .prepare(
          `SELECT m.id, m.name, m.unit, m.unit_cost AS unitCost, m.supplier_id AS supplierId, s.name AS supplierName
           FROM materials m JOIN suppliers s ON s.id = m.supplier_id`
        )
        .all()
        .map((m) => [m.id, m])
    );
    const styles = new Map();
    for (const s of this.db
      .prepare(
        `SELECT id, name, kind, labour_rate AS labourRate, labour_basis AS labourBasis,
                markup_rate AS markupRate, max_post_spacing_ft AS maxPostSpacingFt FROM styles ORDER BY id`
      )
      .all()) {
      styles.set(s.id, { ...s, rules: [] });
    }
    for (const r of this.db
      .prepare(
        `SELECT style_id AS styleId, material_id AS materialId, basis, qty_per_basis AS qtyPerBasis,
                waste_factor AS wasteFactor FROM construction_rules ORDER BY id`
      )
      .all()) {
      styles.get(r.styleId).rules.push(r);
    }
    const suppliers = this.db.prepare('SELECT id, name, email FROM suppliers ORDER BY id').all();
    return { materials, styles, suppliers };
  }
}

class EstimateRepository {
  constructor(db) {
    this.db = db;
  }
  create(input, userId, now) {
    return this.db.transaction(() => {
      const c = this.db
        .prepare('INSERT INTO customers (name, email, phone) VALUES (?, ?, ?)')
        .run(input.customer.name, input.customer.email, input.customer.phone || null);
      const e = this.db
        .prepare(
          `INSERT INTO estimates (customer_id, site_address, notes, status, created_by, created_at, updated_at)
           VALUES (?, ?, ?, 'Draft', ?, ?, ?)`
        )
        .run(c.lastInsertRowid, input.siteAddress, input.notes || '', userId, now, now);
      this.writeElements(e.lastInsertRowid, input.elements);
      return Number(e.lastInsertRowid);
    })();
  }
  update(id, input, now) {
    this.db.transaction(() => {
      const row = this.db.prepare('SELECT customer_id FROM estimates WHERE id = ?').get(id);
      this.db
        .prepare('UPDATE customers SET name = ?, email = ?, phone = ? WHERE id = ?')
        .run(input.customer.name, input.customer.email, input.customer.phone || null, row.customer_id);
      this.db
        .prepare('UPDATE estimates SET site_address = ?, notes = ?, updated_at = ? WHERE id = ?')
        .run(input.siteAddress, input.notes || '', now, id);
      this.db.prepare('DELETE FROM layout_elements WHERE estimate_id = ?').run(id);
      this.writeElements(id, input.elements);
    })();
  }
  writeElements(estimateId, elements) {
    const ins = this.db.prepare(
      'INSERT INTO layout_elements (estimate_id, position, kind, style_id, data_json) VALUES (?, ?, ?, ?, ?)'
    );
    elements.forEach((el, i) => ins.run(estimateId, i, el.kind, el.styleId, JSON.stringify(el)));
  }
  setStatus(id, status) {
    this.db.prepare('UPDATE estimates SET status = ? WHERE id = ?').run(status, id);
  }
  findById(id) {
    const row = this.db
      .prepare(
        `SELECT e.*, c.name AS c_name, c.email AS c_email, c.phone AS c_phone, s.name AS created_by_name
         FROM estimates e JOIN customers c ON c.id = e.customer_id LEFT JOIN staff s ON s.id = e.created_by
         WHERE e.id = ?`
      )
      .get(id);
    if (!row) return null;
    const elements = this.db
      .prepare('SELECT data_json FROM layout_elements WHERE estimate_id = ? ORDER BY position')
      .all(id)
      .map((r) => JSON.parse(r.data_json));
    const quote = this.db.prepare('SELECT id FROM quotes WHERE estimate_id = ?').get(id);
    const versions = quote
      ? this.db
          .prepare(
            `SELECT id, version_no AS versionNo, token, status, sent_at AS sentAt, expires_on AS expiresOn,
                    accepted_name AS acceptedName, accepted_at AS acceptedAt
             FROM quote_versions WHERE quote_id = ? ORDER BY version_no DESC`
          )
          .all(quote.id)
      : [];
    return {
      id: row.id,
      estimateNo: 'E-' + String(row.id).padStart(4, '0'),
      customer: { name: row.c_name, email: row.c_email, phone: row.c_phone },
      siteAddress: row.site_address,
      notes: row.notes,
      status: row.status,
      createdBy: row.created_by_name,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      elements,
      quote: quote ? { id: quote.id, quoteNo: 'Q-' + String(quote.id).padStart(4, '0'), versions } : null,
    };
  }
  findAll() {
    return this.db
      .prepare(
        `SELECT e.id, e.site_address AS siteAddress, e.status, e.updated_at AS updatedAt, c.name AS customerName,
                (SELECT qv.status FROM quotes q JOIN quote_versions qv ON qv.quote_id = q.id
                  WHERE q.estimate_id = e.id ORDER BY qv.version_no DESC LIMIT 1) AS quoteStatus
         FROM estimates e JOIN customers c ON c.id = e.customer_id ORDER BY e.id DESC`
      )
      .all();
  }
}

class QuoteRepository {
  constructor(db) {
    this.db = db;
  }
  ensureQuote(estimateId) {
    const q = this.db.prepare('SELECT id FROM quotes WHERE estimate_id = ?').get(estimateId);
    if (q) return q.id;
    return Number(this.db.prepare('INSERT INTO quotes (estimate_id) VALUES (?)').run(estimateId).lastInsertRowid);
  }
  addVersion(quoteId, v) {
    const next =
      this.db.prepare('SELECT COALESCE(MAX(version_no), 0) + 1 AS n FROM quote_versions WHERE quote_id = ?').get(quoteId).n;
    this.db
      .prepare(
        `INSERT INTO quote_versions (quote_id, version_no, token, status, sent_at, expires_on, elements_json, takeoff_json, price_json)
         VALUES (?, ?, ?, 'Sent', ?, ?, ?, ?, ?)`
      )
      .run(quoteId, next, v.token, v.sentAt, v.expiresOn, JSON.stringify(v.elements), JSON.stringify(v.takeoff), JSON.stringify(v.price));
    return next;
  }
  versionsOf(quoteId) {
    return this.db
      .prepare('SELECT token FROM quote_versions WHERE quote_id = ? ORDER BY version_no')
      .all(quoteId)
      .map((r) => this.findVersionByToken(r.token));
  }
  findVersionByToken(token) {
    const r = this.db
      .prepare(
        `SELECT qv.*, q.estimate_id, e.site_address, e.notes, c.name AS c_name, c.email AS c_email, c.phone AS c_phone,
                (SELECT MAX(version_no) FROM quote_versions WHERE quote_id = qv.quote_id) AS latest
         FROM quote_versions qv JOIN quotes q ON q.id = qv.quote_id
         JOIN estimates e ON e.id = q.estimate_id JOIN customers c ON c.id = e.customer_id
         WHERE qv.token = ?`
      )
      .get(token);
    if (!r) return null;
    return new QuoteVersion({
      id: r.id,
      quoteId: r.quote_id,
      quoteNo: 'Q-' + String(r.quote_id).padStart(4, '0'),
      estimateId: r.estimate_id,
      versionNo: r.version_no,
      latestVersionNo: r.latest,
      token: r.token,
      status: r.status,
      sentAt: r.sent_at,
      expiresOn: r.expires_on,
      customer: { name: r.c_name, email: r.c_email, phone: r.c_phone },
      siteAddress: r.site_address,
      notes: r.notes,
      elements: json(r.elements_json),
      takeoff: json(r.takeoff_json),
      price: json(r.price_json),
      acceptedName: r.accepted_name,
      acceptedAt: r.accepted_at,
      declinedAt: r.declined_at,
    });
  }
  // save(v.quote()) from the sequence diagram: persists every version's state.
  save(quote) {
    const upd = this.db.prepare(
      'UPDATE quote_versions SET status = ?, accepted_name = ?, accepted_at = ?, declined_at = ? WHERE id = ?'
    );
    for (const v of quote.versions) upd.run(v.status, v.acceptedName, v.acceptedAt, v.declinedAt, v.id);
  }
}

class CrewRepository {
  constructor(db) {
    this.db = db;
  }
  findAll() {
    return this.db
      .prepare('SELECT c.id FROM crews c ORDER BY c.id')
      .all()
      .map((r) => this.findById(r.id));
  }
  findById(id) {
    const r = this.db
      .prepare(
        `SELECT c.id, c.name, s.id AS lh_id, s.name AS lh_name, s.email AS lh_email
         FROM crews c JOIN staff s ON s.id = c.lead_hand_id WHERE c.id = ?`
      )
      .get(id);
    if (!r) return null;
    const booked = new Map(
      this.db
        .prepare('SELECT install_date, id FROM jobs WHERE crew_id = ? AND install_date IS NOT NULL')
        .all(id)
        .map((j) => [j.install_date, j.id])
    );
    return new Crew({ id: r.id, name: r.name, leadHand: { id: r.lh_id, name: r.lh_name, email: r.lh_email }, bookedDates: booked });
  }
  findByLeadHand(staffId) {
    const r = this.db.prepare('SELECT id FROM crews WHERE lead_hand_id = ?').get(staffId);
    return r ? this.findById(r.id) : null;
  }
}

class JobRepository {
  constructor(db) {
    this.db = db;
  }
  save(job) {
    this.db.transaction(() => {
      if (!job.id) {
        const r = this.db
          .prepare(
            `INSERT INTO jobs (quote_version_id, status, permit_required, created_at) VALUES (?, ?, ?, ?)`
          )
          .run(job.quoteVersionId, job.status, job.permitRequired ? 1 : 0, job.createdAt);
        job.id = Number(r.lastInsertRowid);
        job.jobNo = 'J-' + String(job.id).padStart(4, '0');
      } else {
        this.db
          .prepare('UPDATE jobs SET status = ?, crew_id = ?, install_date = ?, completed_at = ? WHERE id = ?')
          .run(job.status, job.crewId, job.installDate, job.completedAt || null, job.id);
      }
      const upsertItem = this.db.prepare(
        `INSERT INTO readiness_items (job_id, kind, data_json, updated_by, updated_at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (job_id, kind) DO UPDATE SET data_json = excluded.data_json,
           updated_by = excluded.updated_by, updated_at = excluded.updated_at`
      );
      for (const item of job.checklist.items) {
        upsertItem.run(job.id, item.kind, JSON.stringify(item.toData()), item.updatedBy, item.updatedAt);
      }
      for (const order of job.orders) {
        if (order.id) continue;
        const o = this.db.prepare('INSERT INTO supplier_orders (job_id, supplier_id) VALUES (?, ?)').run(job.id, order.supplierId);
        order.id = Number(o.lastInsertRowid);
        const insLine = this.db.prepare(
          'INSERT INTO order_lines (order_id, material_id, material_name, unit, quantity) VALUES (?, ?, ?, ?, ?)'
        );
        for (const l of order.lines) insLine.run(order.id, l.materialId, l.materialName, l.unit, l.quantity);
      }
      const hasUsage = this.db.prepare('SELECT COUNT(*) AS n FROM usage_records WHERE job_id = ?').get(job.id).n;
      if (!hasUsage && job.usage.length) {
        const insUsage = this.db.prepare(
          `INSERT INTO usage_records (job_id, material_id, takeoff_qty, short_qty, leftover_qty, recorded_by, recorded_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        );
        for (const u of job.usage) {
          insUsage.run(job.id, u.materialId, u.takeoffQty, u.shortQty, u.leftoverQty, u.recordedBy, u.recordedAt);
        }
      }
    })();
  }

  findById(id) {
    const r = this.db
      .prepare(
        `SELECT j.*, cr.name AS crew_name, qv.token FROM jobs j
         JOIN quote_versions qv ON qv.id = j.quote_version_id
         LEFT JOIN crews cr ON cr.id = j.crew_id WHERE j.id = ?`
      )
      .get(id);
    if (!r) return null;
    const v = new QuoteRepository(this.db).findVersionByToken(r.token);
    const checklist = new ReadinessChecklist();
    const order = { Acceptance: 0, Deposit: 1, Locate: 2, Permit: 3 };
    this.db
      .prepare('SELECT * FROM readiness_items WHERE job_id = ?')
      .all(id)
      .sort((a, b) => order[a.kind] - order[b.kind])
      .forEach((it) =>
        checklist.addItem(
          ReadinessChecklist.restoreItem(it.kind, JSON.parse(it.data_json), {
            id: it.id,
            updatedBy: it.updated_by,
            updatedAt: it.updated_at,
          })
        )
      );
    const orders = this.db
      .prepare(
        `SELECT o.id, o.supplier_id AS supplierId, s.name AS supplierName, s.email AS supplierEmail
         FROM supplier_orders o JOIN suppliers s ON s.id = o.supplier_id WHERE o.job_id = ? ORDER BY o.id`
      )
      .all(id)
      .map((o) => ({
        ...o,
        lines: this.db
          .prepare('SELECT material_id AS materialId, material_name AS materialName, unit, quantity FROM order_lines WHERE order_id = ? ORDER BY id')
          .all(o.id),
      }));
    const usage = this.db
      .prepare(
        `SELECT u.material_id AS materialId, m.name AS materialName, m.unit, u.takeoff_qty AS takeoffQty,
                u.short_qty AS shortQty, u.leftover_qty AS leftoverQty, u.recorded_by AS recordedBy, u.recorded_at AS recordedAt
         FROM usage_records u JOIN materials m ON m.id = u.material_id WHERE u.job_id = ? ORDER BY u.id`
      )
      .all(id)
      .map((u) => ({ ...u, usedQty: u.takeoffQty + u.shortQty - u.leftoverQty }));

    return Job.restore({
      id: r.id,
      jobNo: 'J-' + String(r.id).padStart(4, '0'),
      quoteVersionId: r.quote_version_id,
      quoteNo: v.quoteNo,
      quoteToken: v.token,
      customer: v.customer,
      siteAddress: v.siteAddress,
      notes: v.notes,
      elements: v.elements(),
      takeoff: v.takeoff(),
      price: v.price,
      permitRequired: Boolean(r.permit_required),
      status: r.status,
      crewId: r.crew_id,
      crewName: r.crew_name,
      installDate: r.install_date,
      createdAt: r.created_at,
      completedAt: r.completed_at,
      checklist,
      orders,
      usage,
    });
  }

  findAll({ crewId } = {}) {
    const ids = crewId
      ? this.db.prepare('SELECT id FROM jobs WHERE crew_id = ? ORDER BY install_date, id').all(crewId)
      : this.db.prepare('SELECT id FROM jobs ORDER BY id DESC').all();
    return ids.map((r) => this.findById(r.id));
  }
}

class StaffRepository {
  constructor(db) {
    this.db = db;
  }
  findAll() {
    return this.db.prepare('SELECT id, name, email, role FROM staff WHERE active = 1 ORDER BY id').all();
  }
  findById(id) {
    return this.db.prepare('SELECT id, name, email, role FROM staff WHERE id = ? AND active = 1').get(id) || null;
  }
}

class AuditLog {
  constructor(db) {
    this.db = db;
  }
  record(entity, entityId, action, detail, userName, at) {
    this.db
      .prepare('INSERT INTO audit_log (entity, entity_id, action, detail, user_name, at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(entity, entityId, action, detail, userName, at);
  }
  forEntity(entity, entityId) {
    return this.db
      .prepare('SELECT action, detail, user_name AS userName, at FROM audit_log WHERE entity = ? AND entity_id = ? ORDER BY id DESC')
      .all(entity, entityId);
  }
}

module.exports = {
  PriceBookRepository,
  EstimateRepository,
  QuoteRepository,
  CrewRepository,
  JobRepository,
  StaffRepository,
  AuditLog,
};
