// FOUC防止: 描画前に data-theme を決定(auto は OS 設定に追従)
(function () {
  var pref = 'auto';
  try {
    var s = JSON.parse(localStorage.getItem('sticky-notes:v1') || '{}');
    if (s && s.settings && /^(auto|light|dark)$/.test(s.settings.theme)) pref = s.settings.theme;
  } catch (e) {}
  var mq = window.matchMedia('(prefers-color-scheme: dark)');
  function apply(p) {
    var dark = p === 'dark' || (p === 'auto' && mq.matches);
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    var m = document.querySelector('meta[name="theme-color"]');
    if (m) m.setAttribute('content', dark ? '#1c1b1f' : '#f6f3ee');
  }
  apply(pref);
  window.__applyTheme = function (p) { pref = p; apply(p); };
  mq.addEventListener('change', function () { apply(pref); });
})();
