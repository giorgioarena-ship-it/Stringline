// <<control>> JobService (UC-05 job creation, UC-14 View job package, UC-15 Record material usage).

const { Job } = require('../domain/Job');
const { DomainError, AccessDeniedException } = require('../domain/errors');

class JobService {
  constructor({ jobs, crews, priceBook, permitPolicy, orderListBuilder, audit }) {
    this.jobs = jobs;
    this.crews = crews;
    this.priceBook = priceBook;
    this.permitPolicy = permitPolicy;
    this.orderListBuilder = orderListBuilder;
    this.audit = audit;
  }

  // createJob(v) from the sequence diagram. FR-20, FR-21, FR-22, FR-29.
  createJob(v, now) {
    const { permitRequired, reason } = this.permitPolicy.requiresPermit(v.elements(), this.priceBook.settings());
    const job = new Job(v, permitRequired, reason);
    job.createdAt = now;
    const orders = this.orderListBuilder.buildOrders(v.takeoff());
    job.attachOrders(orders);
    this.jobs.save(job);
    this.audit.record('job', job.id, 'Job created', `from ${v.quoteNo} v${v.versionNo}`, 'system', now);
    return job;
  }

  get(id, today) {
    const job = this.jobs.findById(id);
    if (job) job.refreshStatus(today);
    return job;
  }

  list(today) {
    const all = this.jobs.findAll();
    all.forEach((j) => j.refreshStatus(today));
    return all;
  }

  // UC-14: a lead hand only sees their own crew's jobs.
  jobsForLeadHand(staffId) {
    const crew = this.crews.findByLeadHand(staffId);
    return crew ? { crew, jobs: this.jobs.findAll({ crewId: crew.id }) } : { crew: null, jobs: [] };
  }

  assertLeadHandOwns(job, user) {
    const crew = this.crews.findByLeadHand(user.id);
    if (!crew || crew.id !== job.crewId) throw new AccessDeniedException(user.role, 'another crew’s job');
  }

  // UC-15, FR-31.
  closeOut(jobId, entries, user, now) {
    const job = this.jobs.findById(jobId);
    if (!job) throw new DomainError('Job not found.');
    this.assertLeadHandOwns(job, user);
    const records = job.closeOut(entries, user.name, now);
    job.completedAt = now;
    this.jobs.save(job);
    const short = records.filter((r) => r.shortQty > 0).length;
    const left = records.filter((r) => r.leftoverQty > 0).length;
    this.audit.record('job', job.id, 'Closed out', `${short} material(s) short, ${left} with leftovers`, user.name, now);
    return job;
  }
}

module.exports = { JobService };
