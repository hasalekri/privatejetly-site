// "Start a project" — 3-step flight plan form. Sends to /api/project (saved to JetMajlis Ops inbox).
(() => {
  const root = document.getElementById('fp'); if (!root) return;
  const form = root.querySelector('form'), steps = [...root.querySelectorAll('.fp-step')];
  const back = root.querySelector('.fp-back'), next = root.querySelector('.fp-next'), send = root.querySelector('.fp-send');
  const err = root.querySelector('.fp-err'), count = root.querySelector('.fp-count b'), wps = [...root.querySelectorAll('.wp')], legs = [...root.querySelectorAll('.leg')];
  const opened = Date.now(); let at = 0;
  const ar = () => document.documentElement.classList.contains('ar');
  const msg = (en, a) => ar() ? a : en;

  function show(i) {
    at = i; steps.forEach((s, k) => s.classList.toggle('on', k === i));
    wps.forEach((w, k) => { w.classList.toggle('on', k <= i); w.classList.toggle('done', k < i); });
    legs.forEach((l, k) => l.classList.toggle('on', k < i));
    count.textContent = i + 1; back.style.visibility = i ? 'visible' : 'hidden';
    next.hidden = i === steps.length - 1; send.hidden = !next.hidden; err.textContent = '';
    root.classList.toggle('last', i === steps.length - 1);
  }
  function check(i) {
    err.textContent = '';
    root.querySelectorAll('.bad').forEach(e => e.classList.remove('bad'));
    if (i === 0 && !form.service.value) { err.textContent = msg('Pick one option to continue.', 'اختار خيار عشان تكمل.'); return false; }
    if (i === 2) {
      const bad = [];
      if (!form.name.value.trim()) bad.push(form.name);
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(form.email.value.trim())) bad.push(form.email);
      if (form.brief.value.trim().length < 10) bad.push(form.brief);
      if (bad.length) { bad.forEach(b => b.closest('.fp-f').classList.add('bad')); bad[0].focus();
        err.textContent = msg('Please add your name, a valid email and a short description.', 'اكتب اسمك وإيميل صحيح ووصف قصير.'); return false; }
    }
    return true;
  }
  next.addEventListener('click', () => { if (check(at)) { show(at + 1); root.scrollIntoView({ behavior: 'smooth', block: 'start' }); } });
  back.addEventListener('click', () => show(Math.max(0, at - 1)));
  form.querySelectorAll('input[name="service"]').forEach(r => r.addEventListener('change', () => setTimeout(() => { if (at === 0) show(1); }, 260)));

  function mailFallback(d) {
    const lines = [`Service: ${d.service}`, d.lang && `Language: ${d.lang}`, d.when && `Timeline: ${d.when}`, d.budget && `Budget: ${d.budget}`, '', `Name: ${d.name}`, d.company && `Company: ${d.company}`, d.phone && `Phone: ${d.phone}`, '', d.brief].filter(x => typeof x === 'string');
    location.href = `mailto:contact@jetmajlis.com?subject=${encodeURIComponent('Project request' + (d.company ? ' — ' + d.company : ''))}&body=${encodeURIComponent(lines.join('\n'))}`;
  }
  form.addEventListener('submit', async e => {
    e.preventDefault(); if (!check(2)) return;
    const d = Object.fromEntries(new FormData(form)); d.t = Date.now() - opened; d.ui = ar() ? 'ar' : 'en';
    send.disabled = true; send.classList.add('busy');
    try {
      const r = await fetch('/api/project', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(d) });
      const j = await r.json().catch(() => ({}));
      if (r.ok && j.ok) {
        root.querySelector('.ref').textContent = j.ref; form.hidden = true; root.querySelector('.fp-route').classList.add('arrived');
        wps.forEach(w => w.classList.add('on', 'done')); legs.forEach(l => l.classList.add('on'));
        root.querySelector('.fp-done').hidden = false; root.classList.add('sent');
      } else if (j.fallback) mailFallback(d);
      else err.textContent = j.error || msg('Something went wrong. Please try again.', 'صار خطأ، حاول مرة ثانية.');
    } catch { mailFallback(d); }
    finally { send.disabled = false; send.classList.remove('busy'); }
  });
  show(0);
})();
