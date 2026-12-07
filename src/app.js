// Composition root: wires repositories (entity persistence), control services and
// boundary screens together, following the layered design (boundary → control → entity → persistence).

const path = require('path');
const express = require('express');

const { openDatabase, resetDemoData } = require('./persistence/database');
const repos = require('./persistence/repositories');
const { FakeEmailGateway } = require('./adapters/FakeEmailGateway');
const { WorkingCalendar } = require('./domain/WorkingCalendar');
const { DomainError } = require('./domain/errors');
const format = require('./boundary/format');

const { TakeoffCalculator } = require('./services/TakeoffCalculator');
const { PricingService } = require('./services/PricingService');
const { PermitCheckPolicy } = require('./services/PermitCheckPolicy');
const { OrderListBuilder } = require('./services/OrderListBuilder');
const { EstimateService } = require('./services/EstimateService');
const { QuoteService } = require('./services/QuoteService');
const { JobService } = require('./services/JobService');
const { ReadinessService } = require('./services/ReadinessService');
const { SchedulingService } = require('./services/SchedulingService');
const { AuthService } = require('./services/AuthService');

const systemClock = {
  // Local date-time (no "Z"), so recorded times display in the company's own time zone.
  now: () => {
    const d = new Date();
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 23);
  },
  today: () => WorkingCalendar.today(),
};

function buildServices(db) {
  const r = {
    priceBook: new repos.PriceBookRepository(db),
    estimates: new repos.EstimateRepository(db),
    quotes: new repos.QuoteRepository(db),
    jobs: new repos.JobRepository(db),
    crews: new repos.CrewRepository(db),
    staff: new repos.StaffRepository(db),
    audit: new repos.AuditLog(db),
  };
  const email = new FakeEmailGateway(db);
  const transaction = (fn) => db.transaction(fn)();
  const permitPolicy = new PermitCheckPolicy();

  const estimateService = new EstimateService({
    estimates: r.estimates,
    priceBook: r.priceBook,
    calculator: new TakeoffCalculator(),
    pricing: new PricingService(),
    permitPolicy,
  });
  const jobService = new JobService({
    jobs: r.jobs,
    crews: r.crews,
    priceBook: r.priceBook,
    permitPolicy,
    orderListBuilder: new OrderListBuilder(),
    audit: r.audit,
  });
  const quoteService = new QuoteService({
    quotes: r.quotes,
    estimates: r.estimates,
    estimateService,
    jobService,
    priceBook: r.priceBook,
    email,
    transaction,
  });
  return {
    repos: r,
    email,
    auth: new AuthService({ staff: r.staff }),
    estimateService,
    quoteService,
    jobService,
    readinessService: new ReadinessService({ jobs: r.jobs, audit: r.audit }),
    schedulingService: new SchedulingService({ jobs: r.jobs, crews: r.crews, priceBook: r.priceBook, email, audit: r.audit }),
  };
}

function parseCookies(header = '') {
  return Object.fromEntries(
    header
      .split(';')
      .map((c) => c.trim().split('='))
      .filter(([k]) => k)
      .map(([k, ...v]) => [k, decodeURIComponent(v.join('='))])
  );
}

function createApp({ dbFile, reset = false, clock = systemClock } = {}) {
  const db = openDatabase(dbFile, { reset });
  const services = buildServices(db);
  const { auth } = services;

  const app = express();
  // Behind a hosting proxy (e.g. Render), trust X-Forwarded-Proto so quote links use https.
  app.set('trust proxy', 1);
  app.set('view engine', 'ejs');
  app.set('views', path.join(__dirname, '..', 'views'));
  app.use(express.urlencoded({ extended: true }));
  app.use(express.static(path.join(__dirname, '..', 'public')));

  // Session + helpers available to every view.
  app.use((req, res, next) => {
    req.session = auth.getSession(parseCookies(req.headers.cookie).sid);
    res.locals.user = req.session ? req.session.user : null;
    res.locals.can = (perm) => auth.can(req.session, perm);
    res.locals.path = req.path;
    res.locals.money = (x) => '$' + Number(x).toLocaleString('en-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    res.locals.today = clock.today();
    res.locals.describe = format.describe;
    res.locals.statusLabel = (s) => format.STATUS_LABELS[s] || s;
    res.locals.flash = req.query.ok || null;
    next();
  });

  // NFR-05: every protected route names the permission it needs.
  const requires = (permission) => (req, res, next) => {
    if (!req.session) return res.redirect('/?next=' + encodeURIComponent(req.originalUrl));
    try {
      auth.authorize(req.session, permission);
      next();
    } catch (e) {
      res.status(403).render('error', { title: 'Not allowed', message: e.message });
    }
  };

  const ctx = { services, requires, clock, resetDemo: () => resetDemoData(db), baseUrl: (req) => `${req.protocol}://${req.get('host')}` };
  require('./boundary/SignInScreen')(app, ctx);
  require('./boundary/EstimateScreen')(app, ctx);
  require('./boundary/QuotePage')(app, ctx);
  require('./boundary/JobReadinessScreen')(app, ctx);
  require('./boundary/ScheduleScreen')(app, ctx);
  require('./boundary/JobPackageScreen')(app, ctx);

  app.use((req, res) => res.status(404).render('error', { title: 'Not found', message: 'That page does not exist.' }));
  app.use((err, req, res, _next) => {
    const known = err instanceof DomainError;
    if (!known) console.error(err);
    res.status(known ? 400 : 500).render('error', { title: known ? 'Cannot do that' : 'Something went wrong', message: err.message });
  });

  return { app, db, services };
}

module.exports = { createApp, buildServices };
