// <<control>> PermitCheckPolicy.requiresPermit(elements, settings) (FR-22, BR-03).
// It FLAGS a permit check; it never decides. Staff confirm with the municipality (FR-25).

const MM_PER_INCH = 25.4;

class PermitCheckPolicy {
  requiresPermit(elements, settings) {
    const reasons = [];
    for (const el of elements) {
      if (el.kind !== 'Deck') continue;
      const heightMm = Number(el.heightIn || 0) * MM_PER_INCH;
      const area = Number(el.lengthFt) * Number(el.widthFt);
      if (el.attached) reasons.push('deck is attached to the house');
      if (heightMm > settings.permitHeightMm) {
        reasons.push(`walking surface ${el.heightIn}" above grade (over ${settings.permitHeightMm} mm)`);
      }
      // Area trigger is optional and switched on per municipality (BR-03).
      if (settings.permitAreaSqFt && area > settings.permitAreaSqFt) {
        reasons.push(`deck area ${area} sq ft (over ${settings.permitAreaSqFt} sq ft)`);
      }
    }
    return { permitRequired: reasons.length > 0, reason: reasons.join('; ') };
  }
}

module.exports = { PermitCheckPolicy };
