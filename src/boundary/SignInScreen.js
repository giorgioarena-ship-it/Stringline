// <<boundary>> SignInScreen — SIMULATED sign-in: pick a staff member (see AuthService).
// Also hosts the Outbox (simulated email) and the read-only price book.

const HOME = { Estimator: '/estimates', OfficeManager: '/jobs', LeadHand: '/my-jobs' };

module.exports = (app, { services, requires, resetDemo }) => {
  const { auth, repos, email } = services;

  app.get('/', (req, res) => {
    if (req.session) return res.redirect(HOME[req.session.user.role]);
    res.render('signin', { title: 'Sign in', staff: repos.staff.findAll(), next: req.query.next || '' });
  });

  app.post('/signin', (req, res) => {
    const session = auth.signIn(req.body.staffId);
    res.setHeader('Set-Cookie', `sid=${session.sid}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${8 * 3600}`);
    const next = req.body.next && req.body.next.startsWith('/') ? req.body.next : HOME[session.user.role];
    res.redirect(next);
  });

  app.post('/signout', (req, res) => {
    if (req.session) auth.signOut(req.session.sid);
    res.setHeader('Set-Cookie', 'sid=; Path=/; Max-Age=0');
    res.redirect('/');
  });

  // Demo helper: put the data back to the seeded demo state and sign everyone out.
  app.post('/demo/reset', (req, res) => {
    resetDemo();
    auth.signOutAll();
    res.setHeader('Set-Cookie', 'sid=; Path=/; Max-Age=0');
    res.redirect('/?ok=' + encodeURIComponent('Demo data reset. Every estimate, quote, job and email was cleared.'));
  });

  // Demo helper: every simulated email the system has "sent".
  app.get('/outbox', (req, res) => {
    res.render('outbox', { title: 'Outbox (simulated email)', messages: email.all() });
  });

  app.get('/pricebook', requires('pricebook.view'), (req, res) => {
    const book = repos.priceBook.load();
    res.render('pricebook', { title: 'Price book', book, settings: repos.priceBook.settings() });
  });
};
