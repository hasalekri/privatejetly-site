// GET /ebook/download?session_id=... -> streams the PDF for a verified, paid purchase.
// The PDF is stored encrypted (_book.bin) and unlocked with the EBOOK_KEY secret,
// so the file is useless even if someone finds the raw bundle.
import book from '../../ebook-lib/book.bin';
import { paidSession, page } from '../../ebook-lib/shared.js';

async function unlock(keyB64) {
  const raw = Uint8Array.from(atob(keyB64), c => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['decrypt']);
  const bytes = new Uint8Array(book);
  return crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(0, 12) }, key, bytes.slice(12));
}

export async function onRequestGet({ request, env }) {
  const id = new URL(request.url).searchParams.get('session_id');
  if (!(await paidSession(env, id))) return page('Link expired', '<h1>This download link isn\'t valid</h1><p>Email <a href="mailto:jetmajlis@gmail.com" style="color:#e3bd70">jetmajlis@gmail.com</a> with your receipt and we\'ll sort it out.</p>', 403);
  const pdf = await unlock(env.EBOOK_KEY);
  return new Response(pdf, { headers: {
    'Content-Type': 'application/pdf',
    'Content-Disposition': 'attachment; filename="JetMajlis_Flight_Secrets.pdf"',
    'Cache-Control': 'private, no-store',
  } });
}
