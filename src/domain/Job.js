// <<entity>> Job and Crew (Design Class Model 2, DDR-2).
// The Job is built from the accepted QuoteVersion (Domain decision 4), owns its
// ReadinessChecklist, and guards its own install date in scheduleInstall().

const { DomainError, NotReadyException, CrewBookedException } = require('./errors');
const { ReadinessChecklist, AcceptanceItem, DepositItem, LocateItem, PermitItem } = require('./ReadinessChecklist');

class Crew {
  constructor({ id, name, leadHand, bookedDates }) {
    this.id = id;
    this.name = name;
    this.leadHand = leadHand; // { id, name, email }
    this.bookedDates = bookedDates || new Map(); // date -> jobId
  }
  // FR-35: one job per crew per day.
  isBooked(date, exceptJobId = null) {
    const jobId = this.bookedDates.get(date);
    return jobId !== undefined && jobId !== exceptJobId;
  }
}

class Job {
  // «create» Job(v, permitRequired) from the sequence diagram.
  constructor(v, permitRequired, permitReason = '') {
    if (!v) return; // used by Job.restore()
    this.id = null;
    this.jobNo = null;
    this.quoteVersionId = v.id;
    this.quoteNo = v.quoteNo;
    this.customer = v.customer;
    this.siteAddress = v.siteAddress;
    this.notes = v.notes;
    this.elements = v.elements();
    this.takeoff = v.takeoff();
    this.price = v.price;
    this.permitRequired = permitRequired;
    this.status = 'AwaitingClearances'; // JobStatus
    this.crewId = null;
    this.installDate = null;
    this.orders = [];
    this.usage = [];

    // «create» ReadinessChecklist() and its items (FR-21).
    this.checklist = new ReadinessChecklist();
    this.checklist.addItem(new AcceptanceItem({ acceptedName: v.acceptedName, acceptedAt: v.acceptedAt }));
    this.checklist.addItem(new DepositItem({ amountDue: v.depositAmount() }));
    this.checklist.addItem(new LocateItem());
    if (permitRequired) this.checklist.addItem(new PermitItem({ reason: permitReason }));
  }

  static restore(data) {
    const job = new Job();
    Object.assign(job, data);
    return job;
  }

  attachOrders(orders) {
    this.orders = orders;
  }

  // Keeps status in step with the checklist. Scheduled/Completed are set by actions.
  refreshStatus(today) {
    if (this.status === 'Scheduled' || this.status === 'Completed') return;
    this.status = this.checklist.isClearedAsOf(today) ? 'Ready' : 'AwaitingClearances';
  }

  // FR-27, FR-34, FR-35, BR-10. DDR-2: refuse, never just warn.
  scheduleInstall(crew, date, calendar, today) {
    if (this.status === 'Completed') throw new DomainError('This job is already completed.');
    if (!date) throw new DomainError('Choose an install date.');
    if (date < today) throw new DomainError('The install date cannot be in the past.');
    if (!calendar.isWorkingDay(date)) throw new DomainError(`${date} is not a working day for crews.`);
    const missing = this.checklist.missing(date);
    if (missing.length) throw new NotReadyException(missing);
    if (crew.isBooked(date, this.id)) throw new CrewBookedException(crew.name, date);
    const changed = this.installDate !== date || this.crewId !== crew.id;
    this.crewId = crew.id;
    this.installDate = date;
    this.status = 'Scheduled';
    return changed;
  }

  // FR-31: lead hand records short / leftover per takeoff line at close-out.
  closeOut(entries, user, now) {
    if (this.status !== 'Scheduled') throw new DomainError('Only a scheduled job can be closed out.');
    const records = this.takeoff.map((line) => {
      const e = entries['m' + line.materialId] || entries[line.materialId] || {};
      const shortQty = Number(e.short || 0);
      const leftoverQty = Number(e.leftover || 0);
      if (shortQty < 0 || leftoverQty < 0 || !Number.isFinite(shortQty) || !Number.isFinite(leftoverQty)) {
        throw new DomainError(`Quantities for ${line.materialName} must be zero or more.`);
      }
      if (shortQty > 0 && leftoverQty > 0) {
        throw new DomainError(`${line.materialName} cannot be both short and left over.`);
      }
      if (leftoverQty > line.purchaseQty) {
        throw new DomainError(`${line.materialName}: left over (${leftoverQty}) cannot be more than was ordered (${line.purchaseQty}).`);
      }
      return {
        materialId: line.materialId,
        materialName: line.materialName,
        unit: line.unit,
        takeoffQty: line.purchaseQty,
        shortQty,
        leftoverQty,
        usedQty: line.purchaseQty + shortQty - leftoverQty,
        recordedBy: user,
        recordedAt: now,
      };
    });
    this.usage = records;
    this.status = 'Completed';
    return records;
  }
}

module.exports = { Job, Crew };
