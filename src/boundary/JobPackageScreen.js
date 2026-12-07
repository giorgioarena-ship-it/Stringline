// <<boundary>> Lead hand screens (UC-14 View job package, UC-15 Record material usage).

const { DomainError } = require('../domain/errors');

module.exports = (app, { services, requires, clock }) => {
  const { jobService } = services;

  app.get('/my-jobs', requires('job.package'), (req, res) => {
    const { crew, jobs } = jobService.jobsForLeadHand(req.session.user.id);
    res.render('my-jobs', { title: 'My jobs', crew, jobs });
  });

  const load = (req) => {
    const job = jobService.get(Number(req.params.id), clock.today());
    if (!job) throw new DomainError('Job not found.');
    jobService.assertLeadHandOwns(job, req.session.user);
    return job;
  };

  app.get('/jobs/:id/package', requires('job.package'), (req, res) => {
    res.render('package', { title: `Job package`, job: load(req), error: null });
  });

  app.post('/jobs/:id/closeout', requires('job.closeout'), (req, res) => {
    const job = load(req);
    try {
      jobService.closeOut(job.id, req.body.usage || {}, req.session.user, clock.now());
      res.redirect(`/jobs/${job.id}/package?ok=${encodeURIComponent('Close-out recorded')}`);
    } catch (e) {
      if (!(e instanceof DomainError)) throw e;
      res.status(400).render('package', { title: 'Job package', job, error: e.message });
    }
  });
};
