// <<control>> TakeoffCalculator + MeasureExtractor implementations (DDR-1).
// Step 1: a MeasureExtractor turns a layout element into measures (posts, sections, ...).
// Step 2: each ConstructionRule turns a measure into a quantity (rawQuantity).
// Rules are data in the price book, so a new style needs no code change (NFR-15).

const { DomainError } = require('../domain/errors');

const BASES = ['PerPost', 'PerSection', 'PerLinearFoot', 'PerSqFt', 'PerGate', 'PerStairSet', 'PerJob'];

const round2 = (x) => Math.round(x * 100) / 100;

// interface MeasureExtractor { extract(element, style) -> measures }

class FenceMeasureExtractor {
  // BR-09: one post at every end, corner and gate side; line posts evenly spaced
  // at no more than the style's maximum spacing.
  extract(fence, style) {
    const spacing = style.maxPostSpacingFt || 8;
    let sections = 0;
    let linePosts = 0;
    let totalFt = 0;
    let openFt = 0;
    let gateCount = 0;

    for (const run of fence.runs) {
      const lengthFt = Number(run.lengthFt || 0) + Number(run.lengthIn || 0) / 12;
      const gates = (run.gates || []).map(Number);
      const gateFt = gates.reduce((a, b) => a + b, 0);
      const fenceFt = lengthFt - gateFt;
      // Gates split a run into (gates + 1) fence segments; assume equal segments.
      const segments = gates.length + 1;
      const segmentFt = fenceFt / segments;
      const sectionsPerSegment = Math.ceil(segmentFt / spacing - 1e-9);
      sections += segments * sectionsPerSegment;
      linePosts += segments * (sectionsPerSegment - 1);
      totalFt += lengthFt;
      openFt += fenceFt;
      gateCount += gates.length;
    }

    const terminalPosts = Number(fence.endPosts || 0) + Number(fence.cornerPosts || 0) + 2 * gateCount;
    return {
      PerPost: terminalPosts + linePosts,
      PerSection: sections,
      PerLinearFoot: round2(openFt), // fence boards cover the open length, not gates
      PerSqFt: 0,
      PerGate: gateCount,
      PerStairSet: 0,
      PerJob: 1,
      // Not a rule basis; used for labour pricing and display.
      totalLengthFt: round2(totalFt),
      linePosts,
      terminalPosts,
    };
  }
}

class DeckMeasureExtractor {
  extract(deck, style) {
    const L = Number(deck.lengthFt);
    const W = Number(deck.widthFt);
    const spacing = style.maxPostSpacingFt || 8;
    // Footing posts on a grid; an attached deck uses a ledger on the house side.
    const postsAlongLength = Math.ceil(L / spacing - 1e-9) + 1;
    const rowsAcrossWidth = Math.ceil(W / spacing - 1e-9) + (deck.attached ? 0 : 1);
    // Railing goes on the open sides (house side has none when attached).
    const railingFt = deck.attached ? L + 2 * W : 2 * L + 2 * W;
    return {
      PerPost: postsAlongLength * rowsAcrossWidth,
      PerSection: 0,
      PerLinearFoot: round2(railingFt),
      PerSqFt: round2(L * W),
      PerGate: 0,
      PerStairSet: Number(deck.stairSets || 0),
      PerJob: 1,
      totalLengthFt: 0,
    };
  }
}

class TakeoffCalculator {
  constructor(extractors = { Fence: new FenceMeasureExtractor(), Deck: new DeckMeasureExtractor() }) {
    this.extractors = extractors;
  }

  // TakeoffCalculator picks an extractor by StyleKind.
  measure(element, style) {
    const extractor = this.extractors[style.kind];
    if (!extractor) throw new DomainError(`No measure extractor for style kind ${style.kind}.`);
    return extractor.extract(element, style);
  }

  // ConstructionRule.rawQuantity(measures)
  static rawQuantity(rule, measures) {
    if (!BASES.includes(rule.basis)) throw new DomainError(`Unknown basis ${rule.basis}.`);
    return measures[rule.basis] * rule.qtyPerBasis;
  }

  // FR-06, FR-07, BR-07.
  // priceBook: { styles: Map(id -> style with .rules[]), materials: Map(id -> material) }
  calculate(elements, priceBook) {
    const byMaterial = new Map();
    const measured = [];

    for (const element of elements) {
      const style = priceBook.styles.get(Number(element.styleId));
      if (!style) throw new DomainError('Choose a style for every fence or deck.');
      const measures = this.measure(element, style);
      const entry = { element, style, measures, materialCostShare: 0 };
      measured.push(entry);

      for (const rule of style.rules) {
        const raw = TakeoffCalculator.rawQuantity(rule, measures);
        if (raw <= 0) continue;
        const material = priceBook.materials.get(rule.materialId);
        // Unrounded cost of this element's materials; lets pricing split markup per style.
        entry.materialCostShare += raw * (1 + rule.wasteFactor) * material.unitCost;
        const line = byMaterial.get(material.id) || {
          materialId: material.id,
          materialName: material.name,
          unit: material.unit,
          unitCost: material.unitCost,
          supplierId: material.supplierId,
          supplierName: material.supplierName,
          rawQty: 0,
          withWasteQty: 0,
          wasteFactors: new Set(),
        };
        line.rawQty += raw;
        line.withWasteQty += raw * (1 + rule.wasteFactor); // FR-07
        line.wasteFactors.add(rule.wasteFactor);
        byMaterial.set(material.id, line);
      }
    }

    const lines = [...byMaterial.values()].map((l) => {
      // BR-07: always round up to whole units (small epsilon guards float noise).
      const purchaseQty = Math.ceil(l.withWasteQty - 1e-9);
      return {
        materialId: l.materialId,
        materialName: l.materialName,
        unit: l.unit,
        unitCost: l.unitCost,
        supplierId: l.supplierId,
        supplierName: l.supplierName,
        rawQty: round2(l.rawQty),
        wasteFactor: [...l.wasteFactors].length === 1 ? [...l.wasteFactors][0] : null,
        purchaseQty,
        lineCost: round2(purchaseQty * l.unitCost),
      };
    });
    lines.sort((a, b) => a.supplierName.localeCompare(b.supplierName) || a.materialName.localeCompare(b.materialName));
    return { lines, measured };
  }
}

module.exports = { TakeoffCalculator, FenceMeasureExtractor, DeckMeasureExtractor, BASES };
