// <<boundary>> ScheduleScreen (UC-09 Schedule job).

const { DomainError } = require('../domain/errors');

module.exports = (app, { services, requires, clock }) => {
  const { schedulingService, jobService, readinessService, repos } = services;

  app.get('/schedule', requires('job.view'), (req, res) => {
    res.render('schedule', { title: 'Crew schedule', board: schedulingService.board(clock.today()) });
  });

  app.post('/jobs/:id/schedule', requires('job.schedule'), (req, res) => {
    const id = Number(req.params.id);
    try {
      schedulingService.scheduleJob(id, req.body.crewId, req.body.installDate, req.session.user, clock.now(), clock.today());
      res.redirect(`/jobs/${id}?ok=${encodeURIComponent('Install date confirmed; customer and lead hand notified')}`);
    } catch (e) {
      if (!(e instanceof DomainError)) throw e;
      // FR-27: the refusal is shown on the job screen, nothing is saved.
      const job = jobService.get(id, clock.today());
      res.status(400).render('job', {
        title: job.jobNo,
        job,
        crews: repos.crews.findAll(),
        history: readinessService.history(id),
        error: e.message,
        tried: { crewId: Number(req.body.crewId), installDate: req.body.installDate },
      });
    }
  });
};
