// POST /api/project — "Start a project" form on jetmajlis.com.
// Saves the request straight into the JetMajlis Ops inbox (channel "website") via the OPS_DB D1 binding.
// No binding → 503 with fallback:true, and the page opens a pre-filled email instead.
const DDL = `CREATE TABLE IF NOT EXISTS inbox_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT, channel TEXT NOT NULL, message_id TEXT UNIQUE, from_addr TEXT, from_name TEXT, to_addr TEXT,
  subject TEXT, snippet TEXT, body TEXT, received_at TEXT NOT NULL DEFAULT (datetime('now')), company_id INTEGER,
  read INTEGER NOT NULL DEFAULT 0, archived INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT (datetime('now')))`;

const SERVICES = { single: 'A video for their brand', bilingual: 'Sponsor a JetMajlis video', launch: 'A launch or campaign', monthly: 'Something else', unsure: 'Just a question' };
const LANGS = { ar: 'Gulf Arabic', en: 'English', both: 'Arabic + English' };
const WHEN = { asap: 'As soon as possible', '2w': 'Within 2 weeks', month: 'This month', flex: 'Flexible' };
const BUDGET = { s: 'Under $500', m: '$500–1,500', l: '$1,500–5,000', xl: '$5,000+', unsure: 'Not sure yet' };

const json = (b, s = 200) => Response.json(b, { status: s, headers: { 'Cache-Control': 'no-store' } });
const clean = (v, n) => String(v ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, n);

export async function onRequest({ request, env }) {
  if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  const origin = request.headers.get('Origin');
  if (origin && !/^https:\/\/([a-z0-9-]+\.)?(jetmajlis\.com|privatejetly-site\.pages\.dev)$/.test(origin) && !/^http:\/\/localhost/.test(origin)) return json({ error: 'origin' }, 403);
  let d; try { d = await request.json(); } catch { return json({ error: 'Invalid request' }, 400); }
  if (d.website) return json({ ok: true, ref: 'JM-000000' }); // honeypot: pretend success
  if (Number(d.t) > 0 && Number(d.t) < 4000) return json({ error: 'Please take a moment and try again.' }, 429);

  const f = {
    service: SERVICES[d.service] || 'Message', lang: LANGS[d.lang] || null, when: WHEN[d.when] || null, budget: BUDGET[d.budget] || null,
    name: clean(d.name, 120), company: clean(d.company, 160), email: clean(d.email, 200).toLowerCase(), phone: clean(d.phone, 60),
    brief: clean(d.brief, 4000), lang_ui: d.ui === 'ar' ? 'ar' : 'en',
  };
  const errors = [];
  if (!f.service) errors.push('service');
  if (!f.name) errors.push('name');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(f.email)) errors.push('email');
  if (f.brief.length < 10) errors.push('brief');
  if (errors.length) return json({ error: 'Please check the highlighted fields.', fields: errors }, 400);

  const db = env.OPS_DB;
  if (!db) return json({ error: 'unavailable', fallback: true }, 503);

  await db.prepare(DDL).run();
  const recent = await db.prepare(`SELECT
      SUM(from_addr = ? AND received_at > datetime('now', '-1 hour')) mine,
      SUM(received_at > datetime('now', '-10 minutes')) burst
    FROM inbox_messages WHERE channel = 'website'`).bind(f.email).first();
  if ((recent?.mine || 0) >= 3 || (recent?.burst || 0) >= 20) return json({ error: 'We already have your request. We will be in touch soon.' }, 429);

  const ref = 'JM-' + crypto.getRandomValues(new Uint32Array(1))[0].toString(36).toUpperCase().padStart(6, '0').slice(-6);
  const subject = f.service === 'Message' ? `Website message from ${f.name}${f.company ? ' — ' + f.company : ''}` : `Project request: ${f.service}${f.company ? ' — ' + f.company : ''}`;
  const body = [
    `New project request from jetmajlis.com (${ref})`, '',
    `Name: ${f.name}`, (f.company ? `Company: ${f.company}` : null), `Email: ${f.email}`, (f.phone ? `Phone / WhatsApp: ${f.phone}` : null), '',
    (f.service === 'Message' ? null : `Wants: ${f.service}`), (f.lang ? `Language: ${f.lang}` : null), (f.when ? `Timeline: ${f.when}` : null), (f.budget ? `Budget: ${f.budget}` : null),
    `Form language: ${f.lang_ui === 'ar' ? 'Arabic' : 'English'}`, '', 'Message:', f.brief,
  ].filter(x => typeof x === 'string').join('\n');
  const snippet = (f.service === 'Message' ? f.brief : `${f.service}${f.when ? ' · ' + f.when : ''} — ${f.brief}`).slice(0, 220);

  await db.prepare(`INSERT INTO inbox_messages (channel, message_id, from_addr, from_name, to_addr, subject, snippet, body)
    VALUES ('website', ?, ?, ?, 'jetmajlis.com form', ?, ?, ?)`)
    .bind(`web-${ref}-${Date.now()}`, f.email, f.company ? `${f.name} (${f.company})` : f.name, subject, snippet, body).run();
  return json({ ok: true, ref });
}

