// <<control>> PricingService.price() -> PriceBreakdown (FR-08, BR-11, BR-05, BR-06).
//   material = sum of takeoff line costs (whole purchase units)
//   labour   = for each element: style labour rate x the style's labour measure
//   markup   = for each element: (its material + its labour) x its style's markup rate
//   subtotal = material + labour + markup;  HST = subtotal x 13%;  deposit = 25% of total

const round2 = (x) => Math.round(x * 100) / 100;

class PricingService {
  static labourMeasure(style, measures) {
    return style.labourBasis === 'PerSqFt' ? measures.PerSqFt : measures.totalLengthFt;
  }

  price(takeoffLines, measured, settings) {
    const material = takeoffLines.reduce((sum, l) => sum + l.lineCost, 0);
    const shareTotal = measured.reduce((s, m) => s + m.materialCostShare, 0) || 1;

    let labour = 0;
    let markup = 0;
    for (const m of measured) {
      const elementLabour = PricingService.labourMeasure(m.style, m.measures) * m.style.labourRate;
      // Each element carries its share of the (rounded-up) material cost.
      const elementMaterial = material * (m.materialCostShare / shareTotal);
      labour += elementLabour;
      markup += (elementMaterial + elementLabour) * m.style.markupRate;
    }

    // Round each part first so the lines on the quote always add up to the subtotal.
    const subtotal = round2(round2(material) + round2(labour) + round2(markup));
    const hst = round2(subtotal * settings.hstRate);
    const total = round2(subtotal + hst);
    const deposit = round2(total * settings.depositRate);
    return {
      material: round2(material),
      labour: round2(labour),
      markup: round2(markup),
      subtotal,
      hstRate: settings.hstRate,
      hst,
      total,
      depositRate: settings.depositRate,
      deposit,
    };
  }
}

module.exports = { PricingService };
