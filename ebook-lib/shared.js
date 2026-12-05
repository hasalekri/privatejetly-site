// Shared helpers for the Flight Secrets ebook checkout (Cloudflare Pages Functions).
// Secrets come from the Pages environment, never from this file:
//   STRIPE_SECRET_KEY  - Stripe secret key (sk_live_... or sk_test_...)
//   EBOOK_KEY          - base64 AES-256 key that unlocks _book.bin
export const PRODUCT = { name: 'Flight Secrets / أسرار الطيران (ebook)', amount: 975, currency: 'usd' };
export const MAX_AGE_DAYS = 30; // how long a purchase link keeps working

export function page(title, body, status = 200) {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${title} · JetMajlis</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0b1523;color:#fff;font:16px/1.6 system-ui,sans-serif;padding:24px}main{max-width:520px;text-align:center}h1{font-size:34px;letter-spacing:-1px;margin:0 0 12px}p{color:#c4cfda}.ar{direction:rtl;color:#e3bd70}.button{display:inline-block;background:#e3bd70;color:#101c2a;padding:14px 26px;font-weight:750;text-decoration:none;border-radius:3px;margin:18px 0}small{color:#8fa0b3}</style></head><body><main>${body}</main></body></html>`;
  return new Response(html, { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
}

export async function stripe(env, path, form) {
  const res = await fetch('https://api.stripe.com/v1/' + path, {
    method: form ? 'POST' : 'GET',
    headers: { Authorization: 'Bearer ' + env.STRIPE_SECRET_KEY, ...(form ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}) },
    body: form ? new URLSearchParams(form) : undefined,
  });
  return { ok: res.ok, data: await res.json() };
}

// Returns the Stripe session if it is a paid, recent purchase of this ebook, otherwise null.
export async function paidSession(env, id) {
  if (!id || !/^cs_(live|test)_[A-Za-z0-9]{10,200}$/.test(id)) return null;
  const { ok, data } = await stripe(env, 'checkout/sessions/' + encodeURIComponent(id));
  if (!ok || data.payment_status !== 'paid' || data.metadata?.product !== 'flight-secrets') return null;
  if (Date.now() / 1000 - data.created > MAX_AGE_DAYS * 86400) return null;
  return data;
}
