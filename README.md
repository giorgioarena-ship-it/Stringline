# Stringline

Giorgio Arena

Stringline turns on-site measurements into a priced quote and a supplier order list. It then
creates a job that cannot be scheduled until it is cleared to dig. This prototype implements
the core scenario from the activity diagram, start to finish:

> **Site visit → estimate and material takeoff → quote emailed → customer accepts → job, readiness
> checklist and supplier order lists created → deposit, locate and permit recorded → install date
> confirmed (refused until ready) → customer and lead hand notified → lead hand records close-out.**

It is a responsive web application (C-01) built with Node.js, Express, EJS templates and SQLite.

**Live demo:** https://stringline-ecwl.onrender.com (free hosting: the first visit after a quiet
spell can take about a minute to load).

---

## 1. Setup and run

**Requirements:** Node.js 20 or 22 LTS (18 also works) and npm. No database server is needed;
SQLite is a single file that is created automatically.

```bash
git clone https://github.com/giorgioarena-ship-it/Stringline.git
cd Stringline
npm install          # installs express, ejs, better-sqlite3
npm start            # http://localhost:3000
```

| Command | What it does |
| --- | --- |
| `npm start` | Starts the app on port 3000 (set `PORT` to change). Creates and seeds `data/stringline.db` on first run. |
| `npm run reset` | Deletes the database and starts again from the seeded demo data. Use this before a demo. |
| `npm test` | Runs the 29 automated tests (Node's built-in test runner; no extra installs). |
| `npm run test:browser` | Runs the browser test of the demo walkthrough in Chromium (see section 5). |

To try it on a phone, open `http://<your-computer's-IP>:3000` on the same Wi-Fi.

### Public deployment (Render)

The repo includes `render.yaml`, so Render can deploy it straight from GitHub:

1. Sign in at https://render.com with your GitHub account.
2. Click **New → Blueprint**, pick this repository and click **Apply**. Render runs
   `npm install`, then `npm start`, and gives you a public `https://….onrender.com` link.
3. Every push to the main branch redeploys the site automatically.

Notes on the free plan:
- The site sleeps after about 15 minutes with no visitors. The first visit after that takes
  about a minute to wake it. **Open the link a minute before you present.**
- Data you enter stays until you click **Reset demo data** or Render redeploys the service.
  Click **Reset demo data** before you present so the demo starts clean.
- Anyone with the link can use the role picker, because sign-in is simulated. Don't enter
  real customer data.

**If `npm install` fails on better-sqlite3:** this happens on an unusual Node version with no
prebuilt binary. Switch to Node 20 or 22 LTS and run `npm install` again.

---

## 2. Demo walkthrough (about 5 minutes)

Sign-in is a role picker. Use **Switch** in the top bar to change role. The **Outbox** link
shows every email the system has "sent". To start a demo clean, click **Reset demo data** (on the
sign-in card or in the footer). It clears every estimate, quote, job and email, keeps the staff,
crews and price book, and signs everyone out.

1. **Estimator: Sam Rossi** → *New estimate*. Enter a customer and site. Add a **Fence**
   (6 ft privacy, run 1 = 40 ft with a 4 ft gate, run 2 = 24 ft 6 in, 2 end posts, 1 corner post).
   Add a **Deck** (16 × 12 ft, 30 in above grade, attached, 1 stair set).
   Then click *Save and calculate takeoff*. The screen shows the material takeoff, the price
   breakdown and a *permit check will be flagged* notice.
2. Click *Send quote to customer*. Open **Outbox** and follow the link in the customer's email,
   or click *Open as customer ↗*.
3. **Customer** (no login): read the quote, type a name, and click *Accept quote*.
   The confirmation shows the deposit due.
4. **Office manager: Olivia Chen** → *Jobs* → the new job. Try *Confirm install date* now:
   the system **refuses** and lists what is missing (FR-27).
5. Record the deposit and the locate request, for example request no. `ODA-2026-118842`
   dated a few days ago. Then record the locate clearance and the permit number.
   The job turns **Ready to schedule**. Every change appears in *History*.
6. Pick **Crew A** and a working day, then click *Confirm install date*. The Outbox now has
   emails to the customer and the lead hand. Open *Open order lists* to see one printable list
   per supplier.
7. **Lead hand: Luca Moretti** → *My jobs* → the job package. Enter a few short or left-over
   quantities, then click *Record close-out*. The job is **Completed**.

Things worth showing:
- Scheduling a second job for Crew A on the same day is refused (FR-35).
- A Sunday is refused (BR-10).
- A date after the locate's valid-until date is refused (FR-28).
- As the estimator, opening `/jobs/1` returns *Not allowed* (NFR-05).

---

## 3. Folder structure

The code follows a layered design (boundary → control → entity → persistence). Each file is named after its design class.

```
Stringline/
├── package.json
├── README.md
├── src/
│   ├── server.js                  starts the app
│   ├── app.js                     composition root: wires repositories → services → screens
│   ├── domain/                    «entity» classes – business data + the rules that belong to it
│   │   ├── QuoteVersion.js        isCurrent(), isExpired(), accept(), decline()
│   │   ├── Job.js                 Job (scheduleInstall(), closeOut()) and Crew (isBooked())
│   │   ├── ReadinessChecklist.js  checklist + AcceptanceItem, DepositItem, LocateItem, PermitItem
│   │   ├── WorkingCalendar.js     working days (crews) vs business days (locates)
│   │   └── errors.js              NotReadyException, CrewBookedException, ...
│   ├── services/                  «control» classes – one per group of use cases
│   │   ├── EstimateService.js     UC-01
│   │   ├── TakeoffCalculator.js   UC-02 + FenceMeasureExtractor, DeckMeasureExtractor (DDR-1)
│   │   ├── PricingService.js      FR-08 / BR-11
│   │   ├── QuoteService.js        UC-03, UC-04, UC-05 (follows the accept-quote sequence diagram)
│   │   ├── JobService.js          job creation, UC-14, UC-15
│   │   ├── PermitCheckPolicy.js   FR-22 / BR-03
│   │   ├── OrderListBuilder.js    FR-29
│   │   ├── ReadinessService.js    UC-07
│   │   ├── SchedulingService.js   UC-09
│   │   └── AuthService.js         role permissions (simulated sign-in)
│   ├── boundary/                  «boundary» classes – Express routes, one per screen
│   │   ├── SignInScreen.js, EstimateScreen.js, QuotePage.js,
│   │   ├── JobReadinessScreen.js, ScheduleScreen.js, JobPackageScreen.js
│   │   └── format.js              display helpers
│   ├── persistence/               repository adapters (QuoteRepository, JobRepository, ...)
│   │   ├── schema.sql             database schema
│   │   ├── seed.js                mock data: staff, crews, suppliers, materials, styles, rules
│   │   ├── database.js            opens / creates / seeds SQLite
│   │   └── repositories.js
│   └── adapters/
│       └── FakeEmailGateway.js    «test» EmailGateway – writes to the outbox table
├── views/                         EJS page templates
├── public/                        style.css, theme.js (light/dark mode), estimate-form.js (layout editor in the browser)
├── test/                          automated tests (estimating, readiness, end-to-end scenario)
├── test-support/fixtures.js       shared test data
├── e2e/browser-demo.js            browser test of the demo walkthrough (Playwright + Chromium)
└── data/stringline.db             created on first run (safe to delete)
```

**Dependency rule:** boundary → control → entity. Control classes reach the database only
through repository methods, and send email only through the `EmailGateway` interface. The
entities have no imports of Express or SQLite. That is why the readiness gate and the takeoff
rules can be unit tested with plain numbers.

---

## 4. What is implemented vs. simulated

### Implemented (real logic, real database)

| Area | Requirements |
| --- | --- |
| Estimate with customer, site, fence runs (ft + in), end and corner posts, gates per run, decks (L, W, height, attached, stairs); style per element | FR-01 – FR-05 |
| Material takeoff from construction rules stored as data; waste factor; round up to whole units | FR-06, FR-07, BR-07, BR-09, NFR-15 |
| Pricing: material + labour + markup, 13 % HST, 25 % deposit | FR-08, BR-05, BR-06, BR-11 |
| Recalculate on every change and again right before sending | FR-09 |
| Quote with scope, subtotal, HST, total, deposit, expiry; unique 128-bit link; no customer account | FR-11, FR-12 (simulated email), FR-13, NFR-06 |
| Accept by typed name (once, before expiry); decline; expiry; revised quote supersedes the old version | FR-14, FR-16, FR-18, FR-19, BR-04, FR-47 – FR-50 |
| Job created from the accepted version, with checklist and one order list per supplier | FR-20, FR-21, FR-29 |
| Permit check flagged (attached / over 600 mm / optional area), never decided | FR-22, BR-03 |
| Record locate request, clearance and valid-until; deposit received; permit number or "not required" with a note | FR-23 – FR-25 |
| Earliest dig date = 5 business days after request | FR-26, BR-01 |
| **Install date refused while any item is incomplete for that date** | **FR-27 (DDR-2)** |
| Locate validity: a date past valid-until is refused; a scheduled job goes back to awaiting clearances if its clearance no longer covers the date | FR-28, BR-02 |
| Assign crew and date; one job per crew per day; working days Mon – Sat | FR-34, FR-35, BR-10 |
| Customer and lead hand notified of the install date | FR-39 (simulated email) |
| Lead hand job package; close-out short / left-over per material | FR-40, FR-31 |
| Role permissions checked on the server for every protected page | NFR-05 |
| Audit history of readiness changes (user, date, time) | NFR-13 |
| Accepted versions read-only (takeoff and price snapshot) | NFR-12 |
| Phone layout at 360 px with no horizontal scrolling | NFR-03 |

### Simulated or stubbed

| What | How it is simulated | Why |
| --- | --- | --- |
| **Email** (quote link, acceptance, new-job alert, install-date notices) | `FakeEmailGateway` stores messages in the `outbox` table and shows them at **/outbox**. Links work. | No mail server is needed for the demo. A real SMTP adapter would implement the same `send()` method. |
| **Staff sign-in** (FR-44 – FR-46) | A role picker replaces email and password. Sessions (8 h) and per-role permissions are real. | Real login is planned; the permission check is the part that matters for NFR-05. |
| **Price book** (FR-41, FR-42) | Seeded demo data, shown read-only at /pricebook. Prices are realistic placeholders. | Maintaining the price book is not part of the core scenario. NFR-15 is shown by a test that adds a style as data only. |
| **Deposit payment** | Recorded manually by the office manager (FR-24). | Online payment (FR-17) is a *Should*; manual recording is the *Must* so the core scenario does not depend on a payment processor. |
| **Locate and permit** | Staff type in results from Ontario Dig Authority and the municipality. | No integration exists (constraint C-02). |
| **Reset demo data** | `POST /demo/reset` drops and re-seeds the database in one transaction and signs everyone out. | A demo-only tool so each presentation starts clean. A live system would remove it or limit it to an administrator. |
| **Clock in tests** | Tests use a fixed date (Mon 2026-12-07) so date rules are repeatable. The app uses the real date. | |

### Not built (later versions)

Online deposit (FR-17), customer change requests (FR-15), manual quantity override (FR-10),
emailing order lists (FR-30), weather flags and crew shift (FR-36 – FR-38), waste-factor
suggestions and reports (FR-32, FR-33, FR-43), and staff account management (FR-45). These
are *Should* or *Could* items in the requirements, or they are outside the core scenario.

---

## 5. Tests

`npm test` runs 29 tests in three files. The IDs match the Prototype Evaluation document.

- `test/estimating.test.js`: T-01 to T-10 cover takeoff geometry, waste and rounding, pricing,
  permit flag, order lists, validation, NFR-15 and NFR-01 timing.
- `test/readiness.test.js`: T-11 to T-23 cover quote acceptance rules, checklist creation, the
  readiness gate, locate lead time and validity, crew double-booking, working days, close-out
  and role permissions.
- `test/scenario.test.js`: S-01 to S-14 run the whole core scenario over HTTP against a real
  SQLite database, plus the decline and revision paths and the demo reset.

### Browser test

`e2e/browser-demo.js` uses [Playwright](https://playwright.dev) to drive a real Chromium browser
through the demo walkthrough in section 2: estimator, customer (on a phone-sized screen), office
manager and lead hand. Its 34 numbered checks read what each page shows, try every refusal (the
readiness gate, a Sunday, an expired locate, a double-booked crew, other roles' pages) and check
that there are no JavaScript errors. It starts its own copy of the app with an in-memory database
and a fixed date, so it leaves your data alone and gives the same result on any day.

```bash
npx playwright install chromium   # first time only: downloads the browser
npm run test:browser
```

It takes about 30 seconds and is kept out of `npm test` so the main suite stays fast.
