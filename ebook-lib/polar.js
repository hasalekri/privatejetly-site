// Verifies a Polar checkout server-side. Secrets live in Cloudflare Pages settings, never in this repo:
//   POLAR_ACCESS_TOKEN  Organization Access Token with the checkouts:read scope
//   EBOOK_KEY           base64 AES-256 key that unlocks ebook-lib/book.bin
export const PRODUCT_ID = '504f2eb6-f1b1-4c89-8f65-99de031ab117';
export const MAX_AGE_DAYS = 30;
export async function paidCheckout(env, id) {
  if (!env.POLAR_ACCESS_TOKEN || !id || !/^[0-9a-f-]{36}$/i.test(id)) return null;
  const res = await fetch('https://api.polar.sh/v1/checkouts/' + id, { headers: { Authorization: 'Bearer ' + env.POLAR_ACCESS_TOKEN } });
  if (!res.ok) return null;
  const c = await res.json();
  if (c.status !== 'succeeded' || c.product_id !== PRODUCT_ID) return null;
  if (c.created_at && Date.now() - Date.parse(c.created_at) > MAX_AGE_DAYS * 86400000) return null;
  return c;
}
