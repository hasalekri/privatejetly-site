// /explainers/ — every posted JetMajlis video becomes a readable article (English + Gulf Arabic) with its sources.
// Built live from the Ops database (OPS_DB): content rows that are posted and have a script.
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const slug = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 70) || 'explainer';
const T = (en, ar) => `<span class="t-en">${en}</span><span class="t-ar">${ar}</span>`;

function parts(script) {
  const s = String(script || ''); const m = s.match(/^EN:\n([\s\S]*?)\n\nAR:\n([\s\S]*)$/);
  return m ? { en: m[1].trim(), ar: m[2].trim() } : { en: s.trim(), ar: '' };
}
function paras(text, skip = '') {   // spoken script → readable paragraphs of ~3 sentences
  let t = String(text || '').replace(/\s*\n+\s*/g, ' ').trim();
  if (skip && t.startsWith(skip.trim())) t = t.slice(skip.trim().length).trim();
  const sent = t.match(/[^.!?؟]+[.!?؟]+["'”’)]*\s*|[^.!?؟]+$/g) || []; const out = [];
  for (let i = 0; i < sent.length; i += 3) out.push(sent.slice(i, i + 3).join('').trim());
  return out.filter(Boolean);
}
function sources(studio) {
  let st = {}; try { st = JSON.parse(studio || '{}'); } catch {}
  let src = st.sources; if (typeof src === 'string') { try { src = JSON.parse(src); } catch {
    src = [...src.matchAll(/'title':\s*'((?:[^'\\]|\\.)*)',\s*'url':\s*'([^']+)'/g)].map(m => ({ title: m[1], url: m[2] })); } }
  return (Array.isArray(src) ? src : []).filter(x => x && /^https?:\/\//.test(x.url)).slice(0, 20);
}
async function rows(db) {
  return (await db.prepare(`SELECT c.id, c.title, c.hook, c.script, c.studio, c.publish_date,
      (SELECT post_url FROM metrics m WHERE m.content_id = c.id AND post_url IS NOT NULL ORDER BY CASE platform WHEN 'instagram' THEN 0 WHEN 'youtube' THEN 1 ELSE 2 END, views DESC LIMIT 1) AS post_url
    FROM content c WHERE c.stage = 'posted' AND c.script IS NOT NULL AND length(c.script) > 200 ORDER BY COALESCE(c.publish_date, c.updated_at) DESC LIMIT 200`).all()).results;
}
const item = r => { const p = parts(r.script); return { id: r.id, url: `/explainers/${r.id}-${slug(r.title)}`, title: r.title, dek: r.hook || paras(p.en)[0] || '', date: r.publish_date || '' }; };

function shell(title, desc, canonical, body, noindex = false) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title><meta name="description" content="${esc(desc)}"><link rel="canonical" href="https://jetmajlis.com${canonical}">
${noindex ? '<meta name="robots" content="noindex">' : ''}<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}"><meta property="og:image" content="https://jetmajlis.com/assets/home/hero-poster.jpg">
<meta name="theme-color" content="#18191B"><link rel="icon" href="/favicon.svg"><link rel="preload" href="/assets/v3/fonts/cormorant-500.woff2" as="font" type="font/woff2" crossorigin>

<link rel="stylesheet" href="/assets/v3/site.css?v=4"></head><body>
<header class="top"><nav class="wrap" aria-label="Main navigation"><a class="brand" href="/"><img src="/favicon.svg" alt="" width="26" height="26"><span>Jet<i>Majlis</i></span></a>
<div class="links"><a class="hide-s" href="/explainers/">${T('Explainers', 'الشروحات')}</a><a class="hide-s" href="/#studio">${T('Studio', 'الستوديو')}</a><button class="lang" type="button" id="langbtn">العربية</button><a class="btn gold sm" href="/#contact">${T('Start a project', 'ابدأ مشروعك')}</a></div></nav></header>
<main class="page"><div class="wrap">${body}</div></main>
<footer><div class="wrap"><p>© 2026 JetMajlis, Bahrain. ${T('Independent. Not affiliated with, or endorsed by, any airline, manufacturer or authority. Editorial content, not operational flight guidance.', 'مستقل، وما له ارتباط أو اعتماد من أي شركة طيران أو مصنّع أو جهة رسمية. محتوى تثقيفي وليس إرشادات طيران تشغيلية.')}</p></div></footer>
<script>(function(){var d=document.documentElement,b=document.getElementById('langbtn');function set(l){d.classList.toggle('ar',l==='ar');d.lang=l;b.textContent=l==='ar'?'English':'العربية';try{localStorage.setItem('jm-lang',l)}catch(e){}}var s=null;try{s=localStorage.getItem('jm-lang')}catch(e){}set(new URLSearchParams(location.search).get('lang')||s||'en');b.addEventListener('click',function(){set(d.classList.contains('ar')?'en':'ar')})})();</script>
</body></html>`;
}
const html = (b, s = 200) => new Response(b, { status: s, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=600' } });

export async function onRequestGet({ params, env }) {
  const db = env.OPS_DB; const p = (params.path || []).join('/');
  if (!db) return html(shell('JetMajlis explainers', '', '/explainers/', '<p>Explainers are not available right now.</p>', true), 503);
  const all = await rows(db).catch(() => []);
  if (p === 'index.json') return new Response(JSON.stringify({ items: all.map(item) }), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=600' } });

  if (!p) {
    const list = all.map(item);
    const body = `<div class="sec-h"><h1>${T('Explainers', 'الشروحات')}</h1><p>${T('The story behind every JetMajlis video, written out with its sources.', 'القصة ورا كل فيديو من جت مجلس، مكتوبة مع مصادرها.')}</p></div>
      ${list.length ? `<div class="reads">${list.map(a => `<a class="read" href="${esc(a.url)}"><small>${esc(a.date)}</small><h3 dir="auto">${esc(a.title)}</h3><p dir="auto">${esc(a.dek)}</p></a>`).join('')}</div>`
        : `<p>${T('The first explainers are on their way. Meanwhile, watch them on <a href="https://www.instagram.com/jetmajlis/">Instagram</a>.', 'أول الشروحات جاية قريب. لين ذاك، شوفها على <a href="https://www.instagram.com/jetmajlis/">إنستغرام</a>.')}</p>`}`;
    return html(shell('Gulf aviation explainers — JetMajlis', 'Clear, sourced explainers about Gulf aviation: airports, airlines, airspace and private jets, in English and Gulf Arabic.', '/explainers/', body));
  }

  const id = Number(p.split('-')[0]); const r = all.find(x => x.id === id);
  if (!r) return html(shell('Not found — JetMajlis', '', '/explainers/', `<p>${T('That explainer is not here.', 'هالشرح مو موجود.')} <a href="/explainers/">${T('See all explainers', 'كل الشروحات')}</a></p>`, true), 404);
  const a = item(r), sp = parts(r.script), src = sources(r.studio);
  if (p !== a.url.slice('/explainers/'.length)) return Response.redirect(`https://jetmajlis.com${a.url}`, 301);
  const en = paras(sp.en, r.hook).map(x => `<p>${esc(x)}</p>`).join(''), arb = paras(sp.ar).map(x => `<p>${esc(x)}</p>`).join('');
  const ld = { '@context': 'https://schema.org', '@type': 'Article', headline: r.title, datePublished: r.publish_date || undefined, author: { '@type': 'Organization', name: 'JetMajlis' }, publisher: { '@type': 'Organization', name: 'JetMajlis' }, mainEntityOfPage: `https://jetmajlis.com${a.url}` };
  const body = `<article class="article"><a class="crumb" href="/explainers/">${T('All explainers', 'كل الشروحات')}</a>
    <h1 dir="auto">${esc(r.title)}</h1>${r.hook ? `<p class="dek" dir="auto">${esc(r.hook)}</p>` : ''}
    ${r.post_url ? `<p><a class="btn ghost sm" href="${esc(r.post_url)}" target="_blank" rel="noopener">${T('Watch the video', 'شوف الفيديو')}</a></p><br>` : ''}
    <div class="body"><div class="t-en">${en}</div>${arb ? `<div class="t-ar" dir="rtl">${arb}</div>` : `<div class="t-ar">${en}</div>`}</div>
    ${src.length ? `<div class="src"><b>${T('Sources', 'المصادر')}</b><ul>${src.map(s => `<li><a href="${esc(s.url)}" target="_blank" rel="noopener nofollow">${esc(s.title || s.url)}</a></li>`).join('')}</ul></div>` : ''}
    <p style="margin-top:40px"><a class="btn gold" href="/#contact">${T('Want a video like this for your company?', 'تبي فيديو مثل هذا لشركتك؟')}</a></p></article>
    <script type="application/ld+json">${JSON.stringify(ld).replace(/</g, '\\u003c')}</script>`;
  return html(shell(`${r.title} — JetMajlis`, a.dek.slice(0, 160), a.url, body));
}
