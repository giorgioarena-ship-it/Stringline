// Estimating rules: takeoff, waste, rounding, pricing, permit flag, order lists.
// Test IDs (T-xx) match the Prototype Evaluation document.

const test = require('node:test');
const assert = require('node:assert/strict');
const { FenceMeasureExtractor, DeckMeasureExtractor, TakeoffCalculator } = require('../src/services/TakeoffCalculator');
const { PricingService } = require('../src/services/PricingService');
const { PermitCheckPolicy } = require('../src/services/PermitCheckPolicy');
const { OrderListBuilder } = require('../src/services/OrderListBuilder');
const { freshServices, fence40, attachedDeck, lowDeck } = require('../test-support/fixtures');

const style = { kind: 'Fence', maxPostSpacingFt: 8 };

test('T-01 BR-09: 40 ft straight run, 2 end posts -> 5 sections, 6 posts', () => {
  const m = new FenceMeasureExtractor().extract(fence40, style);
  assert.equal(m.PerSection, 5);
  assert.equal(m.PerPost, 6);
  assert.equal(m.linePosts, 4);
});

test('T-01 BR-09: a gate adds two gate posts and splits the run', () => {
  const fence = { runs: [{ lengthFt: 50, lengthIn: 0, gates: [4] }], endPosts: 2, cornerPosts: 0 };
  const m = new FenceMeasureExtractor().extract(fence, style);
  // 46 ft of fence in two 23 ft segments -> 3 sections each
  assert.equal(m.PerSection, 6);
  assert.equal(m.PerPost, 8); // 2 end + 2 gate + 4 line
  assert.equal(m.PerGate, 1);
  assert.equal(m.PerLinearFoot, 46);
});

test('T-01 BR-09: line posts never more than max spacing apart (exact multiple)', () => {
  const m = new FenceMeasureExtractor().extract({ runs: [{ lengthFt: 32, lengthIn: 0, gates: [] }], endPosts: 2, cornerPosts: 0 }, style);
  assert.equal(m.PerSection, 4); // 32 / 8 exactly, no extra section
  assert.equal(m.PerPost, 5);
});

test('T-02 Deck measures: 16x12 attached deck', () => {
  const m = new DeckMeasureExtractor().extract(attachedDeck, { maxPostSpacingFt: 8 });
  assert.equal(m.PerSqFt, 192);
  assert.equal(m.PerPost, 6); // 3 along length x 2 rows (ledger on house side)
  assert.equal(m.PerLinearFoot, 40); // railing on three open sides
  assert.equal(m.PerStairSet, 1);
});

test('T-03 FR-06/FR-07/BR-07: takeoff applies waste and rounds up to whole units', () => {
  const services = freshServices();
  const book = services.repos.priceBook.load();
  const { lines } = new TakeoffCalculator().calculate([fence40], book);
  const qty = Object.fromEntries(lines.map((l) => [l.materialName, l.purchaseQty]));
  assert.equal(qty['4x4x10 PT post'], 6); // 6 x 1, no waste
  assert.equal(qty['Concrete mix 30 kg'], 13); // 12 x 1.05 = 12.6 -> 13
  assert.equal(qty['2x4x8 PT rail'], 17); // 15 x 1.10 = 16.5 -> 17
  assert.equal(qty['1x6x6 PT fence board'], 97); // 88 x 1.10 = 96.8 -> 97
  assert.equal(qty['Exterior screws 5 lb'], 1); // 0.8 -> 1
  assert.ok(lines.every((l) => Number.isInteger(l.purchaseQty)));
});

test('T-04 FR-08/BR-11/BR-06/BR-05: price = material + labour + markup, HST 13%, deposit 25%', () => {
  const services = freshServices();
  const book = services.repos.priceBook.load();
  const settings = services.repos.priceBook.settings();
  const { lines, measured } = new TakeoffCalculator().calculate([fence40], book);
  const p = new PricingService().price(lines, measured, settings);
  assert.equal(p.material, 850.61); // 6x24.98 + 13x8.47 + 17x7.97 + 97x4.28 + 1x39.97
  assert.equal(p.labour, 1120); // 40 ft x $28
  assert.equal(p.markup, 394.12); // (850.61 + 1120) x 20%
  assert.equal(p.subtotal, 2364.73);
  assert.equal(p.hst, 307.41);
  assert.equal(p.total, 2672.14);
  assert.ok(Math.abs(p.deposit - p.total * 0.25) <= 0.01);
});

