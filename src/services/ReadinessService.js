// <<control>> ReadinessService (UC-07 Track job readiness). FR-23, FR-24, FR-25, FR-28, NFR-13.
// Every change is logged with user, date and time.

const { DomainError } = require('../domain/errors');

class ReadinessService {
  constructor({ jobs, audit }) {
    this.jobs = jobs;
    this.audit = audit;
  }

  change(jobId, kind, user, now, today, mutate) {
    const job = this.jobs.findById(jobId);
    if (!job) throw new DomainError('Job not found.');
    if (job.status === 'Completed') throw new DomainError('This job is completed.');
    const item = job.checklist.item(kind);
    if (!item) throw new DomainError(`This job has no ${kind.toLowerCase()} item.`);
    const detail = mutate(item);
    item.touch(user.name, now);

    // FR-28: if a scheduled date is no longer covered (e.g. locate validity shortened),
    // the job goes back to awaiting clearances.
    let unscheduled = false;
    if (job.status === 'Scheduled' && !job.checklist.isComplete(job.installDate)) {
      job.status = 'AwaitingClearances';
      job.crewId = null;
      job.installDate = null;
      unscheduled = true;
    }
    job.refreshStatus(today);
    this.jobs.save(job);
    this.audit.record('job', job.id, `${item.label} updated`, detail, user.name, now);
    if (unscheduled) this.audit.record('job', job.id, 'Returned to awaiting clearances', 'install date no longer cleared', user.name, now);
    return job;
  }

  recordLocateRequest(jobId, { requestNo, requestDate }, user, now, today) {
    return this.change(jobId, 'Locate', user, now, today, (item) => {
      item.recordRequest(requestNo, requestDate);
      return `request ${item.requestNo} on ${item.requestDate}`;
    });
  }

  recordLocateClearance(jobId, { clearedDate, validUntil }, user, now, today) {
    return this.change(jobId, 'Locate', user, now, today, (item) => {
      item.recordClearance(clearedDate, validUntil);
      return `cleared ${clearedDate}, valid until ${validUntil}`;
    });
  }

  recordDeposit(jobId, { amount, receivedOn }, user, now, today) {
    return this.change(jobId, 'Deposit', user, now, today, (item) => {
      item.record(Number(amount), receivedOn, 'Manual');
      return `$${Number(amount).toFixed(2)} received ${receivedOn} (manual)`;
    });
  }

  recordPermit(jobId, { result, permitNo, note }, user, now, today) {
    return this.change(jobId, 'Permit', user, now, today, (item) => {
      if (result === 'Issued') {
        item.recordIssued(permitNo);
        return `permit ${item.permitNo} issued`;
      }
      if (result === 'NotRequired') {
        item.recordNotRequired(note);
        return `not required: ${item.note}`;
      }
      throw new DomainError('Choose whether the permit was issued or is not required.');
    });
  }

  history(jobId) {
    return this.audit.forEntity('job', jobId);
  }
}

module.exports = { ReadinessService };
