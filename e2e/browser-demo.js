// Browser test of the demo walkthrough (README section 2).
//
// Playwright drives a real Chromium browser through one whole job, the way a person would:
// estimator -> customer -> office manager -> lead hand. Each check reads what the page
// shows. It also tries the refusals (readiness gate, Sunday, expired locate, double-booked
// crew, other roles' pages) and checks the phone layout.
//
// Run:  npm run test:browser
// First time only:  npx playwright install chromium
//
// The app starts on a random port with an in-memory database and a fixed clock
// (Monday 2026-12-07), so the dates below give the same result on any day.

const test = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { createApp } = require('../src/app');

// The date stays fixed; the time moves on one second per call, like a real clock,
// so an edit made after sending a quote is seen as newer than the quote.
let tick = 0;
const clock = {
  now: () => new Date(Date.parse('2026-12-07T15:00:00Z') + 1000 * tick++).toISOString(),
  today: () => '2026-12-07',
};

test('Demo walkthrough in a real browser', async (t) => {
  const { app } = createApp({ dbFile: ':memory:', clock });
  const server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
  const B = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch();
  t.after(async () => { await browser.close(); server.close(); });

  // JavaScript errors on any page fail the last check.
  const pageErrors = [];
  const newPage = async (width, height) => {
    const page = await (await browser.newContext({ viewport: { width, height } })).newPage();
    page.on('pageerror', (e) => pageErrors.push(`${page.url()}: ${e.message}`));
    page.on('dialog', (d) => d.accept());
    return page;
  };
  const staff = await newPage(1280, 900);    // desktop: estimator, office manager, lead hand
  const customer = await newPage(390, 844);  // phone: the customer
  const text = (page) => page.innerText('body');

  // Helpers
  const signIn = async (index) => {        // 0 = estimator, 1 = office manager, 2 = lead hand
    await staff.goto(B + '/');
    if (await staff.locator('button:has-text("Switch")').count()) await staff.click('button:has-text("Switch")');
    await staff.click(`button.role >> nth=${index}`);
    await staff.waitForLoadState();
  };
  // Click something that loads a new page, and wait until that page has loaded.
  const submit = async (page, selector) => {
    await Promise.all([page.waitForNavigation(), page.click(selector)]);
  };
  const newEstimate = async ({ name, email, address, runs, deck }) => {
    await staff.goto(B + '/estimates/new');
    await staff.fill('[name=customerName]', name);
    await staff.fill('[name=customerEmail]', email);
    await staff.fill('[name=customerPhone]', '416-555-0100');
    await staff.fill('[name=siteAddress]', address);
    await staff.fill('[name=notes]', 'Dog in yard');
    const fence = staff.locator('.element[data-kind=Fence]').first();
    await fence.locator('select').selectOption({ index: 1 });
    await fence.locator('[data-f=endPosts]').fill('2');
    await fence.locator('[data-f=cornerPosts]').fill(runs.length > 1 ? '1' : '0');
    for (let i = 0; i < runs.length; i++) {
      if (i) await fence.locator('[data-add-run]').click();
      const run = fence.locator('.run').nth(i);
      await run.locator('[data-r=lengthFt]').fill(String(runs[i].ft));
      await run.locator('[data-r=lengthIn]').fill(String(runs[i].inch || 0));
      await run.locator('[data-r=gates]').fill(runs[i].gates || '');
    }
    if (deck) {
      await staff.click('button[data-add=Deck]');
      const d = staff.locator('.element[data-kind=Deck]').first();
      await d.locator('select').selectOption({ index: 1 });
      await d.locator('[data-f=lengthFt]').fill('16');
      await d.locator('[data-f=widthFt]').fill('12');
      await d.locator('[data-f=heightIn]').fill('30');
      await d.locator('[data-f=stairSets]').fill('1');
      await d.locator('[data-f=attached]').check();
    }
    await submit(staff, 'text=Save and calculate takeoff');
  };
  const latestQuoteLink = async () => {
    await staff.goto(B + '/outbox');
    return (await staff.content()).match(/\/q\/[0-9a-f]{32}/)[0];
  };
  const confirmDate = async (date) => {
    await staff.selectOption('[name=crewId]', { index: 0 });
    await staff.fill('[name=installDate]', date);
    await submit(staff, 'button:has-text("Confirm install date")');
  };
  const recordClearances = async (permit) => {
    await submit(staff, 'button:has-text("Record deposit")');
    await staff.fill('[name=requestNo]', 'ODA-2026-118842');
    await staff.fill('[name=requestDate]', '2026-12-01');
    await submit(staff, 'button:has-text("Record request")');
    await staff.fill('[name=clearedDate]', '2026-12-04');
    await staff.fill('[name=validUntil]', '2026-12-20');
    await submit(staff, 'button:has-text("Record clearance")');
    if (permit && await staff.locator('[name=result]').count()) {
      await staff.selectOption('[name=result]', permit.result);
      if (permit.permitNo) await staff.fill('[name=permitNo]', permit.permitNo);
      if (permit.note) await staff.fill('[name=note]', permit.note);
      await submit(staff, 'button:has-text("Record result")');
    }
  };

  let quoteLink, jobUrl;

  // ---- Step 1: estimator builds the estimate
  await t.test('01 estimator lands on Estimates after sign-in', async () => {
    await signIn(0);
    assert.ok(staff.url().endsWith('/estimates'));
  });
  await t.test('02 estimate saves and shows the material takeoff (FR-06)', async () => {
    await newEstimate({ name: 'Pat Doe', email: 'pat@example.com', address: '12 Elm St, Toronto',
      runs: [{ ft: 40, gates: '4' }, { ft: 24, inch: 6 }], deck: true });
    assert.match(staff.url(), /\/estimates\/\d+$/);
    assert.ok((await text(staff)).includes('Material takeoff'));
  });
  await t.test('03 takeoff includes fence and deck materials', async () => {
    const body = (await text(staff)).toLowerCase();
    assert.ok(body.includes('4x4') || body.includes('4×4'));
    assert.ok(body.includes('joist'));
  });
  await t.test('04 price shows 13% HST and a 25% deposit (BR-05, BR-06)', async () => {
    const body = await text(staff);
    assert.ok(body.includes('HST 13%') && body.includes('Deposit 25%'));
  });
  await t.test('05 attached 30 in deck flags a permit check (FR-22)', async () => {
    assert.ok((await text(staff)).includes('Permit check will be flagged'));
  });

  // ---- Step 2: send the quote
  await t.test('06 sending the quote puts an email with a private link in the Outbox (FR-12, NFR-06)', async () => {
    await submit(staff, 'text=Send quote to customer');
    quoteLink = await latestQuoteLink();
    assert.match(quoteLink, /^\/q\/[0-9a-f]{32}$/);
  });

  // ---- Step 3: customer accepts on a phone
  await t.test('07 customer quote page shows the total and the accept form (FR-13)', async () => {
    await customer.goto(B + quoteLink);
    const body = await text(customer);
    assert.ok(body.includes('Accept this quote') && body.includes('Total'));
  });
  await t.test('08 customer quote page fits a phone with no sideways scrolling (NFR-03)', async () => {
    assert.ok(await customer.evaluate(() => document.documentElement.scrollWidth) <= 390);
  });
  await t.test('09 accepting by typed name confirms and shows the deposit due (FR-14)', async () => {
    await customer.fill('[name=typedName]', 'Pat Doe');
    await submit(customer, 'text=Accept quote');
    const body = await text(customer);
    assert.ok(body.includes('Thank you, Pat Doe') && body.includes('Deposit to book'));
  });
  await t.test('10 the quote cannot be accepted twice (BR-04)', async () => {
    await customer.goto(B + quoteLink);
    assert.equal(await customer.locator('[name=typedName]').count(), 0);
  });

  // ---- Step 4: office manager, refused date
  await t.test('11 office manager lands on Jobs', async () => {
    await signIn(1);
    assert.ok(staff.url().endsWith('/jobs'));
  });
  await t.test('12 the new job has a checklist, a permit item and supplier order lists (FR-20, FR-21, FR-29)', async () => {
    await submit(staff, 'a.row >> nth=0');
    jobUrl = staff.url();
    const body = await text(staff);
    assert.ok(body.includes('Readiness checklist') && body.includes('Permit') && body.includes('supplier order list'));
  });
  await t.test('13 install date is REFUSED while the checklist is incomplete (FR-27)', async () => {
    await confirmDate('2026-12-10');
    assert.ok((await text(staff)).toLowerCase().includes('not ready to schedule'));
  });
  await t.test('14 the refusal saved nothing: job still Awaiting clearances', async () => {
    assert.ok((await text(staff)).includes('Awaiting clearances'));
  });

  // ---- Step 5: record deposit, locate and permit
  await t.test('15 locate request shows the earliest dig date 5 business days later (FR-26, BR-01)', async () => {
    await submit(staff, 'button:has-text("Record deposit")');
    await staff.fill('[name=requestNo]', 'ODA-2026-118842');
    await staff.fill('[name=requestDate]', '2026-12-01');
    await submit(staff, 'button:has-text("Record request")');
    assert.ok((await text(staff)).includes('2026-12-08'));
  });
  await t.test('16 with clearance and permit recorded, the job is Ready to schedule (FR-23 to FR-25)', async () => {
    await staff.fill('[name=clearedDate]', '2026-12-04');
    await staff.fill('[name=validUntil]', '2026-12-20');
    await submit(staff, 'button:has-text("Record clearance")');
    await staff.selectOption('[name=result]', 'Issued');
    await staff.fill('[name=permitNo]', 'BP-26-4471');
    await submit(staff, 'button:has-text("Record result")');
    assert.ok((await text(staff)).includes('Ready to schedule'));
  });
  await t.test('17 History logs each change with the user who made it (NFR-13)', async () => {
    assert.ok((await text(staff)).split('Olivia Chen').length - 1 >= 4);
  });

  // ---- Step 6: other refusals, then confirm
  await t.test('18 a Sunday install is refused (BR-10)', async () => {
    await confirmDate('2026-12-13');
    const body = (await text(staff)).toLowerCase();
    assert.ok(body.includes('sunday') || body.includes('working day') || body.includes('monday to saturday'));
  });
  await t.test('19 a date after the locate expires is refused (FR-28)', async () => {
    await confirmDate('2026-12-22');
    assert.ok(!(await staff.innerText('.page-head')).includes('Scheduled'));
  });
  await t.test('20 a valid date is confirmed and the job is Scheduled (FR-34)', async () => {
    await confirmDate('2026-12-10');
    assert.ok((await text(staff)).includes('Scheduled'));
  });
  await t.test('21 customer and lead hand are emailed the date (FR-39)', async () => {
    await staff.goto(B + '/outbox');
    const body = await text(staff);
    assert.ok(body.includes('pat@example.com') && body.includes('luca@'));
  });
  await t.test('22 order lists are split by supplier (FR-29)', async () => {
    await staff.goto(jobUrl + '/orders');
    const body = await text(staff);
    assert.ok(body.includes('Northside Lumber') && body.includes('Ready-Mix'));
  });

  // ---- Same crew, same day: a second job
  await t.test('23 the same crew cannot be booked twice on one day (FR-35)', async () => {
    await signIn(0);
    await newEstimate({ name: 'Sam Lee', email: 'sam@example.com', address: '4 Oak Ave, Toronto', runs: [{ ft: 30 }] });
    await submit(staff, 'text=Send quote to customer');
    const link = await latestQuoteLink();
    await customer.goto(B + link);
    await customer.fill('[name=typedName]', 'Sam Lee');
    await submit(customer, 'text=Accept quote');
    await signIn(1);
    const rows = await staff.$$eval('a.row', (as) => as.map((a) => a.href));
    await staff.goto(rows.find((h) => h !== jobUrl));
    await recordClearances({ result: 'NotRequired', note: 'Under 600 mm' });
    await confirmDate('2026-12-10');
    const body = await text(staff);
    assert.ok(body.toLowerCase().includes('already') && body.includes('Ready to schedule'));
  });

  // ---- Role permissions
  await t.test('24 an estimator opening a job gets Not allowed (NFR-05)', async () => {
    await signIn(0);
    await staff.goto(jobUrl);
    assert.ok((await text(staff)).toLowerCase().includes('not allowed'));
  });
  await t.test('25 a lead hand cannot open estimates (NFR-05)', async () => {
    await signIn(2);
    await staff.goto(B + '/estimates');
    assert.ok((await text(staff)).toLowerCase().includes('not allowed'));
  });

  // ---- Step 7: lead hand close-out
  await t.test('26 lead hand lands on My jobs', async () => {
    await signIn(2);
    assert.ok(staff.url().endsWith('/my-jobs'));
  });
  await t.test('27 job package shows the address and crew notes (FR-40)', async () => {
    await submit(staff, 'a.row >> nth=0');
    const body = await text(staff);
    assert.ok(body.includes('12 Elm St, Toronto') && body.includes('Dog in yard'));
  });
  await t.test('28 the server rejects more left over than was ordered, even bypassing the form', async () => {
    const field = await staff.locator('input[name$="[leftover]"]').first().getAttribute('name');
    const res = await staff.request.post(staff.url().replace('/package', '/closeout'), { form: { [field]: '999' } });
    assert.equal(res.status(), 400);
    assert.ok((await res.text()).includes('cannot be more than was ordered'));
  });
  await t.test('29 that rejected close-out left the job unchanged', async () => {
    await staff.reload();
    assert.ok(!(await staff.innerText('.page-head')).includes('Completed'));
  });
  await t.test('30 recording close-out completes the job (FR-31)', async () => {
    await staff.locator('input[name$="[short]"]').first().fill('2');
    await staff.locator('input[name$="[leftover]"]').nth(1).fill('1');
    await submit(staff, 'button:has-text("close-out")');
    assert.ok((await text(staff)).includes('Completed'));
  });

  // ---- Revision and decline
  await t.test('31 a revised quote is offered as "Send revised quote" (FR-19)', async () => {
    await signIn(0);
    await newEstimate({ name: 'Ann Bay', email: 'ann@example.com', address: '9 Pine Rd', runs: [{ ft: 20 }] });
    const estimateUrl = staff.url();
    await submit(staff, 'text=Send quote to customer');
    quoteLink = await latestQuoteLink();
    await staff.goto(estimateUrl);
    await submit(staff, 'text=Edit layout');
    await staff.locator('[data-r=lengthFt]').first().fill('26');
    await submit(staff, 'text=Save and calculate takeoff');
    assert.equal(await staff.locator('text=Send revised quote').count(), 1);
  });
  await t.test('32 the old link says a newer version exists', async () => {
    await submit(staff, 'text=Send revised quote');
    await customer.goto(B + quoteLink);
    assert.ok((await text(customer)).includes('newer version'));
  });
  await t.test('33 the customer can decline the new version (FR-16)', async () => {
    await customer.goto(B + await latestQuoteLink());
    await submit(customer, 'text=Decline this quote');
    assert.ok((await text(customer)).toLowerCase().includes('declined'));
  });

  await t.test('34 no JavaScript errors on any page', () => {
    assert.deepEqual(pageErrors, []);
  });
});
