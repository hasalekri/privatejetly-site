// Auto Studio bridge: the scheduled Claude runs talk to JetMajlis Ops through here.
// Guarded by a long random key kept in Ops settings (studio_key) and in the private studio repo.
// Every route needs header X-Studio-Key. Nothing here is linked from the public site.
import { searchFootage } from '../../_lib/footage.js';
import { autoMarkPosted } from '../../_lib/automark.js';

const CHUNK = 1_000_000;
const DDL = [
  `CREATE TABLE IF NOT EXISTS studio_files (id INTEGER PRIMARY KEY AUTOINCREMENT, content_id INTEGER NOT NULL, lang TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'video', mime TEXT NOT NULL DEFAULT 'video/mp4', size INTEGER NOT NULL DEFAULT 0, chunks INTEGER NOT NULL DEFAULT 0, name TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')))`,
  `CREATE INDEX IF NOT EXISTS idx_studio_files_content ON studio_files(content_id)`,
  `CREATE TABLE IF NOT EXISTS studio_chunks (file_id INTEGER NOT NULL, idx INTEGER NOT NULL, data BLOB NOT NULL, PRIMARY KEY (file_id, idx))`,
  `CREATE TABLE IF NOT EXISTS studio_plan (id INTEGER PRIMARY KEY AUTOINCREMENT, day TEXT NOT NULL, slot INTEGER NOT NULL, run_at TEXT, title TEXT NOT NULL, format TEXT, angle TEXT, why TEXT, basis TEXT, sources TEXT, status TEXT NOT NULL DEFAULT 'planned', edited INTEGER NOT NULL DEFAULT 0, note TEXT, progress TEXT, content_id INTEGER, created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now')), UNIQUE(day, slot))`,
];
const OUTREACH_DDL = `CREATE TABLE IF NOT EXISTS studio_outreach (id INTEGER PRIMARY KEY AUTOINCREMENT, company_id INTEGER, company TEXT NOT NULL, website TEXT, country TEXT, segment TEXT, contact_email TEXT, contact_name TEXT, contact_role TEXT, contact_source TEXT, angle TEXT, why TEXT, sample_content_id INTEGER, token TEXT, email_subject TEXT, email_body TEXT, status TEXT NOT NULL DEFAULT 'drafting', progress TEXT, sent_at TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now')))`;
const IDEAS_DDL = `CREATE TABLE IF NOT EXISTS studio_ideas (id INTEGER PRIMARY KEY AUTOINCREMENT, lane TEXT NOT NULL, title TEXT NOT NULL, pitch TEXT, why TEXT, basis TEXT, format TEXT, score INTEGER NOT NULL DEFAULT 50, sources TEXT, data TEXT, status TEXT NOT NULL DEFAULT 'pool', queued_at TEXT, reason TEXT, used_content_id INTEGER, created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now')))`;
const londonDay = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/London' });
const MEDIA_HOSTS = /^(upload\.wikimedia\.org|images\.pexels\.com|videos\.pexels\.com|cdn\.pixabay\.com|pixabay\.com|live\.staticflickr\.com|farm\d+\.staticflickr\.com|api\.openverse\.org|[a-z0-9-]+\.openverse\.org|images\.nasa\.gov|images-assets\.nasa\.gov|[a-z0-9.-]+\.wikimedia\.org)$/i;

const json = (b, s = 200) => Response.json(b, { status: s, headers: { 'Cache-Control': 'no-store' } });
const err = (m, s = 400) => json({ error: m }, s);

