// Private flight logbook API (jetmajlis.com/logbook). Only the owner's key opens it; just its SHA-256 is kept here.
// Uses its own two tables in OPS_DB: logbook_flights and logbook_live.
const KEY_SHA256 = 'b0de84aad2f2850b173b4e0f4753b1debe9c730a8e8b1db9a4dc13ae5bc1b6f6';
const json = (b, s = 200) => Response.json(b, { status: s, headers: { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' } });
const DDL = [
  `CREATE TABLE IF NOT EXISTS logbook_flights (id TEXT PRIMARY KEY, u INTEGER NOT NULL, del INTEGER NOT NULL DEFAULT 0, start TEXT, meta TEXT, track64 TEXT)`,
  `CREATE TABLE IF NOT EXISTS logbook_live (id INTEGER PRIMARY KEY, at INTEGER NOT NULL, data TEXT)`,
];

async function allowed(request) {
  const key = request.headers.get('x-key') || '';
  if (key.length < 20 || key.length > 100) return false;
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key)));
  let diff = 0;
  for (let i = 0; i < 32; i++) diff |= h[i] ^ parseInt(KEY_SHA256.slice(i * 2, i * 2 + 2), 16);
  return diff === 0;
}

// Live weather: these five public feeds only, kept 4 minutes at the edge and passed through unchanged.
const WX = {
  sigmet: 'https://aviationweather.gov/api/data/isigmet?format=json',
  ussigmet: 'https://aviationweather.gov/api/data/airsigmet?format=json',
  gairmet: 'https://aviationweather.gov/api/data/gairmet?format=json',
  cells: 'https://mesonet.agron.iastate.edu/geojson/nexrad_attr.geojson',
  radar: 'https://api.rainviewer.com/public/weather-maps.json',
};
async function weather(name, ctx) {
  const id = new Request('https://jetmajlis.com/__logbook-wx/' + name), hit = await caches.default.match(id);
  if (hit) return new Response(hit.body, { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  const r = await fetch(WX[name], { headers: { 'User-Agent': 'FlightLogbook/1.0 (personal flight simulator logbook; contact@jetmajlis.com)' }, signal: AbortSignal.timeout(15000) }).catch(() => null);
  if (!r || !r.ok) return json({ error: 'weather', status: r ? r.status : 0 }, 502);
  const [a, b] = r.status === 204 || !r.body ? ['[]', '[]'] : r.body.tee();
  ctx.waitUntil(caches.default.put(id, new Response(b, { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=240' } })));
  return new Response(a, { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
}

// Wind report for one airport (or the nearest station), plus the recorded broadcast where US airports publish one. Kept 4 minutes.
async function dest(code, q, ctx) {
  const id = new Request('https://jetmajlis.com/__logbook-dest/' + code), hit = await caches.default.match(id);
  if (hit) return new Response(hit.body, { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  const get = async u => {
    const r = await fetch(u, { headers: { 'User-Agent': 'FlightLogbook/1.0 (personal flight simulator logbook; contact@jetmajlis.com)' }, signal: AbortSignal.timeout(9000) });
    if (r.status === 204) return [];
    if (!r.ok) throw new Error('weather');
    const t = await r.text();
    return t ? JSON.parse(t) : [];
  };
  const M = 'https://aviationweather.gov/api/data/metar?format=json&hours=3&', lat = +q.get('lat'), lon = +q.get('lon');
  const newest = a => (Array.isArray(a) ? a : []).filter(x => x && x.wspd != null).sort((x, y) => y.obsTime - x.obsTime);
  const us = /^[KP][A-Z]{3}$/.test(code);
  const [own, atis] = await Promise.all([/^[A-Z]{4}$/.test(code) ? get(M + 'ids=' + code).then(newest).catch(() => null) : [], us ? get('https://atis.info/api/' + code).catch(() => null) : null]);
  if (own === null) return json({ error: 'weather' }, 502);
  let metar = own[0] || null;
  if (!metar && Math.abs(lat) <= 88 && Math.abs(lon) <= 179) {
    const near = await get(M + 'bbox=' + [lat - 0.7, lon - 0.8, lat + 0.7, lon + 0.8].map(v => v.toFixed(2)).join(',')).then(newest).catch(() => null);
    if (near === null) return json({ error: 'weather' }, 502);
    const seen = new Set(), k = Math.cos(lat * Math.PI / 180), d = x => Math.hypot(x.lat - lat, (x.lon - lon) * k);
    metar = near.filter(x => !seen.has(x.icaoId) && seen.add(x.icaoId)).sort((x, y) => d(x) - d(y))[0] || null;
  }
  const out = JSON.stringify({ metar, atis: Array.isArray(atis) ? atis.slice(0, 3).map(a => ({ type: String(a.type), code: String(a.code || '').slice(0, 2), time: String(a.time || '').slice(0, 5), datis: String(a.datis || '').slice(0, 2500) })) : null });
  ctx.waitUntil(caches.default.put(id, new Response(out, { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=240' } })));
  return new Response(out, { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
}

async function handle(ctx) {
  const { request, env, params } = ctx;
  if (!(await allowed(request))) return json({ error: 'key' }, 401);
  const db = env.OPS_DB, m = request.method, path = (params.path || []).join('/');
  if (m === 'GET' && path.startsWith('wx/')) return Object.hasOwn(WX, path.slice(3)) ? weather(path.slice(3), ctx) : json({ error: 'not found' }, 404);
  if (m === 'GET' && /^dest\/[A-Z0-9]{2,5}$/.test(path)) return dest(path.slice(5), new URL(request.url).searchParams, ctx);
  if (!db) return json({ error: 'unavailable' }, 503);
  if (m !== 'GET' && request.headers.get('x-app') !== '1') return json({ error: 'bad request' }, 400);
  let body = null;
  if (m === 'PUT' || m === 'PATCH') {
    const t = await request.text();
    if (t.length > 1900000) return json({ error: 'too long' }, 413);
    try { body = JSON.parse(t); } catch { return json({ error: 'bad request' }, 400); }
    if (!body || typeof body !== 'object') return json({ error: 'bad request' }, 400);
  }

  if (path === 'index' && m === 'GET') return json((await db.prepare('SELECT id, u, del FROM logbook_flights').all()).results);
  if (path === 'flights' && m === 'GET') return json((await db.prepare('SELECT meta FROM logbook_flights WHERE del = 0 ORDER BY start DESC').all()).results.map(r => JSON.parse(r.meta)));
  if (path === 'state' && m === 'GET') {
    const rows = (await db.prepare('SELECT id, at, data FROM logbook_live WHERE id IN (1, 2)').all()).results;
    const r = rows.find(x => x.id === 1), t = rows.find(x => x.id === 2);
    const my = t && Date.now() - t.at < 64800000 ? JSON.parse(t.data) : null;   // a typed route lasts 18 hours
    const off = { my, pc: false, connected: false, sim: '', recording: false, live: null, trail: [] };
    if (!r) return json(off);
    const d = JSON.parse(r.data), age = Date.now() - r.at;
    if (age > 150000) return json(off);   // a silent PC counts as offline
    return json(age < 45000 ? { ...d, my, pc: true } : { ...off, pc: true });
  }
  if (path === 'route' && m === 'PUT') {
    const ok = Array.isArray(body.pts) && body.pts.length <= 120 && body.pts.every(p => Array.isArray(p) && typeof p[0] === 'string' && Math.abs(p[1]) <= 90 && Math.abs(p[2]) <= 180);
    if (!ok) return json({ error: 'bad request' }, 400);
    const data = { text: String(body.text || '').slice(0, 900), d: +body.d || 0, auto: !!body.auto, cruise: Math.round(+body.cruise) || 0, min: Math.round(+body.min) || 0, high: !!body.high, kt: +body.kt || 0, pts: body.pts.map(p => [p[0].slice(0, 8), +p[1], +p[2], p[3] ? 1 : 0, String(p[4] || '').slice(0, 80), String(p[5] || '').slice(0, 8)]) };
    await db.prepare('INSERT INTO logbook_live (id, at, data) VALUES (2, ?, ?) ON CONFLICT(id) DO UPDATE SET at = excluded.at, data = excluded.data').bind(Date.now(), JSON.stringify(data)).run();
    return json({ ok: true });
  }
  // the last radio call, shown as subtitles on a stream
  if (path === 'radio' && m === 'GET') {
    const r = await db.prepare('SELECT at, data FROM logbook_live WHERE id = 3').first();
    const d = r && Date.now() - r.at < 12 * 3600e3 ? JSON.parse(r.data) : {};
    return json(r && Date.now() - r.at < 60000 ? d : { n: d.n || 0, map: d.map || null });
  }
  if (path === 'radio' && m === 'PUT') {
    const s = (v, n) => String(v ?? '').slice(0, n);
    const data = { n: +body.n || 0, who: s(body.who, 40), role: s(body.role, 8), text: s(body.text, 400), map: null };
    const spot = (a) => (Array.isArray(a) && Math.abs(+a[1]) <= 90 && Math.abs(+a[2]) <= 180 ? [s(a[0], 6), +a[1], +a[2], s(a[3], 30)] : null);
    if (body.map) data.map = { dep: spot(body.map.dep), dest: spot(body.map.dest) };
    await db.prepare('INSERT INTO logbook_live (id, at, data) VALUES (3, ?, ?) ON CONFLICT(id) DO UPDATE SET at = excluded.at, data = excluded.data').bind(Date.now(), JSON.stringify(data)).run();
    return json({ ok: true });
  }
  if (path === 'live' && m === 'PUT') {
    await db.prepare('INSERT INTO logbook_live (id, at, data) VALUES (1, ?, ?) ON CONFLICT(id) DO UPDATE SET at = excluded.at, data = excluded.data').bind(Date.now(), JSON.stringify(body)).run();
    return json({ ok: true });
  }

  const id = path.match(/^flights\/(\w{1,40})$/)?.[1];
  if (!id) return json({ error: 'not found' }, 404);
  if (m === 'PUT') {
    if (!Number.isFinite(body.u) || !body.meta || body.meta.id !== id || (body.track64 !== undefined && typeof body.track64 !== 'string')) return json({ error: 'bad request' }, 400);
    const meta = JSON.stringify(body.meta), start = String(body.meta.start || '');
    if (body.track64) await db.prepare('INSERT INTO logbook_flights (id, u, del, start, meta, track64) VALUES (?, ?, 0, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET u = excluded.u, del = 0, start = excluded.start, meta = excluded.meta, track64 = excluded.track64').bind(id, body.u, start, meta, body.track64).run();
    else await db.prepare('UPDATE logbook_flights SET u = ?, start = ?, meta = ? WHERE id = ? AND del = 0').bind(body.u, start, meta, id).run();
    return json({ ok: true });
  }
  if (m === 'DELETE') {
    await db.prepare('UPDATE logbook_flights SET del = 1, u = ?, meta = NULL, track64 = NULL WHERE id = ?').bind(Date.now(), id).run();
    return json({ ok: true });
  }
  const row = await db.prepare('SELECT meta, track64 FROM logbook_flights WHERE id = ? AND del = 0').bind(id).first();
  if (!row) return json({ error: 'not found' }, 404);
  const meta = JSON.parse(row.meta);
  if (m === 'GET') return json({ ...meta, track64: row.track64 });
  if (m === 'PATCH') {
    if (typeof body.name === 'string') meta.name = body.name.slice(0, 80);
    if (typeof body.notes === 'string') meta.notes = body.notes.slice(0, 8000);
    const u = Date.now(); meta.u = u;
    await db.prepare('UPDATE logbook_flights SET meta = ?, u = ? WHERE id = ? AND del = 0').bind(JSON.stringify(meta), u, id).run();
    return json(meta);
  }
  return json({ error: 'bad request' }, 400);
}

export async function onRequest(ctx) {
  try { return await handle(ctx); } catch (e) {
    if (!/no such table/i.test(String(e?.message))) return json({ error: 'server' }, 500);
  }
  try {
    for (const q of DDL) await ctx.env.OPS_DB.prepare(q).run();
    return ctx.request.bodyUsed ? json({ error: 'try again' }, 503) : await handle(ctx);
  } catch { return json({ error: 'server' }, 500); }
}
