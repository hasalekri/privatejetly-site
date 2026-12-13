// Unlisted sample-video page for JetMajlis Studio outreach: jetmajlis.com/s/<token>  (and /s/<token>/video.mp4)
// The token is random (18 hex chars) and only appears in Hasan's outreach emails. Pages are noindex.
const CHUNK = 1_000_000;
const esc = s => String(s || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

async function fileFor(db, token) {
  if (!/^[a-f0-9]{18}$/.test(token || '')) return null;
  const o = await db.prepare(`SELECT o.company, o.sample_content_id, c.title FROM studio_outreach o LEFT JOIN content c ON c.id = o.sample_content_id WHERE o.token = ?`).bind(token).first();
  if (!o || !o.sample_content_id) return o ? { o } : null;
  const f = await db.prepare(`SELECT id, mime, size, chunks, r2_key FROM studio_files WHERE content_id = ? AND kind = 'video' AND chunks > 0 ORDER BY CASE lang WHEN 'en' THEN 0 ELSE 1 END LIMIT 1`).bind(o.sample_content_id).first();
  return { o, f };
}

async function r2stream(r2, f, req) {
  const m = /^bytes=(\d*)-(\d*)$/.exec((req.headers.get('Range') || '').trim());
  let range;
  if (m) range = m[1] === '' ? { suffix: Number(m[2]) } : { offset: Number(m[1]), ...(m[2] !== '' ? { length: Number(m[2]) - Number(m[1]) + 1 } : {}) };
  const o = r2 && await r2.get(f.r2_key, range ? { range } : {});
  if (!o) return new Response('Not found', { status: 404 });
  const h = { 'Content-Type': f.mime, 'Accept-Ranges': 'bytes', 'Cache-Control': 'public, max-age=3600', 'X-Robots-Tag': 'noindex' };
  if (range && o.range) {
    const off = o.range.offset ?? (f.size - o.range.suffix), len = o.range.length ?? (f.size - off);
    h['Content-Range'] = `bytes ${off}-${off + len - 1}/${f.size}`; h['Content-Length'] = String(len);
    return new Response(o.body, { status: 206, headers: h });
  }
  h['Content-Length'] = String(f.size);
  return new Response(o.body, { headers: h });
}

async function stream(db, f, req) {
  let start = 0, end = f.size - 1, status = 200;
  const m = /^bytes=(\d*)-(\d*)$/.exec((req.headers.get('Range') || '').trim());
  if (m) {
    if (m[1] === '' && m[2] !== '') start = Math.max(0, f.size - Number(m[2]));
    else { start = Number(m[1]); if (m[2] !== '') end = Math.min(Number(m[2]), f.size - 1); }
    if (start > end || start >= f.size) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${f.size}` } });
    status = 206;
  }
  if (status === 206 && end - start + 1 > 8 * CHUNK) end = start + 8 * CHUNK - 1;   // D1: ~50 queries per request
  const first = Math.floor(start / CHUNK), last = Math.floor(end / CHUNK);
  const body = new ReadableStream({ async start(ctrl) {
    for (let i = first; i <= last; i++) {
      const row = await db.prepare(`SELECT data FROM studio_chunks WHERE file_id = ? AND idx = ?`).bind(f.id, i).first();
      if (!row) { ctrl.error(new Error('missing chunk')); return; }
      let buf = row.data instanceof ArrayBuffer ? new Uint8Array(row.data) : new Uint8Array(row.data);
      const off = i * CHUNK; buf = buf.subarray(Math.max(0, start - off), Math.min(buf.length, end - off + 1));
      ctrl.enqueue(buf);
    }
    ctrl.close(); } });
  const h = { 'Content-Type': f.mime, 'Accept-Ranges': 'bytes', 'Content-Length': String(end - start + 1), 'Cache-Control': 'public, max-age=3600', 'X-Robots-Tag': 'noindex' };
  if (status === 206) h['Content-Range'] = `bytes ${start}-${end}/${f.size}`;
  return new Response(body, { status, headers: h });
}

export async function onRequest({ request, env, params }) {
  const db = env.OPS_DB;
  const parts = Array.isArray(params.token) ? params.token : [params.token];
  const token = parts[0];
  const r = db ? await fileFor(db, token).catch(() => null) : null;
  if (parts[1] === 'video.mp4') {
    if (!r?.f) return new Response('Not found', { status: 404 });
    return r.f.r2_key ? r2stream(env.STUDIO_R2, r.f, request) : stream(db, r.f, request);
  }
  if (!r) return new Response('Not found', { status: 404, headers: { 'X-Robots-Tag': 'noindex' } });
  const company = esc(r.o.company);
  const video = r.f ? `<video src="/s/${token}/video.mp4" controls playsinline preload="metadata"></video>`
    : `<div class="none">This sample is being finalised. Please check back shortly.</div>`;
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>A sample for ${company} | JetMajlis Studio</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&family=Space+Grotesk:wght@500;600&family=JetBrains+Mono:wght@500&display=swap" rel="stylesheet">
<style>
:root{--navy:#070d1e;--gold:#d9b96a;--ink:#e9ecf4;--mute:#8b96ab}
*{box-sizing:border-box}body{margin:0;min-height:100vh;background:radial-gradient(120% 80% at 50% 0%,#12213d 0%,var(--navy) 60%);color:var(--ink);font:16px/1.55 Inter,system-ui,sans-serif;display:flex;justify-content:center}
main{width:min(1040px,100%);padding:40px 22px 60px;display:grid;grid-template-columns:minmax(0,1fr) 380px;gap:44px;align-items:center}
.brand{font:600 22px 'Space Grotesk',sans-serif;letter-spacing:-.02em}.brand b{color:var(--gold);font-weight:600}
.eyebrow{font:500 12px 'JetBrains Mono',monospace;letter-spacing:.16em;text-transform:uppercase;color:var(--gold);margin:28px 0 10px}
h1{font:600 clamp(30px,4.4vw,46px)/1.08 'Space Grotesk',sans-serif;letter-spacing:-.03em;margin:0 0 16px}
p{color:#c5cddc;margin:0 0 14px;max-width:520px}.note{color:var(--mute);font-size:13px}
.cta{display:inline-block;margin-top:14px;background:var(--gold);color:#0a1220;font-weight:600;padding:13px 22px;border-radius:999px;text-decoration:none}
.phone{border-radius:28px;padding:10px;background:linear-gradient(180deg,#1b2a47,#0b1427);box-shadow:0 30px 80px rgba(0,0,0,.5),0 0 0 1px rgba(217,185,106,.25)}
video,.none{width:100%;aspect-ratio:9/16;border-radius:20px;background:#000;display:block}.none{display:grid;place-items:center;color:var(--mute);padding:30px;text-align:center}
@media(max-width:820px){main{grid-template-columns:1fr;gap:28px}.phone{max-width:380px;margin:0 auto;order:-1}}
</style></head><body><main>
<section><div class="brand">Jet<b>Majlis</b> Studio</div>
<div class="eyebrow">A sample made for ${company}</div>
<h1>Aviation explainers people actually watch.</h1>
<p>We made this short video to show what JetMajlis Studio could do for ${company}: one clear idea, real maps and data, a strong first two seconds, English and Gulf Arabic.</p>
<p>Our own explainers have reached millions of viewers across the Gulf and beyond. We make the same for business aviation companies, ready to post.</p>
<a class="cta" href="https://jetmajlis.com/#contact">Start a project</a>
<p class="note" style="margin-top:18px">Concept sample by JetMajlis Studio, made from public information. Not affiliated with or endorsed by ${company}.</p></section>
<div class="phone">${video}</div>
</main></body></html>`;
  return new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'X-Robots-Tag': 'noindex', 'Cache-Control': 'no-store' } });
}
