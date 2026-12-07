// <<control>> EstimateService (UC-01 Create estimate, includes UC-02 Generate material takeoff).
// FR-01 to FR-09. The takeoff and price are recalculated from the layout on every save
// and again just before sending (FR-09), so a changed layout or style can never be sent stale.

const { DomainError } = require('../domain/errors');

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

class EstimateService {
  constructor({ estimates, priceBook, calculator, pricing, permitPolicy }) {
    this.estimates = estimates;
    this.priceBook = priceBook;
    this.calculator = calculator;
    this.pricing = pricing;
    this.permitPolicy = permitPolicy;
  }

  // Normalises and checks the form input. Throws DomainError with a readable message.
  validate(input, book) {
    const name = String(input.customer?.name || '').trim();
    const email = String(input.customer?.email || '').trim();
    const siteAddress = String(input.siteAddress || '').trim();
    if (!name) throw new DomainError('Enter the customer name (FR-01).');
    if (!EMAIL.test(email)) throw new DomainError('Enter a valid customer email so the quote link can be sent.');
    if (!siteAddress) throw new DomainError('Enter the site address (FR-01).');
    if (!Array.isArray(input.elements) || input.elements.length === 0) {
      throw new DomainError('Add at least one fence or deck to the layout.');
    }

    const elements = input.elements.map((el, i) => {
      const n = i + 1;
      const style = book.styles.get(Number(el.styleId));
      if (!style) throw new DomainError(`Layout item ${n}: choose a style from the price book (FR-05).`);
      if (style.kind !== el.kind) throw new DomainError(`Layout item ${n}: ${style.name} is not a ${el.kind.toLowerCase()} style.`);

      if (el.kind === 'Fence') {
        const runs = (el.runs || []).map((r, j) => {
          const lengthFt = Number(r.lengthFt || 0);
          const lengthIn = Number(r.lengthIn || 0);
          const gates = String(r.gates ?? '')
            .split(',')
            .map((g) => g.trim())
            .filter(Boolean)
            .map(Number);
          const total = lengthFt + lengthIn / 12;
          if (!(total > 0) || lengthIn < 0 || lengthIn >= 12) {
            throw new DomainError(`Fence ${n}, run ${j + 1}: enter a length in feet and inches (0-11 in).`);
          }
          if (gates.some((g) => !(g > 0))) throw new DomainError(`Fence ${n}, run ${j + 1}: gate widths must be positive numbers in feet.`);
          if (gates.reduce((a, b) => a + b, 0) >= total) {
            throw new DomainError(`Fence ${n}, run ${j + 1}: gates are wider than the run.`);
          }
          return { lengthFt, lengthIn, gates };
        });
        if (!runs.length) throw new DomainError(`Fence ${n}: add at least one run (FR-02).`);
        const endPosts = Number(el.endPosts || 0);
        const cornerPosts = Number(el.cornerPosts || 0);
        if (endPosts < 0 || cornerPosts < 0 || !Number.isInteger(endPosts) || !Number.isInteger(cornerPosts)) {
          throw new DomainError(`Fence ${n}: end and corner posts must be whole numbers (FR-03).`);
        }
        if (endPosts + cornerPosts === 0) throw new DomainError(`Fence ${n}: a fence needs at least one end or corner post.`);
        return { kind: 'Fence', styleId: style.id, styleName: style.name, runs, endPosts, cornerPosts };
      }

      const lengthFt = Number(el.lengthFt);
      const widthFt = Number(el.widthFt);
      const heightIn = Number(el.heightIn || 0);
      const stairSets = Number(el.stairSets || 0);
      if (!(lengthFt > 0) || !(widthFt > 0)) throw new DomainError(`Deck ${n}: enter the length and width in feet (FR-04).`);
      if (heightIn < 0) throw new DomainError(`Deck ${n}: height above grade cannot be negative.`);
      if (!Number.isInteger(stairSets) || stairSets < 0) throw new DomainError(`Deck ${n}: stair sets must be a whole number.`);
      return { kind: 'Deck', styleId: style.id, styleName: style.name, lengthFt, widthFt, heightIn, attached: Boolean(el.attached), stairSets };
    });

    return {
      customer: { name, email, phone: String(input.customer?.phone || '').trim() },
      siteAddress,
      notes: String(input.notes || '').trim(),
      elements,
    };
  }

  create(input, user, now) {
    const book = this.priceBook.load();
    const clean = this.validate(input, book);
    return this.estimates.create(clean, user.id, now);
  }

  update(id, input, user, now) {
    const existing = this.estimates.findById(id);
    if (!existing) throw new DomainError('Estimate not found.');
    if (existing.quote?.versions.some((v) => v.status === 'Accepted')) {
      throw new DomainError('This quote has been accepted; the estimate can no longer be changed (FR-50).');
    }
    const book = this.priceBook.load();
    this.estimates.update(id, this.validate(input, book), now);
  }

  // UC-02: takeoff + price + permit preview, always recalculated from the stored layout.
  calculate(elements) {
    const book = this.priceBook.load();
    const settings = this.priceBook.settings();
    const { lines, measured } = this.calculator.calculate(elements, book);
    const price = this.pricing.price(lines, measured, settings);
    const permit = this.permitPolicy.requiresPermit(elements, settings);
    return { takeoff: lines, measured, price, permit, book };
  }

  view(id) {
    const estimate = this.estimates.findById(id);
    if (!estimate) return null;
    return { estimate, ...this.calculate(estimate.elements) };
  }
}

module.exports = { EstimateService };
