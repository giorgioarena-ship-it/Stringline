// Mock data for the demo: settings, staff, crews and a small price book.
// Prices are realistic placeholders for an Ontario contractor, not real supplier prices.

function seed(db) {
  const settings = {
    company_name: 'Demo Fence & Deck Co.',
    office_manager_email: 'olivia@demofence.example',
    hst_rate: '0.13', // BR-06
    deposit_rate: '0.25', // BR-05
    quote_validity_days: '30', // BR-04
    permit_height_mm: '600', // BR-03
    permit_area_sqft: '', // BR-03: area trigger off by default
    working_days: '1,2,3,4,5,6', // BR-10: Mon-Sat
  };
  const insSetting = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?)');
  for (const [k, v] of Object.entries(settings)) insSetting.run(k, v);

  const insStaff = db.prepare('INSERT INTO staff (id, name, email, role) VALUES (?, ?, ?, ?)');
  insStaff.run(1, 'Sam Rossi', 'sam@demofence.example', 'Estimator');
  insStaff.run(2, 'Olivia Chen', 'olivia@demofence.example', 'OfficeManager');
  insStaff.run(3, 'Luca Moretti', 'luca@demofence.example', 'LeadHand');
  insStaff.run(4, 'Dev Patel', 'dev@demofence.example', 'LeadHand');

  const insCrew = db.prepare('INSERT INTO crews (id, name, lead_hand_id) VALUES (?, ?, ?)');
  insCrew.run(1, 'Crew A', 3);
  insCrew.run(2, 'Crew B', 4);

  const insSupplier = db.prepare('INSERT INTO suppliers (id, name, email) VALUES (?, ?, ?)');
  insSupplier.run(1, 'Northside Lumber', 'orders@northsidelumber.example');
  insSupplier.run(2, 'Ready-Mix Building Supply', 'sales@readymix.example');
  insSupplier.run(3, 'Fastener Depot', 'orders@fastenerdepot.example');

  const insMat = db.prepare('INSERT INTO materials (id, name, unit, unit_cost, supplier_id) VALUES (?, ?, ?, ?, ?)');
  const materials = [
    [1, '4x4x10 PT post', 'each', 24.98, 1],
    [2, '4x4x8 PT post', 'each', 17.48, 1],
    [3, '2x4x8 PT rail', 'each', 7.97, 1],
    [4, '1x6x6 PT fence board', 'each', 4.28, 1],
    [5, '1x4x4 PT picket', 'each', 2.19, 1],
    [6, 'Concrete mix 30 kg', 'bag', 8.47, 2],
    [7, 'Gate hardware kit', 'kit', 54.99, 3],
    [8, 'Exterior screws 5 lb', 'box', 39.97, 3],
    [9, '6x6x8 PT post', 'each', 48.97, 1],
    [10, '2x8x12 PT joist', 'each', 24.47, 1],
    [11, '5/4x6x12 PT deck board', 'each', 16.98, 1],
    [12, 'Railing kit 6 ft', 'kit', 89.0, 1],
    [13, 'Stair stringer kit (3 step)', 'kit', 79.0, 1],
    [14, 'Joist hanger', 'each', 2.68, 3],
    [15, 'Deck screws 5 lb', 'box', 44.97, 3],
    [16, 'Joist flashing tape roll', 'roll', 32.5, 3],
  ];
  for (const m of materials) insMat.run(...m);

  const insStyle = db.prepare(
    'INSERT INTO styles (id, name, kind, labour_rate, labour_basis, markup_rate, max_post_spacing_ft) VALUES (?, ?, ?, ?, ?, ?, ?)'
  );
  insStyle.run(1, '6 ft PT privacy fence', 'Fence', 28, 'PerLinearFoot', 0.2, 8);
  insStyle.run(2, '4 ft PT picket fence', 'Fence', 22, 'PerLinearFoot', 0.2, 8);
  insStyle.run(3, 'PT ground-level / raised deck', 'Deck', 35, 'PerSqFt', 0.25, 8);

  const insRule = db.prepare(
    'INSERT INTO construction_rules (style_id, material_id, basis, qty_per_basis, waste_factor) VALUES (?, ?, ?, ?, ?)'
  );
  const rules = [
    // 6 ft privacy fence
    [1, 1, 'PerPost', 1, 0],
    [1, 6, 'PerPost', 2, 0.05],
    [1, 3, 'PerSection', 3, 0.1],
    [1, 4, 'PerLinearFoot', 2.2, 0.1], // 5.5" boards, tight
    [1, 8, 'PerLinearFoot', 0.02, 0],
    [1, 7, 'PerGate', 1, 0],
    // 4 ft picket fence
    [2, 2, 'PerPost', 1, 0],
    [2, 6, 'PerPost', 1.5, 0.05],
    [2, 3, 'PerSection', 2, 0.1],
    [2, 5, 'PerLinearFoot', 2.4, 0.1], // 3.5" picket + 1.5" gap
    [2, 8, 'PerLinearFoot', 0.015, 0],
    [2, 7, 'PerGate', 1, 0],
    // Deck
    [3, 9, 'PerPost', 1, 0],
    [3, 6, 'PerPost', 3, 0.05],
    [3, 10, 'PerSqFt', 0.11, 0.1],
    [3, 11, 'PerSqFt', 0.18, 0.1],
    [3, 14, 'PerSqFt', 0.1, 0.05],
    [3, 15, 'PerSqFt', 0.012, 0],
    [3, 12, 'PerLinearFoot', 1 / 6, 0],
    [3, 13, 'PerStairSet', 1, 0],
    [3, 16, 'PerJob', 1, 0],
  ];
  for (const r of rules) insRule.run(...r);
}

module.exports = { seed };