function same(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

async function ensure(db) {
  await db.batch([...DDL, OUTREACH_DDL, IDEAS_DDL].map(s => db.prepare(s)));
  const cols = await db.prepare(`SELECT name FROM pragma_table_info('content')`).all();
  if (!cols.results.some(c => c.name === 'studio')) await db.prepare(`ALTER TABLE content ADD COLUMN studio TEXT`).run();
  const fc = await db.prepare(`SELECT name FROM pragma_table_info('studio_files')`).all();
  if (!fc.results.some(c => c.name === 'r2_key')) await db.prepare(`ALTER TABLE studio_files ADD COLUMN r2_key TEXT`).run();
}

async function brief(db) {
  const [posts, followers, recent, research, making] = await db.batch([
    db.prepare(`SELECT COALESCE(c.title, m.post_title) title, m.platform, m.posted_on, MAX(m.views) views, MAX(m.likes) likes, MAX(m.comments) comments,
        MAX(m.shares) shares, MAX(m.saves) saves, MAX(m.follows) follows, MAX(m.avg_watch_seconds) avg_watch_s, MAX(m.skip_rate_pct) skip_rate_pct,
        MAX(m.retention_pct) retention_pct, m.post_url
      FROM metrics m LEFT JOIN content c ON c.id = m.content_id
      WHERE m.posted_on >= date('now', '-180 days') OR m.posted_on IS NULL
      GROUP BY COALESCE(m.post_url, m.post_title, m.id) ORDER BY views DESC LIMIT 120`),
    db.prepare(`SELECT f.platform, f.recorded_on day, f.count followers FROM followers f WHERE f.recorded_on = (SELECT MAX(recorded_on) FROM followers WHERE platform = f.platform) GROUP BY f.platform`),
    db.prepare(`SELECT id, title, stage, language, ai_note, created_at, CASE WHEN studio IS NOT NULL THEN 1 ELSE 0 END auto
      FROM content WHERE created_at >= date('now', '-120 days') ORDER BY created_at DESC LIMIT 200`),
    db.prepare(`SELECT title, url, publisher, published_on FROM sources WHERE created_at >= date('now', '-10 days') ORDER BY COALESCE(published_on, created_at) DESC LIMIT 40`),
    db.prepare(`SELECT id, title, created_at FROM content WHERE studio IS NOT NULL AND ai_state = 'making' AND created_at >= datetime('now', '-6 hours')`),
  ]);
  const ideas = await db.prepare(`SELECT lane, title, status, reason, updated_at FROM studio_ideas WHERE status IN ('pool', 'queued')
     OR (status = 'rejected' AND updated_at > datetime('now', '-60 days')) ORDER BY updated_at DESC LIMIT 200`).all().catch(() => ({ results: [] }));
  const dir = await db.prepare(`SELECT value FROM settings WHERE key = 'studio_directives'`).first().catch(() => null);
  let directives = []; try { directives = JSON.parse(dir?.value || '[]'); } catch { directives = []; }
  return {
    generated_at: new Date().toISOString(),
    consultant_directives: directives,   // Hasan sent these from the Consultant: apply them to planning and production
    idea_decks: ideas.results.filter(i => i.status !== 'rejected'),
    rejected_ideas: ideas.results.filter(i => i.status === 'rejected'),   // Hasan said no (with reason) — learn from these
    posts: posts.results, followers: followers.results, recent_titles: recent.results,
    research: research.results, in_progress: making.results,
  };
}

async function proxy(target) {
  let u; try { u = new URL(target); } catch { return err('Bad url'); }
  if (u.protocol !== 'https:' || !MEDIA_HOSTS.test(u.hostname)) return err('Host not allowed', 403);
  const r = await fetch(u.toString(), { headers: { 'User-Agent': 'JetMajlisStudio/1.0 (contact@jetmajlis.com)' }, redirect: 'follow' });
  if (!r.ok) return err(`Upstream ${r.status}`, 502);
  const len = Number(r.headers.get('Content-Length') || 0);
  if (len > 80_000_000) return err('Too large', 413);
  return new Response(r.body, { headers: { 'Content-Type': r.headers.get('Content-Type') || 'application/octet-stream', ...(len ? { 'Content-Length': String(len) } : {}) } });
}

async function putFile(db, url, req, r2) {
  const cid = Number(url.searchParams.get('content_id'));
  const lang = (url.searchParams.get('lang') || '').slice(0, 8);
  const kind = (url.searchParams.get('kind') || 'video').slice(0, 16);
  const name = (url.searchParams.get('name') || '').replace(/[^\w .()-]/g, '').slice(0, 120) || null;
  if (!Number.isInteger(cid) || cid <= 0 || !(['en', 'ar'].includes(lang) || (kind === 'timeline' && /^t[1-9]$/.test(lang)))) return err('content_id and lang (en|ar; t1-t9 for timeline sheets) required');
  const own = await db.prepare(`SELECT id FROM content WHERE id = ? AND studio IS NOT NULL`).bind(cid).first();
  if (!own) return err('Unknown studio item', 404);
  const buf = new Uint8Array(await req.arrayBuffer());
  if (!buf.length) return err('Empty body');
  if (buf.length > 95_000_000) return err('Too large (max 95 MB per file)', 413);
  const mime = (req.headers.get('Content-Type') || 'video/mp4').split(';')[0].slice(0, 60);
  if (!r2) await prune(db, buf.length); else await pruneR2(db, r2);
  // Replace any earlier file of this lang/kind.
  const old = await db.prepare(`SELECT id, r2_key FROM studio_files WHERE content_id = ? AND lang = ? AND kind = ?`).bind(cid, lang, kind).all();
  for (const o of old.results) {
    if (o.r2_key && r2) await r2.delete(o.r2_key).catch(() => {});
    await db.batch([db.prepare(`DELETE FROM studio_chunks WHERE file_id = ?`).bind(o.id), db.prepare(`DELETE FROM studio_files WHERE id = ?`).bind(o.id)]);
  }
  if (r2) {   // big-file storage (R2 free tier, 10 GB) — keeps the 500 MB D1 database small
    const ins = await db.prepare(`INSERT INTO studio_files (content_id, lang, kind, mime, size, chunks, name) VALUES (?, ?, ?, ?, ?, 0, ?)`).bind(cid, lang, kind, mime, buf.length, name).run();
    const fid = ins.meta.last_row_id, key = `studio/${cid}/${fid}-${lang}-${kind}`;
    await r2.put(key, buf, { httpMetadata: { contentType: mime } });
    await db.prepare(`UPDATE studio_files SET chunks = 1, r2_key = ? WHERE id = ?`).bind(key, fid).run();
    return json({ ok: true, file_id: fid, size: buf.length, storage: 'r2' });
  }
  const ins = await db.prepare(`INSERT INTO studio_files (content_id, lang, kind, mime, size, chunks, name) VALUES (?, ?, ?, ?, ?, 0, ?)`).bind(cid, lang, kind, mime, buf.length, name).run();
  const fid = ins.meta.last_row_id;
  const n = Math.ceil(buf.length / CHUNK);
  for (let i = 0; i < n; i += 4) {
    const stmts = [];
    for (let j = i; j < Math.min(n, i + 4); j++) stmts.push(db.prepare(`INSERT INTO studio_chunks (file_id, idx, data) VALUES (?, ?, ?)`).bind(fid, j, buf.subarray(j * CHUNK, Math.min(buf.length, (j + 1) * CHUNK))));
    await db.batch(stmts);
  }
  await db.prepare(`UPDATE studio_files SET chunks = ? WHERE id = ?`).bind(n, fid).run();
  return json({ ok: true, file_id: fid, size: buf.length, chunks: n });
}

const STR = (v, n) => (v == null ? null : String(v).slice(0, n));

async function saveItem(db, b, id) {
  const studio = JSON.stringify(b.studio ?? {}).slice(0, 60000);
  const caption = b.caption_en || b.caption_ar ? `EN:\n${b.caption_en ?? ''}\n\nAR:\n${b.caption_ar ?? ''}` : null;
  const script = b.script_en || b.script_ar ? `EN:\n${b.script_en ?? ''}\n\nAR:\n${b.script_ar ?? ''}` : null;
  if (!id) {
    if (!b.title) return err('title required');
    const r = await db.prepare(`INSERT INTO content (title, format, language, stage, platforms, hook, notes, brief, script, caption, ai_step, ai_state, studio)
      VALUES (?, 'reel', 'both', 'script', 'instagram,tiktok,youtube', ?, '[studio:auto]', ?, ?, ?, 'script', 'making', ?)`)
      .bind(STR(b.title, 200), STR(b.hook, 400), STR(b.brief, 8000), STR(script, 20000), STR(caption, 8000), studio).run();
    return json({ ok: true, id: r.meta.last_row_id });
  }
  const sets = ['studio = ?', `updated_at = datetime('now')`]; const vals = [studio];
  for (const [col, v, n] of [['title', b.title, 200], ['hook', b.hook, 400], ['brief', b.brief, 8000], ['script', script, 20000], ['caption', caption, 8000]])
    if (v) { sets.push(`${col} = ?`); vals.push(STR(v, n)); }
  if (b.state === 'ready') sets.push(`stage = 'scheduled'`, `ai_step = 'files'`, `ai_state = 'review'`);
  if (b.state === 'failed') sets.push(`ai_state = NULL`, `ai_note = 'rejected'`);
  else if (b.state === 'making') sets.push(`ai_state = 'making'`);
  await db.prepare(`UPDATE content SET ${sets.join(', ')} WHERE id = ? AND studio IS NOT NULL`).bind(...vals, id).run();
  if (b.state === 'ready' || b.state === 'failed')
    await db.prepare(`UPDATE studio_plan SET status = ?, progress = ?, updated_at = datetime('now') WHERE content_id = ?`)
      .bind(b.state, b.state === 'ready' ? 'Ready in Auto Studio' : STR(b.studio?.reason, 300) || 'Skipped', id).run();
  if (b.state === 'ready') await prune(db);
  return json({ ok: true, id });
}

// ---------- Studio sales engine: prospects, sample videos, email drafts (Hasan sends them himself) ----------
async function outreachKnown(db) {
  const c = await db.prepare(`SELECT id, name, website, stage, country FROM companies ORDER BY name`).all();
  const o = await db.prepare(`SELECT id, company, website, status, created_at FROM studio_outreach ORDER BY id DESC LIMIT 200`).all();
  return json({ crm: c.results, outreach: o.results });
}
async function outreachCreate(db, b) {
  if (!b.company) return err('company required');
  const dup = await db.prepare(`SELECT id FROM studio_outreach WHERE lower(company) = lower(?)`).bind(STR(b.company, 120)).first();
  if (dup) return err('Already in outreach', 409);
  let cid = (await db.prepare(`SELECT id FROM companies WHERE lower(name) = lower(?)`).bind(STR(b.company, 120)).first())?.id;
  if (!cid) cid = (await db.prepare(`INSERT INTO companies (name, segment, country, city, website, stage, priority, notes) VALUES (?, ?, ?, ?, ?, 'lead', 'high', ?)`)
    .bind(STR(b.company, 120), STR(b.segment || 'operator', 20), STR(b.country, 60), STR(b.city, 60), STR(b.website, 200), STR('[studio outreach] ' + (b.why || ''), 1000)).run()).meta.last_row_id;
  const token = [...crypto.getRandomValues(new Uint8Array(9))].map(x => x.toString(16).padStart(2, '0')).join('');
  const r = await db.prepare(`INSERT INTO studio_outreach (company_id, company, website, country, segment, contact_email, contact_name, contact_role, contact_source, angle, why, token)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(cid, STR(b.company, 120), STR(b.website, 200), STR(b.country, 60), STR(b.segment, 20),
      STR(b.contact_email, 160), STR(b.contact_name, 120), STR(b.contact_role, 120), STR(b.contact_source, 300), STR(b.angle, 1500), STR(b.why, 1000), token).run();
  return json({ ok: true, id: r.meta.last_row_id, company_id: cid, token, sample_url: `https://jetmajlis.com/s/${token}` });
}
async function outreachUpdate(db, id, b) {
  const sets = [`updated_at = datetime('now')`], vals = [];
  for (const [k, n] of [['email_subject', 200], ['email_body', 6000], ['progress', 300], ['angle', 1500], ['contact_email', 160], ['contact_name', 120], ['contact_role', 120], ['contact_source', 300]])
    if (typeof b[k] === 'string') { sets.push(`${k} = ?`); vals.push(STR(b[k], n)); }
  if (Number(b.sample_content_id) > 0) { sets.push('sample_content_id = ?'); vals.push(Number(b.sample_content_id)); }
  if (['drafting', 'ready', 'failed'].includes(b.status)) { sets.push('status = ?'); vals.push(b.status); }
  await db.prepare(`UPDATE studio_outreach SET ${sets.join(', ')} WHERE id = ?`).bind(...vals, id).run();
  return json({ ok: true });
}

// ---------- Idea decks (Hasan clicks Make this / Not this in Ops; runs fill and consume) ----------
async function ideasPut(db, b) {
  const lane = ['reel', 'long', 'prospect'].includes(b.lane) ? b.lane : null;
  if (!lane || !Array.isArray(b.ideas)) return err('lane (reel|long|prospect) and ideas[] required');
  let added = 0;
  for (const x of b.ideas.slice(0, 30)) {
    if (!x.title) continue;
    const dup = await db.prepare(`SELECT id FROM studio_ideas WHERE lane = ? AND lower(title) = lower(?)`).bind(lane, STR(x.title, 200)).first();
    if (dup) continue;
    await db.prepare(`INSERT INTO studio_ideas (lane, title, pitch, why, basis, format, score, sources, data) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(lane, STR(x.title, 200), STR(x.pitch, 600), STR(x.why, 800), STR(x.basis, 20), STR(x.format, 80), Math.max(1, Math.min(100, Number(x.score) || 50)),
        x.sources ? JSON.stringify(x.sources).slice(0, 4000) : null, x.data ? JSON.stringify(x.data).slice(0, 6000) : null).run();
    added++;
  }
  const n = await db.prepare(`SELECT COUNT(*) n FROM studio_ideas WHERE lane = ? AND status IN ('pool', 'queued')`).bind(lane).first();
  return json({ ok: true, added, deck_size: n.n });
}
async function ideasNext(db, b) {
  const lane = b.lane;
  const row = await db.prepare(`UPDATE studio_ideas SET status = 'used', updated_at = datetime('now')
    WHERE id = (SELECT id FROM studio_ideas WHERE lane = ? AND status IN ('queued', 'pool') ORDER BY CASE status WHEN 'queued' THEN 0 ELSE 1 END, queued_at, score DESC, id LIMIT 1)
    RETURNING *`).bind(lane).first();
  return json({ idea: row || null });
}

// ---------- Daily plan (planner run writes it ≈09:00 London; Hasan can edit in Ops; producer runs claim slots) ----------
async function getPlan(db, day) {
  const r = await db.prepare(`SELECT * FROM studio_plan WHERE day = ? ORDER BY slot`).bind(day).all();
  return json({ day, slots: r.results });
}
async function putPlan(db, b) {
  const day = /^\d{4}-\d{2}-\d{2}$/.test(b.day || '') ? b.day : londonDay();
  const slots = Array.isArray(b.slots) ? b.slots.slice(0, 12) : [];
  let n = 0;
  for (const x of slots) {
    const slot = Number(x.slot); if (!Number.isInteger(slot) || slot < 1 || !x.title) continue;
    // never overwrite a slot Hasan edited, or one already started
    await db.prepare(`INSERT INTO studio_plan (day, slot, run_at, title, format, angle, why, basis, sources) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(day, slot) DO UPDATE SET run_at = excluded.run_at, title = excluded.title, format = excluded.format, angle = excluded.angle,
        why = excluded.why, basis = excluded.basis, sources = excluded.sources, updated_at = datetime('now')
      WHERE studio_plan.edited = 0 AND studio_plan.status = 'planned'`)
      .bind(day, slot, STR(x.run_at, 8), STR(x.title, 200), STR(x.format, 80), STR(x.angle, 1500), STR(x.why, 800), STR(x.basis, 20),
        x.sources ? JSON.stringify(x.sources).slice(0, 4000) : null).run();
    n++;
  }
  return json({ ok: true, day, written: n });
}
/** Claim the next slot for this run: planned or "swap" (Hasan wants a different idea). Atomic. */
async function nextSlot(db, b) {
  const day = b.day || londonDay();
  const row = await db.prepare(`UPDATE studio_plan SET status = 'making', progress = 'Starting', updated_at = datetime('now')
    WHERE id = (SELECT id FROM studio_plan WHERE day = ? AND status IN ('planned', 'swap') ORDER BY slot LIMIT 1)
    RETURNING *, (SELECT COUNT(*) FROM studio_plan WHERE day = ?) AS plan_size`).bind(day, day).first();
  if (row) return json({ slot: row, swap: false });
  const size = await db.prepare(`SELECT COUNT(*) n FROM studio_plan WHERE day = ?`).bind(day).first();
  return json({ slot: null, plan_exists: (size?.n || 0) > 0 });
}
async function updSlot(db, id, b) {
  const sets = [`updated_at = datetime('now')`], vals = [];
  for (const [k, n] of [['progress', 300], ['title', 200], ['angle', 1500], ['why', 800], ['format', 80]]) if (typeof b[k] === 'string') { sets.push(`${k} = ?`); vals.push(STR(b[k], n)); }
  if (['making', 'ready', 'failed', 'planned'].includes(b.status)) { sets.push('status = ?'); vals.push(b.status); }
  if (Number(b.content_id) > 0) { sets.push('content_id = ?'); vals.push(Number(b.content_id)); }
  if (b.edited === 1) sets.push('edited = 1');   // a re-plan Hasan asked for: protect it from the next planner run
  await db.prepare(`UPDATE studio_plan SET ${sets.join(', ')} WHERE id = ?`).bind(...vals, id).run();
  return json({ ok: true });
}

/** Keep the shared D1 database small (Workers Free: 500 MB max). Video bytes only; rows, scripts and captions stay.
 *  Analysis files (sheet, timeline, dossier: a few hundred KB per Reel) are NEVER pruned: the ops Consultant reviews posted Reels from them.
 *  1) posted / "not good" items: drop after 2 days  2) everything: drop after 14 days  3) hard cap: 350 MB total. */
const CAP = 350_000_000;
async function pruneR2(db, r2) {   // R2: posted/rejected after 7 days, everything after 45 days, 9 GB cap
  const old = await db.prepare(`SELECT f.id, f.r2_key FROM studio_files f JOIN content c ON c.id = f.content_id WHERE f.r2_key IS NOT NULL AND f.chunks > 0 AND f.kind NOT IN ('sheet','timeline','dossier') AND (
    ((c.stage = 'posted' OR c.ai_note = 'rejected') AND c.updated_at < datetime('now', '-7 days')) OR f.created_at < datetime('now', '-45 days')) LIMIT 100`).all();
  for (const f of old.results) { await r2.delete(f.r2_key).catch(() => {}); await db.prepare(`UPDATE studio_files SET chunks = 0 WHERE id = ?`).bind(f.id).run(); }
  let tot = (await db.prepare(`SELECT COALESCE(SUM(size), 0) b FROM studio_files WHERE chunks > 0 AND r2_key IS NOT NULL`).first()).b;
  if (tot <= 9e9) return;
  const all = await db.prepare(`SELECT id, r2_key, size FROM studio_files WHERE chunks > 0 AND r2_key IS NOT NULL AND kind NOT IN ('sheet','timeline','dossier') ORDER BY created_at LIMIT 200`).all();
  for (const f of all.results) { if (tot <= 9e9) break; await r2.delete(f.r2_key).catch(() => {}); await db.prepare(`UPDATE studio_files SET chunks = 0 WHERE id = ?`).bind(f.id).run(); tot -= f.size; }
}
async function drop(db, fid) {
  await db.batch([db.prepare(`DELETE FROM studio_chunks WHERE file_id = ?`).bind(fid), db.prepare(`UPDATE studio_files SET chunks = 0 WHERE id = ?`).bind(fid)]);
}
async function prune(db, incoming = 0) {
  const old = await db.prepare(`SELECT f.id FROM studio_files f JOIN content c ON c.id = f.content_id WHERE f.chunks > 0 AND f.kind NOT IN ('sheet','timeline','dossier') AND (
      ((c.stage = 'posted' OR c.ai_note = 'rejected') AND c.updated_at < datetime('now', '-2 days') AND COALESCE(json_extract(c.studio, '$.kind'), '') != 'sample')
      OR (f.created_at < datetime('now', '-14 days') AND COALESCE(json_extract(c.studio, '$.kind'), '') != 'sample')
      OR f.created_at < datetime('now', '-45 days')) AND f.r2_key IS NULL LIMIT 100`).all();
  for (const f of old.results) await drop(db, f.id);
  let tot = (await db.prepare(`SELECT COALESCE(SUM(size), 0) b FROM studio_files WHERE chunks > 0 AND r2_key IS NULL`).first()).b + incoming;
  if (tot <= CAP) return;
  // over the cap: posted/rejected first, then oldest
  const all = await db.prepare(`SELECT f.id, f.size FROM studio_files f JOIN content c ON c.id = f.content_id WHERE f.chunks > 0 AND f.kind NOT IN ('sheet','timeline','dossier') AND f.r2_key IS NULL
    ORDER BY CASE WHEN c.stage = 'posted' OR c.ai_note = 'rejected' THEN 0 ELSE 1 END, f.created_at LIMIT 200`).all();
  for (const f of all.results) { if (tot <= CAP) break; await drop(db, f.id); tot -= f.size; }
}

/** Azure Speech (free F0 tier). Key and region live as Cloudflare secrets AZURE_SPEECH_KEY / AZURE_SPEECH_REGION.
 *  GET tts/voices?locale=ar-  → voice list.  POST tts {ssml} → WAV 48 kHz 16-bit mono. */
async function azureTts(env, req, m, sub) {
  const key = env.AZURE_SPEECH_KEY, region = (env.AZURE_SPEECH_REGION || '').replace(/[^a-z0-9]/gi, '');
  if (!key || !region) return err('Azure Speech not set up', 503);
  const base = `https://${region}.tts.speech.microsoft.com/cognitiveservices`;
  if (m === 'GET' && sub === 'voices') {
    const r = await fetch(`${base}/voices/list`, { headers: { 'Ocp-Apim-Subscription-Key': key } });
    if (!r.ok) return err(`Azure ${r.status}`, 502);
    const loc = (new URL(req.url).searchParams.get('locale') || '').toLowerCase();
    const all = await r.json();
    return json(all.filter(v => !loc || v.Locale.toLowerCase().startsWith(loc)).map(v => ({ name: v.ShortName, locale: v.Locale, gender: v.Gender, styles: v.StyleList || [] })));
  }
  if (m !== 'POST') return err('Not found', 404);
  if (sub === 'stt') {   // word timings for a take: WAV 16 kHz mono, max 60 s (Azure short-audio API, free tier 5 h/month)
    const lang = (new URL(req.url).searchParams.get('language') || 'en-US').replace(/[^a-zA-Z-]/g, '');
    const audio = await req.arrayBuffer();
    if (!audio.byteLength || audio.byteLength > 4_000_000) return err('wav body required (16 kHz mono, ≤60 s)');
    const r = await fetch(`https://${region}.stt.speech.microsoft.com/speech/recognition/conversation/cognitiveservices/v1?language=${lang}&format=detailed&wordLevelTimestamps=true&profanity=raw`,
      { method: 'POST', body: audio, headers: { 'Ocp-Apim-Subscription-Key': key, 'Content-Type': 'audio/wav; codecs=audio/pcm; samplerate=16000', Accept: 'application/json' } });
    if (!r.ok) return err(`Azure ${r.status}: ${(await r.text()).slice(0, 300)}`, 502);
    return json(await r.json());
  }
  const b = await req.json().catch(() => ({}));
  const ssml = String(b.ssml || '');
  if (!ssml.startsWith('<speak') || ssml.length > 12000) return err('ssml required (max 12000 chars)');
  const r = await fetch(`${base}/v1`, { method: 'POST', body: ssml, headers: {
    'Ocp-Apim-Subscription-Key': key, 'Content-Type': 'application/ssml+xml',
    'X-Microsoft-OutputFormat': 'riff-48khz-16bit-mono-pcm', 'User-Agent': 'JetMajlisStudio' } });
  if (!r.ok) return err(`Azure ${r.status}: ${(await r.text()).slice(0, 300)}`, 502);
  return new Response(r.body, { headers: { 'Content-Type': 'audio/wav', 'Cache-Control': 'no-store' } });
}

/** Google Gemini TTS (free AI Studio key, secret GEMINI_API_KEY). GET tts/gemini → models; POST {text, voice, style, model} → WAV 24 kHz. */
async function geminiTts(env, req, m, url) {
  const key = env.GEMINI_API_KEY;
  if (!key) return err('Gemini not set up', 503);
  const base = 'https://generativelanguage.googleapis.com/v1beta';
  if (m === 'GET') {
    const r = await fetch(`${base}/models?pageSize=200`, { headers: { 'x-goog-api-key': key } });
    const j = await r.json();
    return json((j.models || []).filter(x => /tts/i.test(x.name)).map(x => x.name));
  }
  const b = await req.json().catch(() => ({}));
  const text = String(b.text || '').slice(0, 6000);
  if (!text) return err('text required');
  const model = String(b.model || 'gemini-2.5-flash-preview-tts').replace(/^models\//, '').replace(/[^\w.-]/g, '');
  const prompt = b.style ? `${String(b.style).slice(0, 1500)}\n\n${text}` : text;
  const r = await fetch(`${base}/models/${model}:generateContent`, { method: 'POST',
    headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { responseModalities: ['AUDIO'],
      speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: String(b.voice || 'Charon').replace(/\W/g, '') } } } } }) });
  if (!r.ok) return err(`Gemini ${r.status}: ${(await r.text()).slice(0, 400)}`, r.status === 429 ? 429 : 502);
  const j = await r.json();
  const b64 = j?.candidates?.[0]?.content?.parts?.find(p => p.inlineData)?.inlineData?.data;
  if (!b64) return err('No audio returned', 502);
  const pcm = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
  const hdr = new DataView(new ArrayBuffer(44)); const sr = 24000;
  [[0, 'RIFF'], [8, 'WAVE'], [12, 'fmt '], [36, 'data']].forEach(([o, s]) => [...s].forEach((ch, i) => hdr.setUint8(o + i, ch.charCodeAt(0))));
  hdr.setUint32(4, 36 + pcm.length, true); hdr.setUint32(16, 16, true); hdr.setUint16(20, 1, true); hdr.setUint16(22, 1, true);
  hdr.setUint32(24, sr, true); hdr.setUint32(28, sr * 2, true); hdr.setUint16(32, 2, true); hdr.setUint16(34, 16, true); hdr.setUint32(40, pcm.length, true);
  return new Response(new Blob([hdr, pcm]), { headers: { 'Content-Type': 'audio/wav', 'Cache-Control': 'no-store' } });
}

