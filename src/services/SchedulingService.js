// <<control>> SchedulingService (UC-09 Schedule job). FR-27, FR-34, FR-35, FR-39.
// It never checks readiness itself: it must go through Job.scheduleInstall() (DDR-2).

const { DomainError } = require('../domain/errors');
const { WorkingCalendar } = require('../domain/WorkingCalendar');

class SchedulingService {
  constructor({ jobs, crews, priceBook, email, audit }) {
    this.jobs = jobs;
    this.crews = crews;
    this.priceBook = priceBook;
    this.email = email;
    this.audit = audit;
  }

  calendar() {
    return new WorkingCalendar(this.priceBook.settings().workingDays);
  }

  scheduleJob(jobId, crewId, date, user, now, today) {
    const job = this.jobs.findById(jobId);
    if (!job) throw new DomainError('Job not found.');
    const crew = this.crews.findById(Number(crewId));
    if (!crew) throw new DomainError('Choose a crew.');

    const changed = job.scheduleInstall(crew, date, this.calendar(), today); // may throw NotReady / CrewBooked
    job.crewName = crew.name;
    this.jobs.save(job);
    this.audit.record('job', job.id, 'Install scheduled', `${crew.name} on ${date}`, user.name, now);

    // FR-39: tell the customer and the lead hand.
    if (changed) {
      const company = this.priceBook.settings().companyName;
      this.email.send(
        job.customer.email,
        `Your install date: ${date}`,
        `Hi ${job.customer.name},\n\nYour project at ${job.siteAddress} is booked for ${date}. ` +
          `Our crew will arrive between 7:30 and 8:30 am.\n\n— ${company}`,
        now
      );
      this.email.send(
        crew.leadHand.email,
        `${job.jobNo} assigned to ${crew.name} on ${date}`,
        `${job.jobNo} — ${job.customer.name}, ${job.siteAddress}.\nOpen the job package in Stringline for the layout and material list.`,
        now
      );
    }
    return job;
  }

  // Upcoming bookings for the schedule screen.
  board(today) {
    return this.crews.findAll().map((crew) => ({
      crew,
      jobs: this.jobs.findAll({ crewId: crew.id }).filter((j) => j.installDate && j.installDate >= today),
    }));
  }
}

module.exports = { SchedulingService };
