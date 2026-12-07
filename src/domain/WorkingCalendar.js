// <<control>> helper from Design Class Model 2.
// Keeps the two day-counting rules apart (BR-10):
//   - working days  -> used for crew schedules (Mon-Sat by default, configurable)
//   - business days -> used for locate lead times (always Mon-Fri, BR-01)
// All dates are plain 'YYYY-MM-DD' strings so they compare and store easily.

function toDate(s) {
  return new Date(s + 'T12:00:00Z');
}

function fmt(d) {
  return d.toISOString().slice(0, 10);
}

function isValidDate(s) {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(toDate(s));
}

class WorkingCalendar {
  constructor(workingDays = [1, 2, 3, 4, 5, 6]) {
    this.workingDays = workingDays; // 0 = Sunday ... 6 = Saturday
  }

  static today() {
    return new Date().toLocaleDateString('en-CA'); // local date as YYYY-MM-DD
  }

  static addDays(dateStr, n) {
    const d = toDate(dateStr);
    d.setUTCDate(d.getUTCDate() + n);
    return fmt(d);
  }

  static isBusinessDay(dateStr) {
    const day = toDate(dateStr).getUTCDay();
    return day >= 1 && day <= 5;
  }

  // BR-01: locate lead time counts business days.
  static addBusinessDays(dateStr, n) {
    let d = dateStr;
    let added = 0;
    while (added < n) {
      d = WorkingCalendar.addDays(d, 1);
      if (WorkingCalendar.isBusinessDay(d)) added++;
    }
    return d;
  }

  // BR-10: crews work on configured working days.
  isWorkingDay(dateStr) {
    return this.workingDays.includes(toDate(dateStr).getUTCDay());
  }
}

module.exports = { WorkingCalendar, isValidDate };
