// <<entity>> ReadinessChecklist and the four ReadinessItem subclasses (Domain decision 6, DDR-2).
// Each item answers isComplete(onDate) for itself, so the checklist never needs to know
// the rules of any single item. A fifth item would be one new subclass.

const { DomainError } = require('./errors');
const { WorkingCalendar, isValidDate } = require('./WorkingCalendar');

const LOCATE_LEAD_BUSINESS_DAYS = 5; // BR-01

class ReadinessItem {
  constructor(data = {}) {
    this.id = data.id || null;
    this.updatedBy = data.updatedBy || null;
    this.updatedAt = data.updatedAt || null;
  }
  isComplete(_onDate) {
    throw new Error('subclass must implement isComplete');
  }
  touch(user, now) {
    this.updatedBy = user;
    this.updatedAt = now;
  }
  toData() {
    return {};
  }
}

// Complete from the moment it is created, because a job only exists after acceptance.
class AcceptanceItem extends ReadinessItem {
  constructor(data = {}) {
    super(data);
    this.kind = 'Acceptance';
    this.label = 'Acceptance recorded';
    this.acceptedName = data.acceptedName || null;
    this.acceptedAt = data.acceptedAt || null;
  }
  isComplete() {
    return Boolean(this.acceptedName && this.acceptedAt);
  }
  toData() {
    return { acceptedName: this.acceptedName, acceptedAt: this.acceptedAt };
  }
}

// FR-24: the office manager records a deposit received outside the system.
class DepositItem extends ReadinessItem {
  constructor(data = {}) {
    super(data);
    this.kind = 'Deposit';
    this.label = 'Deposit received';
    this.amountDue = data.amountDue || 0;
    this.receivedAmount = data.receivedAmount ?? null;
    this.receivedOn = data.receivedOn || null;
    this.method = data.method || null; // PaymentMethod: Online | Manual
  }
  record(amount, receivedOn, method = 'Manual') {
    if (!(amount > 0)) throw new DomainError('Enter the deposit amount received.');
    if (!isValidDate(receivedOn)) throw new DomainError('Enter the date the deposit was received.');
    if (amount + 0.005 < this.amountDue) {
      throw new DomainError(
        `Deposit received ($${amount.toFixed(2)}) is less than the deposit due ($${this.amountDue.toFixed(2)}).`
      );
    }
    this.receivedAmount = amount;
    this.receivedOn = receivedOn;
    this.method = method;
  }
  isComplete() {
    return this.receivedOn !== null && this.receivedAmount !== null;
  }
  toData() {
    return {
      amountDue: this.amountDue,
      receivedAmount: this.receivedAmount,
      receivedOn: this.receivedOn,
      method: this.method,
    };
  }
}

// FR-23, FR-26, FR-28, BR-01, BR-02.
class LocateItem extends ReadinessItem {
  constructor(data = {}) {
    super(data);
    this.kind = 'Locate';
    this.label = 'Locate cleared';
    this.requestNo = data.requestNo || null;
    this.requestDate = data.requestDate || null;
    this.clearedDate = data.clearedDate || null;
    this.validUntil = data.validUntil || null;
  }
  recordRequest(requestNo, requestDate) {
    if (!requestNo || !String(requestNo).trim()) throw new DomainError('Enter the locate request number.');
    if (!isValidDate(requestDate)) throw new DomainError('Enter the locate request date.');
    this.requestNo = String(requestNo).trim();
    this.requestDate = requestDate;
  }
  recordClearance(clearedDate, validUntil) {
    if (!this.requestDate) throw new DomainError('Record the locate request before its clearance.');
    if (!isValidDate(clearedDate) || !isValidDate(validUntil)) {
      throw new DomainError('Enter both the cleared date and the valid-until date.');
    }
    if (clearedDate < this.requestDate) throw new DomainError('The cleared date cannot be before the request date.');
    if (validUntil < clearedDate) throw new DomainError('The valid-until date cannot be before the cleared date.');
    this.clearedDate = clearedDate;
    this.validUntil = validUntil;
  }
  // FR-26: earliest possible start is five business days after the request.
  earliestStart() {
    if (!this.requestDate) return null;
    return WorkingCalendar.addBusinessDays(this.requestDate, LOCATE_LEAD_BUSINESS_DAYS);
  }
  // Complete only if cleared, the date is not past validUntil (FR-28)
  // and not before the legal lead time (BR-01).
  isComplete(onDate) {
    if (!this.clearedDate || !this.validUntil) return false;
    if (!onDate) return true;
    return onDate <= this.validUntil && onDate >= this.earliestStart();
  }
  whyIncomplete(onDate) {
    if (!this.requestDate) return 'locate not requested';
    if (!this.clearedDate) return 'locate not cleared';
    if (onDate && onDate > this.validUntil) return `locate expires ${this.validUntil}`;
    if (onDate && onDate < this.earliestStart()) return `locate lead time (earliest ${this.earliestStart()})`;
    return null;
  }
  toData() {
    return {
      requestNo: this.requestNo,
      requestDate: this.requestDate,
      clearedDate: this.clearedDate,
      validUntil: this.validUntil,
    };
  }
}

// FR-22, FR-25, BR-03. Exists only when a permit check is flagged.
class PermitItem extends ReadinessItem {
  constructor(data = {}) {
    super(data);
    this.kind = 'Permit';
    this.label = 'Permit cleared';
    this.reason = data.reason || '';
    this.result = data.result || 'Pending'; // PermitResult: Pending | Issued | NotRequired
    this.permitNo = data.permitNo || null;
    this.note = data.note || null;
  }
  recordIssued(permitNo) {
    if (!permitNo || !String(permitNo).trim()) throw new DomainError('Enter the permit number.');
    this.result = 'Issued';
    this.permitNo = String(permitNo).trim();
    this.note = null;
  }
  recordNotRequired(note) {
    if (!note || !String(note).trim()) {
      throw new DomainError('Add a note explaining why the municipality said no permit is required.');
    }
    this.result = 'NotRequired';
    this.note = String(note).trim();
    this.permitNo = null;
  }
  isComplete() {
    return this.result === 'Issued' || this.result === 'NotRequired';
  }
  toData() {
    return { reason: this.reason, result: this.result, permitNo: this.permitNo, note: this.note };
  }
}

const ITEM_CLASSES = { Acceptance: AcceptanceItem, Deposit: DepositItem, Locate: LocateItem, Permit: PermitItem };

class ReadinessChecklist {
  constructor() {
    this.items = [];
  }
  addItem(item) {
    this.items.push(item);
  }
  item(kind) {
    return this.items.find((i) => i.kind === kind) || null;
  }
  // Complete for a specific install date (used by the scheduling gate).
  isComplete(onDate) {
    return this.items.every((i) => i.isComplete(onDate));
  }
  // Every clearance is in hand and none has expired as of today (used for the "Ready" status).
  // Date-specific rules such as the locate lead time are checked when a date is chosen.
  isClearedAsOf(today) {
    return this.items.every((i) => i.isComplete() && !(i.validUntil && i.validUntil < today));
  }
  // Human-readable list of what is still blocking the job on a given date.
  missing(onDate) {
    return this.items
      .filter((i) => !i.isComplete(onDate))
      .map((i) => (i.whyIncomplete ? i.whyIncomplete(onDate) : i.label.toLowerCase()));
  }
  static restoreItem(kind, data, meta) {
    const Cls = ITEM_CLASSES[kind];
    return new Cls({ ...data, ...meta });
  }
}

module.exports = {
  ReadinessChecklist,
  ReadinessItem,
  AcceptanceItem,
  DepositItem,
  LocateItem,
  PermitItem,
};