export async function onRequest({ request, env, params }) {
  const db = env.OPS_DB;
  if (!db) return err('Not configured', 503);
  const key = await db.prepare(`SELECT value FROM settings WHERE key = 'studio_key'`).first().catch(() => null);
  if (!key?.value || !same(request.headers.get('X-Studio-Key') || '', key.value)) return err('Not found', 404);
  await ensure(db);
  const url = new URL(request.url);
  const [a, b] = Array.isArray(params.path) ? params.path : [params.path].filter(Boolean);
  const m = request.method;
  if (m === 'POST' && a === 'directive') {   // add a Consultant directive (same list the ops Consultant writes; max 20)
    const body = await request.json().catch(() => ({}));
    const text = String(body.text || '').trim().slice(0, 1500);
    if (!text) return err('text required');
    const row = await db.prepare(`SELECT value FROM settings WHERE key = 'studio_directives'`).first().catch(() => null);
    let list = []; try { list = JSON.parse(row?.value || '[]'); } catch { list = []; }
    const d = { id: Date.now(), text, at: new Date().toISOString(), by: String(body.by || 'hasan').slice(0, 40) };
    list = [...list, d].slice(-20);
    await db.prepare(`INSERT INTO settings (key, value, updated_at) VALUES ('studio_directives', ?, datetime('now'))
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`).bind(JSON.stringify(list)).run();
    return json({ ok: true, directive: d, count: list.length });
  }
  if (m === 'GET' && a === 'brief') { await autoMarkPosted(db).catch(() => null); return json(await brief(db)); }
  if (m === 'GET' && a === 'footage') { const r = await searchFootage(url.searchParams, {}); return json(r.data, r.status); }
  if (m === 'GET' && a === 'fetch') return proxy(url.searchParams.get('url') || '');
  if (m === 'POST' && a === 'item' && !b) return saveItem(db, await request.json().catch(() => ({})), 0);
  if (m === 'POST' && a === 'item' && Number(b) > 0) return saveItem(db, await request.json().catch(() => ({})), Number(b));
  if (m === 'PUT' && a === 'file') return putFile(db, url, request, env.STUDIO_R2);
  if (m === 'GET' && a === 'metrics') {   // read-only analytics export for the studio (no secrets)
    const metrics = (await db.prepare(`SELECT * FROM metrics ORDER BY posted_on DESC LIMIT 3000`).all()).results;
    const followers = (await db.prepare(`SELECT * FROM followers ORDER BY 1 DESC LIMIT 2000`).all().catch(() => ({ results: [] }))).results;
    const content = (await db.prepare(`SELECT id, title, stage, hook, format, publish_date, studio FROM content ORDER BY id DESC LIMIT 1000`).all().catch(() => db.prepare(`SELECT id, title, stage, publish_date FROM content ORDER BY id DESC LIMIT 1000`).all())).results;
    return json({ metrics, followers, content });
  }
  if (m === 'GET' && a === 'health') {
    const rows = (await db.prepare("SELECT key, value FROM settings WHERE key IN ('instagram_error','ig_username','ig_api','ig_token_at','ig_insights_ok','youtube_error','tiktok_error','sync_at','last_sync','sync_result')").all()).results || [];
    const o = {}; for (const r of rows) o[r.key] = r.value;
    o.ig_connected = !!(await db.prepare("SELECT 1 FROM settings WHERE key='ig_token' AND value IS NOT NULL AND value != ''").first());
    return json(o);
  }
  if (m === 'GET' && a === 'storage') {
    const pc = await db.prepare(`PRAGMA page_count`).first().catch(e => ({ err: String(e) }));
    const ps = await db.prepare(`PRAGMA page_size`).first().catch(e => ({ err: String(e) }));
    const v = await db.prepare(`SELECT COUNT(*) n, COALESCE(SUM(size),0) bytes FROM studio_files WHERE chunks > 0`).first();
    const r2 = await db.prepare(`SELECT COUNT(*) n, COALESCE(SUM(size),0) bytes FROM studio_files WHERE chunks > 0 AND r2_key IS NOT NULL`).first();
    return json({ r2_bound: !!env.STUDIO_R2, d1_videos: v, r2_videos: r2 });
  }
  if (m === 'GET' && a === 'files') {   // finished items + their files (for re-touching a delivered video)
    const r = await db.prepare(`SELECT c.id, c.title, c.stage, c.ai_note, c.created_at, f.id file_id, f.lang, f.size, f.name FROM content c
      JOIN studio_files f ON f.content_id = c.id AND f.kind = 'video' AND f.chunks > 0
      WHERE c.studio IS NOT NULL AND c.created_at >= datetime('now', ?) ORDER BY c.id DESC, f.lang`).bind(`-${Math.min(30, Number(url.searchParams.get('days')) || 2)} days`).all();
    return json(r.results);
  }
  if (m === 'GET' && a === 'file' && Number(b) > 0) {
    const f = await db.prepare(`SELECT id, mime, chunks, r2_key FROM studio_files WHERE id = ?`).bind(Number(b)).first();
    if (!f || !f.chunks) return err('Not found', 404);
    if (f.r2_key) { const o = env.STUDIO_R2 && await env.STUDIO_R2.get(f.r2_key); return o ? new Response(o.body, { headers: { 'Content-Type': f.mime } }) : err('Not found', 404); }
    const stream = new ReadableStream({ async start(ctrl) {
      for (let i = 0; i < f.chunks; i++) {
        const row = await db.prepare(`SELECT data FROM studio_chunks WHERE file_id = ? AND idx = ?`).bind(f.id, i).first();
        if (!row) break; ctrl.enqueue(row.data instanceof ArrayBuffer ? new Uint8Array(row.data) : new Uint8Array(row.data));
      }
      ctrl.close(); } });
    return new Response(stream, { headers: { 'Content-Type': f.mime } });
  }
  if (a === 'outreach' && m === 'GET') return outreachKnown(db);
  if (a === 'outreach' && m === 'POST' && !b) return outreachCreate(db, await request.json().catch(() => ({})));
  if (a === 'outreach' && m === 'POST' && Number(b) > 0) return outreachUpdate(db, Number(b), await request.json().catch(() => ({})));
  if (a === 'ideas' && m === 'GET') {
    const lane = url.searchParams.get('lane');
    const r = await db.prepare(`SELECT * FROM studio_ideas WHERE (? IS NULL OR lane = ?) AND status IN ('pool', 'queued') ORDER BY lane, CASE status WHEN 'queued' THEN 0 ELSE 1 END, queued_at, score DESC`).bind(lane, lane).all();
    return json(r.results);
  }
  if (a === 'ideas' && m === 'PUT') return ideasPut(db, await request.json().catch(() => ({})));
  if (a === 'ideas' && m === 'POST' && b === 'next') return ideasNext(db, await request.json().catch(() => ({})));
  if (a === 'ideas' && m === 'POST' && Number(b) > 0) {
    const x = await request.json().catch(() => ({}));
    await db.prepare(`UPDATE studio_ideas SET used_content_id = COALESCE(?, used_content_id), status = CASE WHEN ? IN ('used', 'pool') THEN ? ELSE status END, updated_at = datetime('now') WHERE id = ?`)
      .bind(Number(x.used_content_id) || null, x.status || '', x.status || '', Number(b)).run();
    return json({ ok: true });
  }
  if (a === 'plan' && m === 'GET') return getPlan(db, url.searchParams.get('day') || londonDay());
  if (a === 'plan' && m === 'PUT') return putPlan(db, await request.json().catch(() => ({})));
  if (a === 'plan' && m === 'POST' && b === 'next') await autoMarkPosted(db).catch(() => null);
  if (a === 'plan' && m === 'POST' && b === 'next') return nextSlot(db, await request.json().catch(() => ({})));
  if (a === 'plan' && m === 'POST' && Number(b) > 0) return updSlot(db, Number(b), await request.json().catch(() => ({})));
  if (a === 'tts' && b === 'gemini') return geminiTts(env, request, m, url);
  if (a === 'tts') return azureTts(env, request, m, b);
  return err('Not found', 404);
}
