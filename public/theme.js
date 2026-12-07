// Light / dark theme toggle. The choice is saved in localStorage so it survives page loads.
// A small inline script in the page <head> applies the saved theme before first paint.
(function () {
  var root = document.documentElement;

  function current() {
    return root.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
  }

  function label(btn) {
    btn.textContent = current() === 'dark' ? 'Light mode' : 'Dark mode';
  }

  function apply(theme) {
    if (theme === 'dark') root.setAttribute('data-theme', 'dark');
    else root.removeAttribute('data-theme');
    try { localStorage.setItem('theme', theme); } catch (e) { /* storage blocked: still switch for this page */ }
  }

  var btn = document.getElementById('theme-toggle');
  if (!btn) return;
  label(btn);
  btn.addEventListener('click', function () {
    apply(current() === 'dark' ? 'light' : 'dark');
    label(btn);
  });
})();
