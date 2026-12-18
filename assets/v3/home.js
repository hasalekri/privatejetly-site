// JetMajlis home: live numbers, the video strip (muted until tapped) and latest explainers.
(() => {
  const ar = () => document.documentElement.classList.contains('ar');
  const fmt = n => n >= 1e6 ? (n / 1e6).toFixed(n >= 1e7 ? 0 : 1).replace(/\.0$/, '') + 'M' : n >= 1e3 ? Math.round(n / 1e3) + 'K' : String(n);
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const PL = { instagram: 'Instagram', tiktok: 'TikTok', youtube: 'YouTube' };

  // Video strip: play only what is on screen; tap a tile for sound (one at a time).
  const tiles = [...document.querySelectorAll('.tile')];
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const io = new IntersectionObserver(es => es.forEach(e => {
    const v = e.target.querySelector('video');
    if (e.isIntersecting && !reduce) { v.preload = 'auto'; v.play().catch(() => {}); } else if (!e.isIntersecting) v.pause();
  }), { threshold: .35 });
  tiles.forEach(t => {
    io.observe(t);
    t.addEventListener('click', () => {
      const v = t.querySelector('video'), on = t.getAttribute('aria-pressed') !== 'true';
      tiles.forEach(o => { o.setAttribute('aria-pressed', 'false'); o.querySelector('video').muted = true; });
      if (on) { t.setAttribute('aria-pressed', 'true'); v.muted = false; v.currentTime = 0; v.play().catch(() => {}); }
    });
  });

  // Live numbers from our own accounts (updated hourly in the background).
  fetch('/api/stats').then(r => r.ok ? r.json() : null).then(s => {
    if (!s || !s.ok) return;
    const live = document.getElementById('live');
    if (s.followers_total && s.views_total) {
      const f = s.followers_total.toLocaleString('en-US'), v = fmt(s.views_total);
      live.innerHTML = `<span class="t-en"><b>${f}</b> people follow JetMajlis, and our explainers have been watched <b>${v}</b> times.</span><span class="t-ar"><b>${f}</b> يتابعون جت مجلس، وشروحاتنا انشافت <b>${v}</b> مرة.</span>`;
    }
    // Tile and card counts: the best-performing post whose title matches the tile.
    document.querySelectorAll('[data-match]').forEach(el => {
      let re; try { re = new RegExp(el.dataset.match, 'i'); } catch (e) { return; }
      const best = Math.max(0, ...(s.all || []).filter(p => re.test(p.post_title || '')).map(p => p.views));
      if (best >= 1000) el.textContent = fmt(best) + (el.dataset.suffix || '');
    });
    const top = (s.top || []).filter(t => t.post_url).slice(0, 6);
    if (top.length) document.getElementById('charts').innerHTML = top.map(t =>
      `<li><span class="v">${fmt(t.views)}</span><a href="${esc(t.post_url)}" target="_blank" rel="noopener" dir="auto">${esc(String(t.post_title || '').replace(/\s*\((EN|AR)[^)]*\)\s*$/, ''))}</a><span class="p">${PL[t.platform] || ''}</span></li>`).join('');
  }).catch(() => {});

  // Latest explainer articles.
  fetch('/explainers/index.json').then(r => r.ok ? r.json() : null).then(d => {
    const list = (d && d.items || []).slice(0, 3); if (!list.length) return;
    document.getElementById('readlist').innerHTML = list.map(a =>
      `<a class="read" href="${esc(a.url)}"><small>${esc(a.date)}</small><h3 dir="auto">${esc(a.title)}</h3><p dir="auto">${esc(a.dek)}</p></a>`).join('');
    document.getElementById('reads').hidden = false;
  }).catch(() => {});
})();
