-- Stringline prototype schema (SQLite).
-- Follows the domain model. Snapshots (layout, takeoff, price) are stored as JSON on
-- each quote version because a sent/accepted version is read-only (NFR-12, Domain decision 3).

PRAGMA foreign_keys = ON;

CREATE TABLE settings (
  key   TEXT PRIMARY KEY,
  value TEXT
);

CREATE TABLE staff (
  id     INTEGER PRIMARY KEY,
  name   TEXT NOT NULL,
  email  TEXT NOT NULL UNIQUE,
  role   TEXT NOT NULL CHECK (role IN ('Estimator', 'OfficeManager', 'LeadHand')),
  active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE crews (
  id           INTEGER PRIMARY KEY,
  name         TEXT NOT NULL,
  lead_hand_id INTEGER NOT NULL REFERENCES staff(id)
);

-- Price book (FR-41, FR-42)
CREATE TABLE suppliers (
  id    INTEGER PRIMARY KEY,
  name  TEXT NOT NULL,
  email TEXT NOT NULL
);

CREATE TABLE materials (
  id          INTEGER PRIMARY KEY,
  name        TEXT NOT NULL,
  unit        TEXT NOT NULL,
  unit_cost   REAL NOT NULL CHECK (unit_cost >= 0),
  supplier_id INTEGER NOT NULL REFERENCES suppliers(id)
);

CREATE TABLE styles (
  id                   INTEGER PRIMARY KEY,
  name                 TEXT NOT NULL,
  kind                 TEXT NOT NULL CHECK (kind IN ('Fence', 'Deck')),
  labour_rate          REAL NOT NULL,
  labour_basis         TEXT NOT NULL CHECK (labour_basis IN ('PerLinearFoot', 'PerSqFt')),
  markup_rate          REAL NOT NULL,
  max_post_spacing_ft  REAL NOT NULL DEFAULT 8
);

-- Resolves the Style <-> Material many-to-many (Domain decision 1).
CREATE TABLE construction_rules (
  id            INTEGER PRIMARY KEY,
  style_id      INTEGER NOT NULL REFERENCES styles(id),
  material_id   INTEGER NOT NULL REFERENCES materials(id),
  basis         TEXT NOT NULL CHECK (basis IN ('PerPost','PerSection','PerLinearFoot','PerSqFt','PerGate','PerStairSet','PerJob')),
  qty_per_basis REAL NOT NULL,
  waste_factor  REAL NOT NULL DEFAULT 0,
  UNIQUE (style_id, material_id)
);

-- Estimating
CREATE TABLE customers (
  id    INTEGER PRIMARY KEY,
  name  TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT
);

CREATE TABLE estimates (
  id           INTEGER PRIMARY KEY,
  customer_id  INTEGER NOT NULL REFERENCES customers(id),
  site_address TEXT NOT NULL,
  notes        TEXT,
  status       TEXT NOT NULL CHECK (status IN ('Draft', 'Quoted', 'Closed')),
  created_by   INTEGER REFERENCES staff(id),
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL
);

-- LayoutElement generalised into FenceRun groups and Deck (Domain decision 5).
CREATE TABLE layout_elements (
  id          INTEGER PRIMARY KEY,
  estimate_id INTEGER NOT NULL REFERENCES estimates(id) ON DELETE CASCADE,
  position    INTEGER NOT NULL,
  kind        TEXT NOT NULL CHECK (kind IN ('Fence', 'Deck')),
  style_id    INTEGER NOT NULL REFERENCES styles(id),
  data_json   TEXT NOT NULL
);

-- Quoting
CREATE TABLE quotes (
  id          INTEGER PRIMARY KEY,
  estimate_id INTEGER NOT NULL UNIQUE REFERENCES estimates(id)
);

CREATE TABLE quote_versions (
  id            INTEGER PRIMARY KEY,
  quote_id      INTEGER NOT NULL REFERENCES quotes(id),
  version_no    INTEGER NOT NULL,
  token         TEXT NOT NULL UNIQUE,          -- 128-bit random (NFR-06)
  status        TEXT NOT NULL CHECK (status IN ('Draft','Sent','ChangesRequested','Superseded','Accepted','Declined','Expired')),
  sent_at       TEXT NOT NULL,
  expires_on    TEXT NOT NULL,
  elements_json TEXT NOT NULL,
  takeoff_json  TEXT NOT NULL,
  price_json    TEXT NOT NULL,
  accepted_name TEXT,
  accepted_at   TEXT,
  declined_at   TEXT,
  UNIQUE (quote_id, version_no)
);

-- Job delivery
CREATE TABLE jobs (
  id               INTEGER PRIMARY KEY,
  quote_version_id INTEGER NOT NULL UNIQUE REFERENCES quote_versions(id),
  status           TEXT NOT NULL CHECK (status IN ('AwaitingClearances','Ready','Scheduled','Completed')),
  permit_required  INTEGER NOT NULL,
  crew_id          INTEGER REFERENCES crews(id),
  install_date     TEXT,
  created_at       TEXT NOT NULL,
  completed_at     TEXT
);
-- Database-level backstop for FR-35 (the Job entity checks first).
CREATE UNIQUE INDEX one_job_per_crew_per_day ON jobs (crew_id, install_date) WHERE install_date IS NOT NULL;

CREATE TABLE readiness_items (
  id         INTEGER PRIMARY KEY,
  job_id     INTEGER NOT NULL REFERENCES jobs(id),
  kind       TEXT NOT NULL CHECK (kind IN ('Acceptance','Deposit','Locate','Permit')),
  data_json  TEXT NOT NULL,
  updated_by TEXT,
  updated_at TEXT,
  UNIQUE (job_id, kind)
);

CREATE TABLE supplier_orders (
  id          INTEGER PRIMARY KEY,
  job_id      INTEGER NOT NULL REFERENCES jobs(id),
  supplier_id INTEGER NOT NULL REFERENCES suppliers(id)
);

CREATE TABLE order_lines (
  id            INTEGER PRIMARY KEY,
  order_id      INTEGER NOT NULL REFERENCES supplier_orders(id),
  material_id   INTEGER NOT NULL REFERENCES materials(id),
  material_name TEXT NOT NULL,
  unit          TEXT NOT NULL,
  quantity      INTEGER NOT NULL
);

-- UsageRecord linked to the takeoff line's material (Domain decision 7).
CREATE TABLE usage_records (
  id           INTEGER PRIMARY KEY,
  job_id       INTEGER NOT NULL REFERENCES jobs(id),
  material_id  INTEGER NOT NULL REFERENCES materials(id),
  takeoff_qty  INTEGER NOT NULL,
  short_qty    REAL NOT NULL,
  leftover_qty REAL NOT NULL,
  recorded_by  TEXT NOT NULL,
  recorded_at  TEXT NOT NULL
);

-- Simulated email (FakeEmailGateway <<test>> adapter from Design Class Model 4).
CREATE TABLE outbox (
  id       INTEGER PRIMARY KEY,
  to_addr  TEXT NOT NULL,
  subject  TEXT NOT NULL,
  body     TEXT NOT NULL,
  sent_at  TEXT NOT NULL
);

-- NFR-13: every readiness change is logged with user, date and time.
CREATE TABLE audit_log (
  id        INTEGER PRIMARY KEY,
  entity    TEXT NOT NULL,
  entity_id INTEGER NOT NULL,
  action    TEXT NOT NULL,
  detail    TEXT,
  user_name TEXT NOT NULL,
  at        TEXT NOT NULL
);
