// Display helpers shared by the views.

function feetInches(ft, inches) {
  return inches ? `${ft} ft ${inches} in` : `${ft} ft`;
}

function plural(n, word) {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

// One-line scope-of-work description of a layout element (FR-11 scope of work).
function describe(el) {
  if (el.kind === 'Fence') {
    const totalIn = el.runs.reduce((s, r) => s + r.lengthFt * 12 + Number(r.lengthIn || 0), 0);
    const gates = el.runs.flatMap((r) => r.gates || []);
    const parts = [
      `${plural(el.runs.length, 'run')}, ${feetInches(Math.floor(totalIn / 12), Math.round(totalIn % 12))} total`,
      gates.length ? `${plural(gates.length, 'gate')} (${gates.map((g) => g + ' ft').join(', ')})` : 'no gates',
      `${plural(el.endPosts, 'end post')}, ${plural(el.cornerPosts, 'corner post')}`,
    ];
    return { title: el.styleName || 'Fence', detail: parts.join(' · ') };
  }
  const parts = [
    `${el.lengthFt} × ${el.widthFt} ft (${el.lengthFt * el.widthFt} sq ft)`,
    `${el.heightIn}" above grade`,
    el.attached ? 'attached to house' : 'freestanding',
    plural(el.stairSets, 'stair set'),
  ];
  return { title: el.styleName || 'Deck', detail: parts.join(' · ') };
}

const STATUS_LABELS = {
  AwaitingClearances: 'Awaiting clearances',
  Ready: 'Ready to schedule',
  Scheduled: 'Scheduled',
  Completed: 'Completed',
};

module.exports = { describe, feetInches, plural, STATUS_LABELS };
