// Estimate layout editor (boundary-side helper for EstimateScreen).
// Builds fence/deck cards in the browser and sends them as JSON in a hidden field.
// All rules and calculations stay on the server.

(function () {
  const container = document.getElementById('elements');
  const styles = window.STYLES;
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  const styleSelect = (kind, selected) =>
    `<label>Style<select data-f="styleId" required>
      <option value="">Choose a ${kind.toLowerCase()} style…</option>
      ${styles
        .filter((s) => s.kind === kind)
        .map((s) => `<option value="${s.id}" ${Number(selected) === s.id ? 'selected' : ''}>${esc(s.name)}</option>`)
        .join('')}
    </select></label>`;

  const runRow = (r = {}) => {
    const gates = Array.isArray(r.gates) ? r.gates.join(', ') : r.gates || '';
    return `<div class="run">
      <label>Length ft<input data-r="lengthFt" type="number" min="0" step="1" inputmode="numeric" value="${esc(r.lengthFt ?? '')}" required></label>
      <label>in<input data-r="lengthIn" type="number" min="0" max="11" step="1" inputmode="numeric" value="${esc(r.lengthIn ?? 0)}"></label>
      <label class="grow">Gates (ft)<input data-r="gates" placeholder="e.g. 4, 10" value="${esc(gates)}"></label>
      <button type="button" class="icon" data-remove-run title="Remove run">×</button>
    </div>`;
  };

  const fenceCard = (el = {}) => `
    <div class="element" data-kind="Fence">
      <div class="element-head"><strong>Fence</strong><button type="button" class="link" data-remove>Remove</button></div>
      ${styleSelect('Fence', el.styleId)}
      <div class="two">
        <label>End posts<input data-f="endPosts" type="number" min="0" step="1" inputmode="numeric" value="${esc(el.endPosts ?? 2)}"></label>
        <label>Corner posts<input data-f="cornerPosts" type="number" min="0" step="1" inputmode="numeric" value="${esc(el.cornerPosts ?? 0)}"></label>
      </div>
      <div class="runs">${(el.runs && el.runs.length ? el.runs : [{}]).map(runRow).join('')}</div>
      <button type="button" class="btn ghost small" data-add-run>+ Run</button>
    </div>`;

  const deckCard = (el = {}) => `
    <div class="element" data-kind="Deck">
      <div class="element-head"><strong>Deck</strong><button type="button" class="link" data-remove>Remove</button></div>
      ${styleSelect('Deck', el.styleId)}
      <div class="two">
        <label>Length ft<input data-f="lengthFt" type="number" min="1" step="0.5" inputmode="decimal" value="${esc(el.lengthFt ?? '')}" required></label>
        <label>Width ft<input data-f="widthFt" type="number" min="1" step="0.5" inputmode="decimal" value="${esc(el.widthFt ?? '')}" required></label>
      </div>
      <div class="two">
        <label>Height above grade (in)<input data-f="heightIn" type="number" min="0" step="1" inputmode="numeric" value="${esc(el.heightIn ?? 0)}"></label>
        <label>Stair sets<input data-f="stairSets" type="number" min="0" step="1" inputmode="numeric" value="${esc(el.stairSets ?? 0)}"></label>
      </div>
      <label class="check"><input data-f="attached" type="checkbox" ${el.attached ? 'checked' : ''}> Attached to the house</label>
    </div>`;

  function add(kind, el) {
    container.insertAdjacentHTML('beforeend', kind === 'Fence' ? fenceCard(el) : deckCard(el));
  }

  document.querySelectorAll('[data-add]').forEach((b) => b.addEventListener('click', () => add(b.dataset.add)));

  container.addEventListener('click', (e) => {
    const card = e.target.closest('.element');
    if (e.target.matches('[data-remove]')) card.remove();
    if (e.target.matches('[data-add-run]')) card.querySelector('.runs').insertAdjacentHTML('beforeend', runRow());
    if (e.target.matches('[data-remove-run]')) {
      const runs = card.querySelectorAll('.run');
      if (runs.length > 1) e.target.closest('.run').remove();
    }
  });

  function collect() {
    return [...container.querySelectorAll('.element')].map((card) => {
      const el = { kind: card.dataset.kind };
      card.querySelectorAll('[data-f]').forEach((f) => {
        el[f.dataset.f] = f.type === 'checkbox' ? f.checked : f.value;
      });
      if (el.kind === 'Fence') {
        el.runs = [...card.querySelectorAll('.run')].map((row) => {
          const r = {};
          row.querySelectorAll('[data-r]').forEach((f) => (r[f.dataset.r] = f.value));
          return r;
        });
      }
      return el;
    });
  }

  document.getElementById('estimate-form').addEventListener('submit', () => {
    document.getElementById('elementsJson').value = JSON.stringify(collect());
  });

  const initial = window.INITIAL;
  if (initial && initial.elements && initial.elements.length) initial.elements.forEach((el) => add(el.kind, el));
  else add('Fence');
})();
