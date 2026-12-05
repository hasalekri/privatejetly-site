// GET /ebook/download?checkout_id=... -> streams the PDF for a verified, paid Polar checkout.
import book from '../../ebook-lib/book.bin';
import { paidCheckout } from '../../ebook-lib/polar.js';
async function unlock(keyB64) {
  const raw = Uint8Array.from(atob(keyB64), c => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['decrypt']);
  const b = new Uint8Array(book);
  return crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.slice(0, 12) }, key, b.slice(12));
}
export async function onRequestGet({ request, env }) {
  const id = new URL(request.url).searchParams.get('checkout_id');
  if (!env.EBOOK_KEY || !(await paidCheckout(env, id))) return Response.redirect(new URL('/ebook/thanks', request.url).toString(), 302);
  return new Response(await unlock(env.EBOOK_KEY), { headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': 'attachment; filename="JetMajlis_Flight_Secrets.pdf"', 'Cache-Control': 'private, no-store' } });
}
