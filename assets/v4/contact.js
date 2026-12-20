// One open contact box. Sends to /api/project (saved to the JetMajlis inbox); falls back to email if that is unavailable.
(() => {
  const box = document.getElementById('talkbox'); if (!box) return;
  const form = box.querySelector('form'), err = box.querySelector('.err'), btn = form.querySelector('button[type=submit]'), opened = Date.now();
  form.addEventListener('submit', async e => {
    e.preventDefault(); err.textContent = '';
    form.querySelectorAll('.bad').forEach(l => l.classList.remove('bad'));
    const bad = [];
    if (!form.name.value.trim()) bad.push(form.name);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(form.email.value.trim())) bad.push(form.email);
    if (form.brief.value.trim().length < 10) bad.push(form.brief);
    if (bad.length) { bad.forEach(b => b.closest('label').classList.add('bad')); bad[0].focus(); err.textContent = 'Add your name, a valid email and a short message.'; return; }
    const d = Object.fromEntries(new FormData(form)); d.t = Date.now() - opened; d.ui = 'en';
    btn.disabled = true; btn.textContent = 'Sending…';
    try {
      const r = await fetch('/api/project', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(d) });
      const j = await r.json().catch(() => ({}));
      if (r.ok && j.ok) { box.querySelector('.ref').textContent = j.ref; form.hidden = true; box.querySelector('.sent').hidden = false; }
      else if (j.fallback) location.href = 'mailto:contact@jetmajlis.com?subject=' + encodeURIComponent('Message from ' + d.name) + '&body=' + encodeURIComponent(d.brief);
      else err.textContent = j.error || 'Something went wrong. Try again, or email contact@jetmajlis.com.';
    } catch { err.textContent = 'Connection problem. Try again in a moment.'; }
    finally { btn.disabled = false; btn.textContent = 'Send message'; }
  });
})();