test('T-05 FR-09: changing the style recalculates takeoff and price', () => {
  const services = freshServices();
  const a = services.estimateService.calculate([fence40]);
  const b = services.estimateService.calculate([{ ...fence40, styleId: 2 }]);
  assert.notEqual(a.price.total, b.price.total);
  assert.ok(b.takeoff.some((l) => l.materialName === '1x4x4 PT picket'));
  assert.ok(!b.takeoff.some((l) => l.materialName === '1x6x6 PT fence board'));
});

test('T-06 FR-22/BR-03: permit check flagged for attached or high deck, not for low freestanding', () => {
  const settings = { permitHeightMm: 600, permitAreaSqFt: null };
  const policy = new PermitCheckPolicy();
  const flagged = policy.requiresPermit([attachedDeck], settings);
  assert.equal(flagged.permitRequired, true);
  assert.match(flagged.reason, /attached/);
  assert.match(flagged.reason, /above grade/);
  assert.equal(policy.requiresPermit([lowDeck], settings).permitRequired, false);
  assert.equal(policy.requiresPermit([fence40], settings).permitRequired, false);
  // Optional area trigger (BR-03)
  assert.equal(policy.requiresPermit([lowDeck], { ...settings, permitAreaSqFt: 90 }).permitRequired, true);
});

test('T-07 FR-29: order lists are grouped one per supplier', () => {
  const services = freshServices();
  const { takeoff } = services.estimateService.calculate([fence40, attachedDeck]);
  const orders = new OrderListBuilder().buildOrders(takeoff);
  const names = orders.map((o) => o.supplierName).sort();
  assert.deepEqual(names, ['Fastener Depot', 'Northside Lumber', 'Ready-Mix Building Supply']);
  const lineCount = orders.reduce((n, o) => n + o.lines.length, 0);
  assert.equal(lineCount, takeoff.length);
  // Concrete is shared by fence and deck but appears once, summed.
  const readyMix = orders.find((o) => o.supplierName === 'Ready-Mix Building Supply');
  assert.equal(readyMix.lines.length, 1);
});

test('T-08 FR-01 validation: missing customer, site or layout is refused with a clear message', () => {
  const services = freshServices();
  const user = { id: 1 };
  const base = { customer: { name: 'Pat', email: 'pat@example.com' }, siteAddress: '1 Main St', elements: [fence40] };
  assert.throws(() => services.estimateService.create({ ...base, siteAddress: '' }, user, 'now'), /site address/);
  assert.throws(() => services.estimateService.create({ ...base, customer: { name: 'Pat', email: 'bad' } }, user, 'now'), /valid customer email/);
  assert.throws(() => services.estimateService.create({ ...base, elements: [] }, user, 'now'), /at least one fence or deck/);
  const gateTooWide = { ...fence40, runs: [{ lengthFt: 4, lengthIn: 0, gates: '5' }] };
  assert.throws(() => services.estimateService.create({ ...base, elements: [gateTooWide] }, user, 'now'), /gates are wider/);
});

test('T-09 NFR-15: a new style added as data only produces a takeoff with no code change', () => {
  const services = freshServices();
  services.db.prepare("INSERT INTO styles (id, name, kind, labour_rate, labour_basis, markup_rate, max_post_spacing_ft) VALUES (9, '5 ft horizontal fence', 'Fence', 30, 'PerLinearFoot', 0.2, 6)").run();
  services.db.prepare("INSERT INTO construction_rules (style_id, material_id, basis, qty_per_basis, waste_factor) VALUES (9, 1, 'PerPost', 1, 0), (9, 4, 'PerLinearFoot', 2.5, 0.1)").run();
  const { takeoff } = services.estimateService.calculate([{ ...fence40, styleId: 9 }]);
  const posts = takeoff.find((l) => l.materialName === '4x4x10 PT post');
  // The style's own 6 ft spacing is used: ceil(40/6) = 7 sections -> 6 line posts + 2 end posts.
  assert.equal(posts.purchaseQty, 8);
});

test('T-10 NFR-01: takeoff for a 20-run layout returns well within 2 seconds', () => {
  const services = freshServices();
  const runs = Array.from({ length: 20 }, (_, i) => ({ lengthFt: 20 + i, lengthIn: 6, gates: i % 5 === 0 ? [4] : [] }));
  const t0 = performance.now();
  services.estimateService.calculate([{ kind: 'Fence', styleId: 1, runs, endPosts: 2, cornerPosts: 19 }]);
  const ms = performance.now() - t0;
  assert.ok(ms < 2000, `took ${ms} ms`);
});
