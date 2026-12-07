// <<entity>> QuoteVersion (Domain decision 2). One sent offer of a Quote.
// It decides for itself whether it can be accepted (Sequence diagram UC-05):
//   isCurrent(), isExpired(today), accept(typedName, now).

const { DomainError, QuoteRefusedException } = require('./errors');

class QuoteVersion {
  constructor(data) {
    this.id = data.id || null;
    this.quoteId = data.quoteId;
    this.quoteNo = data.quoteNo;
    this.estimateId = data.estimateId;
    this.versionNo = data.versionNo;
    this.latestVersionNo = data.latestVersionNo ?? data.versionNo;
    this.token = data.token;
    this.status = data.status || 'Sent'; // VersionStatus
    this.sentAt = data.sentAt;
    this.expiresOn = data.expiresOn;
    this.customer = data.customer; // { name, email, phone }
    this.siteAddress = data.siteAddress;
    this.notes = data.notes || '';
    this._elements = data.elements; // layout snapshot
    this._takeoff = data.takeoff; // TakeoffLine snapshot (read-only once sent, NFR-12)
    this.price = data.price; // PriceBreakdown snapshot
    this.acceptedName = data.acceptedName || null;
    this.acceptedAt = data.acceptedAt || null;
    this.declinedAt = data.declinedAt || null;
  }

  // Accessors named in the sequence diagram.
  quote() {
    return { id: this.quoteId, quoteNo: this.quoteNo, versions: [this] };
  }
  elements() {
    return this._elements;
  }
  takeoff() {
    return this._takeoff;
  }
  depositAmount() {
    return this.price.deposit;
  }

  // Only the latest version can be accepted (FR-47 to FR-50).
  isCurrent() {
    return this.versionNo === this.latestVersionNo && this.status !== 'Superseded';
  }

  // FR-18, BR-04: a quote can only be accepted before its expiry date.
  isExpired(today) {
    return today > this.expiresOn;
  }

  markExpired() {
    if (this.status === 'Sent') this.status = 'Expired';
  }

  supersede() {
    if (this.status === 'Sent' || this.status === 'Expired') this.status = 'Superseded';
  }

  // FR-14, BR-04: accepted once, by typed name, recording name, date and time.
  accept(typedName, now) {
    const name = (typedName || '').trim();
    if (name.length < 2) throw new DomainError('Type your full name to accept the quote.');
    if (this.status === 'Accepted') throw new QuoteRefusedException('accepted', 'This quote has already been accepted.');
    if (this.status !== 'Sent') throw new QuoteRefusedException(this.status.toLowerCase(), `This quote is ${this.status.toLowerCase()}.`);
    this.status = 'Accepted';
    this.acceptedName = name;
    this.acceptedAt = now;
    return { name, at: now, versionNo: this.versionNo };
  }

  // FR-16
  decline(now) {
    if (this.status !== 'Sent') throw new QuoteRefusedException(this.status.toLowerCase(), `This quote is ${this.status.toLowerCase()}.`);
    this.status = 'Declined';
    this.declinedAt = now;
  }
}

module.exports = { QuoteVersion };
