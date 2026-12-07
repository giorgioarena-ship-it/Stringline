// <<control>> QuoteService (UC-03 Send quote, UC-04 Review quote, UC-05 Accept quote).
// acceptQuote() follows the accept-quote sequence diagram message for message.

const crypto = require('crypto');
const { DomainError, QuoteRefusedException } = require('../domain/errors');
const { WorkingCalendar } = require('../domain/WorkingCalendar');

const money = (x) => '$' + x.toFixed(2);

class QuoteService {
  constructor({ quotes, estimates, estimateService, jobService, priceBook, email, transaction }) {
    this.quotes = quotes;
    this.estimates = estimates;
    this.estimateService = estimateService;
    this.jobService = jobService;
    this.priceBook = priceBook;
    this.email = email;
    this.transaction = transaction; // runs a function inside one database transaction
  }

  // NFR-06: random token of at least 128 bits.
  static newToken() {
    return crypto.randomBytes(16).toString('hex');
  }

  // UC-03, FR-09, FR-11, FR-12, FR-19.
  sendQuote(estimateId, user, baseUrl, now, today) {
    const estimate = this.estimates.findById(estimateId);
    if (!estimate) throw new DomainError('Estimate not found.');
    const versions = estimate.quote?.versions || [];
    if (versions.some((v) => v.status === 'Accepted')) {
      throw new DomainError('This quote has already been accepted (FR-50).');
    }

    // FR-09: recalculate the takeoff and price right before sending.
    const { takeoff, price } = this.estimateService.calculate(estimate.elements);
    const settings = this.priceBook.settings();
    const token = QuoteService.newToken();
    const expiresOn = WorkingCalendar.addDays(today, settings.quoteValidityDays); // BR-04

    const versionNo = this.transaction(() => {
      const quoteId = this.quotes.ensureQuote(estimateId);
      // FR-19: earlier versions are kept but superseded, so their links can no longer be accepted.
      const older = this.quotes.versionsOf(quoteId);
      older.forEach((v) => v.supersede());
      if (older.length) this.quotes.save({ versions: older });
      const n = this.quotes.addVersion(quoteId, { token, sentAt: now, expiresOn, elements: estimate.elements, takeoff, price });
      this.estimates.setStatus(estimateId, 'Quoted');
      return n;
    });

    const link = `${baseUrl}/q/${token}`;
    this.email.send(
      estimate.customer.email,
      `Your ${settings.companyName} quote${versionNo > 1 ? ` (revised, version ${versionNo})` : ''}`,
      `Hi ${estimate.customer.name},\n\nYour quote for ${estimate.siteAddress} is ready.\n` +
        `Total ${money(price.total)} incl. HST. Deposit to book: ${money(price.deposit)}.\n` +
        `View and accept it here (valid until ${expiresOn}):\n${link}\n\n— ${user.name}, ${settings.companyName}`,
      now
    );
    return { token, link, versionNo, expiresOn };
  }

  // UC-04: the customer opens the link. FR-13 (no account), FR-18 (expiry).
  viewQuote(token, today) {
    const v = this.quotes.findVersionByToken(token);
    if (!v) return null;
    if (v.status === 'Sent' && v.isExpired(today)) {
      v.markExpired();
      this.quotes.save(v.quote());
    }
    return v;
  }

  // UC-05 Accept quote — see the accept-quote sequence diagram.
  acceptQuote(token, typedName, now, today) {
    const v = this.quotes.findVersionByToken(token);
    if (!v) throw new QuoteRefusedException('notfound', 'This quote link is not valid.');

    // alt [v.isCurrent() = false]
    if (!v.isCurrent()) {
      throw new QuoteRefusedException('superseded', 'A newer version of this quote exists. Please use the latest link we emailed you.');
    }
    // alt [v.isExpired(today) = true]
    if (v.isExpired(today)) {
      v.markExpired();
      this.quotes.save(v.quote());
      throw new QuoteRefusedException('expired', 'This quote has expired. Please contact us for an updated quote.');
    }

    // [else]
    const { acceptance, job } = this.transaction(() => {
      const acceptance = v.accept(typedName, now);
      const job = this.jobService.createJob(v, now);
      this.quotes.save(v.quote());
      return { acceptance, job };
    });

    const settings = this.priceBook.settings();
    this.email.send(
      v.customer.email,
      'Quote accepted',
      `Thank you ${acceptance.name}. We have recorded your acceptance of quote ${v.quoteNo} on ${now.slice(0, 16).replace('T', ' ')}.\n` +
        `Deposit due to book your install: ${money(v.depositAmount())} (e-transfer to ${settings.officeManagerEmail} or cheque).\n` +
        `We will confirm your install date once utility locates and any permits are cleared.`,
      now
    );
    this.email.send(
      settings.officeManagerEmail,
      'New job awaiting clearances',
      `${job.jobNo} created for ${v.customer.name}, ${v.siteAddress}.\n` +
        `Checklist: ${job.checklist.items.map((i) => i.label).join(', ')}.` +
        (job.permitRequired ? `\nPermit check flagged: ${job.checklist.item('Permit').reason}.` : ''),
      now
    );
    return { acceptance, job, deposit: v.depositAmount() };
  }

  // UC-04 alternate: FR-16 decline.
  declineQuote(token, now) {
    const v = this.quotes.findVersionByToken(token);
    if (!v) throw new QuoteRefusedException('notfound', 'This quote link is not valid.');
    if (!v.isCurrent()) throw new QuoteRefusedException('superseded', 'A newer version of this quote exists.');
    v.decline(now);
    this.quotes.save(v.quote());
    this.email.send(
      this.priceBook.settings().officeManagerEmail,
      `Quote ${v.quoteNo} declined`,
      `${v.customer.name} declined quote ${v.quoteNo} (version ${v.versionNo}) for ${v.siteAddress}.`,
      now
    );
    return v;
  }
}

module.exports = { QuoteService };
