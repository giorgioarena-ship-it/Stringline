// End-to-end core scenario through the real web app (HTTP + SQLite), following the
// Core activity diagram: estimate -> quote -> accept -> job + checklist + orders ->
// readiness -> schedule -> notify -> close-out. Test IDs S-xx match the evaluation document.

const test = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('../src/app');

const clock = { now: () => '2026-12-07T15:00:00.000Z', today: () => '2026-12-07' };

async function startServer() {
  const { app, db } = createApp({ dbFile: ':memory:', clock });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  return { server, base, db };
}

// Tiny browser: keeps the session cookie, posts forms, does not follow redirects.
function client(base) {
  let cookie = '';
  const call = async (path, form) => {
    const res = await fetch(base + path, {
      method: form ? 'POST' : 'GET',
      redirect: 'manual',
      headers: { cookie, ...(form ? { 'content-type': 'application/x-www-form-urlencoded' } : {}) },
      body: form ? new URLSearchParams(form).toString() : undefined,
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    return { status: res.status, location: res.headers.get('location'), text: await res.text() };
  };
  return { get: (p) => call(p), post: (p, f) => call(p, f) };
}

test('S-01..S-12 core scenario: site visit to scheduled job and close-out', async (t) => {
  const { server, base, db } = await startServer();
  t.after(() => server.close());

  const estimator = client(base);
  const office = client(base);
  const leadHand = client(base);
  const customer = client(base);
  await estimator.post('/signin', { staffId: '1' });
  await office.post('/signin', { staffId: '2' });
  await leadHand.post('/signin', { staffId: '3' });

  // S-01 UC-01/UC-02: estimator enters layout and gets takeoff + price.
  const elements = [
    { kind: 'Fence', styleId: '1', endPosts: '2', cornerPosts: '1', runs: [{ lengthFt: '40', lengthIn: '0', gates: '4' }, { lengthFt: '24', lengthIn: '6', gates: '' }] },
    { kind: 'Deck', styleId: '3', lengthFt: '16', widthFt: '12', heightIn: '30', attached: true, stairSets: '1' },
  ];
  const created = await estimator.post('/estimates', {
    customerName: 'Pat Doe', customerEmail: 'pat@example.com', customerPhone: '416-555-0142',
    siteAddress: '12 Elm St, Toronto', notes: 'Dog in yard', elementsJson: JSON.stringify(elements),
  });
  assert.equal(created.status, 302);
  const estimatePage = await estimator.get(created.location);
  assert.match(estimatePage.text, /Material takeoff/);
  assert.match(estimatePage.text, /4x4x10 PT post/);
  assert.match(estimatePage.text, /Permit check will be flagged/);

  // S-02 UC-03: send quote; email with a unique link goes to the customer.
  const sent = await estimator.post(created.location + '/send', {});
  assert.equal(sent.status, 302);
  const mail = db.prepare("SELECT body FROM outbox WHERE to_addr = 'pat@example.com' ORDER BY id DESC").get();
  const token = mail.body.match(/\/q\/([0-9a-f]{32})/)[1];

  // S-03 UC-04, FR-13: customer opens the quote with no account.
  const quote = await customer.get(`/q/${token}`);
  assert.equal(quote.status, 200);
  assert.match(quote.text, /Accept this quote/);
  assert.match(quote.text, /HST 13%/);

  // S-04 UC-05: customer accepts by typing their name -> job, checklist, order lists created.
  const accepted = await customer.post(`/q/${token}/accept`, { typedName: 'Pat Doe' });
  assert.equal(accepted.status, 200);
  assert.match(accepted.text, /Thank you, Pat Doe/);
  const job = db.prepare('SELECT * FROM jobs').get();
  assert.equal(job.status, 'AwaitingClearances');
  assert.equal(job.permit_required, 1);
  const kinds = db.prepare('SELECT kind FROM readiness_items WHERE job_id = ? ORDER BY id').all(job.id).map((r) => r.kind);
  assert.deepEqual(kinds, ['Acceptance', 'Deposit', 'Locate', 'Permit']);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM supplier_orders WHERE job_id = ?').get(job.id).n, 3);
  const officeMail = db.prepare("SELECT subject FROM outbox WHERE to_addr = 'olivia@demofence.example'").get();
  assert.equal(officeMail.subject, 'New job awaiting clearances');

  // S-05 BR-04: second acceptance is refused.
  const again = await customer.post(`/q/${token}/accept`, { typedName: 'Pat Doe' });
  assert.equal(again.status, 400);
  assert.match(again.text, /already been accepted/);

  // S-06 FR-27: office manager tries to schedule too early -> refused, nothing saved.
  const early = await office.post(`/jobs/${job.id}/schedule`, { crewId: '1', installDate: '2026-12-14' });
  assert.equal(early.status, 400);
  assert.match(early.text, /not ready to schedule/);
  assert.equal(db.prepare('SELECT install_date FROM jobs WHERE id = ?').get(job.id).install_date, null);

  // S-07 UC-07: record deposit, locate request + clearance, permit.
  for (const [path, form] of [
    ['deposit', { amount: '5000', receivedOn: '2026-12-07' }],
    ['locate-request', { requestNo: 'ODA-2026-118842', requestDate: '2026-12-01' }],
    ['locate-clearance', { clearedDate: '2026-12-04', validUntil: '2027-02-02' }],
    ['permit', { result: 'Issued', permitNo: 'BP-26-004512', note: '' }],
  ]) {
    const r = await office.post(`/jobs/${job.id}/${path}`, form);
    assert.equal(r.status, 302, `${path} failed: ${r.text.slice(0, 300)}`);
  }
  assert.equal(db.prepare('SELECT status FROM jobs WHERE id = ?').get(job.id).status, 'Ready');
  assert.ok(db.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE entity_id = ? AND user_name = 'Olivia Chen'").get(job.id).n >= 4);

  // S-08 FR-34/FR-39: schedule succeeds; customer and lead hand are emailed.
  const ok = await office.post(`/jobs/${job.id}/schedule`, { crewId: '1', installDate: '2026-12-14' });
  assert.equal(ok.status, 302);
  assert.equal(db.prepare('SELECT status FROM jobs WHERE id = ?').get(job.id).status, 'Scheduled');
  const notified = db.prepare('SELECT to_addr FROM outbox WHERE subject LIKE ? OR subject LIKE ?').all('%install date%', '%assigned to Crew A%').map((r) => r.to_addr);
  assert.ok(notified.includes('pat@example.com') && notified.includes('luca@demofence.example'));

  // S-09 NFR-05: roles are enforced on the server.
  assert.equal((await estimator.get(`/jobs/${job.id}`)).status, 403);
  assert.equal((await leadHand.get('/estimates/new')).status, 403);
  assert.equal((await customer.get(`/jobs/${job.id}`)).status, 302); // not signed in -> sign-in page

  // S-10 UC-14: lead hand sees the job package.
  const pkg = await leadHand.get(`/jobs/${job.id}/package`);
  assert.equal(pkg.status, 200);
  assert.match(pkg.text, /12 Elm St, Toronto/);
  assert.match(pkg.text, /Dog in yard/);

  // S-11 UC-15: lead hand records close-out.
  const closed = await leadHand.post(`/jobs/${job.id}/closeout`, { 'usage[m6][short]': '2', 'usage[m4][leftover]': '3' });
  assert.equal(closed.status, 302);
  assert.equal(db.prepare('SELECT status FROM jobs WHERE id = ?').get(job.id).status, 'Completed');
  const usage = db.prepare('SELECT material_id, short_qty, leftover_qty FROM usage_records WHERE job_id = ? AND (short_qty > 0 OR leftover_qty > 0) ORDER BY material_id').all(job.id);
  assert.deepEqual(usage, [{ material_id: 4, short_qty: 0, leftover_qty: 3 }, { material_id: 6, short_qty: 2, leftover_qty: 0 }]);

  // S-12 NFR-06: an unknown token shows nothing.
  assert.equal((await customer.get('/q/' + '0'.repeat(32))).status, 404);
});

test('S-13 FR-16/FR-19: decline path and superseded revision', async (t) => {
  const { server, base, db } = await startServer();
  t.after(() => server.close());
  const estimator = client(base);
  const customer = client(base);
  await estimator.post('/signin', { staffId: '1' });

  const elements = [{ kind: 'Fence', styleId: '2', endPosts: '2', cornerPosts: '0', runs: [{ lengthFt: '30', lengthIn: '0', gates: '' }] }];
  const form = { customerName: 'Lee Wong', customerEmail: 'lee@example.com', siteAddress: '9 Oak Ave', elementsJson: JSON.stringify(elements) };
  const created = await estimator.post('/estimates', form);
  await estimator.post(created.location + '/send', {});
  const v1 = db.prepare('SELECT token FROM quote_versions ORDER BY id').get().token;

  // Estimator revises the layout and re-sends: v1 is superseded (FR-19).
  elements[0].runs[0].lengthFt = '36';
  await estimator.post(created.location, { ...form, elementsJson: JSON.stringify(elements) });
  await estimator.post(created.location + '/send', {});
  const rows = db.prepare('SELECT token, status FROM quote_versions ORDER BY id').all();
  assert.deepEqual(rows.map((r) => r.status), ['Superseded', 'Sent']);
  const oldTry = await customer.post(`/q/${v1}/accept`, { typedName: 'Lee Wong' });
  assert.equal(oldTry.status, 400);
  assert.match(oldTry.text, /newer version/);

  // Customer declines the current version (FR-16): no job is created.
  await customer.post(`/q/${rows[1].token}/decline`, {});
  assert.equal(db.prepare('SELECT status FROM quote_versions WHERE token = ?').get(rows[1].token).status, 'Declined');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM jobs').get().n, 0);
});

test('S-14 demo reset: clears every estimate, quote, job and email and keeps the seeded data', async (t) => {
  const { server, base, db } = await startServer();
  t.after(() => server.close());
  const estimator = client(base);
  const customer = client(base);
  await estimator.post('/signin', { staffId: '1' });
  const count = (table) => db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;
  const seeded = { staff: count('staff'), crews: count('crews'), materials: count('materials'), styles: count('styles') };

  // Create an accepted quote, so there is a job, emails and history to clear.
  const elements = [{ kind: 'Fence', styleId: '2', endPosts: '2', cornerPosts: '0', runs: [{ lengthFt: '30', lengthIn: '0', gates: '' }] }];
  const created = await estimator.post('/estimates', { customerName: 'Lee Wong', customerEmail: 'lee@example.com', siteAddress: '9 Oak Ave', elementsJson: JSON.stringify(elements) });
  await estimator.post(created.location + '/send', {});
  const token = db.prepare('SELECT token FROM quote_versions').get().token;
  await customer.post(`/q/${token}/accept`, { typedName: 'Lee Wong' });
  assert.equal(count('jobs'), 1);
  assert.ok(count('outbox') > 0 && count('audit_log') > 0);

  const reset = await estimator.post('/demo/reset', {});
  assert.equal(reset.status, 302);
  assert.match(reset.location, /^\/\?ok=Demo%20data%20reset/);
  for (const table of ['estimates', 'quotes', 'quote_versions', 'jobs', 'readiness_items', 'supplier_orders', 'outbox', 'audit_log', 'customers']) {
    assert.equal(count(table), 0, table + ' should be empty');
  }
  assert.deepEqual({ staff: count('staff'), crews: count('crews'), materials: count('materials'), styles: count('styles') }, seeded);

  // Everyone is signed out, and numbering starts again at E-0001.
  assert.equal((await estimator.get('/estimates')).status, 302);
  await estimator.post('/signin', { staffId: '1' });
  const again = await estimator.post('/estimates', { customerName: 'Ann Bay', customerEmail: 'ann@example.com', siteAddress: '1 Elm', elementsJson: JSON.stringify(elements) });
  assert.equal(again.location, '/estimates/1');
});
