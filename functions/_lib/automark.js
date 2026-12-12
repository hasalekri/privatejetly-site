// server/studio.ts
var safeJson = (s) => {
  try {
    return s ? JSON.parse(s) : null;
  } catch {
    return null;
  }
};
var STOP = /* @__PURE__ */ new Set([
  "the",
  "a",
  "an",
  "is",
  "of",
  "to",
  "in",
  "on",
  "for",
  "and",
  "or",
  "it",
  "its",
  "this",
  "that",
  "you",
  "your",
  "why",
  "how",
  "what",
  "from",
  "with",
  "are",
  "be",
  "at",
  "as",
  "by",
  "not",
  "but",
  "just",
  "than",
  "more",
  "all",
  "one",
  "\u0641\u064A",
  "\u0645\u0646",
  "\u0639\u0644\u0649",
  "\u0645\u0627",
  "\u0647\u0630\u0627",
  "\u0647\u0630\u064A",
  "\u0648",
  "\u064A\u0627",
  "\u0639\u0646",
  "\u0627\u0644\u0649",
  "\u0625\u0644\u0649",
  "\u0644\u064A",
  "\u0643\u0644"
]);
function toks(s) {
  return String(s || "").toLowerCase().replace(/https?:\/\/\S+/g, " ").replace(/[#@]\S+/g, " ").replace(/[\u064B-\u0652\u0640]/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").split(" ").filter((w) => w.length > 1 && !STOP.has(w));
}
function matchScore(a, b) {
  const A = toks(a).slice(0, 18), B = new Set(toks(b));
  if (A.length < 2 || B.size < 2) return 0;
  const uniq = [...new Set(A)];
  const hit = uniq.filter((w) => B.has(w)).length;
  return hit < 2 ? 0 : hit / Math.min(uniq.length, B.size);
}
async function autoMarkPosted(db) {
  const items = (await db.prepare(`SELECT id, title, caption, studio, created_at FROM content WHERE studio IS NOT NULL AND stage != 'posted'
    AND created_at > datetime('now', '-21 days') AND COALESCE(json_extract(studio, '$.kind'), '') != 'sample'`).all()).results;
  if (!items.length) return { linked: 0 };
  const posts = (await db.prepare(`SELECT id, post_title, posted_on FROM metrics WHERE content_id IS NULL AND posted_on >= date('now', '-22 days')`).all()).results;
  const stmts = [];
  const posted = /* @__PURE__ */ new Map();
  for (const p of posts) {
    let best = 0, bestId = 0;
    for (const it of items) {
      if (p.posted_on && p.posted_on < String(it.created_at).slice(0, 10)) continue;
      const st = safeJson(it.studio);
      const cap = String(it.caption || "").split(/\n\nAR:\n/);
      const cands = [it.title, cap[0]?.replace(/^EN:\n/, ""), cap[1], st?.youtube?.title].filter(Boolean);
      const sc = Math.max(...cands.map((c) => Math.max(matchScore(c, p.post_title), matchScore(p.post_title, c))));
      if (sc > best) {
        best = sc;
        bestId = Number(it.id);
      }
    }
    if (best >= 0.6 && bestId) {
      stmts.push(db.prepare(`UPDATE metrics SET content_id = ? WHERE id = ?`).bind(bestId, p.id));
      const prev = posted.get(bestId);
      if (!prev || p.posted_on && p.posted_on < prev) posted.set(bestId, p.posted_on);
    }
  }
  for (const [id, on] of posted) stmts.push(db.prepare(`UPDATE content SET stage = 'posted', ai_state = NULL, publish_date = COALESCE(publish_date, ?), updated_at = datetime('now') WHERE id = ?`).bind(on, id));
  if (stmts.length) await db.batch(stmts);
  return { linked: stmts.length - posted.size, posted: posted.size };
}
export {
  autoMarkPosted
};
