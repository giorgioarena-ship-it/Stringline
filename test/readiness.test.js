// Quote acceptance rules and the readiness gate (DDR-2), tested on the entities with no
// screens or database, as DDR-2 intended.

const test = require('node:test');
const assert = require('node:assert/strict');
const { Job, Crew } = require('../src/domain/Job');
const { WorkingCalendar } = require('../src/domain/WorkingCalendar');
const { NotReadyException, CrewBookedException, QuoteRefusedException, AccessDeniedException } = require('../src/domain/errors');
const { AuthService } = require('../src/services/AuthService');
const { QuoteService } = require('../src/services/QuoteService');
const { sentVersion } = require('../test-support/fixtures');

const calendar = new WorkingCalendar([1, 2, 3, 4, 5, 6]);
const TODAY = '2026-12-07'; // a Monday

function acceptedJob(permitRequired = false) {
  const v = sentVersion();
  v.accept('Pat Doe', '2026-12-07T15:00:00.000Z');
  return new Job(v, permitRequired, permitRequired ? 'deck is attached to the house' : '');
}

function clear(job, { validUntil = '2027-02-05' } = {}) {
  job.checklist.item('Deposit').record(668.04, '2026-12-07');
  const loc = job.checklist.item('Locate');
  loc.recordRequest('ODA-2026-118842', '2026-12-01');
  loc.recordClearance('2026-12-04', validUntil);
  const permit = job.checklist.item('Permit');
  if (permit) permit.recordIssued('BP-26-004512');
}

test('T-11 FR-14/BR-04: a quote is accepted once, recording name, date and time', () => {
  const v = sentVersion();
  const acc = v.accept('  Pat Doe ', '2026-12-07T15:00:00.000Z');
  assert.equal(acc.name, 'Pat Doe');
  assert.equal(v.status, 'Accepted');
  assert.equal(v.acceptedAt, '2026-12-07T15:00:00.000Z');
  assert.throws(() => v.accept('Pat Doe', 'later'), QuoteRefusedException);
});

test('T-11 FR-14: an empty typed name is refused', () => {
  assert.throws(() => sentVersion().accept('  ', 'now'), /Type your full name/);
});

test('T-12 FR-18: expiry and superseded versions', () => {
  const v = sentVersion({ expiresOn: '2026-12-06' });
  assert.equal(v.isExpired('2026-12-06'), false); // valid through its expiry date
  assert.equal(v.isExpired('2026-12-07'), true);
  const old = sentVersion({ versionNo: 1, latestVersionNo: 2 });
  assert.equal(old.isCurrent(), false);
});

test('T-13 NFR-06: quote link token is 128 random bits', () => {
  const t = QuoteService.newToken();
  assert.match(t, /^[0-9a-f]{32}$/); // 32 hex chars = 128 bits
  assert.notEqual(t, QuoteService.newToken());
});

test('T-14 FR-20/FR-21: a new job has acceptance, deposit and locate items; permit only when flagged', () => {
  const plain = acceptedJob(false);
  assert.deepEqual(plain.checklist.items.map((i) => i.kind), ['Acceptance', 'Deposit', 'Locate']);
  assert.equal(plain.checklist.item('Acceptance').isComplete(), true);
  assert.equal(plain.checklist.item('Deposit').amountDue, 668.04);
  assert.equal(plain.status, 'AwaitingClearances');
  const flagged = acceptedJob(true);
  assert.deepEqual(flagged.checklist.items.map((i) => i.kind), ['Acceptance', 'Deposit', 'Locate', 'Permit']);
});

test('T-15 FR-27: scheduling is refused while any readiness item is incomplete', () => {
  const job = acceptedJob(true);
  const crew = new Crew({ id: 1, name: 'Crew A' });
  assert.throws(() => job.scheduleInstall(crew, '2026-12-14', calendar, TODAY), (e) => {
    assert.ok(e instanceof NotReadyException);
    assert.deepEqual(e.missing, ['deposit received', 'locate not requested', 'permit cleared']);
    return true;
  });
  assert.equal(job.installDate, null);
  assert.equal(job.status, 'AwaitingClearances');
});

