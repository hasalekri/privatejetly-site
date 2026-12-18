// GET /api/stats — public, cached numbers for jetmajlis.com (followers, views, top explainers).
// Read-only from the Ops database (OPS_DB). Only aggregate, already-public numbers; no private data.
export async function onRequestGet({ env }) {
  const db = env.OPS_DB;
  const headers = { 'Cache-Control': 'public, max-age=900', 'Content-Type': 'application/json' };
  if (!db) return new Response(JSON.stringify({ ok: false }), { status: 503, headers });
  try {
    const fol = (await db.prepare(`SELECT platform, count FROM followers f WHERE recorded_on = (SELECT MAX(recorded_on) FROM followers g WHERE g.platform = f.platform)`).all()).results;
    const followers = {}; let total = 0;
    for (const r of fol) { followers[r.platform] = r.count; total += r.count; }
    const v = await db.prepare(`SELECT COALESCE(SUM(views),0) v, COUNT(*) n FROM metrics`).first();
    const v30 = await db.prepare(`SELECT COALESCE(SUM(views),0) v FROM metrics WHERE posted_on >= date('now','-30 day')`).first();
    const top = (await db.prepare(`SELECT platform, post_title, post_url, views FROM metrics WHERE post_url IS NOT NULL ORDER BY views DESC LIMIT 8`).all()).results;
    const all = (await db.prepare(`SELECT platform, post_title, views FROM metrics ORDER BY views DESC LIMIT 150`).all()).results;
    return new Response(JSON.stringify({ ok: true, followers, followers_total: total, views_total: v.v, posts: v.n, views_30d: v30.v, top, all, updated: new Date().toISOString() }), { headers });
  } catch (e) {
    return new Response(JSON.stringify({ ok: false }), { status: 500, headers });
  }
}
