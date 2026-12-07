// <<boundary>> JobReadinessScreen (UC-07 Track job readiness, UC-08 Order materials).

const { DomainError } = require('../domain/errors');

module.exports = (app, { services, requires, clock }) => {
  const { jobService, readinessService, repos } = services;

  const show = (req, res, jobId, error = null, status = 200) => {
    const job = jobService.get(jobId, clock.today());
    if (!job) return res.status(404).render('error', { title: 'Not found', message: 'Job not found.' });
    res.status(status).render('job', {
      title: job.jobNo,
      job,
      crews: repos.crews.findAll(),
      history: readinessService.history(job.id),
      error,
    });
  };

  // Wraps a readiness change: on a rule error, re-show the screen with the message.
  const change = (fn, okMsg) => (req, res) => {
    const id = Number(req.params.id);
    try {
      fn(id, req.body, req.session.user, clock.now(), clock.today());
      res.redirect(`/jobs/${id}?ok=${encodeURIComponent(okMsg)}`);
    } catch (e) {
      if (!(e instanceof DomainError)) throw e;
      show(req, res, id, e.message, 400);
    }
  };

  app.get('/jobs', requires('job.view'), (req, res) => {
    res.render('jobs', { title: 'Jobs', jobs: jobService.list(clock.today()) });
  });

  app.get('/jobs/:id', requires('job.view'), (req, res) => show(req, res, Number(req.params.id)));

  app.post('/jobs/:id/locate-request', requires('job.readiness'),
    change((id, b, u, now, today) => readinessService.recordLocateRequest(id, b, u, now, today), 'Locate request recorded'));
  app.post('/jobs/:id/locate-clearance', requires('job.readiness'),
    change((id, b, u, now, today) => readinessService.recordLocateClearance(id, b, u, now, today), 'Locate clearance recorded'));
  app.post('/jobs/:id/deposit', requires('job.readiness'),
    change((id, b, u, now, today) => readinessService.recordDeposit(id, b, u, now, today), 'Deposit recorded'));
  app.post('/jobs/:id/permit', requires('job.readiness'),
    change((id, b, u, now, today) => readinessService.recordPermit(id, b, u, now, today), 'Permit result recorded'));

  app.get('/jobs/:id/orders', requires('orders.view'), (req, res) => {
    const job = jobService.get(Number(req.params.id), clock.today());
    if (!job) return res.status(404).render('error', { title: 'Not found', message: 'Job not found.' });
    const suppliers = new Map(repos.priceBook.load().suppliers.map((s) => [s.id, s]));
    res.render('orders', { title: `${job.jobNo} order list`, job, suppliers });
  });
};
