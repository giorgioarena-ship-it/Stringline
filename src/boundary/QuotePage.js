// <<boundary>> QuotePage (UC-04, UC-05). Public: the customer needs no account (FR-13);
// the 128-bit token in the link only opens its own quote (NFR-06).

const { DomainError } = require('../domain/errors');

module.exports = (app, { services, clock }) => {
  const { quoteService, repos } = services;

  const render = (res, v, extra = {}) =>
    res.render('quote', {
      title: `Quote ${v.quoteNo}`,
      v,
      settings: repos.priceBook.settings(),
      error: null,
      accepted: null,
      ...extra,
    });

  app.get('/q/:token', (req, res) => {
    const v = quoteService.viewQuote(req.params.token, clock.today());
    if (!v) return res.status(404).render('error', { title: 'Quote not found', message: 'This quote link is not valid.' });
    render(res, v);
  });

  // submitAcceptance(token, typedName) -> acceptQuote(token, typedName)
  app.post('/q/:token/accept', (req, res) => {
    try {
      const result = quoteService.acceptQuote(req.params.token, req.body.typedName, clock.now(), clock.today());
      const v = quoteService.viewQuote(req.params.token, clock.today());
      render(res, v, { accepted: result }); // showAccepted(acceptance, v.depositAmount())
    } catch (e) {
      if (!(e instanceof DomainError)) throw e;
      const v = quoteService.viewQuote(req.params.token, clock.today());
      if (!v) return res.status(404).render('error', { title: 'Quote not found', message: e.message });
      res.status(400);
      render(res, v, { error: e.message }); // showRefusal(...)
    }
  });

  app.post('/q/:token/decline', (req, res) => {
    try {
      quoteService.declineQuote(req.params.token, clock.now());
    } catch (e) {
      if (!(e instanceof DomainError)) throw e;
      const v = quoteService.viewQuote(req.params.token, clock.today());
      res.status(400);
      return render(res, v, { error: e.message });
    }
    render(res, quoteService.viewQuote(req.params.token, clock.today()));
  });
};
