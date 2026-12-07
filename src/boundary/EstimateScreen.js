// <<boundary>> EstimateScreen (UC-01, UC-02, UC-03). Takes input, calls one control method, shows the result.

const { DomainError } = require('../domain/errors');

module.exports = (app, { services, requires, clock, baseUrl }) => {
  const { estimateService, quoteService, repos } = services;

  const formData = () => {
    const book = repos.priceBook.load();
    return { styles: [...book.styles.values()].map(({ id, name, kind }) => ({ id, name, kind })) };
  };

  const parse = (body) => {
    let elements;
    try {
      elements = JSON.parse(body.elementsJson || '[]');
    } catch {
      throw new DomainError('The layout could not be read. Please try again.');
    }
    return {
      customer: { name: body.customerName, email: body.customerEmail, phone: body.customerPhone },
      siteAddress: body.siteAddress,
      notes: body.notes,
      elements,
    };
  };

  app.get('/estimates', requires('estimate.view'), (req, res) => {
    res.render('estimates', { title: 'Estimates', estimates: repos.estimates.findAll() });
  });

  app.get('/estimates/new', requires('estimate.edit'), (req, res) => {
    res.render('estimate-form', { title: 'New estimate', ...formData(), estimate: null, input: null, error: null });
  });

  app.post('/estimates', requires('estimate.edit'), (req, res) => {
    const input = parse(req.body);
    try {
      const id = estimateService.create(input, req.session.user, clock.now());
      res.redirect(`/estimates/${id}`);
    } catch (e) {
      if (!(e instanceof DomainError)) throw e;
      res.status(400).render('estimate-form', { title: 'New estimate', ...formData(), estimate: null, input, error: e.message });
    }
  });

  app.get('/estimates/:id', requires('estimate.view'), (req, res) => {
    const view = estimateService.view(Number(req.params.id));
    if (!view) return res.status(404).render('error', { title: 'Not found', message: 'Estimate not found.' });
    res.render('estimate', { title: view.estimate.estimateNo, ...view, sent: req.query.sent || null });
  });

  app.get('/estimates/:id/edit', requires('estimate.edit'), (req, res) => {
    const estimate = repos.estimates.findById(Number(req.params.id));
    if (!estimate) return res.status(404).render('error', { title: 'Not found', message: 'Estimate not found.' });
    res.render('estimate-form', { title: `Edit ${estimate.estimateNo}`, ...formData(), estimate, input: null, error: null });
  });

  app.post('/estimates/:id', requires('estimate.edit'), (req, res) => {
    const id = Number(req.params.id);
    const input = parse(req.body);
    try {
      estimateService.update(id, input, req.session.user, clock.now());
      res.redirect(`/estimates/${id}?ok=Estimate+updated+and+recalculated`);
    } catch (e) {
      if (!(e instanceof DomainError)) throw e;
      const estimate = repos.estimates.findById(id);
      res.status(400).render('estimate-form', { title: `Edit ${estimate.estimateNo}`, ...formData(), estimate, input, error: e.message });
    }
  });

  app.post('/estimates/:id/send', requires('quote.send'), (req, res) => {
    const id = Number(req.params.id);
    const r = quoteService.sendQuote(id, req.session.user, baseUrl(req), clock.now(), clock.today());
    res.redirect(`/estimates/${id}?sent=${r.versionNo}`);
  });
};
