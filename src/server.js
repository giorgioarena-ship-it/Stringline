// Starts the Stringline prototype.  npm start  -> http://localhost:3000
// Use  npm run reset  to start again from a fresh database.

// Dates and times are Ontario dates (C-03). Hosting servers run on UTC, which would make
// "today" roll over at 7 pm Toronto time, so set the zone before anything reads the clock.
process.env.TZ = process.env.TZ || 'America/Toronto';

const { createApp } = require('./app');

const port = process.env.PORT || 3000;
const reset = process.argv.includes('--reset');
const { app } = createApp({ reset });

app.listen(port, () => {
  console.log(`Stringline prototype running at http://localhost:${port}`);
  if (reset) console.log('Database reset to the seeded demo data.');
});
