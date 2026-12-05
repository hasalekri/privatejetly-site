// GET /ebook/buy -> sends the buyer to the Polar checkout for Flight Secrets.
// Set POLAR_CHECKOUT_URL (a plain variable, not a secret) in Cloudflare Pages settings.
const page = (body, status) => new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>JetMajlis</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0b1523;color:#fff;font:16px/1.6 system-ui,sans-serif;padding:24px;text-align:center}a{color:#e3bd70}</style></head><body><main>${body}</main></body></html>`, { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
export function onRequestGet({ env }) {
  const url = env.POLAR_CHECKOUT_URL || 'https://buy.polar.sh/polar_cl_ZFNtqKTSDzkw8vrK88EZu9NGHKzh2GwOGLIhT09kTWa';
  if (!/^https:\/\/(buy\.)?polar\.sh\//.test(url)) return page('<h1>Almost ready</h1><p>Checkout opens very soon. <a href="/">Back to JetMajlis</a></p>', 503);
  return new Response(null, { status: 302, headers: { Location: url, 'Cache-Control': 'no-store' } });
}
