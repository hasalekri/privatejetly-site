// Live Gulf clocks in the top strip.
(function () {
  var els = document.querySelectorAll('[data-tz]');
  if (!els.length) return;
  function tick() {
    var now = new Date();
    els.forEach(function (el) {
      try { el.textContent = now.toLocaleTimeString('en-GB', { timeZone: el.getAttribute('data-tz'), hour: '2-digit', minute: '2-digit', hour12: false }); } catch (e) {}
    });
  }
  tick(); setInterval(tick, 15000);
})();