test('T-16 FR-27/FR-34: once every item is complete the install date is confirmed', () => {
  const job = acceptedJob(true);
  clear(job);
  job.refreshStatus(TODAY);
  assert.equal(job.status, 'Ready');
  job.scheduleInstall(new Crew({ id: 1, name: 'Crew A' }), '2026-12-14', calendar, TODAY);
  assert.equal(job.status, 'Scheduled');
  assert.equal(job.installDate, '2026-12-14');
});

test('T-17 FR-28/BR-02: a date after the locate valid-until date is refused', () => {
  const job = acceptedJob(false);
  clear(job, { validUntil: '2026-12-20' });
  assert.throws(() => job.scheduleInstall(new Crew({ id: 1, name: 'Crew A' }), '2026-12-21', calendar, TODAY), /locate expires 2026-12-20/);
});

test('T-18 BR-01/FR-26: earliest dig date is five business days after the locate request', () => {
  const job = acceptedJob(false);
  const loc = job.checklist.item('Locate');
  loc.recordRequest('ODA-1', '2026-12-04'); // Friday
  assert.equal(loc.earliestStart(), '2026-12-11'); // next Friday (weekend skipped)
  loc.recordClearance('2026-12-07', '2027-02-05');
  job.checklist.item('Deposit').record(668.04, '2026-12-07');
  assert.throws(() => job.scheduleInstall(new Crew({ id: 1, name: 'Crew A' }), '2026-12-10', calendar, TODAY), /lead time/);
});

test('T-19 FR-35: a crew cannot take two jobs on the same date', () => {
  const job = acceptedJob(false);
  job.id = 2;
  clear(job);
  const crew = new Crew({ id: 1, name: 'Crew A', bookedDates: new Map([['2026-12-14', 1]]) });
  assert.throws(() => job.scheduleInstall(crew, '2026-12-14', calendar, TODAY), CrewBookedException);
  job.scheduleInstall(crew, '2026-12-15', calendar, TODAY); // next day is fine
  assert.equal(job.installDate, '2026-12-15');
});

test('T-20 BR-10: Sunday is not a working day for crews; Saturday is', () => {
  const job = acceptedJob(false);
  clear(job);
  const crew = new Crew({ id: 1, name: 'Crew A' });
  assert.throws(() => job.scheduleInstall(crew, '2026-12-13', calendar, TODAY), /not a working day/);
  job.scheduleInstall(crew, '2026-12-12', calendar, TODAY);
  assert.equal(job.status, 'Scheduled');
});

test('T-21 FR-25: "not required" permit result needs a note', () => {
  const job = acceptedJob(true);
  assert.throws(() => job.checklist.item('Permit').recordNotRequired(''), /Add a note/);
  job.checklist.item('Permit').recordNotRequired('City of Toronto: under 24 in, no permit');
  assert.equal(job.checklist.item('Permit').isComplete(), true);
});

test('T-22 FR-31: close-out records short and leftover per takeoff line', () => {
  const job = acceptedJob(false);
  clear(job);
  job.scheduleInstall(new Crew({ id: 1, name: 'Crew A' }), '2026-12-14', calendar, TODAY);
  assert.throws(() => job.closeOut({ 1: { leftover: 99 } }, 'Luca Moretti', 'now'), /cannot be more than was ordered/);
  assert.equal(job.status, 'Scheduled'); // a rejected close-out changes nothing
  const recs = job.closeOut({ 1: { short: 0, leftover: 1 }, 6: { short: 2, leftover: 0 } }, 'Luca Moretti', '2026-12-14T22:00:00Z');
  assert.equal(job.status, 'Completed');
  assert.deepEqual(recs.map((r) => r.usedQty), [5, 15]);
  assert.throws(() => job.closeOut({}, 'x', 'y'), /Only a scheduled job/);
});

test('T-23 NFR-05: each role is denied functions outside its permissions', () => {
  const auth = new AuthService({ staff: { findById: (id) => ({ 1: { id: 1, name: 'Sam', role: 'Estimator' }, 3: { id: 3, name: 'Luca', role: 'LeadHand' } }[id]) } });
  const estimator = auth.signIn(1);
  const leadHand = auth.signIn(3);
  assert.doesNotThrow(() => auth.authorize(estimator, 'quote.send'));
  assert.throws(() => auth.authorize(estimator, 'job.schedule'), AccessDeniedException);
  assert.throws(() => auth.authorize(leadHand, 'estimate.edit'), AccessDeniedException);
  assert.doesNotThrow(() => auth.authorize(leadHand, 'job.closeout'));
});
