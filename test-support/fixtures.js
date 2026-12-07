// Shared fixtures for the tests: an in-memory database seeded with the demo price book.

const { openDatabase } = require('../src/persistence/database');
const { buildServices } = require('../src/app');
const { QuoteVersion } = require('../src/domain/QuoteVersion');

function freshServices() {
  const db = openDatabase(':memory:');
  return { db, ...buildServices(db) };
}

const fence40 = { kind: 'Fence', styleId: 1, runs: [{ lengthFt: 40, lengthIn: 0, gates: [] }], endPosts: 2, cornerPosts: 0 };
const attachedDeck = { kind: 'Deck', styleId: 3, lengthFt: 16, widthFt: 12, heightIn: 30, attached: true, stairSets: 1 };
const lowDeck = { kind: 'Deck', styleId: 3, lengthFt: 10, widthFt: 10, heightIn: 20, attached: false, stairSets: 0 };

// A sent QuoteVersion built in memory (no database) for entity-level tests.
function sentVersion(overrides = {}) {
  return new QuoteVersion({
    id: 1,
    quoteId: 1,
    quoteNo: 'Q-0001',
    estimateId: 1,
    versionNo: 1,
    latestVersionNo: 1,
    token: 'a'.repeat(32),
    status: 'Sent',
    sentAt: '2026-12-01T10:00:00.000Z',
    expiresOn: '2026-12-31',
    customer: { name: 'Pat Doe', email: 'pat@example.com' },
    siteAddress: '12 Elm St, Toronto',
    elements: [fence40],
    takeoff: [
      { materialId: 1, materialName: '4x4x10 PT post', unit: 'each', unitCost: 24.98, supplierId: 1, supplierName: 'Northside Lumber', purchaseQty: 6 },
      { materialId: 6, materialName: 'Concrete mix 30 kg', unit: 'bag', unitCost: 8.47, supplierId: 2, supplierName: 'Ready-Mix Building Supply', purchaseQty: 13 },
    ],
    price: { total: 2672.14, deposit: 668.04 },
    ...overrides,
  });
}

module.exports = { freshServices, fence40, attachedDeck, lowDeck, sentVersion };
